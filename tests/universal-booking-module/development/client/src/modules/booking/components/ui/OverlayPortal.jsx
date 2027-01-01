'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import tokens from '../../styles/tokens.module.css';

const OverlayThemeContext = createContext({ theme: 'light', themeStyle: undefined });

/**
 * Publishes the active BookingProvider theme mode and custom branding CSS
 * variables so portaled overlays rendered into document.body keep 100% of
 * their --ub-* design tokens, dark mode colors, typography, and box-sizing.
 */
export function OverlayThemeProvider({ theme = 'light', themeStyle = undefined, children }) {
  const value = useMemo(() => ({ theme, themeStyle }), [theme, themeStyle]);
  return (
    <OverlayThemeContext.Provider value={value}>
      {children}
    </OverlayThemeContext.Provider>
  );
}

/**
 * Shared overlay stack manager for all modals, drawers, confirmation dialogs,
 * and nested pickers.
 *
 * Guarantees:
 * - Renders into document.body via React Portal so ancestor transform/overflow/z-index
 *   stacking contexts can NEVER trap a child modal behind a cart drawer.
 * - Monotonically increasing z-index per open overlay (1000, 1010, 1020, ...).
 * - Reference-counted body scroll lock (closing a nested dialog never unlocks
 *   scroll while the underlying drawer stays open).
 * - Single keyboard listener: Escape closes ONLY the top-most overlay; Tab/Shift+Tab
 *   traps focus inside the top-most overlay container.
 * - Restores focus to the triggering element when the overlay closes.
 */

const BASE_Z_INDEX = 1000;
const Z_STEP = 10;

let overlayIdCounter = 0;
let overlayStack = [];
let savedBodyOverflow = null;
let keyListenerAttached = false;

function getFocusableElements(container) {
  if (!container) return [];
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');
  return Array.from(container.querySelectorAll(selector)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function syncBodyScrollLock() {
  if (typeof document === 'undefined') return;
  const needsLock = overlayStack.some((entry) => entry.lockScroll);
  if (needsLock) {
    if (savedBodyOverflow === null) {
      savedBodyOverflow = document.body.style.overflow;
    }
    document.body.style.overflow = 'hidden';
  } else if (savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow;
    savedBodyOverflow = null;
  }
}

function handleGlobalKeyDown(e) {
  if (overlayStack.length === 0) return;
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return;

  if (e.key === 'Escape') {
    if (typeof top.onEscape === 'function') {
      e.preventDefault();
      e.stopPropagation();
      top.onEscape();
    }
    return;
  }

  if (e.key === 'Tab') {
    const container = top.containerRef?.current;
    if (!container) return;
    const focusables = getFocusableElements(container);
    if (focusables.length === 0) {
      e.preventDefault();
      container.focus?.();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (!container.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
      return;
    }
    if (e.shiftKey && (active === first || active === container)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

function ensureKeyListener() {
  if (typeof window === 'undefined') return;
  if (overlayStack.length > 0 && !keyListenerAttached) {
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    keyListenerAttached = true;
  } else if (overlayStack.length === 0 && keyListenerAttached) {
    window.removeEventListener('keydown', handleGlobalKeyDown, true);
    keyListenerAttached = false;
  }
}

/**
 * Registers an overlay in the shared stack and returns `{ zIndex, isTop, layerIndex }`.
 */
export function useOverlayLayer({ open, onEscape = null, lockScroll = true, containerRef = null } = {}) {
  const idRef = useRef(null);
  if (idRef.current === null) {
    overlayIdCounter += 1;
    idRef.current = overlayIdCounter;
  }
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const containerRefHolder = useRef(containerRef);
  containerRefHolder.current = containerRef;
  const prevFocusedRef = useRef(null);
  const [layerIndex, setLayerIndex] = useState(() => (open ? overlayStack.length : 0));

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;

    prevFocusedRef.current = document.activeElement;
    const entry = {
      id: idRef.current,
      lockScroll: Boolean(lockScroll),
      get onEscape() {
        return onEscapeRef.current;
      },
      get containerRef() {
        return containerRefHolder.current;
      },
    };
    overlayStack = overlayStack.filter((e) => e.id !== entry.id);
    overlayStack.push(entry);
    const assignedIndex = overlayStack.length - 1;
    setLayerIndex(assignedIndex);

    syncBodyScrollLock();
    ensureKeyListener();

    const focusTimer = window.setTimeout(() => {
      const container = containerRefHolder.current?.current;
      if (!container) return;
      if (!container.contains(document.activeElement)) {
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0].focus?.();
        } else {
          container.focus?.();
        }
      }
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      overlayStack = overlayStack.filter((e) => e.id !== entry.id);
      syncBodyScrollLock();
      ensureKeyListener();

      const prev = prevFocusedRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        try {
          prev.focus();
        } catch {
          // Ignore focus restore errors if element became unfocusable
        }
      }
    };
  }, [open, lockScroll]);

  const zIndex = BASE_Z_INDEX + layerIndex * Z_STEP;
  return { zIndex, layerIndex };
}

/**
 * Renders overlay content into `document.body` via portal with managed z-index,
 * scroll locking, focus trapping, and top-of-stack Escape handling.
 */
export function OverlayPortal({ open, children }) {
  const portalTheme = useContext(OverlayThemeContext);
  if (!open) return null;
  const themedContent = (
    <div
      className={tokens.ubRoot}
      data-ub-theme={portalTheme?.theme || 'light'}
      style={{
        ...(portalTheme?.themeStyle || {}),
        backgroundColor: 'transparent',
      }}
    >
      {children}
    </div>
  );
  if (typeof document === 'undefined' || !document.body) {
    return themedContent;
  }
  return createPortal(themedContent, document.body);
}

'use client';

import { forwardRef } from 'react';
import type { CountryCode } from 'libphonenumber-js';
import {
  MAX_NATIONAL_PHONE_DIGITS,
  getLockedCallingCodePrefixLength,
  getNationalDigitCount,
} from '@/lib/phone-utils';
import { cn } from '@/lib/utils';

type PhoneInputFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  /** ISO country for locking "+{callingCode}" in the display value */
  'data-phone-country'?: string;
};

function isDigitKey(key: string): boolean {
  return key.length === 1 && /\d/.test(key);
}

function selectionTouchesLockedPrefix(
  value: string,
  start: number,
  end: number,
  country?: CountryCode | null
): boolean {
  const locked = getLockedCallingCodePrefixLength(value, country);
  if (locked <= 0) return false;
  return start < locked || end < locked;
}

export const LimitedPhoneInputField = forwardRef<HTMLInputElement, PhoneInputFieldProps>(
  ({ className, onChange, onKeyDown, onPaste, onCut, ...props }, ref) => {
    const country = (props['data-phone-country'] || undefined) as CountryCode | undefined;

    return (
      <input
        ref={ref}
        inputMode="tel"
        autoComplete="off"
        className={cn(
          'flex-1 min-w-0 h-full bg-transparent border-0 outline-none shadow-none ring-0 text-sm px-1 focus:outline-none focus:ring-0 focus-visible:outline-none',
          className
        )}
        {...props}
        onKeyDown={(event) => {
          const input = event.currentTarget;
          const value = input.value;
          const start = input.selectionStart ?? value.length;
          const end = input.selectionEnd ?? value.length;
          const locked = getLockedCallingCodePrefixLength(value, country);

          if (locked > 0) {
            if (event.key === 'Backspace') {
              if (start !== end) {
                if (selectionTouchesLockedPrefix(value, start, end, country)) {
                  event.preventDefault();
                  return;
                }
              } else if (start > 0 && start <= locked) {
                event.preventDefault();
                return;
              }
            }
            if (event.key === 'Delete') {
              if (start !== end) {
                if (selectionTouchesLockedPrefix(value, start, end, country)) {
                  event.preventDefault();
                  return;
                }
              } else if (start < locked) {
                event.preventDefault();
                return;
              }
            }
            // Block typing into the dial-code prefix
            if (
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              event.key.length === 1 &&
              start < locked &&
              end <= locked
            ) {
              event.preventDefault();
              input.setSelectionRange(locked, locked);
              return;
            }
          }

          if (isDigitKey(event.key)) {
            const nextValue = `${value.slice(0, start)}${event.key}${value.slice(end)}`;
            if (getNationalDigitCount(nextValue, country) > MAX_NATIONAL_PHONE_DIGITS) {
              event.preventDefault();
              return;
            }
          }
          onKeyDown?.(event);
        }}
        onPaste={(event) => {
          const pasted = event.clipboardData?.getData('text') || '';
          // Full international paste — allow PhoneInput / parent to detect country
          if (pasted.trim().startsWith('+')) {
            onPaste?.(event);
            return;
          }

          const input = event.currentTarget;
          const value = input.value;
          const start = input.selectionStart ?? value.length;
          const end = input.selectionEnd ?? value.length;
          const locked = getLockedCallingCodePrefixLength(value, country);

          if (locked > 0 && start < locked) {
            event.preventDefault();
            const insertAt = locked;
            const nextValue = `${value.slice(0, insertAt)}${pasted}${value.slice(Math.max(end, locked))}`;
            if (getNationalDigitCount(nextValue, country) > MAX_NATIONAL_PHONE_DIGITS) return;
            const native = Object.getOwnPropertyDescriptor(
              window.HTMLInputElement.prototype,
              'value'
            )?.set;
            native?.call(input, nextValue);
            input.setSelectionRange(insertAt + pasted.length, insertAt + pasted.length);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            return;
          }

          const nextValue = `${value.slice(0, start)}${pasted}${value.slice(end)}`;
          if (getNationalDigitCount(nextValue, country) > MAX_NATIONAL_PHONE_DIGITS) {
            event.preventDefault();
            return;
          }
          onPaste?.(event);
        }}
        onCut={(event) => {
          const input = event.currentTarget;
          const start = input.selectionStart ?? 0;
          const end = input.selectionEnd ?? 0;
          if (selectionTouchesLockedPrefix(input.value, start, end, country)) {
            event.preventDefault();
            return;
          }
          onCut?.(event);
        }}
        onChange={(event) => {
          const next = event.target.value;
          const locked = getLockedCallingCodePrefixLength(
            props.value != null ? String(props.value) : next,
            country
          );
          // Restore dial code if the user managed to strip it
          if (
            locked > 0 &&
            props.value != null &&
            String(props.value).startsWith('+') &&
            !next.startsWith('+')
          ) {
            event.target.value = String(props.value);
            return;
          }
          if (getNationalDigitCount(next, country) > MAX_NATIONAL_PHONE_DIGITS) {
            return;
          }
          onChange?.(event);
        }}
      />
    );
  }
);

LimitedPhoneInputField.displayName = 'LimitedPhoneInputField';

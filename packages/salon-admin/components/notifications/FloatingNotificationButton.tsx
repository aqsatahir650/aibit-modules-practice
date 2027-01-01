'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { NotificationPanel } from './NotificationPanel';
import { cn } from '@/lib/utils';
import { useAdminNotificationsContext } from '@/lib/admin-notifications-context';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

export function FloatingNotificationButton() {
  const { unreadCount } = useAdminNotificationsContext();
  const [open, setOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [position, setPosition] = useState<Position>({ x: 20, y: 20 });
  const [size, setSize] = useState<Size>({ width: 56, height: 56 });
  const [dragStart, setDragStart] = useState<Position>({ x: 0, y: 0 });
  const [resizeStart, setResizeStart] = useState<{ x: number; y: number; width: number; height: number }>({ x: 0, y: 0, width: 56, height: 56 });
  
  const buttonRef = useRef<HTMLDivElement>(null);
  const resizeHandleRef = useRef<HTMLDivElement>(null);

  // Load saved position and size from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedPosition = localStorage.getItem('notification_button_position');
      const savedSize = localStorage.getItem('notification_button_size');
      
      if (savedPosition) {
        try {
          const pos = JSON.parse(savedPosition);
          setPosition(pos);
        } catch (e) {
          console.error('Error loading saved position:', e);
        }
      }
      
      if (savedSize) {
        try {
          const s = JSON.parse(savedSize);
          setSize(s);
        } catch (e) {
          console.error('Error loading saved size:', e);
        }
      }
    }
  }, []);

  // Save position and size to localStorage
  const savePosition = useCallback((pos: Position) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('notification_button_position', JSON.stringify(pos));
    }
  }, []);

  const saveSize = useCallback((s: Size) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('notification_button_size', JSON.stringify(s));
    }
  }, []);

  // Handle drag start
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // Don't start drag if clicking on resize handle or notification panel
    if (resizeHandleRef.current?.contains(e.target as Node)) {
      return;
    }
    if ((e.target as HTMLElement).closest('[data-notification-panel]')) {
      return;
    }

    setIsDragging(true);
    setDragStart({
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    });
    e.preventDefault();
  }, [position]);

  // Handle resize start
  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    setIsResizing(true);
    setResizeStart({
      x: e.clientX,
      y: e.clientY,
      width: size.width,
      height: size.height,
    });
    e.preventDefault();
    e.stopPropagation();
  }, [size]);

  // Handle drag
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newX = e.clientX - dragStart.x;
      const newY = e.clientY - dragStart.y;

      // Constrain to viewport
      const maxX = window.innerWidth - size.width;
      const maxY = window.innerHeight - size.height;

      const constrainedX = Math.max(0, Math.min(newX, maxX));
      const constrainedY = Math.max(0, Math.min(newY, maxY));

      const newPosition = { x: constrainedX, y: constrainedY };
      setPosition(newPosition);
      savePosition(newPosition);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, dragStart, size.width, size.height, savePosition]);

  // Handle resize
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - resizeStart.x;
      const deltaY = e.clientY - resizeStart.y;

      // Calculate new size (resize from bottom-right corner)
      const newWidth = Math.max(56, Math.min(120, resizeStart.width + deltaX));
      const newHeight = Math.max(56, Math.min(120, resizeStart.height + deltaY));

      // Constrain position if button would go outside viewport
      const maxX = window.innerWidth - newWidth;
      const maxY = window.innerHeight - newHeight;

      const constrainedX = Math.max(0, Math.min(position.x, maxX));
      const constrainedY = Math.max(0, Math.min(position.y, maxY));

      const newSize = { width: newWidth, height: newHeight };
      setSize(newSize);
      setPosition({ x: constrainedX, y: constrainedY });
      saveSize(newSize);
      savePosition({ x: constrainedX, y: constrainedY });
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, resizeStart, position, saveSize, savePosition]);

  // Close panel when clicking outside
  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node) &&
        !(event.target as HTMLElement).closest('[data-notification-panel]')
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  const handleButtonClick = (e: React.MouseEvent) => {
    // Don't toggle if clicking on resize handle
    if (resizeHandleRef.current?.contains(e.target as Node)) {
      return;
    }
    setOpen(!open);
  };

  return (
    <>
      <div
        ref={buttonRef}
        className={cn(
          'fixed z-50 flex items-center justify-center',
          'bg-white rounded-full shadow-lg border-2 border-slate-200',
          'cursor-move transition-all duration-200',
          isDragging && 'shadow-2xl scale-105',
          isResizing && 'shadow-2xl'
        )}
        style={{
          left: `${position.x}px`,
          top: `${position.y}px`,
          width: `${size.width}px`,
          height: `${size.height}px`,
        }}
        onMouseDown={handleMouseDown}
      >
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'relative h-full w-full rounded-full',
            'hover:bg-slate-50 active:bg-slate-100',
            'flex items-center justify-center',
            isDragging && 'cursor-move',
            !isDragging && 'cursor-pointer'
          )}
          onClick={handleButtonClick}
          style={{ pointerEvents: isDragging ? 'none' : 'auto' }}
          aria-label="Notifications"
        >
          <Bell 
            className="text-slate-700" 
            style={{ 
              width: `${Math.min(size.width * 0.4, 24)}px`,
              height: `${Math.min(size.width * 0.4, 24)}px`
            }}
          />
          {unreadCount > 0 && (
            <Badge
              variant="destructive"
              className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-[10px] font-semibold"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </Badge>
          )}
        </Button>

        {/* Resize Handle */}
        <div
          ref={resizeHandleRef}
          className={cn(
            'absolute bottom-0 right-0 w-4 h-4',
            'bg-slate-400 rounded-tl-full',
            'cursor-nwse-resize',
            'hover:bg-slate-500',
            'transition-colors'
          )}
          onMouseDown={handleResizeMouseDown}
          style={{
            borderTopLeftRadius: '9999px',
          }}
          title="Drag to resize"
        >
          <div className="absolute bottom-1 right-1 w-2 h-2 border-r-2 border-b-2 border-white rounded-tl-full" />
        </div>
      </div>

      {/* Notification Panel */}
      {open && (
        <div
          data-notification-panel
          className="fixed z-50"
          style={{
            // Position panel intelligently based on button position
            left: typeof window !== 'undefined' && position.x + size.width + 10 > window.innerWidth - 400 
              ? `${Math.max(10, position.x - 400)}px` 
              : `${position.x + size.width + 10}px`,
            top: typeof window !== 'undefined'
              ? `${Math.max(10, Math.min(position.y, window.innerHeight - 450))}px`
              : `${position.y}px`,
            maxWidth: '90vw',
            maxHeight: '80vh',
          }}
        >
          <NotificationPanel onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}


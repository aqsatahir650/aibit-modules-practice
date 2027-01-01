'use client';

import React, { useRef } from 'react';
import { Upload, X } from 'lucide-react';
import common from '../../styles/common.module.css';
import { MediaFrame } from './MediaFrame.jsx';

export function ImagePickerField({
  label = 'Image',
  value = '',
  onChange,
  fallbackLabel = 'Preview',
  helperText = 'Upload a PNG/JPG/WebP image or paste a stable image URL.',
  variant = 'media',
}) {
  const fileRef = useRef(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChange(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className={common.fieldGroup}>
      <span className={common.label}>{label}</span>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div
          style={{
            width: variant === 'avatar' ? 68 : 112,
            height: 68,
            borderRadius: variant === 'avatar' ? '50%' : 'var(--ub-radius-sm)',
            overflow: 'hidden',
            border: '1px solid var(--ub-border)',
            flexShrink: 0,
          }}
        >
          <MediaFrame
            src={value || null}
            alt={fallbackLabel}
            fallbackLabel={fallbackLabel}
            height={68}
            variant={variant}
          />
        </div>
        <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input
            type="url"
            className={common.input}
            placeholder="https://... or /assets/booking/..."
            value={value && value.startsWith('data:') ? '' : value || ''}
            onChange={(e) => onChange(e.target.value)}
            aria-label={`${label} URL`}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              style={{ display: 'none' }}
              onChange={handleFile}
            />
            <button
              type="button"
              className={common.btnSecondary}
              style={{ minHeight: 34, padding: '6px 12px', fontSize: '0.8125rem' }}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} />
              {value ? 'Replace Image' : 'Upload Image'}
            </button>
            {value && (
              <button
                type="button"
                className={common.btnGhost}
                style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.8125rem', color: 'var(--ub-danger)' }}
                onClick={() => {
                  onChange('');
                  if (fileRef.current) fileRef.current.value = '';
                }}
              >
                <X size={14} />
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      {helperText && (
        <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{helperText}</span>
      )}
    </div>
  );
}

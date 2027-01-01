# Theming & Design Tokens

Portable React components use **CSS Modules** paired with CSS Custom Properties (`--ub-*`) scoped inside `tokens.module.css` (`.ubRoot`). No global CSS resets or Tailwind dependency are leaked into host applications.

## Light & Dark Mode

Pass `initialTheme="light"` or `initialTheme="dark"` to `<BookingProvider />`. Internally, `.ubRoot[data-ub-theme='dark']` switches surface, text, border, and shadow tokens automatically.

## Branch Inheritance

Customer screens resolve branding in this order: branch surface theme, branch global theme, HQ surface theme, HQ global theme, then built-in defaults. Branch administrators may publish overrides for assigned locations unless HQ locks theme overrides. Resetting a branch theme deletes the override and restores HQ branding without rewriting historical bookings.

## Runtime Token Overrides

Pass `themeTokens` to `<BookingProvider />`:

```jsx
<BookingProvider
  initialTheme="light"
  themeTokens={{
    primaryColor: '#1e293b',
    accentColor: '#0284c7',
    radiusMd: '8px',
  }}
>
  {children}
</BookingProvider>
```

## Available CSS Variables

- `--ub-font-display`, `--ub-font-body`, `--ub-font-mono`
- `--ub-bg`, `--ub-surface`, `--ub-surface-subtle`, `--ub-border`, `--ub-border-strong`
- `--ub-text`, `--ub-text-muted`, `--ub-text-subtle`
- `--ub-primary`, `--ub-primary-contrast`, `--ub-accent`, `--ub-accent-soft`, `--ub-accent-contrast`
- `--ub-success`, `--ub-warning`, `--ub-danger`
- `--ub-radius-sm`, `--ub-radius-md`, `--ub-radius-lg`, `--ub-shadow-sm`, `--ub-shadow-md`

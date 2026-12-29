import { describe, expect, it } from 'vitest';
import { orderCustomDateBounds } from './date-bounds';

describe('orderCustomDateBounds', () => {
  it('keeps already-ordered ranges', () => {
    expect(orderCustomDateBounds('2026-11-03', '2026-11-04')).toEqual({
      start: '2026-11-03',
      end: '2026-11-04',
    });
  });

  it('swaps inverted From/To so From is never after To', () => {
    expect(orderCustomDateBounds('2026-11-04', '2026-11-03')).toEqual({
      start: '2026-11-03',
      end: '2026-11-04',
    });
  });

  it('returns null when either bound is missing', () => {
    expect(orderCustomDateBounds('2026-11-04', '')).toBeNull();
    expect(orderCustomDateBounds('', '2026-11-03')).toBeNull();
  });
});

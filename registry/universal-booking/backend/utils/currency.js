export function calculateBpsAmount(amountMinor, bps) {
  if (!bps || bps <= 0 || !amountMinor) return 0;
  return Math.round((Number(amountMinor) * Number(bps)) / 10000);
}

export function formatMinorCurrency(amountMinor, currency = 'USD', locale = 'en-US') {
  const major = Number(amountMinor || 0) / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

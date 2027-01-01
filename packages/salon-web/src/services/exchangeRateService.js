/**
 * Prices are stored as plain numbers. Changing currency only changes the sign.
 * This module is kept for older imports and always returns 1:1 rates.
 */

const UNIT_RATES = { USD: 1, PKR: 1, INR: 1, AED: 1, GBP: 1, EUR: 1 }

export const getExchangeRates = async () => UNIT_RATES

export const getExchangeRate = async () => 1

export const FALLBACK_RATES = UNIT_RATES

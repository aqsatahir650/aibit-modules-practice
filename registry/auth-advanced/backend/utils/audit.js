const REDACTED_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'otp',
  'code',
  'secret',
  'clientsecret',
  'encryptionkey',
  'authorization',
  'cookie',
]);

export function redactSensitiveData(input) {
  if (input === null || input === undefined) return input;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.map(redactSensitiveData);

  const output = {};
  for (const [k, v] of Object.entries(input)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      output[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      output[k] = redactSensitiveData(v);
    } else {
      output[k] = v;
    }
  }
  return output;
}

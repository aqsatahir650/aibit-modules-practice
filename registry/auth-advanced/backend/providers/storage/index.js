import fs from 'node:fs/promises';
import path from 'node:path';
import { generateRandomToken } from '../../utils/crypto.js';
import { AuthError, ERROR_CODES } from '../../utils/errors.js';

const MAGIC_SIGNATURES = [
  { mime: 'image/png', ext: 'png', check: (buf) => buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 },
  { mime: 'image/jpeg', ext: 'jpg', check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff },
  { mime: 'image/webp', ext: 'webp', check: (buf) => buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP' },
];

export function detectSafeImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  for (const sig of MAGIC_SIGNATURES) {
    if (sig.check(buffer)) return sig;
  }
  return null;
}

export class LocalStorageProvider {
  constructor(options = {}) {
    this.baseDir = path.resolve(options.localUploadDir || 'uploads/avatars');
    this.publicBaseUrl = options.publicBaseUrl || '/api/v1/auth/profile/avatar/file';
  }

  _resolveSafePath(storageKey) {
    if (!storageKey || !/^[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(storageKey)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Invalid avatar storage key.', 400);
    }
    const resolved = path.resolve(this.baseDir, storageKey);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'Path traversal rejected.', 403);
    }
    return resolved;
  }

  async saveAvatar({ buffer, maxBytes = 2 * 1024 * 1024 }) {
    if (!buffer || buffer.length === 0 || buffer.length > maxBytes) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, `Avatar must be between 1 byte and ${maxBytes} bytes.`, 400);
    }
    const detected = detectSafeImageFormat(buffer);
    if (!detected) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Only valid PNG, JPEG, or WebP images are permitted.', 400);
    }
    await fs.mkdir(this.baseDir, { recursive: true });
    const key = `${generateRandomToken(18)}.${detected.ext}`;
    const fullPath = this._resolveSafePath(key);
    await fs.writeFile(fullPath, buffer);
    return {
      storageKey: key,
      mime: detected.mime,
      url: `${this.publicBaseUrl}/${encodeURIComponent(key)}`,
    };
  }

  async readAvatar(storageKey) {
    const fullPath = this._resolveSafePath(storageKey);
    const buffer = await fs.readFile(fullPath);
    const detected = detectSafeImageFormat(buffer);
    return { buffer, mime: detected?.mime || 'application/octet-stream' };
  }

  async deleteAvatar(storageKey) {
    if (!storageKey) return;
    try {
      const fullPath = this._resolveSafePath(storageKey);
      await fs.unlink(fullPath);
    } catch {
      // Ignore if file already absent
    }
  }
}

export function createStorageProvider(storageConfig = {}, apiPrefix = '/api/v1/auth') {
  return new LocalStorageProvider({
    localUploadDir: storageConfig.localUploadDir,
    publicBaseUrl: `${apiPrefix}/profile/avatar/file`,
  });
}

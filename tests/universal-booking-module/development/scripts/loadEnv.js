import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Load standalone module environment files without depending on process.cwd()
 * or the parent Google AI Studio application.
 */
export function loadModuleEnv() {
  const candidates = [
    path.join(MODULE_ROOT, '.env'),
    path.join(MODULE_ROOT, 'server', '.env'),
    path.join(MODULE_ROOT, 'client', '.env.local'),
    path.join(MODULE_ROOT, 'client', '.env'),
    path.resolve(process.cwd(), '.env'),
  ];

  for (const file of candidates) {
    if (fs.existsSync(file)) {
      dotenv.config({ path: file, override: false, quiet: true });
    }
  }
}

loadModuleEnv();

export { MODULE_ROOT };

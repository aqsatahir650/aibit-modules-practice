import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function resolveModulePath(...segments) {
  return path.join(MODULE_ROOT, ...segments);
}

export function resolveModuleNodeModules() {
  const candidates = [
    path.join(MODULE_ROOT, 'node_modules'),
    path.join(MODULE_ROOT, 'server', 'node_modules'),
    path.resolve(process.cwd(), 'node_modules'),
    path.resolve(process.cwd(), 'universal-booking', 'node_modules'),
    path.resolve(process.cwd(), '..', 'node_modules'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'express')) || fs.existsSync(path.join(dir, 'dotenv'))) {
      return dir;
    }
  }

  throw new Error(
    'Unable to locate universal-booking node_modules. Run npm install inside the universal-booking directory.'
  );
}

export function linkNodeModules(targetDir) {
  const source = resolveModuleNodeModules();
  const destination = path.join(targetDir, 'node_modules');
  fs.symlinkSync(source, destination, process.platform === 'win32' ? 'junction' : 'dir');
}

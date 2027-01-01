import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function copyIfMissing(fromRel, toRel) {
  const from = path.join(moduleRoot, fromRel);
  const to = path.join(moduleRoot, toRel);
  if (!fs.existsSync(from)) {
    throw new Error(`Missing template: ${fromRel}`);
  }
  if (fs.existsSync(to)) {
    console.log(`Keeping existing ${toRel}`);
    return;
  }
  fs.copyFileSync(from, to);
  console.log(`Created ${toRel}`);
}

copyIfMissing('.env.example', '.env');
copyIfMissing(path.join('server', '.env.example'), path.join('server', '.env'));
copyIfMissing(path.join('client', '.env.example'), path.join('client', '.env.local'));

console.log('Local environment files are ready.');
console.log('Next: npm run db:create && npm run migrate && npm run seed && npm run seed:presets');

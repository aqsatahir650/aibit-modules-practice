import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { transformSync } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('Usage: node scripts/check-js-syntax.mjs <files...>')
  process.exit(1)
}

let failed = false
for (const rel of files) {
  const full = path.isAbsolute(rel) ? rel : path.join(root, rel)
  const ext = path.extname(full)
  try {
    const code = fs.readFileSync(full, 'utf8')
    if (ext === '.jsx') {
      transformSync(code, { loader: 'jsx', format: 'esm', sourcefile: full })
    } else {
      transformSync(code, { loader: 'js', format: 'esm', sourcefile: full })
    }
    console.log(`OK ${rel}`)
  } catch (e) {
    failed = true
    console.error(`FAIL ${rel}`)
    console.error(e.message || e)
  }
}

process.exit(failed ? 1 : 0)

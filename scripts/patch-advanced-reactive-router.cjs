const fs = require('node:fs');
const path = require('node:path');

const file = path.join(
    __dirname,
    '..',
    'packages',
    'module-cli',
    'src',
    'adapters',
    'vite-auth-advanced.js'
);

let buffer = fs.readFileSync(file);
if (buffer.length > 3 && buffer[1] === 0) {
    fs.writeFileSync(file, buffer.toString('utf16le'), 'utf8');
}

let source = fs.readFileSync(file, 'utf8');

const oldBlock = [
    "    lines.push(",
    "        'export function AiBitAuthAdvancedPathRouter({ children }) {'",
    "    );",
    "    lines.push(",
    '        "  const pathname = typeof window !== \'undefined\' ? window.location.pathname : \'/\';"',
    "    );",
    "    lines.push('');"
].join('\n');

if (!source.includes(oldBlock)) {
    // Try single-line push form from earlier exploration
    const alt = [
        "    lines.push(",
        "        'export function AiBitAuthAdvancedPathRouter({ children }) {'",
        "    );",
        "    lines.push(",
        '        "  const pathname = typeof window !== \'undefined\' ? window.location.pathname : \'/\';"',
        "    );",
        "    lines.push('');"
    ].join('\n');
    console.log('oldBlock found', source.includes(oldBlock));
    console.log('searching raw index...');
    const idx = source.indexOf(
        'export function AiBitAuthAdvancedPathRouter'
    );
    console.log(JSON.stringify(source.slice(idx - 20, idx + 220)));
    process.exit(1);
}

const newBlock = [
    "    lines.push('');",
    "    lines.push('function readBrowserLocation() {');",
    '    lines.push("  if (typeof window === \'undefined\') {");',
    '    lines.push("    return { pathname: \'/\', search: \'\', hash: \'\' };");',
    "    lines.push('  }');",
    "    lines.push('  return {');",
    "    lines.push('    pathname: window.location.pathname,');",
    "    lines.push('    search: window.location.search,');",
    "    lines.push('    hash: window.location.hash');",
    "    lines.push('  };');",
    "    lines.push('}');",
    "    lines.push('');",
    "    lines.push('function useBrowserLocation() {');",
    "    lines.push('  const [location, setLocation] = useState(readBrowserLocation);');",
    "    lines.push('');",
    "    lines.push('  useEffect(() => {');",
    "    lines.push('    const sync = () => setLocation(readBrowserLocation());');",
    '    lines.push("    window.addEventListener(\'popstate\', sync);");',
    '    lines.push("    window.addEventListener(\'hashchange\', sync);");',
    "    lines.push('    return () => {');",
    '    lines.push("      window.removeEventListener(\'popstate\', sync);");',
    '    lines.push("      window.removeEventListener(\'hashchange\', sync);");',
    "    lines.push('    };');",
    "    lines.push('  }, []);');",
    "    lines.push('');",
    "    lines.push('  return location;');",
    "    lines.push('}');",
    "    lines.push('');",
    "    lines.push(",
    "        'export function AiBitAuthAdvancedPathRouter({ children }) {'",
    "    );",
    "    lines.push('  const { pathname } = useBrowserLocation();');",
    "    lines.push('');"
].join('\n');

source = source.replace(oldBlock, newBlock);

const importNeedle = '    const lines = [];\n\n    if (customerNames.length) {';
const importReplacement =
    '    const lines = [];\n\n' +
    '    lines.push("import { useEffect, useState } from \'react\';");\n\n' +
    '    if (customerNames.length) {';

if (!source.includes(importNeedle)) {
    console.error('import needle missing');
    process.exit(1);
}

if (!source.includes('useEffect, useState')) {
    source = source.replace(importNeedle, importReplacement);
}

fs.writeFileSync(file, source, 'utf8');
console.log('Patched vite-auth-advanced.js');

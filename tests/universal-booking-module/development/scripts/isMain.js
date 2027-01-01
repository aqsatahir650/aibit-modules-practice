import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Cross-platform replacement for `import.meta.url === \`file://\${process.argv[1]}\``.
 * Windows paths otherwise fail to match because of drive letters and backslashes.
 */
export function isExecutedAsMain(metaUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(path.resolve(entry)).href === metaUrl;
  } catch {
    return false;
  }
}

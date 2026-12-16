// Fails when a stylesheet or component uses a design token that nothing defines.
// A missing token silently falls back or breaks, so this keeps the design system consistent.
// --progress is set at runtime by the progress bar's inline style, so it is allowed.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RUNTIME_TOKENS = new Set(['--progress']);
const cssFiles = ['admin/public/design-tokens.css', 'admin/public/components.css', 'admin/public/admin.css', 'admin/public/site.css'];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const defined = new Set();
const used = new Map();
for (const file of cssFiles) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defined.add(m[1]);
}
for (const file of [...cssFiles, ...walk('admin/src')]) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
    if (!used.has(m[1])) used.set(m[1], file);
  }
}
const missing = [...used.entries()].filter(([token]) => !defined.has(token) && !RUNTIME_TOKENS.has(token));
if (missing.length) {
  console.error('Design tokens used but not defined:');
  for (const [token, file] of missing) console.error(`  ${token}  (first seen in ${file})`);
  process.exit(1);
}
console.log(`Design tokens OK: ${defined.size} defined, ${used.size} referenced.`);

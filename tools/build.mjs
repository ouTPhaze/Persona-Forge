// Bundles src/ into the single-file persona-forge.html (no dependencies).
// Usage: node tools/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = f => readFileSync(join(root, 'src', f), 'utf8');
let html = src('index.html');
const swap = (tag, body) => { if (!html.includes(tag)) throw new Error('Missing in index.html: ' + tag); html = html.replace(tag, () => body); };
swap('<link rel="stylesheet" href="style.css">', '<style>\n' + src('style.css') + '</style>');
for (const f of ['fields.js', 'png.js', 'app.js']) swap(`<script src="${f}"></script>`, '<script>\n' + src(f) + '</script>');
writeFileSync(join(root, 'persona-forge.html'), html);
console.log('Wrote persona-forge.html (' + html.length.toLocaleString() + ' bytes)');

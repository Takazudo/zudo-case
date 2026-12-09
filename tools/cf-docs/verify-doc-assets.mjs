import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./', import.meta.url));
const dist = resolve(tool, '../../dist');
const output = resolve(tool, '.cloudflare/output/v1/workers/default/assets');

function list(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, resolve(entry.parentPath, entry.name)))
    .sort();
}

const expected = list(dist);
const actual = list(output);
if (expected.length === 0 || actual.length !== expected.length) {
  throw new Error(`Cloudflare build output has ${actual.length} files; expected ${expected.length} nonempty files`);
}
for (const [index, name] of expected.entries()) {
  if (name !== actual[index] || !readFileSync(resolve(dist, name)).equals(readFileSync(resolve(output, name)))) {
    throw new Error(`Cloudflare asset parity failed: ${name}`);
  }
}
console.log(`Verified ${expected.length} documentation files byte-for-byte.`);

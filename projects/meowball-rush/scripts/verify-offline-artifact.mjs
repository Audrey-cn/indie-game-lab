import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = new URL('../index.html', import.meta.url);
const artifact = async () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: project, stdio: 'inherit' });
  const data = await readFile(output);
  assert(data.length <= 15_000_000, 'single-file artifact exceeded 15,000,000 bytes');
  const html = data.toString();
  assert.doesNotMatch(html, /<(?:script|iframe|audio|video|source|img)\b[^>]+\bsrc\s*=\s*["']?(?:https?:)?\/\//i);
  assert.doesNotMatch(html, /<link\b[^>]+\b(?:href\s*=\s*["']?(?:https?:)?\/\/|rel\s*=\s*["']?(?:preconnect|dns-prefetch))/i);
  assert.doesNotMatch(html, /@import\s+(?:url\()?["']?(?:https?:)?\/\//i);
  return data;
};

const first = await artifact();
const second = await artifact();
assert(first.equals(second), 'consecutive builds disagree');
console.log(JSON.stringify({bytes: second.length, sha256:createHash('sha256').update(second).digest('hex'), byteIdentical:true}));

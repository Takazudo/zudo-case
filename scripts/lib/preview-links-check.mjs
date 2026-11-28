import { access } from 'node:fs/promises';
import path from 'node:path';

export function extractDocumentUrls(body) {
  const markdown = [...body.matchAll(/!?\[[^\]\n]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)].map(m => m[1]);
  const attributes = [...body.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(m => m[1]);
  const previewComponents = [...body.matchAll(/<Preview(?:Link|Frame)\b[^>]*\bpath=["']([^"']+)["']/g)].map(m => m[1]);
  const viewers = [...body.matchAll(/<CaseViewer\b[^>]*?>/g)].flatMap(m => [...m[0].matchAll(/\b(?:path|poster)=["']([^"']+)["']/g)].map(a => a[1]));
  return [...markdown, ...attributes, ...previewComponents, ...viewers];
}

export async function missingPreviewTargets(body, publicDir) {
  const missing = [];
  for (const url of extractDocumentUrls(body)) {
    if (!/^\/(?:previews|downloads)\//.test(url)) continue;
    const clean = decodeURIComponent(url.split(/[?#]/)[0]);
    // A directory entry URL (a standalone viewer) must serve its index.html.
    const target = path.resolve(publicDir, `.${clean.endsWith('/') ? `${clean}index.html` : clean}`);
    if (!target.startsWith(`${path.resolve(publicDir)}${path.sep}`)) { missing.push(url); continue; }
    try { await access(target); } catch { missing.push(url); }
  }
  return missing;
}

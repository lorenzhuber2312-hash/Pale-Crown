// Reads all files in data/ (YAML or JSON) from disk.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parse } from 'yaml';
import { buildContent, type BuildIssue, type DataFile } from '../../src/content/build.ts';

export const ROOT = import.meta.dirname ? resolve(import.meta.dirname, '..', '..') : process.cwd();
export const DATA_DIR = join(ROOT, 'data');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ya?ml|json)$/.test(name)) out.push(p);
  }
  return out;
}

export function readDataFiles(dir = DATA_DIR): { files: DataFile[]; issues: BuildIssue[] } {
  const files: DataFile[] = [];
  const issues: BuildIssue[] = [];
  for (const p of walk(dir)) {
    const rel = relative(dir, p).split('\\').join('/');
    const text = readFileSync(p, 'utf8');
    try {
      files.push({ path: rel, data: p.endsWith('.json') ? JSON.parse(text) : parse(text, { prettyErrors: true }) });
    } catch (e) {
      issues.push({ file: rel, message: `Syntaxfehler: ${(e as Error).message.split('\n')[0]}` });
    }
  }
  return { files, issues };
}

export function loadContent(dir = DATA_DIR) {
  const read = readDataFiles(dir);
  const built = buildContent(read.files);
  return { content: built.content, issues: [...read.issues, ...built.issues], files: read.files };
}

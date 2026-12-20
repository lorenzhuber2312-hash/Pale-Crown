// npm run validate – checks all files in data/. Exit code 1 on errors.
import { loadContent } from './lib/data.ts';
import { readFileSync } from 'node:fs';
import { validateContent, type Finding } from '../src/content/validate.ts';
const manifest = JSON.parse(readFileSync('assets/sprites/manifest.json', 'utf8')) as { parts: object; enemies: object };

const quiet = process.argv.includes('--quiet');
const { content, issues } = loadContent();
const findings: Finding[] = [
  ...issues.map((i) => ({ level: 'error' as const, file: i.file, where: '', message: i.message })),
  ...(issues.length === 0 || content.config ? validateContent(content, Object.keys(manifest.parts), Object.keys(manifest.enemies)) : []),
];

const errors = findings.filter((f) => f.level === 'error');
const warnings = findings.filter((f) => f.level === 'warning');
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

const byFile = new Map<string, Finding[]>();
for (const f of findings) {
  if (quiet && f.level === 'warning') continue;
  byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
}
for (const [file, list] of byFile) {
  console.log(`\n${file}`);
  for (const f of list) console.log(`  ${f.level === 'error' ? red('FEHLER') : yellow('Hinweis')}  ${f.where ? f.where + ': ' : ''}${f.message}`);
}

const count = (o: object) => Object.keys(o).length;
const kinds = Object.values(content.events).reduce<Record<string, number>>((acc, e) => ((acc[e.kind] = (acc[e.kind] ?? 0) + 1), acc), {});
console.log(
  `\nInhalt: ${count(content.events)} Ereignisse (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}), ` +
    `${count(content.stories)} Storys, ${count(content.strands)} Nebenstränge, ${count(content.enemies)} Gegner, ` +
    `${count(content.items)} Items, ${count(content.skills)} Skills, ${count(content.classes)} Klassen, ${count(content.heroes)} Helden`,
);
console.log(`${errors.length ? red(`${errors.length} Fehler`) : '0 Fehler'}, ${warnings.length} Hinweise`);
process.exit(errors.length ? 1 : 0);

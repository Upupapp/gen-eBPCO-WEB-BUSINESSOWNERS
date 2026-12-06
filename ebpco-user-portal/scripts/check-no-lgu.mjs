#!/usr/bin/env node
/**
 * This portal serves whichever LGU GET /lgu names. It is not any one LGU's.
 *
 * It began as one municipality's portal, and that municipality's name was in
 * fixtures, comments, papers and config long after the running app had stopped
 * depending on it. A name left behind like that is not harmless: it is the
 * first thing copied into the next spec, and a test that passes because it
 * matches the one LGU everyone remembers proves nothing about the others.
 * Specs use the sample LGU in `src/app/core/lgu/lgu-settings.testing.ts` (the
 * backend's preset: San Jose, Batangas, and its five barangays).
 *
 * So this fails on the ORIGINAL LGU's municipality or province name, or on one
 * of its barangays' names, anywhere in the portal's own text: src/ (specs
 * included), scripts/, public/, the project's root config (angular.json,
 * package.json, tsconfig*.json, proxy.conf.js, …) and the repository root's
 * netlify.toml. Binary files (images, PDFs, fonts) are skipped. The same check
 * as the Admin Portal's, plus the barangays.
 *
 * Allowed: the barangays the sample LGU also has (Poblacion, San Isidro, Cogon,
 * Oras), and the national PSGC lists in ph-reference-data.ts, where a province
 * and a city share a name with the original LGU's.
 *
 * The names are kept reversed so this file does not contain the words it looks
 * for — it scans itself like everything else, and a repo-wide search for them
 * should come back empty.
 *
 * Run: npm run check:no-lgu
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname, relative, extname } from 'node:path';

const unreverse = (s) => [...s].reverse().join('');

/** The original LGU's municipality and province: anywhere, any case (as in "citizen@…test"). */
const PLACES = ['allitsac', 'nogosros'].map(unreverse);

/**
 * The original LGU's barangays, less the four the sample LGU also has: as
 * whole words, as written (several are ordinary words in lower case).
 */
const BARANGAYS = [
  'gnitnomomA', 'gayalagaB', 'gnariS gnogaB', 'agnoB', 'atsivaneuB', 'dobaruB', 'nacarubaC', 'alejnaC',
  'dacdamuC', 'nalacgnaD', 'apaniD', 'noinU aL', 'gnotbiL', 'oteroL', 'ayalacaM', 'cabacaraM',
  'noyaM', 'ignapyaM', 'asorgaliM', 'ayuliM', 'olemraC etnoM', 'nadnaP', 'ipariuQ', 'nayalcaS', 'noicavlaS',
  'leafaR naS', 'euqoR naS', 'etneciV naS', 'yogoS', 'yatyalamoT',
].map(unreverse);

const FORBIDDEN_PLACE = new RegExp(PLACES.join('|'), 'i');
const FORBIDDEN_BARANGAY = new RegExp(`\\b(?:${BARANGAYS.join('|')})\\b`);
const forbidden = (line) => FORBIDDEN_PLACE.test(line) || FORBIDDEN_BARANGAY.test(line);

/**
 * ph-reference-data.ts lists every province and city in the country (PSGC);
 * three entries there share a name with the original LGU's province, its
 * component city and one of its barangays. Only those exact list entries, and
 * the comment naming the province shared by two San Fernandos, pass.
 */
const [province] = PLACES.slice(1).map((p) => p[0].toUpperCase() + p.slice(1));
const unionProvince = unreverse('noinU aL');
const NATIONAL_LIST = 'ebpco-user-portal/src/app/core/domain/ph-reference-data.ts';
const ALLOWED = [
  new RegExp(`^\\s*'(?:${province}|City of ${province}|${unionProvince})',\\s*$`),
  new RegExp(`\\(San Fernando: ${unionProvince}/Pampanga;`),
];

const PROJECT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = join(PROJECT, '..');

const TEXT = new Set([
  '.ts', '.mjs', '.cjs', '.js', '.json', '.html', '.scss', '.css', '.md', '.txt',
  '.svg', '.toml', '.webmanifest', '.xml', '.yml', '.yaml', '',
]);

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : TEXT.has(extname(path).toLowerCase()) ? [path] : [];
  });

const rootConfig = readdirSync(PROJECT)
  .filter((f) => /^(angular|package|tsconfig.*)\.json$|^proxy\.conf\.(js|json)$|^vitest\.config\.ts$|^index\.html$/.test(f))
  .map((f) => join(PROJECT, f));

const files = [
  ...['src', 'scripts', 'public'].map((d) => join(PROJECT, d)).filter(existsSync).flatMap(walk),
  ...rootConfig,
  join(REPO_ROOT, 'netlify.toml'),
].filter(existsSync);

const findings = [];
for (const file of files) {
  const name = relative(REPO_ROOT, file).replace(/\\/g, '/');
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (!forbidden(line)) return;
    if (name === NATIONAL_LIST && ALLOWED.some((allowed) => allowed.test(line))) return;
    findings.push({ file: name, line: i + 1, text: line.trim().slice(0, 100) });
  });
}

if (findings.length === 0) {
  console.log(`no-lgu: clean (${files.length} files)`);
  process.exit(0);
}

console.error(`no-lgu: ${findings.length} line(s) name a specific LGU; use the sample LGU (lgu-settings.testing.ts) or none\n`);
for (const f of findings) console.error(`  ${f.file}:${f.line}\n      ${f.text}`);
console.error('');
process.exit(1);

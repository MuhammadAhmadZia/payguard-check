#!/usr/bin/env node
import { writeFile, stat } from 'node:fs/promises';
import { scanProject, summarize, formatText, formatMarkdown } from '../src/index.js';
import { SEVERITY_ORDER } from '../src/report.js';

const HELP = `payguard-check - payment security check for vibe-coded stores

Usage:
  npx payguard-check [folder]       Scan a project folder (default: current folder)

Options:
  --json              Print JSON
  --md <file>         Also save a Markdown report
  --fail-on <level>   Exit 1 if a finding is at or above this level (default: high)
  --include-tests     Also scan test and fixture files
  -h, --help          Show this help`;

const args = process.argv.slice(2);
const opts = { failOn: 'high', dir: '.' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
  else if (a === '--json') opts.json = true;
  else if (a === '--md') opts.md = args[++i];
  else if (a === '--fail-on') opts.failOn = args[++i];
  else if (a === '--include-tests') opts.includeTests = true;
  else opts.dir = a;
}
if (!SEVERITY_ORDER.includes(opts.failOn)) { console.error(`Unknown --fail-on level "${opts.failOn}"`); process.exit(2); }
try {
  if (!(await stat(opts.dir)).isDirectory()) throw new Error('not a folder');
} catch {
  console.error(`"${opts.dir}" is not a folder. Run payguard-check inside your project, or pass the project path.`);
  process.exit(2);
}

const result = await scanProject(opts.dir, { includeTests: opts.includeTests });
if (opts.json) console.log(JSON.stringify({ ...result, summary: summarize(result.findings) }, null, 2));
else console.log(formatText(result));
if (opts.md) await writeFile(opts.md, formatMarkdown(result));
const t = SEVERITY_ORDER.indexOf(opts.failOn);
process.exit(result.findings.some((f) => SEVERITY_ORDER.indexOf(f.severity) <= t) ? 1 : 0);

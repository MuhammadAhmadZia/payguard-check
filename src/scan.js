import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, extname, basename } from 'node:path';
import { checkFile } from './rules.js';

const SKIP_DIRS = new Set(['node_modules', '.git', '.vercel', '.turbo', '.cache', 'coverage', '.venv', '__pycache__', 'vendor']);
const EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro', '.php', '.py', '.rb']);
const MAX_FILE = 3 * 1024 * 1024;

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(full);
    } else if (e.isFile()) yield full;
  }
}

function isTestFile(rel) {
  return /(__tests__|\.test\.|\.spec\.|(^|\/)tests?\/|fixtures?\/|\.stories\.)/i.test(rel);
}

/** Scan a project folder for payment integration problems. */
export async function scanProject(dir, { includeTests = false } = {}) {
  const findings = [];
  const notes = [];
  let files = 0;
  const providers = new Set();
  let envFiles = 0;

  for await (const full of walk(dir)) {
    const rel = relative(dir, full).split('\\').join('/');
    const name = basename(full);
    if (name === '.env' || name.startsWith('.env.')) {
      if (/\.(example|sample|template)$/.test(name)) continue;
      envFiles++;
      const text = await readFile(full, 'utf8').catch(() => '');
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*((?:NEXT_PUBLIC_|VITE_|PUBLIC_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|GATSBY_)[A-Z0-9_]*(?:STRIPE_SECRET|STRIPE_SK|WEBHOOK_SECRET|PAYPAL_(?:CLIENT_)?SECRET|LEMON_?SQUEEZY_API_KEY|PADDLE_API_KEY|RAZORPAY_(?:KEY_)?SECRET|JAZZCASH_(?:PASSWORD|INTEGRITY_SALT)|EASYPAISA_HASH_KEY|PAYFAST_(?:SECURED_KEY|PASSPHRASE))[A-Z0-9_]*)\s*=\s*\S/.exec(line);
        if (m) {
          findings.push({ id: 'secret-public-env', severity: 'critical', title: `${m[1]} is a payment secret behind a public env prefix`, location: rel,
            fix: 'Public prefixes are inlined into the browser bundle. Remove the prefix, read it only on the server, and rotate the secret.' });
        }
      }
      continue;
    }
    if (!EXT.has(extname(name).toLowerCase())) continue;
    if (!includeTests && isTestFile(rel)) continue;
    const st = await stat(full).catch(() => null);
    if (!st || st.size > MAX_FILE) continue;
    const text = await readFile(full, 'utf8').catch(() => null);
    if (text === null) continue;
    files++;
    for (const p of ['stripe', 'paypal', 'lemonsqueezy', 'paddle', 'razorpay', 'jazzcash', 'easypaisa', 'payfast']) {
      if (new RegExp(p, 'i').test(text)) providers.add(p);
    }
    findings.push(...checkFile(rel, text));
  }

  notes.push(`Scanned ${files} source file(s) and ${envFiles} env file(s).`);
  if (providers.size) notes.push(`Payment providers referenced: ${[...providers].join(', ')}.`);
  else notes.push('No payment provider code found. If you use hosted checkout links only (Shopify, Gumroad, Stripe Payment Links), most of these risks do not apply.');
  notes.push('These are heuristic checks. Review each finding in context, and pair this with a review of how orders are created and fulfilled.');

  const seen = new Set();
  const unique = findings.filter((f) => {
    const k = `${f.id}|${f.location}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { target: dir, mode: 'dir', findings: unique, notes };
}

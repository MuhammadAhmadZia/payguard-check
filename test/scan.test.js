import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanProject } from '../src/scan.js';

test('scans a project and reads env files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-'));
  await writeFile(join(dir, '.env.local'), 'NEXT_PUBLIC_STRIPE_SECRET_KEY=abc\nNEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk\n');
  await writeFile(join(dir, '.env.example'), 'NEXT_PUBLIC_STRIPE_SECRET_KEY=\n');
  await mkdir(join(dir, 'app', 'api', 'webhook'), { recursive: true });
  await writeFile(join(dir, 'app', 'api', 'webhook', 'route.ts'), 'export async function POST(r){const e=await r.json(); if(e.type==="payment_intent.succeeded"){} } // stripe');
  await mkdir(join(dir, '__tests__'));
  await writeFile(join(dir, '__tests__', 'w.test.ts'), 'webhook stripe checkout.session.completed');
  const r = await scanProject(dir);
  assert.deepEqual(r.findings.map((f) => f.id).sort(), ['secret-public-env', 'webhook-unverified']);
  assert.ok(r.notes.some((n) => n.includes('stripe')));
});

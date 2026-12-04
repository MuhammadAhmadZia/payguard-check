import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, classify } from '../src/rules.js';

const SK = 'sk' + '_live_' + 'Q'.repeat(24);
const ids = (f) => f.map((x) => x.id);

test('classifies files', () => {
  assert.equal(classify('app/api/checkout/route.ts', ''), 'server');
  assert.equal(classify('src/components/Cart.tsx', ''), 'client');
  assert.equal(classify('app/cart/page.tsx', '"use client";\n'), 'client');
  assert.equal(classify('supabase/functions/stripe-webhook/index.ts', ''), 'server');
  assert.equal(classify('pages/api/pay.js', ''), 'server');
  assert.equal(classify('dist/assets/index-1.js', ''), 'client');
});

test('secret key in a client component is critical', () => {
  const f = checkFile('src/components/Pay.tsx', `const stripe = new Stripe("${SK}")`);
  assert.equal(f[0].id, 'secret-in-client');
  assert.equal(f[0].severity, 'critical');
});

test('secret env var read in client code and server SDK import', () => {
  const f = checkFile('src/components/Pay.tsx', `"use client";\nimport Stripe from 'stripe';\nconst s = new Stripe(process.env.STRIPE_SECRET_KEY)`);
  assert.deepEqual(ids(f).sort(), ['secret-env-in-client', 'server-sdk-in-client']);
});

test('public prefix on a payment secret', () => {
  const f = checkFile('src/lib/pay.ts', 'const k = import.meta.env.VITE_STRIPE_SECRET_KEY');
  assert.ok(ids(f).includes('secret-public-env'));
});

test('unverified Stripe webhook is critical', () => {
  const code = `import Stripe from 'stripe';
export async function POST(req) {
  const event = await req.json();
  if (event.type === 'checkout.session.completed') { await markPaid(event.data.object.id); }
  return new Response('ok');
}`;
  const f = checkFile('app/api/stripe/webhook/route.ts', code);
  assert.deepEqual(ids(f), ['webhook-unverified']);
});

test('verified webhook with parsed body and no idempotency', () => {
  const code = `import Stripe from 'stripe';
export async function POST(req) {
  const body = JSON.stringify(req.body);
  const event = stripe.webhooks.constructEvent(body, req.headers['stripe-signature'], secret);
  if (event.type === 'checkout.session.completed') fulfil();
}`;
  const f = checkFile('pages/api/webhook.ts', code);
  assert.deepEqual(ids(f).sort(), ['webhook-no-idempotency', 'webhook-parsed-body']);
});

test('properly verified, idempotent webhook passes', () => {
  const code = `export async function POST(req) {
  const raw = await req.text();
  const event = stripe.webhooks.constructEvent(raw, req.headers.get('stripe-signature'), secret);
  if (await seen(event.id)) return new Response('dup');
  if (event.type === 'checkout.session.completed') fulfil();
}`;
  assert.deepEqual(checkFile('app/api/webhook/route.ts', code), []);
});

test('price from request body is flagged', () => {
  const code = `const session = await stripe.checkout.sessions.create({
  line_items: [{ price_data: { currency: 'usd', unit_amount: req.body.price * 100, product_data: { name } }, quantity: 1 }],
});`;
  const f = checkFile('api/checkout.js', code);
  assert.deepEqual(ids(f), ['client-price-trust']);
});

test('price from database is not flagged', () => {
  const code = `const product = await db.product.findUnique({ where: { id: body.productId } });
const session = await stripe.checkout.sessions.create({ line_items: [{ price: product.stripePriceId, quantity: body.quantity }] });`;
  assert.deepEqual(checkFile('api/checkout.js', code), []);
});

test('order marked paid from the success page', () => {
  const code = `"use client";
useEffect(() => { supabase.from('orders').update({ status: 'paid' }).eq('id', orderId) }, []);`;
  const f = checkFile('app/success/page.tsx', code);
  assert.deepEqual(ids(f), ['paid-from-client']);
});

test('test key in production build', () => {
  const f = checkFile('dist/assets/index-9.js', 'loadStripe("pk' + '_test_' + 'abcdefghijklmnop")');
  assert.deepEqual(ids(f), ['test-mode-in-build']);
});

test('unverified Lemon Squeezy webhook', () => {
  const code = `export default async (req) => { const e = await req.json(); if (e.meta.event_name === 'order_created') grant(); }`;
  const f = checkFile('netlify/functions/lemonsqueezy-webhook.js', code);
  assert.equal(f[0].id, 'webhook-unverified');
  assert.match(f[0].title, /Lemon Squeezy/);
});

// Added in the December 2026 re-check, from running the scanner on Stripe's official samples
// (stripe-samples/checkout-one-time-payments, stripe-samples/accept-a-payment) and vercel/nextjs-subscription-payments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, classify } from '../src/rules.js';

const ids = (path, text) => checkFile(path, text).map((f) => f.id);

test('verification in every Stripe server language is recognised', () => {
  const ruby = "post '/webhook' do\n  event = Stripe::Webhook.construct_event(payload, request.env['HTTP_STRIPE_SIGNATURE'], secret)\n  if event['type'] == 'checkout.session.completed'\n  end\n  # webhook\nend";
  assert.deepEqual(ids('server.rb', ruby).filter((i) => i.startsWith('webhook-unverified')), []);
  const py = "@app.route('/webhook', methods=['POST'])\ndef webhook():\n    event = stripe.Webhook.construct_event(request.data, sig, secret)\n    if event['type'] == 'payment_intent.succeeded':\n        pass";
  assert.ok(!ids('server.py', py).includes('webhook-unverified'));
  const go = 'func handleWebhook(w http.ResponseWriter, r *http.Request) {\n event, err := webhook.ConstructEvent(b, r.Header.Get("Stripe-Signature"), s)\n if event.Type == "checkout.session.completed" {}\n}';
  assert.ok(!ids('main.go', go).includes('webhook-unverified'));
});

test("the samples' optional verification is flagged (secret unset means anyone can post a paid event)", () => {
  const next = 'export async function POST(request) {\n  const body = await request.text();\n  if (process.env.STRIPE_WEBHOOK_SECRET && signature) {\n    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET);\n  } else {\n    event = JSON.parse(body);\n  }\n  if (event.type === "checkout.session.completed") {}\n}\n// webhook';
  assert.ok(ids('app/api/webhook/route.ts', next).includes('webhook-verification-optional'));
  const ruby = "post '/webhook' do\n  if !webhook_secret.empty?\n    event = Stripe::Webhook.construct_event(payload, sig_header, webhook_secret)\n  else\n    event = Stripe::Event.construct_from(JSON.parse(payload))\n  end\n  puts 'paid' if event['type'] == 'checkout.session.completed'\nend";
  assert.ok(ids('server.rb', ruby).includes('webhook-verification-optional'));
  const strict = 'export async function POST(request) {\n  const event = stripe.webhooks.constructEvent(await request.text(), sig, process.env.STRIPE_WEBHOOK_SECRET);\n  if (event.type === "checkout.session.completed") { await markPaid(event.id); }\n}\n// webhook';
  assert.ok(!ids('app/api/webhook/route.ts', strict).includes('webhook-verification-optional'));
});

test('prose and comments that mention webhooks are not webhook handlers', () => {
  const jsx = "import { useEffect } from 'react';\nexport default function Card() {\n  // Set up a webhook to listen for the payment_intent.succeeded event\n  return (<div>Pay</div>);\n}";
  assert.equal(classify('client/react-cra/src/Card.jsx', jsx), 'client');
  assert.deepEqual(ids('client/react-cra/src/Card.jsx', jsx), []);
  const php = '<?php require "x.php"; ?><html><li>The payment_intent.succeeded webhook arrives after that.</li></html>';
  assert.deepEqual(ids('public/konbini.php', php), []);
});

test('Razorpay signature and JazzCash secure hash must be verified', () => {
  const rz = "app.post('/api/verify', async (req, res) => {\n  const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = req.body;\n  await db.orders.update({ id: razorpay_order_id, status: 'paid' });\n});";
  assert.ok(ids('server/routes/pay.js', rz).includes('razorpay-signature-unverified'));
  const rzOk = rz.replace('await db', "if (!validatePaymentVerification({ order_id: razorpay_order_id, payment_id: razorpay_payment_id }, razorpay_signature, secret)) return res.sendStatus(400);\n  await db");
  assert.ok(!ids('server/routes/pay.js', rzOk).includes('razorpay-signature-unverified'));
  const jc = "app.post('/jazzcash/return', (req, res) => {\n  if (req.body.pp_ResponseCode === '000') markPaid(req.body.pp_BillReference);\n});";
  assert.ok(ids('server/jazzcash.js', jc).includes('jazzcash-hash-unverified'));
  const jcOk = jc.replace("if (req.body", "const h = crypto.createHmac('sha256', salt).update(sorted).digest('hex').toUpperCase();\n  if (h !== req.body.pp_SecureHash) return res.sendStatus(400);\n  if (req.body");
  assert.ok(!ids('server/jazzcash.js', jcOk).includes('jazzcash-hash-unverified'));
});

test('raw card fields in your own form are flagged; hosted fields are not', () => {
  const raw = "'use client';\nexport default function Pay(){ return (<form><input name=\"cardNumber\" /><input name=\"cvc\" /></form>); }";
  assert.ok(ids('components/Pay.tsx', raw).includes('raw-card-form'));
  const hosted = "'use client';\nimport { PaymentElement } from '@stripe/react-stripe-js';\nexport default function Pay(){ return (<form><PaymentElement /><input name=\"cardNumber\" type=\"hidden\" /></form>); }";
  assert.ok(!ids('components/Pay.tsx', hosted).includes('raw-card-form'));
});

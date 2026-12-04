# Verified webhook handlers

All examples: read the **raw** body, verify, de-duplicate, then act. Store processed event IDs in a table with a unique key, for example:

```sql
create table if not exists processed_events (id text primary key, created_at timestamptz default now());
alter table processed_events enable row level security; -- no policies: server role only
```

## Stripe, Next.js App Router (`app/api/stripe/webhook/route.ts`)

```ts
import Stripe from 'stripe';
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const raw = await req.text();
  const sig = req.headers.get('stripe-signature');
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return new Response('Invalid signature', { status: 400 });
  }
  if (await alreadyProcessed(event.id)) return new Response('ok');
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status === 'paid') await markOrderPaid(session.metadata?.order_id, session.id);
  }
  await recordProcessed(event.id);
  return new Response('ok');
}
```

## Stripe, Express

```js
app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).send('Invalid signature');
  }
  // de-duplicate on event.id, then handle
  res.json({ received: true });
});
```

Register this route **before** `app.use(express.json())`, or the body will already be parsed.

## Stripe, Supabase Edge Function (Deno)

```ts
import Stripe from 'npm:stripe';
const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!);
const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  const raw = await req.text();
  try {
    const event = await stripe.webhooks.constructEventAsync(
      raw, req.headers.get('stripe-signature')!, Deno.env.get('STRIPE_WEBHOOK_SECRET')!, undefined, cryptoProvider,
    );
    // de-duplicate on event.id, then handle
    return new Response('ok');
  } catch {
    return new Response('Invalid signature', { status: 400 });
  }
});
```

## Lemon Squeezy (Node)

```js
import crypto from 'node:crypto';

export async function POST(req) {
  const raw = await req.text();
  const digest = crypto.createHmac('sha256', process.env.LEMONSQUEEZY_WEBHOOK_SECRET).update(raw).digest('hex');
  const sig = req.headers.get('x-signature') || '';
  if (sig.length !== digest.length || !crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(sig))) {
    return new Response('Invalid signature', { status: 400 });
  }
  const event = JSON.parse(raw);
  // de-duplicate, then handle event.meta.event_name === 'order_created'
  return new Response('ok');
}
```

## Razorpay (Node)

```js
import crypto from 'node:crypto';

const expected = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
const received = String(req.headers['x-razorpay-signature'] || '');
const ok = received.length === expected.length &&
  crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
if (!ok) return res.status(400).send('Invalid signature');
```

For checkout callbacks (not webhooks), verify `razorpay_signature` as HMAC-SHA256 of `order_id + "|" + payment_id` with the key secret, on the server.

## Paddle Billing

The `Paddle-Signature` header looks like `ts=1700000000;h1=<hex>`. Compute HMAC-SHA256 of `${ts}:${rawBody}` with the endpoint secret and compare to `h1` with a timing-safe compare. Reject old timestamps (for example older than 5 minutes). The official SDK does this with `paddle.webhooks.unmarshal(rawBody, secret, signature)`.

## PayPal

Call PayPal's verify endpoint from your server with the transmission headers (`paypal-transmission-id`, `paypal-transmission-time`, `paypal-transmission-sig`, `paypal-cert-url`, `paypal-auth-algo`), your `webhook_id` and the event body (`POST /v1/notifications/verify-webhook-signature`). Only continue when `verification_status` is `SUCCESS`. For one-off checkouts, capture the order on the server and trust the capture response, not the browser.

## Local Pakistani gateways (JazzCash, Easypaisa, PayFast)

These gateways sign responses with a hash built from the response fields and your integrity salt or hash key. Recompute the hash on the server with the salt from a server-only env var, compare it, and confirm the amount and order reference match your database before marking the order paid. Follow the exact field order in the merchant integration guide you were given.

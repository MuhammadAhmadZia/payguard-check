---
name: payguard-review
description: "Reviews and fixes payment code (Stripe, PayPal, Lemon Squeezy, Paddle, Razorpay): secret keys in the browser, unverified webhooks, client-set prices. Use when building checkout or webhooks."
license: MIT
metadata:
  author: Ahmad Zia (https://www.ahmadzia.com)
  version: "0.1.0"
  companion-cli: payguard-check
---

# Payment security review

Make sure a store cannot be tricked into giving away orders and that its payment keys stay secret. Review the code, explain each risk in plain words, then fix it using the safe pattern below.

## The safe pattern

Every fix moves the code toward this flow:

1. **Browser** sends product IDs and quantities to the server. Never prices, totals or discount amounts.
2. **Server** loads prices from the database or uses provider price IDs, validates coupons server-side, creates the checkout or order, and returns a URL or client token.
3. **Provider** takes the payment on its own page or widget.
4. **Webhook** on the server verifies the signature against the raw request body, skips events it has already processed (by event ID), and only then marks the order paid and fulfils it.
5. **Success page** only reads and shows the status. It never writes it.

## Step 1: Run the scanner (if Node.js 18+ is available)

```bash
npx payguard-check@latest .
```

Use `--json` to parse results. If you cannot run commands, skip to Step 2 and do it by reading code.

## Step 2: Read the payment code yourself

The scanner is pattern-based. Confirm or dismiss each finding, and look for what it cannot see:

1. **Find the money paths.** Search for `stripe`, `paypal`, `lemonsqueezy`, `paddle`, `razorpay`, `checkout`, `webhook`, `payment`, `order`. List: where checkout is created, where the webhook lives, where orders become "paid", where fulfilment happens (emails, downloads, stock).
2. **Client or server?** Code in components, pages (not `pages/api`), `"use client"` files and Vite `src/` runs in the browser. API routes, `route.ts`, server actions, `+server.ts`, Netlify or Supabase functions run on the server. Secrets, server SDKs and price calculation belong only on the server.
3. **Env vars.** Any payment secret behind `NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `REACT_APP_`, `EXPO_PUBLIC_`, `NUXT_PUBLIC_` or `GATSBY_` is shipped to every visitor.
4. **Price trust.** Follow the amount passed to the provider back to its source. If any part of it (price, total, discount, shipping, currency, quantity limits) comes from the request without a server-side lookup or check, it is tamperable.
5. **Webhook.** Confirm signature verification with the provider's method, on the raw body, with the secret from a server-only env var. Confirm it rejects with 400 on failure, de-duplicates by event ID, and handles retries safely.
6. **Fulfilment.** Make sure nothing marks an order paid, sends a download link or grants a subscription outside the verified webhook.
7. **Refunds and admin.** Check refund or admin endpoints require an authenticated admin, not just a hidden URL.

## Step 3: Report

Most severe first, with file and line, one sentence on the real-world abuse ("a buyer can edit the price to 1 and pay 1"), and the fix.

| Severity | Examples |
|---|---|
| Critical | Secret key or webhook secret in the browser; webhook with no signature check |
| High | Price or discount from the client; order marked paid from the browser; unauthenticated refund endpoint |
| Medium | Signature checked on parsed JSON; test or sandbox keys in production |
| Low | No de-duplication of webhook events |

## Step 4: Fix

Use the provider-specific snippets in [references/webhooks.md](references/webhooks.md) and [references/checkout.md](references/checkout.md). Adapt them to the project's framework and existing helpers; do not paste blindly.

Always end by telling the user which keys must be **rotated** in which dashboard (every secret that was ever in client code or git history), and to set the webhook secret in the host's server-only environment settings.

After fixing, run `npx payguard-check .` again and show the before and after.

## Do not

- Do not "hide" keys with base64, obfuscation or splitting strings. A key the browser can read is public.
- Do not disable signature verification to fix a failing webhook. Fix the raw body handling instead.
- Do not trust `session_id` or `paymentId` from the success URL to mark orders paid. Look it up via the provider API on the server, or wait for the webhook.

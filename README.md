# payguard-check

<!-- badges -->
[![npm](https://img.shields.io/npm/v/payguard-check?color=3a7a4e&label=npm)](https://www.npmjs.com/package/payguard-check) [![CI](https://github.com/MuhammadAhmadZia/payguard-check/actions/workflows/ci.yml/badge.svg)](https://github.com/MuhammadAhmadZia/payguard-check/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-0d2018)](LICENSE) [![Agent skill](https://img.shields.io/badge/agent%20skill-payguard--review-c5dfc9)](skills/payguard-review/SKILL.md) [![Guide](https://img.shields.io/badge/guide-ahmadzia.com-3a7a4e)](https://www.ahmadzia.com/tools/payguard-check)

**Payment security check for vibe-coded stores.** AI app builders wire up Stripe in minutes, and often get the dangerous parts wrong. payguard-check reads your project and flags the mistakes that let people pay nothing, get free orders or steal your payment keys.

```bash
npx payguard-check
```

Runs offline inside your project folder. Nothing is uploaded.

Works with **Stripe, PayPal, Lemon Squeezy, Paddle and Razorpay**, and recognises secrets for **JazzCash, Easypaisa and PayFast**. Understands Next.js (App and Pages Router), Vite/React, SvelteKit, Nuxt, Astro, Express, Netlify Functions and Supabase Edge Functions.

## What it catches

| Problem | Why it hurts | Severity |
|---|---|---|
| Secret keys (`sk_live_`, `whsec_`, PayPal or Razorpay secrets) in browser code | Anyone can refund, charge or read your customers' payments | Critical |
| Payment secrets behind `NEXT_PUBLIC_`, `VITE_`, `PUBLIC_` and similar env prefixes | Those prefixes copy the value into the JS every visitor downloads | Critical |
| Webhook handlers that never verify the signature | Anyone can POST a fake "payment succeeded" event and get free orders | Critical |
| Razorpay callbacks that never check `razorpay_signature`, JazzCash responses that never check `pp_SecureHash` | Anyone can post a fake success response | Critical |
| Webhooks that verify only when the secret is set, and otherwise read the event from the body | One missing environment variable in production switches verification off. Stripe's own samples are written this way, so copied code often is | High |
| Card number or CVC fields in your own form | Card data touches your code: full PCI DSS scope (SAQ D) instead of SAQ A | High |
| Prices, totals or discounts read from the request body | A buyer can edit the price in DevTools and pay 1 rupee for anything | High |
| Orders marked "paid" from the success page or browser code | Visiting the success URL without paying unlocks the order | High |
| Server SDKs (`stripe`, `razorpay`, PayPal server SDK) imported in client code | Signals secret logic in the browser, or a broken build | High |
| Secret keys hardcoded in server code | They live forever in git history | High |
| Stripe webhook verifying a parsed JSON body | Signature checks fail, which tempts people to remove them | Medium |
| Test keys or sandbox URLs in a production build | Real customers cannot pay | Medium |
| Webhooks that do not de-duplicate events | Provider retries can fulfil one order twice | Low |

Each finding includes the file, line and a concrete fix.

## Accuracy

On 4 Dec 2026 I ran it on Stripe's official samples (stripe-samples/checkout-one-time-payments and stripe-samples/accept-a-payment, both multi-language) and on vercel/nextjs-subscription-payments. The first run flagged React components and a PHP page as unverified webhooks because their comments and page text mention `payment_intent.succeeded`; webhook detection now needs a request handler and a quoted event name, and verification is recognised in Node, Python, Ruby, PHP and Go. The rerun reports, correctly, 20 handlers in the samples that read the event straight from the body when the signing secret is not configured, and that no sample de-duplicates events. vercel/nextjs-subscription-payments verifies strictly; only the de-duplication note remains.

## Usage

```bash
# inside your project
npx payguard-check

# or point it at a folder
npx payguard-check ./my-store

# Markdown report to share
npx payguard-check --md payment-review.md

# CI: fail the build on high or critical issues
npx payguard-check --fail-on high
```

| Option | What it does |
|---|---|
| `--json` | Machine-readable output |
| `--md <file>` | Also write a Markdown report |
| `--fail-on <level>` | `critical`, `high`, `medium` or `low`. Default `high` |
| `--include-tests` | Also scan test and fixture files (skipped by default) |

### From code

```js
import { scanProject, checkFile } from 'payguard-check';

const result = await scanProject('./my-store');
```

## The safe pattern in one picture

1. The browser sends **product IDs and quantities** to your server. Never prices.
2. Your server loads prices from the database (or uses Stripe Price IDs), creates the checkout session and returns its URL.
3. The customer pays on the provider's page.
4. The provider calls your **webhook**. The webhook verifies the signature using the raw request body, checks it has not seen `event.id` before, and only then marks the order paid.
5. The success page only **shows** the status. It never changes it.

## Use it with your AI coding agent

The matching agent skill, **payguard-review**, teaches Claude, ChatGPT, Codex, Cursor and other agents to review and fix payment code using this pattern:

```bash
npx skills add MuhammadAhmadZia/payguard-check --skill payguard-review
```

## Sustainable Development Goals

This tool supports **SDG target 8.10** (expand access to banking, insurance and financial services for all) and **target 8.3** (growth of micro, small and medium enterprises). Small merchants, including those on JazzCash, Easypaisa and Razorpay, can now take card and wallet payments online in a day. A free check that their integration cannot be tricked into free orders, and does not pull them into full PCI DSS scope by accident, makes digital payments safer for the smallest businesses and their customers.

## Limits

These are pattern-based checks, so they can miss unusual code and sometimes flag safe code. Treat every finding as "look here", not as proof. Payment flows that move real money deserve a human review; see [ahmadzia.com](https://www.ahmadzia.com).

Also try [storeguard](https://www.npmjs.com/package/vibe-storeguard) to scan the live site for leaked keys and open databases.

## About

Built by [Ahmad Zia](https://www.ahmadzia.com), an AI and e-commerce consultant. MIT licensed.

<!-- ahmadzia-links -->
## Guide, help and author

- **Full guide with examples and FAQs:** [www.ahmadzia.com/tools/payguard-check](https://www.ahmadzia.com/tools/payguard-check)
- **Background reading:** [Agent skills explained: SKILL.md, Claude skills vs MCP](https://www.ahmadzia.com/blog/agent-skills-explained-ecommerce)
- **All 30 free tools and agent skills:** [ahmadzia.com/tools](https://www.ahmadzia.com/tools) · [ahmadzia.com/skills](https://www.ahmadzia.com/skills)
- **Want it set up, fixed or tuned for your store?** [Book a free call](https://www.ahmadzia.com/contact)

Built by **[Ahmad Zia](https://www.ahmadzia.com)** (Muhammad Ahmad Zia), an AI consultant for ecommerce since 2020 and green AI researcher at the University of Lahore. [Research](https://www.ahmadzia.com/research) · [Google Scholar](https://scholar.google.com/citations?user=sqjdX2EAAAAJ&hl=en) · [ORCID](https://orcid.org/0000-0002-3208-6246) · [LinkedIn](https://www.linkedin.com/in/muhammad-ahmadzia/) · [GitHub](https://github.com/MuhammadAhmadZia)
<!-- /ahmadzia-links -->

## More AI and store security tools

- [shopbot-shield](https://github.com/MuhammadAhmadZia/shopbot-shield): Prompt injection protection for ecommerce chatbots and AI shopping assistants
- [model-file-guard](https://github.com/MuhammadAhmadZia/model-file-guard): Scan pickle, PyTorch, joblib and other ML model files for hidden code before you load them
- [llm-store-review](https://github.com/MuhammadAhmadZia/llm-store-review): Security review of AI chatbots and agents in your code, mapped to the OWASP LLM Top 10 2026
- [rag-content-guard](https://github.com/MuhammadAhmadZia/rag-content-guard): Find hidden instructions and poisoned documents before they reach your RAG index or AI agent
- [storeguard](https://github.com/MuhammadAhmadZia/storeguard): Free security scanner for vibe-coded online stores

All 30 tools and agent skills: [github.com/MuhammadAhmadZia](https://github.com/MuhammadAhmadZia) · [ahmadzia.com/tools](https://www.ahmadzia.com/tools)

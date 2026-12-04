# Changelog

## 0.1.0 (unreleased)

- First release: client-side payment secrets, public env prefixes, unverified webhooks (Stripe, PayPal, Lemon Squeezy, Paddle, Razorpay), raw-body and idempotency checks, client-supplied prices and discounts, orders marked paid from the browser, test mode in production builds.
- Re-check (4 Dec 2026): webhook verification recognised in Python, Ruby, PHP, Go and .NET styles and for Stripe v2 thin events; webhook detection needs a request handler and a quoted event name (comments and page text no longer count); React components in src/ are client code.
- New rules: verification that switches off when the secret is unset (as in Stripe's samples), Razorpay `razorpay_signature` and JazzCash `pp_SecureHash` not verified, raw card fields in your own form (PCI DSS scope).

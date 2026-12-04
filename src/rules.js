// Heuristic rules for payment integrations. Each rule looks at one file at a time.
// A file is classified as 'client', 'server' or 'unknown' first, because the same
// line of code can be fine on the server and a leak in the browser.

const SERVER_PATH = /(^|\/)(api|server|functions|netlify\/functions|supabase\/functions|edge|actions|routes\/api|backend|webhooks?|lambda|workers?)(\/|$)|\.server\.[jt]sx?$|(^|\/)route\.[jt]s$|(^|\/)\+server\.[jt]s$|(^|\/)middleware\.[jt]s$/i;
const CLIENT_PATH = /(^|\/)(components|hooks|views|screens|pages(?!\/api)|ui|widgets)(\/|$)|\.(vue|svelte)$|(^|\/)page\.[jt]sx$|(^|\/)\+page\.svelte$|(^|\/)src\/(main|App)\.[jt]sx?$/i;
const BUILD_DIR = /(^|\/)(dist|build|out|\.next\/static|\.output\/public|\.vercel\/output\/static)(\/|$)/;

export function classify(path, text) {
  if (/^\s*['"]use client['"]/m.test(text)) return 'client';
  if (/^\s*['"]use server['"]/m.test(text)) return 'server';
  if (BUILD_DIR.test(path) && /\.m?js$/.test(path)) return 'client';
  if (SERVER_PATH.test(path)) return 'server';
  if (CLIENT_PATH.test(path)) return 'client';
  if (/import\.meta\.env\.VITE_|process\.env\.(NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC)_/.test(text) && /(useState|useEffect|onClick|document\.|window\.)/.test(text)) return 'client';
  // React components (Create React App and Vite keep them in src/ without a components/ folder).
  if (/\.[jt]sx$/.test(path) && /from\s+['"]react['"]|\buse(?:State|Effect|Stripe|Elements)\s*\(/.test(text) && /return\s*\(?\s*</.test(text)) return 'client';
  return 'unknown';
}

// Secrets that must never reach the browser. Literal values and env var names.
const SECRET_LITERALS = [
  { re: /\b[sr]k_live_[A-Za-z0-9]{20,}\b/g, label: 'Stripe live secret key', provider: 'Stripe', severity: 'critical' },
  { re: /\b[sr]k_test_[A-Za-z0-9]{20,}\b/g, label: 'Stripe test secret key', provider: 'Stripe', severity: 'high' },
  { re: /\bwhsec_[A-Za-z0-9]{24,}\b/g, label: 'Stripe webhook signing secret', provider: 'Stripe', severity: 'critical' },
];
const SECRET_ENV_NAMES = /\b(?:process\.env|import\.meta\.env|Deno\.env\.get\(\s*['"])\.?([A-Z0-9_]*(?:STRIPE_SECRET|STRIPE_SK|STRIPE_RESTRICTED|STRIPE_WEBHOOK_SECRET|PAYPAL_(?:CLIENT_)?SECRET|PAYPAL_SECRET|LEMON_?SQUEEZY_(?:API_KEY|WEBHOOK_SECRET|SIGNING_SECRET)|PADDLE_(?:API_KEY|WEBHOOK_SECRET|SECRET)|RAZORPAY_(?:KEY_)?SECRET|RAZORPAY_WEBHOOK_SECRET|JAZZCASH_(?:PASSWORD|INTEGRITY_SALT|HASH_KEY)|EASYPAISA_(?:HASH_KEY|SECRET)|PAYFAST_(?:SECURED_KEY|PASSPHRASE|MERCHANT_KEY))[A-Z0-9_]*)/g;

const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|PUBLIC_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|GATSBY_)/;

// Webhook detection and verification markers per provider.
const WEBHOOK_EVENTS = /(checkout\.session\.completed|payment_intent\.succeeded|invoice\.paid|charge\.succeeded|customer\.subscription\.|PAYMENT\.CAPTURE\.COMPLETED|CHECKOUT\.ORDER\.APPROVED|order_created|subscription_created|transaction\.completed|payment\.captured|order\.paid)/;
const VERIFY_MARKERS = {
  // Node constructEvent, Python/Ruby construct_event, Go ConstructEvent, .NET EventUtility.ConstructEvent, v2 thin events.
  Stripe: /(construct_?Event(Async)?\s*\(|webhooks\.signature|stripe-signature|HTTP_STRIPE_SIGNATURE|parseThinEvent|parseEventNotification)/i,
  PayPal: /(verify-webhook-signature|verifyWebhookSignature|paypal-transmission-sig)/i,
  'Lemon Squeezy': /(x-signature[\s\S]{0,400}(createHmac|timingSafeEqual|crypto\.subtle)|(createHmac|timingSafeEqual|crypto\.subtle)[\s\S]{0,400}x-signature)/i,
  Paddle: /(paddle-signature|isSignatureValid|webhooks\.unmarshal|unmarshal\s*\()/i,
  Razorpay: /(validateWebhookSignature|x-razorpay-signature)/i,
};

function providerOf(text) {
  if (/stripe/i.test(text)) return 'Stripe';
  if (/paypal/i.test(text)) return 'PayPal';
  if (/lemon\s?squeezy|lemonsqueezy/i.test(text)) return 'Lemon Squeezy';
  if (/paddle/i.test(text)) return 'Paddle';
  if (/razorpay/i.test(text)) return 'Razorpay';
  return null;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/**
 * Run all rules on a single file.
 * @returns {Array<{id,severity,title,location,evidence?,fix}>}
 */
export function checkFile(path, text) {
  const findings = [];
  const kind = classify(path, text);
  const at = (i) => `${path}:${lineOf(text, i)}`;

  // 1. Secret literals anywhere in client code. In server code, still flag live keys hardcoded.
  for (const s of SECRET_LITERALS) {
    s.re.lastIndex = 0;
    let m;
    while ((m = s.re.exec(text)) !== null) {
      if (kind === 'server') {
        findings.push({ id: 'secret-hardcoded', severity: 'high', title: `${s.label} is hardcoded in server code`, location: at(m.index),
          evidence: m[0].slice(0, 12) + '…', fix: `Move it to a server-only environment variable and rotate it in the ${s.provider} dashboard, since it is now in your git history.` });
      } else {
        findings.push({ id: 'secret-in-client', severity: s.severity, title: `${s.label} in ${kind === 'client' ? 'browser' : 'possibly browser'} code`, location: at(m.index),
          evidence: m[0].slice(0, 12) + '…', fix: `Rotate the key in the ${s.provider} dashboard now, then call ${s.provider} only from a server route or edge function.` });
      }
    }
  }

  // 2. Secret env vars read in client code, or exposed via public prefixes.
  SECRET_ENV_NAMES.lastIndex = 0;
  let e;
  while ((e = SECRET_ENV_NAMES.exec(text)) !== null) {
    const name = e[1];
    if (PUBLIC_PREFIX.test(name)) {
      findings.push({ id: 'secret-public-env', severity: 'critical', title: `${name} is a payment secret behind a public env prefix`, location: at(e.index),
        fix: 'Public prefixes are inlined into the browser bundle. Remove the prefix, read it only on the server, and rotate the secret.' });
    } else if (kind === 'client') {
      findings.push({ id: 'secret-env-in-client', severity: 'high', title: `${name} is read in client code`, location: at(e.index),
        fix: 'Move this call to a server route. In the browser this value is either undefined (and the payment breaks) or it leaks.' });
    }
  }

  // 3. Stripe Node SDK or other secret SDKs imported in client code.
  if (kind === 'client') {
    const sdk = /(?:from\s+['"](stripe|@paypal\/checkout-server-sdk|@paypal\/paypal-server-sdk|razorpay|@lemonsqueezy\/lemonsqueezy\.js|@paddle\/paddle-node-sdk)['"]|require\(\s*['"](stripe|razorpay|@paypal\/checkout-server-sdk)['"]\s*\))/.exec(text);
    if (sdk) {
      findings.push({ id: 'server-sdk-in-client', severity: 'high', title: `Server-side payment SDK "${sdk[1] || sdk[2]}" imported in browser code`, location: at(sdk.index),
        fix: 'Use the browser SDK instead (for Stripe: @stripe/stripe-js with the publishable key) and keep the server SDK in API routes.' });
    }
  }

  // 4. Webhooks without signature verification. Comments do not count (samples mention event names in prose).
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/^\s*#[^\n]*/gm, '');
  const handlesRequests = kind === 'server' || /export\s+(?:async\s+)?(?:function\s+)?(?:POST|default)|app\.(?:post|route)\(|router\.post\(|@app\.(?:post|route)|\bpost\s+['"]\/|def\s+\w+|func\s+\w+\s*\(\s*w\s+http|Deno\.serve|addEventListener\(\s*['"]fetch|exports\.handler|<\?php/.test(code);
  // Event names must appear as string literals (an event comparison), not in page text or prose.
  const quotedEvent = new RegExp(`['"\`]${WEBHOOK_EVENTS.source}`);
  const looksLikeWebhook = (kind !== 'client') && handlesRequests && (/webhook/i.test(path) || /webhook/i.test(code)) && quotedEvent.test(code);
  if (looksLikeWebhook) {
    const provider = providerOf(path + '\n' + text) || 'payment provider';
    const marker = VERIFY_MARKERS[provider];
    const verified = marker ? marker.test(text) : Object.values(VERIFY_MARKERS).some((r) => r.test(text));
    const ev = WEBHOOK_EVENTS.exec(text) || WEBHOOK_EVENTS.exec(code);
    if (!verified) {
      findings.push({ id: 'webhook-unverified', severity: 'critical', title: `${provider} webhook handler does not verify the signature`, location: at(ev.index),
        fix: provider === 'Stripe'
          ? 'Use stripe.webhooks.constructEvent(rawBody, req.headers["stripe-signature"], STRIPE_WEBHOOK_SECRET) and reject the request if it throws. Without it anyone can POST a fake "paid" event.'
          : `Verify the ${provider} webhook signature with your webhook secret before trusting the event. Without it anyone can POST a fake "paid" event.` });
    } else {
      // Stripe's own samples verify only when a secret is configured and otherwise read the event from the body.
      // Copied as is, a missing environment variable in production turns verification off silently.
      const vm = marker ? marker.exec(code) : null;
      const after = vm ? code.slice(vm.index, vm.index + 1500) : '';
      const fallback = /construct_from\s*\(|Event\.constructFrom\s*\(/i.exec(code)
        || (/\belse\b\s*(?:\{|:)?([\s\S]{0,400})/.exec(after) && /(req|request)\.body|request\.get_json|json\.loads|JSON\.parse\(\s*(?:payload|body|req)|json_decode|request_data|params\[/.test(/\belse\b\s*(?:\{|:)?([\s\S]{0,400})/.exec(after)[1]) ? { index: vm.index } : null);
      if (fallback) {
        findings.push({ id: 'webhook-verification-optional', severity: 'high', title: `${provider} webhook trusts unverified events when the signing secret is not set`, location: at(fallback.index),
          fix: 'Remove the fallback branch. If the webhook secret is missing, return an error (and fail at start-up) instead of reading the event from the body: otherwise one missing environment variable in production lets anyone post a fake "paid" event.' });
      }
      if (provider === 'Stripe' && /constructEvent/.test(text) && /(req|request)\.json\(\)|express\.json\(\)|JSON\.stringify\((req|request)\.body\)/.test(text) && !/(\.text\(\)|arrayBuffer\(\)|raw\(|rawBody|bodyParser:\s*false|express\.raw)/.test(text)) {
        findings.push({ id: 'webhook-parsed-body', severity: 'medium', title: 'Stripe webhook verifies a parsed JSON body instead of the raw body', location: at(ev.index),
          fix: 'Signature checks need the exact raw bytes. Use await req.text() (App Router), express.raw({type: "application/json"}), or disable the body parser for this route.' });
      }
      if (!/(event\.id|evt\.id|idempoten|processed_events|webhook_events|already processed|on conflict)/i.test(text)) {
        findings.push({ id: 'webhook-no-idempotency', severity: 'low', title: `${provider} webhook does not appear to de-duplicate events`, location: at(ev.index),
          fix: 'Providers retry deliveries. Store event.id (for example in a processed_events table with a unique key) and skip events you have already handled, so an order is not fulfilled twice.' });
      }
    }
  }

  // 5. Prices, totals or discounts taken from the client when creating a payment.
  if (kind !== 'client') {
    const createsPayment = /(checkout\.sessions\.create|paymentIntents\.create|orders\.create|createCheckout|purchase_units|razorpay.*orders\.create|transactions\.create|price_data)/i.test(text);
    if (createsPayment) {
      const tamper = /(unit_amount|amount|value|price|total)\s*:\s*(?:Number\(|parseFloat\(|parseInt\(|Math\.round\()?\s*(?:req\.body|request\.body|body|input|data|params|payload|args|formData\.get\()\s*[.[(]?\s*['"]?(?:[\w.]*?)(amount|price|total|value|cost|discount)/i.exec(text)
        || /(req\.body|body|input|data|payload)\.(discount|discountAmount|coupon_amount|couponValue|finalPrice|totalPrice|total)\b/i.exec(text);
      if (tamper) {
        findings.push({ id: 'client-price-trust', severity: 'high', title: 'Payment amount appears to come from the request body', location: at(tamper.index),
          evidence: tamper[0].slice(0, 80),
          fix: 'Never trust prices, totals or discounts sent by the browser. Send only product IDs and quantities, then load prices from your database (or use Stripe Price IDs) and compute the total on the server.' });
      }
    }
  }

  // 6. Orders marked as paid from the browser (success page) instead of a webhook.
  if (kind === 'client') {
    const paidUpdate = /from\(\s*['"](orders|payments|subscriptions|purchases)['"]\s*\)\s*\.(update|insert|upsert)\([\s\S]{0,300}?(paid|payment_status|status\s*:\s*['"](paid|completed|succeeded))/i.exec(text)
      || /(fetch|axios\.\w+)\(\s*['"`][^'"`]*(mark-?paid|confirm-?payment|complete-?order|fulfil)/i.exec(text);
    if (paidUpdate) {
      findings.push({ id: 'paid-from-client', severity: 'high', title: 'Order appears to be marked paid from browser code', location: at(paidUpdate.index),
        fix: 'Anyone can open the success page or replay this request without paying. Mark orders paid only inside a verified payment webhook on the server.' });
    }
  }

  // 7. Test mode or sandbox shipped in a production build.
  if (BUILD_DIR.test(path)) {
    const t = /\bpk_test_[A-Za-z0-9]{10,}/.exec(text) || /sandbox\.paypal\.com|[?&]client-id=sb\b|sandbox-api\.paddle\.com|lmsqueezy\.com\/[\w/]*test/.exec(text);
    if (t) {
      findings.push({ id: 'test-mode-in-build', severity: 'medium', title: 'Production build contains test or sandbox payment configuration', location: path,
        evidence: t[0].slice(0, 20), fix: 'Make sure your production environment uses live keys. Customers cannot pay real money in test mode.' });
    }
  }

  // 8. Razorpay: the checkout callback's signature must be checked on the server before an order counts as paid.
  if (kind !== 'client' && /razorpay_payment_id/.test(code) && /razorpay_signature/.test(code)
    && !/validatePaymentVerification|verify_payment_signature|createHmac|hmac\.new|hash_hmac|crypto\.subtle/i.test(code)) {
    const i = code.search(/razorpay_signature/);
    findings.push({ id: 'razorpay-signature-unverified', severity: 'critical', title: 'Razorpay payment callback reads razorpay_signature but never verifies it', location: at(i),
      fix: 'Verify HMAC_SHA256(order_id + "|" + razorpay_payment_id, key_secret) equals razorpay_signature (validatePaymentVerification in the Node SDK, utility.verify_payment_signature in Python) before marking the order paid.' });
  }

  // 9. JazzCash: the response's pp_SecureHash must be recomputed with the integrity salt.
  if (kind !== 'client' && /pp_ResponseCode/.test(code) && !/pp_SecureHash[\s\S]{0,600}(createHmac|hash_hmac|hmac|HMACSHA256|sha256)|(createHmac|hash_hmac|hmac|HMACSHA256)[\s\S]{0,600}pp_SecureHash/i.test(code)) {
    const i = code.search(/pp_ResponseCode/);
    findings.push({ id: 'jazzcash-hash-unverified', severity: 'critical', title: 'JazzCash response is trusted without checking pp_SecureHash', location: at(i),
      fix: 'Recompute the HMAC-SHA256 of the sorted response fields with your integrity salt and compare it to pp_SecureHash (in constant time) before treating pp_ResponseCode 000 as paid. Otherwise anyone can post a fake success response.' });
  }

  // 10. Raw card numbers in your own form: the whole site falls into full PCI DSS scope (SAQ D instead of SAQ A).
  if (kind === 'client') {
    const card = /<input[^>]*(?:name|id|autoComplete|autocomplete)\s*=\s*\{?\s*['"](?:card[-_]?number|cardnumber|cc-number|cc_number|cvc|cvv|cc-csc)['"]/i.exec(text)
      || /\b(?:cardNumber|card_number|cvv|cvc)\s*:\s*(?:e\.target|values?\.|form\.|state\.)/.exec(text);
    if (card && !/CardElement|PaymentElement|CardNumberElement|@stripe\/react-stripe-js|elements\.create|braintree-web|hosted-?fields|card-fields|Checkout\.(?:open|create)|paypal\.CardFields/i.test(text)) {
      findings.push({ id: 'raw-card-form', severity: 'high', title: 'Card number or CVC is collected in your own form', location: at(card.index),
        fix: "Use the provider's hosted fields or embedded checkout (Stripe Payment Element, PayPal Card Fields, Braintree Hosted Fields) so card data never touches your code. Handling raw card numbers puts the whole site in full PCI DSS scope (SAQ D) instead of the short SAQ A." });
    }
  }

  return findings;
}

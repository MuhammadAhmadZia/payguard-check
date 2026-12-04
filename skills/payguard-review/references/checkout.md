# Creating checkouts without trusting the browser

## Stripe Checkout with prices from your database

```ts
// app/api/checkout/route.ts (server)
export async function POST(req: Request) {
  const { items } = await req.json(); // [{ productId, quantity }]
  const ids = items.map((i) => i.productId);
  const products = await db.products.findMany({ where: { id: { in: ids }, active: true } });

  const line_items = items.map((i) => {
    const p = products.find((x) => x.id === i.productId);
    if (!p) throw new Error('Unknown product');
    const quantity = Math.min(Math.max(1, Math.floor(i.quantity)), 10); // clamp
    return { price: p.stripePriceId, quantity };
  });

  const order = await db.orders.create({ data: { status: 'pending', items } });
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items,
    metadata: { order_id: order.id },
    success_url: `${process.env.SITE_URL}/success?order=${order.id}`,
    cancel_url: `${process.env.SITE_URL}/cart`,
  });
  return Response.json({ url: session.url });
}
```

If you must use `price_data`, set `unit_amount` from the product row (`p.priceCents`), never from the request.

## Coupons

Validate coupon codes on the server against your coupons table (active, not expired, usage limit). Better: create the coupon in Stripe and pass `discounts: [{ promotion_code: id }]` or `allow_promotion_codes: true`. Never accept a discount amount or percentage from the client.

## Success page

```ts
// Show status only
const { data } = await supabase.from('orders').select('status').eq('id', orderId).single();
```

If the webhook has not arrived yet, show "Payment received, confirming your order" and poll. Do not update the order here.

## Supabase RLS for orders

```sql
alter table public.orders enable row level security;
create policy "read own orders" on public.orders for select using (auth.uid() = user_id);
-- no insert/update policies for clients: only the server (service role) writes orders
```

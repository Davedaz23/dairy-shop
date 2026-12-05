# Architecture

    Telegram ──webhook──────────────────────────▶ Express API (Render) ──▶ PostgreSQL (Neon)
    Mini App /shop ─┐                                 ▲
    Staff    /admin ┴─▶ Cloudflare Pages ── /api/* proxy

## Decisions
- **Next.js static export** instead of React + Vite (owner's request). No Next server, API routes or server rendering; Express holds all logic. Next routing replaces React Router. Detail pages must use query strings (`/orders/view/?id=`), since a static export cannot generate pages for unknown ids.
- **One Next app** serves the customer shop and the staff dashboard.
- **`/api` proxy** (Pages Function): `pages.dev` and `onrender.com` are different sites, so a cross-site login cookie would be blocked by some browsers.
- **Walk-in sales are Orders** with `channel = WALK_IN` rather than separate tables, so stock, payments and reports have one code path.
- **Product images** (Phase 2) are resized and stored in PostgreSQL, because Render's disk is temporary.
- shadcn-style components are written in `src/components/ui`.

## Risks and limits
| Risk | Handling |
|---|---|
| Render sleeps after 15 idle minutes; waking takes about a minute | Loading messages. Telegram retries webhooks. No keep-alive pings. |
| Sleeping server runs no timers | Pending notifications and expiry checks run during later requests (Phase 4). |
| Free instance may restart at any time | All state is in PostgreSQL. Rate-limit counters reset, account lockout does not. |
| Neon limits (storage, compute hours) | Small images, small pool, health check does not touch the database. |
| No dependable free backups | Manual `pg_dump`, see Deployment. |
| Overselling | Phase 3: one transaction with conditional stock decrement; database forbids negative stock. |
| Duplicate orders or messages | Unique `Order.idempotencyKey`, `NotificationLog.dedupeKey`, `TelegramUpdate.updateId`. |

## Workflows
Customer: bot → Start Shopping → browse → cart → pickup or delivery → address → payment method → confirm → notifications and tracking.

Staff: new order → confirm → prepare → ready (pickup) or assign and send out (delivery) → delivered. Digital payments are verified by hand.

Order status: `PENDING → CONFIRMED → PREPARING → READY_FOR_PICKUP | OUT_FOR_DELIVERY → DELIVERED`. Cancellation restores stock and is excluded from sales. The point after which customers can no longer cancel is proposed as `CONFIRMED`.

## Plan
All 5 phases are implemented:
1. Foundation: schema, Express API, Telegram & admin auth, hosting configuration.
2. Catalog, stock with FEFO batches, product images in PostgreSQL, dynamic apartments and fees.
3. Customer Mini App ordering, cart quote, checkout transaction, concurrency protection.
4. Order status state machine, deliveries grouped by building, manual payment verification, walk-in sales, database-backed notification outbox, audit log.
5. Sales/delivery/inventory reports (`Africa/Addis_Ababa`), expenses, staff management, CSP headers.

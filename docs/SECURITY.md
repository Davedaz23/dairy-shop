# Security

- Telegram `initData` HMAC-SHA256 checked on the server; rejected after 1 hour. Customer sessions are 1-hour bearer tokens held in memory.
- Staff: bcrypt (cost 12), 15-minute access token in memory, 7-day single-use refresh token (stored as SHA-256) in an HttpOnly, SameSite=Strict, Secure cookie. Reuse revokes the session. Origin is checked on cookie endpoints.
- Five wrong passwords lock the account for 15 minutes; 10 login attempts per IP per 15 minutes; failures are audited.
- Roles and permissions are read from the database on each staff request. Delivery personnel (`deliveries.own`) can only view and update deliveries actively assigned to them and have no access to financial reports, product pricing, or settings.
- Helmet, CORS allowlist, 32 KB JSON body limit (with dedicated 512 KB magic-byte-checked binary upload for product images), strict Zod schemas, generic error messages.
- Webhook requires Telegram's secret-token header; repeated updates are ignored.
- Phone numbers on customer profiles are saved only from a customer's own shared contact; delivery contact phones are stored per delivery address.
- All prices, delivery fees, and order totals are calculated on the server inside database transactions with conditional stock decrements to prevent overselling.
- Administrative actions (price changes, inventory adjustments, order status changes, payment verifications, refunds, delivery assignments, expenses, settings, staff user changes) are recorded in `AuditLog`.
- Frontend `public/_headers` configures `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Strict-Transport-Security`, and `Content-Security-Policy` (`frame-ancestors 'none'` on `/admin/*`, Telegram WebView origins on `/shop/*`).
- No payload encryption beyond HTTPS, so there is no `ENCRYPTION_KEY`. There is no `JWT_REFRESH_SECRET`: refresh tokens are random values, not JWTs.

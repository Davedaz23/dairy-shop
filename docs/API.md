# API

Success: `{"success":true,"data":…}`. Error: `{"success":false,"error":{"code","message"}}`.

## Authentication & Telegram
| Method and path | Auth | Purpose |
|---|---|---|
| GET /api/v1/health | none | Liveness |
| POST /api/v1/auth/telegram `{initData}` | Telegram signature | Customer bearer token |
| GET /api/v1/auth/me | customer | Customer profile |
| POST /api/v1/auth/admin/login `{username,password}` | Origin | Staff access token + refresh cookie |
| POST /api/v1/auth/admin/refresh | cookie + Origin | Rotate refresh token |
| POST /api/v1/auth/admin/logout | cookie + Origin | Revoke session |
| GET /api/v1/auth/admin/me | staff | Staff profile, role, permissions |
| POST /api/v1/telegram/webhook | secret header | Bot commands (`/start`, `/shop`, `/orders`, `/contact`, `/help`) & shared contact |

## Catalog, Inventory & Apartments
| Method and path | Auth | Purpose |
|---|---|---|
| GET /api/v1/categories | public (`?all=1` staff) | List categories |
| POST/PATCH /api/v1/categories | `products.manage` | Create/update category |
| GET /api/v1/units | public | List measurement units |
| POST/PATCH /api/v1/units | `products.manage` | Create/update custom unit |
| GET /api/v1/products | public (`?all=1` staff) | Browse/search products |
| GET /api/v1/products/:id | public | Product detail |
| POST/PATCH /api/v1/products | `products.manage` | Create/update product & price |
| PUT/DELETE /api/v1/products/:id/image | `products.manage` | Upload/remove JPEG/PNG/WebP image |
| GET /api/v1/images/:id | public | Cached product image binary |
| GET /api/v1/inventory | `inventory.manage` / `products.manage` / `reports.view` | Stock levels & active batches |
| GET /api/v1/inventory/movements | `inventory.manage` / `reports.view` | Stock movement history |
| GET /api/v1/inventory/alerts | `dashboard.view` / `inventory.manage` / `reports.view` | Low-stock & expiring batch alerts |
| POST /api/v1/inventory/restock | `inventory.manage` | Purchase/restock (with optional FEFO batch) |
| POST /api/v1/inventory/adjust | `inventory.manage` | Manual adjustment, expired, or damaged stock |
| GET /api/v1/apartments | public (`?all=1` staff) | Buildings, delivery fees, and blocks |
| POST/PATCH /api/v1/apartments | `apartments.manage` | Create/update building & delivery fee |
| POST/PATCH /api/v1/apartments/:id/blocks | `apartments.manage` | Create/update building block/entrance |

## Customers, Cart, Orders, Payments & Deliveries
| Method and path | Auth | Purpose |
|---|---|---|
| GET/POST/DELETE /api/v1/customers/addresses | customer | Manage saved delivery addresses |
| GET /api/v1/customers | `customers.view` | List/search customers |
| POST /api/v1/cart/quote | public | Authoritative backend cart & delivery fee calculation |
| POST /api/v1/orders | customer | Checkout in DB transaction (FEFO stock deduction + outbox) |
| POST /api/v1/orders/walk-in | `sales.walkin` / `orders.manage` | Physical shop walk-in sale |
| GET /api/v1/orders | customer (own) / staff | List orders |
| GET /api/v1/orders/:id | customer (own) / staff | Order detail |
| PATCH /api/v1/orders/:id/status | `orders.manage` | Advance order workflow status |
| POST /api/v1/orders/:id/cancel | customer (`PENDING` only) / `orders.manage` | Cancel order & restore stock |
| POST /api/v1/orders/:id/payment-reference | customer (own) | Attach digital payment reference |
| GET /api/v1/payments/methods | public (`?all=1` staff) | Payment methods |
| POST/PATCH /api/v1/payments/methods | `settings.manage` | Configure payment methods |
| GET /api/v1/payments | `payments.verify` / `orders.manage` / `reports.view` | List payment entries |
| POST /api/v1/payments | `payments.verify` / `orders.manage` / `sales.walkin` | Record cash/manual payment or refund |
| POST /api/v1/payments/:id/verify | `payments.verify` | Verify or reject pending payment |
| GET /api/v1/deliveries | `deliveries.manage` / `deliveries.own` / `orders.manage` | List deliveries (flat + grouped by building) |
| GET /api/v1/deliveries/staff | `deliveries.manage` / `orders.manage` | List assignable delivery staff |
| POST /api/v1/deliveries/:id/assign | `deliveries.manage` | Assign delivery person |
| PATCH /api/v1/deliveries/:id/status | `deliveries.manage` / assigned `deliveries.own` | Mark Out for Delivery, Delivered, or Failed |

## Expenses, Reports, Settings & Staff Users
| Method and path | Auth | Purpose |
|---|---|---|
| GET/POST/DELETE /api/v1/expenses | `expenses.manage` (`GET` also `reports.view`) | Manage shop expenses |
| GET /api/v1/reports/dashboard | `dashboard.view` / `orders.manage` / `sales.walkin` / `reports.view` | Daily business overview + alert flush |
| GET /api/v1/reports/sales | `reports.view` | Daily/weekly/monthly/custom sales by channel, product, category, payment method |
| GET /api/v1/reports/deliveries | `reports.view` | Deliveries by building & status |
| GET /api/v1/settings/public | public | Shop display info & delivery slot config |
| GET/PATCH /api/v1/settings/admin | `settings.manage` | Update shop settings & admin alert chat IDs |
| GET/POST/PATCH /api/v1/admin/users | `users.manage` | Manage staff & delivery personnel accounts |
| GET /api/v1/admin/users/roles | `users.manage` | List available staff roles |

# Database

Source of truth: `backend/prisma/schema.prisma`.

- **Access:** AdminUser → Role ↔ Permission; RefreshToken.
- **Customers:** Customer → CustomerAddress → ApartmentBuilding / ApartmentBlock.
- **Catalog and stock:** ProductCategory, ProductUnit, Product, ProductImage, ProductBatch, InventoryMovement.
- **Sales:** Order (Telegram and walk-in) → OrderItem, OrderStatusHistory, Payment; PaymentMethod.
- **Delivery:** Delivery → DeliveryAssignment, DeliveryStatusHistory.
- **Other:** Expense, NotificationLog, TelegramUpdate, ApplicationSetting, AuditLog.

Money is `NUMERIC(12,2)` ETB, quantities `NUMERIC(12,3)`. Timestamps are `timestamptz` in UTC; display in Africa/Addis_Ababa. Order items snapshot name, unit, category and price; orders snapshot the address. Order numbers display as `DS-000123`.

The migration adds check constraints (no negative stock, totals must add up, no delivery fee without delivery) and one active assignment per delivery.

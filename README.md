# Dairy Shop: Telegram Mini App and delivery management

Next.js (static export) frontend, Express API, Prisma and PostgreSQL.

## Status

| Phase | State |
|---|---|
| 1. Foundation: schema, API, Telegram and admin authentication, hosting config | Built and tested locally |
| 2. Categories, products, units, images, inventory (FEFO), apartments | Built and tested locally |
| 3. Customer ordering: Mini App catalog, cart, checkout, saved addresses | Built and tested locally |
| 4. Orders, deliveries grouped by building, payments, walk-in sales, outbox | Built and tested locally |
| 5. Sales & delivery reports, expenses, staff management, CSP headers | Built and tested locally |

## Run locally (Node 22+, Docker)

    cp backend/.env.example backend/.env      # fill in the <...> values
    docker compose up -d db
    cd backend && npm install
    npm run db:deploy && npm run db:seed      # reads backend/.env
    npm run dev                               # API on :3001 (or PORT in .env)

    cd frontend && npm install && npm run dev # second terminal, :3000

`docker compose up` also runs the API in a container instead of `npm run dev`.
The shop page (`/shop/`) signs in inside Telegram; the staff dashboard (`/admin/`) works in any browser.

## Change the database

Edit `backend/prisma/schema.prisma`, then `npm run db:migrate -- --name what_changed`.
Keep the hand-written constraints at the end of the first migration.

## Test

Tests delete data, so they require a database whose name ends in `_test`.

    docker compose exec db createdb -U dairy dairy_test
    cd backend
    export DATABASE_URL=postgresql://dairy:dairy@localhost:5432/dairy_test
    DIRECT_URL=$DATABASE_URL npm run db:deploy
    DIRECT_URL=$DATABASE_URL npm run db:seed
    npm test

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Security](docs/SECURITY.md) · [API](docs/API.md) · [Deployment](docs/DEPLOYMENT.md)

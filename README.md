# RentalAdmin

Internal web application for managing device rentals, customers, monthly payment schedules, cash receipts (PPD/VPD), and bank statement matching (GPC format).

## Features

- **Customers & Devices:** Full lifecycle management of customers, devices, rental assignments, terminations, and purchases.
- **Billing & Payments:** Whole-crown (CZK) accounting, monthly payment schedules, prorated first months, write-offs/discounts, customer credit ledger, cash payments, and printable/PDF receipts.
- **Bank Statement Import:** Automated parsing and matching of Czech GPC bank statements with duplicate detection and manual pairing workflows.
- **Backups & Restore:** Consistent PostgreSQL + attachment ZIP backups (`rental-full-zip-v2`), encrypted `.backup` archives, Google Drive delivery, HTTPS webhook alerts, and live restore from `.zip` or `.backup`.
- **Access Control & Audit:** Role-based permissions, Argon2 password hashing, TOTP 2FA, and human-readable audit logs.

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite, Lucide React
- **Backend:** Node.js, Fastify v5, TypeScript, Drizzle ORM, PostgreSQL 16
- **Operations:** Docker, Docker Compose, automated weekly & manual backups

## Project Structure

- `src/` – React client application (views, modals/drawers, shared UI components, state context)
- `server/src/` – Fastify API server (routes, domain services, Drizzle migrations)
- `server/ops/` – Operational scripts (backups, restore, admin management, readiness checks)
- `scripts/` – Helper scripts including the interactive production installer (`install-prod.sh`)
- `docs/` – Architecture, design rules, and operational documentation

## Production Installation (One-Line Script)

You can deploy an isolated production instance (even on the same server alongside a DEV environment) using the interactive installer:

```bash
bash <(curl -sSL https://raw.githubusercontent.com/RaulctoCZECH/RentalAdmin/main/scripts/install-prod.sh)
```

*(For a private repository, clone it first with your SSH/deploy key and run `./scripts/install-prod.sh`.)*

The script will:
1. Check prerequisites (`git`, `docker`, `docker compose`, `openssl`, and free disk space).
2. Prompt for your **domain** (e.g., `prod.raulcto.dev`), **local port** (e.g., `3002` to avoid colliding with DEV), **Docker Compose project name**, and **initial admin account** credentials.
3. Ask for an existing `BACKUP_KEY` (or generate a new 32-byte base64 key) and generate strong random secrets into a `chmod 600` `.env.prod` file.
4. Build the production Docker image, start PostgreSQL, run migrations, create the initial admin via `server/ops/admin.mjs`, start `app` and `backup`, and run `ops/readiness.mjs`.
5. Print the reverse-proxy configuration to point `https://<your-domain>` to `http://127.0.0.1:<port>`.

> **Important:** Keep `BACKUP_KEY` from `.env.prod` stored safely (e.g., in a password manager). It is required to decrypt `.backup` archives if you ever migrate to a new server.

## Local Development

### Prerequisites
- Node.js >= 20
- PostgreSQL 16 or Docker

### 1. Start Database
```bash
docker compose up -d postgres
```

### 2. Start Backend
```bash
cd server
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

### 3. Start Frontend
```bash
cp .env.example .env
npm install
npm run dev
```

The frontend runs on `http://localhost:3000` and the API on `http://localhost:3001`.

## Checks & Tests

```bash
# Frontend TypeScript check
npm run lint

# Backend TypeScript check
npm --prefix server exec -- tsc --noEmit -p server/tsconfig.json

# Backend tests
npm --prefix server test
```

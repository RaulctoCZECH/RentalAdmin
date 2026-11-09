# RentalAdmin

Profesionální interní webový systém pro správu pronájmů zařízení, evidenci zákazníků, generování platebních předpisů a párování bankovních transakcí (GPC formát).

## 🚀 Technologie

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite, Lucide React
- **Backend:** Node.js, Fastify v5, TypeScript, Drizzle ORM, PostgreSQL
- **Bezpečnost:** Argon2 password hashing, session management, 2FA (TOTP)
- **Operace:** Docker, Docker Compose, automated backups

## 📂 Struktura projektu

- `src/` – React klientská aplikace (komponenty, views, modaly, stavový kontext)
- `server/src/` – Fastify API server (routy, služby pro výpočty/párování, migrace Drizzle)
- `server/ops/` – Provozní skripty (zálohy, obnova, readiness kontroly)
- `docs/` – Architektonická a projektová dokumentace

## 🛠️ Lokální spuštění

### Požadavky
- Node.js >= 20
- PostgreSQL nebo Docker

### 1. Příprava databáze
```bash
docker compose up -d postgres
```

### 2. Spuštění backendu
```bash
cd server
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

### 3. Spuštění frontendu
```bash
cp .env.example .env
npm install
npm run dev
```

Aplikace poběží na `http://localhost:3000`, API na `http://localhost:3001`.

## 🧪 Testy a kontrola typů

```bash
# TypeScript kontrola frontendu
npm run lint

# Backend testy
npm test
```

# PackCrafter AI

PackCrafter's mission is AI-powered Minecraft modpack generation. The generator is being rebuilt; the public application currently exposes only a coming-soon page and Neon-backed email waitlist.

## Active surface

- `GET /` — waitlist landing page
- `GET /api/health` — runtime health
- `POST /api/waitlist` — validated, deduplicated email signup
- All legacy application APIs — `503` while the rebuild is underway

## Local development

Requirements: Node.js 22 and a Neon Postgres database.

```bash
npm install
cp .env.example .env
```

Apply `neon/migrations/001_create_waitlist.sql` to Neon, set the pooled `DATABASE_URL`, then run:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Validation

```bash
npm run build
npm run typecheck
npm test
```

The historical generator remains in `src/` for redevelopment but is not mounted by the public server.

## Deployment

The application is configured for zero-config Express deployment on Vercel. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Audit

See [AUDIT.md](AUDIT.md) for the repository audit and recovery roadmap.

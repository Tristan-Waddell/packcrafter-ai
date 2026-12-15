# Vercel Deployment Guide

PackCrafter is currently deployed as a waitlist-only Express application. The active runtime serves the landing page, static assets, `GET /api/health`, and `POST /api/waitlist`. All legacy product APIs return `503` until the rebuilt generator is ready.

## Runtime requirements

- Node.js 22
- A Neon Postgres database
- The `DATABASE_URL` environment variable

Supabase, Stripe, Anthropic, and mod-provider credentials are not required for the waitlist deployment.

## Prepare Neon

1. Create or select a Neon project.
2. Open the Neon SQL Editor.
3. Run `neon/migrations/001_create_waitlist.sql`.
4. Copy the pooled connection string from Neon Console → Connect.

## Import into Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Open Vercel and choose **Add New → Project**.
3. Import the repository.
4. Keep the root directory as `./`.
5. Allow Vercel to detect Express. Do not set an output directory.
6. Add `DATABASE_URL` to Production, Preview, and Development environments.
7. Deploy.

Vercel detects `src/index.ts` as the Express entrypoint. `vercel.json` applies launch-gate redirects and security headers to CDN-served static files.

## Validate a preview

Check the generated `vercel.app` URL before assigning a custom domain:

```text
GET  /                         -> 200
GET  /waitlist.css             -> 200
GET  /generate.html            -> redirect to /
GET  /api/health               -> 200
POST /api/waitlist (bad email) -> 400
POST /api/waitlist (real email)-> 200
GET  /api/generate             -> 503
```

Confirm the real email reached Neon:

```sql
SELECT email, source, created_at
FROM waitlist
ORDER BY created_at DESC;
```

## Local Vercel testing

```bash
npm install
npx vercel link
npx vercel env pull .env.local
npx vercel dev
```

The traditional local server remains available with `npm run dev`.

## Production and domain cutover

1. Keep the existing host online while validating the Vercel preview.
2. Merge the tested branch into the configured production branch or run `npx vercel --prod`.
3. Add the custom domain in Vercel before changing DNS.
4. Apply the DNS records Vercel provides at the domain registrar.
5. Verify HTTPS, the waitlist submission, and the Neon row.
6. Retire the old host only after the domain consistently serves Vercel.

## Re-enabling the application

Do not simply remount the legacy routes. Generation currently depends on synchronous work and local artifact storage, which are not appropriate for a Vercel Function. Restore the product only after generation uses durable jobs and object storage. Billing webhook and authentication settings must also be updated to the final production domain at that time.

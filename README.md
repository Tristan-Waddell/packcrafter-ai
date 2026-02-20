# PackCrafter.AI

The next generation of modpack creation. Describe your dream gameplay experience, and let our AI assemble the perfect collection of mods.

## Features

- AI-powered modpack generation based on your description
- Modrinth integration for trusted mod sourcing
- Stability-first pipeline with Safe/Standard modes
- Modern web interface with responsive design
- Multi-platform vision (starting with Minecraft Java Edition)
- Supabase authentication and job tracking

## Documentation

- [Implementation Guide](docs/IMPLEMENTATION_SUMMARY.md) - Deterministic generation pipeline details
- [Deployment Guide](docs/DEPLOYMENT.md) - Production deployment instructions
- [Cleanup Summary](docs/CLEANUP_SUMMARY.md) - Recent codebase cleanup details

## Tech Stack

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js, TypeScript, Express
- AI Integration: Claude (Anthropic API)
- Database: Supabase
- Package Management: npm

## Supported Platforms

- Minecraft Java Edition (Live)
- Hytale (Coming Soon)
- Stardew Valley (Coming Soon)
- Terraria (Coming Soon)
- Valheim (Coming Soon)
- Rimworld (Coming Soon)
- Skyrim (Coming Soon)

## Local Development

### Prerequisites

- Node.js 18.0.0 or higher
- npm or yarn
- Supabase account
- Anthropic API key

### Setup

1. Clone the repository:
   ```bash
   git clone <your-repo-url>
   cd packcrafter_ai
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create environment file:
   ```bash
   cp .env.example .env
   ```

4. Fill in `.env` with your credentials:
   - `ANTHROPIC_API_KEY` - Get from https://console.anthropic.com
   - `SUPABASE_URL` - From your Supabase project settings
   - `SUPABASE_ANON_KEY` - From your Supabase project settings
   - `SUPABASE_SERVICE_ROLE_KEY` - From your Supabase project settings (keep secret!)
   - `MODRINTH_API_KEY` - Optional, for higher rate limits
   - `ALLOWED_ORIGIN` - Not needed in development
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET`
   - `STRIPE_PRICE_ID`

5. Run development server:
   ```bash
   npm run dev
   ```

6. Open http://localhost:3000

### Production Build (Local Testing)

Test the production build locally before deploying:

```bash
# Build the TypeScript code
npm run build

# Run the built server
npm start
```

This simulates how the app will run on Render.

## Deployment to Render

### Option 1: Using render.yaml (Recommended)

This repository includes a `render.yaml` file for Infrastructure as Code deployment.

1. Push your code to GitHub
2. Go to https://render.com and sign in
3. Click "New +" → "Blueprint"
4. Connect your GitHub repository
5. Render will detect `render.yaml` automatically
6. Add the required environment variables in the Render dashboard:
   - `ANTHROPIC_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ALLOWED_ORIGIN` (e.g., `https://your-app.onrender.com`)
   - `MODRINTH_API_KEY` (optional)
7. Click "Apply" to deploy

### Option 2: Manual Setup

1. Push your code to GitHub
2. Go to https://render.com → Dashboard
3. Click "New +" → "Web Service"
4. Connect your GitHub repository
5. Configure the service:
   - **Name**: packcrafter-ai (or your choice)
   - **Region**: Oregon (or closest to you)
   - **Branch**: master (or main)
   - **Runtime**: Node
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start`
   - **Plan**: Starter (or Free)
6. Add environment variables (see above)
7. Under "Advanced":
   - **Health Check Path**: `/api/health`
   - **Auto-Deploy**: Yes
8. Click "Create Web Service"

### Post-Deployment

After deployment completes:

1. Check the health endpoint: `https://your-app.onrender.com/api/health`
2. You should see: `{"status":"ok","timestamp":"...","version":"1.0.0","uptime":{...}}`
3. Update your frontend's API base URL to point to your Render URL
4. Update `ALLOWED_ORIGIN` in Render environment variables to match your frontend domain

## Important Notes

### Ephemeral Filesystem

⚠️ **CRITICAL**: Render uses an ephemeral filesystem. Files written to disk are lost on service restarts, redeploys, or instance changes.

**Current Implementation**:
- Generated `.mrpack` files are temporarily stored in the `output/` directory on disk
- These files persist only during the current instance lifetime
- After download, files can be lost on restart

**Recommended Mitigation**:

For production use, implement persistent storage using one of these options:

1. **Supabase Storage** (Recommended):
   ```typescript
   // After pack generation, upload to Supabase Storage
   const { data, error } = await supabase.storage
     .from('modpacks')
     .upload(`${userId}/${filename}`, fileBuffer);

   // Update job with storage URL instead of local path
   ```

2. **Amazon S3 / R2 / B2**:
   - Add S3-compatible storage client
   - Upload generated packs after creation
   - Return signed download URLs

3. **Database BLOB Storage**:
   - For smaller packs, store directly in Supabase/Postgres as bytea
   - Serve via download endpoint from database

**To implement persistent storage**:
- Modify [src/api/routes.ts:121-135](src/api/routes.ts#L121-L135) (pack generation)
- Modify [src/api/routes.ts:183-220](src/api/routes.ts#L183-L220) (download endpoint)
- Add storage upload after `buildPack()` completes
- Store storage URL in database instead of local path

### Environment Variables

All sensitive values must be set as environment variables in Render:
- Never commit `.env` to git
- Use Render's environment variable dashboard
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS - keep it secret!

### Security

This app includes:
- ✅ Helmet security headers
- ✅ CORS restrictions (production only)
- ✅ Rate limiting on API endpoints
- ✅ Input validation with Zod
- ✅ JWT authentication via Supabase
- ✅ Request size limits

## API Endpoints

- `GET /` - Frontend UI
- `GET /api/health` - Health check with uptime
- `GET /api/config` - Public Supabase config for frontend
- `GET /api/versions` - Available Minecraft versions
- `POST /api/generate` - Generate modpack (requires auth)
- `GET /api/download/:filename` - Download generated pack (requires auth)

## Stability Modes

The generator now supports two stability modes:

1. Safe (default)
2. Standard

Safe mode prioritizes stability by selecting fewer, higher-confidence mods, enforcing allowlists, and blocking alpha/beta versions. Standard mode allows more variety with conservative validation.

### Generate Request (Optional `mode`)

```json
{
  "theme": "magic adventure",
  "mcVersion": "1.20.1",
  "loader": "fabric",
  "modCap": 35,
  "mode": "safe"
}
```

If `mode` is omitted, the server defaults to `safe`.

## Troubleshooting

### Build fails on Render
- Check Node version: Must be 18.0.0+
- Verify all TypeScript compiles: Run `npm run build` locally
- Check build logs for missing dependencies

### Health check failing
- Endpoint: `/api/health`
- Should return 200 status code
- Check server logs in Render dashboard

### CORS errors
- Verify `ALLOWED_ORIGIN` is set correctly in production
- Must match exact origin (including protocol and port)
- Use comma-separated list for multiple origins

### Authentication errors
- Verify all three Supabase env vars are set
- Check Supabase project is active
- Ensure JWT tokens are passed in `Authorization: Bearer <token>` header

## License

This project is licensed under the MIT License. See the LICENSE file for details.

## Contact
For questions or support, please open an issue on GitHub.

---

v1.0.0 - Production Ready

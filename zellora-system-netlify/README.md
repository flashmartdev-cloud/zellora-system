# Zellora System — Netlify + Supabase

Netlify-ready clothing inventory, sales, expense, and ledger application using Supabase Postgres, Authentication, RPC transactions, and Realtime.

## Included

- Supabase-backed stock, sales, expenses, and capital entries
- Email/password sign-in
- Real-time updates across multiple devices
- Atomic sale + stock reduction to prevent overselling
- Atomic refund + stock restoration
- Daily (7 days), weekly (8 weeks), and monthly (12 months) sales-chart filters
- Historical cost snapshots for accurate past profit calculations
- Netlify build configuration in `netlify.toml`

## 1. Create the Supabase database

1. Create a Supabase project.
2. Open **SQL Editor**.
3. Paste and run `supabase-schema.sql`.
4. Open **Authentication → Users → Add user** and create your login email/password.
5. Open **Project Settings → API** and copy:
   - Project URL
   - Publishable key or legacy anon key

Never use the Supabase service-role key in this frontend.

## 2. Deploy to Netlify from GitHub — recommended

1. Upload this project folder to a GitHub repository.
2. In Netlify, choose **Add new project → Import an existing project**.
3. Select the GitHub repository.
4. Netlify reads the included `netlify.toml` automatically:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Node version: `22`
5. Before deploying, add these environment variables in Netlify:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

6. Deploy the site.
7. After changing either environment variable, trigger a new deploy so Vite can include the new values in the build.

## 3. Run locally

```bash
npm install
cp .env.example .env
```

Edit `.env` with the real Supabase URL and key, then run:

```bash
npm run dev
```

Production test:

```bash
npm run build
npm run preview
```

## 4. Manual Netlify drag-and-drop deployment

Environment variables are inserted by Vite during the build. Therefore, build the site locally first:

```bash
npm install
cp .env.example .env
# Add the real Supabase URL and key to .env
npm run build
```

Then drag the generated `dist` folder into Netlify's manual deploy area. Do not drag the source project folder directly.

## Important production notes

- The Supabase publishable/anon key is expected to be visible in browser code. Security is enforced by Supabase Authentication and Row Level Security.
- Never add the service-role key to Netlify or frontend files.
- Product deletion is blocked when sales history exists, preserving reports and refunds.
- Realtime uses Supabase Postgres Changes. The schema script adds the required tables to the `supabase_realtime` publication.
- Keep `.env` private and do not commit it to GitHub.

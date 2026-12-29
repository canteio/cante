# Deploying the demo to Vercel

1. In the Vercel project, set **Root Directory** to `examples/nextjs-demo` (Settings, Build and
   Deployment). Keep "Include files outside the root directory" on.
2. In Supabase, open the **SQL Editor** and run `packages/supabase/sql/001_cante.sql` once. Use a
   project that holds nothing else.
3. In Vercel, add these environment variables for Preview (and Production if used):
   - `DATABASE_URL`: Supabase's **Connect** button, **Transaction pooler** string, with your database
     password filled in. Do not add `sslmode` to it.
   - `DATABASE_CA`: the whole certificate from Supabase **Database settings, SSL Configuration,
     Download certificate**.
   - `CANTE_SECRET`: the output of `openssl rand -hex 32`.
4. Never commit these values or paste them into a chat.
5. Redeploy. Use the branch URL (or set `APP_ORIGIN` to the exact URL you give agents).
6. Agents cannot pass Vercel's login wall. Turn **Deployment Protection** off for this project, or
   test on a domain it does not cover.

Check: `<url>/llms.txt` should return text, and `<url>/auth.md` should name the same URL.

The approval page (`/claim`) does not work when hosted: the demo login is localhost only, so a real
login has to be connected first. Registration, previews and MCP do not need it.

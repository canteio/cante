# Deploying the demo to Vercel

1. In the Vercel project, set **Root Directory** to `examples/nextjs-demo` (Settings, Build and
   Deployment). Keep "Include files outside the root directory" on.
2. Add a Postgres database, for example Neon from the project's **Storage** tab. It must provide
   `DATABASE_URL`. Use a database that holds nothing else.
3. Run `packages/supabase/sql/001_cante.sql` once in the database's SQL editor. Despite the folder
   name, it works on any Postgres.
4. Add the environment variable `CANTE_SECRET`: the output of `openssl rand -hex 32`. Apply it and
   `DATABASE_URL` to Preview (and Production if used).
5. Redeploy. Use the branch URL (or set `APP_ORIGIN` to the exact URL you give agents).
6. Agents cannot pass Vercel's login wall. Turn **Deployment Protection** off for this project, or
   test on a domain it does not cover.

Check: `<url>/llms.txt` should return text, and `<url>/auth.md` should name the same URL.

The approval page (`/claim`) does not work when hosted: the demo login is localhost only, so a real
login has to be connected first. Registration, previews and MCP do not need it.

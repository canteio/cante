# Cante website

Plain HTML, no build step and no database. The `vercel.json` at the repo root tells Vercel to serve
this folder as is, so the Vercel project's Root Directory can stay at the repo root.

Run it locally with any static server, for example `npx serve site`.
The prompt people copy lives in `prompt.js`.

`/playground` runs the real `@canteio/core` in the browser. `playground/cante.js` is built, not
written by hand: after changing core or `scripts/playground/`, run `pnpm build` and
`node scripts/build-playground.mjs`. `pnpm test:static` fails if it is out of date.

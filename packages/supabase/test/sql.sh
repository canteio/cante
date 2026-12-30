#!/usr/bin/env bash
# Apply the migration to a throwaway local Postgres and check limits and grants.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bin=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/pg_ctl 2>/dev/null | tail -1)")}
dir=$(mktemp -d)
as=()
if [ "$(id -u)" = 0 ]; then chown postgres "$dir"; as=(runuser -u postgres --); fi
trap '"${as[@]}" "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
cd "$dir"
"${as[@]}" "$bin/initdb" -D "$dir/data" -A trust -U postgres >/dev/null
"${as[@]}" "$bin/pg_ctl" -D "$dir/data" -o "-k $dir -h ''" -l "$dir/log" -w start >/dev/null
q() { "$bin/psql" -h "$dir" -U postgres -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }
q -c "create role anon; create role authenticated; create role service_role bypassrls;"
for f in "$here"/../sql/*.sql; do q < "$f"; done

# Neon and other plain Postgres: no Supabase roles, and an owner that is not a superuser.
"${as[@]}" "$bin/initdb" -D "$dir/plain" -A trust -U postgres >/dev/null
mkdir "$dir/s2"; [ "$(id -u)" = 0 ] && chown postgres "$dir/s2"
"${as[@]}" "$bin/pg_ctl" -D "$dir/plain" -o "-k $dir/s2 -h ''" -l "$dir/s2/log" -w start >/dev/null
p() { "$bin/psql" -h "$dir/s2" -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }
p -U postgres -c "create role app login; grant create on schema public to app;"
for f in "$here"/../sql/*.sql; do p -U app -d postgres < "$f"; done
DATABASE_URL="postgres://app@/postgres?host=$dir/s2" node "$here/postgres-flow.mjs"
"${as[@]}" "$bin/pg_ctl" -D "$dir/plain" -m immediate stop >/dev/null

limits='[{"key":"a","max":5,"windowSeconds":3600},{"key":"g","max":100,"windowSeconds":3600}]'
# One file per call, named by its number: $RANDOM can repeat in the background jobs.
for i in $(seq 40); do q -c "set role service_role; select public.cante_consume('$limits', 1000000)" > "$dir/r.$i" 2>&1 & done
wait
if grep -hv '^[tf]$' "$dir"/r.*; then echo "FAIL: some concurrent calls errored (above)"; exit 1; fi
allowed=$(cat "$dir"/r.* | grep -c '^t$')
[ "$allowed" = 5 ] || { echo "FAIL: $allowed of 40 concurrent calls allowed, expected 5"; exit 1; }
used=$(q -c "select used from public.cante_counters where key = 'g'")
[ "$used" = 5 ] || { echo "FAIL: refused calls spent the global budget ($used)"; exit 1; }

for role in anon authenticated; do
  if q -c "set role $role; select * from public.cante_accounts" >/dev/null 2>&1; then echo "FAIL: $role can read"; exit 1; fi
  if q -c "set role $role; select public.cante_consume('[]', 0)" >/dev/null 2>&1; then echo "FAIL: $role can execute"; exit 1; fi
done
DATABASE_URL="postgres://postgres@/postgres?host=$dir" NODE_PATH= node "$here/postgres-flow.mjs"
echo "PASS: 5/40 concurrent calls allowed, all-or-nothing budgets, browser roles refused"

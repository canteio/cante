import type { Account, Store, TokenRecord } from "@canteio/core";

/** A `pg` Pool, or anything with the same query method. */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: any[] }>;
}

const columns = {
  createdAt: "created_at",
  expiresAt: "expires_at",
  revokedAt: "revoked_at",
  ownerId: "owner_id",
  claimHash: "claim_hash",
  codeHash: "code_hash",
  codeExpiresAt: "code_expires_at",
  deniedAt: "denied_at",
  clientId: "client_id",
  pendingUntil: "pending_until",
} as const;
type Field = keyof typeof columns;
const times = new Set<Field>(["createdAt", "expiresAt", "revokedAt", "codeExpiresAt", "deniedAt", "pendingUntil"]);

const toDb = (field: Field, value: unknown) =>
  times.has(field) && typeof value === "number" ? new Date(value) : value;

function toAccount(row: any): Account {
  const account: Record<string, unknown> = { id: row.id };
  for (const [field, column] of Object.entries(columns)) {
    const value = row[column];
    account[field] = value instanceof Date ? value.getTime() : (value ?? null);
  }
  return account as unknown as Account;
}

/**
 * Durable store for Supabase or any Postgres, over a server-side connection string.
 * Apply the files in sql/ in order first. A failed query throws, so requests fail closed.
 */
export function postgresStore(db: Queryable): Store {
  const fields = Object.keys(columns) as Field[];
  return {
    async createAccount(a) {
      await db.query(
        `insert into public.cante_accounts (id, ${fields.map((f) => columns[f]).join(", ")})
         values ($1, ${fields.map((_, i) => `$${i + 2}`).join(", ")})`,
        [a.id, ...fields.map((f) => toDb(f, a[f] ?? null))],
      );
    },
    async getAccount(id) {
      const { rows } = await db.query("select * from public.cante_accounts where id = $1", [id]);
      return rows[0] ? toAccount(rows[0]) : null;
    },
    async revokeAccount(id, at) {
      await db.query(
        "update public.cante_accounts set revoked_at = $2 where id = $1 and revoked_at is null",
        [id, new Date(at)],
      );
    },
    async updateAccount(id, patch) {
      // Column names come from the fixed map above, never from the caller.
      const set = fields.filter((f) => f in patch);
      if (!set.length) return;
      await db.query(
        `update public.cante_accounts set ${set.map((f, i) => `${columns[f]} = $${i + 2}`).join(", ")}
         where id = $1`,
        [id, ...set.map((f) => toDb(f, patch[f]))],
      );
    },
    async findAccounts(by) {
      const [field, value] = Object.entries(by)[0] as [Field, string];
      const { rows } = await db.query(
        `select * from public.cante_accounts where ${columns[field]} = $1`,
        [value],
      );
      return rows.map(toAccount);
    },
    async saveToken(t) {
      await db.query(
        `insert into public.cante_tokens (hash, account_id, scopes, audience, expires_at)
         values ($1, $2, $3, $4, $5)`,
        [t.hash, t.accountId, t.scopes, t.audience, new Date(t.expiresAt)],
      );
    },
    async getToken(hash): Promise<TokenRecord | null> {
      const { rows } = await db.query("select * from public.cante_tokens where hash = $1", [hash]);
      const row = rows[0];
      return row
        ? {
            hash: row.hash,
            accountId: row.account_id,
            scopes: row.scopes,
            audience: row.audience,
            expiresAt: row.expires_at.getTime(),
          }
        : null;
    },
    async deleteToken(hash) {
      await db.query("delete from public.cante_tokens where hash = $1", [hash]);
    },
    async deleteAccountTokens(accountId) {
      await db.query("delete from public.cante_tokens where account_id = $1", [accountId]);
    },
    async revokeClient(clientHash, at) {
      await db.query(
        `insert into public.cante_revoked_clients (client_hash, revoked_at) values ($1, $2)
         on conflict (client_hash) do nothing`,
        [clientHash, new Date(at)],
      );
    },
    async isClientRevoked(clientHash) {
      const { rows } = await db.query(
        "select 1 from public.cante_revoked_clients where client_hash = $1",
        [clientHash],
      );
      return rows.length > 0;
    },
    async consume(limits, now) {
      const { rows } = await db.query("select public.cante_consume($1::jsonb, $2) as ok", [
        JSON.stringify(limits),
        now,
      ]);
      return rows[0]?.ok === true;
    },
    async cleanup(now) {
      for (const table of ["cante_tokens", "cante_accounts", "cante_counters"]) {
        await db.query(`delete from public.${table} where expires_at <= $1`, [new Date(now)]);
      }
    },
  };
}

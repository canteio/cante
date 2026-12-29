import type { Account, Store } from "@cante/core";

/**
 * The subset of a supabase-js client this adapter calls. Pass a server-only client
 * created with the service role key; it is used for the cante_* tables and nothing else.
 */
export interface SupabaseLike {
  from(table: string): any;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
}
type Result = { data: any; error: { message: string } | null };

async function run(query: PromiseLike<Result>): Promise<any> {
  const { data, error } = await query;
  // Fail closed: a database error must never look like "allowed" or "not found, carry on".
  if (error) throw new Error(`cante/supabase: ${error.message}`);
  return data;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function supabaseStore(client: SupabaseLike): Store {
  return {
    async createAccount(a) {
      await run(
        client.from("cante_accounts").insert({
          id: a.id,
          created_at: iso(a.createdAt),
          expires_at: iso(a.expiresAt),
          revoked_at: null,
        }),
      );
    },
    async getAccount(id): Promise<Account | null> {
      const row = await run(client.from("cante_accounts").select().eq("id", id).maybeSingle());
      return row
        ? {
            id: row.id,
            createdAt: Date.parse(row.created_at),
            expiresAt: Date.parse(row.expires_at),
            revokedAt: row.revoked_at ? Date.parse(row.revoked_at) : null,
          }
        : null;
    },
    async revokeAccount(id, at) {
      await run(
        client
          .from("cante_accounts")
          .update({ revoked_at: iso(at) })
          .eq("id", id)
          .is("revoked_at", null),
      );
    },
    async saveToken(t) {
      await run(
        client.from("cante_tokens").insert({
          hash: t.hash,
          account_id: t.accountId,
          scopes: t.scopes,
          audience: t.audience,
          expires_at: iso(t.expiresAt),
        }),
      );
    },
    async getToken(hash) {
      const row = await run(client.from("cante_tokens").select().eq("hash", hash).maybeSingle());
      return row
        ? {
            hash: row.hash,
            accountId: row.account_id,
            scopes: row.scopes,
            audience: row.audience,
            expiresAt: Date.parse(row.expires_at),
          }
        : null;
    },
    async deleteToken(hash) {
      await run(client.from("cante_tokens").delete().eq("hash", hash));
    },
    async consume(limits, now) {
      return (await run(client.rpc("cante_consume", { limits, at_ms: now }))) === true;
    },
    async cleanup(now) {
      for (const table of ["cante_tokens", "cante_accounts", "cante_counters"]) {
        await run(client.from(table).delete().lte("expires_at", iso(now)));
      }
    },
  };
}

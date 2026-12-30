import { windowStart, type Account, type Limit, type Store, type TokenRecord } from "./store.js";

/** Single-process store for development and tests. Restarting loses every account. */
export function memoryStore(): Store {
  const accounts = new Map<string, Account>();
  const tokens = new Map<string, TokenRecord>();
  const counters = new Map<string, { used: number; expiresAt: number }>();
  const revokedClients = new Map<string, number>();

  return {
    async createAccount(account) {
      accounts.set(account.id, { ...account });
    },
    async getAccount(id) {
      const account = accounts.get(id);
      return account ? { ...account } : null;
    },
    async revokeAccount(id, at) {
      const account = accounts.get(id);
      if (account) account.revokedAt ??= at;
    },
    async updateAccount(id, patch) {
      const account = accounts.get(id);
      if (account) Object.assign(account, patch);
    },
    async findAccounts(by) {
      const [field, value] = Object.entries(by)[0] as [keyof Account, string];
      return [...accounts.values()].filter((a) => a[field] === value).map((a) => ({ ...a }));
    },
    async deleteAccountTokens(accountId) {
      for (const [hash, t] of tokens) if (t.accountId === accountId) tokens.delete(hash);
    },
    async saveToken(token) {
      tokens.set(token.hash, { ...token });
    },
    async getToken(hash) {
      return tokens.get(hash) ?? null;
    },
    async deleteToken(hash) {
      tokens.delete(hash);
    },
    async revokeClient(clientHash, at) {
      if (!revokedClients.has(clientHash)) revokedClients.set(clientHash, at);
    },
    async isClientRevoked(clientHash) {
      return revokedClients.has(clientHash);
    },
    // No await between the check and the write, so this is atomic in one process.
    async consume(limits: Limit[], now) {
      const slots = limits.map((limit) => {
        const start = windowStart(now, limit.windowSeconds);
        return { limit, id: `${limit.key}@${start}`, expiresAt: start + limit.windowSeconds * 1000 };
      });
      if (slots.some(({ limit, id }) => (counters.get(id)?.used ?? 0) >= limit.max)) return false;
      for (const { id, expiresAt } of slots) {
        counters.set(id, { used: (counters.get(id)?.used ?? 0) + 1, expiresAt });
      }
      return true;
    },
    async cleanup(now) {
      for (const [id, a] of accounts) if (a.expiresAt <= now) accounts.delete(id);
      for (const [hash, t] of tokens) if (t.expiresAt <= now) tokens.delete(hash);
      for (const [id, c] of counters) if (c.expiresAt <= now) counters.delete(id);
    },
  };
}

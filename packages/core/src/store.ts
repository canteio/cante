export interface Account {
  id: string;
  createdAt: number; // epoch ms
  expiresAt: number;
  revokedAt: number | null;
}

export interface TokenRecord {
  /** SHA-256 of the access token. The token itself is never stored. */
  hash: string;
  accountId: string;
  scopes: string[];
  audience: string;
  expiresAt: number;
}

export interface Limit {
  key: string;
  max: number;
  windowSeconds: number;
}

export interface Store {
  createAccount(account: Account): Promise<void>;
  getAccount(id: string): Promise<Account | null>;
  revokeAccount(id: string, at: number): Promise<void>;
  saveToken(token: TokenRecord): Promise<void>;
  getToken(hash: string): Promise<TokenRecord | null>;
  deleteToken(hash: string): Promise<void>;
  /**
   * Atomically spend one unit from every limit, or none of them.
   * Must hold under concurrent calls from multiple server instances.
   */
  consume(limits: Limit[], now: number): Promise<boolean>;
  /** Remove expired accounts, tokens and counters. */
  cleanup(now: number): Promise<void>;
}

/** Start of the fixed window containing `now`, in epoch ms. */
export function windowStart(now: number, windowSeconds: number): number {
  const size = windowSeconds * 1000;
  return Math.floor(now / size) * size;
}

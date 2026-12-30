export interface Account {
  id: string;
  createdAt: number; // epoch ms
  expiresAt: number;
  revokedAt: number | null;
  /** The person who approved this agent, or null while it is anonymous. */
  ownerId: string | null;
  /** SHA-256 of the claim token and of the current user code. Neither is stored in plain text. */
  claimHash: string | null;
  codeHash: string | null;
  codeExpiresAt: number | null;
  deniedAt: number | null;
  /** The OAuth client a person approved, for accounts made by the authorization code flow. */
  clientId?: string | null;
  /**
   * Set while a person has approved an OAuth client but the client hasn't picked up its tokens.
   * Such an account can't be used and isn't listed. It stays pending until this time, then expires.
   */
  pendingUntil?: number | null;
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
  updateAccount(id: string, patch: Partial<Omit<Account, "id">>): Promise<void>;
  findAccounts(
    by: { claimHash: string } | { codeHash: string } | { ownerId: string } | { clientId: string },
  ): Promise<Account[]>;
  deleteAccountTokens(accountId: string): Promise<void>;
  saveToken(token: TokenRecord): Promise<void>;
  getToken(hash: string): Promise<TokenRecord | null>;
  deleteToken(hash: string): Promise<void>;
  /** Block an OAuth client, by the SHA-256 of its client_id. Kept until the app removes it. */
  revokeClient(clientHash: string, at: number): Promise<void>;
  isClientRevoked(clientHash: string): Promise<boolean>;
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

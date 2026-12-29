export type Env = {
  HYPERDRIVE: Hyperdrive; FILES: R2Bucket; BROWSER: BrowserRun; ASSETS: Fetcher;
  /** Your Supabase project and its public (anon or publishable) key. */
  SUPABASE_URL: string; SUPABASE_KEY: string;
  /** The only person who can sign in. OWNER_ID (the Supabase user id) is stricter; OWNER_EMAIL is enough. */
  OWNER_EMAIL: string; OWNER_ID?: string;
  APP_URL: string;
  /** Optional: a free client ID from brandfetch.com, for bank and wallet logos. It is public by design. */
  BRANDFETCH_ID?: string;
  /** Secrets. ENCRYPTION_KEY: 32 random bytes in base64. WEBHOOK_SECRET: any long random text. */
  ENCRYPTION_KEY: string; WEBHOOK_SECRET: string;
};

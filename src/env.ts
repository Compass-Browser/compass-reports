// The Worker's bindings (wrangler.jsonc).

export interface Env {
  // Daily pings: one data point each, nothing else (ping.ts).
  PINGS: AnalyticsEngineDataset;
  // Feedback and crash reports' text and metadata, and used challenges.
  DB: D1Database;
  // Screenshots and crash dumps.
  FILES: R2Bucket;

  // vars
  // The host the apps send to; published screenshots' links use it too.
  PUBLIC_HOST?: string;
  // The host the private dashboard answers on, behind Cloudflare Access.
  ADMIN_HOST?: string;
  // Cloudflare Access: the team's domain (e.g. "compass.cloudflareaccess.com")
  // and the dashboard application's audience tag.
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  // Where "Publish to GitHub" opens issues, as "owner/repo".
  GITHUB_REPO?: string;
  // The Analytics Engine dataset's name, and the account, for the
  // dashboard's SQL queries.
  PINGS_DATASET?: string;
  ACCOUNT_ID?: string;
  // Proof-of-work difficulty for feedback and crash reports, in bits.
  POW_BITS?: string;
  // Set by CI at deploy (deploy.yml), not in the bundle: /version.
  COMMIT?: string;
  BUNDLE_SHA256?: string;

  // secrets
  // HMAC key for challenges (any 32+ random bytes, base64).
  POW_KEY?: string;
  // Fine-grained token with Issues: write on GITHUB_REPO only.
  GITHUB_TOKEN?: string;
  // API token with Account Analytics: read, for the dashboard.
  ANALYTICS_TOKEN?: string;

  // Tests only: skip Cloudflare Access on the dashboard.
  INSECURE_ADMIN_FOR_TESTS?: string;
  // Tests only: where GitHub's and the SQL API's requests go.
  GITHUB_API?: string;
  ANALYTICS_API?: string;
}

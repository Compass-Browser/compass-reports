# Compass reports

The server the Compass apps (desktop, Android, iOS) send three things to,
each only when the user chose to:

- **Analytics pings**, once a day, only while the user turned analytics on
  (in the welcome flow, or later in Settings › Privacy). Counters and
  on/off states from a fixed list, nothing else.
- **Feedback**: a bug report or an idea the user wrote, with a screenshot
  and system info only if they ticked them.
- **Crash reports**: one crash at a time, only when the user said Send at
  the next launch.

Feedback and crash reports land in a private dashboard. Someone reads
them there and can publish one, after reviewing its text, as an issue on
[Compass-Browser/Compass](https://github.com/Compass-Browser/Compass).
Nothing is published on its own.

## What is and isn't kept

[`schema/v1.json`](schema/v1.json) is the whole list of what an app may
send. The server refuses any request with a field not on it.

- **No identifiers.** No install ID, user ID, device ID, cookie or account.
  A ping can't be linked to the same install's ping of the day before.
- **No addresses.** The Worker never reads the client's IP address,
  Cloudflare's guess at its location (`request.cf`) or headers other than
  those named in the code. Workers Logs, traces and tail are off
  (`wrangler.jsonc`), and there are no IP-based firewall or rate-limit
  rules: spam is held back by a small proof of work (`src/pow.ts`)
  instead.
- **Pings** become one Analytics Engine data point each (`src/ping.ts`).
  Cloudflare keeps them for three months; only sums are ever read.
- **Feedback and crash reports** stay in D1 (text, the fields the schema
  allows) and R2 (screenshot, dump). Feedback is deleted after 180 days,
  crash reports after 90 (`src/retention.ts`), and either can be deleted by
  hand sooner. A crash dump is never published.

Cloudflare runs the network in front of the Worker, so it sees the
connection (including the IP address) as any host would, and may keep it
briefly for security under its own privacy policy. The claim here is that
*we* don't store it, not that nobody sees it.

## API

| | |
|---|---|
| `GET /v1` | `{"service": "compass-reports", "schema": 1}` |
| `GET /v1/challenge` | `{"challenge", "bits"}`: find a decimal nonce with SHA-256(`challenge:nonce`) starting with `bits` zero bits |
| `POST /v1/ping` | JSON, the schema's `ping` |
| `POST /v1/feedback` | multipart: `report` (JSON) and optional `screenshot`; headers `Compass-Challenge` and `Compass-Nonce` |
| `POST /v1/crash` | multipart: `report` (JSON) and `dump`; the same headers |
| `GET /version` | the deployed commit and the bundle's SHA-256 |

Errors are `{"error": code}` with 400 `bad_request` (and a `detail` naming the
field), 403 `bad_challenge` / `expired_challenge` / `used_challenge`, or 413
`too_large`. A ping that's refused for any reason is skipped that day, not retried.

## Developing

```sh
npm ci
npm run check      # TypeScript
npm test           # unit tests (Node, no Cloudflare)
npm run test:e2e   # the built Worker under wrangler dev, local D1 and R2
npm run dev        # the same, by hand: http://127.0.0.1:8787/admin
```

Node's version is pinned in `.nvmrc`.

The dashboard is a Vue app in `dashboard/` (Vue Router, Nuxt UI and its
charts), built by Vite as the first step of `npm run build`. The Worker
serves it at `/admin`, `/admin/app.js` and `/admin/app.css` from its own
bundle, with the Geist font and the Lucide icons inside: the page loads
nothing from anywhere else, and its CSP allows scripts only from
`/admin/app.js`. `npm run check` typechecks it too (vue-tsc).

## Verifying a build

The build is reproducible (`scripts/build.mjs`): with the Node in `.nvmrc`
and `npm ci`, a commit always builds to the same `dist/worker.js`, byte for
byte. The dashboard and every library it uses are in that file, pinned to
exact versions with the lockfile's integrity hashes, so the hash covers them
too. CI checks that on every push (`reproducible` in `ci.yml`).

CI is the only way the Worker gets deployed (`.github/workflows/deploy.yml`).
It builds once, records a [build provenance attestation][attest] for
`worker.js`, and deploys that exact file, first to staging, then to
production after a maintainer approves. Each production deploy is a GitHub
release with `worker.js` and its hash. To check one:

```sh
curl https://metrics.compassbrowser.org/version     # {"commit": ..., "bundle_sha256": ...}
git checkout <commit> && npm ci && npm run verify   # rebuilds and compares
gh attestation verify worker.js -R Compass-Browser/compass-reports
```

**What this proves:** that the code in this repo at that commit builds to the
hash CI attested, deployed and reports. **What it can't prove:** that
Cloudflare is running that file. Workers have no remote attestation, so
`/version` is the Worker's own statement, and the account's owners could in
principle deploy something else outside CI. The release history and the
attestations make such a deploy visible as a hash without a matching
release.

[attest]: https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations

## Setting up (once)

1. **Cloudflare resources**, on the Compass account:
   ```sh
   npx wrangler d1 create compass-reports            # put the id in wrangler.jsonc
   npx wrangler d1 create compass-reports-staging    # and in env.staging
   npx wrangler r2 bucket create compass-reports
   npx wrangler r2 bucket create compass-reports-staging
   ```
   Analytics Engine datasets are created on the first write.
2. **Cloudflare Access**: a self-hosted application for
   `reports-admin.compassbrowser.org` (and the staging host) allowing only the
   maintainers. Put the team domain and the application's AUD tag in
   `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`, and the account ID in `ACCOUNT_ID`.
   The Worker checks Access's JWT itself as well, so the dashboard isn't
   reachable any other way. For scripts, an Access service token with a
   Service Auth policy on the same application (headers
   `CF-Access-Client-Id` and `CF-Access-Client-Secret`): the Worker lets it
   read reports and set their status, never publish or delete (`src/access.ts`).
3. **Worker secrets**, for each of production and `--env staging`:
   `POW_KEY` (`openssl rand -base64 32`), `GITHUB_TOKEN` (fine-grained,
   Issues: read and write on the target repo only), `ANALYTICS_TOKEN` (an API
   token with Account Analytics: Read).
4. **GitHub environments** `staging` and `production`, each with the secrets
   `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit, D1: Edit, Workers Routes:
   Edit) and `CLOUDFLARE_ACCOUNT_ID`. Give `production` required reviewers,
   and limit both to the `main` branch.
5. Labels `bug`, `idea`, `crash` and `from-app` on the Compass repo.

## Free plan limits

Workers Free allows 100,000 requests a day, so about 100,000 opted-in
installs. Analytics Engine also allows 100,000 data points a day, and D1
allows 100,000 rows written a day, which feedback and crashes stay far
below. The dashboard warns once a day's pings pass 70%. Past the limit,
requests are refused and the apps skip that day's ping.

## Changing the schema

New ping features go **at the end** of `features` (their position is their
Analytics Engine column; a test freezes the order). Any change has to land
in both places: here and in the Compass repo's copy
(`components/compass_reports/schema/v1.json`). The `schema` CI job compares
them. Removing or renaming a field means `v2`.

## License

BSD-3-Clause, as Compass (`LICENSE`).

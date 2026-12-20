# CloudGitan

CloudGitan is a Vite + React + KTUI drive hosted by Cloudflare Workers. GitHub OAuth is used for sign-in; uploaded file contents are committed to the user's connected private repositories. Account records, encrypted OAuth tokens, folder names, repository mounts, and file metadata live in a separate private control repository.

The first GitHub account to complete sign-in is the administrator. Later accounts are members by default. Administrators can promote or demote members; the first administrator cannot be demoted.

The experimental forum is disabled by default and can only be enabled by an administrator. The administrator chooses either the private control repository or a separate writable private GitHub repository for forum data. Signed-in users can create posts, reply, mention members with `@login`, like or dislike posts, and report posts; each user can keep one vote per post and change or remove it. Administrators can review reports, delete posts or replies, and pin or unpin posts. Administrator badges appear beside their names. Administrators can publish or remove a site-wide announcement independently of the forum toggle.

Users can share one of their connected private repositories by generating a code valid for 24 hours. The owner chooses read-only or read-write access. A friend who links it with the code keeps access until the owner revokes that share or the repository is disconnected; read-write access allows uploading, moving, and deleting files in the shared repository.

## Requirements

- Node.js 20.19+ or 22.12+
- A Cloudflare account with Workers enabled
- A GitHub OAuth App
- A private GitHub control repository with an initial commit (for example, a README)
- A fine-grained GitHub PAT for that control repository with **Contents: read and write**

The OAuth App needs the `read:user` and `repo` scopes so CloudGitan can identify users and access their private storage repositories. Keep the OAuth client secret, control-repository PAT, session secret, and token-encryption secret in Cloudflare Worker secrets or a local `.dev.vars` file. Never put them in Vite `VITE_*` variables or commit them.

## Configure GitHub and Cloudflare

1. Create a private repository such as `cloudgitan-data`, initialize it with a README, and create a fine-grained PAT limited to that repository with Contents read/write access.
2. Create a GitHub OAuth App. Its callback URL must be the Worker URL followed by `/api/auth/callback`. For local development, use a separate OAuth App with `http://127.0.0.1:8787/api/auth/callback`.
3. Create your private local Worker config by copying the tracked example:

   ```powershell
   Copy-Item wrangler.example.jsonc wrangler.jsonc
   ```

   Edit the ignored `wrangler.jsonc`: set `GITHUB_CONTROL_OWNER`, `GITHUB_CONTROL_REPO`, `GITHUB_CONTROL_BRANCH`, and `APP_ORIGIN`. The real config is excluded by `.gitignore`; only the placeholder example is tracked. Before production deployment, set `APP_ORIGIN` to the Worker URL, such as `https://cloudgitan.<your-subdomain>.workers.dev`.
4. Copy `.dev.vars.example` to `.dev.vars` for local work and fill in the GitHub OAuth values and secrets. Generate strong random values for `SESSION_SECRET` and `TOKEN_ENCRYPTION_SECRET`; do not change the encryption secret after accounts have been created, or stored OAuth tokens cannot be decrypted.
5. In production, set secrets with Wrangler instead of `.dev.vars`:

   ```powershell
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_CONTROL_TOKEN
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put TOKEN_ENCRYPTION_SECRET
   ```

   Set the non-secret values in your local `wrangler.jsonc`. The control repository must be private and must have a default branch.

## Run locally

Build the static assets once, then use two terminals:

```powershell
npm install
npm run build
npm run dev:worker
```

In the second terminal:

```powershell
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` requests to the local Worker on port 8787. GitHub OAuth will use the callback URL registered for the local OAuth App.

## Deploy

```powershell
npx wrangler login
npm run deploy
```

After deployment, set the OAuth App homepage and callback URLs to the deployed Worker URL and update `APP_ORIGIN` in your local `wrangler.jsonc` to that same URL.

## Storage behavior

- Every connected storage repository must be private, writable by the signed-in GitHub account, and have an initialized default branch.
- Files are stored under `cloudgitan/<github-user-id>/<file-id>/<filename>` in a connected repository. Uploads are assigned to a repository with enough remaining CloudGitan quota.
- File owners can create public bearer links with 1-, 7-, or 30-day expiration, or choose no expiration. Anyone with an active link can download the file without signing in. The link token is shown only once; only its SHA-256 hash is saved in the account record. Owners can list and revoke links at any time.
- The displayed capacity is a CloudGitan **soft quota**, configured per connected repository; GitHub does not expose a fixed storage quota for ordinary repositories. The 5 GB warning uses the remaining configured soft quota, not an estimate of GitHub's internal capacity.
- The default upload limit is 100 MiB per file (`MAX_FILE_BYTES` in `wrangler.jsonc`). GitHub recommends Git LFS for files over 100 MiB and warns on pushes over 50 MiB.
- Forum configuration and the site-wide announcement are stored in `system/forum-config.json`. When enabled, posts and reports are stored in `forum/data.json` in the selected private repository. For a separate forum repository, the first administrator's GitHub OAuth access must remain valid and retain write access.
- Deleting a file also deletes it from GitHub. A repository cannot be disconnected while it still contains indexed files.
- The control repository contains account records and encrypted OAuth tokens. Back it up and restrict access; its PAT and the token-encryption secret are required to recover user data.

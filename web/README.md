# web/

Static site for `tortok.app`, served by **Cloudflare Pages** and deployed with `npm run deploy:web` (see below). It hosts the atproto OAuth client metadata document, the OAuth callback shim, and a placeholder marketing page.

The Expo web build is not part of this directory, and nothing builds or deploys it yet. `callback.html` sends a browser sign-in on to `https://app.tortok.app`, where that build is meant to live; no site is there.

## File layout

```
web/
  public/
    index.html                          # Placeholder marketing page
    .well-known/
      oauth-client-metadata.json        # atproto OAuth client metadata
    auth/
      callback.html                     # OAuth redirect callback shim
```

## oauth-client-metadata.json

The `client_id` field is the canonical URL of this file once hosted
(`https://tortok.app/.well-known/oauth-client-metadata.json`). Per the
atproto OAuth spec, the `client_id` must be a reachable URL; local or
`localhost` client IDs only work against PDSes that allow loopback clients.

## auth/callback.html

Handles the browser redirect from the user's PDS after OAuth authorization.

- **Native app installed:** tries the deep link `app.tortok:/auth/callback?…`.
  A sign-in started in the app never comes through this page: the OAuth
  package redirects straight to the app scheme. The app has no route for a
  deep link that does arrive this way.
- **Web build / no app:** loads `@atproto/oauth-client-browser` from
  `esm.sh` and calls `client.callback()` directly, then redirects to
  `https://app.tortok.app`.

Note: the native deep-link scheme uses a **single slash** (`app.tortok:/auth/callback`),
not a double slash. This is intentional: it matches the Expo client's
`"scheme": "app.tortok"` in `tortok/app.json`.

## No build step

No package.json, no bundler, no framework. Files are served as-is by
Cloudflare Pages from the `web/public/` directory.

## Deploying

### Prerequisites

1. Add the following to the root `.env` (copy from `.env.example`):

   ```
   CLOUDFLARE_API_TOKEN=<token>
   CLOUDFLARE_ACCOUNT_ID=<account-id>
   ```

   Get a token at https://dash.cloudflare.com/profile/api-tokens with permissions:
   - Account — **Cloudflare Pages: Edit**
   - Zone — **DNS: Edit** (for tortok.app)

   Your Account ID appears in the URL of any Cloudflare dashboard page.

2. Install dependencies (wrangler is a devDependency):

   ```
   npm install
   ```

### Deploy

```
npm run deploy:web
```

The script is idempotent — safe to re-run. It creates the `tortok-web` Pages
project if it doesn't exist, then deploys `web/public/` to the production
branch. Wrangler prints the deployment URL on success.

### One-time manual step: custom domain binding

Wrangler 4.x has no CLI command for binding custom domains to a Pages project.
After the first deploy, you must bind `tortok.app` once via the dashboard:

```
https://dash.cloudflare.com/<ACCOUNT_ID>/pages/view/tortok-web/domains
```

Click **Add a custom domain** and enter `tortok.app`. Cloudflare will
automatically add the required DNS record if `tortok.app` is already in your
account's DNS zone. The script prints this URL every time it runs; it can't tell
whether the domain is bound.

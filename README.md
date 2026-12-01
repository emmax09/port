# codecSTUDIO portfolio

A responsive portfolio and private content admin for web design, frontend engineering, WordPress development, and custom web development. The public site uses React, Vite, and TypeScript; the Express content API, admin authentication, upload handling, and SQLite persistence are also written in TypeScript.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
cp .env.example .env
npm run admin:create
npm run dev
```

The admin command creates the first owner account before starting the site server. Password input is hidden, and the script requires a password with at least 14 characters. Open `/admin` to sign in (or the hidden address you set with `ADMIN_PATH` in `.env`). Running the command again adds another admin account.

Vite serves the site at `http://localhost:5100`; the API uses `API_PORT` (default `3001`) in development and `PORT` (default `3000`) in production. Vite is pinned to port `5100` to match `APP_ORIGIN`. The API is proxied by Vite for local development. Set `APP_ORIGIN` to the exact public origin used by the browser. Stop the site server before running `npm run admin:create` again; the app keeps its SQLite database in memory while it runs.

Source and style changes update in the browser through Vite. Saved content changes are fetched by the public site every three seconds, and the page refreshes its content when you return to its tab. Run `npm run dev` to keep both the TypeScript API and Vite preview running together.

## Production

Build the static frontend, then run the Express server:

```sh
npm run build
NODE_ENV=production npm start
```

The server defaults to port `3000` in production. Configure `PORT`, `APP_ORIGIN` (for example, your HTTPS origin), `DATABASE_PATH`, and `UPLOAD_DIR` in the hosting environment. Use a persistent disk for the database and uploads. The app expects one Node process because its `sql.js` SQLite connection is held in memory and writes are atomically exported to the SQLite file; do not run multiple workers or replicas against the same files. If the site needs multi-instance scaling, move the data layer to a server database before adding replicas.

Keep `TRUST_PROXY=false` unless the app is behind a trusted reverse proxy that sets forwarded headers. If it is, set `TRUST_PROXY=true` and configure the proxy so clients cannot supply trusted forwarding headers directly.

## Moving to a server (VPS)

A checklist for a Linux VPS with Node.js 20.19+ (22 recommended), Nginx and a domain pointed at it.

1. **Copy the code.** Push the repository and clone it on the server. Do not copy `node_modules` from another computer: the banner-image packages (`sharp`, `@resvg/resvg-js`) install a build for the machine they run on.
2. **Copy your content, or start fresh.** The database (`data/`) and uploaded files (`uploads/`) are not in git. To keep your projects, articles and images, copy both folders to the server (for example with `rsync -a data uploads user@server:/path/to/site/`). Without them the site starts empty and you create a new admin with `npm run admin:create`.
3. **Create `.env` on the server** from `.env.example`. At minimum:
   ```sh
   NODE_ENV=production
   PORT=3000
   APP_ORIGIN=https://your-domain.example     # no trailing slash
   TRUST_PROXY=true                           # because Nginx sits in front
   ADMIN_PATH=two-words/of-your-choice        # the hidden admin address
   RESEND_API_KEY=…   RESEND_FROM="Name <you@your-domain.example>"
   GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=…  # optional, for Calendar and Meet
   ```
4. **Install, build, check.** `ADMIN_PATH` is built into the pages, so set it before building, and build again if you change it.
   ```sh
   npm ci
   npm run build
   npm run preflight     # must say "Nothing is blocking."
   ```
5. **Run it as one process that restarts itself.** The database is held by a single process, so never run it in cluster mode or as several copies.
   ```sh
   npm install -g pm2
   pm2 start "npm start" --name codecstudio
   pm2 save && pm2 startup
   ```
6. **Put Nginx and HTTPS in front.** The upload limit matters: banner images are sent to the site and Nginx refuses anything over 1 MB by default.
   ```nginx
   server {
     server_name your-domain.example;
     client_max_body_size 20m;
     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```
   Then run `certbot --nginx -d your-domain.example` for the certificate.
7. **After it is live.**
   - Sign in at `https://your-domain.example/<ADMIN_PATH>` and turn on two-step sign-in under Security.
   - Google Calendar: add `https://your-domain.example/api/integrations/google/callback` as an authorised redirect URI in Google Cloud, then connect under Bookings → Settings.
   - Search engines: submit `https://your-domain.example/sitemap.xml` in Google Search Console.
   - Back up `data/` and `uploads/` regularly; they are the whole site.

### Auto-blog on the server

The connection (`/mcp`) is part of the site, so it moves with the code. The access key does not: it lives in the database.

1. In the live admin, open Auto-blog → Connect and create an access key (or keep the existing one if you copied `data/`).
2. On the machine that will run the writer, install the Codex CLI and sign in (`codex login`), put the key in that machine's `.env` as `AUTOBLOG_MCP_TOKEN=…`, and register the site once:
   ```sh
   codex mcp add codecstudio --url https://your-domain.example/mcp --bearer-token-env-var AUTOBLOG_MCP_TOKEN
   ```
   If that machine is not the server itself, also set `AUTOBLOG_SITE_URL=https://your-domain.example` in its `.env` so banners are sent to the live site.
3. Run `./scripts/autoblog-run.sh` once by hand and read the result in Auto-blog → Activity.
4. Schedule it with `crontab -e` (three sessions a day):
   ```
   0 8,13,18 * * * cd /path/to/site && ./scripts/autoblog-run.sh >> data/autoblog.log 2>&1
   ```

Start with "Publish automatically" switched off for the first day on the live site, read the drafts, then switch it on.

## Contact notifications

Inquiries are validated and saved even when email is not configured. To send notification email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `INQUIRY_NOTIFY_EMAIL`. Use credentials from an email provider and keep them in the host's secret manager, not in source control. Update the editable privacy notice in Site settings to match the actual hosting, notification, and data retention practices.

## Owner setup before launch

Sign in to `/admin` and update Site settings with the real owner name, professional bio, contact email, location, social links, site URL, and privacy notice. Replace or revise all starter homepage copy and service descriptions. Add only real projects, and publish client or industry labels only when approved. Testimonials stay hidden until marked approved and visible. No owner identity, project case studies, client claims, pricing, contact address, or results have been fabricated.

The site assistant uses published site content and editable FAQs. It does not save visitor conversations on the server. For natural, context-aware AI replies, set `OPENAI_API_KEY` on the server; optionally set `OPENAI_CHAT_MODEL` (defaults to `gpt-4.1-mini`). When enabled, visitor messages and recent chat context are sent to OpenAI to generate answers; the separate name and email fields are not included. The assistant keeps a grounded site-search fallback if no key is configured or the AI service is unavailable. Update the editable privacy notice before enabling AI replies in production.

Payments are deliberately disabled: there is no payment provider, country, currency, offer, secret, checkout route, or webhook configured. Before adding payments, decide the business's operating country, settlement currency, provider, and real offer, then configure provider test keys and a verified webhook. Live transactions must remain off until that setup is tested.

## Database and backups

`DATABASE_PATH` defaults to `data/codecstudio.sqlite`; uploads default to `uploads/`. Both directories are ignored by Git. For a consistent backup, stop the app and copy the database file and uploads directory to protected storage. Restore both to the configured paths before starting the server. Protect backups because they contain private inquiries and uploaded media. Migrations live in `server/migrations/` and run automatically at startup.

## Checks

```sh
npm test
npm run typecheck
npm run build
```

The API integration checks use a temporary database and cover access control, CSRF, publishing, inquiry persistence, FAQ fallback, safe Markdown output, SEO endpoints, and settings validation.

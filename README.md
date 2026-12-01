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

## Production (Docker on Contabo)

The live site runs as one Docker container on the Contabo server. Nothing below installs or replaces server software: the container, Nginx and the deployment loop already exist.

| | |
|---|---|
| Repository and branch | `emmax09/port`, branch `main` |
| Live address | `https://codecstudio.xyz` |
| Checkout on the server | `/opt/hosting/codecstudio/app` |
| Container | `codecstudio-app` (Node.js 22) |
| Reached through | Nginx reverse proxy to `127.0.0.1:8095` |
| Settings and secrets | `/etc/codecstudio/production/app.env` |
| Database | `/srv/codecstudio/database/codecstudio.sqlite` |
| Uploaded files | `/srv/codecstudio/uploads` |
| Auto-blog connection | `https://codecstudio.xyz/mcp` |

### Deploying

Push to `main`. The server checks GitHub for new commits and redeploys the container by itself. There is no manual step, and nothing to run on the server for an ordinary release.

What a deployment does and does not touch:

- **Kept:** the database, uploaded files and `app.env` live outside the container, so articles, projects, enquiries, bookings, admin accounts, two-step sign-in, the hidden admin address, the Google connection and the auto-blog access key all carry over.
- **Database changes are additive.** New files in `server/migrations/` run once on start and only add tables or columns. They never drop or rewrite existing records.
- **Built into the pages:** `ADMIN_PATH` is baked in when the site is built, so it must be present in the build's environment. Changing it means a rebuild.
- **Installed in the container:** the banner-image packages (`sharp`, `@resvg/resvg-js`) are specific to the system they run on. They must be installed by `npm ci` inside the image, never copied from another computer.

### Images that travel with the code

Uploaded files live in the server's uploads folder, which is not in git, so images added on your own computer do not reach the server by themselves. The `media/` folder closes that gap: it holds the images your content uses, is committed to git, and deploys with the code.

- The site serves `/uploads/<file>` from the uploads folder first and falls back to `media/`. Addresses stay the same.
- After adding or changing images on your own computer, run `npm run media:sync`, then commit and push `media/`. It copies in the images that live content uses and removes the ones no longer used. It only reads the database.
- Only images are served from `media/`. Documents such as the CV are not copied there; upload those once through the live admin.
- Images uploaded on the live site (and banners made by the auto-blog there) stay in the server's uploads folder as before.

### One process, one database

The app keeps the SQLite database in memory and writes the whole file back on every change. Two app processes on the same file would overwrite each other's changes. So:

- Only the `codecstudio-app` container runs the app against `/srv/codecstudio/database`. Never start a second one with `npm start`, `npm run dev`, pm2, or another container pointed at the same file.
- The auto-blog scripts are safe: they are HTTP clients and never start the app or open the database (a test in `tests/api.test.ts` enforces this).
- `npm run admin:create` and `npm run admin:reset-2fa` do open the database from a second process. Use them only when you are locked out, run them inside the container (`docker exec -it codecstudio-app npm run admin:create`), and avoid doing it while someone is editing in the admin.

### Checking a deployment

The pre-flight check is read-only: it never opens the database and never creates or changes a file.

```sh
docker exec codecstudio-app npm run preflight
```

It must end with "Nothing is blocking." It confirms, among other things, that the database and uploads are on the mounted folders (not inside the container, where a deployment would erase them) and that banner images can be produced.

Back up `/srv/codecstudio/database` and `/srv/codecstudio/uploads` regularly: together they are the whole site.

### Auto-blog writer

The connection (`/mcp`) is part of the site and deploys with it. The writer is separate: it is Codex, signed in with a ChatGPT account, started on a schedule on the server's host (not inside the container). It reaches the site over HTTP like any other client.

1. **Access key.** Use the key already shown once in Admin → Auto-blog → Connect. Creating a new key replaces the old one, so only do that deliberately.
2. **Writer settings.** Keep them in their own file, separate from the app's secrets, readable only by the user that will run the writer:
   ```sh
   # /etc/codecstudio/production/autoblog.env   (chmod 600)
   AUTOBLOG_MCP_TOKEN=…
   AUTOBLOG_SITE_URL=http://127.0.0.1:8095
   ```
   `AUTOBLOG_SITE_URL` points straight at the container's port on the server, so banner images do not pass through Nginx and its upload limit.
3. **Sign Codex in** as that user: `codex login --device-auth` (it shows a code to enter in a browser on any device).
4. **Check and connect.** From `/opt/hosting/codecstudio/app`:
   ```sh
   AUTOBLOG_ENV_FILE=/etc/codecstudio/production/autoblog.env ./scripts/autoblog-setup.sh
   ```
5. **Run one session by hand** and read the result in Admin → Auto-blog → Activity:
   ```sh
   AUTOBLOG_ENV_FILE=/etc/codecstudio/production/autoblog.env ./scripts/autoblog-run.sh
   ```
6. **Make it automatic** (three sessions a day, at 08:00, 13:00 and 18:00 by the server's clock):
   ```sh
   AUTOBLOG_ENV_FILE=/etc/codecstudio/production/autoblog.env ./scripts/autoblog-setup.sh --schedule
   ```
   This adds one line to that user's own crontab and nothing else. Output goes to `~/.local/state/codecstudio/autoblog.log`. Remove it with `./scripts/autoblog-setup.sh --unschedule`.

Things to know:

- Only one session runs at a time; a session that overlaps another steps aside. On Linux a session is stopped after 90 minutes.
- If a deployment restarts the container during a session, that session's remaining articles fail and the next session carries on. Articles already published are unaffected, and an article left without a banner is picked up by the next session.
- The writer defaults to GPT-6 Luna at max reasoning. Set `AUTOBLOG_MODEL` / `AUTOBLOG_EFFORT` in the writer's settings file to change it.
- The daily limit, the quality bar and the on/off switch are in Admin → Auto-blog → Settings and are enforced by the site, not by the scripts.

### Running it somewhere else

On a machine without this Docker set-up, build and run it directly as in the Production section above (`npm ci`, `npm run build`, `NODE_ENV=production npm start`), with `DATABASE_PATH` and `UPLOAD_DIR` on a persistent disk and exactly one process. `npm run preflight` works there too.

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

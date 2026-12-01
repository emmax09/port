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

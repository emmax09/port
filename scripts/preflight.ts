// Pre-flight check for a server: run `npm run preflight` after `npm install` and `npm run build`,
// before starting the site. It only reads settings and tests that things load; it changes nothing
// and never prints secret values.
import 'dotenv/config';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

type Level = 'ok' | 'warn' | 'fail';
const results: [Level, string, string][] = [];
const note = (level: Level, name: string, detail = '') => results.push([level, name, detail]);
const env = (key: string) => String(process.env[key] || '').trim();
const writable = (path: string) => { try { mkdirSync(path, { recursive: true }); accessSync(path, constants.W_OK); return true; } catch { return false; } };

const major = Number(process.versions.node.split('.')[0]);
note(major >= 20 ? 'ok' : 'fail', 'Node.js version', `v${process.versions.node}${major >= 20 ? '' : ' (version 20.19 or newer is needed)'}`);

note(env('NODE_ENV') === 'production' ? 'ok' : 'warn', 'NODE_ENV', env('NODE_ENV') === 'production' ? 'production' : 'not set to "production": the site will not serve the built pages');

const origin = env('APP_ORIGIN');
if (!origin) note('fail', 'APP_ORIGIN', 'not set. Use your live address, for example https://codecstudio.xyz');
else if (/localhost|127\.0\.0\.1/.test(origin)) note('fail', 'APP_ORIGIN', 'still a local address. Links in emails, the sitemap and article addresses would all be wrong');
else if (!origin.startsWith('https://')) note('fail', 'APP_ORIGIN', 'must start with https://. Sign-in cookies and the auto-blog key need a secure connection');
else note(/\/$/.test(origin) ? 'warn' : 'ok', 'APP_ORIGIN', /\/$/.test(origin) ? `${origin} (remove the trailing slash)` : origin);

note(env('TRUST_PROXY') === 'true' ? 'ok' : 'warn', 'TRUST_PROXY', env('TRUST_PROXY') === 'true' ? 'true' : 'not "true". Set it when the site sits behind Nginx, Caddy or a host’s proxy, or every visitor looks like the same address');

const adminPath = env('ADMIN_PATH');
note(adminPath ? 'ok' : 'warn', 'ADMIN_PATH', adminPath ? 'set (hidden admin address)' : 'not set: the admin will be at the default address. Set it BEFORE running npm run build');

const dist = resolve('dist/index.html');
if (!existsSync(dist)) note('fail', 'Built site (dist/)', 'missing. Run npm run build');
else {
  const built = statSync(dist).mtimeMs;
  const envChanged = existsSync('.env') ? statSync('.env').mtimeMs : 0;
  note(envChanged > built && adminPath ? 'warn' : 'ok', 'Built site (dist/)', envChanged > built && adminPath ? '.env was changed after the last build. If ADMIN_PATH changed, run npm run build again' : 'present');
}

const database = resolve(env('DATABASE_PATH') || 'data/codecstudio.sqlite');
note(writable(dirname(database)) ? 'ok' : 'fail', 'Database folder', `${dirname(database)}${existsSync(database) ? ' (existing database found)' : ' (a new, empty database will be created on first start)'}`);
const uploads = resolve(env('UPLOAD_DIR') || 'uploads');
note(writable(uploads) ? 'ok' : 'fail', 'Uploads folder', uploads);

note(env('RESEND_API_KEY') || env('SMTP_HOST') ? 'ok' : 'warn', 'Email sending', env('RESEND_API_KEY') ? 'Resend key set' : env('SMTP_HOST') ? 'SMTP set' : 'no RESEND_API_KEY or SMTP_HOST: enquiry and booking emails will not be sent');
if (env('RESEND_API_KEY')) note(env('RESEND_FROM') ? 'ok' : 'warn', 'RESEND_FROM', env('RESEND_FROM') ? 'set' : 'not set: emails need a sender on your verified domain');
note(env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET') ? 'ok' : 'warn', 'Google Calendar and Meet', env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET') ? 'client ID and secret set' : 'not set: bookings work, but without calendar entries or Meet links');
note('ok', 'Site assistant AI', env('OPENAI_API_KEY') ? 'OpenAI key set' : 'no OPENAI_API_KEY: the assistant answers from the site’s own content (this is fine)');

// The banner images need two native packages and the bundled font. They must be installed on this
// machine (npm install), not copied from another computer.
try {
  const { renderCover, composeCovers } = await import('../server/covers.ts');
  const drawn = renderCover({ title: 'Pre-flight check banner', category: 'Test', kind: 'how-to' });
  const made = await composeCovers(drawn, { title: 'Pre-flight check banner', label: 'Test' });
  note(drawn.length > 5000 && made.cover.length > 2000 && made.social.length > 2000 ? 'ok' : 'fail', 'Banner images', 'drawing, resizing and lettering all work');
} catch (error: any) {
  note('fail', 'Banner images', `could not be produced (${String(error?.message || error).split('\n')[0].slice(0, 120)}). Run npm install on this machine`);
}

const token = env('AUTOBLOG_MCP_TOKEN');
note(token ? 'ok' : 'warn', 'Auto-blog key (for the run script)', token ? 'set' : 'not set here. Only needed on the machine that runs scripts/autoblog-run.sh');

try { const example = readFileSync('.env.example', 'utf8'); if (existsSync('.env') && readFileSync('.env', 'utf8') === example) note('warn', '.env', 'is still an unedited copy of .env.example'); } catch { /* optional */ }

const mark: Record<Level, string> = { ok: '  ok  ', warn: ' WARN ', fail: ' FAIL ' };
console.log('\nPre-flight check\n');
for (const [level, name, detail] of results) console.log(`[${mark[level]}] ${name}${detail ? `: ${detail}` : ''}`);
const fails = results.filter(([level]) => level === 'fail').length; const warns = results.filter(([level]) => level === 'warn').length;
console.log(`\n${fails ? `${fails} thing${fails === 1 ? '' : 's'} must be fixed before going live.` : 'Nothing is blocking.'}${warns ? ` ${warns} warning${warns === 1 ? '' : 's'} to read.` : ''}\n`);
process.exit(fails ? 1 : 0);

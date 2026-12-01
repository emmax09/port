// Pre-flight check for a server. In production the site runs in Docker, so run it inside the
// container, where the real settings and folders are:
//
//   docker exec codecstudio-app npm run preflight
//
// It is strictly read-only: it reads settings, looks at files and draws a test banner in memory.
// It never opens the database, never creates or changes a file, and never prints secret values,
// so it is safe to run beside the live site.
import 'dotenv/config';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

type Level = 'ok' | 'warn' | 'fail';
const results: [Level, string, string][] = [];
const note = (level: Level, name: string, detail = '') => results.push([level, name, detail]);
const env = (key: string) => String(process.env[key] || '').trim();
const writable = (path: string) => { try { accessSync(path, constants.W_OK); return true; } catch { return false; } };
// Inside a container, anything stored in the app's own folder is thrown away at the next deployment.
const inDocker = existsSync('/.dockerenv') || env('container') !== '' || env('RUNNING_IN_DOCKER') === 'true';
const appFolder = resolve('.');
const insideApp = (path: string) => path === appFolder || path.startsWith(`${appFolder}/`);
if (inDocker) note('ok', 'Where this is running', 'inside a Docker container');

const major = Number(process.versions.node.split('.')[0]);
note(major >= 20 ? 'ok' : 'fail', 'Node.js version', `v${process.versions.node}${major >= 20 ? '' : ' (version 20.19 or newer is needed)'}`);

note(env('NODE_ENV') === 'production' ? 'ok' : 'warn', 'NODE_ENV', env('NODE_ENV') === 'production' ? 'production' : 'not set to "production": the site will not serve the built pages');

const origin = env('APP_ORIGIN');
if (!origin) note('fail', 'APP_ORIGIN', 'not set. Use your live address, for example https://codecstudio.xyz');
else if (/localhost|127\.0\.0\.1/.test(origin)) note('fail', 'APP_ORIGIN', 'still a local address. Links in emails, the sitemap and article addresses would all be wrong');
else if (!origin.startsWith('https://')) note('fail', 'APP_ORIGIN', 'must start with https://. Sign-in cookies and the auto-blog key need a secure connection');
else note(/\/$/.test(origin) ? 'warn' : 'ok', 'APP_ORIGIN', /\/$/.test(origin) ? `${origin} (remove the trailing slash)` : origin);

note(env('TRUST_PROXY') === 'true' ? 'ok' : 'warn', 'TRUST_PROXY', env('TRUST_PROXY') === 'true' ? 'true' : 'not "true". The site sits behind the Nginx reverse proxy, so without it every visitor looks like the same address and sign-in limits misfire');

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
const databaseFolder = dirname(database);
if (inDocker && !env('DATABASE_PATH')) note('fail', 'Database', 'DATABASE_PATH is not set, so the database would live inside the container and be lost at the next deployment. Point it at the mounted database folder');
else if (inDocker && insideApp(database)) note('fail', 'Database', `${database} is inside the app folder of the container. Point DATABASE_PATH at the mounted database folder so deployments keep your content`);
else if (!existsSync(databaseFolder)) note('fail', 'Database', `the folder ${databaseFolder} does not exist${inDocker ? ' in the container: check the volume is mounted' : ''}`);
else if (!writable(databaseFolder)) note('fail', 'Database', `the folder ${databaseFolder} cannot be written to by this user`);
else note('ok', 'Database', existsSync(database) ? `${database} (existing database: it is kept, and new features are added to it on start)` : `${database} does not exist yet: a new, EMPTY site would be created on first start. If you expected your content here, check the path and the volume`);

const uploads = resolve(env('UPLOAD_DIR') || 'uploads');
if (inDocker && !env('UPLOAD_DIR')) note('fail', 'Uploads', 'UPLOAD_DIR is not set, so uploaded images would live inside the container and be lost at the next deployment');
else if (inDocker && insideApp(uploads)) note('fail', 'Uploads', `${uploads} is inside the app folder of the container. Point UPLOAD_DIR at the mounted uploads folder`);
else if (!existsSync(uploads)) note('fail', 'Uploads', `the folder ${uploads} does not exist${inDocker ? ' in the container: check the volume is mounted' : ''}`);
else note(writable(uploads) ? 'ok' : 'fail', 'Uploads', writable(uploads) ? uploads : `${uploads} cannot be written to by this user`);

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
note('ok', 'Auto-blog key (for the run script)', token ? 'set' : 'not set here, which is normal for the site itself. It belongs in the settings file of the machine that runs scripts/autoblog-run.sh');

try { const example = readFileSync('.env.example', 'utf8'); if (existsSync('.env') && readFileSync('.env', 'utf8') === example) note('warn', '.env', 'is still an unedited copy of .env.example'); } catch { /* optional */ }

const mark: Record<Level, string> = { ok: '  ok  ', warn: ' WARN ', fail: ' FAIL ' };
console.log('\nPre-flight check\n');
for (const [level, name, detail] of results) console.log(`[${mark[level]}] ${name}${detail ? `: ${detail}` : ''}`);
const fails = results.filter(([level]) => level === 'fail').length; const warns = results.filter(([level]) => level === 'warn').length;
console.log(`\n${fails ? `${fails} thing${fails === 1 ? '' : 's'} must be fixed before going live.` : 'Nothing is blocking.'}${warns ? ` ${warns} warning${warns === 1 ? '' : 's'} to read.` : ''}\n`);
process.exit(fails ? 1 : 0);

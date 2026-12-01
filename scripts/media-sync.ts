// Copies the images your published content uses from uploads/ into media/, the folder that is
// committed to git and deployed with the code. Run it on your own computer after adding or
// changing images, then commit the media/ folder:
//
//   npm run media:sync
//
// The site looks for an image in uploads/ first and falls back to media/, so on a server whose
// uploads folder is empty the images still appear.
//
// This only READS the database (from a copy held in memory) and never changes it. Only images
// that live content refers to are copied; drafts in the bin, old revisions, admin avatars and
// documents such as a CV are left out. Images no longer used are removed from media/.
import 'dotenv/config';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;
const databasePath = resolve(process.env.DATABASE_PATH || 'data/codecstudio.sqlite');
const uploads = resolve(process.env.UPLOAD_DIR || 'uploads');
const media = resolve('media');
if (!existsSync(databasePath)) { console.error(`No database at ${databasePath}. Run this where your content lives (your own computer).`); process.exit(1); }

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');
const SQL = await initSqlJs();
const database = new SQL.Database(readFileSync(databasePath));
const rows = (sql: string) => { const result = database.exec(sql)[0]; return result ? result.values.map((row: unknown[]) => row.map((cell) => (typeof cell === 'string' ? cell : '')).join('\n')) : []; };

// Everything a visitor can see: live and draft articles and projects (not the bin), services,
// testimonials, and the site settings that hold the portrait, logo and sharing image.
const text = [
  ...rows("SELECT * FROM blog_posts WHERE status != 'archived'"),
  ...rows("SELECT * FROM projects WHERE status != 'archived'"),
  ...rows('SELECT * FROM services'),
  ...rows('SELECT * FROM testimonials'),
  ...rows("SELECT value_json FROM site_settings WHERE key IN ('profile', 'homepage', 'seo', 'features', 'chatbot')"),
].join('\n');
database.close();

const wanted = new Set([...text.matchAll(/\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]*)/g)].map((match) => match[1]).filter((name) => IMAGE.test(name)));
mkdirSync(media, { recursive: true });
let copied = 0; let kept = 0; let removed = 0; let bytes = 0; const missing: string[] = [];
for (const name of [...wanted].sort()) {
  const from = resolve(uploads, name); const to = resolve(media, name);
  if (!existsSync(from)) { if (existsSync(to)) { kept += 1; bytes += statSync(to).size; } else missing.push(name); continue; }
  if (existsSync(to) && statSync(to).size === statSync(from).size) { kept += 1; } else { copyFileSync(from, to); copied += 1; }
  bytes += statSync(to).size;
}
for (const name of readdirSync(media)) { if (IMAGE.test(name) && !wanted.has(name)) { rmSync(resolve(media, name)); removed += 1; } }

console.log(`media/: ${wanted.size - missing.length} images in use (${(bytes / 1024 / 1024).toFixed(1)} MB). ${copied} copied, ${kept} already there, ${removed} no longer used and removed.`);
if (missing.length) console.log(`${missing.length} image(s) are referred to by content but are not in uploads/ or media/, so they will be broken everywhere:\n  ${missing.slice(0, 12).join('\n  ')}`);
console.log(copied || removed ? 'Next: commit the media/ folder and push.' : 'Nothing changed.');

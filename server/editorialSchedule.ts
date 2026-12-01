// The editorial system's routine work, run inside the site's own process (never as a second
// program, because only one process may write the database):
//  - daily: fetch Search Console and Analytics; every six hours: fetch trends;
//  - weekly and monthly: save an analysis;
//  - on each pass: retire stale ideas, raise improvement suggestions, and make sure every
//    published article has its social posts waiting.
import { overdueSources, runSync } from './editorialData.ts';
import { expireTopics } from './editorialTopics.ts';
import { refreshTasks, reportsDue, saveReport } from './editorialInsights.ts';
import { ensureSocialPacks } from './social.ts';

let started = false;
export async function editorialPass() {
  const due = overdueSources();
  if (due.length) await runSync(due, 'schedule');
  expireTopics();
  for (const kind of reportsDue()) saveReport(kind);
  refreshTasks();
  ensureSocialPacks();
}

/** Starts the routine. Does nothing in tests, and nothing if called twice. */
export function startEditorialSchedule() {
  if (started || process.env.NODE_ENV === 'test' || process.env.EDITORIAL_SCHEDULE === 'off') return;
  started = true;
  const pass = () => { editorialPass().catch((error) => console.error('The editorial routine did not finish:', error)); };
  setTimeout(pass, 90_000).unref?.();                       // shortly after start-up, once the site is serving
  setInterval(pass, 30 * 60_000).unref?.();                 // then every half hour (each task decides if it is due)
}

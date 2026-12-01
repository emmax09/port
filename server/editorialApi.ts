// Admin endpoints for the Editorial screen and the social media queue. Every route here sits
// behind the admin sign-in (they are registered after it) and every change is written to the
// activity log.
import type { Router } from 'express';
import { logActivity } from './db.ts';
import { HttpError } from './resources.ts';
import { SOURCES, dataStatus, getEditorialSettings, runSync, saveEditorialSettings, syncHistory } from './editorialData.ts';
import { decideTopic, proposeTopics } from './editorialTopics.ts';
import { decideTask, editorialDashboard, listReports, refreshTasks, saveReport } from './editorialInsights.ts';
import { createSocialPack, ensureSocialPacks, listSocialPosts, socialPlatforms, updateSocialPost } from './social.ts';

const pass = (error: any, next: (error: unknown) => void) => next(error?.status ? new HttpError(error.status, error.message) : error);

export function registerEditorialRoutes(router: Router, limiter: (name: string, limit: number, windowMs: number) => any) {
  router.get('/editorial', (req, res, next) => { try { return res.json(editorialDashboard(req.query.days)); } catch (error) { return pass(error, next); } });

  router.put('/editorial/settings', (req: any, res, next) => {
    try {
      saveEditorialSettings(req.body || {});
      logActivity(req.admin.id, 'updated', 'settings', 'editorial', 'Updated editorial settings');
      return res.json({ settings: getEditorialSettings(), status: dataStatus() });
    } catch (error) { return pass(error, next); }
  });

  // Fetching talks to Google, so it is limited, and only one fetch runs at a time.
  router.post('/editorial/sync', limiter('editorial-sync', 10, 10 * 60 * 1000), async (req: any, res, next) => {
    try {
      const wanted = (Array.isArray(req.body?.sources) ? req.body.sources : [...SOURCES]).filter((source: string) => (SOURCES as readonly string[]).includes(source));
      await runSync(wanted.length ? wanted : [...SOURCES], 'manual');
      logActivity(req.admin.id, 'updated', 'settings', 'editorial', `Fetched ${wanted.join(', ') || 'all sources'}`);
      return res.json({ status: dataStatus(), history: syncHistory(30) });
    } catch (error) { return pass(error, next); }
  });

  router.post('/editorial/topics', (req: any, res, next) => {
    try {
      const [saved] = proposeTopics([req.body || {}], 'admin');
      if (!saved.saved) throw new HttpError(400, (saved as any).problems.join(' '));
      logActivity(req.admin.id, 'created', 'topic', (saved as any).id, `Added the idea “${(saved as any).title}”`);
      return res.status(201).json(saved);
    } catch (error) { return pass(error, next); }
  });
  router.put('/editorial/topics/:id', (req: any, res, next) => {
    try {
      const topic = decideTopic(String(req.params.id), req.body?.decision);
      logActivity(req.admin.id, 'updated', 'topic', topic.id, `Marked the idea “${topic.title}” as ${topic.status}`);
      return res.json(topic);
    } catch (error) { return pass(error, next); }
  });

  router.post('/editorial/tasks/refresh', (req: any, res, next) => {
    try { const added = refreshTasks(); logActivity(req.admin.id, 'updated', 'settings', 'editorial', `Looked for improvements (${added} new)`); return res.json({ added }); } catch (error) { return pass(error, next); }
  });
  router.put('/editorial/tasks/:id', (req: any, res, next) => {
    try {
      const task = decideTask(String(req.params.id), req.body?.decision, req.admin.id);
      logActivity(req.admin.id, 'updated', 'posts', task.postId, `${task.status === 'approved' ? 'Approved' : task.status === 'dismissed' ? 'Dismissed' : 'Updated'} the suggestion “${task.typeName}” for “${task.title}”`);
      return res.json(task);
    } catch (error) { return pass(error, next); }
  });

  router.post('/editorial/reports', (req: any, res, next) => {
    try {
      const kind = req.body?.kind === 'monthly' ? 'monthly' : 'weekly';
      saveReport(kind);
      logActivity(req.admin.id, 'created', 'report', kind, `Ran the ${kind} analysis`);
      return res.status(201).json({ reports: listReports(8) });
    } catch (error) { return pass(error, next); }
  });

  /* ---- social media queue ---- */
  router.get('/social', (req, res, next) => {
    try { ensureSocialPacks(); return res.json({ ...listSocialPosts({ status: String(req.query.status || ''), platform: String(req.query.platform || '') }), platforms: socialPlatforms() }); } catch (error) { return pass(error, next); }
  });
  router.put('/social/:id', (req: any, res, next) => {
    try {
      const post: any = updateSocialPost(String(req.params.id), req.body || {});
      logActivity(req.admin.id, 'updated', 'social', post.id, `${post.platformName} post for “${post.article}”: ${post.status}`);
      return res.json(post);
    } catch (error) { return pass(error, next); }
  });
  router.post('/social/packs/:postId', (req: any, res, next) => {
    try { const pack = createSocialPack(String(req.params.postId)); logActivity(req.admin.id, 'created', 'social', req.params.postId, 'Prepared social posts'); return res.status(201).json(pack); } catch (error) { return pass(error, next); }
  });
}

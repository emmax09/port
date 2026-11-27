import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const testDirectory = mkdtempSync(join(tmpdir(), 'codecstudio-test-'));
const publicDirectory = join(testDirectory, 'public');
mkdirSync(publicDirectory);
writeFileSync(join(publicDirectory, 'index.html'), '<!doctype html><html><head><title>Default</title><meta name="description" content="Default description"><meta property="og:title" content="Default"><meta property="og:description" content="Default description"><meta property="og:type" content="website"></head><body><div id="root"></div></body></html>');
const origin = 'http://localhost:5100';
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN = origin;
process.env.DATABASE_PATH = join(testDirectory, 'test.sqlite');
process.env.UPLOAD_DIR = join(testDirectory, 'uploads');
delete process.env.SMTP_HOST;
delete process.env.SMTP_FROM;
delete process.env.INQUIRY_NOTIFY_EMAIL;

const [{ initializeDatabase, closeDatabase, run }, { hashPassword, verifyPassword }, { createApp }, supertest] = await Promise.all([
  import('../server/db.ts'),
  import('../server/security.ts'),
  import('../server/app.ts'),
  import('supertest'),
]);
const request = supertest.default;
const app = createApp({ production: false });
const productionApp = createApp({ production: true, staticDirectory: publicDirectory });
const agent = request.agent(app);
let csrfToken = '';

before(async () => {
  await initializeDatabase();
  run('INSERT INTO admin_users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)', [
    randomUUID(), 'owner@example.test', await hashPassword('correct horse battery staple'), 'owner', new Date().toISOString(),
  ]);
});

after(() => {
  closeDatabase();
  rmSync(testDirectory, { recursive: true, force: true });
});

test('public and admin portfolio journeys', async (t) => {
  await t.test('password verification rejects altered work factors', async () => {
    assert.equal(await verifyPassword('password', 'scrypt$999999999$8$1$not-a-salt$not-a-hash'), false);
  });

  await t.test('public content contains no invented owner details or unpublished work', async () => {
    const content = await request(app).get('/api/public/content').expect(200);
    assert.equal(content.body.profile.email, '');
    assert.equal(content.body.projects.length, 0);
    assert.ok(content.body.services.some((service) => service.title === 'WordPress development'));
    assert.equal(content.body.features.paymentsEnabled, false);
    await request(app).post('/api/public/chat').set('Origin', origin).set('Content-Type', 'application/json').send('{invalid json').expect(400);
  });

  await t.test('admin API rejects unsigned requests and enforces CSRF after login', async () => {
    await request(app).get('/api/admin/resources/projects').expect(401);
    await agent.post('/api/admin/auth/login').set('Origin', origin).send({ email: 'owner@example.test', password: 'incorrect password' }).expect(401);
    const login = await agent.post('/api/admin/auth/login').set('Origin', origin)
      .send({ email: 'owner@example.test', password: 'correct horse battery staple' }).expect(200);
    csrfToken = login.body.csrfToken;
    assert.equal(login.body.user.role, 'owner');
    await agent.post('/api/admin/resources/projects').set('Origin', origin).send({}).expect(403);
    await agent.post('/api/admin/uploads').set('Origin', origin).set('x-csrf-token', csrfToken)
      .attach('image', Buffer.from('not an image'), { filename: 'bad.png', contentType: 'image/png' }).expect(400);
  });

  await t.test('project drafts stay private and publishing makes a case study available', async () => {
    const draft = await agent.post('/api/admin/resources/projects').set('Origin', origin).set('x-csrf-token', csrfToken).send({
      title: 'Sample case study', slug: 'sample-case-study', summary: 'A real-world project summary added for the integration check.', status: 'draft',
    }).expect(201);
    await request(app).get('/api/public/projects/sample-case-study').expect(404);
    await agent.put(`/api/admin/resources/projects/${draft.body.id}`).set('Origin', origin).set('x-csrf-token', csrfToken)
      .send({ ...draft.body, status: 'published' }).expect(200);
    const publicProject = await request(app).get('/api/public/projects/sample-case-study').expect(200);
    assert.equal(publicProject.body.title, 'Sample case study');
    await agent.post('/api/admin/resources/projects').set('Origin', origin).set('x-csrf-token', csrfToken).send({
      title: 'Duplicate slug', slug: 'sample-case-study', summary: 'This item should not replace the first item.', status: 'draft',
    }).expect(409);
  });

  await t.test('blog drafts stay private and rendered Markdown is sanitized', async () => {
    const preview = await agent.post('/api/admin/preview/markdown').set('Origin', origin).set('x-csrf-token', csrfToken)
      .send({ markdown: '<script>alert(1)</script>\n\n**preview**' }).expect(200);
    assert.doesNotMatch(preview.body.html, /<script/i);
    assert.match(preview.body.html, /<strong>preview<\/strong>/);
    const draft = await agent.post('/api/admin/resources/posts').set('Origin', origin).set('x-csrf-token', csrfToken).send({
      title: 'Safe article', slug: 'safe-article', excerpt: 'An article used to check safe publishing.',
      bodyMarkdown: '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1))', status: 'draft',
    }).expect(201);
    await request(app).get('/api/public/posts/safe-article').expect(404);
    await agent.put(`/api/admin/resources/posts/${draft.body.id}`).set('Origin', origin).set('x-csrf-token', csrfToken)
      .send({ ...draft.body, status: 'published' }).expect(200);
    const published = await request(app).get('/api/public/posts/safe-article').expect(200);
    assert.doesNotMatch(published.body.bodyHtml, /<script|onerror|javascript:/i);
    const sharePage = await request(productionApp).get('/blog/safe-article').expect(200);
    assert.match(sharePage.text, /<title>Safe article — codecSTUDIO<\/title>/);
    assert.match(sharePage.text, /property="og:description" content="An article used to check safe publishing\."/);
    await request(productionApp).get('/admin').expect(200).expect(/name="robots" content="noindex, nofollow"/);
    await request(productionApp).get('/not-a-page').expect(404);
    const sitemap = await request(app).get('/sitemap.xml').expect(200);
    assert.match(sitemap.text, /\/blog\/safe-article/);
    assert.match((await request(app).get('/robots.txt').expect(200)).text, /Disallow: \/admin/);
  });

  await t.test('inquiries validate, persist, and can be managed by an admin', async () => {
    await request(app).post('/api/public/inquiries').set('Origin', origin).send({ name: 'A Client', email: 'bad', message: 'Short' }).expect(400);
    await request(app).post('/api/public/inquiries').set('Origin', origin).send({
      name: 'A Client', email: 'client@example.test', projectType: 'Website design', timeline: 'Flexible',
      message: 'I would like to discuss a new website for my business.',
    }).expect(201, { ok: true, notificationSent: false });
    const inquiries = await agent.get('/api/admin/resources/inquiries').expect(200);
    assert.equal(inquiries.body.length, 1);
    assert.equal(inquiries.body[0].status, 'new');
    const updated = await agent.put(`/api/admin/resources/inquiries/${inquiries.body[0].id}`).set('Origin', origin)
      .set('x-csrf-token', csrfToken).send({ status: 'in_progress', adminNotes: 'Follow up about scope.' }).expect(200);
    assert.equal(updated.body.status, 'in_progress');
    assert.deepEqual(updated.body.statusHistory.map((item) => item.status), ['in_progress', 'new']);
    await agent.delete(`/api/admin/resources/inquiries/${inquiries.body[0].id}`).set('Origin', origin)
      .set('x-csrf-token', csrfToken).expect(200, { ok: true });
    assert.equal((await agent.get('/api/admin/resources/inquiries').expect(200)).body.length, 0);
  });

  await t.test('assistant provides FAQ answers and a safe handoff without storing messages', async () => {
    const faq = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?' }).expect(200);
    assert.match(faq.body.answer, /WordPress development/);
    const browse = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'Tell me about WordPress development websites' }).expect(200);
    assert.equal(browse.body.linkLabel, 'View WordPress development');
    assert.equal(browse.body.link, '/services#wordpress-development');
    const fallback = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'Do you guarantee a 90 percent conversion increase?' }).expect(200);
    assert.equal(fallback.body.handoff, true);
    assert.equal(fallback.body.contactUrl, '/contact');
  });

  await t.test('assistant requests are rate limited and reject cross-origin writes', async () => {
    await request(app).post('/api/public/chat').send({ message: 'What services do you offer?' }).expect(403);
    for (let index = 0; index < 27; index += 1) {
      await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?' }).expect(200);
    }
    await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?' }).expect(429);
  });

  await t.test('settings reject malformed social link entries', async () => {
    const settings = (await agent.get('/api/admin/settings').expect(200)).body;
    settings.profile.socials = [null];
    await agent.put('/api/admin/settings').set('Origin', origin).set('x-csrf-token', csrfToken).send(settings).expect(400);
  });

  await t.test('login session logout removes admin access', async () => {
    await agent.post('/api/admin/auth/logout').set('Origin', origin).set('x-csrf-token', csrfToken).send({}).expect(200);
    await agent.get('/api/admin/resources/projects').expect(401);
  });
});

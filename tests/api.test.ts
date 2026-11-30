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
// An empty value stops dotenv loading a real key, so tests never call OpenAI.
process.env.OPENAI_API_KEY = '';
const chatContact = { name: 'Test Visitor', email: 'visitor@example.test' };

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
    // Only the two labelled demo concepts are seeded; nothing unpublished leaks.
    assert.deepEqual(content.body.projects.map((project) => project.slug).sort(), ['kin-homeware-commerce-concept', 'orbit-product-website-concept']);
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

  await t.test('assistant provides FAQ answers and a safe handoff', async () => {
    const faq = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?', contact: chatContact }).expect(200);
    assert.match(faq.body.answer, /WordPress development/);
    const browse = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'Tell me about WordPress development websites', contact: chatContact }).expect(200);
    assert.equal(browse.body.linkLabel, 'View WordPress development');
    assert.equal(browse.body.link, '/services#wordpress-development');
    const typo = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'how mch for a wesbite', contact: chatContact }).expect(200);
    assert.match(typo.body.answer, /custom quote/i);
    assert.equal(typo.body.link, '/#pricing');
    const project = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'tell me about the KIN project', contact: chatContact }).expect(200);
    assert.equal(project.body.link, '/projects/kin-homeware-commerce-concept');
    const recommend = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'I need an online store for my bakery', contact: chatContact }).expect(200);
    assert.equal(recommend.body.handoff, true);
    assert.match(recommend.body.answer, /recommend/i);
    const fallback = await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'Do you guarantee a 90 percent conversion increase?', contact: chatContact }).expect(200);
    assert.equal(fallback.body.handoff, true);
    assert.equal(fallback.body.contactUrl, '/contact');
  });

  await t.test('assistant requests are rate limited and reject cross-origin writes', async () => {
    await request(app).post('/api/public/chat').send({ message: 'What services do you offer?' }).expect(403);
    for (let index = 0; index < 24; index += 1) {
      await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?', contact: chatContact }).expect(200);
    }
    await request(app).post('/api/public/chat').set('Origin', origin).send({ message: 'What services do you offer?', contact: chatContact }).expect(429);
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

test('admin security: profile, optional two-factor sign-in, history and sessions', async () => {
  const { totpCode, currentTotpStep } = await import('../server/totp.ts');
  const email = 'security@example.test';
  const password = 'another long passphrase here';
  run('INSERT INTO admin_users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)', [randomUUID(), email, await hashPassword(password), 'admin', new Date().toISOString()]);
  const browser = request.agent(app);
  const signIn = await browser.post('/api/admin/auth/login').set('Origin', origin).set('User-Agent', 'Mozilla/5.0 (Macintosh) Chrome/130').send({ email, password }).expect(200);
  let token = signIn.body.csrfToken;
  assert.equal(signIn.body.user.twoFactorEnabled, false);

  // Profile: avatar must be an uploaded image path.
  await browser.put('/api/admin/account').set('Origin', origin).set('x-csrf-token', token).send({ displayName: 'Sec', avatarUrl: 'https://evil.example/a.png' }).expect(400);
  const profile = await browser.put('/api/admin/account').set('Origin', origin).set('x-csrf-token', token).send({ displayName: 'Sec', avatarUrl: '/uploads/123e4567-e89b-12d3-a456-426614174000.png' }).expect(200);
  assert.equal(profile.body.displayName, 'Sec');
  assert.equal((await browser.get('/api/admin/auth/session').expect(200)).body.user.avatarUrl, '/uploads/123e4567-e89b-12d3-a456-426614174000.png');

  // Turn on two-factor: a wrong code is refused, the current code works and returns recovery codes.
  const setup = await browser.post('/api/admin/security/2fa/setup').set('Origin', origin).set('x-csrf-token', token).send({}).expect(200);
  assert.match(setup.body.qr, /^data:image\/png;base64,/);
  assert.match(setup.body.otpauthUrl, /^otpauth:\/\/totp\//);
  await browser.post('/api/admin/security/2fa/enable').set('Origin', origin).set('x-csrf-token', token).send({ code: '000000' === totpCode(setup.body.secret) ? '111111' : '000000' }).expect(400);
  const enabled = await browser.post('/api/admin/security/2fa/enable').set('Origin', origin).set('x-csrf-token', token).send({ code: totpCode(setup.body.secret) }).expect(200);
  assert.equal(enabled.body.recoveryCodes.length, 8);
  const overview = await browser.get('/api/admin/security/overview').expect(200);
  assert.equal(overview.body.twoFactorEnabled, true);
  assert.equal(overview.body.recoveryCodesRemaining, 8);

  // Signing in now needs a code; the password alone does not create a session.
  const phone = request.agent(app);
  const first = await phone.post('/api/admin/auth/login').set('Origin', origin).set('User-Agent', 'Mozilla/5.0 (iPhone) Safari/605').send({ email, password }).expect(200);
  assert.equal(first.body.twoFactorRequired, true);
  assert.equal(first.body.user, undefined);
  await phone.get('/api/admin/resources/projects').expect(401);
  await phone.post('/api/admin/auth/login/verify').set('Origin', origin).send({ challenge: first.body.challenge, code: '12345' }).expect(400);
  await phone.post('/api/admin/auth/login/verify').set('Origin', origin).send({ challenge: first.body.challenge, code: totpCode(setup.body.secret, currentTotpStep() + 5) }).expect(401);
  const verified = await phone.post('/api/admin/auth/login/verify').set('Origin', origin).set('User-Agent', 'Mozilla/5.0 (iPhone) Safari/605').send({ challenge: first.body.challenge, code: totpCode(setup.body.secret, currentTotpStep() + 1) }).expect(200);
  assert.equal(verified.body.user.twoFactorEnabled, true);
  const phoneToken = verified.body.csrfToken;
  await phone.get('/api/admin/resources/projects').expect(200);
  // The same challenge cannot be reused.
  await request(app).post('/api/admin/auth/login/verify').set('Origin', origin).send({ challenge: first.body.challenge, code: totpCode(setup.body.secret) }).expect(401);

  // A recovery code works once.
  const lost = request.agent(app);
  const second = await lost.post('/api/admin/auth/login').set('Origin', origin).send({ email, password }).expect(200);
  await lost.post('/api/admin/auth/login/verify').set('Origin', origin).send({ challenge: second.body.challenge, code: enabled.body.recoveryCodes[0], recovery: true }).expect(200);
  const third = await request(app).post('/api/admin/auth/login').set('Origin', origin).send({ email, password }).expect(200);
  await request(app).post('/api/admin/auth/login/verify').set('Origin', origin).send({ challenge: third.body.challenge, code: enabled.body.recoveryCodes[0], recovery: true }).expect(401);

  // The assistant knowledge base and private test console.
  const knowledge = await browser.get('/api/admin/assistant/knowledge').expect(200);
  assert.ok(knowledge.body.documents > 5 && knowledge.body.byType.Service > 0);
  const tested = await browser.post('/api/admin/assistant/test').set('Origin', origin).set('x-csrf-token', token).send({ message: 'What services do you offer?' }).expect(200);
  assert.match(tested.body.answer, /WordPress development/);
  assert.equal(tested.body.source, 'site');

  // The activity log names who acted.
  const activity = await browser.get('/api/admin/activity').expect(200);
  assert.ok(activity.body.some((item) => item.action === 'enabled' && item.entityType === 'security' && item.actor?.email === email));
  assert.ok(activity.body.every((item) => 'title' in item));

  // Login history and sessions.
  const logins = await browser.get('/api/admin/security/logins').expect(200);
  const outcomes = logins.body.map((item) => item.outcome);
  for (const outcome of ['success', 'success_authenticator', 'success_recovery', 'wrong_2fa_code', 'wrong_recovery_code']) assert.ok(outcomes.includes(outcome), outcome);
  const sessions = await browser.get('/api/admin/security/sessions').expect(200);
  assert.equal(sessions.body.length, 3);
  assert.equal(sessions.body.filter((item) => item.current).length, 1);
  const phoneSession = sessions.body.find((item) => /iPhone/.test(item.userAgent));
  await browser.delete(`/api/admin/security/sessions/${phoneSession.id}`).set('Origin', origin).set('x-csrf-token', token).expect(200);
  await phone.get('/api/admin/resources/projects').expect(401);
  const others = await browser.post('/api/admin/security/sessions/revoke-others').set('Origin', origin).set('x-csrf-token', token).send({}).expect(200);
  assert.equal(others.body.ended, 1);
  await lost.get('/api/admin/resources/projects').expect(401);
  void phoneToken;

  // Projects can be duplicated (as a draft) and deleted permanently.
  const projectsList = await browser.get('/api/admin/resources/projects').expect(200);
  const original = projectsList.body.find((item) => item.slug === 'kin-homeware-commerce-concept');
  const copy = await browser.post(`/api/admin/resources/projects/${original.id}/duplicate`).set('Origin', origin).set('x-csrf-token', token).send({}).expect(201);
  assert.equal(copy.body.status, 'draft');
  assert.equal(copy.body.slug, 'kin-homeware-commerce-concept-copy');
  await browser.delete(`/api/admin/resources/projects/${copy.body.id}/permanent`).set('Origin', origin).expect(403);
  await browser.delete(`/api/admin/resources/projects/${copy.body.id}/permanent`).set('Origin', origin).set('x-csrf-token', token).expect(200);
  await browser.delete(`/api/admin/resources/projects/${original.id}/permanent`).set('Origin', origin).set('x-csrf-token', token).expect(200);
  await request(app).get('/api/public/projects/kin-homeware-commerce-concept').expect(404);
  const after = await browser.get('/api/admin/resources/projects').expect(200);
  assert.ok(!after.body.some((item) => item.id === original.id || item.id === copy.body.id));
  await browser.delete(`/api/admin/resources/projects/${original.id}/permanent`).set('Origin', origin).set('x-csrf-token', token).expect(404);

  // Turning two-factor off needs the password.
  await browser.post('/api/admin/security/2fa/disable').set('Origin', origin).set('x-csrf-token', token).send({ password: 'wrong password' }).expect(400);
  await browser.post('/api/admin/security/2fa/disable').set('Origin', origin).set('x-csrf-token', token).send({ password }).expect(200);
  const plain = await request(app).post('/api/admin/auth/login').set('Origin', origin).send({ email, password });
  assert.ok(plain.status === 200 || plain.status === 429);
  if (plain.status === 200) assert.ok(plain.body.user && !plain.body.twoFactorRequired);
  token = '';
});

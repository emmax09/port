// Read-only access to Google's reporting APIs (Search Console and Analytics) using a service
// account: a robot identity that Google issues a key file for. The site owner adds that robot's
// email address as a viewer on their Search Console property and their Analytics property.
//
// The key is read from the server's environment or a file on the server. It is never stored in
// the database, never sent to the browser and never given to the AI writer.
import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export const GOOGLE_READ_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly'];
const tokenUrl = () => process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';

type Account = { email: string; key: string };
let cached: { signature: string; account: Account | null; problem: string } | null = null;

/** Reads the service account from GOOGLE_SERVICE_ACCOUNT_FILE or GOOGLE_SERVICE_ACCOUNT_JSON. */
function account(): { account: Account | null; problem: string } {
  const file = String(process.env.GOOGLE_SERVICE_ACCOUNT_FILE || '').trim();
  const inline = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  const signature = `${file}|${inline.length}|${inline.slice(0, 12)}`;
  if (cached?.signature === signature) return cached;
  let result: { account: Account | null; problem: string };
  if (!file && !inline) result = { account: null, problem: '' };
  else {
    try {
      let text = inline;
      if (file) { if (!existsSync(file)) throw new Error(`The key file ${file} was not found on the server.`); text = readFileSync(file, 'utf8'); }
      // Docker's env files keep quotation marks as part of the value, so a value pasted as "…" or '…' arrives with them.
      text = text.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
      // The JSON may be pasted as it is, or base64-encoded so it fits on one line of an env file.
      const raw = text.startsWith('{');
      if (!raw) text = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8');
      let parsed: any;
      try { parsed = JSON.parse(text); }
      catch {
        // Say what is actually wrong: these are the two ways a pasted key gets damaged.
        if (raw) throw new Error('That is not usable: the key was pasted as plain JSON and only part of it arrived (an env file reads one line, and the key file has many). Use the one-line form instead: base64 -i key.json | tr -d "\\n"');
        if (!text.trim().startsWith('{')) throw new Error('That is not usable: the value is not the key file in base64. Copy it again with: base64 -i key.json | tr -d "\\n"  and paste it with no quotation marks or spaces.');
        throw new Error('That is not usable: the key was cut short when it was pasted (it should be one unbroken line of about 3,000 characters). Copy it again and paste it on a single line.');
      }
      if (parsed.type !== 'service_account' || !parsed.client_email || !parsed.private_key) throw new Error('That is not a service account key (it needs "type": "service_account", a client_email and a private_key).');
      result = { account: { email: String(parsed.client_email), key: String(parsed.private_key) }, problem: '' };
    } catch (error: any) {
      result = { account: null, problem: error?.message?.startsWith('The key file') || error?.message?.startsWith('That is not') ? error.message : 'The service account key could not be read. Check it is the complete JSON file from Google.' };
    }
  }
  cached = { signature, ...result };
  return result;
}

/** Whether a key is present, and the robot's email address (which is not a secret: it is what gets added as a viewer). */
export function googleAccountStatus() {
  const { account: found, problem } = account();
  return { configured: Boolean(found), email: found?.email || '', problem };
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');
let token: { value: string; expires: number; email: string } | null = null;

/** A short-lived access token, limited to the two read-only scopes. */
async function accessToken() {
  const { account: found, problem } = account();
  if (!found) throw Object.assign(new Error(problem || 'No Google service account is configured.'), { code: 'not-configured' });
  if (token && token.email === found.email && token.expires > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const claim = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({ iss: found.email, scope: GOOGLE_READ_SCOPES.join(' '), aud: tokenUrl(), iat: now, exp: now + 3600 }))}`;
  let signature: string;
  try { signature = createSign('RSA-SHA256').update(claim).sign(found.key, 'base64url'); }
  catch { throw Object.assign(new Error('The service account key is damaged: its private key could not be used.'), { code: 'bad-key' }); }
  const response = await fetch(tokenUrl(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${claim}.${signature}` }), signal: AbortSignal.timeout(20_000) });
  const body: any = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw Object.assign(new Error(`Google did not accept the service account key${body.error_description ? `: ${String(body.error_description).slice(0, 160)}` : '.'}`), { code: 'refused' });
  token = { value: body.access_token, expires: Date.now() + (Number(body.expires_in) || 3600) * 1000, email: found.email };
  return token.value;
}

/** Calls a Google reporting API and returns its JSON, with errors turned into plain sentences. */
export async function googleReport(url: string, payload: unknown) {
  const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000) });
  const body: any = await response.json().catch(() => ({}));
  if (response.ok) return body;
  const reason = String(body?.error?.message || '').slice(0, 220);
  // A 403 has two quite different causes; say which, so the owner fixes the right thing.
  if (response.status === 403 && /has not been used in project|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(body?.error || ''))) {
    const api = /analyticsdata/i.test(url) ? 'Google Analytics Data API' : 'Google Search Console API';
    throw Object.assign(new Error(`The ${api} is switched off in the Google Cloud project this key belongs to. Open console.cloud.google.com, choose that project, search for “${api}” and press Enable. Then wait a minute and fetch again.`), { code: 'api-disabled' });
  }
  if (response.status === 403) throw Object.assign(new Error(`Google refused access. Add the service account's email address as a user with read access to this property.${reason ? ` (${reason})` : ''}`), { code: 'forbidden' });
  if (response.status === 404) throw Object.assign(new Error(`Google could not find that property. Check the address or ID is exactly as Google shows it.${reason ? ` (${reason})` : ''}`), { code: 'not-found' });
  throw Object.assign(new Error(`Google answered with an error (${response.status})${reason ? `: ${reason}` : '.'}`), { code: 'error' });
}

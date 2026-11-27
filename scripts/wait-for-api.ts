import 'dotenv/config';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.API_PORT || process.env.PORT || 3001);
const timeoutAt = Date.now() + 15_000;

function isApiReady() {
  return new Promise<boolean>((resolve) => {
    const request = get({ hostname: '127.0.0.1', port, path: '/api/health', timeout: 800 }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => resolve(response.statusCode === 200 && body === '{"ok":true}'));
    });

    request.on('error', () => resolve(false));
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
  });
}

while (Date.now() < timeoutAt) {
  if (await isApiReady()) process.exit(0);
  await delay(250);
}

console.error(`API did not become ready at 127.0.0.1:${port} within 15 seconds.`);
process.exitCode = 1;

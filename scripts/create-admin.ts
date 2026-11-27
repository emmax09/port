import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { hashPassword } from '../server/security.ts';
import { initializeDatabase, one, run } from '../server/db.ts';

function question(prompt: string): Promise<string> {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => io.question(prompt, (answer) => { io.close(); resolve(answer.trim()); }));
}

function secret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Run this command in a terminal so the password can be entered without echo.');
  }
  emitKeypressEvents(process.stdin);
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk) => {
      const input = chunk.toString('utf8');
      if (input === '\u0003') return finish(new Error('Cancelled.'));
      if (input === '\r' || input === '\n') return finish();
      if (input === '\u007f' || input === '\b') { value = value.slice(0, -1); return; }
      if (/^[\x20-\x7e]+$/.test(input) && value.length + input.length <= 256) value += input;
    };
    process.stdin.on('data', onData);
  });
}

try {
  await initializeDatabase();
  const email = (process.argv[2] || await question('Admin email: ')).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  const password = await secret('Admin password (minimum 14 characters): ');
  const confirmation = await secret('Confirm password: ');
  if (password.length < 14) throw new Error('Use a password with at least 14 characters.');
  if (password !== confirmation) throw new Error('The passwords did not match.');
  if (one('SELECT id FROM admin_users WHERE email = ?', [email])) throw new Error('An admin with this email already exists.');

  const id = randomUUID();
  const role = one('SELECT id FROM admin_users LIMIT 1') ? 'admin' : 'owner';
  const createdAt = new Date().toISOString();
  run('INSERT INTO admin_users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, email, await hashPassword(password), role, createdAt]);
  console.log(`Created ${role} account for ${email}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

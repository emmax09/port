// Turns off two-factor authentication for an admin who has lost both their
// authenticator app and their recovery codes. Requires access to the server.
// Usage: npm run admin:reset-2fa -- you@example.com
import 'dotenv/config';
import { createInterface } from 'node:readline';
import { initializeDatabase, logActivity, one, run, transaction } from '../server/db.ts';

function question(prompt: string): Promise<string> {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => io.question(prompt, (answer) => { io.close(); resolve(answer.trim()); }));
}

try {
  await initializeDatabase();
  const email = (process.argv[2] || await question('Admin email: ')).toLowerCase();
  const user = one('SELECT id, email, totp_enabled FROM admin_users WHERE email = ?', [email]);
  if (!user) throw new Error(`No admin account uses ${email}.`);
  if (!user.totp_enabled) {
    console.log(`Two-factor authentication is already off for ${email}.`);
  } else {
    transaction(() => {
      run(`UPDATE admin_users SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = 0, totp_enabled_at = NULL,
        totp_last_step = NULL, recovery_codes_json = '[]' WHERE id = ?`, [user.id]);
      run('DELETE FROM admin_sessions WHERE user_id = ?', [user.id]);
      run('DELETE FROM admin_login_challenges WHERE user_id = ?', [user.id]);
      logActivity(user.id, 'disabled', 'security', user.id, 'Two-factor authentication reset from the server');
    });
    console.log(`Two-factor authentication is now off for ${email}, and all its sessions were signed out.`);
    console.log('Sign in with your password, then turn two-factor back on in Site settings → Security.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

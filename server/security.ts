import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';

const scrypt = (password: string, salt: Buffer, keyLength: number, options: ScryptOptions) => new Promise<Buffer>((resolve, reject) => {
  scryptCallback(password, salt, keyLength, options, (error, derived) => {
    if (error) reject(error);
    else resolve(derived);
  });
});
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, SCRYPT_OPTIONS);
  return `scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, cost, blockSize, parallelization, saltText, digestText] = String(encoded).split('$');
  if (algorithm !== 'scrypt' || cost !== String(SCRYPT_OPTIONS.N) || blockSize !== String(SCRYPT_OPTIONS.r)
    || parallelization !== String(SCRYPT_OPTIONS.p) || !saltText || !digestText) return false;
  const salt = Buffer.from(saltText, 'base64url');
  const expected = Buffer.from(digestText, 'base64url');
  if (expected.length !== 64 || salt.length !== 16) return false;
  const derived = Buffer.from(await scrypt(password, salt, expected.length, {
    N: Number(cost), r: Number(blockSize), p: Number(parallelization), maxmem: 64 * 1024 * 1024,
  }));
  return timingSafeEqual(expected, derived);
}

export const sha256 = (value: string) => {
  return createHash('sha256').update(value).digest('hex');
};

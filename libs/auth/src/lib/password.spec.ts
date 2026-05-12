import { BCRYPT_MIN_COST, hashPassword, verifyPassword } from './password';

describe('password', () => {
  describe('hashPassword', () => {
    it('produces a bcrypt hash with cost factor at least 10', async () => {
      const hash = await hashPassword('correct horse battery staple');
      const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
      expect(match).not.toBeNull();
      const cost = Number(match?.[1] ?? 0);
      expect(cost).toBeGreaterThanOrEqual(10);
      expect(BCRYPT_MIN_COST).toBeGreaterThanOrEqual(10);
    });
  });

  describe('verifyPassword', () => {
    it('returns true when the plain password matches the hash', async () => {
      const plain = 'pw';
      const hash = await hashPassword(plain);
      await expect(verifyPassword(plain, hash)).resolves.toBe(true);
    });

    it('returns false when the plain password does not match the hash', async () => {
      const hash = await hashPassword('pw');
      await expect(verifyPassword('not-pw', hash)).resolves.toBe(false);
    });
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { productionConfigProblems } from '../src/shared/productionConfig.js';
test('production configuration fails closed before migrations and requires independent keys', () => {
  assert.deepEqual(productionConfigProblems({ NODE_ENV: 'test' }), []);
  assert.ok(productionConfigProblems({ NODE_ENV: 'production' }).length >= 6);
  const env = { NODE_ENV: 'production', COOKIE_SECRET: randomBytes(32).toString('base64'), JWT_SECRET: randomBytes(32).toString('base64'), TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'), BACKUP_KEY: randomBytes(32).toString('base64'), BACKUP_DIR: '/backups', CORS_ORIGIN: 'https://rental.example.invalid' };
  assert.deepEqual(productionConfigProblems(env), []);
  assert.ok(productionConfigProblems({ ...env, CORS_ORIGIN: 'http://localhost' }).length);
  assert.ok(productionConfigProblems({ ...env, COOKIE_SECRET: env.JWT_SECRET }).length);
  assert.ok(productionConfigProblems({ ...env, ALLOW_INITIAL_REGISTRATION: 'true' }).length);
});

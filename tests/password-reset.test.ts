import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getNewPasswordErrorMessage, getResetRequestErrorMessage, isTemporaryAuthFailure, parseRecoveryHash } from '../src/lib/password-reset';

test('再設定のリンクの # だけを受け付ける', () => {
  assert.deepEqual(parseRecoveryHash('#access_token=a&refresh_token=r&type=recovery&expires_in=3600'), {
    access_token: 'a',
    refresh_token: 'r',
  });
  for (const hash of [
    '',
    '#access_token=a&refresh_token=r&type=signup',
    '#access_token=a&type=recovery',
    '#error=access_denied&error_code=otp_expired',
  ])
    assert.equal(parseRecoveryHash(hash), null, hash);
});

test('申し込みの失敗は日本語で案内し、英語の文をそのまま出さない', () => {
  const code = 'over_email_send_rate_limit';
  assert.match(getResetRequestErrorMessage({ code, message: 'For security purposes, you can only request this after 42 seconds.' }), /少し前に送っています/);
  assert.match(getResetRequestErrorMessage({ code, message: 'email rate limit exceeded' }), /1時間ほど/);
  assert.match(getResetRequestErrorMessage({ message: 'Failed to fetch' }), /送れませんでした/);
});

test('保存の失敗', () => {
  assert.match(getNewPasswordErrorMessage({ code: 'same_password' }), /今のパスワードと同じ/);
  assert.match(getNewPasswordErrorMessage({ code: 'weak_password' }), /推測されやすい/);
  assert.match(getNewPasswordErrorMessage({ message: 'Auth session missing!' }), /変更できませんでした/);
});

test('通信の失敗・混雑・障害は、期限切れと分ける', () => {
  for (const status of [undefined, 0, 429, 500, 503]) assert.equal(isTemporaryAuthFailure(status), true, String(status));
  for (const status of [400, 401, 403]) assert.equal(isTemporaryAuthFailure(status), false, String(status));
});

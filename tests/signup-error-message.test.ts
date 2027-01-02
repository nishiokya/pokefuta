import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSignupErrorMessage } from '../src/lib/signup-error-message';

const code = 'over_email_send_rate_limit';

test('1分以内の押し直しは、送信済みの確認メールと、待つ・Google/Apple を案内する', () => {
  const text = getSignupErrorMessage({
    code,
    message: 'For security purposes, you can only request this after 42 seconds.',
  });
  assert.match(text, /少し前に送っています/);
  assert.match(text, /1分ほど/);
  assert.match(text, /GoogleかApple/);
});

test('サイト全体の上限では、送ったとは書かず、Google/Apple か1時間待つよう案内する', () => {
  for (const error of [{ code, message: 'email rate limit exceeded' }, { code }, { message: 'Email rate limit exceeded' }]) {
    const text = getSignupErrorMessage(error);
    assert.doesNotMatch(text, /送っています/);
    assert.match(text, /GoogleかApple/);
    assert.match(text, /1時間ほど/);
  }
});

test('登録済み・そのほか・空', () => {
  assert.match(getSignupErrorMessage({ message: 'User already registered' }), /すでに登録済み/);
  assert.equal(getSignupErrorMessage({ message: 'パスワードは8文字以上で入力してください' }), 'パスワードは8文字以上で入力してください');
  assert.equal(getSignupErrorMessage({}), '登録に失敗しました');
});

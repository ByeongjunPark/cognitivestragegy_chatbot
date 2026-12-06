// Cloudflare 연결층(cf/adapt.js)과 PIN 해시 호환성 테스트
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { adapt } from '../cf/adapt.js';
import { hashPin, verifyPin, pbkdf2Js, needsRehash } from '../api/_store.js';

const call = (h, init, env) => adapt(h)({ request: new Request('https://x.test/api/t?q=1', init), env: env || {} });

test('Cloudflare 연결층: JSON 본문·쿠키·상태 코드를 Vercel 핸들러와 같게 주고받는다', async () => {
  let seen;
  const r = await call((req, res) => { seen = req; res.setHeader('Set-Cookie', 'sess=abc; Path=/'); res.status(201).json({ ok: true, got: req.body.a }); },
    { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'sess=old' }, body: JSON.stringify({ a: '한글' }) });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { ok: true, got: '한글' });
  assert.equal(r.headers.get('set-cookie'), 'sess=abc; Path=/');
  assert.equal(seen.headers.cookie, 'sess=old');
  assert.equal(seen.query.q, '1');
});

test('Cloudflare 연결층: sendBeacon처럼 content-type 없이 온 JSON도 객체로 읽는다', async () => {
  let body;
  await call((req, res) => { body = req.body; res.status(200).json({}); }, { method: 'POST', body: '{"sessions":[]}' });
  assert.deepEqual(body, { sessions: [] });
});

test('Cloudflare 연결층: 환경변수를 process.env로 옮긴다', async () => {
  let v;
  await call((req, res) => { v = process.env.CF_ADAPT_TEST; res.status(200).json({}); }, { method: 'GET' }, { CF_ADAPT_TEST: 'yes' });
  assert.equal(v, 'yes');
});

test('Cloudflare 연결층: 미리 gzip한 본문은 그대로 보낸다', async () => {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ big: 'x' })));
  const r = await call((req, res) => { res.statusCode = 200; res.setHeader('Content-Encoding', 'gzip'); res.end(gz); }, { method: 'GET' });
  assert.equal(r.headers.get('content-encoding'), 'gzip');
  assert.equal(Buffer.from(await r.arrayBuffer()).length, gz.length);
});

test('PIN 해시: 예전 계정(반복 120,000, 표시 없는 salt)은 그대로 확인된다', () => {
  const s = crypto.randomBytes(16).toString('hex');
  const h = crypto.pbkdf2Sync('1234', s, 120000, 32, 'sha256').toString('hex');
  assert.equal(verifyPin('1234', s, h), true);
  assert.equal(verifyPin('4321', s, h), false);
});

test('PIN 해시: Cloudflare(10만 회 한도)용 코드 계산이 내장 PBKDF2와 같은 값을 낸다', () => {
  for (const [pin, salt, n] of [['1234', 'abc', 1], ['🍎🐶🚀⭐', 'f'.repeat(32), 1000], ['x', 'i20000$00', 2500]]) {
    assert.equal(pbkdf2Js(pin, salt, n).toString('hex'), crypto.pbkdf2Sync(pin, salt, n, 32, 'sha256').toString('hex'));
  }
});

test('PIN 해시: Cloudflare가 아닌 곳(Vercel·node)에서는 예전 계정도 다시 해시할 필요가 없다', () => {
  assert.equal(needsRehash(crypto.randomBytes(16).toString('hex')), false);
  assert.equal(needsRehash('i10000$' + 'a'.repeat(32)), false);
});

test('PIN 해시: PIN_ITERATIONS를 두면 새 계정은 그 횟수로, salt에 횟수를 적어 둔다', () => {
  process.env.PIN_ITERATIONS = '20000';
  const { h, s } = hashPin('abcd');
  delete process.env.PIN_ITERATIONS;
  assert.match(s, /^i20000\$[0-9a-f]{32}$/);
  assert.equal(verifyPin('abcd', s, h), true); // 설정을 지운 뒤에도 salt의 횟수로 확인
  assert.equal(h, crypto.pbkdf2Sync('abcd', s, 20000, 32, 'sha256').toString('hex'));
});

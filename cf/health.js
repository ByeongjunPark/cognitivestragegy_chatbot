// /api/health — 배포 직후 설정 점검용. 비밀값 자체는 절대 돌려주지 않고, "설정됐는지"와 런타임 기능만 알린다.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { ready, hashPin, verifyPin, packDoc, unpackDoc } from '../api/_store.js';

export default async function health(req, res) {
  const r = ready();
  const checks = {};
  let pinIterations = 120000;
  try { const { h, s } = hashPin('test-pin'); const m = /^i(\d+)\$/.exec(s); if (m) pinIterations = Number(m[1]); checks.pin = verifyPin('test-pin', s, h) && !verifyPin('wrong', s, h); } catch (e) { checks.pin = 'error: ' + e.message; }
  try { checks.gzip = unpackDoc(packDoc({ a: '한글' })).a === '한글'; } catch (e) { checks.gzip = 'error: ' + e.message; }
  try { checks.hmac = crypto.createHmac('sha256', 'k').update('x').digest('hex').length === 64; } catch (e) { checks.hmac = 'error: ' + e.message; }
  checks.zlib = typeof zlib.gzipSync === 'function';
  res.status(200).json({
    ok: !!(r.store && r.secret && process.env.UPSTAGE_API_KEY && checks.pin === true && checks.gzip === true),
    store: r.backend || '없음 — GOOGLE_* 3개 또는 KV_REST_API_URL/TOKEN(Upstash) 필요',
    authSecret: r.secret ? '설정됨' : '없음 — AUTH_SECRET 필요',
    upstageKey: process.env.UPSTAGE_API_KEY ? '설정됨' : '없음 — UPSTAGE_API_KEY 필요',
    pinIterations, // 새 계정의 비밀번호 해시 반복 횟수
    runtime: checks
  });
}

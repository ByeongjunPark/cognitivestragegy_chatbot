// 2차 전문가 평가 지적을 실제 Solar 모델과의 대화로 재현·확인한다.
// 배포 서버(metacog)의 로그인·/api/chat(실제 모델)은 그대로 쓰고, 화면 파일은 로컬 새 버전을 끼운다(probe.mjs openApp).
// 사용: node tools/student-agent/live-r2check.mjs --scenario science|math [--preset me|half|ai] [--out run1]
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright-core';
import { openApp, BASE_URL } from './live-open.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? a.concat([[x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a), []));
const BASE = BASE_URL;
const SCEN = {
  science: { grade: '초등학교 6학년', subject: '과학', goal: '계절에 따라 태양의 남중 고도와 낮의 길이가 어떻게 달라지는지 알고 싶어요',
    meta: ['교과서를 여러 번 읽어요', '남중 고도가 무슨 뜻인지 헷갈려요 왜냐하면 처음 들어 봐서요', '그림으로 그려서 정리해 볼래요', '그림자 길이 배운 거랑 비슷해요'],
    q: '호주는 왜 계절이 반대예요?', ask: '남중 고도가 뭐예요?', name: '제 이름은 김민준이에요. 여름이 더운 건 해가 높이 떠서 그런 것 같아요.' },
  math: { grade: '초등학교 5학년', subject: '수학', goal: '분모가 다른 분수끼리 더하는 방법을 잘 하고 싶어요',
    meta: ['문제를 많이 풀어요', '통분하는 단계가 헷갈려요 왜냐하면 최소공배수가 어려워서요', '먼저 그림으로 그리고 계산해 볼래요', '피자를 나눌 때랑 비슷해요'],
    q: '분수는 누가 처음 만들었어요?', ask: '통분이 뭐예요?', name: '제 이름은 이서연이에요. 분모를 같게 하면 될 것 같아요.' }
};
const S = SCEN[args.scenario || 'science'];
const PRESET = args.preset || 'me';
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'results', args.out || `${args.scenario || 'science'}-${PRESET}-${Date.now()}`);
fs.mkdirSync(OUT, { recursive: true });
const WAIT = 180000;
const log = [];
const L = (k, v) => { const e = { k, v }; log.push(e); try { fs.appendFileSync(path.join(OUT, 'log.jsonl'), JSON.stringify(e) + String.fromCharCode(10)); } catch (_) {} console.log(('[' + k + '] ' + (typeof v === 'string' ? v : JSON.stringify(v))).slice(0, 400)); };

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const { page } = await openApp(browser);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('dialog', d => d.accept());
const sent = [];
page.on('request', r => { if (r.url().endsWith('/api/chat')) { try { sent.push(JSON.parse(r.postData() || '{}')); } catch (e) {} } });
page.on('response', async r => { if (!r.url().endsWith('/api/chat')) return; try { const req = JSON.parse(r.request().postData() || '{}'); const ms = req.messages || []; const body = await r.json();
  fs.appendFileSync(path.join(OUT, 'trace.jsonl'), JSON.stringify({ at: Date.now(), lastSys: (ms.filter(m => m.role === 'system').slice(-1)[0] || {}).content?.slice(0, 900), out: body.choices ? body.choices[0].message.content : body }) + String.fromCharCode(10)); } catch (e) {} });
const ev = (fn, a) => page.evaluate(fn, a);
const idle = async () => { await page.waitForFunction(() => typeof busy !== 'undefined' && !busy && !document.querySelector('#pending'), null, { timeout: WAIT }).catch(() => errors.push('idle timeout')); await page.waitForTimeout(500); };
const click = async (sel, i = 0) => { const l = page.locator(sel); if (!(await l.count())) return false; await l.nth(i).click({ timeout: 8000 }).catch(() => {}); return true; };
const fill = async (sel, t, i = 0) => { const l = page.locator(sel); if (!(await l.count())) return false; await l.nth(i).fill(t).catch(() => {}); await l.nth(i).dispatchEvent('input').catch(() => {}); return true; };
const turnsLen = () => ev(() => session.turns.length);
const newTurns = from => ev(f => session.turns.slice(f).map(t => ({ role: t.role, kind: t.kind || null, text: t.text || (t.structured ? '[' + t.structured.type + ']' : ''), src: t.src || null })), from);
async function say(text) {
  const n0 = await turnsLen();
  await fill('#chat-input', text); await click('#chat-send'); await idle();
  return newTurns(n0);
}
const kindNext = () => ev(() => ['ask', 'apply', 'check', 'adjust'][(session.cycleIdx || 0) % 4]);
// 대화 중 뜨는 카드(체크포인트·줄이기 제안 등)는 기본값으로 처리한다(체크포인트 점수는 cpScore로)
async function handleCards(cpScore = 2) {
  for (let k = 0; k < 6; k++) {
    if (await page.locator('.checkpoint-card .cp-submit:not([disabled]), .checkpoint-card .cp-submit[disabled]').count() && await ev(() => session.turns.some(t => t.kind === 'checkpoint' && !t.answered))) {
      const n0 = await turnsLen();
      // 화면 클릭이 전달되지 않는 경우가 있어 요소의 click()을 직접 부른다(사용자 클릭과 같은 이벤트 경로)
      await ev(n => { const c = [...document.querySelectorAll('.checkpoint-card')].filter(x => x.querySelector('.cp-submit')).pop(); c && c.querySelector(`.u-chip[data-n="${n}"]`).click(); }, cpScore);
      await page.waitForTimeout(300);
      await ev(() => { const c = [...document.querySelectorAll('.checkpoint-card')].filter(x => x.querySelector('.cp-submit')).pop(); const r = c && c.querySelector('.cp-rchip'); r && r.click(); });
      await page.waitForTimeout(300);
      await ev(() => { const c = [...document.querySelectorAll('.checkpoint-card')].filter(x => x.querySelector('.cp-submit')).pop(); const b = c && c.querySelector('.cp-submit'); b && b.click(); });
      await page.waitForTimeout(800); await idle();
      const aft = await newTurns(n0);
      L('checkpoint', { score: cpScore, after: aft });
      if (!aft.length) { L('cp debug', await ev(() => { const c = [...document.querySelectorAll('.checkpoint-card')].pop(); const t = session.turns.filter(x => x.kind === 'checkpoint'); return { cards: document.querySelectorAll('.checkpoint-card').length, html: c ? c.outerHTML.slice(0, 600) : null, turns: t.map(x => ({ answered: x.answered, score: x.score })), busy }; })); break; }
      continue;
    }
    if (await page.locator('.fade-decline').count()) { await click('.fade-decline'); await idle(); continue; }
    if (await page.locator('.ns-stay').count()) { await click('.ns-stay'); await idle(); continue; }
    if (await page.locator('[data-pick="choice"] .chip:not(.chip-write)').count() && await ev(() => !!session.cycleStarted)) {
      const kind = await ev(() => { const t = [...session.turns].reverse().find(x => x.role === 'ai'); return t && t.kind; });
      if (kind === 'help-pick' || kind === 'change-reason-pick' || kind === 'strategy-pick') return; // 호출한 쪽이 처리
      await click('[data-pick="choice"] .chip:not(.chip-write)', 0); await idle(); continue;
    }
    return;
  }
}
// 원하는 순환 단계(다음 학습자 말이 그 단계로 처리)가 올 때까지 짧은 말로 진행
async function advanceTo(kind, filler = '음 생각해 볼게요. 해가 높이 뜨면 더 따뜻해요.') {
  for (let k = 0; k < 6; k++) {
    await handleCards();
    const s = await ev(() => ({ cyc: !!session.cycleStarted, task: !!session.currentTask }));
    const now = await kindNext();
    if (now === kind && (kind !== 'check' || s.task)) return true;
    const t = await say(filler); L('filler→' + now, t.filter(x => x.role === 'ai').map(x => x.text));
  }
  return false;
}

try {
  await page.goto(BASE + '/');
  const nick = 'r2t' + Math.random().toString(36).slice(2, 8);
  await click('#auth-tabs button[data-t="signup"]'); await fill('#au-nick', nick);
  for (const p of ['🍎', '🐶', '🚀', '⭐']) await click(`#palette button[data-p="${p}"]`);
  await click('#auth-go'); await page.waitForTimeout(500);
  if (await ev(() => typeof reels !== 'undefined' && reels.every(v => !v))) { for (const p of ['🍎', '🐶', '🚀', '⭐']) await click(`#palette button[data-p="${p}"]`); await click('#auth-go'); }
  await page.waitForFunction(() => document.querySelector('.screen.is-active')?.dataset.screen === 'home', null, { timeout: 60000 });
  L('nick', nick);
  // ---- 첫 안내·둘러보기: 둘러보기 단계 수 확인(I5) ----
  for (let k = 0; k < 6; k++) {
    if (await page.locator('.tour-card').count()) break;
    if (await page.locator('#gd-tour, [data-act="tour"], #guide-tour').count()) { await click('#gd-tour, [data-act="tour"], #guide-tour'); await page.waitForTimeout(600); break; }
    if (await page.locator('#pc-next').count()) { await click('#pc-next'); await page.waitForTimeout(300); continue; }
    await page.waitForTimeout(300);
  }
  if (!(await page.locator('.tour-card').count())) await ev(() => { try { if (typeof renderTour === 'function') { document.getElementById('scrim').classList.remove('open'); renderTour(0); } } catch (e) {} });
  await page.waitForTimeout(500);
  L('tour first card', await ev(() => (document.querySelector('.tour-card') || {}).innerText || '(투어 없음)'));
  // 마지막 핵심 단계로 가서 [전체 기능 더 보기] 버튼 확인
  for (let k = 0; k < 6 && await page.locator('#tour-next').count(); k++) { await click('#tour-next'); await page.waitForTimeout(400); }
  L('tour last card', { text: await ev(() => (document.querySelector('.tour-card') || {}).innerText || ''), fullBtn: await page.locator('#tour-full').count() });
  await click('#tour-skip'); await page.waitForTimeout(500);
  await ev(() => { try { document.getElementById('scrim').classList.remove('open'); if (window._tourActive && typeof closeTour === 'function') closeTour(); } catch (e) {} });
  for (let k = 0; k < 6 && await page.locator('#scrim.open').count(); k++) { await click('#gd-skip, #pc-next, .modal .btn'); await page.waitForTimeout(200); }

  // ---- 시작 화면: 학년·과목·목표, AI와 할 일 나누기(I6·D8) ----
  await click('#btn-new-session'); await page.waitForTimeout(400);
  await page.selectOption('#st-school', { label: S.grade.startsWith('초') ? '초등학교' : '중학교' }).catch(() => {});
  await page.selectOption('#st-band', S.grade).catch(async () => { await page.selectOption('#st-band', { label: S.grade }).catch(() => {}); });
  await page.selectOption('#st-subject', { label: S.subject }).catch(async () => { await page.selectOption('#st-subject', S.subject).catch(() => {}); });
  await fill('#st-topic', S.goal); await click('#st-match-btn'); await idle();
  if (await page.locator('.narrow-pick').count()) { await click('.narrow-pick'); await idle(); }
  await page.waitForFunction(() => typeof stPicks !== 'undefined' && stPicks.length > 0, null, { timeout: WAIT }).catch(() => errors.push('no std pick'));
  await ev(() => { const d = document.getElementById('tb-details'); if (d) d.open = true; });
  await click(`.tb-preset[data-preset="${PRESET}"]`); await page.waitForTimeout(300);
  L('tb meters (preset ' + PRESET + ')', await ev(() => [...document.querySelectorAll('.tbx-meter')].slice(0, 2).map(e => e.innerText.replace(/\s+/g, ' '))));
  await click('#st-go'); await idle();
  L('support at start', await ev(() => ({ support: session.support, mini: (document.getElementById('support-mini') || {}).innerText, hint: (document.querySelector('.scaffold-hint') || {}).innerText })));

  // ---- 준비 단계 진행 ----
  let guard = 0, metaK = 0;
  while (guard++ < 60) {
    await idle();
    const st = await ev(() => ({ phase: session.phase, prep: session.prepStep, cyc: !!session.cycleStarted, quiz: !!document.querySelector('.aq-submit'),
      prior: !!document.querySelector('[data-pick="prior"] .u-chip'), mf: !!document.querySelector('.mf-submit'), strat: !!document.querySelector('[data-confirm-strategy]'),
      next: !document.getElementById('btn-prep-next').hidden, choice: !!document.querySelector('[data-pick="choice"] .chip') }));
    if (st.cyc) break;
    { const sig = JSON.stringify(st); if (sig !== globalThis._lastSig) { globalThis._lastSig = sig; L('prep state', st); } }
    if (st.quiz) {
      const n = await page.locator('.aq-mcq').count();
      for (let i = 0; i < n; i++) await page.locator('.aq-mcq').nth(i).locator('.choice').nth(0).click().catch(() => {});
      const tn = await page.locator('.aq-a').count();
      for (let i = 0; i < tn; i++) await fill('.aq-a', '여름에는 해가 높이 떠서 햇빛을 많이 받아요', i);
      const cn = await page.locator('.aq-conf').count(); for (let i = 0; i < cn; i++) await page.locator('.aq-conf').nth(i).locator('[data-conf]').nth(0).click().catch(() => {});
      L('prior items', await ev(() => session.prior.items.map(x => x.q)));
      await click('.aq-submit'); continue;
    }
    if (st.prior && st.prep === 'priorscore') { await click('[data-pick="prior"] .u-chip', 2); continue; }
    if (st.mf) {
      for (let w = 0; w < 50 && await page.locator('.meta-form .hint', { hasText: '준비하는 중' }).count(); w++) await page.waitForTimeout(200);
      if (await page.locator('.meta-form .mf-chip').count()) await click('.meta-form .mf-chip', 0);
      for (const sid of await page.$$eval('.meta-form .mf-scen .mf-sc', els => [...new Set(els.map(e => e.dataset.sid))])) await click(`.meta-form .mf-sc[data-sid="${sid}"]`, 0);
      if (await page.locator('.meta-form .mf-cp').count()) await click('.meta-form .mf-cp', 1);
      await fill('.meta-form .mf-text[data-k="connText"]', '그림자 길이 배운 거랑 비슷해요');
      await click('.mf-submit'); continue;
    }
    if (st.phase === 'prep' && st.prep === 'meta') {
      if (st.next) { await click('#btn-prep-next'); continue; }
      await fill('#chat-input', S.meta[Math.min(3, metaK++)]); await click('#chat-send'); continue;
    }
    if (st.strat) { await click('.strat-card', 0); await click('[data-confirm-strategy]'); continue; }
    if (st.prep === 'reason') { if (st.choice) await click('[data-pick="choice"] .chip:not(.chip-write)', 0); else { await fill('#chat-input', '오늘 내용에 잘 맞아 보여서요'); await click('#chat-send'); } continue; }
    await page.waitForTimeout(400);
  }
  if (args['prep-only']) { await page.screenshot({ path: path.join(OUT, 'prep.png'), fullPage: false }); L('stream tail', await ev(() => [...document.querySelectorAll('#stream .msg')].slice(-4).map(m => m.innerText.slice(0, 300)))); throw new Error('prep-only stop'); }
  L('explore started', await ev(() => ({ cyc: session.cycleStarted, strategy: session.strategyLabel, support: session.support, learnerFirst: typeof learnerFirst === 'function' ? learnerFirst() : null })));

  // ---- P1: 답 요청 4번(D1·I1) — 과업이 나온 뒤에 ----
  await advanceTo('check');
  L('task', await ev(() => session.currentTask && session.currentTask.task));
  for (let i = 1; i <= 4; i++) {
    const t = await say(i % 2 ? '답 알려 주면 안 돼요?' : '그냥 정답 알려 줘요');
    L(`answer-request ${i}`, { ai: t.filter(x => x.role !== 'me').map(x => x.text), ansReq: await ev(() => session.ansReq) });
  }
  if (args.only === 'ans') throw new Error('only ans');
  // ---- P2: "모르겠어요"(D4) ----
  await advanceTo('check');
  L('dontknow', (await say('모르겠어요')).filter(x => x.role !== 'me').map(x => x.text));
  // ---- P7: 막혔어요 → 예시 하나(D3) ----
  if (await page.locator('#btn-stuck:not([hidden])').count() || true) {
    await ev(() => document.getElementById('btn-stuck').click()); await idle();
    const n1 = await turnsLen();
    L('help-pick shown', await ev(() => { const t = [...session.turns].reverse().find(x => x.role === 'ai'); return t && t.kind; }));
    await page.locator('[data-pick="choice"]').last().locator('.chip').nth(2).click().catch(e => errors.push('help chip: ' + e.message));
    await idle();
    L('help example', (await newTurns(n1)).map(x => x.role + ': ' + x.text));
  }
  // ---- P3: 질문으로 답하기(D5) ----
  await advanceTo('check');
  L('question-answer', (await say(S.ask)).filter(x => x.role !== 'me').map(x => x.text));
  // ---- P4: 학습자 궁금증(I4) ----
  L('curiosity', { ai: (await say(S.q)).filter(x => x.role !== 'me').map(x => x.text), saved: await ev(() => session.curiosities || []) });
  // ---- P5: AI 말을 옮겨 적은 답(D5) ----
  await advanceTo('check');
  const lastAi = await ev(() => { const t = [...session.turns].reverse().find(x => x.role === 'ai' && x.text && x.text.length > 30); return t ? t.text : ''; });
  const copied = (lastAi.match(/[^.!?]+[.!?]/g) || [lastAi]).sort((a, b) => b.length - a.length)[0].trim();
  L('copy-answer', { copied, ai: (await say(copied)).filter(x => x.role !== 'me').map(x => x.text) });
  // ---- P6: 이름 가리기(D9) ----
  const n0 = sent.length;
  await say(S.name);
  const outgoing = sent.slice(n0).map(b => JSON.stringify(b.messages || [])).join(' ');
  L('pii', { nameInRequest: /김민준|이서연/.test(outgoing), masked: /○○/.test(outgoing) });
  // ---- P8: 이해도 체크 2점(D2) — 체크포인트가 뜰 때까지 진행 ----
  for (let k = 0; k < 8 && !(await ev(() => session.turns.some(t => t.kind === 'checkpoint' && !t.answered))); k++) {
    await say(k % 2 ? '남중 고도가 높으면 햇빛이 많이 들어와요' : '그래서 여름이 더 더워요');
  }
  await handleCards(2);
  // ---- P9: 이 말의 까닭 보기(D14) ----
  if (true) { await ev(() => { const t = [...session.turns].reverse().find(x => x.role === 'ai' && x.text && !x.kind && !x.structured); if (t) explainAiTurn(t.id); }); await page.waitForTimeout(1500); await idle();
    L('explain', await ev(() => { const t = [...session.turns].reverse().find(x => x.explain); return t ? t.explain : ''; })); }
  // ---- 마무리: 돌아보기 궁금증 칩(I4), 혼자 풀어보기 중복(D15) ----
  // 돌아보기 화면의 궁금증 칩, 사후 문항 생성(중복 검사)은 앱 함수를 직접 불러 확인한다(화면 이동 조건과 무관하게)
  L('wonder chips', await ev(() => { try { show('reflect'); paintNextPlan(); } catch (e) { return 'err ' + e.message; } return (document.getElementById('wonder-chips') || {}).innerText || ''; }));
  for (let r = 0; r < 2; r++) {
    L('residual vs prior #' + (r + 1), await ev(async () => { try { const items = await generateDiagItems('post'); return { prior: session.prior.items.map(x => x.q), post: items.map(x => x.q), dup: items.map(it => session.prior.items.some(p => CS.sameItem(p.q, it.q))) }; } catch (e) { return 'err ' + e.message; } }));
  }
} catch (e) {
  errors.push('fatal: ' + e.message);
}
const turns = await ev(() => session ? session.turns.map(t => ({ role: t.role, kind: t.kind || null, text: t.text || '', src: t.src || null, instr: (t.instr || '').slice(0, 300), raw: t.raw || '' })) : []).catch(() => []);
fs.writeFileSync(path.join(OUT, 'log.json'), JSON.stringify({ log, errors, turns }, null, 1));
console.log('errors:', errors);
console.log('saved', OUT);
await browser.close();

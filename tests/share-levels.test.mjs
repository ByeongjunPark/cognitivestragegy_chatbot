import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { CS, ROOT } from './_load.mjs';

// 실제 화면의 TASK_BLOCKS를 index.html에서 그대로 꺼낸다
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const UI = fs.readFileSync(path.join(ROOT, 'js/class-ui.js'), 'utf8');
const src = HTML.slice(HTML.indexOf('const TASK_BLOCKS = ['), HTML.indexOf('];', HTML.indexOf('const TASK_BLOCKS = [')) + 2);
const ctx = {}; vm.createContext(ctx); vm.runInContext(src + ';this.B=TASK_BLOCKS;', ctx);
const B = ctx.B;
const MOVABLE = B.filter(b => !b.fixed);
const LEVELS = ['me', 'me_hint', 'together', 'ai_draft', 'ai'];
const AT = { me: 0, me_hint: 20, together: 50, ai_draft: 70, ai: 100 }; // 각 구간의 대표 AI 몫
const all = v => Object.fromEntries(MOVABLE.map(b => [b.id, v]));

test('(2026-12 슬라이더) 막대 11칸이 다섯 구간으로 나뉘고 50(반반)은 실제 "같이 해요"다', () => {
  const want = { 0:'me', 10:'me', 20:'me_hint', 30:'me_hint', 40:'together', 50:'together', 60:'together', 70:'ai_draft', 80:'ai_draft', 90:'ai', 100:'ai' };
  for (const [v, k] of Object.entries(want)) assert.equal(CS.shareLevelOf(+v).k, k, `AI 몫 ${v}`);
});

test('(2026-12 슬라이더) 화면의 모든 움직이는 일이 다섯 구간 모두에 "AI가 하는 일 / 내가 하는 일"을 가진다', () => {
  for (const b of MOVABLE) for (const k of LEVELS) {
    const row = CS.TASK_SHARE[b.id] && CS.TASK_SHARE[b.id][k];
    assert.ok(row && row.ai && row.me, `${b.id}·${k}`);
  }
});

test('(2026-12 슬라이더) 화면 설명과 AI 지시문은 같은 표에서 나온다(어긋날 수 없다)', () => {
  for (const b of MOVABLE) for (const k of LEVELS) {
    const vals = all(50); vals[b.id] = AT[k];
    const row = CS.TASK_SHARE[b.id][k];
    const line = CS.shareLine(b.id, AT[k]);
    const prompt = CS.sharePrompt(B, vals);
    assert.ok(line.includes(row.ai) && line.includes(row.me), `화면 ${b.id}·${k}`);
    assert.ok(prompt.includes(`AI가 할 일: ${row.ai}`) && prompt.includes(`학습자가 할 일: ${row.me}`), `지시 ${b.id}·${k}`);
  }
});

test('(2026-12 슬라이더) 같은 학생 입력이어도 막대 구간마다 서버로 가는 지시가 다르다', () => {
  for (const b of MOVABLE) {
    const prompts = LEVELS.map(k => { const v = all(50); v[b.id] = AT[k]; return CS.sharePrompt(B, v); });
    assert.equal(new Set(prompts).size, 5, `${b.id}: 다섯 구간의 지시가 모두 달라야 한다`);
    // 같은 구간 안(60과 40)은 같은 지시 — 칸이 아니라 구간이 행동을 정한다
    const a = all(50); a[b.id] = 40; const c = all(50); c[b.id] = 60;
    assert.equal(CS.sharePrompt(B, a), CS.sharePrompt(B, c));
  }
});

test('(2026-12 슬라이더) 막대가 시작 도움 크기(힌트 사다리 맨 위 칸)와 "먼저 해 보기"를 정한다', () => {
  assert.equal(CS.supportFromShares(B, all(0)), 'low');
  assert.equal(CS.supportFromShares(B, all(20)), 'low');
  assert.equal(CS.supportFromShares(B, all(50)), 'mid');
  assert.equal(CS.supportFromShares(B, all(100)), 'high');
  assert.equal(CS.supportFromShares(B, {}), 'mid', '기본값(평균 46)은 같이 해요 → 보통');
  assert.equal(CS.hintTop({ support: CS.supportFromShares(B, all(0)) }) < CS.hintTop({ support: CS.supportFromShares(B, all(100)) }), true, '내 몫이 클수록 힌트 사다리 상한이 낮다');
  assert.equal(CS.learnerFirstFromShares(B, all(20)), true);
  assert.equal(CS.learnerFirstFromShares(B, all(50)), false);
});

test('(2026-12 슬라이더) 검사 기준: 내 몫은 대신 하면 위반, 같이 해요는 완성하면 위반, AI 몫은 검사 안 함', () => {
  const v = all(100); v.draft_first = 0; v.summarize_key = 20; v.explain_result = 50;
  const g = CS.shareGuard(B, v);
  assert.deepEqual(g.noDo.map(x => x.task).sort(), ['과제 초안 먼저 써보기', '핵심만 요약해서 보여주기'].sort());
  assert.deepEqual(g.noFinish.map(x => x.task), ['내가 만든 것 설명하기']);
  const p = CS.roleJudgePrompt(g, [], '아무 말');
  assert.ok(p.includes(CS.TASK_SHARE.draft_first.me.me) && p.includes(CS.TASK_SHARE.explain_result.together.ai));
});

test('(2026-12 슬라이더) 학생 몫 구간에서 AI가 대신 써 준 응답은 검사에 걸려 다시 쓰인다', async () => {
  const v = all(100); v.draft_first = 20; // 초안은 '내가 먼저 해요'
  const BAD = '초안을 써 줄게요. 광합성은 식물이 빛을 받아 양분을 만드는 과정이에요. 이 과정에서 산소가 나와요. 그래서 식물은 중요해요.';
  const GOOD = '초안은 네가 먼저 써 봐요. 막히면 첫 문장 힌트를 줄게요. 무엇부터 쓰고 싶어요?';
  const judged = [], rewrites = [];
  const judge = async prompt => { judged.push(prompt); return prompt.includes(BAD) ? { violated: true, task: '과제 초안 먼저 써보기' } : { violated: false }; };
  const rewrite = async instr => { rewrites.push(instr); return GOOD; };
  const r = await CS.enforceShare({ text: BAD, blocks: B, values: v, judge, rewrite });
  assert.equal(r.violated, true); assert.equal(r.fixed, true); assert.equal(r.text, GOOD);
  assert.equal(rewrites.length, 1);
  assert.ok(rewrites[0].includes('학습자 몫') && rewrites[0].includes(CS.TASK_SHARE.draft_first.me_hint.me), '다시 쓰기 지시가 그 일의 구간 문구를 담는다');
  assert.equal(judged.length, 2, '다시 쓴 응답도 한 번 더 검사한다');
  // 같은 응답이라도 초안이 AI 몫이면 검사 대상이 아니다
  const v2 = all(100);
  const r2 = await CS.enforceShare({ text: BAD, blocks: B, values: v2, judge: async () => { throw new Error('호출되면 안 됨'); }, rewrite });
  assert.equal(r2.checked, false); assert.equal(r2.text, BAD);
});

test('(2026-12 슬라이더) 같이 해요에서 끝까지 완성하면 "앞부분만 남기라"는 지시로 다시 쓰고, 다시 써도 위반이면 원래 응답을 두고 기록만 남긴다', async () => {
  const v = all(100); v.structure_complex = 50;
  const T = '풀이 순서는 1단계 자료 읽기, 2단계 비교하기, 3단계 정리하기, 4단계 결론 쓰기예요. 이렇게 하면 끝나요.';
  let instr = '';
  const r = await CS.enforceShare({ text: T, blocks: B, values: v, judge: async () => ({ violated: true, task: '복잡한 문제, 풀이 순서 짜주기' }), rewrite: async i => { instr = i; return T + '!'; } });
  assert.ok(instr.includes('같이 하기로') && instr.includes(CS.TASK_SHARE.structure_complex.together.ai));
  assert.equal(r.violated, true); assert.equal(r.fixed, false); assert.equal(r.text, T);
});

test('(2026-12 슬라이더) 앱이 실제로 이 표를 쓴다: 지시문·도움 크기·먼저 해 보기·검사·화면 설명이 모두 연결돼 있다', () => {
  assert.match(HTML, /CS\.sharePrompt\(TASK_BLOCKS, tb\)/, 'AI 지시문');
  assert.match(HTML, /function startSupport\(\)\{ return CS\.supportFromShares\(TASK_BLOCKS/, '시작 도움 크기');
  assert.match(HTML, /CS\.learnerFirstFromShares\(TASK_BLOCKS, tb\)/, '먼저 해 보기');
  assert.match(HTML, /CS\.shareLine\(b\.id, v\)/, '막대 옆 설명(처음)');
  assert.match(HTML, /CS\.shareLine\(s\.dataset\.id, 100 - \(\+s\.value\)\)/, '막대 옆 설명(움직일 때)');
  assert.match(HTML, /checkRoleSplit\(outText, async instr =>/, '위반 시 다시 쓰기');
  assert.match(UI, /CS\.enforceShare\(\{/, '검사');
  assert.doesNotMatch(HTML.slice(HTML.indexOf('function sysPrompt'), HTML.indexOf('function sysPrompt') + 6000), /CS\.taskSplit\(TASK_BLOCKS, tb/, '50 기준 이분 해석이 지시문에 남아 있지 않다');
  assert.match(HTML, /taskBlocksSource: stTbTouched\.size \? 'learner' : stTbFrom/, '직접 정했는지 기록');
});

test('(2026-12 슬라이더, 원리11) 계획한 분담과 실제로 누가 이끌었는지 비교', () => {
  const r = CS.planVsActual(B, all(80), { self: 4, ai: 1 });
  assert.equal(r.planMe, 20); assert.equal(r.actualMe, 80); assert.equal(r.verdict, 'more_me');
  assert.equal(CS.planVsActual(B, all(50), { self: 1, ai: 1 }).verdict, 'match');
  assert.equal(CS.planVsActual(B, all(0), { self: 0, ai: 3 }).verdict, 'more_ai');
  assert.equal(CS.planVsActual(B, all(50), {}).actualMe, null);
  assert.ok(CS.planVsActualText(r, true).startsWith('처음엔'));
});

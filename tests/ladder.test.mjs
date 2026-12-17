import test from 'node:test';
import assert from 'node:assert/strict';
import { CS } from './_load.mjs';

test('(2026-12) 막힘 말을 잡고, 식이나 긴 시도는 막힘으로 보지 않는다', () => {
  ['모르겠어요', '몰라요', '막혔어요', '감이 안 와요', '뭘 해야 할지 모르겠어', '힌트 주세요'].forEach(t => assert.equal(CS.isStuck(t), true, t));
  ['3+4=7 아닌가요', '분모가 같으니까 분자끼리 더하면 될 것 같아요. 그래서 5분의 3이에요.'].forEach(t => assert.equal(CS.isStuck(t), false, t));
});

test('(2026-12) 힌트 사다리: 막힐 때마다 한 칸씩 오르고, 기본 설정에서는 빈칸 풀이까지만 간다', () => {
  let s = -1; const keys = [];
  for (let i = 0; i < 5; i++) { const n = CS.nextHint({ step: s, support: 'mid', mode: 'hint', hasTask: true }); keys.push(n.ceiling ? 'CEIL' : n.key); s = n.step; }
  assert.deepEqual(keys, ['easy', 'clue', 'frame', 'partial', 'CEIL']);
  assert.equal(CS.nextHint({ step: 3, mode: 'answer', hasTask: true }).key, 'reveal');
  assert.equal(CS.nextHint({ step: -1, support: 'high', hasTask: true }).key, 'clue'); // 도움 '많이'면 단서부터
  assert.deepEqual([CS.nextHint({ step: -1, hasTask: false }).key, CS.nextHint({ step: 0, hasTask: false }).key], ['easy', 'explain']);
  assert.equal(CS.nextHint({ step: 1, hasTask: false }).ceiling, true);
});

test('(2026-12) 칸마다 지시: easy만 고르기 질문 하나, 나머지는 질문하지 않는다', () => {
  assert.match(CS.hintInstr('easy', { task: 'x' }), /둘 중 하나/);
  ['clue', 'frame', 'partial', 'explain'].forEach(k => assert.match(CS.hintInstr(k, { task: 'x' }), /질문하지 마라/, k));
  assert.match(CS.hintInstr('partial', { task: 'x' }), /□/);
});

test('(2026-12) 페이딩 신호: 힌트를 많이 받고 해낸 시도는 낮게 치고, 두 번 연속 낮으면 도움을 늘리자고 한다', () => {
  assert.equal(CS.signalFromAttempt(2, -1), 100);
  assert.equal(CS.signalFromAttempt(2, 1), 75);
  assert.equal(CS.signalFromAttempt(2, 3), 25);
  assert.equal(CS.signalFromAttempt(1, 0), 50);
  assert.equal(CS.shouldProposeRaise([{ v: 0 }, { v: 25 }], 'low'), true);
  assert.equal(CS.shouldProposeRaise([{ v: 0 }, { v: 50 }], 'low'), false);
  assert.equal(CS.shouldProposeRaise([{ v: 0 }, { v: 0 }], 'high'), false);
});

test('(2026-12) ?stuck= 설정: hint(기본)·answer·off만 받는다', () => {
  assert.equal(CS.resolveStuckMode('', null), 'hint');
  assert.equal(CS.resolveStuckMode('?stuck=answer', null), 'answer');
  assert.equal(CS.resolveStuckMode('?stuck=weird', 'off'), 'off');
});

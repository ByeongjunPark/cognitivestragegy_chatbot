import test from 'node:test';
import assert from 'node:assert/strict';
import { CS } from './_load.mjs';

test('(2026-12) 막힘 말을 잡고, 식이나 긴 시도는 막힘으로 보지 않는다', () => {
  ['모르겠어요', '몰라요', '막혔어요', '감이 안 와요', '뭘 해야 할지 모르겠어', '힌트 주세요'].forEach(t => assert.equal(CS.isStuck(t), true, t));
  ['3+4=7 아닌가요', '분모가 같으니까 분자끼리 더하면 될 것 같아요. 그래서 5분의 3이에요.'].forEach(t => assert.equal(CS.isStuck(t), false, t));
});

test('(2026-12) 힌트 사다리: 막힐 때마다 한 칸씩 오르고, 맨 위 칸은 도움 크기가 정한다(원리1)', () => {
  const climb = (support, mode = 'hint', canReveal = true) => {
    let s = -1; const keys = [];
    for (let i = 0; i < 6; i++) { const n = CS.nextHint({ step: s, support, mode, hasTask: true, canReveal }); keys.push(n.ceiling ? 'CEIL' : n.key); s = n.step; if (n.ceiling) break; }
    return keys;
  };
  assert.deepEqual(climb('low'), ['easy', 'clue', 'CEIL']);
  assert.deepEqual(climb('mid'), ['easy', 'clue', 'frame', 'CEIL']);
  assert.deepEqual(climb('high'), ['clue', 'frame', 'partial', 'CEIL']); // 도움 '많이'면 단서부터
  assert.deepEqual(climb('high', 'answer'), ['clue', 'frame', 'partial', 'reveal', 'CEIL']);
  assert.deepEqual(climb('high', 'answer', false), ['clue', 'frame', 'partial', 'CEIL']); // '먼저 해 볼래요' + 시도 전(원리5)
  assert.deepEqual(climb('mid', 'answer'), ['easy', 'clue', 'frame', 'CEIL']); // 도움 크기가 먼저다
  assert.equal(CS.nextHint({ step: -1, support: 'low', hasTask: false }).key, 'easy');
  assert.equal(CS.nextHint({ step: 0, support: 'low', hasTask: false }).ceiling, true);
  assert.equal(CS.nextHint({ step: 0, support: 'mid', hasTask: false }).key, 'explain');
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

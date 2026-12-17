import test from 'node:test';
import assert from 'node:assert/strict';
import { CS } from './_load.mjs';

test('(2026-12) 학년군 4개: 초3~4·초5~6·중·고1을 따로 나누고 고1이 중학생 기준을 함께 쓰지 않는다', () => {
  assert.equal(CS.capBand('초등학교 3학년'), 'lo');
  assert.equal(CS.capBand('초등학교 6학년'), 'mid');
  assert.equal(CS.capBand('중학교 2학년'), 'hi');
  assert.equal(CS.capBand('고등학교 1학년'), 'hs');
  assert.ok(CS.CAP.lo.chars < CS.CAP.mid.chars && CS.CAP.mid.chars < CS.CAP.hi.chars && CS.CAP.hi.chars <= CS.CAP.hs.chars);
  ['lo', 'mid', 'hi', 'hs'].forEach(b => assert.ok(CS.READ_STYLE[b], b));
});

test('(2026-12) 초등에서는 어려운 낱말을 잡고 쉬운 말을 알려 준다. 오늘 성취기준에 나온 낱말은 봐준다', () => {
  const t = '이 개념의 구조를 분석해 봐요.';
  const w = CS.hardWords(t, '초등학교 4학년');
  assert.ok(w.includes('개념') && w.includes('구조') && w.includes('분석'), w.join(','));
  assert.equal(CS.easyFor('개념', '초등학교 4학년'), '뜻');
  assert.ok(!CS.hardWords(t, '초등학교 4학년', '분수의 개념을 이해한다').includes('개념'));
  assert.equal(CS.hardWords('메타인지를 써 봐요.', '고등학교 1학년').length, 1);
  assert.equal(CS.hardWords('사과를 반으로 나눠 봐요.', '초등학교 3학년').length, 0);
});

test('(2026-12) 문장이 너무 길거나 분량을 크게 넘으면 잡는다(학년군마다 기준이 다르다)', () => {
  const long = '분수에서 아래에 있는 수는 전체를 똑같이 몇 개로 나누었는지를 알려 주고 위에 있는 수는 그중에서 몇 개를 골랐는지를 알려 주는 거예요.';
  assert.ok(CS.longSentences(long, '초등학교 3학년').length >= 1);
  const ok = '아래 수는 나눈 개수예요. 위 수는 고른 개수예요.';
  assert.equal(CS.longSentences(ok, '초등학교 3학년').length, 0);
  assert.equal(CS.farOverCap(ok, '초등학교 3학년'), false);
  const many = '하나예요. 둘이에요. 셋이에요. 넷이에요. 다섯이에요.';
  assert.equal(CS.farOverCap(many, '초등학교 3학년'), true);
});

test('(2026-12) 초등이면 문장 첫머리의 딱딱한 이음말만 쉬운 말로 바꾸고, 중·고는 그대로 둔다', () => {
  assert.equal(CS.easySwap('따라서 답은 3이에요.', '초등학교 5학년'), '그래서 답은 3이에요.');
  assert.equal(CS.easySwap('따라서 답은 3이에요.', '고등학교 1학년'), '따라서 답은 3이에요.');
});

test('(2026-12) 분량을 넘으면 빈 맞장구 문장부터 빼고, 넘지 않으면 그대로 둔다', () => {
  assert.equal(CS.dropFiller('좋은 질문이에요. 분모는 나눈 개수예요. 분자는 몇 개일까요?', 2), '분모는 나눈 개수예요. 분자는 몇 개일까요?');
  assert.equal(CS.dropFiller('좋아요. 분자는 몇 개일까요?', 2), '좋아요. 분자는 몇 개일까요?');
});

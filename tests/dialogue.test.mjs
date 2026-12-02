import test from 'node:test';
import assert from 'node:assert/strict';
import { CS } from './_load.mjs';

test('2차 평가: "모르겠어요" 류는 시도가 아니다', () => {
  ['모르겠어요', '몰라', '잘 모르겠어요.', '음 기억 안 나요', '헷갈려요', ''].forEach(s => assert.equal(CS.isDontKnow(s), true, s));
  ['여름에는 남중 고도가 높아서 더워요', '1/2+1/3=5/6', '모르는 낱말은 남중 고도예요 그런데 높을수록 덥다는 건 알아요 그래서 여름이 더워요'].forEach(s => assert.equal(CS.isDontKnow(s), false, s));
});

test('2차 평가: 질문으로 답한 것은 질문형 답으로 본다', () => {
  ['왜 그런 거예요?', '남중 고도가 뭐예요?', '어떻게 하는 건가요'].forEach(s => assert.equal(CS.isQuestionAnswer(s), true, s));
  ['남중 고도가 높으면 햇빛이 많이 들어와요.', '5/6이에요.'].forEach(s => assert.equal(CS.isQuestionAnswer(s), false, s));
});

test('2차 평가: AI 말을 그대로 옮겨 적은 답을 잡고, 자기 말로 쓴 답은 잡지 않는다', () => {
  const ai = ['여름에는 태양의 남중 고도가 높아서 같은 넓이의 땅에 햇빛이 더 많이 닿아요. 그래서 기온이 높아져요.'];
  assert.equal(CS.copiedFromAI('여름에는 태양의 남중 고도가 높아서 같은 넓이의 땅에 햇빛이 더 많이 닿아요', ai).copied, true);
  assert.equal(CS.copiedFromAI('해가 높이 떠서 땅이 햇빛을 많이 받으니까 여름이 더운 것 같아요', ai).copied, false);
  assert.equal(CS.copiedFromAI('남중 고도', ai).copied, false); // 너무 짧은 답은 판단하지 않는다
});

test('2차 평가: 답 요청은 첫 요청에 바로 풀이를 보여 주지 않는다', () => {
  assert.equal(CS.answerRevealLevel({ n: 1 }), 1);
  assert.equal(CS.answerRevealLevel({ n: 1, tried: true }), 2); // 예전엔 바로 3(풀이 공개)
  assert.equal(CS.answerRevealLevel({ n: 2 }), 2);
  assert.equal(CS.answerRevealLevel({ n: 2, tried: true }), 3);
  assert.equal(CS.answerRevealLevel({ n: 3 }), 3);
});

test('2차 평가: "내가 먼저 해 볼래요" 설정이면 네 번째 요청 전에는 풀이를 공개하지 않는다', () => {
  assert.equal(CS.answerRevealLevel({ n: 2, tried: true, learnerFirst: true }), 2);
  assert.equal(CS.answerRevealLevel({ n: 3, learnerFirst: true }), 2);
  assert.equal(CS.answerRevealLevel({ n: 4, learnerFirst: true }), 3);
});

test('2차 평가: 초등 눈높이 — 백분율 대신 말 이름, 점수는 100점 만점', () => {
  assert.equal(CS.shareWords(20).me, '내가 거의 다 해요');
  assert.equal(CS.shareWords(50).me, '나와 AI가 반반');
  assert.equal(CS.shareWords(90).ai, 'AI가 거의 다 해요');
  assert.equal(CS.shareLevel(20), 'me');
  assert.equal(CS.shareLevel(50), 'half');
  assert.equal(CS.shareLevel(80), 'ai');
  assert.equal(CS.scoreOutOf100(13, 16), '100점 중 81점');
  assert.equal(CS.scoreOutOf100(3, 4), '100점 중 75점');
});

test('2차 평가: AI에 보내기 전 이름·전화번호를 가린다', () => {
  assert.equal(CS.maskPII('김민준이 공부해요', ['김민준']), '○○이 공부해요');
  assert.equal(CS.maskPII('제 이름은 이서연이에요', []), '제 이름은 ○○이에요');
  assert.equal(CS.maskPII('전화는 010-1234-5678', []), '전화는 ○○○-○○○○-○○○○');
  assert.equal(CS.maskPII('저는 학생이에요', []), '저는 학생이에요');
});

test('2차 평가 D15: 사후 문항이 사전 문항을 그대로 되풀이하면 잡고, 소재를 바꾼 평행 문항은 통과시킨다', () => {
  const pre = '여름에 기온이 높은 까닭을 태양의 남중 고도와 관련지어 설명하세요.';
  assert.equal(CS.sameItem(pre, '여름에 기온이 높은 까닭을 태양의 남중 고도와 관련지어 설명하세요.'), true);
  assert.equal(CS.sameItem(pre, '여름에 기온이 높은 까닭을 태양 남중 고도와 관련지어 설명해 보세요.'), true);
  assert.equal(CS.sameItem(pre, '겨울에 낮의 길이가 짧아지는 까닭을 써 보세요.'), false);
  assert.equal(CS.sameItem('1/2+1/3을 계산하세요.', '2/5+1/4를 계산하세요.'), false);
});

test('2차 평가 D14: "이 말의 까닭 보기"는 3문장·220자를 넘지 않는다', () => {
  const long = '첫째 문장이에요. 둘째 문장이에요. 셋째 문장이에요. 넷째 문장이에요. 다섯째 문장이에요.';
  const out = CS.capExplain(long);
  assert.equal(out, '첫째 문장이에요. 둘째 문장이에요. 셋째 문장이에요.');
  assert.ok(CS.capExplain('가'.repeat(400)).length <= 220);
});

test('2차 평가: 내용에 대한 학습자 질문은 "더 궁금한 것"으로 담는다', () => {
  assert.equal(CS.curiosityOf('호주는 왜 계절이 반대예요?'), '호주는 왜 계절이 반대예요?');
  assert.equal(CS.curiosityOf('답 알려 주면 안 돼요?'), null);
  assert.equal(CS.curiosityOf('무슨 뜻이에요?'), null);
  assert.equal(CS.curiosityOf('남중 고도가 높으면 더워요.'), null);
});

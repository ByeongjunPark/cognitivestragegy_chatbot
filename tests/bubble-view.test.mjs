import test from 'node:test';
import assert from 'node:assert/strict';
import { CS } from './_load.mjs';

test('(2026-12-23 학생 평가, 읽기 부담) 오늘 핵심 개념을 말풍선에서 형광펜으로 표시한다', () => {
  const out = CS.markKeyTerms('남중 고도가 높으면 낮의 길이도 길어요. 남중 고도를 다시 봐요.', ['남중 고도', '낮의 길이']);
  assert.equal((out.match(/<mark class="kp">/g) || []).length, 2);
  assert.ok(out.startsWith('<mark class="kp">남중 고도</mark>'));
  assert.ok(out.includes('다시 봐요'), '같은 개념은 한 번만 표시');
});

test('형광펜은 두 군데까지만, 개념이 없으면 그대로 둔다', () => {
  const out = CS.markKeyTerms('가와 나와 다', ['가와', '나와', '다다', '와 다']);
  assert.ok((out.match(/<mark/g) || []).length <= 2);
  assert.equal(CS.markKeyTerms('그대로예요.', []), '그대로예요.');
  assert.equal(CS.markKeyTerms('그대로예요.', undefined), '그대로예요.');
});

test('이미 이스케이프된 글에서도 &·따옴표가 든 개념을 찾는다', () => {
  const html = 'A&amp;B 관계를 봐요.';
  assert.ok(CS.markKeyTerms(html, ['A&B 관계']).includes('<mark class="kp">A&amp;B 관계</mark>'));
});

test('(응답 대기) 문장마다 차례로 나타나게 나누되 글자는 그대로 둔다', () => {
  const html = '첫 문장이에요. 두 번째예요? 마지막이에요!';
  const out = CS.revealSentences(html);
  assert.equal((out.match(/class="rv"/g) || []).length, 3);
  assert.equal(out.replace(/<[^>]+>/g, ''), html);
});

test('태그 안이나 한 문장은 자르지 않는다', () => {
  assert.equal(CS.revealSentences('한 문장뿐이에요.'), '한 문장뿐이에요.');
  const out = CS.revealSentences('<mark class="kp">3.5 m</mark>는 길어요. 맞아요.');
  assert.equal(out.replace(/<span class="rv"[^>]*>|<\/span>/g, ''), '<mark class="kp">3.5 m</mark>는 길어요. 맞아요.');
});

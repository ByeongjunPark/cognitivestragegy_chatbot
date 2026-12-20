import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { CS, ROOT } from './_load.mjs';

// 실제 성취기준 데이터(2022 개정)를 불러온다
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'curriculum_standards.js'), 'utf8') + ';this.C=CURRICULUM_STANDARDS;', ctx);
const C = ctx.C;
const GRADES = ['초등학교 3학년','초등학교 4학년','초등학교 5학년','초등학교 6학년','중학교 1학년','중학교 2학년','중학교 3학년','고등학교 1학년'];

test('(2026-12) 학년을 2022 개정 성취기준 학년군으로 정확히 옮긴다', () => {
  const want = ['초등학교 3~4학년','초등학교 3~4학년','초등학교 5~6학년','초등학교 5~6학년','중학교 1~3학년','중학교 1~3학년','중학교 1~3학년','고등학교 1학년'];
  GRADES.forEach((g, i) => assert.equal(CS.bandOfGrade(g), want[i], g));
  Object.keys(C).forEach(b => assert.ok(CS.BAND_CODE[b], b)); // 데이터의 학년군 키와 맞는다
});

test('(2026-12) 예시는 고른 학년·과목 성취기준에서만 나오고 다른 학년·과목이 섞이지 않는다', () => {
  for (const g of GRADES) {
    const band = CS.bandOfGrade(g);
    for (const subj of Object.keys(C[band])) {
      const own = new Set(C[band][subj].map(x => x.code));
      for (let off = 0; off < 30; off += 3) {
        const ex = CS.goalExamples(C, { band, subj, n: 3, offset: off });
        assert.ok(ex.length > 0, `${g} ${subj}`);
        ex.forEach(e => {
          assert.ok(own.has(e.code), `${g} ${subj}: ${e.code}`);
          assert.equal(CS.codeBand(e.code), CS.BAND_CODE[band], `${g} ${subj}: ${e.code}`);
          assert.ok(e.text.endsWith('싶어요'), e.text);
        });
      }
    }
  }
});

test('(2026-12) 과목을 안 고르면 예시를 섞어 만들지 않고, 과목부터 고르라고 안내한다', () => {
  assert.deepEqual(CS.goalExamples(C, { band: '초등학교 3~4학년', subj: '' }), []);
  assert.match(CS.goalPlaceholder([]), /과목/);
});

test('(2026-12) 같은 과목 안에서도 예시 3개는 서로 다른 영역에서 고루 나온다', () => {
  const ex = CS.goalExamples(C, { band: '초등학교 3~4학년', subj: '수학', n: 3 });
  assert.equal(new Set(ex.map(e => e.area)).size, 3);
});

test('(2026-12) 깨진 문장(…관련한 여러, …에 흥미)이나 막연한 말(이해, 표현)은 예시로 쓰지 않는다', () => {
  for (const band of Object.keys(C)) for (const subj of Object.keys(C[band])) for (const it of C[band][subj]) {
    const t = CS.goalTopic(it);
    if (!t) continue;
    assert.doesNotMatch(t, /(여러|관련한|흥미)$/, it.code);
    assert.doesNotMatch(t, /^(이해|표현)$/, it.code);
  }
});

test('(2026-12 다듬기) 영역 이름 대신 성취기준 속 행동으로: 고1 통합사회 예시', () => {
  const ex = CS.goalExamples(C, { band: '고등학교 1학년', subj: '통합사회', n: 3 });
  const texts = ex.map(e => e.text);
  // 예전: "인간, 사회, 환경과 행복에 대해 알고 싶어요"처럼 단원(영역) 이름 그대로였다
  assert.ok(texts.every(t => !/(인간, 사회, 환경과 행복|자연환경과 인간)에 대해/.test(t)), texts.join(' / '));
  assert.ok(texts.some(t => /(비교해 보고|조사해 보고|탐구해 보고|분석해 보고|알아보고) 싶어요$/.test(t)), texts.join(' / '));
  const it = C['고등학교 1학년']['통합사회'].find(x => x.code === '10통사1-02-01');
  assert.equal(CS.goalAction(it).text, '행복의 기준을 비교해 보고 싶어요');
});

test('(2026-12 다듬기) 행동 예시는 꾸밈말 조각·막연한 한 낱말로 시작하지 않는다', () => {
  for (const band of Object.keys(C)) for (const subj of Object.keys(C[band])) for (const it of C[band][subj]) {
    const a = CS.goalAction(it);
    if (!a) continue;
    assert.doesNotMatch(a.topic, /^(및|이를|그|본)\s/, it.code);
    assert.doesNotMatch(a.topic, /^(양상|이유|지역|사례|도구|물질)$/, it.code);
    assert.ok(a.topic.length <= 22, it.code);
  }
});

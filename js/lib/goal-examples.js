/* '오늘 공부하고 싶은 것' 예시 문장(순수 함수). 2026-12 사용자 지적:
   "과목별로, 그리고 학년별로 달라야지 — 성취기준에 따라 달라져야 하는 것 아니냐."

   이전 문제
   - 과목을 안 고르면 그 학년군 전 과목 성취기준에서 섞어 뽑았다(국어 칸에 과학 예시가 나옴).
   - 입력칸 자리 글(placeholder)이 학년·과목과 상관없이 늘 "분수… / 광합성…"이었다
     (광합성은 중학교 성취기준이라 초3에게는 맞지 않는다).
   - 성취기준 문장을 정규식으로 잘라 "…관련한 여러에 대해 알고 싶어요"처럼 깨진 문장이 나왔다.

   지금
   - 학년 → 학년군(2022 개정 교육과정 고시 단위: 초3~4 / 초5~6 / 중1~3 / 고1 공통과목) → 과목 순으로
     좁힌 그 성취기준 목록에서만 뽑는다. 과목을 안 골랐으면 예시를 만들지 않는다.
   - 같은 과목 안에서도 영역(area)을 돌아가며 하나씩 뽑아, 예시 3개가 한 영역에 몰리지 않게 한다.
   - 성취기준 문장에서 주제 낱말을 깔끔하게 못 떼어 내면 그 영역 이름을 쓴다.
   원리4(학습 목표와 교과 맥락 설정): 학년·과목·학습 목표를 넣으면 성취기준이 연결되고 학습자가 확인한다.
   예시는 목표를 적도록 돕는 재료일 뿐, 고르고 확인하는 건 학습자다(원리2). */
(function (root) {
  const CS = root.CS = root.CS || {};

  // 앱의 학년 선택지(초3~고1)를 성취기준 데이터의 학년군 키로 옮긴다.
  function bandOfGrade(grade) {
    const g = String(grade || '');
    if (/^초등학교 [34]/.test(g)) return '초등학교 3~4학년';
    if (/^초등학교 [56]/.test(g)) return '초등학교 5~6학년';
    if (/^중학교/.test(g)) return '중학교 1~3학년';
    if (/^고등학교/.test(g)) return '고등학교 1학년';
    return null;
  }
  // 성취기준 코드 앞 숫자 = 학년군(4: 초3~4, 6: 초5~6, 9: 중1~3, 10: 고1). 섞임 검사에 쓴다.
  const BAND_CODE = { '초등학교 3~4학년': '4', '초등학교 5~6학년': '6', '중학교 1~3학년': '9', '고등학교 1학년': '10' };
  function codeBand(code) { const m = String(code || '').match(/^\d+/); return m ? m[0] : null; }

  const BAD_END = /(여러|여러 가지|관련한|관한|대한|따른|따라|나타나는|나타난|긍정적|부정적|다양한|과거|현재|정보|이루어짐|있어야 함|달라짐|있음|함|임|음|것|점|등|및|과|와|의|이|가|은|는|에|로|으로)$/;
  // 이것만으로는 무엇을 공부하는지 알 수 없는 말(영어 영역 '이해'·'표현' 등)
  const GENERIC = /^(다양한 |알맞은 |적절한 |여러 |간단한 )?(표현|이해|물체|내용|상황|자료|사례|글|말|의미|문제|방법|과정|대상|정보|자연)$/;
  const CLAUSE = /(하여|하고|하며|하면서|보고|통해|통하여|바탕으로|연결하여|고려하여|활용하여|비교하여)\s/;

  // 성취기준 한 개에서 '무엇을 공부하는지' 짧은 주제 말을 떼어 낸다. 못 떼면 영역 이름.
  function goalTopic(it) {
    const name = String(it && it.name || '');
    const area = String(it && it.area || '').trim();
    const m = name.match(/^(.{2,}?)[을를]\s/);
    let c = m ? m[1].trim() : '';
    // "…와 연결하여 나눗셈" → 마지막 마디("나눗셈")만
    if (c && CLAUSE.test(c)) { const parts = c.split(CLAUSE); c = parts[parts.length - 1].trim(); }
    if (c.includes(',') && /(보고|하고|하며)\b|,\s*\S+(하여|해)\s/.test(c)) c = '';
    if (c.length > 18) { const k = c.lastIndexOf('에서 '); if (k > 0 && c.length - k - 3 >= 4) c = c.slice(k + 3).trim(); }
    c = c.replace(/에\s*(흥미|관심)$/, '').trim();            // "힘과 관련된 현상에 흥미" → "힘과 관련된 현상"
    if (/\S[은는]\s/.test(c)) c = '';                          // "읽기는 … 맥락에서 의미"처럼 문장 조각이면 버림
    if (!c || c.length < 2 || c.length > 18 || BAD_END.test(c) || GENERIC.test(c) || /[(（]/.test(c)) c = '';
    if (!c) c = GENERIC.test(area) ? '' : area;
    return c.replace(/⋅/g, '·');                                 // 못 떼면 영역 이름, 그것도 막연하면 '' (예시에서 뺌)
  }

  // 그 학년군·그 과목 성취기준에서만 예시 n개. 영역을 돌아가며 하나씩.
  function goalExamples(standards, opt) {
    const o = opt || {};
    const band = o.band, subj = o.subj, n = o.n || 3, offset = Math.max(0, o.offset | 0);
    if (!band || !subj) return [];
    const pool = ((standards || {})[band] || {})[subj] || [];
    if (!pool.length) return [];
    const byArea = new Map();
    pool.forEach(it => { const a = it.area || ''; if (!byArea.has(a)) byArea.set(a, []); byArea.get(a).push(it); });
    const areas = [...byArea.keys()];
    const out = [], seen = new Set();
    for (let i = 0; out.length < Math.min(n, pool.length) && i < pool.length * 2; i++) {
      const slot = offset + i;
      const list = byArea.get(areas[slot % areas.length]);
      const it = list[Math.floor(slot / areas.length) % list.length];
      if (seen.has(it.code)) continue;
      const topic = goalTopic(it);
      if (!topic || out.some(x => x.topic === topic)) { seen.add(it.code); continue; }
      seen.add(it.code);
      out.push({ code: it.code, area: it.area || '', topic, text: `${topic}에 대해 알고 싶어요` });
    }
    return out;
  }

  // 입력칸 자리 글: 고른 학년·과목의 예시로. 과목을 안 골랐으면 과목부터 고르라고.
  function goalPlaceholder(examples) {
    if (!examples || !examples.length) return '먼저 과목을 고르면, 그 학년·과목에 맞는 예시가 나와요';
    return '예: ' + examples.slice(0, 2).map(e => e.text).join(' / ');
  }

  Object.assign(CS, { bandOfGrade, BAND_CODE, codeBand, goalTopic, goalExamples, goalPlaceholder });
})(typeof window !== 'undefined' ? window : globalThis);

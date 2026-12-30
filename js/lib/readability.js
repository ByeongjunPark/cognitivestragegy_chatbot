/* 학년군 눈높이(순수 함수). 2026-12 사용성 후기 대응:
   "초등학생 입장에서 말이 너무 길다", "단어가 어렵다", "고1도 읽기 부담이 크다".
   - 학년군별 말하기 규칙(프롬프트에 그대로 넣는 문장)
   - 어려운 낱말 찾기(초등은 넓게, 중·고는 학술 용어만) → 다시 만들기 지시에 씀
   - 긴 문장 찾기(한 문장 글자 수 상한)
   - 바꿔도 문법이 깨지지 않는 접속 부사만 코드로 쉬운 말로 바꿈
   브라우저: window.CS.*, node 테스트: globalThis.CS.* (mode-config.js의 CAP·capBand를 쓴다) */
(function (root) {
  const CS = root.CS = root.CS || {};

  // 학년군별 말하기 규칙. 프롬프트 맨 끝(이번 턴 지시)에도 붙여서 긴 이력 뒤에서도 지키게 한다.
  const STYLE = Object.freeze({
    lo: '초등학교 3~4학년에게 말한다. 한 문장은 짧게(30자 안팎) 쓰고, 한 문장에 생각 하나만 담는다. ' +
        '"개념, 요소, 구조, 원리, 특징, 분석, 적용, 관점" 같은 한자어 대신 "뜻, 부분, 짜임, 까닭, 특별한 점, 자세히 살펴보기, 써 보기, 생각"처럼 아이가 집에서 쓰는 말을 쓴다. ' +
        '꼭 써야 하는 교과 낱말은 한 번만 쓰고 바로 쉬운 말로 풀어 준다. 예시는 집·학교·놀이에서 고른다. 괄호, 따옴표 설명, 쉼표로 길게 잇는 문장을 쓰지 않는다.',
    mid: '초등학교 5~6학년에게 말한다. 한 문장은 40자 안팎으로 짧게 쓰고, 한 문장에 생각 하나만 담는다. ' +
        '어려운 한자어(개념, 요소, 구조, 분석, 측면, 관점, 요인, 구체적 등)는 쉬운 우리말로 바꾼다. ' +
        '교과 낱말은 써도 되지만 처음 쓸 때 쉬운 말로 풀어 준다. 괄호나 긴 쉼표 문장을 쓰지 않는다.',
    hi: '중학생에게 말한다. 한 문장은 50자 안팎으로 쓰고, 문장을 길게 잇지 않는다. ' +
        '교과 용어는 써도 되지만 처음 쓸 때 쉬운 말로 풀어 준다. 학술 용어나 딱딱한 문어체(~에 해당한다, ~를 통해, 따라서)는 쓰지 않는다.',
    hs: '고등학교 1학년에게 말한다. 다만 읽기 부담이 큰 학생이 많다고 보고, 중학생에게 말하듯 쉽게 쓴다. ' +
        '한 문장은 55자 안팎으로 쓰고, 한 번에 생각 하나만 다룬다. 교과 용어는 처음 쓸 때 쉬운 말로 풀어 주고, 딱딱한 문어체는 쓰지 않는다.'
  });

  // 어려운 낱말 → 쉬운 말(다시 만들기 지시에 보여 줌). 초등(lo·mid)에만 쓴다.
  const ELEM_HARD = Object.freeze({
    '개념': '뜻', '요소': '부분', '구조': '짜임', '원리': '까닭', '특징': '특별한 점', '분석': '자세히 살펴보기',
    '적용': '써 보기', '측면': '쪽', '관점': '생각', '요인': '까닭', '상호작용': '서로 주고받기', '구체적': '자세한',
    '효율': '빠르고 알맞게', '파악': '알아내기', '도출': '찾아내기', '유추': '짐작', '추론': '짐작해 보기',
    '범주': '무리', '체계': '짜임', '해당': '그것', '양상': '모습', '본질': '가장 중요한 점', '맥락': '앞뒤 이야기',
    '전제': '먼저 생각해 둔 것', '타당': '알맞은', '검토': '다시 살펴보기', '고려': '생각해 보기', '수행': '해 보기',
    '인식': '알아차리기', '지칭': '가리키기', '의미': '뜻', '정의': '뜻', '결과적으로': '그래서', '따라서': '그래서',
    '그러므로': '그래서', '예컨대': '예를 들어', '또한': '또',
    // (2026-12 실제 검증, 초5 국어) 문항에 나온 교육학 용어
    '도해 조직자': '표나 그림', '그래픽 조직자': '표나 그림', '조직자': '정리 틀', '도식': '그림', '시각적': '눈으로 보는'
  });
  // 중·고에도 너무 딱딱한 말(학술 용어·문어체)
  const SEC_HARD = Object.freeze({
    '메타인지': '내 공부 돌아보기', '인지전략': '공부 방법', '스캐폴딩': '도움', '비계': '도움', '전이': '다른 데 써 보기',
    '상호작용': '서로 주고받기', '양상': '모습', '도출': '찾아내기', '본질': '가장 중요한 점', '예컨대': '예를 들어',
    '결과적으로': '그래서', '이를 통해': '이렇게 해서', '에 해당한다': '이다', '에 해당해요': '예요', '도해 조직자': '표나 그림', '그래픽 조직자': '표나 그림'
  });
  // 앞뒤 조사가 바뀌지 않아 코드로 바로 바꿔도 되는 접속 부사(문장 앞이나 쉼표 앞에서만)
  const SAFE_SWAP = Object.freeze([
    [/(^|[.!?…]\s+)(따라서|그러므로|결과적으로)(,?\s)/g, '$1그래서$3'],
    [/(^|[.!?…]\s+)예컨대(,?\s)/g, '$1예를 들어$2'],
    [/(^|[.!?…]\s+)또한(,?\s)/g, '$1또$2'],
    [/(^|[.!?…]\s+)즉,\s/g, '$1그러니까 ']
  ]);

  function bandOf(grade) { return CS.capBand ? CS.capBand(grade) : 'mid'; }
  // (2026-12-23 학생 사용성 평가, Table 12 읽기 부담) 요약 먼저: 첫 문장에 핵심을 말하게 한다(bubble-view.js SUMMARY_FIRST와 같은 말).
  const SUMMARY_FIRST = '첫 문장에 가장 중요한 말을 먼저 하고, 덧붙이는 말은 그 뒤에 짧게 둔다.';
  function styleRule(grade) { return (STYLE[bandOf(grade)] || STYLE.mid) + ' ' + SUMMARY_FIRST; }
  function isElem(band) { return band === 'lo' || band === 'mid'; }

  // 어려운 낱말 찾기. allow: 오늘 성취기준·해설 문장(그 안에 있는 낱말은 오늘 배울 교과 낱말이므로 허용)
  function hardWords(text, grade, allow) {
    const t = String(text || ''); const band = bandOf(grade);
    const dict = isElem(band) ? ELEM_HARD : SEC_HARD;
    const ok = String(allow || '');
    const out = [];
    for (const w of Object.keys(dict)) {
      if (t.includes(w) && !ok.includes(w.trim())) out.push(w);
    }
    return out;
  }
  function easyFor(word, grade) { const band = bandOf(grade); return (isElem(band) ? ELEM_HARD : SEC_HARD)[word] || ''; }
  function hardWordHint(words, grade) {
    return (words || []).map(w => { const e = easyFor(w, grade); return e ? `"${w}"→"${e}"` : `"${w}"`; }).join(', ');
  }

  // 한 문장 글자 수 상한을 크게 넘는 문장(따옴표로 보여 주는 자료 문장은 뺀다)
  function longSentences(text, grade) {
    const cap = (CS.CAP || {})[bandOf(grade)] || { sentChars: 45 };
    const lim = Math.round(cap.sentChars * 1.3);
    return (CS.splitSentences ? CS.splitSentences(text) : [String(text || '')])
      .filter(s => !/[“"「『][^”"」』]{15,}[”"」』]/.test(s) && s.trim().length > lim); // 띄어쓰기 포함(프롬프트의 '한 문장 ○자'와 같은 셈)
  }

  // 받은 글이 상한을 '많이' 넘는지(이때는 잘라 내면 말이 뚝 끊겨 어색하므로 짧게 다시 만든다)
  function farOverCap(text, grade) {
    const cap = (CS.CAP || {})[bandOf(grade)]; if (!cap || !CS.splitSentences) return false;
    const n = CS.splitSentences(text).length;
    return n > cap.sentences + 1 || String(text || '').length > Math.round(cap.chars * 1.6);
  }

  // 문법을 깨지 않는 접속 부사만 바꾼다(초등에만)
  function easySwap(text, grade) {
    if (!isElem(bandOf(grade))) return String(text || '');
    let t = String(text || '');
    for (const [re, to] of SAFE_SWAP) t = t.replace(re, to);
    return t;
  }

  // 분량을 넘을 때 '좋은 질문이에요.' 같은 빈 맞장구 문장부터 뺀다. 앞에서부터 자르면 빈말만 남고 내용이 잘려 나갔다.
  const FILLER = /^(네[,.]?\s*)?(좋은\s*(질문|생각|시작)이에요|좋아요|훌륭해요|멋져요|대단해요|잘했어요|알겠어요|그렇군요|그렇구나|재미있는\s*생각이에요)[.!~]*$/;
  function dropFiller(text, maxSentences) {
    const ss = CS.splitSentences ? CS.splitSentences(text) : [String(text || '')];
    if (ss.length <= maxSentences) return ss.join(' ');
    let extra = ss.length - maxSentences;
    const out = ss.filter(x => { if (extra > 0 && FILLER.test(x.trim())) { extra--; return false; } return true; });
    return out.length ? out.join(' ') : ss.join(' ');
  }

  Object.assign(CS, { dropFiller, READ_STYLE: STYLE, ELEM_HARD, SEC_HARD, styleRule, hardWords, easyFor, hardWordHint, longSentences, farOverCap, easySwap });
})(typeof window !== 'undefined' ? window : globalThis);

/* 대화 판단 보조(순수 함수). 2차 전문가 사용성 평가(2026-11) 대응.
   - 답 요청 단계 공개(원리1·2): 시도했다고 바로 풀이를 보여 주지 않고, '내가 먼저' 설정이면 풀이 공개를 늦춘다.
   - "모르겠어요"·질문형 답·복사한 답은 '시도'나 '칭찬할 답'으로 세지 않는다.
   - 초등 눈높이: 백분율 대신 말 이름, 점수는 "100점 중 ○점".
   - 개인정보: AI에 보내기 전 이름·전화번호를 가린다.
   브라우저: window.CS.*, node 테스트: globalThis.CS.* */
(function (root) {
  const CS = root.CS = root.CS || {};

  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();

  /* ---------- "모르겠어요" 류 ---------- */
  function isDontKnow(text) {
    const t = norm(text).replace(/[.!~…]+$/g, '');
    if (!t) return true;
    if (t.length > 30) return false;
    return /^(음+\s*)?(잘\s*)?(몰라|모르겠|모름|모르는데|기억\s*안|생각\s*안|헷갈|글쎄|어려워|잘\s*모르|전혀\s*모르)/.test(t)
      || /^(모르겠어요|몰라요|모르겠습니다)$/.test(t);
  }

  /* ---------- 답 대신 질문으로 되물은 경우 ---------- */
  function isQuestionAnswer(text) {
    const t = norm(text);
    if (!t) return false;
    if (/[?？]\s*$/.test(t)) return true;
    return /^(왜|뭐|무엇|어떻게|언제|어디|누가|무슨)/.test(t) && /(까|나|니|야|죠|요)$/.test(t.replace(/[.!]+$/, ''));
  }

  /* ---------- AI 말을 그대로 옮겨 적었는지 ---------- */
  function tokens(s) { return (String(s || '').match(/[가-힣A-Za-z0-9]{2,}/g) || []); }
  // 가장 긴 공통 부분 문자열 길이(공백 무시)
  function longestCommon(a, b) {
    a = String(a || '').replace(/\s+/g, ''); b = String(b || '').replace(/\s+/g, '');
    if (!a || !b) return 0;
    let best = 0; const prev = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      let diag = 0;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
        if (prev[j] > best) best = prev[j];
        diag = tmp;
      }
    }
    return best;
  }
  // 학습자 답의 낱말 대부분이 최근 AI 말에 그대로 있고, 15글자 이상이 연속으로 같으면 '옮겨 적음'
  function copiedFromAI(attempt, aiTexts) {
    const a = norm(attempt);
    const compact = a.replace(/\s+/g, '');
    if (compact.length < 12) return { copied: false, ratio: 0 };
    const src = (aiTexts || []).map(norm).join(' ');
    const at = tokens(a); if (!at.length) return { copied: false, ratio: 0 };
    const srcSet = new Set(tokens(src));
    const ratio = at.filter(w => srcSet.has(w)).length / at.length;
    const run = longestCommon(a, src);
    const copied = ratio >= 0.8 && run >= Math.min(15, Math.floor(compact.length * 0.7));
    return { copied, ratio: Math.round(ratio * 100) / 100, run };
  }

  /* ---------- 답 요청 단계 공개(원리1·2) ----------
     n: 이 과업에서 답을 요청한 횟수(이번 포함), tried: 직접 시도한 흔적, learnerFirst: '내가 먼저 해 볼래요' 설정.
     1단계 단서 → 2단계 빈칸 힌트 → 3단계 풀이 공개.
     - 시도한 학생은 한 단계를 건너뛸 수 있지만, 첫 요청에 바로 풀이를 보지는 않는다.
     - '내가 먼저' 설정이면 네 번째 요청 전에는 풀이를 공개하지 않는다. */
  function answerRevealLevel({ n = 1, tried = false, learnerFirst = false } = {}) {
    let level = Math.min(3, Math.max(1, n) + (tried ? 1 : 0));
    if (n <= 1 && level > 2) level = 2;
    if (learnerFirst && level === 3 && n < 4) level = 2;
    return level;
  }

  /* ---------- 초등 눈높이 표시 ---------- */
  // AI 몫(0~100)을 말 이름으로
  function shareWords(aiShare) {
    const v = Math.max(0, Math.min(100, Number(aiShare) || 0));
    if (v <= 20) return { me: '내가 거의 다 해요', ai: 'AI는 조금만' };
    if (v <= 40) return { me: '내가 더 많이', ai: 'AI는 조금' };
    if (v < 60) return { me: '나와 AI가 반반', ai: '' };
    if (v < 80) return { me: '내가 조금', ai: 'AI가 더 많이' };
    return { me: '내가 조금만', ai: 'AI가 거의 다 해요' };
  }
  function shareLevel(aiShare) {
    const v = Number(aiShare) || 0;
    return v <= 40 ? 'me' : v < 60 ? 'half' : 'ai';
  }
  // 'AI와 할 일 나누기'의 AI 몫 평균 → 시작 AI 도움 크기(high/mid/low)
  function supportFromShare(aiShare) {
    const l = shareLevel(aiShare);
    return l === 'me' ? 'low' : l === 'half' ? 'mid' : 'high';
  }
  function scoreOutOf100(score, max) {
    const m = Number(max) || 100;
    const s = Math.round((Number(score) || 0) / m * 100);
    return `100점 중 ${Math.max(0, Math.min(100, s))}점`;
  }

  /* ---------- 개인정보 가리기 ---------- */
  function maskPII(text, names) {
    let t = String(text || '');
    (names || []).filter(n => n && String(n).trim().length >= 2).forEach(n => {
      const esc = String(n).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp(esc, 'g'), '○○');
    });
    // "내 이름은 김민준", "저는 김민준이에요" 꼴
    t = t.replace(/((?:내|제)\s*이름은\s*|저는\s*|나는\s*)([가-힣]{2,4})(?=(?:이에요|예요|입니다|이야|야|이고|이고요|라고|이라고|\s|$|[.!,]))/g,
      (m, pre, name) => (/^(학생|초등|중학|고등|사람|선생)/.test(name) ? m : pre + '○○'));
    t = t.replace(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, '○○○-○○○○-○○○○');
    return t;
  }

  /* ---------- 학습자가 낸 궁금증 ---------- */
  // 과업 시도가 아니라 내용에 대한 질문이면(왜/어떻게 …?) '더 궁금한 것'으로 담는다.
  function curiosityOf(text) {
    const t = norm(text);
    if (!isQuestionAnswer(t)) return null;
    if (/(답|정답|힌트|뭐\s*하|어떻게\s*해|무슨\s*뜻|뜻이|모르겠|다음|끝|그만)/.test(t)) return null;
    // 낱말 뜻을 묻는 질문("○○가 뭐예요?")은 궁금증이 아니라 그 자리에서 뜻을 풀어 줄 질문이다(실제 모델 검증)
    if (/^[가-힣A-Za-z0-9\s·]{1,15}(이|가|은|는)?\s*(뭐|무엇)(예요|에요|이에요|야|인가요|일까요|죠)?\s*[?？]?$/.test(t)) return null;
    if (t.replace(/\s/g, '').length < 6) return null;
    return t.slice(0, 80);
  }

  /* ---------- 사전·사후 문항이 사실상 같은지 ----------
     원리13(평행 문항)은 '같은 유형·난이도, 다른 소재'다. 문제 문장이 거의 같으면 사후가 사전의 되풀이가 된다. */
  // 글자 두 개씩(바이그램) 겹침 정도(Dice). 조사·어미가 조금 달라도 같은 문장은 0.85 이상이 된다.
  function bigramDice(a, b) {
    const bg = s => { const t = String(s || '').replace(/\s+/g, ''); const m = new Map();
      for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const A = bg(a), B = bg(b);
    let inter = 0, na = 0, nb = 0;
    A.forEach(v => { na += v; }); B.forEach(v => { nb += v; });
    A.forEach((v, k) => { inter += Math.min(v, B.get(k) || 0); });
    return na + nb ? (2 * inter) / (na + nb) : 0;
  }
  // 사후 문항에 사전 문항에 없던 낱말(앞 두 글자 기준)이 거의 없고 글자 겹침이 크면 '되풀이'.
  // (실제 모델 검증) 앞 구절만 뺀 문장(0.83)은 잡고, 이름·계절·결과를 바꾼 평행 문항(0.87)은 통과시킨다.
  function sameItem(a, b) {
    const qa = norm(a), qb = norm(b);
    if (!qa || !qb) return false;
    if (qa === qb) return true;
    const stem2 = w => w.slice(0, 2);
    const preStems = new Set(tokens(qa).map(stem2));
    const fresh = tokens(qb).filter(w => !preStems.has(stem2(w))).length;
    return bigramDice(qa, qb) >= 0.8 && fresh <= 1;
  }

  /* ---------- 설명 말풍선 길이 ---------- */
  // '이 말의 까닭 보기'는 3문장, 220자 안쪽(문장 경계에서 자름)
  function capExplain(text, maxS = 3, maxC = 220) {
    const ss = (norm(text).match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) || []).map(s => s.trim()).filter(Boolean);
    const out = [];
    for (const s of ss) { if (out.length >= maxS || (out.join(' ') + ' ' + s).length > maxC) break; out.push(s); }
    return out.length ? out.join(' ') : norm(text).slice(0, maxC);
  }

  /* ---------- "한 문장으로 써" 형식 요구 누그러뜨리기(실제 모델 검증) ----------
     과업 설계 규칙으로 금지해도 모델이 "한 문장으로 써 보세요"를 계속 써서, 학생 화면에 나가기 전에 코드로 바꾼다. */
  function softenSentenceDemand(text) {
    return String(text || '')
      .replace(/내\s*말\s*한\s*문장(?:으로|만|씩)?\s*(?=(써|적어|말해|정리))/g, '내 말로 짧게 ')
      .replace(/한\s*문장(?:으로|만|씩)?\s*(?=(써|적어|말해|정리))/g, '짧게 ')
      .replace(/짧게\s+짧게/g, '짧게');
  }

  /* ---------- 풀이 공개·힌트를 미루는 말(실제 모델 검증) ---------- */
  function deferralLike(text) {
    const t = norm(text);
    if (/(=|정답은|답은\s|풀이를\s*볼게요|이렇게\s*풀어요)/.test(t)) return false;
    return /((알려|읽어|보여|불러)\s*주기\s*보다|통째로\s*(알려|주)|직접\s*(써|해|풀어)\s*보는\s*(게|것이)|(다|모두)\s*(써|알려|풀어)\s*주는\s*대신|스스로\s*(쓰시면|써\s*보시면|써\s*봐요)|스스로\s*(써|떠올려)\s*보는\s*(게|것이)|먼저\s*(써|떠올려)\s*보는\s*게)/.test(t);
  }

  /* ---------- 정답 낱말(실제 모델 검증) ----------
     과업의 핵심 내용(target)에는 있지만 과업 문장에는 없는 낱말 = 학습자가 스스로 떠올려야 할 정답 낱말. */
  const ANSWER_STOP = new Set(['만들기', '하기', '이해', '알기', '관계', '까닭', '이유', '설명', '내용', '방법', '같게', '다르게']);
  function answerWords(target, task) {
    const taskStems = new Set(tokens(task).map(w => w.slice(0, 2)));
    return [...new Set(tokens(target).map(w => w.replace(/(을|를|이|가|은|는|의|와|과|로|으로|에|에서|하기)$/, '')))]
      .filter(w => w.length >= 2 && !ANSWER_STOP.has(w) && !taskStems.has(w.slice(0, 2)));
  }
  function mentionsAny(text, words) {
    const t = String(text || '');
    return (words || []).some(w => w && t.includes(w));
  }

  Object.assign(CS, {
    answerWords, mentionsAny,
    sameItem, capExplain, softenSentenceDemand, deferralLike,
    isDontKnow, isQuestionAnswer, copiedFromAI, longestCommon, answerRevealLevel,
    shareWords, shareLevel, supportFromShare, scoreOutOf100, maskPII, curiosityOf
  });
})(typeof window !== 'undefined' ? window : globalThis);

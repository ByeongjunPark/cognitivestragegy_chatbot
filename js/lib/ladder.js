/* 막혔을 때 단계별 힌트 사다리 + 페이딩과 맞물리는 신호(순수 함수). 2026-12 사용성 후기 대응:
   "모르겠다고 했는데도 답은 안 주고 질문만 계속해서 짜증 났다" → 막힘 신호가 올 때마다 도움을 한 칸씩 키운다.
   연구진 결정(2026-12-17): 정답을 바로 주지 않고 '힌트를 점진적으로' 준다. 풀이 공개(5칸째)는 설정으로만 켠다.

   사다리(과업이 있을 때)                       과업이 없을 때(발문·점검 대화 중)
   0 easy    쉬운 말로 다시 + 생활 예시           0 easy    쉬운 말로 다시 + 생활 예시
   1 clue    첫걸음 단서 하나                      1 explain 핵심을 짧게 직접 설명(질문 없이)
   2 frame   시작 문장 틀(빈칸)                    (그다음은 '넘어가도 괜찮아요' 안내)
   3 partial 풀이 앞부분 + 답 자리만 □
   4 reveal  풀이 공개('answer' 설정일 때만)

   페이딩과 맞물림:
   - 기본 도움 크기(high/mid/low)가 사다리의 첫 칸을 정한다(도움 '많이'면 단서부터 시작).
   - 과업을 해낸 정도를 이해 신호로 바꿀 때, 사다리를 얼마나 올라갔는지만큼 깎는다
     (빈칸 풀이를 보고 맞힌 것은 '혼자 해낸 것'으로 세지 않는다 → 도움 줄이기 제안이 너무 빨리 뜨지 않음).
   - 이해 신호가 두 번 연달아 낮으면 도움을 늘려 볼지 제안한다(예전엔 줄이는 쪽만 있었다).
   브라우저: window.CS.*, node 테스트: globalThis.CS.* */
(function (root) {
  const CS = root.CS = root.CS || {};

  const STUCK_MODES = Object.freeze(['hint', 'answer', 'off']);
  const DEFAULT_STUCK_MODE = 'hint';
  // ?stuck=hint|answer|off 링크로 바꾼다(교사가 반별로 다르게 나눠 줄 수 있게). 저장된 값이 다음 기본값.
  function resolveStuckMode(search, stored) {
    let q = null;
    try { q = new URLSearchParams(search || '').get('stuck'); } catch (e) { q = null; }
    if (q && STUCK_MODES.includes(q)) return q;
    if (stored && STUCK_MODES.includes(stored)) return stored;
    return DEFAULT_STUCK_MODE;
  }

  const TASK_STEPS = Object.freeze(['easy', 'clue', 'frame', 'partial', 'reveal']);
  const TALK_STEPS = Object.freeze(['easy', 'explain']);
  const STEP_LABEL = Object.freeze({
    easy: '쉬운 말로 다시', clue: '첫걸음 힌트', frame: '시작 문장 틀', partial: '빈칸 풀이', reveal: '풀이 보기', explain: '핵심 설명'
  });

  /* ---------- 막힘 신호 ---------- */
  // "모르겠어요"류(dialogue.js isDontKnow) + 그보다 넓은 막힘 말. 풀이·식이 들어 있으면 시도로 본다.
  function isStuck(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (CS.isDontKnow && CS.isDontKnow(t)) return true;
    if (!t || t.length > 40) return false;
    if (/\d\s*[+\-*/=×÷]\s*\d/.test(t)) return false;
    return /(모르겠|몰라|모름|막혔|막혀|감이\s*안|이해가?\s*안|어려워|헷갈|어떻게\s*(하는지|해야)\s*(모르|할지)|뭘\s*(해야|써야)\s*할지|도와\s*줘|도와주세요|힌트)/.test(t);
  }

  /* ---------- 다음 칸 ----------
     step: 지금까지 올라간 칸(-1 = 아직 안 씀), support: 지금 도움 크기, hasTask: 풀고 있는 과업이 있는지
     원리1(적응적 지원 감소): 도움 크기가 작을수록 피드백의 직접성도 낮아야 하므로, 사다리의 맨 위 칸을 도움 크기로 정한다.
       조금(low) → 첫걸음 힌트까지 / 보통(mid) → 문장 틀까지 / 많이(high) → 빈칸 풀이까지(?stuck=answer이면 풀이 보기까지).
     원리2·5: 맨 위에 닿으면 시스템이 혼자 도움을 키우지 않고 '도움 늘리기'를 제안해 학습자가 고르게 한다.
       '먼저 해 볼래요'(역할 분담)인데 아직 시도가 없으면 풀이 보기는 열지 않는다(canReveal=false). */
  const SUPPORT_TOP = Object.freeze({ low: 1, mid: 2, high: 3 });
  function hintTop({ support = 'mid', mode = DEFAULT_STUCK_MODE, hasTask = true, canReveal = true } = {}) {
    if (!hasTask) return support === 'low' ? 0 : 1;
    const t = SUPPORT_TOP[support] != null ? SUPPORT_TOP[support] : 2;
    return (t === 3 && mode === 'answer' && canReveal) ? 4 : t;
  }
  function nextHint({ step = -1, support = 'mid', mode = DEFAULT_STUCK_MODE, hasTask = true, canReveal = true } = {}) {
    const steps = hasTask ? TASK_STEPS : TALK_STEPS;
    const top = hintTop({ support, mode, hasTask, canReveal });
    let n;
    if (step < 0) n = (support === 'high' && hasTask) ? 1 : 0; // 도움 '많이'인 학생은 쉬운 말 다시 말하기를 건너뛰고 단서부터
    else n = step + 1;
    if (n > top) return { step: Math.max(top, Math.min(step, 4)), key: steps[Math.min(Math.max(top, step), steps.length - 1)], ceiling: true };
    return { step: n, key: steps[n], ceiling: false };
  }

  /* ---------- 칸마다 AI에게 줄 지시 ----------
     공통: 정답 낱말을 말하지 않는다(reveal 제외). 질문만 되풀이하지 않는다 — 질문은 easy 칸의 '둘 중 고르기' 하나뿐. */
  function hintInstr(key, ctx) {
    const c = ctx || {};
    const task = c.task ? `지금 과업: "${c.task}". ` : '';
    const said = c.said ? `학생이 방금 "${c.said}"라고 했다. ` : '';
    const noAns = '과업의 정답·풀이·계산 결과는 말하지 마라. ';
    switch (key) {
      case 'easy':
        return `${said}${task}학생이 막혔다. ${c.task ? noAns : ''}딱 2문장만 써라. 첫 문장은 "예를 들어"로 시작하는, 더 쉬운 낱말로 된 생활 속 예시다. 둘째 문장은 "○○일까요, △△일까요?"처럼 둘 중 하나만 고르면 되는 쉬운 질문이다. 열린 질문(왜·어떻게)을 다시 하지 마라.`;
      case 'clue':
        return `${said}${task}학생이 한 번 더 막혔다. ${noAns}바로 할 수 있는 첫걸음 단서 하나를 분명하게 말해 주고, "~부터 해 봐요"처럼 무엇을 하면 되는지 안내하는 문장으로 끝내라. 질문하지 마라.`;
      case 'frame':
        return `${said}${task}학생이 계속 막혀 있다. ${noAns}답을 쓰기 시작할 수 있는 문장 틀을 따옴표 안에 보여 줘라${c.frame ? `(이 틀을 써라: "${c.frame}")` : '(채울 곳은 ___로 비워라)'}. 그리고 "빈칸만 채워 봐요"라고 안내해라. 질문하지 마라.`;
      case 'partial':
        return `${said}${task}학생이 여러 번 막혔다. 풀이 과정을 앞에서부터 실제로 써 주되, 마지막 답이 들어갈 자리 한 곳만 □로 비워라. "□만 채워 봐요"로 끝내라. 거절하거나 "직접 해 보라"고 미루지 마라. 질문하지 마라.`;
      case 'reveal':
        return `${said}${task}학생이 여러 번 막혀서 이제 풀이를 보여 주는 차례다. 풀이를 "먼저 … 다음으로 … 그래서 …"처럼 이어지는 문장으로 짧게 쓰고 답을 분명히 말해라. 마지막 문장은 "이건 AI가 보여 준 풀이니까, 맞는지 직접 판단하고 내 말로 한 번 다시 써 봐요."로 끝내라.`;
      case 'explain':
        return `${said}학생이 아직 잘 모르겠다고 한다. 방금 이야기한 내용의 핵심을 쉬운 말로 직접 설명해 줘라(2문장). 질문하지 마라. 마지막은 "이렇게 이해하면 돼요."처럼 정리하는 말로 끝내라.`;
      default:
        return '';
    }
  }

  /* ---------- 페이딩과 맞물리는 이해 신호 ----------
     과업 진단(0·1·2)을 0~100 신호로 바꾸되, 사다리를 오른 만큼 상한을 둔다. */
  const HINT_CAP = Object.freeze({ '-1': 100, 0: 100, 1: 75, 2: 50, 3: 25, 4: 0 });
  function signalFromAttempt(level, maxStep) {
    const base = Math.max(0, Math.min(2, Number(level) || 0)) * 50;
    const k = Number.isFinite(maxStep) ? Math.max(-1, Math.min(4, maxStep)) : -1;
    return Math.min(base, HINT_CAP[k]);
  }
  // 최근 신호 두 개가 모두 낮으면(35 미만) 도움을 늘려 볼지 제안한다.
  function shouldProposeRaise(recent, support) {
    if (support === 'high') return false;
    const r = (recent || []).slice(-2);
    return r.length === 2 && r.every(x => (x && typeof x.v === 'number' ? x.v : x) < 35);
  }

  Object.assign(CS, {
    STUCK_MODES, DEFAULT_STUCK_MODE, resolveStuckMode, TASK_STEPS, TALK_STEPS, STEP_LABEL,
    isStuck, hintTop, nextHint, hintInstr, signalFromAttempt, shouldProposeRaise
  });
})(typeof window !== 'undefined' ? window : globalThis);

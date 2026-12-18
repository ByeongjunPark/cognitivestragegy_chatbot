/* 'AI와 할 일 나누기' 슬라이더의 뜻 — 한 곳의 정의(일 × 구간 표). 2026-12 사용자 요청:
   "슬라이더는 살리되 정말 의미 있게", "겉으로만 말고 실제로 원리가 구동되게".

   이전 문제(진단): 막대는 0~100(11칸)인데 실행에는 50 기준 둘로만 썼다. 60과 90이 같았고,
   기본값 50('반반')은 실제로 AI 몫이라 '같이 하기'가 없었다.

   지금: 막대 위치(AI 몫 0~100)를 다섯 구간으로 나누고, 일마다 구간별로 'AI가 하는 일 / 내가 하는 일'을 TASK_SHARE 표 하나에 적었다.
   이 표 하나에서 ① 막대 옆 설명 ② AI 지시문 ③ '대신 해 버렸는지' 검사 기준과 다시 쓰기 지시
   ④ 시작 도움 크기(→ 힌트 사다리 맨 위 칸)와 '먼저 해 보기' ⑤ 돌아보기의 계획-실제 비교가 모두 나온다.
   그래서 화면 설명과 실제 AI 행동이 어긋날 수 없다(tests/share-levels.test.mjs가 확인).
   근거: 원리5(과업 분담을 명확히, 슬라이더로 조절), 원리1·Table 12(정한 분담이 시작 도움 크기와 풀이 공개 시점에 반영),
   원리2(AI가 해 줘도 받아들일지는 학습자가 판단), 원리11(누가 이끌었는지 돌아보기). */
(function (root) {
  const CS = root.CS = root.CS || {};

  // 구간: v = AI 몫(0~100). 화면 막대는 오른쪽으로 밀수록 '내 몫'이 커진다(막대 값 = 100 - v).
  // rule = 구간 공통 규칙(지시문 끝에 붙는다), guard = 검사 종류(noDo: 대신 하면 위반, noFinish: 끝까지 완성하면 위반)
  const SHARE_LEVELS = [
    { k: 'me',       max: 10,  name: '내가 해요',      guard: 'noDo',
      rule: '이 일의 답·문장·순서를 한 글자도 대신 쓰지 마라. 묻거나, 학습자가 한 것을 확인하는 말만 하라.' },
    { k: 'me_hint',  max: 30,  name: '내가 먼저 해요', guard: 'noDo',
      rule: '학습자가 시도하기 전에는 먼저 나서지 마라. 막혔다고 하면 첫걸음 힌트 하나만 주고, 결과물을 대신 완성하지 마라.' },
    { k: 'together', max: 60,  name: '같이 해요',      guard: 'noFinish',
      rule: '앞부분만 보여 주고 나머지는 학습자에게 넘겨라. 끝까지 완성하지 마라.' },
    { k: 'ai_draft', max: 80,  name: 'AI가 먼저 해요', guard: null,
      rule: '짧게 먼저 보여 준 뒤, 학습자가 고치거나 보탤 곳을 하나 고르게 하라.' },
    { k: 'ai',       max: 100, name: 'AI가 해요',      guard: null,
      rule: '해 주되, 맞는지·받아들일지는 학습자가 판단하도록 확인을 부탁하라(원리2).' }
  ];

  // 일 × 구간 표(한 곳의 정의). ai = AI가 하는 일, me = 내가 하는 일. 초등도 읽을 수 있는 쉬운 말로 쓴다.
  const TASK_SHARE = {
    define_problem: {
      me:       { ai: '무엇을 알아내고 싶은지 물어봐요', me: '문제를 내 말로 정해요' },
      me_hint:  { ai: '막히면 생각할 거리 하나만 줘요', me: '문제를 먼저 정해 봐요' },
      together: { ai: '문제의 주제만 정해 줘요', me: '무엇을 알아낼지 이어서 정해요' },
      ai_draft: { ai: '문제를 한 문장으로 먼저 써 줘요', me: '내 말로 고쳐요' },
      ai:       { ai: '문제를 정해 줘요', me: '이 문제가 맞는지 확인해요' }
    },
    explain_result: {
      me:       { ai: '"왜 그렇게 했어?" 하고 물어요', me: '내 말로 다 설명해요' },
      me_hint:  { ai: '막히면 무엇부터 말할지 하나만 알려 줘요', me: '먼저 설명해 봐요' },
      together: { ai: '설명의 첫 문장만 보여 줘요', me: '나머지 설명을 이어서 해요' },
      ai_draft: { ai: '짧은 설명을 먼저 보여 줘요', me: '틀린 곳을 고치거나 보태요' },
      ai:       { ai: '설명해 줘요', me: '내 것과 맞는지 확인해요' }
    },
    summarize_key: {
      me:       { ai: '핵심이 뭔지 물어요', me: '핵심을 골라 요약해요' },
      me_hint:  { ai: '막히면 중요한 낱말 하나만 알려 줘요', me: '먼저 요약해 봐요' },
      together: { ai: '핵심 하나만 보여 줘요', me: '나머지 핵심을 찾아요' },
      ai_draft: { ai: '요약을 먼저 보여 줘요', me: '빠진 것을 보태거나 고쳐요' },
      ai:       { ai: '요약해 줘요', me: '중요한 게 빠졌는지 확인해요' }
    },
    draft_first: {
      me:       { ai: '무엇을 쓸지 물어만 봐요', me: '초안을 다 써요' },
      me_hint:  { ai: '막히면 첫 문장 힌트만 줘요', me: '초안을 먼저 써요' },
      together: { ai: '첫 문장만 써 줘요', me: '나머지 초안을 써요' },
      ai_draft: { ai: '짧은 초안을 먼저 써 줘요', me: '내 생각으로 고쳐 써요' },
      ai:       { ai: '초안을 써 줘요', me: '읽고 고칠 곳을 찾아요' }
    },
    structure_complex: {
      me:       { ai: '"먼저 뭘 해야 할까?" 하고 물어요', me: '풀이 순서를 다 짜요' },
      me_hint:  { ai: '막히면 첫 단계 힌트만 줘요', me: '순서를 먼저 짜 봐요' },
      together: { ai: '첫 단계만 알려 줘요', me: '다음 단계를 이어서 짜요' },
      ai_draft: { ai: '풀이 순서를 먼저 보여 줘요', me: '순서를 고치거나 바꿔요' },
      ai:       { ai: '풀이 순서를 짜 줘요', me: '그 순서대로 풀어요' }
    }
  };
  // 표에 없는 일(나중에 추가될 일)을 위한 기본 문구
  const GENERIC = {
    me: { ai: '물어보기만 해요', me: '다 해요' },
    me_hint: { ai: '막히면 힌트 하나만 줘요', me: '먼저 해 봐요' },
    together: { ai: '앞부분만 해 줘요', me: '나머지를 해요' },
    ai_draft: { ai: '먼저 해서 보여 줘요', me: '고치거나 보태요' },
    ai: { ai: '해 줘요', me: '맞는지 확인해요' }
  };

  const clamp = v => Math.max(0, Math.min(100, Math.round((Number(v) || 0) / 10) * 10));
  function shareLevelOf(v) { const x = clamp(v); return SHARE_LEVELS.find(L => x <= L.max); }
  const short = l => String(l).replace(/^[^\p{L}\p{N}]+\s/u, '');
  const movableOf = blocks => (blocks || []).filter(b => !b.fixed);
  const valOf = (b, values) => values && values[b.id] != null ? values[b.id] : b.def;
  // 한 일의 지금 구간과 'AI가 하는 일 / 내가 하는 일'
  function taskShare(id, v) {
    const L = shareLevelOf(v);
    const row = (TASK_SHARE[id] || GENERIC)[L.k] || GENERIC[L.k];
    return { level: L.k, name: L.name, guard: L.guard, rule: L.rule, ai: row.ai, me: row.me };
  }
  // 막대 옆 한 줄(화면). 지시문과 같은 ai/me 문구를 그대로 쓴다.
  function shareLine(id, v) { const s = taskShare(id, v); return `🤖 AI는 ${s.ai} · 🙋 나는 ${s.me}`; }
  function sharesByLevel(blocks, values) {
    const out = {}; SHARE_LEVELS.forEach(L => { out[L.k] = []; });
    movableOf(blocks).forEach(b => out[shareLevelOf(valOf(b, values)).k].push(short(b.label)));
    return out;
  }
  // AI 지시문: 일마다 [구간] AI가 할 일 / 학습자가 할 일 / 구간 규칙. 화면 문구와 같은 표에서 나온다.
  function sharePrompt(blocks, values) {
    return movableOf(blocks).map(b => {
      const s = taskShare(b.id, valOf(b, values));
      return `"${short(b.label)}" [${s.name}] AI가 할 일: ${s.ai}. 학습자가 할 일: ${s.me}. ${s.rule}`;
    }).join('\n');
  }
  // '대신 해 버렸는지' 검사 기준: 내 몫(me·me_hint)은 대신 하면 위반, 같이(together)는 끝까지 완성하면 위반
  function shareGuard(blocks, values) {
    const noDo = [], noFinish = [];
    movableOf(blocks).forEach(b => {
      const s = taskShare(b.id, valOf(b, values));
      if (s.guard === 'noDo') noDo.push({ task: short(b.label), ai: s.ai, me: s.me });
      if (s.guard === 'noFinish') noFinish.push({ task: short(b.label), ai: s.ai, me: s.me });
    });
    return { noDo, noFinish };
  }
  // 검사 지시문(판정 모델에게). 같은 표의 ai/me 문구로 무엇이 위반인지 알려 준다.
  function roleJudgePrompt(guard, meAlways, text) {
    const nd = guard.noDo.map(g => `${g.task}(학습자: ${g.me})`).concat((meAlways || []).map(t => `${t}(학습자가 항상 함)`));
    const nf = guard.noFinish.map(g => `${g.task}(AI는 ${g.ai}까지만, 학습자: ${g.me})`);
    return `학습자가 직접 하기로 정한 일(AI가 대신 하면 위반): ${nd.join(', ') || '(없음)'}\n`
      + `같이 하기로 한 일(AI가 정해진 앞부분을 넘어 끝까지 완성하면 위반): ${nf.join(', ') || '(없음)'}\n`
      + `AI가 학습자에게 한 말: "${String(text || '').slice(0, 700)}"\n`
      + 'AI가 위 기준을 어겼는지 판단해라. 묻기, 무엇을 하면 되는지 안내하기, 첫걸음 힌트 하나, 같이 하기로 한 일의 정해진 앞부분만 보여 주기는 위반이 아니다.\n'
      + '{"violated":false,"task":"위반했다면 그 일 이름"}';
  }
  // 위반 시 다시 쓰기 지시: 그 일의 구간에 맞춰 '어디까지만' 할지 구체적으로
  function roleRewriteInstr(guard, task) {
    const hit = guard.noDo.find(g => g.task === task) || guard.noFinish.find(g => g.task === task);
    if (!hit) return `(역할 분담 위반: 학습자가 맡기로 한 "${task}"을(를) 네가 대신 했다. 대신 하지 말고, 학습자가 직접 하도록 첫걸음만 안내하는 말로 다시 써라.)`;
    const fin = guard.noFinish.includes(hit);
    return fin
      ? `(역할 분담 위반: "${hit.task}"은(는) 같이 하기로 했다. 너는 ${hit.ai}까지만 하고, 나머지는 학습자가 ${hit.me}. 완성한 부분을 지우고 그 앞부분만 남겨 다시 써라.)`
      : `(역할 분담 위반: "${hit.task}"은(는) 학습자 몫이다. 학습자가 ${hit.me}. 너는 ${hit.ai}. 대신 한 내용을 지우고 그렇게만 다시 써라.)`;
  }
  // 출력 단계 강제: 검사 → 위반이면 구간에 맞춘 지시로 다시 쓰기 → 다시 검사. judge/rewrite는 주입(실제는 solar-pro4 호출).
  async function enforceShare({ text, blocks, values, meAlways = [], judge, rewrite }) {
    const guard = shareGuard(blocks, values);
    const out = { text, checked: false, violated: false, fixed: false, task: '', instr: '' };
    if ((!guard.noDo.length && !guard.noFinish.length && !meAlways.length) || String(text || '').length < 40) return out;
    let r; try { r = await judge(roleJudgePrompt(guard, meAlways, text)); } catch (e) { return out; }
    out.checked = true;
    if (!r || r.violated !== true) return out;
    out.violated = true; out.task = String(r.task || '').slice(0, 40);
    out.instr = roleRewriteInstr(guard, out.task);
    try {
      const t2 = await rewrite(out.instr);
      const r2 = await judge(roleJudgePrompt(guard, meAlways, t2));
      if (!r2 || r2.violated !== true) { out.text = t2; out.fixed = true; }
    } catch (e) { /* 다시 쓰기 실패 시 원래 응답을 두고 위반 기록만 남긴다 */ }
    return out;
  }
  function avgShare(blocks, values) {
    const vs = movableOf(blocks).map(b => clamp(valOf(b, values)));
    return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : 50;
  }
  // 시작 도움 크기(→ 힌트 사다리 맨 위 칸): 평균 AI 몫 ≤30 조금, ≤60 보통, 그 위 많이 (원리1·Table 12)
  function supportFromShares(blocks, values) {
    const a = avgShare(blocks, values);
    return a <= 30 ? 'low' : a <= 60 ? 'mid' : 'high';
  }
  // 풀이를 시도 전에 열지 않는 조건(Table 12): 막대 평균이 '내가 먼저 해요' 구간 이하
  function learnerFirstFromShares(blocks, values) { return avgShare(blocks, values) <= 30; }
  // 원리11: 처음 정한 '내 몫'과 돌아보기에서 학습자가 표시한 '내가 이끈 말'의 비율을 나란히
  function planVsActual(blocks, values, tags) {
    const planMe = Math.round(100 - avgShare(blocks, values));
    const self = tags ? tags.self || 0 : 0, ai = tags ? tags.ai || 0 : 0, n = self + ai;
    if (!n) return { planMe, actualMe: null, tagged: 0, verdict: null };
    const actualMe = Math.round(self / n * 100);
    const d = actualMe - planMe;
    const verdict = Math.abs(d) <= 15 ? 'match' : d > 0 ? 'more_me' : 'more_ai';
    return { planMe, actualMe, tagged: n, verdict };
  }
  function planVsActualText(r, elem) {
    if (!r || r.actualMe == null) return '';
    const word = p => p >= 70 ? '거의 내가' : p >= 55 ? '내가 더 많이' : p > 40 ? '나와 AI가 반반' : p > 25 ? 'AI가 더 많이' : '거의 AI가';
    const head = elem ? `처음엔 "${word(r.planMe)}" 하기로 했고, 실제로는 "${word(r.actualMe)}" 이끌었어요.`
      : `처음 정한 내 몫 ${r.planMe}% · 실제로 내가 이끈 말 ${r.actualMe}%`;
    const tail = r.verdict === 'match' ? '정한 대로 했어요.'
      : r.verdict === 'more_me' ? '정한 것보다 내가 더 이끌었어요. 다음엔 내 몫을 더 늘려 봐도 좋아요.'
      : '정한 것보다 AI에게 더 맡겼어요. 어느 때 AI에게 맡겼는지 돌아봐요.';
    return `${head} ${tail}`;
  }

  Object.assign(CS, { SHARE_LEVELS, TASK_SHARE, shareLevelOf, taskShare, shareLine, sharesByLevel, sharePrompt, shareGuard,
    roleJudgePrompt, roleRewriteInstr, enforceShare, avgShare, supportFromShares, learnerFirstFromShares, planVsActual, planVsActualText });
})(typeof window !== 'undefined' ? window : globalThis);

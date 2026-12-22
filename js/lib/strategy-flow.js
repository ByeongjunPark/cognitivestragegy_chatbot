/* 인지전략 탭 흐름 — 순수 함수 모음 (2026-12, 사용자 요청 "인지전략 선택 탭 흐름 정비")
   논문 흐름(원리8·9): 방법과 까닭 고르기 → 방법 안내 → 그 방법으로 과업 → AI 피드백·점검 → 학습자가 다음을 고름
   (계속·다음 과업·다른 방법·마치기). 예전에는 까닭 다음에 '발문(ask)' 한 턴이 끼어 학생이 답해도 그 답이
   쓰이지 않았고, 모델이 앞 질문("그 방법을 고른 까닭이 뭐예요?")을 그대로 되풀이한 말풍선 아래에 과업 카드가 붙었다. */
(function (root) {
  const CS = root.CS = root.CS || {};

  // 원리1(지원 구체성의 적응적 감소)·원리8: 고른 방법을 보여 주되, 도움이 줄수록 안내도 짧아진다.
  // support: 'high' | 'mid' | 'low', band: 'lo' | 'mid' | 'hi' | 'hs' (초3~4 / 초5~6 / 중 / 고1)
  function strategyGuide(strat, opts) {
    if (!strat) return null;
    const o = opts || {};
    const support = o.support || 'mid';
    const elem = o.band === 'lo' || o.band === 'mid';
    const tips = (strat.tips || []).filter(Boolean);
    let n = support === 'high' ? 3 : support === 'mid' ? 2 : 0;
    if (elem && n > 2) n = 2; // 초등은 두 걸음까지만 보여 준다(분량 규칙)
    return {
      id: strat.id,
      title: `${strat.emoji ? strat.emoji + ' ' : ''}${strat.label}`,
      desc: String(strat.desc || ''),
      steps: tips.slice(0, n),
      faded: n === 0
    };
  }

  // 원리9(점검 결과에 근거한 조정)·원리2(다음 단계는 학습자가 고름): 피드백 뒤에 고를 수 있는 길과 추천 하나.
  // ev: 마지막 진단 {level 0|1|2, strategyUsed}, tries: 이 과업 시도 수, rounds: 이 방법으로 낸 과업 수,
  // nextLabel: 아직 안 해 본 다른 방법 이름(없으면 null)
  function decisionOptions(input) {
    const i = input || {};
    const ev = i.ev || null;
    const level = ev ? ev.level : null;
    const used = ev ? ev.strategyUsed !== false : true;
    const tries = i.tries || 0;
    const rounds = i.rounds || 0;
    const opts = [];
    opts.push({ k: 'retry', label: '고쳐서 다시 해 볼래요' });
    opts.push({ k: 'next_task', label: '같은 방법으로 하나 더' });
    if (i.nextLabel) opts.push({ k: 'next_strat', label: `${i.nextLabel}(으)로 해 볼래요` });
    opts.push({ k: 'change', label: '방법 바꾸기' });
    opts.push({ k: 'finish', label: '이제 마칠래요' });
    let rec, why;
    if (level === 2 && used) {
      if (rounds >= 2) { rec = i.nextLabel ? 'next_strat' : 'finish'; why = '이 방법으로 두 번 해냈어요.'; }
      else { rec = 'next_task'; why = '이 방법을 잘 썼어요. 한 번 더 해 보면 확실해져요.'; }
    } else if (level === 2 && !used) {
      rec = 'retry'; why = '답은 맞았는데 고른 방법은 아직 안 썼어요.';
    } else if (level === 1) {
      rec = 'retry'; why = '고칠 점 하나만 고치면 돼요.';
    } else if (level === 0 && tries >= 2) {
      rec = 'change'; why = '두 번 해도 막혔어요. 다른 방법이 맞을 수도 있어요.';
    } else {
      rec = 'retry'; why = '고칠 점을 보고 한 번 더 해 봐요.';
    }
    if (!opts.some(x => x.k === rec)) rec = 'retry';
    return { options: opts, recommend: rec, why };
  }

  // 원리3(과정 기록·시각화): 지금까지 과업 진단을 한 줄로. AI 판단이므로 학습자가 '판단하기'로 다르게 볼 수 있다(원리2·10).
  const LV = ['아직', '일부', '대부분'];
  function growthLine(evals) {
    const es = (evals || []).filter(e => e && typeof e.level === 'number');
    if (!es.length) return '';
    const path = es.slice(-4).map(e => LV[e.level]).join(' → ');
    const used = es.filter(e => e.strategyUsed !== false).length;
    return `내 답: ${path} · 고른 방법을 쓴 답 ${used}/${es.length}번`;
  }

  // 같은 질문·같은 말 되풀이 막기: 새 말이 최근 AI 말과 거의 같거나, 이미 한 질문을 다시 하면 true
  function norm(s) { return String(s || '').replace(/[^가-힣A-Za-z0-9]/g, ''); }
  function questionsOf(s) {
    return String(s || '').split(/(?<=[.!?？。])\s*/).map(x => x.trim()).filter(x => /[?？]$/.test(x)).map(norm).filter(x => x.length >= 6);
  }
  function bigrams(s) { const a = []; for (let k = 0; k < s.length - 1; k++) a.push(s.slice(k, k + 2)); return a; }
  function overlap(a, b) {
    const A = bigrams(a), B = new Set(bigrams(b));
    if (!A.length || !B.size) return 0;
    return A.filter(x => B.has(x)).length / A.length;
  }
  function repeatsEarlier(text, prevTexts) {
    const t = norm(text);
    if (t.length < 6) return false;
    const prev = (prevTexts || []).filter(Boolean);
    for (const p of prev) {
      const pn = norm(p);
      if (pn && (pn === t || (t.length >= 12 && overlap(t, pn) >= 0.8))) return true;
    }
    const qs = questionsOf(text);
    if (!qs.length) return false;
    const prevQs = prev.flatMap(questionsOf);
    return qs.some(q => prevQs.some(pq => q.includes(pq) || pq.includes(q) || overlap(q, pq) >= 0.8));
  }

  // 원리1(적응적 지원 감소)의 세 근거: ① 인지전략 선택의 적절성 ② 자기설명의 적절성 ③ 학습 이력에 근거한 교과 이해.
  // subject: 교과 이해 신호 0~100(과업 진단 + 받은 힌트, ladder.js signalFromAttempt)
  // fit: 고른 방법 × 내용 성격 적합도 0/1/2(모르면 null), used: 이번 답에 그 방법을 실제로 썼는지
  // selfExplain: 자기 말로 이유·과정을 설명했는지 0/1/2(모르면 null)
  function fadeSignal(x) {
    const i = x || {};
    const subject = Math.max(0, Math.min(100, Number(i.subject) || 0));
    const strategy = i.used === false ? 0 : (typeof i.fit === 'number' ? Math.max(0, Math.min(2, i.fit)) * 50 : null);
    const explain = typeof i.selfExplain === 'number' ? Math.max(0, Math.min(2, i.selfExplain)) * 50 : null;
    const vals = [subject, strategy, explain].filter(v => v !== null);
    return { v: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), bases: { subject, strategy, explain } };
  }
  // 최근 신호로 도움을 줄이자고 제안할지. 'lower'만 돌려준다(늘리기는 ladder.js shouldProposeRaise).
  // 조건: 최근 2개 평균이 기준 이상, 둘 다 50 이상, 마지막 신호의 세 근거가 하나도 50 미만이 아님,
  // 학습자가 스스로 '잘 모르겠다'(자기평가 2점 이하)고 하지 않았음(원리2: 자기 이해 판단은 학습자 몫).
  function fadeDecision(recent, opts) {
    const o = opts || {};
    const r = (recent || []).slice(-2);
    if (r.length < 2 || o.support === 'low') return null;
    if (typeof o.selfRate === 'number' && o.selfRate <= 2) return null;
    const avg = r.reduce((a, x) => a + x.v, 0) / r.length;
    if (avg < (o.threshold || 60) || !r.every(x => x.v >= 50)) return null;
    const b = r[r.length - 1].bases;
    if (b && Object.values(b).some(v => v !== null && v < 50)) return null;
    return 'lower';
  }

  // (2026-12 실제 검증) 사전 확인 문제 [다 적었어요]가 꺼져 있는 까닭을 정확히 말한다. 답은 다 썼는데 "맞을 것 같아요?"를
  // 안 고른 경우에도 예전 안내는 "아직 안 한 문항: — "처럼 비어 보여 학생이 왜 못 내는지 알 수 없었다.
  // 원리7 이해 점검은 채점 전에 고른 느낌과 결과를 비교하므로, 느낌 고르기도 빠뜨리면 안 된다.
  function quizGateHint(items) {
    const list = items || [];
    const noAns = [], noConf = [];
    list.forEach((it, i) => {
      if (!String((it && it.a) || '').trim()) noAns.push(i + 1 + '번');
      else if (!it || it.conf == null) noConf.push(i + 1 + '번');
    });
    const parts = [];
    if (noAns.length) parts.push(`아직 답을 안 쓴 문항: ${noAns.join(', ')} (모르면 "모르겠어요"라고 써도 돼요)`);
    if (noConf.length) parts.push(`"맞을 것 같아요?"를 안 고른 문항: ${noConf.join(', ')}`);
    return parts.join(' · ');
  }

  CS.quizGateHint = quizGateHint;
  // 과업이 화면에 없는 글·자료를 가리키는지(큰따옴표로 글을 직접 넣었으면 괜찮다).
  function refersMissingText(task) {
    const t = String(task || '');
    if (/["“][^"”]{20,}["”]/.test(t)) return false;
    return /(오늘\s*읽은|위\s*글|위의\s*글|앞의\s*글|앞\s*글|읽은\s*글|교과서\s*\d+\s*쪽|위\s*그림|앞의\s*그림)/.test(t);
  }

  CS.refersMissingText = refersMissingText;
  // (2026-12 실제 solar-pro4 검증) 과업을 건네는 턴이 "그 까닭을 말해 줘서 고마워요. 그럼 이제 다른 방법으로 해 볼게요."로 끝나,
  // 성공 기준 카드만 있고 무엇을 하라는지(과업 문장)가 화면에 없었다. AI 말에 과업이 실제로 들어 있는지 본다.
  function taskStated(text, task) {
    const toks = s => [...new Set(String(s || '').replace(/[^가-힣A-Za-z0-9\s]/g, ' ').split(/\s+/).map(w => w.replace(/(을|를|이|가|은|는|에|에서|으로|로|와|과|의|도|만|요)$/, '')).filter(w => w.length >= 2))];
    const want = toks(task);
    if (!want.length) return true;
    const have = new Set(toks(text));
    const hit = want.filter(w => [...have].some(h => h.startsWith(w) || w.startsWith(h))).length;
    return hit / want.length >= 0.4;
  }

  CS.taskStated = taskStated;
  // (2026-12 실제 solar-pro4 검증) 첫 과업 앞 '핵심 설명' 턴이 설명 없이 "그 까닭을 말해 줘서 고마워요. 그럼 이제 … 첫 걸음을 해 볼게요."로
  // 끝난 일이 있었다. 그 뒤 '다 읽었나요? 가리고 떠올려 쓰기' 카드가 떠서, 떠올릴 내용이 없는데 떠올리라는 흐름이 됐다.
  // 설명 턴이 실제로 설명을 담았는지(예시가 있고, 감사·예고 말만이 아닌지) 본다.
  function studyLooksOk(text) {
    const t = String(text || '').trim();
    if (!/(예를 들어|예를 들면|예컨대)/.test(t)) return false;
    const sents = t.split(/(?<=[.!?。？！])\s+/).filter(x => x.trim());
    const filler = /(고마워요|고맙습니다|좋아요|해 볼게요|해 봐요|시작해 볼까요|첫 걸음|첫걸음)/;
    const body = sents.filter(x => !filler.test(x));
    return body.length >= 2 && body.join(' ').replace(/\s/g, '').length >= 30;
  }

  CS.studyLooksOk = studyLooksOk;
  CS.fadeSignal = fadeSignal;
  CS.fadeDecision = fadeDecision;
  CS.strategyGuide = strategyGuide;
  CS.decisionOptions = decisionOptions;
  CS.growthLine = growthLine;
  CS.repeatsEarlier = repeatsEarlier;

  /* 방법을 실제로 썼는지 진단할 때 판단 근거(원리9 점검).
     실제 검증: 중1 수학에서 "우리 반 신발 치수 조사"로 예를 들어 답했는데, 진단이 방법 이름만 받아
     "고른 방법은 아직 안 썼어요"로 판정했다. 방법마다 답에서 보이는 근거를 함께 준다. */
  const STRAT_EVIDENCE = {
    rehearsal: '자료를 보지 않고 핵심 낱말·뜻·규칙을 자기 기억으로 떠올려 적었다',
    elaboration: '생활 속 예, 자기 경험, 전에 배운 것과 이어 든 예가 하나라도 들어 있다',
    organization: '표·목록·구분·순서·묶음으로 내용을 짜임새 있게 나누어 정리했다',
    critical: '어떤 주장이나 답이 맞는지 근거를 따지거나, 반대되는 예·다른 생각을 들었다',
    monitoring: '스스로 맞는지 확인하거나, 아는 것과 헷갈리는 것을 나누어 짚었다'
  };
  CS.strategyEvidence = id => STRAT_EVIDENCE[id] || '';
  // 오류 찾기 문항("틀린 부분을 찾아 고치시오")인지. 실제 검증: 중2 과학에서 맞는 설명
  // ("따뜻한 물은 내려가고 차가운 물은 올라가 같아진다")을 두고 틀린 곳을 찾으라는 문항이 나왔다.
  CS.isErrorFindItem = q => /(틀린|잘못된|어긋난)\s*(부분|곳|점|단계|말)|오류를?\s*찾|바르게\s*고치/.test(String(q || ''));
  // 과업의 결과물 모양에 맞는 정리 도구를 고른다. 실제 검증(중2 과학): 과업은 "칸을 이어서 써 봐요"(표)인데
  // 저절로 펼친 도구는 답 문장이 다 적힌 순서 사슬이라, 학생은 쓰지 않고 순서만 눌렀다.
  CS.pickStructFor = (structs, spec) => {
    const list = Array.isArray(structs) ? structs : [];
    if (!list.length) return null;
    const t = String((spec && spec.form) || '') + ' ' + String((spec && spec.task) || '');
    const want = /마인드맵|가지/.test(t) ? 'mindmap' : /표|칸/.test(t) ? 'table' : /비교|나란히/.test(t) ? 'compare' : /순서|단계|흐름|사슬|차례/.test(t) ? 'chain' : null;
    return (want && list.find(x => x.type === want)) || list[0];
  };
  // 문항이 배울 내용이 아니라 교육과정 문서 자체를 묻는지. 실제 검증(고1 통합사회):
  // "2022 개정 교육과정에서 '…○○ 기준'을 비교하는 성취기준의 ○○에 들어갈 말은?"
  CS.asksAboutCurriculumDoc = q => /(교육과정|성취\s*기준|학습\s*목표|오늘\s*목표)/.test(String(q || ''));
  // 고른 방법이 과업에 드러나도록, 방법마다 꼭 있어야 할 성공 기준 하나를 채운다(원리8).
  // 실제 검증(고1 통합사회, 내가 아는지 확인하기): 과업이 "B 지역의 기준을 한 문장으로 설명"뿐이라
  // 아는 것과 헷갈리는 것을 가려 보는 '확인하기' 행동이 과업에 없었다.
  const STRAT_MUST = {
    monitoring: { re: /헷갈|확실|모르는|자신\s*있/, add: '확실한 부분과 헷갈리는 부분을 나누어 표시했다', task: ' 쓴 뒤 확실한 부분과 헷갈리는 부분을 나누어 표시해 봐요.' },
    elaboration: { re: /예|경험|생활|비유/, add: '내 경험이나 생활 속 예를 하나 들었다', task: '' },
    critical: { re: /근거|따져|반례|다른\s*(관점|생각)|맞는지/, add: '따져 볼 점(근거·예외·다른 생각)을 하나 찾았다', task: '' }
  };
  CS.ensureStrategyCriterion = (spec, stratId) => {
    const m = STRAT_MUST[stratId]; if (!m || !spec) return spec;
    const crit = (spec.criteria || []).map(String);
    if (crit.some(c => m.re.test(c))) return spec;
    const out = Object.assign({}, spec, { criteria: crit.slice(0, 3).concat([m.add]) });
    if (m.task && !m.re.test(String(spec.task || ''))) out.task = String(spec.task || '').trim() + m.task;
    return out;
  };
  // 학생에게 보이는 문장의 목적격 조사: 받침 있으면 을, 없으면 를("을(를)"을 학생 화면에 그대로 쓰지 않게)
  CS.eulReul = w => { const t = String(w || '').trim(); const c = t.charCodeAt(t.length - 1); if (!(c >= 0xAC00 && c <= 0xD7A3)) return '을(를)'; return (c - 0xAC00) % 28 ? '을' : '를'; };
})(typeof window !== 'undefined' ? window : globalThis);

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { CS, ROOT } from './_load.mjs';

// 인지전략 탭 흐름(2026-12 정비): 방법과 까닭 → 방법 안내 → 과업 → 진단·피드백 → 학습자가 다음 길 고르기 (원리8·9·2·1·3)
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const between = (a, b) => { const i = HTML.indexOf(a); assert.ok(i >= 0, a); const j = HTML.indexOf(b, i); assert.ok(j > i, b); return HTML.slice(i, j); };
const STRATS_SRC = between('const STRATS = [', '\n];') + '\n];';
const FLOW_SRC = between('async function startStrategy(strat, lead){', 'async function checkWithEvaluation(');

// index.html의 실제 흐름 함수를 그대로 꺼내 가짜 화면·가짜 AI로 돌린다
function harness(opts) {
  const o = opts || {};
  const log = [];
  const ctx = {
    CS, console,
    session: { turns: [], strategies: o.strategies || ['elaboration'], support: o.support || 'mid', ctx: { grade: o.grade || '초등학교 5학년' }, tasks: [], studied: o.studied !== false },
    effSupport: () => o.support || 'mid',
    flag() {},
    ai(instr, kind, so, opts) { ctx.session.turns.push({ role: 'ai', text: o.aiText || '기후는 오랫동안 나타나는 날씨의 평균이에요. 사람이 석탄과 석유를 많이 쓰면 공기가 더 따뜻해져요. 예를 들어 여름이 점점 더 더워지는 것이 그 모습이에요.', instr }); log.push('ai:' + (opts && opts.noQuestion ? 'explain' : (kind || ''))); return Promise.resolve(); },
    strategyPickMode: 'initial', pendingStrategyPick: [], busy: false,
    uid: (() => { let n = 0; return () => 'id' + (++n); })(),
    esc: s => String(s), $: () => null,
    renderStream() {}, renderCycleStrip() {},
    pushNote(text) { ctx.session.turns.push({ role: 'note', text }); log.push('note'); },
    pushAi(text, kind) { ctx.session.turns.push({ role: 'ai', text, kind }); log.push('ai:' + (kind || '')); },
    issueTask(strat, lead) {
      const spec = { id: ctx.uid(), stratId: strat.id, task: '과업 ' + strat.id, evals: [] };
      ctx.session.currentTask = spec; ctx.session.tasks.push(spec);
      ctx.session.turns.push({ role: 'ai', text: spec.task, taskId: spec.id, lead });
      log.push('task:' + strat.id);
      return Promise.resolve();
    }
  };
  vm.createContext(ctx);
  vm.runInContext(STRATS_SRC + `
    function activeStrats(){ return STRATS.filter(x => (session.strategies||[]).includes(x.id)); }
    function currentApplyStrat(){ const list = activeStrats(); if(!list.length) return null; const done = session.stratDone || {}; return list.find(s => !done[s.id]) || list[0]; }
  ` + FLOW_SRC + ';this.api={startStrategy,startRecallTask,pushDecision,onDecision,STRATS,currentApplyStrat};', ctx);
  ctx.session.turns.push = new Proxy(ctx.session.turns.push, {
    apply(fn, arr, args) { args.forEach(t => { if (t.kind) log.push(t.kind); }); return fn.apply(arr, args); }
  });
  return { ctx, log, api: ctx.api };
}
const evalOf = (spec, level, used = true) => { const ev = { level, strategyUsed: used }; spec.evals.push(ev); return ev; };

test('단계 순서: 까닭 → 방법 안내 카드 → 과업 → (시도·진단) → 다음 길 고르기', async () => {
  const { ctx, log, api } = harness();
  await api.startStrategy(api.currentApplyStrat());
  assert.deepEqual(log.slice(0, 2), ['strat-guide', 'task:elaboration']);
  assert.equal(ctx.session.flow, 'attempt');
  const spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 1));
  assert.equal(log[2], 'flow-decide');
  assert.equal(ctx.session.flow, 'decide');
  const card = ctx.session.turns.find(t => t.kind === 'flow-decide');
  assert.equal(card.recommend, 'retry');
  assert.ok(card.growth.includes('일부'));
});

test('과업 말 앞에 질문 턴(예전 발문)이 끼지 않는다: 안내 카드 바로 다음이 과업', async () => {
  const { log, api } = harness();
  await api.startStrategy(api.currentApplyStrat());
  assert.equal(log.indexOf('task:elaboration') - log.indexOf('strat-guide'), 1);
  assert.ok(!log.some(x => x.startsWith('ai:')), 'AI 질문 턴이 없어야 한다');
});

test('다음 길: 하나 더 → 같은 방법 새 과업, 다음 방법 → 그 방법 안내와 과업, 마치기 → 흐름 끝', async () => {
  const { ctx, log, api } = harness({ strategies: ['elaboration', 'monitoring'] });
  await api.startStrategy(api.currentApplyStrat());
  let spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 2));
  let card = ctx.session.turns.filter(t => t.kind === 'flow-decide').pop();
  assert.equal(card.recommend, 'next_task');
  api.onDecision(card.id, 'next_task');
  assert.equal(log.filter(x => x === 'task:elaboration').length, 2);
  spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 2));
  card = ctx.session.turns.filter(t => t.kind === 'flow-decide').pop();
  assert.equal(card.recommend, 'next_strat'); // 두 번 해냈으니 다른 방법을 권함
  api.onDecision(card.id, 'next_strat');
  assert.deepEqual(log.slice(-2), ['strat-guide', 'task:monitoring']);
  assert.equal(ctx.session.stratDone.elaboration, true);
  spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 2));
  card = ctx.session.turns.filter(t => t.kind === 'flow-decide').pop();
  api.onDecision(card.id, 'finish');
  assert.equal(ctx.session.flow, null);
  assert.equal(JSON.stringify(ctx.session.flowLog.map(x => x.choice)), JSON.stringify(['next_task', 'next_strat', 'finish'])); // 원리3: 고른 길 기록
});

test('다시 해 보기는 AI를 부르지 않고, 같은 카드는 두 번 답할 수 없다', async () => {
  const { ctx, log, api } = harness();
  await api.startStrategy(api.currentApplyStrat());
  const spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 0));
  const card = ctx.session.turns.find(t => t.kind === 'flow-decide');
  const before = log.length;
  api.onDecision(card.id, 'retry');
  api.onDecision(card.id, 'next_task');
  assert.deepEqual(log.slice(before), ['note']);
  assert.equal(ctx.session.flow, 'attempt');
});

test('방법 바꾸기는 방법 카드만 띄우고 고르는 건 학습자에게 둔다(원리2·9)', async () => {
  const { ctx, log, api } = harness();
  await api.startStrategy(api.currentApplyStrat());
  const spec = ctx.session.currentTask;
  api.pushDecision(spec, evalOf(spec, 0)); evalOf(spec, 0);
  api.pushDecision(spec, spec.evals[1]);
  const card = ctx.session.turns.filter(t => t.kind === 'flow-decide').pop();
  assert.equal(card.recommend, 'change'); // 두 번 막힘
  api.onDecision(card.id, 'change');
  assert.equal(log[log.length - 1], 'ai:strategy-pick');
  assert.equal(ctx.strategyPickMode, 'change');
});

test('방법 안내는 도움 크기에 따라 짧아진다(원리1), 초등은 두 걸음까지', () => {
  const s = { id: 'x', label: '예시로 연결하기', desc: '설명', tips: ['하나', '둘', '셋'] };
  assert.equal(CS.strategyGuide(s, { support: 'high', band: 'hs' }).steps.length, 3);
  assert.equal(CS.strategyGuide(s, { support: 'high', band: 'lo' }).steps.length, 2);
  assert.equal(CS.strategyGuide(s, { support: 'mid', band: 'hi' }).steps.length, 2);
  const low = CS.strategyGuide(s, { support: 'low', band: 'hs' });
  assert.equal(low.steps.length, 0); assert.equal(low.faded, true); assert.equal(low.desc, '설명');
});

test('추천은 진단과 방법 사용에 근거한다(원리9), 고르는 건 학습자', () => {
  const r = x => CS.decisionOptions(x).recommend;
  assert.equal(r({ ev: { level: 2, strategyUsed: true }, rounds: 1 }), 'next_task');
  assert.equal(r({ ev: { level: 2, strategyUsed: true }, rounds: 2, nextLabel: '표·그림으로 정리하기' }), 'next_strat');
  assert.equal(r({ ev: { level: 2, strategyUsed: true }, rounds: 2 }), 'finish');
  assert.equal(r({ ev: { level: 2, strategyUsed: false }, rounds: 2 }), 'retry'); // 답은 맞아도 방법을 안 썼으면
  assert.equal(r({ ev: { level: 1 }, rounds: 1 }), 'retry');
  assert.equal(r({ ev: { level: 0 }, tries: 2 }), 'change');
  const d = CS.decisionOptions({ ev: { level: 1 } });
  assert.ok(d.options.length >= 4 && d.options.some(o => o.k === 'finish'));
});

test('성장 한 줄: 최근 진단 흐름과 방법을 쓴 횟수', () => {
  assert.equal(CS.growthLine([]), '');
  assert.equal(CS.growthLine([{ level: 0, strategyUsed: false }, { level: 1 }, { level: 2 }]), '내 답: 아직 → 일부 → 대부분 · 고른 방법을 쓴 답 2/3번');
});

test('같은 질문 되풀이 감지: 화면 사례("그 방법을 고른 까닭이 뭐예요?" 반복)', () => {
  const prev = ['네, 예시로 연결하기를 골랐어요. 그 방법을 고른 까닭이 뭐예요? 아래에서 고르거나 직접 써 주세요.'];
  assert.equal(CS.repeatsEarlier('네, 예시로 연결하기를 골랐어요. 그 방법을 고른 까닭이 뭐예요?', prev), true);
  assert.equal(CS.repeatsEarlier('그런데 그 방법을 고른 까닭이 뭐예요?', prev), true);
  assert.equal(CS.repeatsEarlier('분수를 나눗셈으로 바꾸는 예를 내 경험에서 하나 만들어 봐요.', prev), false);
  assert.equal(CS.repeatsEarlier('네.', prev), false);
});

test('index.html 연결: 까닭 질문은 한 번, 까닭 뒤엔 발문 없이 안내·과업, AI 말 되풀이 막기', () => {
  assert.equal((HTML.match(/suffix:\s*CS\.COPY\.strategyReasonQ/g) || []).length, 1); // 까닭 질문을 붙이는 곳은 처음 고를 때 한 곳뿐
  const reason = between("if(session.prepStep==='reason'){", 'const pick = strategyFromText(v);');
  assert.ok(reason.includes('startStrategy(currentApplyStrat())'));
  assert.ok(!/cycleNow\s*=\s*'ask'/.test(reason), '까닭 다음에 발문(ask) 턴이 없어야 한다');
  const change = between('if(session.awaitingChangeReason){', 'if(!delegate && session.phase===');
  assert.ok(change.includes('startStrategy('));
  const flow = between('if(inFlow){', 'session.cycleIdx = ((session.cycleIdx||0) + 1) % 4;');
  assert.ok(flow.indexOf('checkWithEvaluation') >= 0 && flow.indexOf('checkWithEvaluation') < flow.indexOf('pushDecision'));
  const aiFn = between('async function ai(instruction, kind, structOffer, opts){', 'const clean = raw =>');
  assert.ok(aiFn.includes('CS.repeatsEarlier(text, prevAi)') && aiFn.includes('opts.repeatFallback'));
  assert.ok(between('async function issueTask(', 'function preJudgeAttempt').includes('repeatFallback: CS.COPY.taskFallback(spec.task)'));
  assert.ok(HTML.includes("closest('.fd-btn')"));
  assert.ok(HTML.includes('<script src="js/lib/strategy-flow.js"></script>'));
});

test('원리1 세 근거: 교과 이해·전략 선택 적절성·자기설명 적절성으로 신호를 만든다', () => {
  const a = CS.fadeSignal({ subject: 100, fit: 2, used: true, selfExplain: 2 });
  assert.equal(a.v, 100); assert.equal(JSON.stringify(a.bases), JSON.stringify({ subject: 100, strategy: 100, explain: 100 }));
  assert.equal(CS.fadeSignal({ subject: 100, fit: 2, used: false, selfExplain: 2 }).bases.strategy, 0); // 고른 방법을 안 썼으면
  assert.equal(CS.fadeSignal({ subject: 100, fit: 0, used: true, selfExplain: 2 }).bases.strategy, 0);  // 내용에 안 맞는 방법
  assert.equal(CS.fadeSignal({ subject: 100, fit: null, used: true, selfExplain: null }).v, 100);       // 모르는 근거는 빼고 계산
  assert.equal(CS.fadeSignal({ subject: 100, fit: 2, used: true, selfExplain: 0 }).v, 67);
});

test('도움 줄이기 제안: 세 근거가 모두 일부 이상이고, 학생이 스스로 모르겠다고 하지 않았을 때만(원리1·2)', () => {
  const good = CS.fadeSignal({ subject: 100, fit: 2, used: true, selfExplain: 2 });
  const noExplain = CS.fadeSignal({ subject: 100, fit: 2, used: true, selfExplain: 0 });
  const R = (...xs) => xs.map(x => ({ v: x.v, bases: x.bases }));
  assert.equal(CS.fadeDecision(R(good, good), { support: 'high' }), 'lower');
  assert.equal(CS.fadeDecision(R(good, noExplain), { support: 'high' }), null); // 답은 맞았지만 자기설명이 없음
  assert.equal(CS.fadeDecision(R(good, good), { support: 'high', selfRate: 2 }), null); // 자기평가는 동의 조건
  assert.equal(CS.fadeDecision(R(good, good), { support: 'high', selfRate: 4 }), 'lower');
  assert.equal(CS.fadeDecision(R(good, good), { support: 'low' }), null);
  assert.equal(CS.fadeDecision(R(good), { support: 'high' }), null);
});

test('index.html 연결: 진단이 자기설명을 받고, 자기평가는 평균에 섞이지 않는다', () => {
  const evalFn = between('async function evaluateAttempt(', 'function pushUnderstanding(');
  assert.ok(evalFn.includes('selfExplain'));
  assert.ok(between('function onTaskEvaluated(', 'function evalFeedbackInstr(').includes('CS.fadeSignal('));
  assert.ok(between('function pushUnderstanding(', 'function onTaskEvaluated(').includes('CS.fadeDecision('));
  assert.ok(!/pushUnderstanding\(\(t\.score-1\)\*25/.test(HTML), '이해도 체크 점수를 이해 신호 평균에 넣지 않는다');
  assert.ok(HTML.includes('session.selfRate = t.score'));
});

test('첫 과업 앞에 핵심을 짧게 먼저 설명한다(도움 보통·많이), 도움이 조금이면 건너뛴다(원리1)', async () => {
  let h = harness({ studied: false, support: 'mid' });
  await h.api.startStrategy(h.api.currentApplyStrat());
  assert.deepEqual(h.log.slice(0, 3), ['strat-guide', 'ai:explain', 'task:elaboration']);
  h = harness({ studied: false, support: 'low' });
  await h.api.startStrategy(h.api.currentApplyStrat());
  assert.deepEqual(h.log.slice(0, 2), ['strat-guide', 'task:elaboration']);
});

test('안 보고 떠올려 보기: 읽을 내용 → [가리고 떠올려 쓰기] → 과업 순서', async () => {
  const { ctx, log, api } = harness({ studied: false, support: 'low', strategies: ['rehearsal'] });
  await api.startStrategy(api.currentApplyStrat());
  assert.deepEqual(log.slice(0, 3), ['strat-guide', 'ai:explain', 'recall-ready']); // 도움이 조금이어도 떠올릴 내용은 있어야 한다
  assert.equal(ctx.session.flow, 'study');
  assert.ok(!log.some(x => x.startsWith('task:')), '다 읽기 전에는 과업이 나오지 않는다');
  await api.startRecallTask();
  assert.equal(log[log.length - 1], 'task:rehearsal');
  assert.equal(ctx.session.flow, 'attempt');
  assert.ok(ctx.session.turns.find(t => t.kind === 'recall-ready').answered);
});

test('index.html 연결: 떠올리기 중 앞 내용 가리기, 도움 줄, 질문 연속 두 번이면 질문 빼기, 저장 뒤 나의 성장', () => {
  assert.ok(between('async function issueTask(', 'function preJudgeAttempt').includes("spec.recall = { hidden:true"));
  assert.ok(HTML.includes("el.classList.add('recall-hidden')"));
  assert.ok(between('function onTaskEvaluated(', 'function evalFeedbackInstr(').includes('CS.COPY.recallCompare'));
  assert.ok(HTML.includes('id="help-bar"') && HTML.includes("$('#chat-input').value = k==='hint' ? '힌트 주세요' : '답을 알려 주세요'"));
  assert.ok(CS.isStuck('힌트 주세요'), '힌트 단추는 힌트 사다리로 간다');
  assert.ok(between('async function ai(instruction', 'const clean = raw =>').length > 0);
  assert.ok(HTML.includes('noQuestion: !opts.suffix && !passKind && (opts.noQuestion || qStreak2)'));
  assert.ok(HTML.includes("showGrowthTab('prepost')"));
  assert.ok(between('async function generateTaskSpec(', 'async function issueTask(').includes("strat.id==='critical' && !learnerClaimSoFar()"));
});

test('메타인지 점검 절차(원리7·8): 결과를 본 뒤 자신감을 또 묻지 않고, 채점 전 문항별 예측으로 비교한다', () => {
  const calSrc = between('function computeCalibration(){', 'function calibSentence(');
  const ctx = { session: { prior: { diagScore: 50, items: [{ conf: 1 }, { conf: 1 }, { conf: 0 }, { conf: 1 }], score: 5 } } };
  vm.createContext(ctx); vm.runInContext(calSrc + ';this.c=computeCalibration();', ctx);
  assert.equal(ctx.c.confPct, 75); // 결과를 본 뒤 고른 5점(100%)이 아니라 채점 전 예측(4문항 중 3개 "맞을 것 같아요")
  const quiz = between('async function submitActivationQuiz(', 'async function gradeMeta(');
  assert.ok(quiz.includes("preConf ? null : 'prior-pick'") && quiz.includes('enterMetaStage(false)'));
});

test('방법 추천 근거가 말이 되게: 방법 알기 점수로 표·그림 정리를 권하지 않고, 근거 문장과 평소 공부법을 잇는다', () => {
  const w = between('function weakStrat(){', 'const USUAL_TO_STRAT');
  assert.ok(!/scores\.strategy\s*=/.test(w));
  assert.ok(!/strategy:\s*\{ id:'organization'/.test(between('const WEAK_STRAT_HINT = {', '};')));
  const pick = between('function strategyPickHTML(picked){', 'function suggestStrategyCheck');
  assert.ok(pick.includes('점검해 보니 ${esc(weakW.why)}') && pick.includes('평소 내 공부법과 비슷해요'));
});

test('핵심 설명 턴이 설명 없이 감사·예고만 하면 다시 만들고, 그래도 없으면 가리고 떠올리기를 띄우지 않는다(실제 solar-pro4 관찰)', async () => {
  const empty = '그 까닭을 말해 줘서 고마워요. 그럼 이제 안 보고 떠올려 보기 첫 걸음을 해 볼게요.';
  assert.equal(CS.studyLooksOk(empty), false);
  assert.equal(CS.studyLooksOk('기후는 오랫동안 나타나는 날씨의 평균이에요. 사람이 석탄과 석유를 많이 쓰면 공기가 더 따뜻해져요. 예를 들어 여름이 점점 더 더워지는 것이 그 모습이에요.'), true);
  const { ctx, log, api } = harness({ studied: false, support: 'mid', strategies: ['rehearsal'], aiText: empty });
  await api.startStrategy(api.currentApplyStrat());
  assert.equal(log.filter(x => x === 'ai:explain').length, 2, '한 번 더 만든다');
  assert.ok(!log.includes('recall-ready'), '떠올릴 내용이 없으면 가리고 떠올리기 카드를 띄우지 않는다');
  assert.equal(log[log.length - 1], 'task:rehearsal');
  assert.equal(ctx.session.turns.filter(t => t.role === 'ai' && t.text === empty).length, 1, '실패한 첫 말은 지운다');
});

test('사전 확인 문제 안내: 답을 안 쓴 문항과 "맞을 것 같아요?"를 안 고른 문항을 나눠 말한다', () => {
  assert.equal(CS.quizGateHint([{ a: '가뭄', conf: 1 }, { a: '', conf: null }, { a: '모르겠어요', conf: null }]),
    '아직 답을 안 쓴 문항: 2번 (모르면 "모르겠어요"라고 써도 돼요) · "맞을 것 같아요?"를 안 고른 문항: 3번');
  assert.equal(CS.quizGateHint([{ a: '가뭄', conf: 0 }]), '');
});

test('index.html 연결: 사전 확인 "모르겠어요"는 코드로 0점, 교사용 원문 문장은 공부 자료로 안 띄운다', () => {
  assert.ok(between('async function gradeDiagItems(', 'function hidePreKeys(').includes('if(CS.isDontKnow(it.a)){ lv = 0;'));
  assert.ok(HTML.includes('CS.quizGateHint(items)') && HTML.includes('g.textContent = CS.quizGateHint(session.prior.items)'));
});

test('index.html 연결: 이해도 체크가 남아 있으면 다음 길 단추를 잠그고, 범위 판정에 과업 성공 기준·사전 문항 낱말을 넣는다', () => {
  const fd = between('function flowDecideHTML(t){', 'async function checkWithEvaluation(');
  assert.ok(fd.includes('const cpWait = !!session.pendingCheckpoint') && fd.includes("cpWait?'disabled':''"));
  assert.ok(between('function onDecision(id, k){', 'function flowDecideHTML(').includes('session.pendingCheckpoint) return;'));
  assert.ok(CS.COPY.decideAfterCheckpoint);
});

test('index.html 연결: 방법을 바꾸면 새 방법 이름을 지시에 넣고 위쪽 배지를 다시 그린다', () => {
  const cf = between("const cf = e.target.closest('[data-confirm-strategy]');", "session.prepStep = 'reason';");
  assert.ok(cf.includes('새 방법은 "${session.strategyLabel}"이다') && cf.includes('paintPhase();'));
});

test('과업 문장이 AI 말에 들어 있는지 본다(감사·예고만 있으면 과업 문장을 붙임), 따지기 과업은 학생이 쓴 답을 따지게 한다', () => {
  const task = '내가 쓴 "자동차를 많이 타서 가뭄이 생긴다"는 생각이 늘 맞는지, 다르게 볼 수 있는 점을 하나 찾아 써 봐요.';
  assert.equal(CS.taskStated('그 까닭을 말해 줘서 고마워요. 그럼 이제 다른 방법으로 해 볼게요.', task), false);
  assert.equal(CS.taskStated('좋아요. 자동차를 많이 타서 가뭄이 생긴다는 내 생각이 늘 맞는지, 다르게 볼 점을 하나 찾아 써 봐요.', task), true);
  const it = between('async function issueTask(', 'function preJudgeAttempt');
  assert.ok(it.includes('if(!CS.taskStated(t.text, spec.task))') && it.includes('CS.COPY.taskFallback(spec.task)'));
  assert.ok(between('async function generateTaskSpec(', 'async function issueTask(').includes('learnerClaimSoFar() && lastLearnerClaim()'));
});

test('돌아보기 다음 방법: 바꾸기 전 방법도 넣고, 실제로 쓴 방법만 "잘 맞는 방법"이라 한다(원리1·8)', () => {
  const r = CS.strategyReview({ strategies: ['critical'], tasks: [
    { stratId: 'rehearsal', evals: [{ level: 2, strategyUsed: true, errorType: '특별한 착오 없음', missing: [] }] },
    { stratId: 'critical', evals: [{ level: 2, strategyUsed: false, errorType: '특별한 착오 없음', missing: [] }] }] });
  assert.deepEqual(r.per.map(p => p.id), ['rehearsal', 'critical']);
  assert.equal(r.rec, 'rehearsal');
  const only = CS.strategyReview({ strategies: ['critical'], tasks: [{ stratId: 'critical', evals: [{ level: 2, strategyUsed: false, errorType: '특별한 착오 없음', missing: [] }] }] });
  assert.match(only.reason, /아직 답에 안 보였어요/);
});

test('과업이 화면에 없는 글을 가리키는지 본다(글을 직접 넣으면 괜찮다)', () => {
  assert.equal(CS.refersMissingText('오늘 읽은 글처럼 짧은 글을 하나 떠올리고, 그 글에서 가장 중요한 내용을 짧게 말해 보세요.'), true);
  assert.equal(CS.refersMissingText('다음 글에서 중심 내용을 찾아 써 봐요. "우리 학교에는 여러 동아리가 있습니다. 동아리에 들면 학교생활이 즐겁습니다."'), false);
  assert.equal(CS.refersMissingText('내 경험에서 예를 하나 들어 봐요.'), false);
});

test('스스로 점검 결과 카드는 채점 방식·하위 지표·상황 기록을 함께 옮긴다(옛 설명이 붙지 않게)', () => {
  const src = between('function pushMetaScoreCard(){', 'renderStream();');
  for (const k of ['scoreVersion:', 'indLabels:', 'task:']) assert.ok(src.includes(k), k);
});

test('돌아보기 글에 ___ 빈칸이 남으면 넘어가지 못한다', () => {
  const src = between('function syncReflectGate(){', 'function enterReflect(){');
  assert.match(src, /_\{2,\}/); assert.ok(src.includes('빈칸을 내 말로 채워요'));
});

test('방법 사용 진단에 방법마다 답에서 보이는 근거를 준다(예시로 연결하기 오판 막기)', () => {
  for (const id of ['rehearsal', 'elaboration', 'organization', 'critical', 'monitoring']) assert.ok(CS.strategyEvidence(id).length > 10, id);
  assert.match(CS.strategyEvidence('elaboration'), /생활 속 예/);
  const src = between('async function evaluateAttempt(', 'const j = parseJSON(raw);');
  assert.ok(src.includes('CS.strategyEvidence(spec.stratId)'));
  assert.ok(src.includes('하나라도 보이면 true'));
});

test('학생 화면 목적격 조사는 받침에 맞춘다', () => {
  assert.equal(CS.eulReul('고쳐서 다시 해 볼래요'), '를');
  assert.equal(CS.eulReul('방법 바꾸기'), '를');
  assert.equal(CS.eulReul('예시로 연결하기'), '를');
  assert.equal(CS.eulReul('같은 방법으로 하나 더'), '를');
  assert.equal(CS.eulReul('표·그림으로 정리'), '를');
  assert.equal(CS.eulReul('따져서 살펴보기'), '를');
  assert.equal(CS.eulReul('핵심'), '을');
});

test('오류 찾기 문항을 알아보고, 출제 뒤 인물의 말에 틀린 곳이 있는지 따진다', () => {
  assert.equal(CS.isErrorFindItem('민수의 설명에서 틀린 부분을 찾아 바르게 고치고, 그 까닭을 쓰시오.'), true);
  assert.equal(CS.isErrorFindItem('친구 풀이의 오류를 찾아 쓰시오.'), true);
  assert.equal(CS.isErrorFindItem('중앙값을 쓰면 좋은 이유를 쓰시오.'), false);
  assert.ok(HTML.includes('CS.isErrorFindItem(it.q)'));
  assert.ok(HTML.includes('맞는 말을 틀렸다고 하는 문항은 절대 내지 마라'));
});

test('공부 자료 카드는 교사용 해설("~할 수 있도록 한다")을 거른다', () => {
  const src = fs.readFileSync(new URL('../js/class-ui.js', import.meta.url), 'utf8');
  const line = src.split('\n').find(l => l.includes('const forTeacher ='));
  const re = new RegExp(line.match(/\/\((.*)\)\/\.test/)[0].slice(1, -6));
  for (const t of ['열평형에 도달하는 과정을 그래프 등을 활용하여 설명할 수 있도록 한다.', '구분하여 지도하지 않도록 한다.', '태도를 기르기 위해 설정하였다.']) assert.ok(re.test(t), t);
  assert.equal(re.test('온도가 다른 두 물체가 닿으면 열이 이동해 온도가 같아진다.'), false);
});

test('AI가 학생에게 하는 말에서 지시문 용어 "학습자"를 뺀다', () => {
  assert.equal(CS.dropLearnerWord('나머지는 학습자가 이어서 채워 주세요.'), '나머지는 이어서 채워 주세요.');
  assert.equal(CS.dropLearnerWord('학습자의 답에서 좋은 점은 예를 든 거예요.'), '답에서 좋은 점은 예를 든 거예요.');
  assert.equal(CS.dropLearnerWord('잘 짚었어요.'), '잘 짚었어요.');
  assert.ok(HTML.includes('CS.dropLearnerWord(scrubPII(str).out)'));
});

test('과업의 결과물 모양(표·순서·마인드맵)에 맞는 정리 도구를 저절로 펼친다', () => {
  const S = [{ type: 'chain', label: '순서' }, { type: 'table', label: '표' }, { type: 'mindmap', label: '마인드맵' }];
  assert.equal(CS.pickStructFor(S, { form: '표', task: '시간이 지나면서 칸을 채워요' }).type, 'table');
  assert.equal(CS.pickStructFor(S, { form: '순서도', task: '일어나는 차례대로' }).type, 'chain');
  assert.equal(CS.pickStructFor(S, { form: '그림', task: '가지를 뻗어 정리' }).type, 'mindmap');
  assert.equal(CS.pickStructFor(S, { form: '글', task: '정리해요' }).type, 'chain');
  assert.equal(CS.pickStructFor([], {}), null);
  assert.ok(HTML.includes('CS.pickStructFor(offerStructs, spec)'));
  assert.ok(HTML.includes('실제로 빠진 것만 missing'));
});

test('단계 시계는 학교급 수업 시간(45·50분)에 맞춰 맨 위 시계와 같은 시간을 말한다', () => {
  const src = fs.readFileSync(new URL('../js/class-ui.js', import.meta.url), 'utf8');
  assert.ok(src.includes('session.classDurationMin / base'));
  // 고등(50분) 시작 직후: 40분 예산 그대로면 40분, 늘리면 50분
  const rem40 = CS.remainingMinutes('class40', 'start', 0);
  assert.equal(rem40, 40);
  assert.equal(Math.round(CS.remainingMinutes('class40', 'start', 0) * (50 / 40)), 50);
});

test('교육과정·성취기준 문서를 묻는 문항을 잡는다', () => {
  assert.equal(CS.asksAboutCurriculumDoc("2022 개정 교육과정에서 '○○ 기준'을 비교하는 성취기준의 ○○에 들어갈 말은?"), true);
  assert.equal(CS.asksAboutCurriculumDoc('시대에 따라 행복의 기준이 달라진 사례로 알맞은 것은?'), false);
  assert.ok(HTML.includes('CS.asksAboutCurriculumDoc(it.q)'));
});

test('고른 방법이 과업 성공 기준에 드러나도록 빠진 기준을 채운다(원리8)', () => {
  const s = CS.ensureStrategyCriterion({ task: 'B 지역의 행복 기준을 내 말로 설명해 봐요.', criteria: ['B 지역 기준이 드러남', '자기 말로 씀'] }, 'monitoring');
  assert.ok(s.criteria.some(c => /헷갈리는 부분/.test(c)));
  assert.match(s.task, /헷갈리는 부분을 나누어 표시/);
  const k = CS.ensureStrategyCriterion({ task: 't', criteria: ['헷갈리는 곳을 표시했다'] }, 'monitoring');
  assert.equal(k.criteria.length, 1);
  assert.equal(CS.ensureStrategyCriterion({ task: 't', criteria: ['a'] }, 'rehearsal').criteria.length, 1);
  assert.ok(HTML.includes('CS.ensureStrategyCriterion(j, strat.id)'));
});

test("'아는 것 확인'이 낮을 때 아직 안 배운 것을 떠올리라는 '안 보고 떠올려 보기'를 권하지 않는다", () => {
  const hint = between('const WEAK_STRAT_HINT = {', '};');
  assert.match(hint, /activate:\s*\{ id:'organization'/);
  assert.ok(!/activate:\s*\{ id:'rehearsal'/.test(hint));
});

test('연결 짓기 보기는 낱말뿐 아니라 뜻으로도 하나만 오늘 내용과 이어질 때만 쓴다', () => {
  const src = fs.readFileSync(new URL('../js/class-ui.js', import.meta.url), 'utf8');
  const g = src.slice(src.indexOf('async function genConnectOptions'), src.indexOf('function pushMetaForm'));
  assert.ok(g.includes('linksOf([rel, ...oth])'));
  assert.ok(g.includes('links[0] && !links[1] && !links[2]'));
  assert.ok(g.includes("flag('conn-options'"));
});

test('초등 문항의 어려운 말(도해 조직자 등)을 찾아 다시 만든다', () => {
  assert.deepEqual(CS.hardWords('다음 중 도해 조직자로 알맞은 것은?', '초등학교 5학년', '').includes('도해 조직자'), true);
  assert.equal(CS.hardWords('표에 같은 점을 써 봐요.', '초등학교 4학년', '').length, 0);
  assert.ok(HTML.includes("초등학생에게 어려운 말("));
  assert.ok(HTML.includes('교육학 용어(예: 도해 조직자'));
});

test('사용성 평가(2026-12-23) 반영: 쓰는 틀·모르겠어요·쉬운 말로·처음 안내·다음 버튼 강조', () => {
  const src = between('function aqPlaceholder(it){', 'function aqDontKnowHTML');
  const aqPlaceholder = vm.runInNewContext('(' + src.replace(/^function aqPlaceholder/, 'function') + ')', { CS });
  assert.match(aqPlaceholder({ tag: '설명', q: '왜 그럴까요?' }), /까닭/);
  assert.match(aqPlaceholder({ tag: '적용', q: '민수의 풀이에서 틀린 부분을 찾아 고치시오.' }), /틀린 곳/);
  assert.ok(HTML.includes("const AQ_DONTKNOW = '잘 모르겠어요'"));
  assert.equal(CS.isDontKnow('잘 모르겠어요'), true); // 모른다는 답은 0점(원리6·13 기준선)
  assert.ok(HTML.includes('data-hb="easier"') && HTML.includes("if(k==='easier')"));
  assert.ok(HTML.includes("id = 'home-first'"));
  assert.ok(HTML.includes("bn.classList.toggle('nudge'"));
});

test('혼자 풀기를 낸 뒤에만 다 맞지 못한 문항에 풀이·비슷한 문제를 둔다(원리13 측정과 섞이지 않게)', () => {
  const pr = between('function paintReveal(){', 'async function revealExplain(');
  assert.ok(pr.includes('const miss = it.score!=null && it.score<100'));
  assert.ok(pr.includes('rv-explain') && pr.includes('rv-retry'));
  const rr = between('async function revealRetry(set, i){', 'async function revealRetryCheck(');
  assert.ok(rr.includes('CS.sameItem(it.q'));
  const ck = between('async function revealRetryCheck(set, i){', 'function renderResidualResult(){');
  assert.ok(!/session\.(prior|residual)\.(diagScore|score)\s*=/.test(ck)); // 측정 점수는 건드리지 않음
  assert.ok(HTML.includes('paintReveal();'));
});

test('대기시간: 인사하는 동안 문항을 미리 만들고, 기다리는 안내를 보인다', () => {
  assert.ok(between('async function advancePrep(){', 'async function prepNext(').includes("_preQuizPrefetch = { s: me, p: generateDiagItems('pre') }"));
  assert.ok(HTML.includes('_preQuizPrefetch.s===session'));
  const ld = fs.readFileSync(new URL('../js/loading.js', import.meta.url), 'utf8');
  assert.ok(ld.includes("document.getElementById('pending')") && ld.includes('[data-wait]'));
  assert.ok(HTML.includes('data-wait="quiz"'));
});

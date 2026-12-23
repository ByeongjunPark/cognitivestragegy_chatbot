/* 수업 모드·원문 근거·응답 품질·진행 표시 런타임(index.html의 전역 session·$·esc·callLLM을 호출 시점에 쓴다).
   순수 로직은 js/lib/*.js에 있고, 여기는 화면·세션과 맞닿는 경계 코드다. */

/* ---------- 모드 (WP2-1) ---------- */
function currentMode(){
  if(typeof session!=='undefined' && session && session.mode) return session.mode;
  let stored = null; try{ stored = localStorage.getItem('classMode'); }catch(e){}
  return CS.resolveMode(location.search, stored);
}
function cfg(){ return CS.modeCfg(currentMode()); }
function capNow(){ return CS.CAP[CS.capBand(session && session.ctx && session.ctx.grade)]; }
function uiBandNow(){ return CS.uiBand(session && session.ctx ? session.ctx.grade : ($('#st-band') && $('#st-band').value)); }
function flag(type, text, extra){
  if(!session) return;
  (session.flags = session.flags || []).push(Object.assign({ type, text: String(text||'').slice(0,300), at: new Date().toISOString(), phase: session.phase }, extra||{}));
}
function aiTurnCount(){ return session ? session.turns.filter(t=>t.role==='ai').length : 0; }
function effSupport(){ return CS.effectiveSupport(session.support, session.helpBoost, aiTurnCount()); }

/* ---------- 교육과정 원문 RAG ---------- */
const RAG_BAND_ID = { '초등학교 3~4학년':'e34', '초등학교 5~6학년':'e56', '중학교 1~3학년':'m', '고등학교 1학년':'h1' };
let _rag = { key:null, index:null, source:null };
function ragKeyFor(band, subjKey){ return (RAG_BAND_ID[band]||'x') + '__' + subjKey; }
// 세션의 성취기준이 속한 과목 원문 색인을 불러온다. 파일을 못 읽으면(파일로 직접 열기 등) 성취기준 데이터로 색인한다.
async function ensureRag(){
  if(!session || !session.ctx) return null;
  const band = session.ctx.band, subjKey = session.ctx.subjKey || session.ctx.subject;
  const key = ragKeyFor(band, subjKey);
  if(_rag.key===key && _rag.index) return _rag.index;
  let chunks = null, source = 'pdf';
  try{ const r = await fetch('data/rag/' + encodeURIComponent(key) + '.json'); if(r.ok) chunks = await r.json(); }catch(e){}
  if(!chunks){ source = 'data'; chunks = CS.chunksFromStandards(((CURRICULUM_STANDARDS[band]||{})[subjKey])||[], subjKey, band); }
  _rag = { key, index: CS.buildIndex(chunks), source };
  return _rag.index;
}
function ragCodes(){ return [session.ctx.code, ...((session.ctx.extraStds||[]).map(e=>e.code))].filter(Boolean); }
function ragResults(query, k){
  if(!_rag.index || !session) return [];
  const q = [session.ctx.std, query||''].join(' ');
  return CS.retrieve(_rag.index, q, { k: k||4, codes: ragCodes() });
}
function ragContext(query, k, maxChars){ return CS.contextBlock(ragResults(query, k), maxChars||800); }

// 오늘 목표에서 뽑은 구체적인 주제 낱말(예: "직육면체와 정육면체의 겉넓이") — "이 내용"을 바꿔 넣는다
function concreteTopic(){
  if(!session) return '';
  let tpc = String(session.goal||'').trim().replace(/(에 대해|에 대하여|을|를)?\s*(알고|배우고|공부하고|알아보고)\s*싶(어요|다|습니다)\.?$/, '').replace(/[.。]+$/, '').trim();
  if(tpc.length < 2) tpc = String((session.ctx && session.ctx.std) || '').replace(/^\[[^\]]*\]\s*/, '').trim();
  if(tpc.length > 34) tpc = tpc.slice(0, 34) + '…';
  return tpc;
}
function concretizeText(text){ try{ return CS.concretize ? CS.concretize(text, concreteTopic()) : text; }catch(e){ return text; } }

/* ---------- 응답 품질 파이프라인 (WP1-3·1-4·2-5·3-1·3-3) ---------- */
// 위젯이 실제로 붙는 kind
const WIDGET_KINDS = new Set(['prior-pick','strategy-pick','struct-offer','reason-pick','help-pick','change-reason-pick']);
// 학생에게 무엇을 하라는 문장(질문·'~보세요' 같은 요청) 개수
const ASK_RE = /(\?|？|보세요|봐요|써요|적어요|골라요|말해 줘요|들어 줘요|해 줄래요|줄 수 있어요)\s*[.!]?\s*$/;
function askSentences(text){ return CS.splitSentences(String(text||'')).filter(x=>ASK_RE.test(x.trim())); }
function askCount(text){ return askSentences(text).length; }
function keepFirstAsk(text){ const ss = CS.splitSentences(String(text||'')); const i = ss.findIndex(x=>ASK_RE.test(x.trim())); if(i<0) return text; const rest = ss.slice(i+1).filter(x=>!ASK_RE.test(x.trim())); return ss.slice(0, i+1).concat(rest).join(' ').trim(); }
// 오늘의 초점: 학습자가 '오늘 공부하고 싶은 것'에 성취기준 안의 특정 내용을 적었으면, 대화·과업·문항을 그 안으로 좁힌다.
// 성취기준·해설은 정확성 판단 기준과 경계로만 쓴다(예: '합리적 선택' 성취기준에서 '시장 실패'만 원하면 기회비용·기업의 역할은 먼저 꺼내지 않는다).
function focusText(){ const g = String((session && session.goal) || '').trim(); return g && !CS.isBroadGoal(g) ? g : ''; }
function focusRule(){ const f = focusText(); return f ? `오늘의 초점(학습자가 직접 적은 공부하고 싶은 것): "${f}". 대화·과업·문항·정리 재료는 이 초점 안에서만 다뤄라. 성취기준과 해설은 내용이 맞는지 판단하는 기준과 벗어나지 않을 경계로만 쓰고, 초점 밖의 다른 하위 내용은 학습자가 먼저 묻기 전에는 꺼내지 마라. 초점이 성취기준과 맞지 않는 부분이 있으면 성취기준 안에서 가장 가까운 내용으로 다룬다.` : ''; }
function qualityIssues(text, opts){
  const o = opts||{}; const issues = [];
  const subj = session && session.ctx && session.ctx.subject;
  if(CS.looksBroken(CS.koClean(text, { allowEnglish: subj==='영어' }), { allowEnglish: subj==='영어' }).broken) issues.push('broken'); // 고칠 수 있는 오타는 고친 뒤에 본다
  if(CS.hasBannedProbe(text)) issues.push('probe');
  if(CS.termViolations(text, subj).length) issues.push('term');
  if(!o.suffix && CS.countQuestions(text) > 1) issues.push('multi-q');
  if(!o.suffix && askCount(text) > 1 && !issues.includes('multi-q')) issues.push('multi-ask');
  if(CS.toneProfile(text).banmal > 0) issues.push('tone');
  if(CS.missingMaterial(text) && !materialOnScreen(text)) issues.push('material');
  // (2026-12 사용성 후기) 학년군 눈높이: 어려운 낱말·긴 문장·상한을 크게 넘는 분량은 잘라 내지 않고 다시 쓰게 한다
  const grade = session && session.ctx && session.ctx.grade;
  if(CS.hardWords(text, grade, stdWordsNow()).length) issues.push('hard-words');
  if(CS.longSentences(text, grade).length) issues.push('long-sent');
  if(!o.reveal && !o.hint && CS.farOverCap(text, grade)) issues.push('too-long');
  return issues;
}
// 오늘 성취기준·해설·과업에 나온 낱말은 오늘 배울 교과 낱말이라 '어려운 낱말'로 세지 않는다
function stdWordsNow(){ const c = (session && session.ctx) || {}; return [c.std, c.concept, session && session.currentTask ? session.currentTask.task : ''].join(' '); }
function retryWarning(issues, text){
  const w = [];
  const grade = session && session.ctx && session.ctx.grade; const cap = capNow();
  if(issues.includes('hard-words')) w.push('어려운 낱말을 썼다. 쉬운 말로 바꿔라: ' + CS.hardWordHint(CS.hardWords(text||'', grade, stdWordsNow()), grade));
  if(issues.includes('long-sent')) w.push(`문장이 너무 길었다. 한 문장은 ${cap.sentChars}자 안팎으로 짧게 끊어라`);
  if(issues.includes('too-long')) w.push(`말이 너무 길었다. 전체 ${cap.sentences}문장·${cap.chars}자 안으로, 꼭 필요한 말만 남겨라`);
  if(issues.includes('broken')) w.push('문장이 어색하거나 끊긴 곳이 있었다. 맞춤법에 맞는 자연스러운 문장으로 다시 써라');
  if(issues.includes('probe')) w.push('"왜 그렇게 말했어?"처럼 따지는 질문을 썼다. "어떤 점 때문에 그렇게 생각했어요?"처럼 부드럽게 물어라');
  if(issues.includes('term')) w.push('교과 용어 규칙을 어겼다: ' + CS.termRuleText(session.ctx.subject));
  if(issues.includes('multi-q')) w.push('질문을 2개 이상 했다. 질문은 딱 1개만');
  if(issues.includes('multi-ask')) w.push('과제를 낸 뒤 다른 질문이나 요청을 덧붙였다. 요청은 딱 1개만 하고, 뒤에 "~해 볼까요?"를 붙이지 마라');
  if(issues.includes('tone')) w.push('반말이 섞였다. 처음부터 끝까지 해요체로만');
  if(issues.includes('material')) w.push('화면에 없는 표·자료·그래프·지문을 보라고 했다. 자료가 필요하면 2~3문장짜리 짧은 자료를 따옴표("") 안에 직접 써서 보여 주고, 표·그래프·그림은 말로 가리키지 마라');
  return w.length ? ' (고쳐야 할 점: ' + w.join(' / ') + '.)' : '';
}
// LLM 문장 → 학생 화면 문장. 순서: 용어 교정 → 해요체 → 추궁형 완화 → (질문 1개·분량 상한) → 위젯 일치
function finalizeAiText(text, o){
  const subj = session.ctx.subject;
  let t = CS.koClean(String(text||'').trim(), { allowEnglish: subj==='영어' }); // 오타 고치기·영어 문장 빼기
  t = CS.easySwap(t, session.ctx.grade); // (2026-12) 초등: '따라서·그러므로·예컨대' 같은 문어체 접속 부사를 쉬운 말로
  const tv = CS.termViolations(t, subj); if(tv.length){ flag('term', t, { rules: tv.map(v=>v.id) }); t = CS.fixTerms(t, subj); }
  if(CS.toneProfile(t).banmal){ t = CS.toHaeyo(t); if(CS.toneProfile(t).banmal) flag('tone', t); }
  if(CS.hasBannedProbe(t)){ flag('probe', t); t = CS.softenProbes(t); }
  const cap = capNow();
  // 위젯 일치 검사는 LLM이 쓴 부분에만 한다(코드가 붙이는 고정 안내는 실제 화면 요소를 가리킨다)
  const widgetCheck = (x, fb) => { if(!WIDGET_KINDS.has(o.passKind) && CS.needsWidget(x)){ flag('widget', x); return CS.neutralizeWidgetRef(x, fb); } return x; };
  if(o.suffix){
    t = CS.splitSentences(t).filter(x=>!CS.isQuestion(x)).join(' ').trim(); // 고정 질문은 코드가 붙인다 — LLM 부분의 질문은 모두 뺀다
    // 고정 문구도 분량에 들어간다: LLM 부분은 (상한 - 고정 문구 문장 수)만큼만(최소 1문장)
    const sufN = CS.splitSentences(o.suffix).length;
    t = CS.capSentences(t, { sentences: Math.max(1, cap.sentences - sufN), chars: Math.max(50, cap.chars - o.suffix.length) });
    if(CS.needsWidget(t)){ flag('widget', t); t = CS.splitSentences(t).filter(x=>!CS.needsWidget(x)).join(' '); }
    t = (t ? t + ' ' : '') + o.suffix;
  } else {
    if(o.noQuestion){ const keep = CS.splitSentences(t).filter(x=>!CS.isQuestion(x)); if(keep.length) t = keep.join(' '); } // 질문이 두 번 이어졌으면 이번엔 질문 없이
    t = CS.keepOneQuestion(t);
    t = CS.dropFiller(t, o.reveal ? cap.sentences+3 : cap.sentences); // (2026-12) 넘치면 빈 맞장구부터 뺀다
    t = CS.capSentences(t, o.reveal ? { sentences: cap.sentences+3, chars: cap.chars*2 } : cap);
    t = widgetCheck(t, o.fallbackAsk || CS.COPY.neutralAsk);
  }
  // 다시 만들어도 없는 자료를 가리키면 그 문장을 뺀다(학생이 찾을 수 없는 자료를 기다리지 않게)
  if(CS.missingMaterial(t) && !materialOnScreen(t)){ flag('material', t); t = CS.dropMaterialRefs(t, o.fallbackAsk || CS.COPY.neutralAsk); }
  if(CS.looksBroken(t, { allowEnglish: subj==='영어' }).broken){
    flag('broken', t);
    t = o.suffix ? o.suffix : ('알려 줘서 고마워요. ' + (o.fallbackAsk || CS.COPY.neutralAsk));
  }
  return t;
}
// 사실 검수(WP3-3): 원문 근거에 비추어 사실 오류가 있는지 temperature 0으로 따로 확인한다(과목별 켜기·끄기).
// 학습자 몫(과업 분담에서 '내가 맡아요'로 정한 일)을 AI 답이 대신 했는지 판정한다. 질문·안내·힌트는 위반이 아니다.
async function checkRoleSplit(text, rewrite){
  // (2026-12 슬라이더 의미) 판정·다시 쓰기 기준은 모두 막대 구간 표(js/lib/share-levels.js)에서 나온다.
  // 내 몫(내가 해요·내가 먼저 해요)은 대신 하면 위반, 같이 해요는 정해진 앞부분을 넘어 완성하면 위반.
  const meAlways = TASK_BLOCKS.filter(b=>b.fixed==='me').map(b=>b.label.replace(/^[^\p{L}\p{N}]+\s/u,''));
  return CS.enforceShare({
    text, blocks: TASK_BLOCKS, values: session.taskBlocks || {}, meAlways,
    judge: async prompt => parseJSON(await callLLM([
      { role:'system', content:'너는 역할 분담 점검 보조자다. 반드시 순수 JSON만 출력한다.' },
      { role:'user', content: prompt }
    ], { temperature:0, json:true })) || {},
    rewrite: rewrite || (async () => { throw new Error('no rewrite'); })
  });
}
async function verifyFacts(text){
  const on = (cfg().verify||{})[session.ctx.subject];
  if(!on) return { ok:true, skipped:true };
  const facts = CS.splitSentences(text).filter(s=>!CS.isQuestion(s) && s.length>=12);
  if(!facts.length) return { ok:true, skipped:true };
  const ev = ragContext(facts.join(' '), 4, 900);
  try{
    const raw = await callLLM([
      { role:'system', content:'너는 초중등 교과 내용 검수자다. 반드시 순수 JSON만 출력한다. 근거 원문과 일반적인 교과 지식에 비추어 명백한 사실 오류나 교과 용어 오용(예: 고도는 높다/낮다, 길이는 길다/짧다)만 잡는다. 표현이 쉬울 뿐인 것은 오류가 아니다.' },
      { role:'user', content:`[교육과정 원문 근거]\n${ev||'-'}\n[용어 규칙] ${CS.termRuleText(session.ctx.subject)||'-'}\n[검수할 답변] ${facts.join(' ')}\n{"ok":true,"issue":"오류가 있으면 무엇이 틀렸는지 한 문장, 없으면 빈 문자열"}` }
    ], { temperature:0, json:true });
    const j = parseJSON(raw);
    return { ok: j.ok!==false, issue: String(j.issue||'') };
  }catch(e){ return { ok:true, skipped:true }; }
}

/* ---------- 반응 구조·예상 밖 답변 (WP3-1·3-7) ---------- */
function lastTypedText(){
  const t = [...session.turns].reverse().find(x=>x.role==='me' || x.role==='ai');
  return t && t.role==='me' && t.src==='typed' ? String(t.text||'') : '';
}
function reactionAddon(o){
  const said = lastTypedText(); if(!said) return '';
  session.reactIdx = (session.reactIdx||0) + 1;
  // 최근 AI 말이 두 번 연달아 질문으로 끝났으면 이번엔 질문 없이 대답·정리·안내만(질문만 계속한다는 지적)
  const aiTexts = session.turns.filter(t=>t.role==='ai' && t.text && !t.structured).slice(-2).map(t=>t.text);
  const qStreak = aiTexts.length===2 && aiTexts.every(x=>/[?？]\s*$/.test(x.trim()));
  let add = ' ' + CS.buildReactionInstr(session.reactIdx, { noQuestion: qStreak && !(o && o.suffix) });
  // 같은 질문을 되풀이하면(원하는 답이 안 나와서) 방식을 바꾸게 한다
  if(aiTexts.length===2){ const qs = aiTexts.map(x=>CS.splitSentences(x).filter(CS.isQuestion).pop()||'').map(x=>new Set(CS.contentTokens(x)));
    const inter = [...qs[0]].filter(w=>qs[1].has(w)).length, uni = new Set([...qs[0], ...qs[1]]).size;
    if(uni && inter/uni >= 0.5) add += ' 방금 같은 질문을 되풀이했다. 또 같은 질문을 하지 마라. 학습자 답에서 맞는 부분을 인정해 한 줄로 정리하고, 고를 수 있는 보기 두 개를 주거나 작은 단서를 준 뒤 다른 방식으로 묻거나, 그 질문은 넘어가라.'; }
  if(o && o.suffix) add += ' 이번 턴은 질문을 하지 말고 ①②만 한다(질문은 화면이 따로 붙인다).';
  const kind = CS.classifyOffScript(said, session.scope||[]);
  if(kind && session.phase!=='prep'){ add += ' ' + CS.OFFSCRIPT_POLICY[kind]; (session.offScript = session.offScript||[]).push({ kind, at:new Date().toISOString() }); }
  // (WP3-4) 수학 풀이를 단계로 썼으면 처음 어긋난 단계 하나만 짚는다
  if(session.ctx.subject==='수학' && CS.parseSteps(said).length >= 2) add += ' 학습자가 풀이를 단계로 나눠 썼다. 처음으로 어긋난 단계 하나만 "○단계"라고 짚고 그 까닭을 한 문장으로 말하라. 정답이나 바른 풀이 전체는 주지 마라. 모든 단계가 맞으면 어느 단계를 잘했는지 구체적으로 칭찬하라.';
  // 대표 오개념 방향이면 정답 대신 반례 질문(WP3-2)
  const mis = (session.ctx.misconceptions||[]);
  if(mis.length && !(o && o.suffix)) add += ` 학습자의 말이 다음 대표 오개념 쪽이면 정답을 말하지 말고, 그 생각이 맞지 않는 반례를 떠올리게 하는 질문 1개로 반응하라: ${mis.map(m=>'"'+m+'"').join(', ')}.`;
  return add;
}

/* ---------- 진행 상태·남은 시간·할 일 한 줄 (WP2-2) ---------- */
function stepKeyNow(){
  const scr = currentScreen && currentScreen();
  if(scr==='start') return 'start';
  if(!session) return null;
  if(scr==='chat'){
    if(session.phase==='prep') return session.prepStep==='meta' ? 'meta' : 'activate';
    return session.cycleStarted ? 'explore' : 'pick';
  }
  if(scr==='reflect') return 'reflect';
  if(scr==='residual') return session.residual && session.residual.result ? 'journal' : 'residual';
  return null;
}
function todoKeyNow(){
  const scr = currentScreen && currentScreen();
  if(['auth','home','start'].includes(scr)) return 'todo.'+scr;
  if(!session) return null;
  if(scr==='chat'){
    if(session.phase==='prep') return session.prepStep==='meta' ? 'todo.meta' : session.prepStep==='priorscore' ? 'todo.priorscore' : 'todo.activate';
    if(!session.cycleStarted) return session.prepStep==='reason' ? 'todo.reason' : 'todo.pick';
    return 'todo.explore';
  }
  if(scr==='reflect') return cfg().reflectOneScreen ? 'todo.reflectOne' : (session.reflect.step==='prompt' ? 'todo.reflectB' : 'todo.reflectA');
  if(scr==='residual') return session.residual && session.residual.result ? 'todo.journal' : 'todo.residual';
  return null;
}
const TODO_REQUIRED = { 'todo.meta':'선택 많음', 'todo.priorscore':'필수', 'todo.activate':'필수', 'todo.pick':'필수', 'todo.reason':'필수', 'todo.explore':'필수', 'todo.reflectOne':'필수 1개', 'todo.reflectA':'필수', 'todo.reflectB':'필수', 'todo.residual':'필수', 'todo.journal':'필수', 'todo.start':'필수' };
function paintTodo(){
  document.body.classList.toggle('mode-class40', currentMode()==='class40'); // 한 차시 모드: 카드 보조 설명 줄이기
  const scr = currentScreen && currentScreen(); if(!scr) return;
  const key = todoKeyNow(); const box = document.querySelector(`.screen[data-screen="${scr}"] .todo-line`);
  if(!box) return;
  if(!key){ box.hidden = true; return; }
  const band = uiBandNow();
  const step = stepKeyNow(); const c = cfg();
  const st = CS.STEPS.find(s=>s.k===step);
  const est = st && st.budget ? `약 ${Math.round(c.budgetMin[st.budget] * (session && session.classDurationMin ? session.classDurationMin / Object.values(c.budgetMin).reduce((a,b)=>a+b,0) : 1))}분` : '';
  const req = TODO_REQUIRED[key];
  box.hidden = false;
  // 탐구 중에 AI가 과업을 냈다면, 학생이 지금 무엇을 해야 하는지 그 과업을 그대로 한 줄로 보여 준다
  const taskLine = (key==='todo.explore' && session && session.currentTask && session.currentTask.task) ? CS.concretize(String(session.currentTask.task), concreteTopic()).slice(0, 90) : '';
  box.innerHTML = `<b>${taskLine ? '지금 할 일' : '여기서 할 일'}</b> <span class="todo-text">${esc(taskLine || CS.uiCopy(band, key))}</span>${est?` <span class="todo-est">${est}</span>`:''}${req?` <span class="${/필수/.test(req)?'req-tag':'opt-tag'}">${esc(req)}</span>`:''}${band==='초저' && window.speechSynthesis ? ` <button type="button" class="head-link todo-speak" aria-label="안내 읽어 주기">🔊 읽어 주기</button>`:''}`;
}
const STEP_DESC = { start:'배울 것을 정하고, AI와 할 일을 나눠요', activate:'이미 아는 것을 확인해요', meta:'내가 어떻게 공부하는지 돌아봐요', pick:'이번에 쓸 공부 방법을 골라요', reflect:'누가 이끌었는지, 내 질문은 어땠는지 돌아봐요', residual:'AI 없이 혼자 풀어봐요', journal:'마지막으로 짧은 글을 남겨요' };
const STEP_GROUPS = [ { t:'계획하기', keys:['start','activate','meta','pick'] }, { t:'해 보기', keys:['explore'] }, { t:'돌아보기', keys:['reflect','residual','journal'] } ];
function progressLine(){
  if(!session && currentScreen()!=='start') return '';
  const step = stepKeyNow(); if(!step) return '';
  const steps = CS.STEPS, i = steps.findIndex(s=>s.k===step); if(i<0) return '';
  const times = session && session.phaseTimes ? CS.phaseMs(session.phaseTimes, Date.now()) : {};
  const c = cfg();
  const base = steps.reduce((a,s)=>a + (s.budget ? c.budgetMin[s.budget] : 0), 0) || 1;
  // 실제 검증(중·고): 맨 위 시계는 학교급 수업 시간(45·50분)으로 "49:54 남음"인데 단계 시계는 40분 예산으로 "약 35분"이라 서로 달랐다.
  // 단계 예산을 그 학교급 수업 시간에 맞게 늘려 같은 시간을 말하게 한다.
  const scale = session && session.classDurationMin ? session.classDurationMin / base : 1;
  const rem = Math.max(1, Math.round(CS.remainingMinutes(currentMode(), step, (times[step] || 0) / scale) * scale));
  const total = base * scale;
  const used = Math.max(0, Math.min(100, Math.round((1 - rem/total) * 100)));
  const desc = step==='explore' && typeof cycleNowText==='function' ? cycleNowText().replace(/^지금:\s*/, '') : STEP_DESC[step];
  const groups = STEP_GROUPS.map(g=>`<div class="pbx-grp" style="flex:${g.keys.length}"><span class="pbx-gl">${esc(g.t)}</span><div class="pbx-segs">${g.keys.map(k=>{
    const n = steps.findIndex(s=>s.k===k); const cls = n<i ? 'done' : n===i ? 'now' : '';
    return `<div class="pbx-seg ${cls}"><span class="pbx-bar"></span><em>${esc(steps[n].t)}</em></div>`;
  }).join('')}</div></div>`).join('');
  return `<div class="pbx" aria-live="polite" aria-label="${i+1}/${steps.length}단계 ${esc(steps[i].t)}, 남은 시간 약 ${rem}분"><div class="pbx-head"><span class="pbx-badge">${i+1}<small>/${steps.length}</small></span><div class="pbx-now"><b>${esc(steps[i].t)}</b><span>${esc(desc||'')}</span></div><div class="pbx-clock" title="${esc(c.label)} 기준으로 남은 시간이에요"><b>⏱ 약 ${rem}분 남았어요</b><i class="pbx-time"><s style="width:${used}%"></s></i><small>${esc(c.label)}</small></div></div><div class="pbx-track">${groups}</div></div>`;
}

/* ---------- 단계별 소요시간 (WP0-3) ---------- */
let _phaseKey = null, _startEnteredAt = null;
function trackPhase(){
  const key = stepKeyNow();
  const now = Date.now();
  if(currentScreen()==='start' && !_startEnteredAt) _startEnteredAt = now;
  if(!session || key===_phaseKey) return;
  if(!session.phaseTimes){
    session.phaseTimes = {};
    if(_startEnteredAt) session.phaseTimes.start = { enteredAt:_startEnteredAt, leftAt: now, ms: now - _startEnteredAt, visits:1 };
  }
  const from = _phaseKey && _phaseKey!=='start' ? _phaseKey : (session.phaseTimes[_phaseKey]&&_phaseKey!=='start' ? _phaseKey : null);
  session.phaseTimes = CS.phaseSwitch(session.phaseTimes, from, key && key!=='start' ? key : null, now);
  _phaseKey = key;
}
// 이어하기·화면 떠남: 열린 구간을 닫아 두면 새로고침 뒤에도 합산이 맞는다
function closePhase(){ if(session && session.phaseTimes && _phaseKey) { session.phaseTimes = CS.phaseLeave(session.phaseTimes, _phaseKey, Date.now()); _phaseKey = null; } }
window.addEventListener('pagehide', closePhase);

/* ---------- 내 진단 보기 (WP5-2) ---------- */
function openMyDiagnosis(){
  if(!session) return;
  const scr = currentScreen();
  const body = (typeof levelSummaryHTML==='function' && levelSummaryHTML()) || '';
  const pre = session.prior && session.prior.diagScore!=null ? `<div class="kv"><span>사전 확인 문제</span><b>${session.prior.diagScore}점</b></div>` : '<div class="kv"><span>사전 확인 문제</span><b>아직 안 했어요</b></div>';
  const cps = (session.checkpoints||[]).map(c=>c.score);
  const cp = cps.length ? `<div class="kv"><span>이해도 체크</span><b>${cps.join(' → ')} (5점 만점)</b></div>` : '<div class="kv"><span>이해도 체크</span><b>아직 안 했어요</b></div>';
  const strat = `<div class="kv"><span>쓰고 있는 방법</span><b>${esc(session.strategyLabel||'아직 안 골랐어요')}</b></div>`;
  const note = scr==='residual' ? '<p class="hint">혼자 풀어보기 문제의 정답과 풀이는 다 낸 뒤에 볼 수 있어요.</p>' : '';
  modalHTML('지금까지 내 진단', `<div class="stack" style="gap:8px">${pre}${!session.meta.scoreDetail ? '<div class="kv"><span>스스로 점검</span><b>'+(session.meta.gradeFailed?'이번엔 채점하지 못했어요':'아직 안 했어요')+'</b></div>' : ''}${body}${cp}${strat}${note}</div>`);
}

/* ---------- 칩 위젯 (WP2-4·3-1·3-6): 선택지를 먼저, "직접 쓰기"는 마지막 ---------- */
function choiceChipsHTML(list, group){
  return `<div class="inline-pick chip-list" data-pick="choice" data-group="${esc(group)}">` +
    list.map(v=>`<button type="button" class="chip" data-v="${esc(v)}">${esc(v)}</button>`).join('') +
    (group==='help' ? '' : `<button type="button" class="chip chip-write" data-write="1">✏️ 직접 쓸래요</button>`) + `</div>`;
}

/* ---------- 스스로 점검 카드 (WP1-2) — 숫자 대신 3단계 막대 + 하위 지표 체크 ---------- */
function levelBarHTML(a){
  const w = a.level==null ? 0 : [22, 58, 100][a.level];
  // 요청사항(14번째 피드백) 5: "아는 것 확인 결과"는 내 답을 그대로 보여주는데, "스스로 점검
  // 결과"는 점수만 있고 근거가 안 보인다는 지적 — metaScoreView가 이미 만들어 두고도 안 쓰던
  // a.quote(채점할 때 AI가 그대로 뽑아 둔 내 말 한 토막)를 여기서 보여준다.
  return `<div class="lv3-row"><span class="lv3-lab">${esc(a.label)}</span><span class="lv3-bar l${a.level==null?'x':a.level}" role="img" aria-label="${esc(a.label)}: ${esc(a.levelLabel)}"><i style="width:${w}%"></i></span><b class="lv3-txt">${esc(a.levelLabel)}</b></div>` +
    (a.indicators.length ? `<div class="msc-ind">${a.indicators.map(x=>`<span class="${x.on?'on':''}">${x.on?'✓':'·'} ${esc(x.label)}</span>`).join('')}</div>` : '') +
    (a.quote ? `<div class="msc-note">근거: "${esc(a.quote)}"</div>` : '');
}
function metaCardInner(meta){
  const v = CS.metaScoreView(meta);
  const head = `<div class="msc-title">스스로 점검 결과 <span class="hint" style="font-weight:500">(${meta.scoreVersion==='v3-task' ? '점검 활동에서 해 본 결과예요' : '내가 말한 내용을 살펴본 거예요 · 맞다·틀리다가 아니에요'})</span></div>`;
  const usual = session && session.meta.usualMethod ? `<div class="msc-note"><b>평소 공부법:</b> ${esc(session.meta.usualMethod)}</div>` : '';
  const body = v.ok ? v.axes.map(levelBarHTML).join('') : v.skipped ? `<p class="msc-note">이번엔 스스로 점검을 건너뛰었어요.</p>` : `<p class="msc-note">이번엔 채점하지 못했어요. 내가 쓴 답은 그대로 남아 있고, 선생님이 볼 수 있어요.</p>`;
  const fb = (v.ok ? metaWhyHTML(meta) + scenWhyHTML(meta) : '') + (meta.feedback ? `<div class="msc-note">${esc(meta.feedback)}</div>` : '');
  const reported = session && (session.scoreReports||[]).length;
  const report = `<div class="msc-foot"><button type="button" class="head-link score-report-btn">${reported ? '알려 줘서 고마워요 ✓' : '이 결과가 이상하면 알려 주기'}</button></div>`;
  return head + usual + body + fb + report;
}
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.score-report-btn'); if(!b || !session) return;
  if((session.scoreReports||[]).length) return;
  (session.scoreReports = session.scoreReports||[]).push({ at:new Date().toISOString(), scoreDetail: session.meta.scoreDetail||null, indicators: session.meta.indicators||null, answers: session.meta.answers||null });
  flag('score-report', '학생이 스스로 점검 결과가 이상하다고 알림');
  pushNote('알려 줘서 고마워요. 선생님 화면에 전달돼요. 어떤 점이 이상했는지 채팅에 적어도 좋아요.');
});

/* ---------- 한 차시 모드: 스스로 점검 한 화면 (WP2-1·2-4, 원리7 세 질문 구별 유지) ---------- */
// (v3) 예전 칩(“왜 그렇게 되는지가 헷갈려요” 같은 일반 문장)을 고르게 하면 내용과 상관없이 같은 답이 나와
// 이해·방법·연결을 재지 못했다. 이제 셋 다 '해 보는 것'으로 잰다(원리7 세 질문 구별은 유지).
//  ① 이해 점검: 아는 것 확인 때 문항마다 고른 자신감이 실제 결과와 맞았는지(채점 전에 고름)
//  ② 방법 알기: 상황 2개에 알맞은 공부 방법 고르기(조건적 지식 — 언제 어떤 방법을 쓰는가)
//  ③ 연결 짓기: 오늘 내용의 바탕이 되는 개념 고르기 + 같은 점 한 줄
const META_USUAL = { title:'평소에 이런 내용은 어떻게 공부해요?', chips:['교과서를 여러 번 읽어요','문제를 많이 풀어요','중요한 걸 정리해요','외울 때까지 반복해요','설명을 들으며 이해해요'], ph:'다른 방법이면 직접 써요(선택)' };
const STRAT_SCENARIOS = [
  { id:'s1', text:'배운 낱말이나 공식을 시험 때까지 잊지 않고 싶어요', key:'rehearsal', short:'잊지 않고 싶을 때', why:'안 보고 스스로 떠올려 볼수록 기억이 오래 남아요.' },
  { id:'s2', text:'새로 배운 내용이 잘 와닿지 않아요', key:'elaboration', short:'잘 와닿지 않을 때', why:'이미 아는 것이나 내 경험과 이어 보면 새 내용의 뜻이 와닿아요.' },
  { id:'s3', text:'배운 내용이 많아서 머릿속이 뒤죽박죽이에요', key:'organization', short:'뒤죽박죽일 때', why:'표나 그림으로 나누어 정리하면 많은 내용의 짜임새가 한눈에 보여요.' },
  { id:'s4', text:'책이나 AI가 한 말이 정말 맞는지 궁금해요', key:'critical', short:'맞는지 궁금할 때', why:'근거를 찾아 따져 보면 그 말이 맞는지 스스로 판단할 수 있어요.' },
  { id:'s5', text:'내가 제대로 이해했는지 잘 모르겠어요', key:'monitoring', short:'이해했는지 모를 때', why:'아는 것과 모르는 것을 나눠 확인하면 어디를 더 공부할지 알 수 있어요.' }
];
function pickScenarios(){ const a = STRAT_SCENARIOS.map(x=>x.id); for(let i=a.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [a[i],a[j]] = [a[j],a[i]]; } return a.slice(0,2); }
function stratChip(id){ const x = STRATS.find(y=>y.id===id); return x ? `${x.emoji} ${x.label}` : '-'; }
function metaFormValid(t){
  const f = (t && t.form) || {}, u = f.usual || {};
  if(!(u.chip || (u.text||'').trim().length>=2)) return false;
  if((t.scen||[]).some(id=>!(f.scen||{})[id])) return false;
  const c = t.conn || {};
  if(c.loading) return false;
  return c.options ? f.connPick!=null : (f.connText||'').trim().length>=2;
}
function metaFormHTML(t){
  const f = t.form || {}, uv = f.usual || {}, c = t.conn || {};
  const items = (session && session.prior && session.prior.items) || [];
  if(t.answered){
    const conn = c.options && f.connPick!=null ? c.options[f.connPick] : '';
    return `<div class="meta-score-card"><div class="msc-title">스스로 점검 — 냈어요</div>
      <div class="msc-note"><b>평소 공부법:</b> ${esc([uv.chip, uv.text].filter(Boolean).join(' · ')||'-')}</div>
      ${(t.scen||[]).map(id=>{ const sc = STRAT_SCENARIOS.find(x=>x.id===id); return `<div class="msc-note"><b>${esc(sc.short)}:</b> ${esc(stratChip((f.scen||{})[id]))}</div>`; }).join('')}
      ${(conn||f.connText) ? `<div class="msc-note"><b>이어지는 것:</b> ${esc([conn, f.connText].filter(Boolean).join(' — '))}</div>` : ''}</div>`;
  }
  const usualRow = `<div class="mf-row"><label class="field-label">${esc(META_USUAL.title)} <span class="req-tag">하나 고르기</span></label>
    <div class="chip-list">${META_USUAL.chips.map(x=>`<button type="button" class="chip mf-chip ${uv.chip===x?'is-selected':''}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <input class="input mf-text" data-k="usualText" placeholder="${esc(META_USUAL.ph)}" value="${esc(uv.text||'')}" maxlength="120" /></div>`;
  const judged = items.map((it,i)=>({ it, i })).filter(x=>x.it.conf!=null);
  const monitor = judged.length ? `<div class="mf-row"><label class="field-label"><span class="mf-n">①</span> 이해 점검 — 아는 것 확인 때 내 느낌은 맞았을까요?</label>
    <div class="mf-mon">${judged.map(({it,i})=>{ const graded = it.score!=null, part = graded && it.score>0 && it.score<100, ok = graded && !part && ((+it.conf===1)===(it.score>=100));
      return `<div class="mf-mon-row ${!graded?'':ok?'ok':part?'part':'no'}"><span class="mf-mon-n">${i+1}번</span><span>${+it.conf===1?'😀 맞을 것 같았어요':'🤔 잘 모르겠었어요'}</span><span class="mf-mon-arrow">→</span><span>${!graded?'채점 못 했어요':it.score>=100?'맞았어요':it.score>=50?'일부 맞았어요':'아직이에요'}</span><b>${!graded?'':ok?'✓ 느낌이 맞았어요':part?(+it.conf===1?'자신 있었지만 일부만 맞았어요':'헷갈린 만큼 일부만 맞았어요'):'느낌과 달랐어요'}</b></div>`; }).join('')}</div>
    <input class="input mf-text" data-k="understand" placeholder="가장 헷갈린 부분을 한 줄로(선택)" value="${esc(f.understandText||'')}" maxlength="120" /></div>` : '';
  const scen = `<div class="mf-row"><label class="field-label"><span class="mf-n">②</span> 방법 알기 — 이럴 땐 어떤 방법이 가장 알맞을까요? <span class="req-tag">하나씩 고르기</span></label>
    ${(t.scen||[]).map(id=>{ const sc = STRAT_SCENARIOS.find(x=>x.id===id), cur = (f.scen||{})[id];
      return `<div class="mf-scen"><div class="mf-scen-q">💭 ${esc(sc.text)}</div><div class="chip-list">${STRATS.map(x=>`<button type="button" class="chip mf-sc ${cur===x.id?'is-selected':''}" data-sid="${id}" data-v="${x.id}">${x.emoji} ${esc(x.label)}</button>`).join('')}</div></div>`; }).join('')}</div>`;
  const conn = `<div class="mf-row"><label class="field-label"><span class="mf-n">③</span> 연결 짓기 — 오늘 배울 것과 가장 가깝게 이어지는 것은? <span class="req-tag">${c.options?'하나 고르기':'한 줄 쓰기'}</span></label>
    ${c.loading ? '<p class="hint">고를 거리를 준비하는 중이에요…</p>' : c.options ? `<div class="chip-list">${c.options.map((o,k)=>`<button type="button" class="chip mf-cp ${f.connPick===k?'is-selected':''}" data-k="${k}">${esc(o)}</button>`).join('')}</div>` : ''}
    <input class="input mf-text" data-k="connText" placeholder="${c.options?'두 가지는 어떤 점이 같아요? 한 줄(선택)':'오늘 배울 것과 이어지는 것, 그리고 같은 점을 한 줄로'}" value="${esc(f.connText||'')}" maxlength="120" /></div>`;
  return `<div class="paper meta-form" data-tid="${t.id}"><div class="tab">스스로 점검</div><div class="body stack">${usualRow}${monitor}${scen}${conn}</div>
    <div style="text-align:right;padding:0 16px 16px"><button type="button" class="btn btn-sm btn-primary mf-submit" ${metaFormValid(t)?'':'disabled'}>다 했어요</button></div></div>`;
}
async function genConnectOptions(){
  // (2026-12 실제 solar-pro4 검증) 초5 국어 '글의 구조' 점검에서 보기가 "중심 생각 / 글의 종류 / 문단"으로 나와 셋 다 오늘 내용과 이어졌다.
  // 정답이 하나로 정해지지 않으면 원리7 연결 점검이 맞다·아직이다를 가를 수 없다. 관계없는 보기는 다른 영역·과목에서 고르게 하고,
  // 오늘 내용·바탕 개념과 낱말이 겹치면 한 번 다시 만든다. 그래도 겹치면 보기 없이 한 줄 쓰기로 둔다.
  const ask = extra => callLLM([
    { role:'system', content:'너는 초중등 교육과정 전문가다. 반드시 순수 JSON만 출력한다.' },
    { role:'user', content:`학년: ${session.ctx.grade||session.ctx.band}\n과목: ${session.ctx.subject}\n오늘 배울 성취기준: "${session.ctx.std}"\n교육과정 해설: ${session.ctx.concept||'-'}\n${focusText() ? `오늘의 초점: "${focusText()}" — 바탕 개념은 이 초점의 바탕이 되는 것으로 골라라.\n` : ''}이 학생이 이전 학년이나 앞 단원에서 이미 배웠을 개념 가운데, 오늘 내용을 배우는 바탕이 되는 개념 1개(related)와, 이미 배웠지만 오늘 내용과는 관계없는 개념 2개(others)를 골라라. others는 같은 과목의 전혀 다른 영역이나 다른 과목에서 골라, 오늘 내용과 이어지지 않는 것이 누가 봐도 분명해야 한다(오늘 내용과 같은 영역의 개념은 안 된다). 모두 학생이 아는 쉬운 낱말로 15자 이내로 쓰고, 오늘 성취기준 문장의 낱말을 그대로 옮기지 마라.${extra||''}\n{"related":"...","others":["...","..."]}` }
  ], { temperature:0, json:true });
  const near = new Set(CS.contentTokens([session.ctx.std, session.ctx.concept||'', focusText()||''].join(' ')));
  const tooClose = (x, rel) => { const t = CS.contentTokens(x); const r = new Set(CS.contentTokens(rel)); return t.some(w=>near.has(w) || r.has(w)); };
  // (2026-12 실제 검증, 고1 통합사회 '행복의 기준') 보기가 "좋은 성적 / 삶의 만족감 / 돈과 재산"으로 나왔다. 낱말은 안 겹쳤지만
  // 셋 다 '행복의 기준'으로 오늘 내용과 이어져, 하나만 맞는 고르기가 아니었다. 낱말 검사로는 못 잡으므로, 보기를 하나씩
  // 오늘 내용과 이어지는지 따로 물어(temperature 0) 바탕 개념 하나만 이어질 때만 쓴다. 아니면 다시 만들고, 그래도 안 되면 한 줄 쓰기.
  const linksOf = async list => {
    const j = parseJSON(await callLLM([
      { role:'system', content:'너는 초중등 교육과정 전문가다. 반드시 순수 JSON만 출력한다.' },
      { role:'user', content:`학년: ${session.ctx.grade||session.ctx.band}\n과목: ${session.ctx.subject}\n오늘 배울 성취기준: "${session.ctx.std}"\n${focusText() ? `오늘의 초점: "${focusText()}"\n` : ''}아래 말 하나하나가 오늘 배울 내용과 이어지는지 따로 판단하라. 오늘 내용의 바탕이 되거나, 오늘 내용의 예·기준·요소·종류로 함께 다룰 수 있으면 1, 오늘 내용과 상관없으면 0이다.\n${list.map((x,i)=>`${i+1}. ${x}`).join('\n')}\n{"links":[${list.map(()=>'0 또는 1').join(',')}]}` }
    ], { temperature:0, json:true })) || {};
    return Array.isArray(j.links) && j.links.length===list.length ? j.links.map(v=>+v===1) : null;
  };
  let rel = '', oth = [], why = '';
  for(let attempt=0; attempt<2; attempt++){
    const j = parseJSON(await ask(attempt ? why : '')) || {};
    rel = String(j.related||'').trim();
    oth = (Array.isArray(j.others) ? j.others : []).map(x=>String(x).trim()).filter(x=>x && x!==rel).slice(0,2);
    let ok = rel && oth.length===2 && !oth.some(x=>tooClose(x, rel));
    if(ok){
      why = ' (경고: 방금 고른 관계없는 개념 가운데 오늘 내용과 이어지는 것이 있었다. 오늘 내용의 예·기준·요소로도 다룰 수 없는, 전혀 다른 영역의 개념으로 다시 골라라.)';
      const links = await linksOf([rel, ...oth]).catch(()=>null);
      ok = !!links && links[0] && !links[1] && !links[2];
    } else why = ' (경고: 방금 고른 관계없는 개념이 오늘 내용이나 바탕 개념과 낱말이 겹쳤다. 전혀 다른 영역에서 다시 골라라.)';
    if(ok) break;
    if(attempt===1){ flag('conn-options', [rel, ...oth].join(' / ')); return { options:null }; }
  }
  if(!rel || oth.length<2) return { options:null };
  const opts = [rel, ...oth];
  for(let i=opts.length-1;i>0;i--){ const k = Math.floor(Math.random()*(i+1)); [opts[i],opts[k]] = [opts[k],opts[i]]; }
  return { options:opts, key:opts.indexOf(rel) };
}
function pushMetaForm(){
  const t = { id:uid(), role:'note', kind:'meta-form', answered:false, form:{}, scen:pickScenarios(), conn:{ loading:true } };
  session.turns.push(t); session.pendingMetaForm = true; renderStream(); syncComposeLock();
  genConnectOptions().then(c=>{ t.conn = c; }).catch(()=>{ t.conn = { options:null }; }).finally(()=>{ if(!t.answered) renderStream(); });
}
document.addEventListener('click', e=>{
  if(!session || !e.target.closest) return;
  const T = ()=> session.turns.find(x=>x.kind==='meta-form' && !x.answered);
  const ch = e.target.closest('.mf-chip');
  if(ch){ const t = T(); if(!t) return; const cur = t.form.usual||{};
    t.form = Object.assign({}, t.form, { usual: Object.assign({}, cur, { chip: cur.chip===ch.dataset.v ? null : ch.dataset.v }) }); renderStream(); return; }
  const sc = e.target.closest('.mf-sc');
  if(sc){ const t = T(); if(!t) return; t.form = Object.assign({}, t.form, { scen: Object.assign({}, t.form.scen||{}, { [sc.dataset.sid]: sc.dataset.v }) }); renderStream(); return; }
  const cp = e.target.closest('.mf-cp');
  if(cp){ const t = T(); if(!t) return; t.form = Object.assign({}, t.form, { connPick: +cp.dataset.k }); renderStream(); return; }
  const sb = e.target.closest('.mf-submit');
  if(sb && !busy){ const t = T(); if(!t || !metaFormValid(t)) return;
    const f = t.form, u = f.usual||{}, c = t.conn||{};
    t.answered = true; session.pendingMetaForm = false;
    session.meta.usualMethod = anonymize([u.chip, (u.text||'').trim()].filter(Boolean).join('. '));
    const scen = (t.scen||[]).map(id=>{ const x = STRAT_SCENARIOS.find(y=>y.id===id); return { id, key:x.key, pick:f.scen[id], short:x.short, text:x.text }; });
    const connPicked = c.options && f.connPick!=null ? c.options[f.connPick] : '';
    session.meta.answers = {
      understand: anonymize((f.understandText||'').trim()),
      strategy: scen.map(x=>`${x.text} → ${stratChip(x.pick)}`).join(' / '),
      connect: anonymize([connPicked, (f.connText||'').trim()].filter(Boolean).join(' — '))
    };
    session.meta.raw = [session.meta.answers.understand, session.meta.answers.strategy, session.meta.answers.connect].filter(Boolean).join(' / ') || '(점검함)';
    session.meta.task = { scen, connect:{ options:c.options||null, key:c.key!=null?c.key:null, pick:f.connPick!=null?f.connPick:null, text:anonymize((f.connText||'').trim()) } };
    session.meta.v3 = true;
    session.meta.step = SCAFFOLD_ORDER.length; session.meta.form = t.form;
    renderStream(); prepNext();
  }
});
document.addEventListener('input', e=>{
  const it = e.target.closest && e.target.closest('.mf-text'); if(!it || !session) return;
  const t = session.turns.find(x=>x.kind==='meta-form' && !x.answered); if(!t) return;
  const k = it.dataset.k;
  if(k==='usualText') t.form = Object.assign({}, t.form, { usual: Object.assign({}, t.form.usual||{}, { text: it.value }) });
  else if(k==='understand') t.form = Object.assign({}, t.form, { understandText: it.value });
  else if(k==='connText') t.form = Object.assign({}, t.form, { connText: it.value });
  const b = document.querySelector('.mf-submit'); if(b) b.disabled = !metaFormValid(t);
});

/* ---------- 탐구 범위 가이드·자료 카드·대표 오개념 (WP3-2·3-5) ---------- */
function initSessionExtras(){
  if(!session || session._extrasInit) return; session._extrasInit = true;
  session.scope = CS.scopeTokensFrom(session.ctx.std, session.ctx.concept, session.goal);
  // 대표 오개념 1~2개: 원문 근거 안에서만, temperature 0 (실패해도 대화는 그대로)
  ensureRag().then(()=>{
    // (실제 모델 시범 운용) "통분·최소공배수"처럼 성취기준 문장에는 없지만 원문 해설·고려 사항에 있는 낱말을 범위 판정에 넣는다
    const own = ragResults(session.ctx.std + ' ' + (session.goal||''), 8).filter(r=>(r.chunk.codes||[r.chunk.code]).some(c=>ragCodes().includes(c)));
    session.scopeWide = [...new Set([...(session.scope||[]), ...own.flatMap(r=>CS.contentTokens(r.chunk.text))])].slice(0, 80);
    const ev = ragContext(session.ctx.std, 4, 700);
    return callLLM([
      { role:'system', content:'너는 초중등 교과 교육 전문가다. 반드시 순수 JSON만 출력한다.' },
      { role:'user', content:`성취기준: ${session.ctx.std} (${session.ctx.grade||session.ctx.band} ${session.ctx.subject})\n교육과정 원문 근거: ${ev||'-'}\n이 내용을 배우는 학생들이 흔히 갖는 대표 오개념 1~2개를 학생이 실제로 말할 법한 한 문장으로 써라. 원문 범위 밖 내용은 쓰지 마라.\n{"misconceptions":["...","..."]}` }
    ], { temperature:0, json:true });
  }).then(raw=>{ const j = parseJSON(raw); if(Array.isArray(j.misconceptions)) session.ctx.misconceptions = j.misconceptions.slice(0,2).map(x=>String(x).slice(0,80)); })
    .catch(()=>{});
}
// 오늘 탐구 범위 패널(WP3-5, 전문가7 "탐구 범위 가이드 창"): 학생이 오늘 무엇을 다루는지 보고, 범위 밖 이야기여도 막지 않고 알리기만 한다.
// (2026-12 실제 검증) 예전엔 범위 판정용 낱말 조각(session.scope: "도출한다·접하·통해")을 그대로 칩으로 보여 줬다. 판정은 그대로 조각으로 하고,
// 화면에는 AI가 고른 핵심 개념(성취기준·해설·목표에 실제로 있는 말만, CS.scopeKeyTerms)만 보인다. 못 고르면 패널을 숨긴다.
let _scopeAskFor = null;
function ensureScopeShow(){
  if(!session || session.scopeShow!==undefined || _scopeAskFor===session) return;
  const me = _scopeAskFor = session;
  const src = [session.ctx.std, session.ctx.concept||'', session.goal||''].join(' ');
  callLLM([
    { role:'system', content:'너는 초중등 교과 교육 전문가다. 반드시 순수 JSON만 출력한다.' },
    { role:'user', content:`성취기준: "${session.ctx.std}" (${session.ctx.grade||session.ctx.band} ${session.ctx.subject})\n교육과정 해설: ${session.ctx.concept||'-'}\n${focusText() ? `오늘의 초점: "${focusText()}"\n` : ''}오늘 배울 핵심 개념을 3~6개 골라라. 학생이 "오늘 이걸 배우는구나" 하고 알아볼 수 있는 명사(예: "법의 목적", "기후 변화")만 쓰고, 동사·꾸밈말·활동 이름(설명하기, 탐구, 사례, 통해 등)은 빼라. 위 문장에 실제로 나온 말을 그대로 써라.\n{"terms":["...","..."]}` }
  ], { temperature:0, json:true }).then(raw=>{
    const j = parseJSON(raw) || {};
    me.scopeShow = CS.scopeKeyTerms(j.terms, src);
  }).catch(()=>{ me.scopeShow = []; }).finally(()=>{ if(_scopeAskFor===me) _scopeAskFor = null; if(session===me) paintScope(); });
}
function paintScope(){
  const box = $('#scope-panel'); if(!box || !session) return;
  ensureScopeShow();
  const toks = session.scopeShow || [];
  box.hidden = !toks.length;
  $('#scope-list').innerHTML = toks.map(t=>`<span class="chip">${esc(t)}</span>`).join('');
}
function scopeNudge(text){
  const lastAi = [...session.turns].reverse().find(t=>t.role==='ai' && t.text);
  // (2026-12 실제 검증) 초4 과학 떠올리기 과업에 "가뭄이 생겨요. 사람들이 자동차를 많이 타서 그래요"라고 맞게 썼는데 '범위와 다른 이야기'로 떴다.
  // 성취기준 낱말(기후변화·인간·활동)만 보고, 과업의 성공 기준·사전 확인 문제에 나온 낱말(가뭄 등)은 보지 않아서였다. 둘 다 범위에 넣는다.
  const spec = session.currentTask;
  const quiz = ((session.prior||{}).items||[]).map(it=>[it.q, (it.options||[]).join(' ')].join(' ')).join(' ');
  const near = CS.contentTokens([lastAi ? lastAi.text : '', spec ? spec.task : '', spec ? (spec.criteria||[]).join(' ') : '', spec ? String(spec.content||'') : '', quiz].join(' '));
  const v = CS.scopeVerdict(text, [...(session.scopeWide || session.scope || []), ...near]);
  (session.scopeLog = session.scopeLog||[]).push({ v, at:new Date().toISOString() });
  if(v!=='out') return;
  const typed = session.turns.filter(t=>t.role==='me' && t.src==='typed').length;
  if(session._scopeNotedAt!=null && typed - session._scopeNotedAt < 4) return;
  session._scopeNotedAt = typed;
  setTimeout(()=>pushNote('오늘 탐구 범위와 조금 다른 이야기 같아요. 궁금하면 이야기해도 괜찮아요.' + ((session.scopeShow||[]).length ? ' 위의 [오늘 탐구 범위]에서 오늘 다루는 낱말을 볼 수 있어요.' : '')), 0);
}
// 사회·국어 등: 과업 시작 때 짧은 자료 카드. 교육과정 원문 조각을 150자 이내로 그대로 보여 준다(새 사실을 만들지 않음).
function maybePushSourceCard(){
  if(!session || session._sourceCard || !['사회','국어','과학'].includes(session.ctx.subject)) return;
  const rs = ragResults(session.ctx.std + ' ' + (session.goal||''), 6).filter(r=>['해설','고려사항','탐구활동','원문'].includes(r.chunk.kind) && (r.chunk.codes||[r.chunk.code]).some(c=>ragCodes().includes(c)));
  // (2026-12 실제 검증) 초4 과학에서 "…이를 구분하여 지도하지 않도록 한다."처럼 교사에게 하는 말(교수·학습 유의 사항)이
  // 학생 공부 자료로 떴다. 학생이 읽을 자료가 아니므로 교사 지시 문장은 고르지 않는다(없으면 카드를 띄우지 않는다).
  const forTeacher = x => /(지도(한다|하지|하도록|할\s*때|하되)|유의(한다|하여|하도록)|평가(한다|할\s*때|하도록)|도록\s*(한다|하라|함)|다루도록|안내한다|설정하였다|설정했다|기르기\s*위해)/.test(String(x && x.chunk && x.chunk.text || ''));
  const pick = rs.find(r=>!forTeacher(r)) || ragResults(session.ctx.std, 3).find(r=>!forTeacher(r));
  if(!pick) return;
  session._sourceCard = true;
  const txt = pick.chunk.text.length > 150 ? pick.chunk.text.slice(0,148).replace(/\s\S*$/,'') + '…' : pick.chunk.text;
  session.turns.push({ id:uid(), role:'note', kind:'source-card', text: CS.hideCodes(txt), src: pick.chunk.src || {} });
  renderStream();
}
function sourceCardHTML(t){
  const s = t.src||{};
  return `<div class="meta-score-card source-card"><div class="msc-title">오늘 공부 자료 — 교육과정 원문에서</div><div class="msc-note" style="font-size:13.5px;color:var(--ink)">${esc(t.text)}</div><div class="hint" style="font-size:11px">출처: ${esc(s.doc||'2022 개정 교육과정')}${s.page?` ${s.page}쪽`:''}</div></div>`;
}

/* ---------- 다음엔 이렇게 (WP5-3) ---------- */
function paintNextPlan(){
  const box = $('#np-list'); if(!box || !session) return;
  const rv = CS.strategyReview(session);
  const S = id => STRATS.find(x=>x.id===id);
  // ① 근거: 이번에 쓴 방법마다 과업 결과 흐름과 마지막 고칠 점
  const ev = rv.per.length ? rv.per.map(p=>{ const st = S(p.id); return `<div class="np-ev"><b>${st?st.emoji+' '+esc(st.label):'-'}</b><span>${p.n ? `과업 ${p.n}번: ${esc(p.flow)}` : '과업 결과 없음'}</span>${p.fix?`<small>마지막 고칠 점: ${esc(p.fix)}</small>`:''}</div>`; }).join('') : '<p class="hint">이번엔 고른 방법이 없어요.</p>';
  // ② 추천과 까닭
  const r = S(rv.rec);
  const rec = r ? `<div class="np-rec"><span class="np-tag">${rv.keep?'계속 추천':'바꾸기 추천'}</span><b>${r.emoji} ${esc(r.label)}</b><small>${esc(rv.reason)}</small></div>` : '';
  $('#np-why').innerHTML = `<div class="np-box">${ev}</div>${rec}`;
  // ③ 내가 정하기: 쓴 방법 계속 / 추천 방법 / 다른 방법
  const ids = [...new Set([...(session.strategies||[]), rv.rec].filter(Boolean))];
  const others = STRATS.map(x=>x.id).filter(id=>!ids.includes(id));
  const chip = (id, tag) => { const st = S(id); return st ? `<button type="button" class="chip np-chip ${session.nextPlan===id?'is-selected':''}" data-id="${id}">${tag?`<em>${tag}</em> `:''}${st.emoji} ${esc(st.label)}</button>` : ''; };
  box.innerHTML = ids.map(id=> chip(id, (session.strategies||[]).includes(id) ? '계속' : '추천')).join('')
    + `<details class="np-more"${others.includes(session.nextPlan)?' open':''}><summary>다른 방법 고르기</summary><div class="chip-list">${others.map(id=>chip(id,'')).join('')}</div></details>`;
  const w = $('#in-wonder'); if(w && !w.value) w.value = session.wonder || '';
  // (2차 평가, EN3 호기심) 대화 중 학습자가 물었던 궁금증을 여기서 바로 고를 수 있게 보여 준다
  const wc = $('#wonder-chips');
  if(wc){
    const qs = (session.curiosities||[]).slice(-4);
    wc.innerHTML = qs.length ? `<span class="hint">대화 중에 물었던 것:</span> ${qs.map(q=>`<button type="button" class="chip wonder-pick" data-v="${esc(q)}">💭 ${esc(q)}</button>`).join('')}` : '';
  }
}
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.wonder-pick'); if(!b) return;
  const w = $('#in-wonder'); if(w) w.value = b.dataset.v;
});
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.np-chip'); if(!b || !session) return;
  session.nextPlan = session.nextPlan===b.dataset.id ? null : b.dataset.id;
  const rv = CS.strategyReview(session);
  session.nextPlanWhy = session.nextPlan ? (session.nextPlan===rv.rec ? rv.reason : '내가 직접 골랐어요.') : null;
  paintNextPlan();
});
// 지난 공부에서 고른 "다음엔 이 방법" — 새 공부의 방법 고르기 카드에 미리 선택해 둔다
function lastNextPlan(){
  const acc = account(); if(!acc) return [];
  const prev = (acc.sessions||[]).filter(s=>!s.isSample && s.nextPlan).slice(-1)[0];
  return prev && STRATS.some(x=>x.id===prev.nextPlan) ? [prev.nextPlan] : [];
}
function lastNextPlanWhy(){
  const acc = account(); if(!acc) return '';
  const prev = (acc.sessions||[]).filter(s=>!s.isSample && s.nextPlan).slice(-1)[0];
  return prev && prev.nextPlanWhy ? prev.nextPlanWhy : '';
}
// (2026-12 실제 검증) 초4 과학을 고른 화면에 중2 사회에서 남긴 "자연재해와 환경문제의 차이는??"이 '지난번에 궁금했던 것'으로 떴다.
// 과목을 골랐으면 같은 과목에서 남긴 궁금증만 보여 준다(원리4: 목표·교과 맥락).
function lastWonder(subject){
  const acc = account(); if(!acc) return '';
  const prev = (acc.sessions||[]).filter(s=>!s.isSample && s.wonder && (!subject || ((s.ctx||{}).subject===subject))).slice(-1)[0];
  return prev ? prev.wonder : '';
}

/* ---------- 학습 목표 입력 돕기 (WP3-2, 전문가1 "좁혀 가는 장치·예시 문장") ---------- */
// (2026-12 사용자 지적 "과목별·학년별로 달라야지") 고른 학년의 학년군·고른 과목의 성취기준에서만 예시를 뽑는다.
// 과목을 안 골랐으면 예시를 만들지 않는다(예전엔 그 학년군 전 과목에서 섞여 나왔다). js/lib/goal-examples.js
let goalExOffset = null;
function goalExampleItems(){
  const band = bandOf($('#st-band').value), subj = $('#st-subject').value;
  if(goalExOffset === null) goalExOffset = new Date().toISOString().slice(0,10).split('-').reduce((a,b)=>a*31+(+b),7) % 7; // 날마다 바뀌되 같은 날엔 같게
  return CS.goalExamples(CURRICULUM_STANDARDS, { band, subj, n:3, offset:goalExOffset });
}
function prevLinkNow(subject){ const acc = typeof account==='function' ? account() : null; return acc ? CS.prevLink(acc.sessions||[], subject) : null; }
function paintGoalHelpers(){
  const box = $('#st-goal-help'); if(!box) return;
  const subjSel = $('#st-subject') && $('#st-subject').value; const pl = prevLinkNow(subjSel ? (SUBJECT_ALIAS[subjSel]||subjSel) : null);
  const w = lastWonder(subjSel ? (SUBJECT_ALIAS[subjSel]||subjSel) : null);
  const again = pl && pl.hard && pl.sameSubject ? `지난번에 헷갈린 "${trim(pl.hard, 30)}" 부분을 다시 공부하고 싶어요` : '';
  const ex = goalExampleItems();
  const ta = $('#st-topic'); if(ta) ta.placeholder = CS.goalPlaceholder(ex);
  box.innerHTML = (again ? `<button type="button" class="chip goal-ex" data-v="${esc(again)}">🔗 지난번 이어서: ${esc(trim(pl.hard,30))}</button>` : '') +
    (w ? `<button type="button" class="chip goal-ex" data-v="${esc(w)}">💭 지난번에 궁금했던 것: ${esc(trim(w,40))}</button>` : '') +
    ex.map(e=>`<button type="button" class="chip goal-ex" data-v="${esc(e.text)}" data-code="${esc(e.code)}">${esc(e.text)}</button>`).join('') +
    (ex.length ? `<button type="button" class="chip goal-more">다른 예시 보기</button>` : (subjSel ? '' : `<span class="hint" style="margin:0">과목을 고르면 그 학년·과목에 맞는 예시 문장이 나와요.</span>`));
}
// 넓은 입력이면 바로 고르지 않고 "이 중에서 어느 쪽이 궁금해요?"로 2~3개 좁혀 되묻는다
function narrowGoalChoices(cands){
  const box = $('#st-narrow'); if(!box) return false;
  const top = cands.slice(0,3); if(top.length < 2) return false;
  box.hidden = false;
  box.innerHTML = `<p class="field-label" style="margin:0 0 6px">이 중에서 어느 쪽이 궁금해요?</p><div class="chip-list">${top.map(c=>`<button type="button" class="chip narrow-pick" data-code="${esc(c.code)}">${esc(c.name)}</button>`).join('')}</div>`;
  return true;
}
document.addEventListener('click', e=>{
  const more = e.target.closest && e.target.closest('.goal-more');
  if(more){ goalExOffset = (goalExOffset||0) + 3; paintGoalHelpers(); return; }
  const g = e.target.closest && e.target.closest('.goal-ex');
  if(g){
    $('#st-topic').value = g.dataset.v; $('#st-topic').focus();
    // 예시가 성취기준에서 나온 것이면 그 성취기준을 바로 연결하고, 맞는지는 학습자가 확인한다(원리4).
    if(g.dataset.code){
      const band = bandOf($('#st-band').value), subj = $('#st-subject').value;
      const it = ((CURRICULUM_STANDARDS[band]||{})[subj]||[]).find(x=>x.code===g.dataset.code);
      if(it){ stPicks = [Object.assign({ subjKey:subj }, it)]; $('#st-narrow').hidden = true; fillStartStds(); }
    }
    return;
  }
  const np = e.target.closest && e.target.closest('.narrow-pick');
  if(np){
    const band = bandOf($('#st-band').value);
    const it = Object.entries(CURRICULUM_STANDARDS[band]||{}).flatMap(([k,arr])=>arr.map(x=>Object.assign({}, x, { subjKey:k }))).find(x=>x.code===np.dataset.code);
    if(!it) return;
    stPicks = [it]; $('#st-subject').value = it.subjKey; $('#st-narrow').hidden = true;
    if(!$('#st-topic').value.trim() || CS.isBroadGoal($('#st-topic').value)) $('#st-topic').value = `${trim(it.name,50)}`;
    fillStartStds();
  }
});

/* ---------- 수업 방식 고르기 (WP2-1): 교사 링크 ?mode= 가 있으면 그 값, 없으면 지난 선택, 기본은 한 차시 ---------- */
function paintModeToggle(){
  const box = $('#st-mode'); if(!box) return;
  const m = currentMode(); const locked = !!new URLSearchParams(location.search).get('mode');
  // 요청사항(15번째 피드백): 분(分)을 학교급에 따라 다르게 보여준다(초 40·중 45·고 50분) —
  // 학교급 선택란이 아직 안 만들어졌을 수도 있는 첫 호출을 대비해 기본값을 둔다.
  const schoolEl = $('#st-school');
  const school = (schoolEl && schoolEl.value) || '초등학교';
  const min = CS.classMinutesFor(school);
  box.innerHTML = `<span class="field-label" style="margin:0">공부 방식</span>` + Object.entries(CS.MODE_CFG).map(([k,v])=>
    `<button type="button" class="chip mode-chip ${m===k?'is-selected':''}" data-mode="${k}" ${locked && m!==k ? 'disabled title="선생님이 정한 방식이에요"' : ''}>${esc(v.label)}</button>`).join('') +
    `<span class="hint" style="margin:0">${m==='class40' ? `문제·점검을 줄여 ${min}분 안에 끝내요(학교급에 따라 달라요)` : '시간 제한 없이 모든 단계를 자세히 해요'}</span>`;
}
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.mode-chip'); if(!b || b.disabled) return;
  try{ localStorage.setItem('classMode', b.dataset.mode); }catch(_){}
  paintModeToggle();
});

/* ---------- 서술 칸 옆 마이크 (WP2-4) ---------- */
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.mic-for'); if(!b) return;
  e.preventDefault(); e.stopPropagation();
  const f = b.dataset.for ? document.getElementById(b.dataset.for) : document.querySelector(b.dataset.forSel);
  if(!f) return;
  micField = f; f.focus();
  if(typeof micLang!=='undefined' && session && session.ctx) micLang = session.ctx.subject==='영어' && f.id==='chat-input' ? micLang : 'ko-KR';
  toggleMic();
}, true);
document.addEventListener('DOMContentLoaded', ()=>{ if(!(window.SpeechRecognition || window.webkitSpeechRecognition)) document.body.classList.add('no-sr'); });

/* ---------- 정리 도구 직관성 (보완 G1, 전문가4 "정리판 기능의 직관적 파악이 어렵다") ---------- */
// 버튼만 있던 정리 도구에 "무엇을 · 어떻게"를 한 줄로 붙인다. 칸은 학습자가 채우고 AI는 재료만 준다(원리2·8).
const STRUCT_HELP = {
  table:     '표: 낱말과 뜻(또는 특징)을 칸에 직접 채워요. AI는 재료 낱말만 줘요.',
  mindmap:   '마인드맵: 가운데 낱말과 관련 낱말을 끌어서 놓고 선으로 이어요.',
  compare:   '비교표: 두 가지를 나란히 놓고 같은 점·다른 점을 내가 써요.',
  chain:     '순서 사슬: 일이 일어나는 순서대로 카드를 담아요.',
  drill:     '반복 연습 체크: 연습한 것에 하나씩 표시해요.',
  retrieval: '떠올리기 연습: 안 보고 먼저 쓰고, 그다음 정답을 확인해요.',
  checklist: '아는지 체크: 항목마다 "알아요/헷갈려요"를 눌러요.'
};
function structHelp(type){ return STRUCT_HELP[type] || ''; }

/* ---------- 이번 공부 한눈에 (WP5-1, 전문가1 "방법·어려움 해결 과정·AI 도움 정도를 함께") ---------- */
function glanceCardHTML(s){
  if(!s || !s.ctx) return '';
  const strats = (s.strategies||[]).map(id=>STRATS.find(x=>x.id===id)).filter(Boolean);
  const mine = (s.turns||[]).filter(t=>t.role==='me' && CS.srcOf(t, AUTO_ME_RE)==='typed');
  const tags = (s.reflect && s.reflect.tags) || {};
  const selfN = mine.filter(t=> tags[t.id] ? tags[t.id]==='self' : !t.delegate).length, aiN = mine.length - selfN;
  const pct = mine.length ? Math.round(selfN / mine.length * 100) : 0;
  const sup = { high:'많이', mid:'보통', low:'조금' }; const a0 = s.supportStart || 'high', a1 = s.support || a0;
  const changes = (s.strategyChangeLog||[]).length;
  const tile = (ic, t, big, sub) => `<div class="gl-tile"><span class="gl-ic" aria-hidden="true">${ic}</span><span class="gl-t">${t}</span><b class="gl-big">${big}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `<div class="widget glance"><div class="widget-head"><span class="badge-ic c-green"></span><div><h4>지난 공부 한눈에</h4><small>${esc(s.ctx.subject)} · ${esc(trim(s.ctx.std,30))} · ${esc((s.startedAt||'').slice(5,10).replace('-','/'))}</small></div></div>
    <div class="gl-grid">
      ${tile('📚', '공부 방법', strats.length ? strats.map(x=>esc(x.label)).join('<br>') : '–', changes ? `중간에 ${changes}번 바꿈` : '')}
      ${(()=>{ const pre = s.prior && s.prior.diagScore, post = s.residual && s.residual.postScore; return tile('📈', '공부 전 → 혼자 풀기', `${pre!=null?pre+'점':'–'} → ${post!=null?post+'점':'–'}`, post==null ? '혼자 풀기 전이에요' : pre!=null && post>pre ? '점수가 올랐어요' : pre!=null && post<pre ? '점수가 내려갔어요' : '같은 수준이에요'); })()}
      ${tile('🤝', '누가 이끌었나', mine.length ? `<span class="gl-split" title="파랑=나, 주황=AI"><i style="width:${pct}%"></i></span>` : '–', mine.length ? `🙋 나 ${selfN} · 🤖 AI ${aiN}` : '')}
      ${tile('🪜', 'AI 도움', a0!==a1 ? `${sup[a0]} → ${sup[a1]}` : sup[a1], a0!==a1 ? '줄었어요' : '')}
    </div>
    ${s.wonder ? `<div class="glance-row"><b>더 궁금해진 것</b><p>${esc(s.wonder)}</p></div>` : ''}
  </div>`;
}
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.info-i'); if(!b) return;
  modal(b.dataset.info, CS.TERM_INFO[b.dataset.info] || '');
});
function openDraftDiagnosis(){
  const acc = account(); if(!acc || !acc.draft) return;
  const keep = session; session = acc.draft.session;
  try{ openMyDiagnosis(); } finally { session = keep; }
}
document.addEventListener('click', e=>{ if(e.target.closest && e.target.closest('.my-diag-btn')) openMyDiagnosis(); });

/* ---------- 안내문 분량 (WP2-5): 60자 넘는 안내는 첫 문장 + 자세히 보기 ---------- */
function noteBubbleHTML(text){
  const t = String(text||'');
  if(t.length <= 60) return `<div class="bubble">${esc(t)}</div>`;
  const ss = CS.splitSentences(t); const first = ss[0] || t.slice(0,60);
  const rest = t.slice(t.indexOf(first) + first.length).trim();
  return rest ? `<div class="bubble">${esc(first)} <details class="note-more"><summary>자세히 보기</summary>${esc(rest)}</details></div>` : `<div class="bubble">${esc(t)}</div>`;
}
/* ---------- 초등 저학년 읽어 주기 (WP4-3) ---------- */
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.todo-speak'); if(!b || !window.speechSynthesis) return;
  const txt = (b.closest('.todo-line').querySelector('.todo-text')||{}).textContent || '';
  const u = new SpeechSynthesisUtterance(txt); u.lang = 'ko-KR'; u.rate = 0.95;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
});

/* ---------- 보조 출력(성찰 질문·설명·패턴 분석)도 같은 말투·추궁형·비문 방어선 (WP1-4·3-1) ---------- */
function polishAux(raw){
  let t = stripMarkdown(String(raw||'')).trim();
  t = CS.softenProbes(CS.toHaeyo(CS.koClean(t, { allowEnglish: !!(session && session.ctx && session.ctx.subject==='영어') })));
  if(CS.looksBroken(t).broken){ flag('broken', t); }
  return CS.hideCodes(t);
}

/* ---------- 아는지 체크: '알아요' 항목의 한 줄 답 저장 ---------- */
document.addEventListener('input', e=>{
  const it = e.target.closest && e.target.closest('.ck-proof'); if(!it || !session) return;
  const box = it.closest('.struct-box'); const t = box && session.turns.find(x=>x.id===box.dataset.tid);
  if(!t || !t.structured) return;
  t.structured.proof = Object.assign({}, t.structured.proof||{}, { [it.dataset.idx]: it.value });
});

/* ---------- 방법 카드가 떠 있을 때 방법 이름을 말·글로 고르기 ---------- */
function strategyFromText(v){
  const t = String(v||'');
  const M = [['rehearsal',/떠올|안\s*보고|외우|암기/],['elaboration',/예시|예를|연결/],['organization',/표|그림|정리|마인드\s*맵|도식/],['critical',/따져|비판|근거|맞는지/],['monitoring',/아는지|점검|체크/]];
  return M.filter(([,re])=>re.test(t)).map(([id])=>id);
}
/* ---------- 혼자 풀어보기: 문항마다 '맞을 것 같아요?' 고르기(움직이지 않은 막대를 50%로 계산하던 문제) ---------- */
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.res-conf [data-c]'); if(!b || !session || !session.residual) return;
  const it = session.residual.items[+b.dataset.i]; if(!it) return;
  it.c = +b.dataset.c;
  b.parentElement.querySelectorAll('[data-c]').forEach(x=>x.classList.toggle('is-selected', x===b));
  if(typeof syncResSubmit==='function') syncResSubmit();
});

/* ---------- 지난 공부와 이어 주기: 대화 시작 카드 + AI 참고 정보 ---------- */
// 자기조절 순환(돌아보기 → 다음 계획): 지난번에 내가 남긴 다짐과 어려웠던 점을 새 공부 시작에 다시 보여 준다.
function pushPrevLinkCard(){
  if(!session || session._prevLinked) return;
  const acc = account(); if(!acc) return;
  const pl = CS.prevLink((acc.sessions||[]).filter(x=>x.id!==session.id), session.ctx.subject);
  if(!pl || !(pl.promise || (pl.sameSubject && (pl.hard || pl.journal)))) return;
  session._prevLinked = true; session.prevLink = pl;
  session.turns.push({ id:uid(), role:'note', kind:'prev-link', pl });
  renderStream();
}
function prevLinkCardHTML(t){
  const pl = t.pl || {};
  const rows = [
    pl.promise ? `<div class="pl-row"><span>📝 지난번 내 다짐</span><b>“${esc(trim(pl.promise, 80))}”</b></div>` : '',
    // (2026-12 실제 화면 점검) 초4 과학 공부에 고1 사회의 '어려웠던 점·점수'가 떴다. 과목이 다르면 내용과 점수는 이어지지 않으니
    // 공부 습관에 관한 다짐만 보여 준다(원리3: 기록을 다음 공부에 쓰되 맥락이 맞게).
    pl.hard && pl.sameSubject ? `<div class="pl-row"><span>🧩 지난번에 어려웠던 점</span><b>${esc(trim(pl.hard, 60))}</b></div>` : '',
    pl.pre!=null && pl.post!=null && pl.sameSubject ? `<div class="pl-row"><span>📈 지난번 점수</span><b>공부 전 ${pl.pre}점 → 혼자 풀기 ${pl.post}점</b></div>` : ''
  ].join('');
  return `<div class="meta-score-card prev-link"><div class="msc-title">🔗 지난 공부에서 이어 가요 <span class="hint" style="font-weight:500">${esc(pl.date||'')} · ${esc(pl.subject||'')}</span></div>${rows}
    <p class="msc-note" style="margin-top:6px">오늘은 지난번 다짐을 한 번 지켜 봐요.</p></div>`;
}
// 대화 AI가 참고할 지난 공부 요약(같은 과목일 때만). 지난 내용을 다시 가르치거나 평가하지 않게 한다.
function prevLinkRule(){
  const pl = session && session.prevLink; if(!pl || !pl.sameSubject) return '';
  return `[지난 공부 연결 — 너만 참고] ${pl.date}에 같은 과목 "${trim(pl.std, 50)}"을(를) 공부했다.`
    + (pl.hard ? ` 그때 어려웠던 점: ${trim(pl.hard, 60)}.` : '')
    + (pl.promise ? ` 학습자가 남긴 다짐: "${trim(pl.promise, 80)}".` : '')
    + ' 오늘 내용과 이어지는 부분이 있으면 자연스럽게 연결하고, 다짐을 지키도록 한 번쯤 부드럽게 떠올리게 해라. 지난 내용을 다시 가르치거나 평가하지 마라.';
}

/* ---------- 지난 공부를 바탕으로 다음 공부 잇기 ----------
   지난 결과(혼자 풀기 점수·어려웠던 점·다음 계획)를 보고 ① 다시 다지기 ② 다음 내용으로 나아가기를 추천하고,
   누르면 학년·과목·성취기준·목표가 채워진 시작 화면으로 간다(고르는 건 학습자). */
function nextStdOf(pl){
  const band = bandOf(pl.grade); const arr = ((CURRICULUM_STANDARDS[band]||{})[pl.subjKey]) || [];
  const i = arr.findIndex(x=>x.code===pl.code); if(i < 0) return null;
  const nx = arr.slice(i+1).find(x=>x.code!==pl.code); return nx ? Object.assign({}, nx, { subjKey: pl.subjKey }) : null;
}
function nextStudyRecs(){
  const acc = account(); if(!acc) return { pl:null, recs:[] };
  const pl = CS.prevLink(acc.sessions||[], null); if(!pl) return { pl:null, recs:[] };
  const recs = [];
  const weak = !!pl.hard || (pl.post!=null && pl.post < 75);
  const plan = pl.plan && STRATS.find(x=>x.id===pl.plan);
  const planTxt = plan ? ` · 정해 둔 방법: ${plan.emoji} ${plan.label}` : '';
  if(weak && pl.code) recs.push({ kind:'again', icon:'🔁', title:'지난 내용 다시 다지기', sub:(pl.hard ? `지난번 어려웠던 점: ${trim(pl.hard,40)}` : `혼자 풀기 ${pl.post}점 — 한 번 더 하면 더 단단해져요`) + planTxt,
    grade:pl.grade, subjKey:pl.subjKey, code:pl.code, goal: pl.hard ? `지난번에 헷갈린 "${trim(pl.hard,30)}" 부분을 다시 공부하고 싶어요` : (pl.goal||'') });
  const nx = pl.code ? nextStdOf(pl) : null;
  if(nx) recs.push({ kind:'next', icon:'🚀', title:'다음 내용으로 나아가기', sub:`${trim(nx.name,46)}${weak ? '' : ' — 지난번 내용을 잘 해냈어요'}`, grade:pl.grade, subjKey:nx.subjKey, code:nx.code, goal:'' });
  if(!weak) recs.reverse();
  return { pl, recs };
}
function renderNextStudy(){
  const anchor = document.getElementById('home-glance'); if(!anchor) return;
  let box = document.getElementById('home-next'); if(!box){ box = document.createElement('div'); box.id = 'home-next'; anchor.insertAdjacentElement('afterend', box); }
  const { pl, recs } = nextStudyRecs();
  const acc = account();
  const deferred = acc && acc.draft && acc.draft.session && acc.draft.session.residualDeferred && !((acc.draft.session.residual||{}).result);
  if(!pl && !deferred){ box.innerHTML = ''; return; }
  box.innerHTML = `<div class="widget ns-widget"><div class="widget-head"><span class="bdg-head-ic" aria-hidden="true">🧭</span><div><h4>다음 공부 이어 가기</h4><small>${pl ? `지난 공부(${esc(pl.date)} · ${esc(pl.subject)})를 바탕으로 골라 봤어요` : ''}</small></div></div>
    ${deferred ? `<button type="button" class="ns-card warn" data-ns="residual"><span class="ns-ic">⏳</span><span><b>지난 공부의 ‘혼자 풀어보기’가 남았어요</b><small>먼저 풀면 공부 전·후를 비교할 수 있어요</small></span><span class="ns-go">이어서 풀기 →</span></button>` : ''}
    <div class="ns-grid">${recs.map((r,i)=>`<button type="button" class="ns-card" data-ns="${i}"><span class="ns-ic">${r.icon}</span><span><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span><span class="ns-go">시작 →</span></button>`).join('')}</div></div>`;
  box._recs = recs;
}
function startFromRec(r){
  window._contFrom = { kind:r.kind, code:r.code };
  show('start');
  setTimeout(()=>{
    const sc = $('#st-school'); if(sc){ sc.value = schoolOfGrade(r.grade); sc.dataset.touched = '1'; fillStartBandForSchool(); }
    const b = $('#st-band'); if(b){ b.value = r.grade; b.dataset.touched = '1'; }
    fillStartSubjects();
    const sub = $('#st-subject'); if(sub) sub.value = r.subjKey;
    const it = (((CURRICULUM_STANDARDS[bandOf(r.grade)]||{})[r.subjKey])||[]).find(x=>x.code===r.code);
    if(it){ stPicks = [Object.assign({}, it, { subjKey:r.subjKey })]; }
    if(r.goal) $('#st-topic').value = r.goal;
    fillStartStds(); paintGoalHelpers();
  }, 0);
}
document.addEventListener('click', e=>{
  const c = e.target.closest && e.target.closest('.ns-card'); if(!c) return;
  if(c.dataset.ns==='residual'){ if(typeof resumeDraft==='function') resumeDraft(); return; }
  const box = document.getElementById('home-next'); const r = box && box._recs && box._recs[+c.dataset.ns]; if(r) startFromRec(r);
});

/* ---------- 과업 답하는 방법 안내(답은 주지 않는 문장 틀·다른 소재 보기) ----------
   원리1 적응적 페이딩: AI 도움 많이 = 문장 틀 + 다른 소재 보기, 보통 = 문장 틀만, 조금 = 안내 없음. */
function taskGuideHTML(spec){
  if(!spec || !(spec.frame || spec.example)) return '';
  const sup = typeof effSupport==='function' ? effSupport() : (session && session.support) || 'high';
  if(sup==='low') return '';
  // (2026-12 어포던스) '표·그림으로 정리하기'는 정리 도구 칸을 채우는 과업이다. 입력칸에 문장을 넣는 틀을 주면 엉뚱한 행동(말로 쓰기)을 이끈다.
  const frame = spec.frame && spec.stratId!=='organization' ? `<div class="tg-row"><b>✍️ 이렇게 써 볼 수 있어요</b><button type="button" class="chip tg-frame" data-v="${esc(spec.frame)}">${esc(spec.frame)}</button><small>누르면 입력칸에 들어가요. ___에 내 생각을 채워요.</small></div>` : '';
  const ex = sup==='high' && spec.example ? `<div class="tg-row"><b>👀 다른 내용으로 든 보기</b><span class="tg-ex">${esc(spec.example)}</span><small>모양만 참고해요. 오늘 내용의 답은 내가 써요.</small></div>` : '';
  return frame || ex ? `<div class="task-guide">${frame}${ex}</div>` : '';
}
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('.tg-frame'); if(!b) return;
  const el = document.getElementById('chat-input'); if(!el || el.disabled) return;
  el.value = (el.value ? el.value + ' ' : '') + b.dataset.v; el.focus();
});

/* ---------- 과목별 대화 방식(사회·국어는 관점과 배경지식, 과학·수학은 근거와 과정) ---------- */
function subjectTalkRule(){
  const subj = String((session && session.ctx && session.ctx.subject) || '');
  if(/사회|역사|도덕/.test(subj)) return '사회 과목 대화 규칙: 정답이 하나가 아닌 물음이 많다. 학습자의 견해를 먼저 존중해 짚고, 교육과정 원문 근거에 있는 배경지식(사실·사례) 한두 가지를 짧게 덧붙여 생각할 거리를 준다. 필요하면 다른 입장(관련된 사람·집단)의 관점을 하나 소개하고 학습자 생각과 비교해 보게 한다. 사실과 의견을 구분해서 말한다.';
  if(/국어/.test(subj)) return '국어 과목 대화 규칙: 학습자의 해석을 먼저 존중하고, 글이나 문장의 근거가 되는 부분을 짚어 주며, 다른 해석도 가능함을 보여 준다.';
  if(/과학/.test(subj)) return '과학 과목 대화 규칙: 학습자의 생각을 현상·관찰과 이어 주고, 근거(관찰·실험 결과)를 바탕으로 말하게 돕는다.';
  if(/수학/.test(subj)) return '수학 과목 대화 규칙: 답보다 풀이 과정을 함께 보고, 맞게 한 단계는 분명히 칭찬한 뒤 처음 어긋난 단계 하나만 짚는다.';
  return '';
}

// 화면에 실제로 있는 자료를 가리키는 건 괜찮다: 방금 펼친 정리 도구(표·마인드맵 등), 교육과정 자료 카드
function materialOnScreen(text){
  const t = String(text||''), recent = (session && session.turns || []).slice(-4);
  if(recent.some(x=>x.structured) && /(표|그림|도표|마인드맵|사슬)/.test(t)) return true;
  if(recent.some(x=>x.kind==='source-card') && /자료|사례/.test(t) && !/(표|그래프|도표|지문|그림|사진|지도)/.test(t)) return true;
  return false;
}

/* ---------- 점수가 어떻게 나왔는지 쉽게 알려 주기(사전 확인·혼자 풀기·스스로 점검) ---------- */
function scoreLevelWord(it){
  if(it.score==null) return '채점하지 못했어요';
  if(it.type==='mcq') return it.score===100 ? '맞혔어요' : '다른 답을 골랐어요';
  return it.score>=100 ? '핵심을 모두 썼어요' : it.score>=50 ? '핵심 일부를 썼어요' : '아직 핵심이 빠졌어요';
}
function scoreWhyHTML(items, label){
  const list = items || [], v = list.filter(it=>it.score!=null);
  if(!v.length) return '';
  const total = Math.round(v.reduce((a,b)=>a+b.score,0)/v.length);
  return `<details class="why-score"><summary>🔎 ${esc(label)} 점수는 이렇게 나왔어요</summary>
    <p class="why-rule">고르는 문제는 <b>맞으면 100점</b>, 아니면 0점이에요. 쓰는 문제는 <b>핵심을 모두 쓰면 100점</b>, <b>일부만 쓰면 50점</b>, 아직이면 0점이에요. ${v.length}문제 점수의 <b>평균</b>이 내 점수예요.</p>
    <div class="why-rows">${list.map((it,i)=>`<div class="why-row"><span>${i+1}번 ${it.type==='mcq'?'고르기':'쓰기'}</span><b>${it.score==null?'-':it.score+'점'}</b><em>${esc(scoreLevelWord(it))}</em>${it.note && !/^(맞혔어요|핵심|아직 핵심|다른 답)/.test(it.note) ? `<small>${esc(trim(it.note, 90))}</small>` : ''}</div>`).join('')}</div>
    <p class="why-sum">(${v.map(it=>it.score).join(' + ')}) ÷ ${v.length} = <b>${total}점</b></p></details>`;
}
function metaWhyHTML(meta){
  const v3 = meta && meta.scoreVersion==='v3-task';
  const rules = v3
    ? ['🔍 이해 점검: 문제마다 고른 “맞을 것 같아요 / 잘 모르겠어요”가 실제 결과와 맞으면 ✓예요.', '🎒 방법 알기: 상황에 가장 알맞은 공부 방법을 고르면 ✓예요.', '🔗 연결 짓기: 이어지는 개념을 바르게 고르면 ✓, 같은 점을 맞게 쓰면 ✓예요.']
    : ['내가 쓴 답에 정해 둔 세 가지(예: 헷갈리는 곳·그 까닭·어떻게 확인할지)가 들어 있는지 봐요. 들어 있으면 ✓예요.'];
  return `<details class="why-score"><summary>🔎 결과는 이렇게 정했어요</summary><ul>${rules.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>
    <p class="why-rule">✓가 <b>하나도 없으면</b> “아직 낯설어요”, <b>일부</b>면 “해 보는 중이에요”, <b>모두</b>면 “잘 짚었어요”예요. 막대 아래 ✓ 표시를 보면 무엇 때문에 그렇게 나왔는지 알 수 있어요.</p></details>`;
}

/* ---------- 방법 알기: 상황마다 왜 그 방법이 가장 알맞은지 ----------
   이 문항의 '알맞은 방법'은 AI가 그때그때 정하는 게 아니라, 공부 방법 연구(Weinstein & Mayer의 인지전략 분류)에 맞춰 미리 정해 둔 것이다. */
function scenWhyHTML(meta){
  const task = (meta && meta.task) || (session && session.meta && session.meta.task);
  if(!task || !Array.isArray(task.scen) || !task.scen.length) return '';
  const S = id => STRATS.find(x=>x.id===id);
  const anyWrong = task.scen.some(x=>x.pick!==x.key);
  const rows = task.scen.map(x=>{ const sc = STRAT_SCENARIOS.find(y=>y.id===x.id) || {}; const right = S(x.key), mine = S(x.pick); const ok = x.pick===x.key;
    return `<div class="sw-row ${ok?'ok':''}"><div class="sw-q">💭 ${esc(sc.text||x.short||'')}</div>
      <div class="sw-a">내가 고른 방법: <b>${mine?mine.emoji+' '+esc(mine.label):'-'}</b> ${ok?'✓':''}</div>
      ${ok ? '' : `<div class="sw-a">가장 알맞은 방법: <b>${right?right.emoji+' '+esc(right.label):'-'}</b></div>`}
      <div class="sw-why">왜냐하면 ${esc(sc.why||'')}</div></div>`; }).join('');
  return `<details class="why-score"${anyWrong?' open':''}><summary>🎒 방법 알기 — 왜 그 방법이 알맞을까요?</summary>${rows}
    <p class="why-rule">다른 방법도 도움이 될 수 있어요. 다만 그 상황에서 가장 잘 맞는 방법을 공부 방법 연구에 맞춰 미리 정해 두었어요.</p></details>`;
}

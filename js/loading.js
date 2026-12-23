/* 서버에서 내 공부 기록을 불러오는 동안 보여 주는 로딩 화면(로그인·새로고침 뒤 내 공부방으로 올 때). */
(function () {
  let el = null, timer = null;
  function ensure() {
    if (el) return el;
    el = document.createElement('div');
    el.id = 'app-loader'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.hidden = true;
    el.innerHTML = '<div class="ld-card"><div class="ld-books" aria-hidden="true"><span>📘</span><span>📗</span><span>📙</span></div>'
      + '<div class="ld-text">내 공부방을 불러오는 중이에요</div><div class="ld-sub">지난 공부 기록과 배지를 가져오고 있어요</div>'
      + '<div class="ld-dots" aria-hidden="true"><i></i><i></i><i></i></div></div>';
    document.body.appendChild(el);
    return el;
  }
  // 아주 빨리 끝나면 깜빡이지 않도록 0.15초 뒤에 띄운다
  window.showLoader = function (text, sub) {
    const n = ensure();
    n.querySelector('.ld-text').textContent = text || '내 공부방을 불러오는 중이에요';
    n.querySelector('.ld-sub').textContent = sub || '지난 공부 기록과 배지를 가져오고 있어요';
    clearTimeout(timer); timer = setTimeout(() => { n.hidden = false; }, 150);
  };
  window.hideLoader = function () { clearTimeout(timer); if (el) el.hidden = true; };
})();

/* (2026-12-23 학생 사용성 평가: 초등 OP4 2.40, "로딩이 너무 느림", 15~20초 지연으로 흐름이 끊김)
   AI 답을 기다리는 말풍선(#pending)과 문항 만드는 안내([data-wait])에 기다린 시간에 따라 한 줄 안내를 붙인다.
   점 세 개만 오래 보이면 멈춘 것처럼 느껴지므로, 지금 무엇을 하는지와 거의 됐다는 것을 알려 준다(내용은 바꾸지 않음). */
(function () {
  const since = new Map();
  function msgFor(key, s) {
    if (key === 'quiz') return s >= 20 ? '문항을 꼼꼼히 확인하는 중이에요. 조금만 더 기다려 줘요.' : s >= 6 ? '내 학년에 맞게 문항을 고르고 있어요.' : '';
    return s >= 15 ? '조금만 더 기다려 줘요. 거의 다 됐어요.' : s >= 5 ? 'AI가 답을 만들고 있어요.' : '';
  }
  function tick() {
    const els = [document.getElementById('pending'), ...document.querySelectorAll('[data-wait]')].filter(Boolean);
    const seen = new Set();
    els.forEach(el => {
      const key = el.id === 'pending' ? 'pending' : el.getAttribute('data-wait');
      seen.add(key);
      if (!since.has(key)) since.set(key, Date.now());
      const m = msgFor(key, (Date.now() - since.get(key)) / 1000);
      let w = el.querySelector('.wait-msg');
      if (!m) { if (w) w.remove(); return; }
      if (!w) { w = document.createElement('span'); w.className = 'wait-msg'; w.setAttribute('aria-live', 'polite'); (el.querySelector('.bubble') || el).appendChild(w); }
      if (w.textContent !== m) w.textContent = m;
    });
    [...since.keys()].forEach(k => { if (!seen.has(k)) since.delete(k); });
  }
  setInterval(tick, 1000);
})();

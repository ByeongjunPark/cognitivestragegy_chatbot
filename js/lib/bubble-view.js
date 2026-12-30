/* AI 말풍선 보기(순수 함수). 2026-12-23 학생 사용성 평가(Table 12) 대응:
   - 읽기 부담(Reading Load): "글이 많다", "답변이 길어 가독성이 떨어짐" → 오늘 핵심 개념(session.scopeShow)이
     AI 말에 나오면 형광펜처럼 표시한다. 모델에게 마크다운을 쓰게 하지 않고(서식 규칙 유지) 화면에서만 표시한다.
   - 응답 대기(Response Waiting Time): 다 만든 답을 한꺼번에 띄우지 않고 문장 단위로 차례로 보여 준다.
     문장 검사(말투·분량·사실 검수)를 다 거친 글만 보여 주므로 내용은 바뀌지 않는다.
   입력 html은 이미 esc()를 거친 글이어야 한다. 브라우저: window.CS.*, node 테스트: globalThis.CS.* */
(function (root) {
  const CS = root.CS = root.CS || {};
  const MAX_MARKS = 2; // 한 말풍선에 형광펜은 두 군데까지만(너무 많으면 강조가 안 된다)

  const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 오늘 핵심 개념이 처음 나오는 곳을 <mark class="kp">로 감싼다(같은 개념은 한 번만).
  function markKeyTerms(html, terms) {
    const list = [...new Set((Array.isArray(terms) ? terms : []).map(t => String(t || '').trim()).filter(t => t.length >= 2))]
      .sort((a, b) => b.length - a.length);
    if (!list.length) return String(html);
    const re = new RegExp(list.map(t => escRe(escHtml(t))).join('|'), 'g');
    const used = new Set();
    return String(html).replace(re, m => {
      if (used.has(m) || used.size >= MAX_MARKS) return m;
      used.add(m);
      return `<mark class="kp">${m}</mark>`;
    });
  }

  // 문장 단위로 나눠 차례로 나타나게 한다. 문장 끝(. ? ! 뒤 공백·줄바꿈)에서만 자른다. 태그 안은 자르지 않는다.
  function revealSentences(html) {
    const s = String(html);
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '<') depth++;
      else if (c === '>') depth = Math.max(0, depth - 1);
      else if (depth === 0 && /[.?!]/.test(c) && /\s/.test(s[i + 1] || '')) {
        parts.push(s.slice(start, i + 1)); start = i + 1;
      }
    }
    if (start < s.length) parts.push(s.slice(start));
    const kept = parts.filter(p => p.trim());
    if (kept.length < 2) return s;
    return kept.map((p, k) => `<span class="rv" style="--i:${k}">${p}</span>`).join('');
  }

  Object.assign(CS, { markKeyTerms, revealSentences });
})(typeof window !== 'undefined' ? window : globalThis);

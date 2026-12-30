// 브라우저 전역(window.CS)용 파일을 node에서 불러온다(globalThis.CS)
import { pathToFileURL } from 'url';
import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
for (const f of ['js/mode-config.js', 'js/tone.js', 'js/glossary.js', 'js/lib/guards.js', 'js/lib/readability.js', 'js/lib/ladder.js', 'js/lib/goal-examples.js', 'js/lib/share-levels.js', 'js/lib/strategy-flow.js', 'js/lib/scoring.js', 'js/lib/rag.js', 'js/lib/dialogue.js', 'js/lib/bubble-view.js', 'js/badges.js']) {
  await import(pathToFileURL(path.join(decodeURIComponent(root), f)).href);
}
export const CS = globalThis.CS;
export const ROOT = decodeURIComponent(root);

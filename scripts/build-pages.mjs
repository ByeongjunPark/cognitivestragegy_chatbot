// Cloudflare Pages용 정적 파일 묶기: 학생 화면에 필요한 파일만 dist/로 복사한다.
// 저장소 루트를 그대로 올리면 api/·tools/·README·파이썬 파일까지 웹에 공개되므로 따로 고른다.
// 사용: node scripts/build-pages.mjs   (Cloudflare Pages 빌드 명령도 이것)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const INCLUDE = ['index.html', 'curriculum_standards.js', 'js', 'data'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let files = 0;
for (const item of INCLUDE) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) { console.error('없음:', item); process.exit(1); }
  fs.cpSync(src, path.join(OUT, item), { recursive: true });
}
(function count(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? count(path.join(d, f.name)) : files++; })(OUT);
// 학생 화면은 자주 바뀌므로 index.html은 캐시하지 않고, 교육과정 자료는 하루 캐시한다.
fs.writeFileSync(path.join(OUT, '_headers'), [
  '/',
  '  Cache-Control: no-cache',
  '/index.html',
  '  Cache-Control: no-cache',
  '/data/*',
  '  Cache-Control: public, max-age=86400',
  ''
].join('\n'));
console.log(`dist/ 준비 완료: 파일 ${files}개 (+ _headers)`);

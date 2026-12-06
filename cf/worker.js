// Cloudflare Workers 진입점(정적 파일 + /api). 대시보드에서 "Workers"로 저장소를 연결하면 `wrangler deploy`가 이 파일을 쓴다.
// /api/* 는 Vercel과 같은 api/*.js 를 연결층(adapt)으로 부르고, 나머지는 dist/의 정적 파일(학생 화면)을 돌려준다.
import { adapt } from './adapt.js';
import auth from '../api/auth.js';
import chat from '../api/chat.js';
import data from '../api/data.js';
import ocr from '../api/ocr.js';
import health from './health.js';

const ROUTES = {
  '/api/auth': adapt(auth),
  '/api/chat': adapt(chat),
  '/api/data': adapt(data),
  '/api/ocr': adapt(ocr),
  '/api/health': adapt(health)
};

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    const route = ROUTES[path];
    if (route) return route({ request, env });
    if (path.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: '없는 주소예요.' }), { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    return env.ASSETS.fetch(request);
  }
};

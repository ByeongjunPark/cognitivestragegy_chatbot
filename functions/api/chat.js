// Cloudflare Pages Functions 라우트 /api/chat — 실제 처리는 Vercel과 같은 api/chat.js 를 그대로 쓴다.
import handler from '../../api/chat.js';
import { adapt } from '../../cf/adapt.js';

export const onRequest = adapt(handler);

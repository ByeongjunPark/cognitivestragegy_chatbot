// Cloudflare Pages Functions 라우트 /api/ocr — 실제 처리는 Vercel과 같은 api/ocr.js 를 그대로 쓴다.
import handler from '../../api/ocr.js';
import { adapt } from '../../cf/adapt.js';

export const onRequest = adapt(handler);

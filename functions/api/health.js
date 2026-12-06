// Cloudflare Pages Functions 라우트 /api/health (Workers 배포는 cf/worker.js가 같은 cf/health.js를 쓴다)
import health from '../../cf/health.js';
import { adapt } from '../../cf/adapt.js';

export const onRequest = adapt(health);

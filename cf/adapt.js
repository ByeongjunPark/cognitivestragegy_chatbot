// Cloudflare Pages Functions ↔ Vercel(Node) 핸들러 연결층.
// api/*.js 는 Vercel 방식(handler(req, res))으로 짜여 있다. 그 코드를 고치지 않고 Cloudflare에서도
// 돌리기 위해, Cloudflare의 Request를 Vercel의 req/res와 같은 모양으로 바꿔 넘기고 결과를 Response로 돌려준다.
// (nodejs_compat 플래그로 node:crypto·node:zlib·Buffer를 쓴다 — wrangler.toml)

/** Cloudflare 환경변수(context.env)를 process.env로 옮긴다(api/_store.js 등은 process.env를 읽는다). */
function syncEnv(env) {
  if (typeof process === 'undefined' || !process.env) return;
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v === 'string' && process.env[k] !== v) process.env[k] = v;
  }
}

/** 본문을 Vercel처럼 읽는다: JSON이면 객체로, 아니면 문자열로. */
async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const text = await request.text();
  if (!text) return undefined;
  const ct = request.headers.get('content-type') || '';
  if (/json/i.test(ct) || /^[\s]*[{[]/.test(text)) {
    try { return JSON.parse(text); } catch (e) { return text; }
  }
  return text;
}

/**
 * @param {(req: object, res: object) => Promise<void>|void} handler Vercel 방식 핸들러
 * @returns {(context: { request: Request, env: object }) => Promise<Response>}
 */
export function adapt(handler) {
  return async ({ request, env }) => {
    syncEnv(env);
    const url = new URL(request.url);
    const req = {
      method: request.method,
      url: url.pathname + url.search,
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(request.headers), // 키는 소문자(Vercel/Node와 같음)
      body: await readBody(request)
    };
    return new Promise((resolve, reject) => {
      const headers = new Headers();
      let done = false;
      const finish = (body) => {
        if (done) return;
        done = true;
        // 이미 gzip으로 압축한 본문(api/_store.js sendJSON)은 Cloudflare가 다시 압축하지 않게 그대로 보낸다
        const init = { status: res.statusCode, headers };
        if (/gzip/i.test(headers.get('content-encoding') || '')) init.encodeBody = 'manual';
        resolve(new Response(body === undefined ? null : body, init));
      };
      const res = {
        statusCode: 200,
        setHeader(k, v) {
          if (Array.isArray(v)) { headers.delete(k); v.forEach(x => headers.append(k, String(x))); }
          else if (String(k).toLowerCase() === 'set-cookie') headers.append(k, String(v));
          else headers.set(k, String(v));
          return res;
        },
        getHeader(k) { return headers.get(k); },
        status(code) { res.statusCode = code; return res; },
        json(obj) {
          if (!headers.has('content-type')) headers.set('Content-Type', 'application/json; charset=utf-8');
          finish(JSON.stringify(obj));
          return res;
        },
        send(body) { finish(body); return res; },
        end(body) { finish(body); return res; }
      };
      Promise.resolve()
        .then(() => handler(req, res))
        .then(() => finish(undefined)) // 응답을 쓰지 않고 끝난 경우(빈 응답)
        .catch((e) => {
          if (done) return;
          console.error('[cf-adapt]', e && e.message);
          reject(e);
        });
    });
  };
}

# Cloudflare Pages로 배포하기

Vercel 대신 Cloudflare Pages에 올리는 방법이다. 서버 코드(`api/*.js`)는 그대로 두고, Cloudflare용 연결층(`cf/adapt.js`)과 라우트(`functions/api/*.js`)가 같은 코드를 부른다. Vercel 배포도 계속 쓸 수 있다.

## 1. 프로젝트 만들기 (대시보드, 한 번만)

요즘 Cloudflare 화면에서 저장소를 가져오면 **Workers** 프로젝트가 만들어진다. 저장소는 이 방식에 맞춰져 있다(`wrangler.toml`의 `main = "cf/worker.js"`).

1. [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Import a repository**(Git 연결)
2. GitHub 저장소 `cognitivestragegy_chatbot`를 고른다.
3. 설정은 기본값 그대로 둔다.
   | 항목 | 값 |
   |---|---|
   | Build command | (비워 둠 — `wrangler.toml`의 `[build]`가 `node scripts/build-pages.mjs`를 알아서 실행) |
   | Deploy command | `npx wrangler deploy` (기본값) |
4. **Deploy**. 이후 `main`에 푸시할 때마다 자동으로 다시 배포된다.

- Worker 이름은 `wrangler.toml`의 `name`(`cognitivestragegy-chatbot`)과 같게 둔다. 대시보드에서 다른 이름으로 만들었고 배포 로그에 이름이 다르다는 오류가 나면, `wrangler.toml`의 `name`을 대시보드 이름으로 바꿔 푸시한다.
- 빌드 로그에 `pip install`(파이썬 패키지 설치)이 길게 나오는 것은 저장소의 `requirements.txt`(옛 파이썬 버전용) 때문이며 배포에는 영향이 없다.
- (Pages로 만든 경우) Build command `node scripts/build-pages.mjs`, Build output directory `dist`. `functions/api/*.js`가 같은 서버 코드를 쓴다.

## 2. 환경변수 넣기

Worker 화면 → **Settings → Variables and Secrets** → **+ Add**로 하나씩 넣는다(비밀값은 *Secret*으로). Vercel에 넣어 두었던 값을 그대로 옮기면 된다.

| 이름 | 필수 | 내용 |
|---|---|---|
| `UPSTAGE_API_KEY` | 필수 | Upstage(Solar) API 키 |
| `AUTH_SECRET` | 필수 | 로그인 토큰 서명용 긴 임의 문자열. **Vercel과 같은 값**이면 기존 로그인 상태가 이어진다 |
| 저장소 ① `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID` | 둘 중 하나 | Google 시트 저장소(손글씨 인식 Vision도 같이 씀) |
| 저장소 ② `KV_REST_API_URL`, `KV_REST_API_TOKEN` (또는 `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) | 둘 중 하나 | Upstash Redis |
| `PIN_ITERATIONS` | 선택 | 무료 플랜이면 `10000` (아래 3) |

- 같은 시트·같은 Upstash를 쓰면 **기존 계정과 학습 기록이 그대로** 보인다.
- Upstash를 Vercel 연동(Marketplace)으로 만들었다면 [console.upstash.com](https://console.upstash.com)에 같은 계정으로 들어가 DB의 REST URL·토큰을 확인한다. Vercel이 막혀도 DB는 Upstash에 남아 있다(Vercel 쪽에서 지우지 않았다면).
- Secret은 저장하는 즉시 반영된다. 반영이 안 되면 **Deployments**에서 다시 배포한다.

## 3. 무료 플랜 주의 (CPU 10ms)

Cloudflare 무료 플랜은 요청 하나당 CPU 시간을 **10ms**로 제한한다. 그림 비밀번호 해시(PBKDF2 120,000회)는 로그인·가입 한 번에 약 60~70ms가 걸려(로컬 측정) 무료 플랜에서는 **오류 1102**가 날 수 있다.

- **권장**: Workers **유료 플랜(월 $5, CPU 30초)**. 한 반이 동시에 쓰는 수업 상황에도 안정적이다.
- **무료로 쓸 때**: `PIN_ITERATIONS=10000`을 넣는다. 그 뒤 **새로 만드는 계정**부터 적용된다(해시 반복 횟수를 비밀번호 기록에 함께 적어 두므로 나중에 값을 바꿔도 기존 계정 로그인은 그대로 된다). 예전 계정(120,000회)은 무료 플랜에서 로그인이 막힐 수 있으니, 그 경우 선생님 화면에서 비밀번호를 초기화하거나 유료 플랜을 쓴다. 그림 비밀번호는 10번 틀리면 10분 잠금이 주된 보호 장치라 반복 횟수를 줄여도 위험은 작다.
- Google 시트 저장소는 기록이 많아질수록 읽기·쓰기 처리 시간이 늘어난다. 무료 플랜에서 저장이 자주 실패하면 유료 플랜이나 Upstash를 쓴다.

## 4. 배포 확인

배포 주소(예: `https://cognitivestragegy-chatbot.<계정>.workers.dev`) 뒤에 `/api/health`를 붙여 연다.

```json
{"ok":true,"store":"sheets","authSecret":"설정됨","upstageKey":"설정됨","pinIterations":120000,
 "runtime":{"pin":true,"gzip":true,"hmac":true,"zlib":true}}
```

- `ok`가 `true`면 준비 완료. 비밀값 자체는 보여 주지 않는다.
- `store`가 "없음…"이면 저장소 변수, `authSecret`·`upstageKey`가 "없음"이면 그 변수를 확인한다.
- 화면에서 새 이름으로 가입 → 공부 하나 시작 → AI 응답이 나오면 끝.

## 5. 명령줄로 배포(선택)

```bash
npm run build:pages            # dist/ 만들기(학생 화면에 필요한 파일만)
npx wrangler login             # 처음 한 번
npx wrangler deploy            # 빌드(dist/) 후 Worker로 올림
```

로컬 실행: 저장소 루트에 `.dev.vars`(커밋 금지, `.gitignore`에 있음)를 만들고 위 환경변수를 `이름=값`으로 적은 뒤 `npx wrangler dev` → http://127.0.0.1:8787

## 6. 구성

| 파일 | 역할 |
|---|---|
| `cf/worker.js` | Workers 진입점: `/api/*`는 `api/*.js`(Vercel과 같은 코드), 나머지는 `dist/` 정적 파일 |
| `functions/api/{auth,chat,data,ocr}.js` | (Pages로 만든 경우) 같은 `api/*.js`를 부르는 라우트 |
| `cf/health.js` | `/api/health` 배포 점검(설정 여부·런타임 기능) |
| `cf/adapt.js` | Cloudflare Request ↔ Vercel req/res 변환, 환경변수를 `process.env`로 |
| `scripts/build-pages.mjs` | `index.html`·`js/`·`data/`·`curriculum_standards.js`만 `dist/`로 복사(서버 코드·도구는 웹에 올리지 않음) |
| `wrangler.toml` | Worker 이름·진입점·정적 파일 폴더·배포 전 빌드·`nodejs_compat` |

검증(2026-12-06): `wrangler deploy --dry-run`(빌드 자동 실행·묶음 54KB)과 Cloudflare 로컬 런타임(`wrangler dev`·`wrangler pages dev`, workerd)에서 가입·중복 가입 거절·비밀번호 틀림·로그인·기록 저장·`sendBeacon` 임시 저장·gzip 응답 읽기·`/api/chat`의 Upstage 전달을 확인했다. 연결층과 비밀번호 호환은 `tests/cf-adapt.test.mjs`.

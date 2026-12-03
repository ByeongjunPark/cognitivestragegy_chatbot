// 실제 배포 서버(로그인·/api/chat의 실제 Solar 모델)에 이 저장소의 화면 파일을 끼워 연다. 배포 전 코드를 실제 모델로 검증할 때 쓴다.
// 사용: npm i playwright-core 뒤 node tools/student-agent/live-open.mjs (가입·AI 호출 점검)
// 배포 서버(metacog)에 로컬 새 화면 파일을 끼워 열고, 가입 → /api/chat 실제 호출이 되는지 확인한다.
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright-core';

import { fileURLToPath } from 'url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const BASE_URL = process.env.LIVE_BASE || 'https://metacog-chatbot.vercel.app';
const BASE = BASE_URL;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };

export async function openApp(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('micNotice', '1'); } catch (e) {} });
  // 화면 파일(index.html, js/**, data/**, curriculum_standards.js)은 로컬 새 버전으로, /api/** 는 실제 서버로
  await ctx.route(url => { const u = new URL(url); return u.origin === BASE && !u.pathname.startsWith('/api/'); }, async route => {
    const u = new URL(route.request().url());
    const f = path.join(REPO, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.continue();
    await route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage();
  return { ctx, page };
}

if (process.argv[1].endsWith('live-open.mjs')) {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const { page } = await openApp(browser);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE + '/');
  console.log('dialogue loaded:', await page.evaluate(() => typeof CS !== 'undefined' && typeof CS.answerRevealLevel === 'function'));
  const nick = 'r2t' + Math.random().toString(36).slice(2, 8);
  await page.click('#auth-tabs button[data-t="signup"]');
  await page.fill('#au-nick', nick);
  for (const p of ['🍎', '🐶', '🚀', '⭐']) await page.click(`#palette button[data-p="${p}"]`);
  await page.click('#auth-go'); await page.waitForTimeout(400);
  if (await page.evaluate(() => typeof reels !== 'undefined' && reels.every(v => !v))) { for (const p of ['🍎', '🐶', '🚀', '⭐']) await page.click(`#palette button[data-p="${p}"]`); await page.click('#auth-go'); }
  await page.waitForFunction(() => document.querySelector('.screen.is-active')?.dataset.screen === 'home', null, { timeout: 60000 }).catch(() => {});
  console.log('screen:', await page.evaluate(() => document.querySelector('.screen.is-active')?.dataset.screen), 'nick', nick);
  const r = await page.evaluate(async () => {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ model: 'solar-pro4', messages: [{ role: 'user', content: '안녕? 한 문장으로 답해.' }] }) });
    return { status: res.status, body: (await res.text()).slice(0, 300) };
  });
  console.log('api/chat:', r.status, r.body);
  console.log('page errors:', errs.slice(0, 5));
  await browser.close();
}

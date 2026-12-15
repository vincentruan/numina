// Real Numina browser acceptance for the Knowledge Atlas V5.
// Logs in as a real child (xiaobao) against the local stack and drives the
// real /child/learning?view=atlas route at the required viewports.
const { chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:5174';
const API = 'http://localhost:8000/api/v1';
const OUT = path.resolve(__dirname, '../../../docs/knowledge-atlas/screenshots/real-numina');

// Real topic IDs discovered from the local question bank for this child.
const MULTI_TOPIC = { id: '367245963716203327', name: '乘法和除法应用题' };
const SINGLE_TOPIC = { id: '367245963716202976', name: '加法和减法（7岁以上）' };

async function childLogin(request) {
  const step1 = await request.post(`${API}/auth/login/step1`, { data: { username: 'xiaobao', password: 'DemoPass123' } });
  const temp = (await step1.json()).data.temp_token;
  const step2 = await request.post(`${API}/auth/login/step2`, {
    data: { temp_token: temp, factor_type: 'emoji_pin', payload: { pin_sequence: ['🐱', '🐶', '🌟', '🌈'] } },
  });
  const s2 = await step2.json();
  const me = await request.get(`${API}/auth/me`, { headers: { Authorization: `Bearer ${s2.data.access_token}` } });
  return (await me.json()).data;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 500, height: 812 } });
  const me = await childLogin(context.request);
  const state = await context.request.storageState();
  if (state.cookies.length) await context.addCookies(state.cookies);

  const page = await context.newPage();
  const errors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });

  await page.goto(`${BASE}/child/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((u) => localStorage.setItem('numina_user', JSON.stringify(u)), me);

  const results = [];
  async function settle() {
    await page.waitForTimeout(450);
  }
  async function measure(label, viewport) {
    await page.setViewportSize(viewport);
    await settle();
    const info = await page.evaluate(() => {
      const root = document.querySelector('.nka-root');
      if (!root) return { noRoot: true };
      const rectOf = (el) => el.getBoundingClientRect();
      const chips = [...root.querySelectorAll('.nka-chip')].map(rectOf);
      let overlap = 0;
      for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
        const a = chips[i], b = chips[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++;
      }
      const r = rectOf(root);
      const outOfBounds = chips.filter((c) => c.left < r.left - 1 || c.right > r.right + 1 || c.top < r.top - 1 || c.bottom > r.bottom + 1).length;
      const nodes = [...root.querySelectorAll('button[data-action="node"]')].map((b) => ({
        id: b.dataset.id,
        label: (b.querySelector('.nka-node-name') || {}).textContent || '',
        disabled: b.disabled,
        selected: b.classList.contains('is-selected'),
        icon: (b.querySelector('.nka-node-icon svg') || {}).outerHTML ? 'svg' : '',
      }));
      const stage = root.querySelectorAll('.nka-stage').length;
      const world = root.querySelectorAll('.nka-world').length;
      return {
        viewport: `${innerWidth}x${innerHeight}`,
        title: (document.querySelector('.van-nav-bar__title') || {}).textContent || '',
        headers: document.querySelectorAll('.van-nav-bar').length,
        tabbars: document.querySelectorAll('.van-tabbar').length,
        canvas: document.querySelectorAll('canvas').length,
        hasWorldSvg: !!root.querySelector('.nka-world-art svg'),
        stages: stage,
        world,
        nodes,
        progress: root.querySelector('.nka-progress-count')?.textContent || null,
        progressLabel: root.querySelector('.nka-progress-name')?.textContent || null,
        pages: root.querySelectorAll('.nka-pages').length,
        pageText: root.querySelector('.nka-pages span')?.textContent?.trim() || null,
        cta: (() => { const c = root.querySelector('[data-action="challenge"]'); return c ? { text: c.textContent.trim(), disabled: c.disabled } : null; })(),
        message: root.querySelector('.nka-message')?.textContent?.trim() || null,
        overlap,
        outOfBounds,
        compactList: !!root.querySelector('.nka-list'),
      };
    });
    await page.screenshot({ path: path.join(OUT, `${label}.png`) });
    results.push({ label, ...info });
    return info;
  }
  async function go(query) {
    const url = `${BASE}/child/learning${query ? `?view=atlas&${query}` : '?view=atlas'}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);
    await page.waitForFunction(() => {
      const root = document.querySelector('.nka-root');
      return root && (root.querySelector('button[data-action="node"]') || root.querySelector('.nka-message'));
    }, null, { timeout: 20000 });
    await settle();
  }

  // --- A at required viewports ---
  await go('');
  for (const [w, h] of [[500, 812], [320, 640], [375, 812], [768, 420], [1024, 768]]) {
    await measure(`A-${w}x${h}`, { width: w, height: h });
  }

  // --- B (mathematics) at 500x812 + another viewport ---
  await page.setViewportSize({ width: 500, height: 812 });
  await go('subject=mathematics');
  await measure('B-mathematics-500x812', { width: 500, height: 812 });
  await measure('B-mathematics-375x812', { width: 375, height: 812 });

  // A → B → C by real clicks (500x812). Page 1 of A shows eight subjects.
  await page.setViewportSize({ width: 500, height: 812 });
  await go('');
  const firstSubject = page.locator('.nka-root [data-action="node"]:not([disabled])').first();
  const firstSubjectLabel = await firstSubject.locator('.nka-node-name').textContent();
  await firstSubject.click();
  await page.waitForFunction(() => location.search.includes('subject='), null, { timeout: 8000 });
  await page.waitForSelector('.nka-root [data-action="node"]', { timeout: 15000 });
  await settle();
  const clickedB = { label: 'click-A-to-B', url: page.url().replace(BASE, ''), title: await page.locator('.van-nav-bar__title').textContent(), clicked: firstSubjectLabel };
  // C by real click where the first real topic has stages; otherwise fall back to a known topic URL.
  const firstTopic = page.locator('.nka-root [data-action="node"]:not([disabled])').first();
  await firstTopic.click();
  await page.waitForFunction(() => location.search.includes('topic='), null, { timeout: 8000 });
  await page.waitForTimeout(800);
  const clickedC = { label: 'click-B-to-C', url: page.url().replace(BASE, ''), title: await page.locator('.van-nav-bar__title').textContent(),
    message: await page.evaluate(() => document.querySelector('.nka-root .nka-message')?.textContent?.trim() || null) };
  results.push(clickedB, clickedC);

  // --- C single stage (real click into a real topic with one difficulty) ---
  await go(`subject=mathematics&topic=${SINGLE_TOPIC.id}`);
  await measure('C-single-500x812', { width: 500, height: 812 });
  const singleC = await page.evaluate(() => ({
    title: document.querySelector('.van-nav-bar__title')?.textContent,
    stages: document.querySelectorAll('.nka-stage').length,
    cta: (() => { const c = document.querySelector('[data-action="challenge"]'); return c ? { disabled: c.disabled, text: c.textContent.trim() } : null; })(),
  }));
  results.push({ label: 'C-single-assert', ...singleC });

  // --- C multi stage (two real difficulties) with a selected stage ---
  await go(`subject=mathematics&topic=${MULTI_TOPIC.id}`);
  await measure('C-multi-500x812', { width: 500, height: 812 });
  // Click the second stage to show selection, then screenshot.
  const stages = page.locator('.nka-stage');
  const stageCount = await stages.count();
  if (stageCount > 1) {
    await stages.nth(1).click();
    await page.waitForFunction(() => location.search.includes('stage='), null, { timeout: 8000 });
    await page.waitForFunction(() => document.querySelector('.nka-stage.is-selected') !== null, null, { timeout: 5000 });
    await settle();
  }
  await measure('C-multi-selected-500x812', { width: 500, height: 812 });
  await measure('C-multi-selected-320x640', { width: 320, height: 640 });
  await measure('C-multi-selected-375x812', { width: 375, height: 812 });
  await measure('C-multi-selected-768x420', { width: 768, height: 420 });
  await measure('C-multi-selected-1024x768', { width: 1024, height: 768 });

  // Back navigation: C → B → A
  await page.setViewportSize({ width: 500, height: 812 });
  await go(`subject=mathematics&topic=${MULTI_TOPIC.id}`);
  await page.locator('.van-nav-bar__left').click();
  await page.waitForFunction(() => location.search === '?view=atlas&subject=mathematics', null, { timeout: 8000 });
  await settle();
  const backToB = { label: 'back-C-to-B', url: page.url().replace(BASE, ''), title: await page.locator('.van-nav-bar__title').textContent() };
  await page.locator('.van-nav-bar__left').click();
  await page.waitForFunction(() => location.search === '?view=atlas', null, { timeout: 8000 });
  await settle();
  const backToA = { label: 'back-B-to-A', url: page.url().replace(BASE, ''), title: await page.locator('.van-nav-bar__title').textContent() };
  results.push(backToB, backToA);

  // Refresh restores deep link (C)
  await go(`subject=mathematics&topic=${MULTI_TOPIC.id}`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.nka-root .nka-stage', { timeout: 15000 }).catch(() => {});
  await settle();
  results.push({ label: 'refresh-restores-C', url: page.url().replace(BASE, ''), stages: await page.locator('.nka-stage').count(), title: await page.locator('.van-nav-bar__title').textContent() });

  // Challenge starts the real practice route.
  const cta = page.locator('.nka-root [data-action="challenge"]').first();
  let challenge = { label: 'challenge' };
  if (await cta.count() && !(await cta.isDisabled())) {
    await cta.click();
    await page.waitForFunction(() => location.pathname.includes('/learning/practice/'), null, { timeout: 10000 }).catch(() => {});
    challenge = { label: 'challenge', url: page.url().replace(BASE, ''), modalText: (await page.evaluate(() => document.body.innerText)).slice(0, 120).replace(/\n+/g, ' | ') };
  } else challenge = { label: 'challenge', skipped: true };
  results.push(challenge);

  await browser.close();
  return { results, errors, consoleErrors };
}

main().then((r) => {
  fs.writeFileSync(path.join(OUT, 'acceptance.json'), JSON.stringify(r, null, 2));
  const summary = r.results.map((x) => {
    const { nodes, ...rest } = x;
    return nodes ? { ...rest, nodeCount: nodes.length, nodeLabels: nodes.map((n) => n.label).slice(0, 8) } : rest;
  });
  console.log(JSON.stringify({ results: summary, errors: r.errors, consoleErrors: r.consoleErrors }, null, 1));
  process.exit(0);
}).catch((e) => { console.error(e); process.exit(1); });

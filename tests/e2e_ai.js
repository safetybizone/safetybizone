// Safetybiz AI (Phase 1) in the browser, on the local test copy with the mock Claude server (see tests/seed_026.sql).
// node tests/e2e_ai.js [screenshot folder]
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8787/', OUT = process.argv[2] || '/tmp';
const C1 = '00000000-0000-0000-0000-0000000000c1';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function login(b, email, vp = { width: 1280, height: 900 }) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 }), pg = await ctx.newPage();
  pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  await pg.goto(BASE); await pg.fill('#lg-e', email); await pg.fill('#lg-p', 'test-pass'); await pg.click('#login button[type=submit]');
  await pg.waitForSelector('.shell', { timeout: 15000 }); await pg.waitForTimeout(800); return pg;
}
const go = async (pg, h) => { await pg.evaluate((x) => (location.hash = x), h); await pg.waitForTimeout(700); };
(async () => {
  const b = await chromium.launch();
  // ---- superadmin ----
  const pg = await login(b, 'clare@safetybiz.test');
  ok(await pg.locator('aside a.nv', { hasText: 'Safetybiz AI' }).count() === 1, 'superadmin has Safetybiz AI in the menu');
  await go(pg, '#/ai');
  ok(await pg.locator('.aiintro').count() === 1, 'ask page shows the introduction');
  ok(await pg.locator('.aiside .chipbtn').count() === 6, 'six suggested questions');
  await pg.click('.aiside .chipbtn >> nth=0');
  ok(await pg.locator('.aia.busy').count() === 1, 'shows that it is working');
  await pg.waitForSelector('.aia:not(.busy) .who', { timeout: 20000 });
  const ans = pg.locator('.aia').last();
  ok(await ans.locator('table.aitbl tbody tr').count() === 5, 'answer table has 5 certificate rows');
  ok(await ans.locator('a[href^="#/site/"]').count() >= 5, 'site names link to the site');
  ok(await ans.locator('a[href^="#/client/"]').count() >= 5, 'organisation names link to the organisation');
  ok(await ans.locator('button[data-act=svNew]').count() === 3, 'Start job buttons only for Safetybiz services (3)');
  ok(await ans.locator('a[href*="evil"]').count() === 0 && (await ans.innerText()).includes('bad'), 'outside links are shown as plain text');
  ok(await pg.locator('.aia script').count() === 0 && (await ans.innerText()).includes('<script>'), 'HTML in an answer is shown as text, not run');
  ok((await ans.locator('.aisrc').innerText()).includes('Read 10 records'), 'answer says how many records it read');
  ok(await pg.locator('.aiq').count() === 1, 'question shown as a bubble');
  await pg.evaluate(() => scrollTo(0, 0)); await pg.waitForTimeout(400);
  await pg.screenshot({ path: OUT + '/01-ask.png', fullPage: true });
  // Start job opens the New service job form for that site and service
  await ans.locator('button[data-act=svNew]').first().click(); await pg.waitForTimeout(600);
  ok(await pg.locator('#modal.on').count() === 1, 'Start job opens the new service job form');
  await pg.screenshot({ path: OUT + '/02-start-job.png' });
  await pg.keyboard.press('Escape'); await pg.evaluate(() => { const m = document.querySelector('#modal'); m.classList.remove('on'); m.innerHTML = ''; });
  // follow-up question keeps the conversation
  await pg.fill('#ai-q', 'And which of those are at ZK Group?'); await pg.keyboard.press('Enter');
  await pg.waitForFunction(() => document.querySelectorAll('.aia:not(.busy)').length === 2, null, { timeout: 20000 });
  ok(await pg.locator('.aiq').count() === 2, 'Enter sends a follow-up');
  const reqs = require('/tmp/ai_requests.json'), last = reqs[reqs.length - 2].body;
  ok(last.messages.length === 3 && last.messages[0].content === 'What is expiring in the next 60 days, and what could we offer?', 'follow-up sends the earlier conversation');
  ok(last.model === 'claude-opus-5-5' && last.fallbacks === 'default' && last.output_config.effort === 'medium', 'Claude Opus 5.5, medium effort, fallbacks on');
  ok(reqs.every((r) => r.headers.key === 'test-key'), 'API key is sent by the server function, never the browser');
  // ---- AI summary on the organisation ----
  await go(pg, `#/client/${C1}/overview`);
  ok(await pg.locator('.aisum').count() === 1, 'organisation overview has the AI summary card');
  await pg.click('.aisum button[data-act=aiSum]');
  await pg.waitForSelector('.aisum .aimd', { timeout: 20000 });
  const sum = await pg.locator('.aisum').innerText();
  ok(sum.includes('Overall: Red') && sum.includes('Where the legal risk is') && sum.includes('What Safetybiz can offer'), 'summary has verdict, risks and offers');
  ok(/Written/.test(sum) && /Clare Wilson/.test(sum), 'summary says when and who wrote it');
  ok(await pg.locator('.aisum button[data-act=svNew]').count() >= 1, 'summary has Start job buttons');
  await pg.screenshot({ path: OUT + '/03-client-summary.png', fullPage: true });
  await pg.reload(); await pg.waitForSelector('.shell'); await go(pg, `#/client/${C1}/overview`); await pg.waitForTimeout(800);
  ok(await pg.locator('.aisum .aimd').count() === 1, 'summary is kept after reloading');
  // Draft email goes to Ask with a prepared question
  await pg.click('.aisum button[data-act=aiEmail]');
  await pg.waitForSelector('.aia:not(.busy) .who', { timeout: 20000 });
  ok((await pg.locator('.aiq').first().innerText()).startsWith('Draft a short, friendly email to ZK Group'), 'Draft email asks Safetybiz AI for an email');
  // ---- usage and settings ----
  await go(pg, '#/ai/settings');
  const st = await pg.locator('.stats').innerText();
  ok(/Questions this month\s*3/.test(st) && /Client summaries this month\s*1/.test(st), 'usage counts questions and summaries');
  ok(await pg.locator('table.stack tbody tr').count() === 4, 'activity log lists all 4 requests');
  await pg.screenshot({ path: OUT + '/04-settings.png', fullPage: true });
  await pg.fill('#ai-cap', '0.05'); await pg.click('[data-act=aiSetSave]'); await pg.waitForTimeout(700);
  await go(pg, '#/ai'); await pg.click('[data-act=aiNew]'); await pg.waitForTimeout(300);
  ok((await pg.locator('.aichat .pwbar').innerText()).includes('spending cap'), 'ask page warns when the cap is reached');
  await pg.fill('#ai-q', 'Anything overdue?'); await pg.keyboard.press('Enter');
  await pg.waitForSelector('.aia.err', { timeout: 20000 });
  ok((await pg.locator('.aia.err').innerText()).includes('spending cap'), 'at the cap the question is refused');
  await go(pg, '#/ai/settings'); await pg.fill('#ai-cap', '75'); await pg.uncheck('#ai-on'); await pg.click('[data-act=aiSetSave]'); await pg.waitForTimeout(700);
  await go(pg, '#/ai');
  ok((await pg.locator('.aichat .pwbar').innerText()).includes('switched off'), 'switched off is shown');
  await go(pg, '#/ai/settings'); await pg.check('#ai-on'); await pg.click('[data-act=aiSetSave]'); await pg.waitForTimeout(700);
  ok(pg.errs.length === 0, 'no browser errors for the superadmin' + (pg.errs.length ? ': ' + pg.errs.join(' | ') : ''));
  // ---- mobile ----
  const mb = await login(b, 'clare@safetybiz.test', { width: 390, height: 844 });
  await go(mb, '#/ai'); await mb.click('.aiside .chipbtn >> nth=1'); await mb.waitForSelector('.aia:not(.busy) .who', { timeout: 20000 });
  const w = await mb.evaluate(() => document.documentElement.scrollWidth);
  ok(w <= 400, 'no sideways scrolling on a phone (' + w + 'px)');
  await mb.screenshot({ path: OUT + '/05-mobile.png', fullPage: false });
  // ---- everyone else ----
  for (const [email, who] of [['admin@safetybiz.test', 'Safetybiz administrator'], ['owner@zkgroup.test', 'company administrator']]) {
    const p = await login(b, email);
    ok(await p.locator('aside a.nv', { hasText: 'Safetybiz AI' }).count() === 0, who + ' has no Safetybiz AI menu');
    await go(p, '#/ai'); ok(await p.locator('.aichat').count() === 0, who + ' cannot open the Ask page');
    if (email.startsWith('admin')) { await go(p, `#/client/${C1}/overview`); ok(await p.locator('.aisum').count() === 0, who + ' sees no AI summary'); }
  }
  console.log(`${pass} of ${pass + fail} passed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();

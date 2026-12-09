const { chromium } = require('playwright');
const BASE = 'http://localhost:8787/', OUT = '/home/user/shots/';
let pass = 0, fail = 0; const errs = [];
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
async function login(b, email, w = 1280, h = 900) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(email + ': ' + e.message));
  await pg.goto(BASE); await pg.fill('#lg-e', email); await pg.fill('#lg-p', 'test-pass'); await pg.click('#login button[type=submit]');
  await pg.waitForSelector('.shell', { timeout: 15000 }); await pg.waitForTimeout(600); return pg;
}
const go = async (pg, h) => { await pg.evaluate((x) => (location.hash = '#/' + x), h); await pg.waitForTimeout(700); };
async function printPopup(pg, sel, file) {
  await pg.evaluate(() => { window.print = () => {}; });
  const [pop] = await Promise.all([pg.context().waitForEvent('page'), pg.click(sel)]);
  await pop.waitForLoadState(); await pop.evaluate(() => { window.print = () => {}; }); await pop.waitForTimeout(400);
  await pop.screenshot({ path: OUT + file, fullPage: true }); const t = await pop.content(); await pop.close(); return t;
}
(async () => {
  const b = await chromium.launch();
  // Superadmin
  const sa = await login(b, 'clare@safetybiz.test');
  const nav = await sa.locator('.navs').innerText();
  check('Safetybiz menu keeps Topic library', nav.includes('Topic library'));
  check('Safetybiz menu has Template library', nav.includes('Template library'));
  await go(sa, 'templates'); await sa.click('[data-act=lbTab][data-v=shop]'); await sa.waitForSelector('.lbtiles');
  check('three area tiles', (await sa.locator('.lbt').count()) === 3);
  check('all 45 templates listed', (await sa.locator('.page').innerText()).includes('45 templates'));
  await sa.screenshot({ path: OUT + '01-library-safetybiz.png' });
  await sa.click('.lbt:has-text("Fire safety")'); await sa.waitForTimeout(300);
  check('fire filter shows 14', (await sa.locator('.page').innerText()).includes('14 templates'));
  await sa.screenshot({ path: OUT + '02-fire-safety.png' });
  const fra = await printPopup(sa, 'tr:has-text("Fire risk assessment") [data-act=lbPrint]', '03-fra-print.png');
  check('FRA print has action plan', fra.includes('Action plan') && fra.includes('Means of escape'));
  await printPopup(sa, 'tr:has-text("Fire alarm service record") [data-act=lbPrint]', '04-fire-alarm-service.png');
  await printPopup(sa, 'tr:has-text("Emergency lighting service") [data-act=lbPrint]', '05-emergency-lighting-service.png');
  // edit and publish a new version
  await sa.click('tr:has-text("Weekly fire alarm test log") td[data-l=Template]'); await sa.waitForSelector('#le-t');
  await sa.screenshot({ path: OUT + '06-edit-template.png' });
  await sa.check('#le-newv'); await sa.fill('#le-note-v', 'Added a column for the alarm receiving centre signal');
  await sa.fill('#le-cols', 'Date and time\nCall point no.\nLocation\nAlarm heard in all areas (Y/N)\nAlarm receiving centre got the signal (Y/N)\nFault found\nAction taken\nTested by');
  await sa.click('[data-act=lbSave]'); await sa.waitForTimeout(800);
  const txt = await sa.locator('.page').innerText();
  check('new version shows as Updated', txt.includes('Recently updated') && txt.includes('v2'));
  // add a new template
  await sa.click('.page [data-act=lbEdit]:has-text("Add template")'); await sa.waitForSelector('#le-t');
  await sa.fill('#le-t', 'Gas safety check log'); await sa.selectOption('#le-area', 'Fire safety'); await sa.selectOption('#le-kind', 'Log');
  await sa.waitForSelector('#le-cols'); await sa.fill('#le-cols', 'Date\nAppliance\nEngineer\nGas Safe no.\nResult'); await sa.fill('#le-freq', 'Yearly');
  await sa.click('[data-act=lbSave]'); await sa.waitForTimeout(800);
  check('superadmin adds a template', (await sa.locator('.page').innerText()).includes('Gas safety check log'));
  await go(sa, 'topics'); check('Topic library page unchanged', (await sa.locator('.page h2').first().innerText()) === 'Topic library');
  // Organisation administrator
  const co = await login(b, 'owner@zkgroup.test');
  check('org admin menu has Template library', (await co.locator('.navs').innerText()).includes('Template library'));
  await go(co, 'templates'); await co.waitForSelector('.lbtiles');
  const ct = await co.locator('.page').innerText();
  check('org admin sees food templates for catering', ct.includes('Fridge and freezer temperature record'));
  check('org admin has no Add button', !(await co.locator('[data-act=lbEdit]:has-text("Add template")').count()));
  await co.screenshot({ path: OUT + '07-library-org-admin.png' });
  const pol = await printPopup(co, 'tr:has-text("Health and safety policy") [data-act=lbPrint]', '08-hs-policy.png');
  check('policy fills in business name', pol.includes('ZK Group will provide'));
  await co.click('.lbt:has-text("Food safety")'); await co.waitForTimeout(200);
  await printPopup(co, 'tr:has-text("Opening checks") [data-act=lbPrint]', '09-opening-checks.png');
  await co.fill('#lb-q', 'drill'); await co.waitForTimeout(300);
  // Manager
  const m = await login(b, 'manager@zkgroup.test');
  check('manager menu has Template library', (await m.locator('.navs').innerText()).includes('Template library'));
  await go(m, 'templates'); await m.waitForSelector('.lbtiles');
  await m.screenshot({ path: OUT + '10-library-manager.png' });
  await printPopup(m, 'tr:has-text("Daily fire safety checks") [data-act=lbPrint]', '11-daily-fire-checks.png');
  // Staff: no library
  const st = await login(b, 'staff@zkgroup.test');
  check('staff menu has no Template library', !(await st.locator('.navs').innerText()).includes('Template library'));
  // Mobile
  const mob = await login(b, 'manager@zkgroup.test', 390, 844); await go(mob, 'templates'); await mob.waitForSelector('.lbtiles');
  await mob.screenshot({ path: OUT + '12-mobile.png', fullPage: false });
  check('no page errors', !errs.length); if (errs.length) console.log(errs.join('\n'));
  console.log(`${pass} passed, ${fail} failed`); await b.close();
})();

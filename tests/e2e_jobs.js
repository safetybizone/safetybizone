const { chromium } = require('playwright');
const BASE = 'http://localhost:8787/', OUT = '/home/user/shots/jobs/';
require('fs').mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const errs = [];
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
async function login(b, email, w = 1280, h = 900) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, acceptDownloads: true });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(email + ': ' + e.message));
  await pg.goto(BASE); await pg.fill('#lg-e', email); await pg.fill('#lg-p', 'test-pass'); await pg.click('#login button[type=submit]');
  await pg.waitForSelector('.shell', { timeout: 15000 }); await pg.waitForTimeout(600);
  if (await pg.locator('[data-act=pwLater]').count()) { await pg.click('[data-act=pwLater]'); await pg.waitForTimeout(200); }
  return pg;
}
const go = async (pg, h) => { await pg.evaluate((x) => (location.hash = '#/' + x), h); await pg.waitForTimeout(700); };
async function startJob(pg, tplText, siteName) {
  await go(pg, 'templates'); await pg.waitForSelector('[data-act=lbTab]');
  await pg.click(`tr:has-text("${tplText}") [data-act=svNew]`); await pg.waitForSelector('#svn-tp');
  await pg.selectOption('#svn-c', { label: 'ZK Group' }); await pg.waitForTimeout(100); await pg.selectOption('#svn-s', { label: siteName });
  await pg.click('[data-act=svCreate]'); await pg.waitForURL(/#\/service\//); await pg.waitForTimeout(800);
}
async function pdf(pg, file) {
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-act=svPdf]')]);
  const p = OUT + file; await dl.saveAs(p); return p;
}
(async () => {
  const b = await chromium.launch();
  const sa = await login(b, 'clare@safetybiz.test');
  await go(sa, 'templates'); await sa.waitForSelector('[data-act=lbTab]');
  const t = await sa.locator('.page').innerText();
  check('job templates tab is the default for Safetybiz', t.includes('Fire risk assessment – care home') && t.includes('Fire extinguisher commissioning') && t.includes('Monthly fire safety check'));
  await sa.screenshot({ path: OUT + '01-job-templates.png', fullPage: true });
  await sa.click('tr:has-text("Fire risk assessment – care home") [data-act=lbJobView]'); await sa.waitForSelector('#modal.on');
  check('care home preview shows the added sections', (await sa.locator('#modal').innerText()).includes('4.2 Evacuation strategy and staffing'));
  await sa.screenshot({ path: OUT + '02-care-home-questions.png' }); await sa.click('#modal [data-act=close]');
  // care home FRA job
  await startJob(sa, 'Fire risk assessment – care home', 'GDK Crawley');
  const jt = await sa.locator('.page').innerText();
  check('job title is the template name', (await sa.locator('h2').first().innerText()).includes('care home'));
  check('care home sections on the job', jt.includes('4.1 Residents and their dependency') && jt.includes('1.1 Electrical sources of ignition'));
  check('care home details preset', await sa.locator('select[data-sj$="|f.use"]').inputValue() === 'Care home');
  await sa.screenshot({ path: OUT + '03-care-home-job.png' });
  await sa.locator('text=4.1 Residents and their dependency').scrollIntoViewIfNeeded(); await sa.waitForTimeout(200);
  await sa.screenshot({ path: OUT + '04-care-home-job-sections.png' });
  await pdf(sa, 'care-home-fra-draft.pdf');
  // commissioning job
  await startJob(sa, 'Fire extinguisher commissioning', 'GDK Brighton');
  const ct = await sa.locator('.page').innerText();
  check('commissioning uses only its own sections', ct.includes('Commissioning checks') && !ct.includes('Provision and siting'));
  check('commissioning visit type preset', ct.includes('Commissioning'));
  await sa.screenshot({ path: OUT + '05-commissioning-job.png' });
  await pdf(sa, 'commissioning-draft.pdf');
  // monthly check
  await startJob(sa, 'Monthly fire safety check (standard)', 'GDK Exeter');
  const mt = await sa.locator('.page').innerText();
  check('monthly check job has its sections', mt.includes('Emergency lighting') && mt.includes('Fire doors') && mt.includes('Escape routes and exits'));
  await sa.screenshot({ path: OUT + '06-monthly-check-job.png' });
  await pdf(sa, 'monthly-check-draft.pdf');
  // editor: new template
  await go(sa, 'templates'); await sa.click('[data-act=lbJob]:has-text("New job template")'); await sa.waitForSelector('#jt-n');
  await sa.fill('#jt-n', 'Fire risk assessment – HMO'); await sa.fill('#jt-g', '## 5.1 Shared houses\nH1 | Each bedroom door is a fire door that closes on its own\nEach floor has interlinked smoke alarms');
  await sa.fill('#jt-f', 'HMO licence number\nLong: Notes from the landlord');
  await sa.screenshot({ path: OUT + '07-editor.png' });
  await sa.click('[data-act=lbJobSave]'); await sa.waitForTimeout(700);
  check('superadmin adds a job template', (await sa.locator('.page').innerText()).includes('Fire risk assessment – HMO'));
  await sa.click('tr:has-text("Fire risk assessment – HMO") td[data-l=Template]'); await sa.waitForSelector('#jt-n');
  check('editor round-trips questions', (await sa.inputValue('#jt-g')).includes('T2 | Each floor has interlinked smoke alarms'));
  await sa.click('#modal [data-act=close]');
  // shop tab still there
  await sa.click('[data-act=lbTab][data-v=shop]'); await sa.waitForTimeout(300);
  check('shop check templates tab', (await sa.locator('.page').innerText()).includes('Fire safety'));
  // compliance centre: no monthly-check gap shown
  await go(sa, 'compliance/00000000-0000-0000-0000-0000000000b2');
  check('monthly check not shown as missing at sites without one', !(await sa.locator('.page').innerText()).includes('Monthly fire safety check'));
  // standard templates are editable and used by new jobs and by templates built on them
  await go(sa, 'templates'); await sa.click('[data-act=lbTab][data-v=jobs]'); await sa.waitForTimeout(300); await sa.click('tr:has-text("Fire risk assessment (standard)") td[data-l=Template]'); await sa.waitForSelector('#jt-g');
  check('standard FRA has all 18 sections in the editor', ((await sa.inputValue('#jt-g')).match(/^## /gm) || []).length === 18);
  await sa.fill('#jt-g', (await sa.inputValue('#jt-g')).replace('## 1.2 Smoking\n', '## 1.2 Smoking\n1.2b | E-cigarettes and vapes are charged safely\n'));
  await sa.screenshot({ path: OUT + '09-edit-standard.png' });
  await sa.click('[data-act=lbJobSave]'); await sa.waitForTimeout(700);
  await startJob(sa, 'Fire risk assessment (standard)', 'GDK Exeter');
  check('new standard FRA job has the added question', (await sa.locator('.page').innerText()).includes('E-cigarettes and vapes are charged safely'));
  await startJob(sa, 'Fire risk assessment – care home', 'GDK Exeter');
  const ch2 = await sa.locator('.page').innerText();
  check('care home template builds on the edited standard', ch2.includes('E-cigarettes and vapes') && ch2.includes('4.3 Fire doors and compartmentation'));
  await go(sa, 'templates'); await sa.click('tr:has-text("Fire alarm inspection and servicing (standard)") [data-act=lbJobView]'); await sa.waitForSelector('#modal.on');
  check('fire alarm 12-month tasks shown as annual only', (await sa.locator('#modal').innerText()).includes('only on Annual visits'));
  await sa.click('#modal [data-act=close]');
  // org admin: only shop templates
  const co = await login(b, 'owner@zkgroup.test'); await go(co, 'templates'); await co.waitForSelector('.lbtiles');
  check('org admin sees no job templates tab', !(await co.locator('[data-act=lbTab]').count()));
  check('no page errors', !errs.length); if (errs.length) console.log(errs.join('\n'));
  console.log(`${pass} passed, ${fail} failed`); await b.close();
})();

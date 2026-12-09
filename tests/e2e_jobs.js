// End-to-end checks for job templates: versions, copy, draft editor, technical review, publish, previews and the job picker.
// Run against the local test stack (see DEVELOPMENT_STATUS.md): node tests/e2e_jobs.js
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://localhost:8787/', OUT = process.env.OUT || '/home/user/shots/jobs/';
fs.mkdirSync(OUT, { recursive: true });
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
const shot = (pg, f, full = true) => pg.screenshot({ path: OUT + f, fullPage: full });
const text = (pg, sel = '.page') => pg.locator(sel).first().innerText();
const tplId = (pg, name) => pg.evaluate((n) => window.__D?.job_templates?.find((t) => t.name === n)?.id, name);
async function openTpl(pg, name) { await go(pg, 'templates'); if (await pg.locator('[data-act=lbTab][data-v=jobs]').count()) await pg.click('[data-act=lbTab][data-v=jobs]'); await pg.click(`tr:has-text("${name}") td[data-l=Template]`); await pg.waitForURL(/#\/templates\/job\//); await pg.waitForTimeout(500); }

(async () => {
  const b = await chromium.launch();
  const sa = await login(b, 'clare@safetybiz.test');
  await go(sa, 'templates'); await sa.click('[data-act=lbTab][data-v=jobs]'); await sa.waitForTimeout(300);
  let t = await text(sa);
  check('list shows every form with its status', t.includes('Fire risk assessment – care home') && t.includes('Fire extinguisher commissioning') && t.includes('Fire extinguisher servicing') && t.includes('Monthly fire safety check') && t.includes('Awaiting technical review') && t.includes('Published'));
  check('list shows engineer form and client document', t.includes('Fire Extinguisher Commissioning Certificate') && /sections · \d+ questions/.test(t));
  await shot(sa, '01-library-list.png');

  // picker: only published versions can be picked
  await sa.click('tr:has-text("Fire risk assessment") >> nth=0 >> [data-act=svNew]'); await sa.waitForSelector('#svn-tp');
  const opts = await sa.$$eval('#svn-tp option', (o) => o.map((x) => ({ t: x.textContent, d: x.disabled })));
  check('picker: care home FRA greyed until reviewed', opts.some((o) => o.t.includes('care home') && o.d));
  check('picker: servicing and commissioning are separate options', opts.some((o) => o.t.startsWith('Fire extinguisher servicing') && !o.d) && opts.some((o) => o.t.startsWith('Fire extinguisher commissioning')));
  await sa.screenshot({ path: OUT + '07-new-job-picker.png' }); await sa.click('#modal [data-act=close]');

  // template page and history
  await openTpl(sa, 'Fire risk assessment – care home');
  t = await text(sa);
  check('template page shows the version awaiting review and history', t.includes('Version 1') && t.includes('Version history') && t.includes('Not published yet'));
  await shot(sa, '02-template-awaiting-review.png');

  // previews
  await sa.click('.sect [data-act=lbJobPrev][data-tab=eng]'); await sa.waitForSelector('#modal.on .jtpv');
  check('engineer preview shows the care home sections', (await text(sa, '#modal')).includes('4.2 Evacuation strategy and staffing'));
  await sa.screenshot({ path: OUT + '06a-preview-engineer.png' });
  await sa.click('[data-act=lbPvTab][data-v=doc]'); await sa.waitForSelector('iframe#pv-doc', { timeout: 15000 });
  const [dl] = await Promise.all([sa.waitForEvent('download'), sa.click('[data-act=lbPvPdf]')]); await dl.saveAs(OUT + 'sample-care-home.pdf');
  check('client document preview makes a PDF', fs.statSync(OUT + 'sample-care-home.pdf').size > 20000);
  await sa.screenshot({ path: OUT + '06b-preview-client.png' }); await sa.click('#modal [data-act=close]');

  // technical review: incomplete record refused, then approved and published
  await sa.click('.sect [data-act=lbJobReview]'); await sa.waitForSelector('#rv-st');
  await sa.fill('#rv-ev', ''); await sa.click('[data-act=lbJobApprove]'); await sa.waitForTimeout(300);
  check('approve needs the confirmation tick', await sa.locator('#modal.on #rv-st').count() === 1);
  await sa.fill('#rv-ev', 'Checked sections 4.1 to 4.4 against the residential care premises guide. Trial job at GDK Crawley.');
  await sa.fill('#rv-c', 'IFE Member, registered fire risk assessor'); await sa.check('#rv-ok');
  await sa.screenshot({ path: OUT + '05-technical-review.png' });
  await sa.click('[data-act=lbJobApprove]'); await sa.waitForTimeout(900);
  t = await text(sa);
  check('approved version is published with its review record', t.includes('Live version: v1') && t.includes('PAS 79-1:2020') && t.includes('IFE Member') && t.includes('Trial job at GDK Crawley'));
  await shot(sa, '02-template-published.png');

  // a job started now uses v1 and keeps it
  await sa.click('.sect [data-act=svNew]'); await sa.waitForSelector('#svn-tp');
  check('picker preselects the published care home v1', (await sa.$eval('#svn-tp', (s) => s.selectedOptions[0]?.textContent)).includes('care home · v1'));
  await sa.selectOption('#svn-c', { label: 'ZK Group' }); await sa.waitForTimeout(100); await sa.selectOption('#svn-s', { label: 'GDK Crawley' });
  await sa.click('[data-act=svCreate]'); await sa.waitForURL(/#\/service\//); await sa.waitForTimeout(800);
  const jobUrl = sa.url(); t = await text(sa);
  check('job uses the care home form', t.includes('4.1 Residents and their dependency') && t.includes('1.1 Electrical sources of ignition'));

  // new version: draft, edit a section, submit, send back, resubmit, publish
  await openTpl(sa, 'Fire risk assessment – care home');
  await sa.click('.sect [data-act=lbJobEdit]'); await sa.waitForURL(/\/edit$/); await sa.waitForSelector('#ed-n');
  check('new version opens as a v2 draft', (await text(sa)).includes('Version 2'));
  await sa.click('[data-act=lbEdSec]:has-text("+ Add section")'); await sa.waitForSelector('#sc-t');
  await sa.fill('#sc-t', '4.5 Kitchens and laundries'); await sa.fill('#sc-q', '4.5a | Laundry dryers have lint filters cleaned after every load\n4.5b | Kitchen extract ducts are cleaned at the recommended frequency');
  await sa.click('[data-act=lbEdSecOk]'); await sa.waitForTimeout(300);
  await sa.fill('#ed-cn', 'Added 4.5 Kitchens and laundries.');
  t = await text(sa); check('new section shows as New in the draft', t.includes('4.5 Kitchens and laundries') && t.includes('New'));
  await shot(sa, '04-draft-editor.png');
  await sa.click('[data-act=lbEdSubmit]'); await sa.waitForURL(/#\/templates\/job\/[^/]+$/); await sa.waitForTimeout(600);
  t = await text(sa); check('submitted version is awaiting review while v1 stays live', t.includes('Version 2') && t.includes('Awaiting technical review') && t.includes('Live version: v1'));
  await sa.click('.sect [data-act=lbJobReview]'); await sa.waitForSelector('#rv-no');
  await sa.fill('#rv-no', 'Please add a question on tumble dryer servicing.'); await sa.click('[data-act=lbJobBack]'); await sa.waitForTimeout(800);
  t = await text(sa); check('sent back to draft with the reviewer note', t.includes('Sent back by the reviewer') && t.includes('tumble dryer'));
  await sa.goto(sa.url() + '/edit'); await sa.waitForSelector('#ed-n');
  await sa.click('.panel:has-text("4.5 Kitchens") [data-act=lbEdSec]'); await sa.waitForSelector('#sc-q');
  await sa.fill('#sc-q', '4.5a | Laundry dryers have lint filters cleaned after every load\n4.5b | Kitchen extract ducts are cleaned at the recommended frequency\n4.5c | Tumble dryers are serviced in line with the maker’s instructions');
  await sa.click('[data-act=lbEdSecOk]'); await sa.waitForTimeout(200); await sa.click('[data-act=lbEdSubmit]'); await sa.waitForURL(/#\/templates\/job\/[^/]+$/); await sa.waitForTimeout(600);
  await sa.click('.sect [data-act=lbJobReview]'); await sa.waitForSelector('#rv-ok');
  check('review modal compares with the live version', (await text(sa, '#modal')).includes('compared with live v1: 3 questions added'));
  await sa.fill('#rv-ev', 'Checked 4.5 against the guide.'); await sa.fill('#rv-c', 'IFE Member'); await sa.check('#rv-ok');
  await sa.click('[data-act=lbJobApprove]'); await sa.waitForTimeout(4500);
  t = await text(sa); check('v2 published and v1 superseded', t.includes('Live version: v2') && t.includes('Superseded'));
  check('history counts the job on v1', /v1\s+Superseded[\s\S]*1 job/.test(t));
  await shot(sa, '02-template-page-and-history.png');

  // the job started on v1 keeps v1
  await sa.goto(jobUrl); await sa.waitForTimeout(900);
  check('job started on v1 keeps v1 (no 4.5 section)', !(await text(sa)).includes('4.5 Kitchens'));

  // Edit a version awaiting review: it is taken back to draft and opens in the editor
  await go(sa, 'templates'); await sa.click('[data-act=lbTab][data-v=jobs]'); await sa.waitForTimeout(300);
  await sa.click('tr:has-text("Fire extinguisher commissioning") [data-act=lbJobEdit]'); await sa.waitForSelector('#cb-yes'); await sa.click('#cb-yes');
  await sa.waitForURL(/\/edit$/); await sa.waitForSelector('#ed-n');
  t = await text(sa); check('Edit on a version awaiting review takes it back to draft', t.includes('Fire extinguisher commissioning') && t.includes('Draft') && !t.includes('Sent back by the reviewer'));
  await shot(sa, '09-edit-awaiting-review.png');

  // copy a template
  await openTpl(sa, 'Fire risk assessment');
  await sa.click('.sect [data-act=lbJobCopy]'); await sa.waitForSelector('#cp-n');
  await sa.fill('#cp-n', 'Fire risk assessment – HMO'); await sa.fill('#cp-ti', 'Fire Risk Assessment – HMO');
  await sa.screenshot({ path: OUT + '03-copy-form.png' });
  await sa.click('[data-act=lbJobCopyOk]'); await sa.waitForURL(/\/edit$/); await sa.waitForSelector('#ed-n');
  t = await text(sa); check('copy opens as its own v1 draft with every section', t.includes('Fire risk assessment – HMO') && t.includes('Version 1') && t.includes('Copied from Fire risk assessment v1') && t.includes('1.1 Electrical sources of ignition'));

  // standard form published before versioning: add its review record
  await openTpl(sa, 'Fire alarm inspection and servicing');
  await sa.click('[data-act=lbJobRecord]'); await sa.waitForSelector('#rv-st');
  await sa.fill('#rv-st', 'BS 5839-1:2025'); await sa.fill('#rv-ev', 'Form checked against clause 45 and annex E.'); await sa.fill('#rv-c', 'FIA Fire Detection and Alarm Systems: Servicing');
  await sa.click('[data-act=lbJobRecordOk]'); await sa.waitForTimeout(800);
  check('review record added to a form already in use', (await text(sa)).includes('BS 5839-1:2025'));

  // Safetybiz admin (not super): sees only published, can preview and start, no editing
  const ad = await login(b, 'admin@safetybiz.test');
  await go(ad, 'templates'); await ad.click('[data-act=lbTab][data-v=jobs]'); await ad.waitForTimeout(300);
  t = await text(ad);
  check('admin sees published templates only', t.includes('Fire risk assessment – care home') && !t.includes('Fire extinguisher commissioning') && !t.includes('Fire risk assessment – HMO'));
  check('admin has no copy or new buttons', (await ad.locator('[data-act=lbJobCopy], [data-act=lbJobNew]').count()) === 0);
  // client admins never see job templates
  const co = await login(b, 'owner@zkgroup.test');
  await go(co, 'templates'); t = await text(co);
  check('organisation admin sees shop templates only', !t.includes('Job templates') && !t.includes('care home'));

  check('no page errors', errs.length === 0); if (errs.length) console.log(errs.join('\n'));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();

// Browser test for risk assessment templates, COSHH and the Substance register (migration 025).
// Local test copy: all migrations, data-023/024 and tests/seed_025.sql, served by the local proxy on :8787.
const { chromium } = require('playwright');
const BASE = 'http://localhost:8787/', OUT = process.env.OUT || '/home/user/shots/ra/';
require('fs').mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const errs = [];
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
async function login(b, email, w = 1366, h = 900) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => sessionStorage.setItem('pw-later', '1'));
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(email + ': ' + e.message));
  pg.on('console', (m) => m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text()) && errs.push(email + ' console: ' + m.text()));
  await pg.goto(BASE); await pg.fill('#lg-e', email); await pg.fill('#lg-p', 'test-pass'); await pg.click('#login button[type=submit]');
  await pg.waitForSelector('.shell', { timeout: 15000 }); await pg.waitForTimeout(600); return pg;
}
const go = async (pg, h) => { await pg.evaluate((x) => (location.hash = '#/' + x), h); await pg.waitForTimeout(1000); };
const txt = (pg) => pg.locator('#root').innerText();
const yes = async (pg) => { await pg.click('#cb-yes'); await pg.waitForTimeout(800); };
const shot = (pg, f, full = true) => pg.screenshot({ path: OUT + f, fullPage: full });
async function addHazard(pg, title, controls) {
  await pg.click('[data-act=hzCustom]'); await pg.waitForTimeout(500);
  const inp = pg.locator('.hz input.t').last(); await inp.fill(title); await pg.waitForTimeout(900);
  for (const c of controls) {
    await pg.locator('.hz').last().locator('[data-act=ctlNew]').click(); await pg.waitForSelector('#cn-t');
    await pg.fill('#cn-t', c); if (await pg.locator('#cn-reg').count()) await pg.uncheck('#cn-reg');
    await pg.click('[data-act=ctlNewSave]'); await pg.waitForTimeout(700);
  }
}
async function publishTpl(pg, note) {
  await pg.click('.tabs a:has-text("Versions")'); await pg.waitForTimeout(800);
  if (note) await pg.fill('#rt-note', note);
  await pg.click('[data-act=rtPublish]'); await pg.waitForTimeout(1500);
}
async function issue(pg, scope, val, mode) {
  await pg.click('[data-act=rtIssue]'); await pg.waitForSelector('#rt-iss select');
  await pg.selectOption('[data-rti=scope]', scope); await pg.waitForTimeout(300);
  if (scope === 'brand') { await pg.selectOption('[data-rti=brand]', { label: val }); await pg.waitForTimeout(300); }
  if (scope === 'sites') for (const s of val) { await pg.check(`label:has-text("${s}") input[data-rti=site]`); await pg.waitForTimeout(200); }
  await pg.click(`label.optc:has(input[value=${mode}])`); await pg.waitForTimeout(300);
}

(async () => {
  const b = await chromium.launch();
  // ---------- Safetybiz superadmin builds two templates ----------
  const sa = await login(b, 'clare@safetybiz.test');
  await go(sa, 'templates'); await sa.click('[data-act=lbTab][data-v=ra]'); await sa.waitForTimeout(600);
  check('Template library has a Risk assessment templates tab', (await txt(sa)).includes('Risk assessment templates'));
  await sa.click('[data-act=rtNew][data-k=ra]'); await sa.waitForTimeout(1200);
  check('new template opens in the editor with template tabs', /Versions[\s\S]*Issued to[\s\S]*Site assessments/.test(await sa.locator('.tabs').innerText()));
  check('menu shows Template library for a template', (await sa.locator('aside a.nv.on').innerText()).includes('Template library'));
  await sa.fill('#tp-t', 'Hand tools'); await sa.fill('#tp-d', 'Short assessment for knives, box cutters and small hand tools.'); await sa.waitForTimeout(900);
  await sa.click('.tabs a:has-text("Hazards and controls")'); await sa.waitForTimeout(600);
  await addHazard(sa, 'Cuts from knives', ['Knives stored in a knife block, never loose in the sink', 'Cut-resistant glove used for slicing']);
  await addHazard(sa, 'Box cutters and blades', ['Retractable safety cutters only']);
  check('template controls have no site status (In place / Not in place)', !(await sa.locator('select[data-b$="|state"]').count()));
  await shot(sa, '01-template-hazards.png');
  await publishTpl(sa, '');
  check('publish v1', (await txt(sa)).includes('v1 published'));
  await sa.click('.tabs a:has-text("Issued to")'); await sa.waitForTimeout(600);
  await issue(sa, 'brand', 'GDK (2 open sites)', 'required');
  check('issue preview counts the brand sites', (await sa.locator('#rt-iss').innerText()).includes('2 sites'));
  await shot(sa, '02-issue-modal.png', false);
  await sa.click('[data-act=rtIssueSave]'); await sa.waitForTimeout(1500);
  // a second, overlapping issue: Crawley again (selected sites)
  await issue(sa, 'sites', ['GDK Crawley'], 'required');
  check('overlap is explained (no duplicate)', /already has it through an earlier issue/.test(await sa.locator('#rt-iss').innerText()));
  await sa.click('[data-act=rtIssueSave]'); await sa.waitForTimeout(1500);
  check('Issued to lists both issues, required at 2 sites', (await sa.locator('.tw tbody tr').count()) === 2 && (await txt(sa)).includes('2 sites, one assessment each'));
  await shot(sa, '03-issued-to.png');
  const tplUrl = sa.url();
  // COSHH template
  await go(sa, 'templates'); await sa.click('[data-act=rtNew][data-k=coshh]'); await sa.waitForTimeout(1200);
  await sa.fill('#tp-t', 'COSHH – cleaning chemicals (kitchen)'); await sa.waitForTimeout(900);
  await sa.click('.tabs a:has-text("Substances and controls")'); await sa.waitForTimeout(600);
  await sa.click('[data-act=rtSubAddOpen]'); await sa.fill('#rt-sub-n', 'Oven cleaner (caustic)'); await sa.click('[data-act=rtSubAdd]'); await sa.waitForTimeout(900);
  for (const c of ['Nitrile gauntlets and goggles worn for the whole task', 'Stored in its original container in the locked chemical cupboard']) {
    await sa.locator('.hz').last().locator('[data-act=ctlNew]').click(); await sa.waitForSelector('#cn-t'); await sa.fill('#cn-t', c); await sa.uncheck('#cn-reg'); await sa.click('[data-act=ctlNewSave]'); await sa.waitForTimeout(700);
  }
  await sa.fill('[data-rt="coshh|' + (await sa.locator('.hz').last().getAttribute('id')).slice(3) + '|used_for"]', 'Oven and grill cleaning after close'); await sa.waitForTimeout(900);
  await publishTpl(sa, '');
  await sa.click('.tabs a:has-text("Issued to")'); await sa.waitForTimeout(600);
  await issue(sa, 'org', null, 'required'); await sa.click('[data-act=rtIssueSave]'); await sa.waitForTimeout(1500);
  await go(sa, 'templates'); await sa.waitForTimeout(600);
  const lib = await txt(sa);
  check('library lists both templates with type tags', lib.includes('Hand tools') && lib.includes('COSHH – cleaning chemicals') && lib.includes('COSHH'));
  await shot(sa, '04-library-safetybiz.png');

  // ---------- company administrator ----------
  const co = await login(b, 'owner@zkgroup.test');
  await go(co, 'ras'); await co.waitForTimeout(800);
  let t = await txt(co);
  check('company admin: Required at your sites panel', t.includes('Required at your sites') && t.includes('Hand tools') && t.includes('COSHH – cleaning chemicals'));
  check('company admin: templates do not appear as risk assessments', !(await co.locator('table.stack tbody').innerText().catch(() => '')).includes('Untitled template'));
  await go(co, 'templates'); await co.click('[data-act=lbTab][data-v=ra]'); await co.waitForTimeout(800);
  t = await txt(co);
  check('company admin: RA templates tab shows From Safetybiz', t.includes('From Safetybiz') && t.includes('Hand tools'));
  await shot(co, '05-library-company-admin.png');
  // Substance register
  await go(co, 'subs'); await co.click('[data-act=rtSubEdit]'); await co.waitForSelector('#sb-n');
  await co.fill('#sb-n', 'Kleen Oven Pro Heavy Duty Oven Cleaner 5L'); await co.fill('#sb-s', 'Brakes Catering'); await co.fill('#sb-u', 'Oven and grill cleaning'); await co.fill('#sb-h', 'H314 Causes severe skin burns and eye damage');
  await co.check('.sb-g[value=Corrosive]'); await co.click('[data-act=rtSubSave]'); await co.waitForTimeout(1200);
  check('substance saved and opened', (await txt(co)).includes('Kleen Oven Pro') && co.url().includes('#/sub/'));
  await co.click('[data-act=rtSds]'); await co.fill('#sd-r', '4'); await co.fill('#sd-d', '2019-03-12'); await co.click('[data-act=rtSdsSave]'); await co.waitForTimeout(1000);
  check('old SDS is flagged', (await txt(co)).includes('more than 3 years old'));
  await shot(co, '06-substance.png');
  await go(co, 'subs'); await co.click('[data-act=rtSubEdit]'); await co.fill('#sb-n', 'Selden Sanitiser Spray D10 750ml'); await co.fill('#sb-s', 'Selden Research'); await co.click('[data-act=rtSubSave]'); await co.waitForTimeout(1000);
  await go(co, 'subs');
  check('register shows SDS missing and old', (await txt(co)).includes('SDS missing') && (await txt(co)).includes('SDS older than 3 years'));
  await shot(co, '07-substance-register.png');

  // ---------- site manager ----------
  const mg = await login(b, 'manager@zkgroup.test');
  await go(mg, 'ras'); await mg.waitForTimeout(1000);
  t = await txt(mg);
  check('manager: required list for their two sites', (await mg.locator('.ob').count()) === 4 && t.includes('Start from template'));
  await shot(mg, '08-manager-required.png');
  // Brighton: not applicable
  await mg.click('.ob:has-text("Hand tools"):has-text("GDK Brighton") [data-act=rtNa]'); await mg.fill('#rt-na-r', 'No hand tools are used at Brighton: prepared food arrives from Crawley'); await mg.click('[data-act=rtNaSave]'); await mg.waitForTimeout(1200);
  check('manager: N/A requested shows', (await txt(mg)).includes('Not applicable requested'));
  // Crawley: start from the template
  await mg.click('.ob:has-text("Hand tools"):has-text("GDK Crawley") [data-act=rtStart]:not([data-blank])'); await mg.waitForTimeout(2500);
  t = await txt(mg);
  check('manager: started from template, controls to confirm', mg.url().includes('/hazards') && t.includes('Confirm each template control') && t.includes('3 still to confirm'));
  await mg.click('.tabs a:has-text("Publish")'); await mg.waitForTimeout(600);
  await mg.click('[data-act=lockVer]'); await mg.waitForTimeout(800);
  check('lock is refused while template controls are unconfirmed', (await mg.locator('#toast').innerText()).includes('Confirm the 3 template control'));
  await mg.click('.tabs a:has-text("Hazards")'); await mg.waitForTimeout(600);
  await mg.click('[data-act=hzAll][data-v="1"]').catch(() => {}); await mg.waitForTimeout(400);
  const states = mg.locator('select[data-b$="|state"]'); const n = await states.count();
  for (let i = 0; i < n; i++) { await states.nth(i).selectOption(i === 1 ? 'Planned' : 'In place'); await mg.waitForTimeout(500); }
  check('all template controls confirmed', !(await txt(mg)).includes('still to confirm'));
  // own control on the first hazard
  await mg.locator('.hz').first().locator('[data-act=ctlNew]').click(); await mg.fill('#cn-t', 'Knife sharpening by the supplier every 4 weeks'); await mg.click('[data-act=ctlNewSave]'); await mg.waitForTimeout(800);
  await shot(mg, '09-manager-confirmed.png');
  await mg.click('.tabs a:has-text("Publish")'); await mg.waitForTimeout(600);
  await mg.click('[data-act=publish]'); await mg.waitForTimeout(500); await yes(mg); if (await mg.locator('#cb-yes').count()) await yes(mg); await mg.waitForTimeout(1200);
  check('manager publishes v1 to staff', (await txt(mg)).includes('Published v1'));
  const raUrl = mg.url();
  // COSHH at Crawley: link the product from the register
  await go(mg, 'ras'); await mg.click('.ob:has-text("COSHH"):has-text("GDK Crawley") [data-act=rtStart]:not([data-blank])'); await mg.waitForTimeout(2500);
  await mg.selectOption('select[data-b$="|substance_id"]', { label: 'Kleen Oven Pro Heavy Duty Oven Cleaner 5L · Brakes Catering' }); await mg.waitForTimeout(1200);
  t = await txt(mg);
  check('COSHH: product linked with its SDS flag', t.includes('Brakes Catering') && t.includes('SDS older than 3 years'));
  await mg.check('[data-rt$="|Skin"]'); await mg.waitForTimeout(700);
  await shot(mg, '10-coshh-assessment.png');

  // ---------- company administrator agrees N/A; Compliance centre ----------
  await go(co, 'compliance/00000000-0000-0000-0000-0000000000b2'); await co.waitForTimeout(1000);
  check('Compliance centre: N/A request shows with Agree', (await txt(co)).includes('Not applicable requested'));
  await co.click('[data-act=rtNaDecide][data-v="1"]'); await co.waitForTimeout(1200);
  check('company admin agrees N/A', (await txt(co)).includes('Not applicable'));
  await co.reload(); await co.waitForSelector('.shell'); await co.waitForTimeout(800); // the app loads assessments at sign-in
  await go(co, 'compliance/00000000-0000-0000-0000-0000000000b1'); await co.waitForTimeout(1000);
  t = await txt(co);
  check('Compliance centre: status and outstanding actions are separate panels', t.includes('Outstanding actions') && t.includes('Required by') && !/Open actions\s*\n/.test(t.split('Outstanding actions')[0]));
  await shot(co, '11-compliance-site.png');
  await go(co, 'compliance'); await co.waitForTimeout(800);
  check('Compliance overview counts required not started', (await txt(co)).includes('Required, not started'));

  // ---------- Safetybiz publishes v2 ----------
  await sa.goto(tplUrl); await sa.reload(); await sa.waitForSelector('.shell'); await sa.waitForTimeout(1200);
  await sa.click('.tabs a:has-text("Hazards and controls")'); await sa.waitForTimeout(600);
  await sa.click('[data-act=hzAll][data-v="1"]').catch(() => {}); await sa.waitForTimeout(300);
  const ci = sa.locator('input[data-b$="|title"][id^="c-"]').first(); await ci.fill('Knives stored in a knife block or magnetic rack, never loose in the sink'); await sa.waitForTimeout(1000);
  await addHazard(sa, 'Hammers and tools for small repairs', ['Repairs only by trained staff or contractors']);
  await sa.click('.tabs a:has-text("Versions")'); await sa.waitForTimeout(800);
  check('working copy shows changes since v1', (await txt(sa)).includes('Changes since v1') && /Added hazard/i.test(await txt(sa)) && /Changed control/i.test(await txt(sa)));
  await sa.fill('#rt-note', 'Adds small repairs; clearer knife storage wording');
  await shot(sa, '12-template-versions.png');
  await sa.click('[data-act=rtPublish]'); await sa.waitForTimeout(1500);
  check('v2 published', (await txt(sa)).includes('v2 published'));
  await sa.click('.tabs a:has-text("Site assessments")'); await sa.waitForTimeout(600);
  check('site assessments: Crawley to review, Brighton not applicable', (await txt(sa)).includes('Template updated: review') && (await txt(sa)).includes('Not applicable'));

  // ---------- manager reviews v2 ----------
  await mg.reload(); await mg.waitForSelector('.shell'); await go(mg, 'ras'); await mg.waitForTimeout(1000);
  check('manager sees Template updated: review', (await txt(mg)).includes('Template updated: review'));
  await mg.click('.ob:has-text("Template updated") a:has-text("Review changes")'); await mg.waitForTimeout(1200);
  t = await txt(mg);
  check('review page lists the changes and keeps own items', /Added hazard/i.test(t) && /Changed control/i.test(t) && t.includes('Your own items (kept)') && t.includes('Knife sharpening'));
  await shot(mg, '13-review-changes.png');
  await mg.click('[data-act=rtApply]'); await mg.waitForTimeout(2500);
  t = await txt(mg);
  check('after applying: new and changed controls to confirm, own control kept', t.includes('to confirm') && (await mg.locator('input[value="Knife sharpening by the supplier every 4 weeks"]').count()) === 1);
  check('the changed control picked up the new wording', (await mg.locator('input[value^="Knives stored in a knife block or magnetic rack"]').count()) === 1);
  // staff still see v1
  const st = await login(b, 'staff@zkgroup.test');
  t = await txt(st);
  check('staff still see the published v1', t.includes('Hand tools') && !t.includes('Hammers'));
  await st.click('a.pcard:has-text("Hand tools"), a.todo:has-text("Hand tools")'); await st.waitForTimeout(800);
  check('staff view is version 1', (await txt(st)).includes('Version 1'));
  // phone
  const ph = await login(b, 'manager@zkgroup.test', 390, 844);
  await go(ph, 'ras'); await ph.waitForTimeout(1000);
  check('phone: no sideways scrolling on the required list', (await ph.evaluate(() => document.documentElement.scrollWidth)) <= 392);
  await ph.screenshot({ path: OUT + '14-mobile-required.png', fullPage: true });
  await go(ph, 'subs'); check('phone: substance register fits', (await ph.evaluate(() => document.documentElement.scrollWidth)) <= 392);

  check('no page errors', !errs.length); if (errs.length) console.log(errs.join('\n'));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();

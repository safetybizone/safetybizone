const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto('http://localhost:8787/'); await pg.fill('#lg-e', 'clare@safetybiz.test'); await pg.fill('#lg-p', 'test-pass'); await pg.click('#login button[type=submit]'); await pg.waitForSelector('.shell');
  // The monthly check starts awaiting technical review: approve and publish it first.
  await pg.evaluate(() => (location.hash = '#/templates')); await pg.waitForTimeout(700); await pg.click('[data-act=lbTab][data-v=jobs]');
  await pg.click('tr:has-text("Monthly fire safety check") td[data-l=Template]'); await pg.waitForURL(/#\/templates\/job\//); await pg.waitForTimeout(400);
  if (await pg.locator('.sect [data-act=lbJobReview]').count()) {
    await pg.click('.sect [data-act=lbJobReview]'); await pg.waitForSelector('#rv-ok');
    await pg.fill('#rv-ev', 'Checked against the user checks in each standard.'); await pg.fill('#rv-c', 'FIA servicing technician'); await pg.check('#rv-ok'); await pg.click('[data-act=lbJobApprove]'); await pg.waitForTimeout(900);
  }
  await pg.click('.sect [data-act=svNew]'); await pg.waitForSelector('#svn-tp');
  await pg.selectOption('#svn-c', { label: 'ZK Group' }); await pg.selectOption('#svn-s', { label: 'GDK Exeter' }); await pg.click('[data-act=svCreate]'); await pg.waitForURL(/#\/service\//); await pg.waitForTimeout(800);
  const n = await pg.locator('[data-act=svAns][data-v=Pass]').count();
  for (let i = 0; i < n; i++) { await pg.locator('[data-act=svAns][data-v=Pass]').nth(i).click(); await pg.waitForTimeout(60); }
  await pg.selectOption('select[data-sj$="|col.outcome"]', 'Satisfactory'); await pg.waitForTimeout(400);
  await pg.click('[data-act=svCertify]'); await pg.waitForSelector('#svc-pe');
  const bx = await pg.locator('#svc-pe').boundingBox(); await pg.mouse.move(bx.x + 20, bx.y + 40); await pg.mouse.down(); await pg.mouse.move(bx.x + 200, bx.y + 80, { steps: 8 }); await pg.mouse.up();
  await pg.click('[data-act=svIssue]'); await pg.waitForTimeout(2500);
  console.log('issued:', (await pg.locator('.page').innerText()).includes('Issued'));
  await pg.evaluate(() => (location.hash = '#/compliance/00000000-0000-0000-0000-0000000000b4')); await pg.waitForTimeout(800);
  const t = await pg.locator('.page').innerText(); console.log('filed:', /Monthly fire safety check[\s\S]{0,80}Valid/.test(t));
  await pg.screenshot({ path: '/home/user/shots/jobs/08-compliance-filed.png', fullPage: true });
  console.log('errors:', errs); await b.close();
})();

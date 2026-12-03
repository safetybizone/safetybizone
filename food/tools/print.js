// Prints the HTML pack built by build_pack.py to PDF.  node food/tools/print.js OUTDIR
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const dir = path.resolve(process.argv[2]);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const jobs = [['haccp-plan', 'Food safety management system and HACCP plan'], ['checklists', 'Food safety checklists']];
  for (const [name, title] of jobs) {
    await page.goto('file://' + path.join(dir, name + '.html'));
    const foot = `<div style="font-family:Helvetica,Arial;font-size:7.5px;color:#5d6f70;width:100%;padding:0 12mm;display:flex;justify-content:space-between">
      <span>${meta.business} &middot; ${title} &middot; Version ${meta.version} &middot; Issued ${meta.issued} &middot; Prepared by Safetybiz</span>
      <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    await page.pdf({ path: path.join(dir, name + '.pdf'), format: 'A4', preferCSSPageSize: true, printBackground: true,
      displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: foot });
    console.log('printed', name + '.pdf');
  }
  await browser.close();
})();

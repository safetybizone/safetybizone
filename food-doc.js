// Printable food safety documents: the HACCP plan (with flow charts) and the paper checklists.
// Built from a plan's content (the JSON document edited in food.js). Opened in a new window and printed
// (Save as PDF). The same layout as the template pack in food/tools/build_pack.py.
import { LOGO } from './pdf.js';

const TEAL = '#153f43', ORANGE = '#fa4616', INK = '#10292b', MUTE = '#5d6f70', LINE = '#e3e8e7', RED = '#c62828';
const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fill = (t) => `<span class="fill">[${e(t)}]</span>`;
const val = (v, t) => (v && String(v).trim() ? e(v) : fill(t));
const fdate = (d) => (d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export const stepOf = (c, code) => (c.steps || []).find((s) => s.code === String(code).replace(/\*$/, ''));
export const stepLabel = (c, code) => { const s = stepOf(c, code); return (s ? s.name : 'Unknown step') + (String(code).endsWith('*') ? ' (after cooling)' : ''); };

// ---------------------------------------------------------------- flow chart: layered layout, drawn as SVG
export function flowSVG(c, flow, opts = {}) {
  const edges = (flow.edges || []).filter((x) => x && x[0] && x[1] && x[0] !== x[1]);
  const nodes = [];
  edges.forEach(([a, b]) => [a, b].forEach((n) => { if (!nodes.includes(n)) nodes.push(n); }));
  (flow.nodes || []).forEach((n) => { if (!nodes.includes(n)) nodes.push(n); });
  if (!nodes.length) return '<p style="color:#5d6f70">No steps yet.</p>';
  const preds = Object.fromEntries(nodes.map((n) => [n, edges.filter(([, b]) => b === n).map(([a]) => a)]));
  const depth = {}, seen = new Set();
  const d = (n) => { if (depth[n] != null) return depth[n]; if (seen.has(n)) return 0; seen.add(n); depth[n] = preds[n].length ? 1 + Math.max(...preds[n].map(d)) : 0; return depth[n]; };
  nodes.forEach(d);
  const layers = {}; nodes.forEach((n) => (layers[depth[n]] = layers[depth[n]] || []).push(n));
  const W = 150, H = 42, GX = 26, GY = 34, maxw = Math.max(...Object.values(layers).map((l) => l.length)), width = maxw * (W + GX) + 40, pos = {};
  Object.entries(layers).forEach(([lv, ns]) => { const rw = ns.length * W + (ns.length - 1) * GX, x0 = (width - rw) / 2; ns.forEach((n, i) => (pos[n] = [x0 + i * (W + GX), 20 + lv * (H + GY)])); });
  const height = 20 + (Math.max(...Object.keys(layers).map(Number)) + 1) * (H + GY) + 10;
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" style="max-height:${opts.maxh || '205mm'};display:block;margin:0 auto">`,
    `<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${TEAL}"/></marker></defs>`];
  edges.forEach(([a, b]) => {
    const [x1, y1] = pos[a], [x2, y2] = pos[b], sx = x1 + W / 2, sy = y1 + H, ex = x2 + W / 2, ey = y2;
    if (ey <= sy) { o.push(`<path d="M${x1 + W},${y1 + H / 2} C${x1 + W + 40},${y1 + H / 2} ${x2 + W + 40},${y2 + H / 2} ${x2 + W},${y2 + H / 2}" fill="none" stroke="${TEAL}" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#ar)"/>`); return; }
    const my = ey - GY / 2;
    o.push(`<path d="M${sx},${sy} L${sx},${my} L${ex},${my} L${ex},${ey - 2}" fill="none" stroke="${TEAL}" stroke-width="1.4" marker-end="url(#ar)"/>`);
  });
  nodes.forEach((n) => {
    const [x, y] = pos[n], st = stepOf(c, n), ccp = !!st?.ccp;
    const [fl, sk, tc] = ccp ? ['#fdecea', RED, RED] : ['#ffffff', TEAL, INK];
    o.push(`<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="7" fill="${fl}" stroke="${sk}" stroke-width="${ccp ? 2.2 : 1.4}"/>`);
    const words = `${String(n).replace(/\*$/, '')}. ${stepLabel(c, n)}`.split(' '), lines = []; let cur = '';
    words.forEach((w) => { if ((cur + ' ' + w).trim().length > 22) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }); lines.push(cur);
    if (ccp) lines.push('CCP');
    const ty = y + H / 2 - (lines.length - 1) * 6 + 4;
    lines.forEach((ln, i) => o.push(`<text x="${x + W / 2}" y="${ty + i * 12}" text-anchor="middle" font-size="10.5" font-family="Helvetica, Arial" font-weight="${i === 0 || (ccp && ln === 'CCP') ? 700 : 500}" fill="${tc}">${e(ln)}</text>`));
  });
  return o.join('') + '</svg>';
}

const CSS = `
@page { size: A4; margin: 16mm 14mm 18mm 14mm; }
@page land { size: A4 landscape; margin: 12mm 12mm 16mm 12mm; }
.land { page: land; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Helvetica, Arial, sans-serif; color: ${INK}; font-size: 10pt; line-height: 1.38; margin: 0; }
h1 { color: ${TEAL}; font-size: 19pt; margin: 0 0 6mm; border-bottom: 2.5px solid ${ORANGE}; padding-bottom: 2mm; }
h2 { color: ${TEAL}; font-size: 13pt; margin: 6mm 0 2mm; } h3 { color: ${TEAL}; font-size: 11pt; margin: 4mm 0 1.5mm; }
.sec { break-before: page; }
table { border-collapse: collapse; width: 100%; margin: 2mm 0 4mm; }
th { background: ${TEAL}; color: #fff; text-align: left; font-size: 8.6pt; padding: 4px 5px; vertical-align: bottom; }
td { border: 1px solid ${LINE}; padding: 4px 5px; vertical-align: top; font-size: 9pt; }
tr { break-inside: avoid; } .blank td { height: 9mm; }
.muted { color: ${MUTE}; } .fill { color: ${ORANGE}; font-weight: 700; } .ccp { color: ${RED}; font-weight: 700; }
.pol { break-inside: avoid; border-left: 3px solid ${ORANGE}; padding: 1mm 0 1mm 4mm; margin: 0 0 4mm; }
.pol .meta { font-size: 8.6pt; color: ${MUTE}; margin-bottom: 1mm; }
ul { margin: 1mm 0 2mm 5mm; padding-left: 3mm; } li { margin: 0.6mm 0; }
ol.ca { margin: 0; padding-left: 4mm; } ol.ca li { margin: 0 0 1mm; }
.cover { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; }
.cover .t { font-size: 26pt; color: ${TEAL}; font-weight: 700; line-height: 1.15; } .cover .s { font-size: 14pt; margin-top: 5mm; }
.cover .box { border: 1px solid ${LINE}; border-left: 4px solid ${ORANGE}; padding: 4mm 5mm; font-size: 10pt; }
.note { background: #fff6f2; border: 1px solid #fbd3c4; padding: 3mm 4mm; font-size: 9pt; margin: 3mm 0; }
.sig td { height: 12mm; } .sig img { max-height: 16mm; max-width: 60mm; }
.haccp td { font-size: 8.2pt; } .haccp th { font-size: 8pt; } .stepcell { font-weight: 700; color: ${TEAL}; }
.draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 90pt; color: rgba(250,70,22,.10); transform: rotate(-30deg); font-weight: 700; z-index: -1; }
.ck h1 { font-size: 15pt; margin-bottom: 2mm; } .ck .hdr { display: flex; justify-content: space-between; font-size: 9pt; margin-bottom: 2mm; }
.ck .hdr span { border-bottom: 1px solid ${MUTE}; min-width: 55mm; display: inline-block; } .ck td { height: 8.2mm; } .ck .tick td:first-child { height: auto; }
.foot { position: fixed; bottom: -11mm; left: 0; right: 0; font-size: 7.5pt; color: ${MUTE}; }
@media screen { body { max-width: 210mm; margin: 0 auto; padding: 10mm; background: #fff; } .sec { border-top: 1px dashed #ccc; margin-top: 10mm; padding-top: 6mm; } .cover { height: auto; gap: 18mm; } }
`;
export const page = (title, body, foot) => `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>${e(title)}</title><style>${CSS}</style></head><body><div class="foot">${e(foot)}</div>${body}</body></html>`;

// meta: { org, site, address, version (number or 'Draft'), issued, versions: [{version, locked_at, reason, locked_by_name}], signoffs: [{version, full_name, job_title, signature, signed_at}] }
export function planHTML(c, meta = {}) {
  const b = c.business || {}, B = val(b.name || meta.org, 'Business name'), S = val([b.site || meta.site, b.address || meta.address].filter(Boolean).join(', '), 'Site name and address');
  const draft = meta.version === 'Draft', sign = (meta.signoffs || []).find((s) => String(s.version) === String(meta.version));
  const pols = (c.policies || []).filter((p) => p.on !== false), cks = (c.checklists || []).filter((k) => k.on !== false), flows = c.flows || [];
  const o = [];
  if (draft) o.push('<div class="draft">DRAFT</div>');
  o.push(`<div class="cover"><div><img src="${LOGO}" style="height:20mm"></div>
<div><div class="t">Food Safety Management System<br>and HACCP Plan</div><div class="s">${B}<br>${S}</div><div class="s muted" style="font-size:11pt">${e(c.depth_label || 'Catering: restaurants, takeaways, cafés and pubs')}</div></div>
<div class="box"><b>Version</b> ${draft ? 'Working draft (not issued)' : e(meta.version)} &nbsp;·&nbsp; <b>Issued</b> ${e(meta.issued || '')} &nbsp;·&nbsp; <b>Next review due</b> ${meta.review ? e(fdate(meta.review)) : fill('date')}<br>
<b>Prepared by</b> Safetybiz &nbsp;·&nbsp; <b>Signed off by</b> ${sign ? `${e(sign.full_name)}${sign.job_title ? ', ' + e(sign.job_title) : ''}, ${e(fdate(sign.signed_at))}` : draft ? 'Not yet signed off' : 'Awaiting sign-off'}<br>
<span class="muted">This plan is written for a food business in England or Wales. Limits follow current UK guidance and have been set for this business by the Safetybiz HACCP team leader.</span></div></div>`);
  const toc = ['About this plan', 'Food safety policy', 'Responsibilities', 'HACCP team', 'Products and intended use', 'Terms used in this plan', 'How this plan follows the HACCP principles', 'Prerequisites: good hygiene practice', 'Flow charts', 'Hazard analysis and critical control points', 'Summary of critical control points', 'Verification, validation and review', 'Records and checklists', 'Appendix: deciding whether a step is a CCP'];
  o.push(`<div class="sec"><h1>Contents</h1><ol>${toc.map((t) => `<li style="margin:1mm 0">${t}</li>`).join('')}</ol></div>`);
  o.push(`<div class="sec"><h1>1. About this plan</h1><p>This document is the food safety management system for ${B}. It sets out how food is kept safe at every step, from buying ingredients to serving customers, using the principles of Hazard Analysis and Critical Control Points (HACCP), as the law requires.</p>
<h2>Aims</h2><ul><li>Identify the hazards in the food we handle and the steps where they could arise.</li><li>Decide which steps are critical control points (CCPs), set limits, and say how they are checked.</li><li>Say what staff must do when something goes wrong.</li><li>Set out the good hygiene practices (prerequisites) that support the plan.</li><li>Keep records that show the plan is followed, and review it so it stays up to date.</li></ul>
<h2>Scope</h2><p>This plan covers all food stored, prepared, cooked and served at ${S}${b.scope ? ', including ' + e(b.scope) : ''}.${b.excluded ? ' It does not cover ' + e(b.excluded) + '.' : ''}</p>
<h2>Legal and guidance references</h2><ul>${(c.laws || []).map((x) => `<li>${e(x)}</li>`).join('')}</ul></div>`);
  o.push(`<div class="sec"><h1>2. Food safety policy</h1><p>${B} is committed to serving food that is safe to eat. We will:</p>
<ul><li>follow this food safety management system and keep it up to date with the help of Safetybiz;</li><li>make sure everyone who handles food is fit to work, trained and supervised;</li><li>provide premises and equipment suitable for the food we prepare;</li><li>keep the records set out in this plan and act on any problem they show;</li><li>give customers accurate allergen information;</li><li>review this plan at least once a year and whenever our food or processes change.</li></ul>
<table class="sig"><tr><th style="width:30%">Organisation administrator</th><th style="width:25%">Job title</th><th style="width:25%">Signature</th><th>Date</th></tr>
<tr><td>${sign ? e(sign.full_name) : ''}</td><td>${sign ? e(sign.job_title || '') : ''}</td><td>${sign ? `<img src="${sign.signature}">` : ''}</td><td>${sign ? e(fdate(sign.signed_at)) : ''}</td></tr></table>
${sign ? `<p class="muted">Signed off in Safetybiz One: "${e(sign.statement || '')}"</p>` : ''}</div>`);
  const people = c.people || [];
  o.push(`<div class="sec"><h1>3. Responsibilities</h1>
<h3>Organisation administrator (business owner)</h3><ul><li>Overall responsibility for food safety; signs off each version of this plan.</li><li>Provides the resources, equipment and training needed.</li><li>Is told about any environmental health visit, complaint of illness or serious incident.</li></ul>
<h3>Manager</h3><ul><li>Makes sure the plan is followed day to day and records are complete.</li><li>Carries out the 4-weekly review and deals with problems it finds.</li><li>Keeps training, supplier and pest control records; tells Safetybiz about changes to the menu, suppliers, equipment or staff.</li></ul>
<h3>Head chef / person in charge of the kitchen</h3><ul><li>Makes sure food is handled as this plan sets out, CCP checks are done and corrective actions are taken and recorded.</li><li>Trains and supervises kitchen staff; looks after probe thermometers.</li></ul>
<h3>All staff</h3><ul><li>Follow this plan and the personal hygiene rules; report illness before starting work.</li><li>Report anything that could make food unsafe: equipment faults, pests, damaged deliveries, out-of-date food.</li></ul>
<h2>Day-to-day responsibility</h2><table class="blank"><tr><th>Name</th><th>Job title</th><th>Responsible for</th><th>Signature</th><th>Date</th></tr>
${people.map((p) => `<tr><td>${e(p.name)}</td><td>${e(p.job)}</td><td>${e(p.resp)}</td><td></td><td></td></tr>`).join('')}${'<tr><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(Math.max(0, 3 - people.length))}</table></div>`);
  o.push(`<div class="sec"><h1>4. HACCP team</h1><p>The HACCP team prepared this plan and reviews it. Safetybiz leads the team.</p><table><tr><th>Name</th><th>Qualifications</th><th>Role</th><th>Position</th></tr>
${(c.team || []).map((t) => `<tr><td>${val(t.name, 'Name')}</td><td>${e(t.quals)}</td><td>${e(t.role)}</td><td>${e(t.position)}</td></tr>`).join('')}</table></div>`);
  o.push(`<div class="sec"><h1>5. Products and intended use</h1><table><tr><th style="width:28%">Product group</th><th>How it is made (flow chart)</th><th style="width:30%">Examples</th></tr>
${(c.products || []).map((p) => { const f = flows.find((x) => x.code === p.flow); return `<tr><td>${val(p.name, 'Product group')}</td><td>${f ? e(f.code + ': ' + f.name) : ''}</td><td>${e(p.examples)}</td></tr>`; }).join('')}</table>
<h2>Who eats our food</h2><table><tr><th style="width:45%">Consumer group</th><th>Served / suitable?</th></tr>${(c.consumers || []).map((x) => `<tr><td>${e(x.group)}</td><td>${e(x.answer)}</td></tr>`).join('')}</table>
${b.intended_use ? `<p>${e(b.intended_use)}</p>` : ''}</div>`);
  o.push(`<div class="sec"><h1>6. Terms used in this plan</h1><table><tr><th style="width:26%">Term</th><th>Meaning</th></tr>${(c.terms || []).map(([t, m]) => `<tr><td><b>${e(t)}</b></td><td>${e(m)}</td></tr>`).join('')}</table></div>`);
  o.push(`<div class="sec"><h1>7. How this plan follows the HACCP principles</h1><table><tr><th style="width:34%">Principle</th><th>Where it is in this plan</th></tr>
<tr><td>Preliminary steps: team, products, intended use, flow charts checked on site</td><td>Sections 4, 5 and 9</td></tr><tr><td>1. Identify hazards and control measures</td><td>Section 10</td></tr><tr><td>2. Decide the critical control points</td><td>Section 10 and the appendix</td></tr><tr><td>3. Set critical limits</td><td>Sections 10 and 11</td></tr><tr><td>4. Monitor the CCPs</td><td>Sections 10 and 11; checklists in section 13</td></tr><tr><td>5. Corrective actions</td><td>Sections 10 and 11</td></tr><tr><td>6. Verification</td><td>Section 12</td></tr><tr><td>7. Records and documents</td><td>Section 13 and the review log</td></tr></table></div>`);
  o.push('<div class="sec"><h1>8. Prerequisites: good hygiene practice</h1><p>These practices apply throughout the business. They keep general hazards under control so the CCPs can focus on the steps that are critical.</p>' + pols.map((p, i) => {
    let extra = '';
    if (/^Cross-contamination/.test(p.title)) {
      const ts = c.time_separation || [];
      extra = `<h3>Time separation (if raw and ready-to-eat food share an area)</h3><table class="blank"><tr><th>Area of kitchen</th><th>Raw food times</th><th>Ready-to-eat times</th><th>Cleaning in between</th></tr>${ts.map((r) => `<tr><td>${e(r.area)}</td><td>${e(r.raw)}</td><td>${e(r.rte)}</td><td>${e(r.clean)}</td></tr>`).join('')}${'<tr><td></td><td></td><td></td><td></td></tr>'.repeat(ts.length ? 0 : 2)}</table>
<h3>Colour coding</h3><table><tr><th style="width:25%">Colour</th><th>Used for</th></tr>${(c.colours || []).map(([k, u]) => `<tr><td>${e(k)}</td><td>${e(u)}</td></tr>`).join('')}</table>`;
    }
    if (/^Stock rotation/.test(p.title)) extra = `<h3>Shelf-life table</h3><table><tr><th style="width:50%">Food</th><th>Use within</th></tr>${(c.shelf_life || []).map(([f, s]) => `<tr><td>${e(f)}</td><td>${e(s)}</td></tr>`).join('')}</table>`;
    return `<div class="pol"><h3>8.${i + 1} ${e(p.title)}</h3><div class="meta"><b>Purpose:</b> ${e(p.purpose)} · <b>Responsible:</b> ${e(p.responsibility)} · <b>How often:</b> ${e(p.frequency)}</div><ul>${(p.procedure || []).filter(Boolean).map((x) => `<li>${e(x)}</li>`).join('')}</ul>${extra}<div class="meta"><b>Records:</b> ${e((p.records || []).filter(Boolean).join(', ') || 'None')}</div></div>`;
  }).join('') + '</div>');
  o.push(`<div class="sec"><h1>9. Flow charts</h1><p>Each chart shows the steps for one way of producing food. Step numbers are the same on every chart and in the hazard analysis. <span class="ccp">Red boxes are critical control points (CCPs).</span> Safetybiz checks each chart on site against what actually happens.</p>
<table><tr><th>Chart</th><th>Used for</th><th>Checked on site by</th><th>Date</th></tr>${flows.map((f) => `<tr><td>${e(f.code)}</td><td>${e(f.name)}</td><td>${e(f.checked_by || '')}</td><td>${e(fdate(f.checked_on))}</td></tr>`).join('')}</table></div>`);
  flows.forEach((f) => o.push(`<div class="sec"><h2>${e(f.code)}: ${e(f.name)}</h2>${f.examples ? `<p class="muted">Examples: ${e(f.examples)}</p>` : ''}${flowSVG(c, f)}</div>`));
  const rows = [];
  (c.steps || []).forEach((s) => {
    const ctl = (s.hazards || []).reduce((t, h) => t + Math.max(1, (h.controls || []).length), 0) || 1; let first = true;
    if (!(s.hazards || []).length) rows.push(`<tr><td class="stepcell">${e(s.code)}. ${e(s.name)}</td><td colspan="7" class="muted">No significant hazards at this step.</td></tr>`);
    (s.hazards || []).forEach((h) => {
      const cs = (h.controls || []).length ? h.controls : [{}]; let hf = true;
      cs.forEach((k) => {
        let td = '';
        if (first) td += `<td rowspan="${ctl}" class="stepcell">${e(s.code)}. ${e(s.name)}${s.ccp ? '<br><span class="ccp">CCP</span>' : ''}</td>`;
        if (hf) td += `<td rowspan="${cs.length}"><b>${e(h.type)}</b><br>${e(h.hazard)}</td>`;
        td += `<td>${e(k.control)}</td><td>${e(k.limit)}${k.target ? `<br><span class="muted">Target: ${e(k.target)}</span>` : ''}</td><td>${e(k.monitoring)}</td><td>${e(k.frequency)}</td><td><ol class="ca">${(k.corrective || []).filter(Boolean).map((x) => `<li>${e(x)}</li>`).join('')}</ol></td><td>${e(k.record)}</td>`;
        rows.push(`<tr>${td}</tr>`); first = hf = false;
      });
    });
  });
  o.push(`<div class="sec land"><h1>10. Hazard analysis and critical control points</h1><p>Hazard types: microbiological, chemical, physical and allergen. Each step lists its hazards and control measures, and for each control its limit, monitoring, corrective action and record.</p>
<table class="haccp"><thead><tr><th style="width:9%">Step</th><th style="width:14%">Hazard</th><th style="width:15%">Control measure</th><th style="width:13%">Critical limit / target</th><th style="width:12%">Monitoring</th><th style="width:9%">How often</th><th style="width:18%">Corrective action</th><th style="width:10%">Record</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
  let n = 0;
  const ccps = (c.steps || []).filter((s) => s.ccp).map((s) => { n++; const k = (s.hazards?.[0]?.controls || [])[0] || {}; return `<tr><td class="ccp">CCP${n}</td><td><b>${e(s.code)}. ${e(s.name)}</b></td><td>${e(k.limit)}</td><td>${e(k.target || '')}</td><td>${e(k.frequency)}</td><td>${e(k.record)}</td></tr>`; });
  o.push(`<div class="sec land"><h1>11. Summary of critical control points</h1><table><tr><th>CCP</th><th>Step</th><th>Critical limit</th><th>Target</th><th>How often</th><th>Record</th></tr>${ccps.join('')}</table><div class="note">Temperatures are measured in the centre of the food with a clean, disinfected, calibrated probe thermometer unless the table says otherwise.</div></div>`);
  const vers = (meta.versions || []).slice().sort((a, x) => a.version - x.version);
  o.push(`<div class="sec"><h1>12. Verification, validation and review</h1>
<h2>Validation (is the plan right?)</h2><ul><li>Safetybiz walks through each flow chart on site before the plan is issued and records the check in section 9.</li><li>Limits are taken from UK guidance and confirmed by the HACCP team leader.</li></ul>
<h2>Verification (is it being followed and does it work?)</h2><ul><li>Manager: 4-weekly review of all records.</li><li>Probe thermometers checked monthly.</li><li>Safetybiz: ${val(c.verification?.safetybiz, 'visit or audit frequency')}, checking records, observing practice and probing food.</li><li>Customer complaints, environmental health inspection reports and the food hygiene rating are reviewed.</li></ul>
<h2>When this plan is reviewed</h2><ul><li>At least once a year.</li><li>When the menu, recipes, suppliers, equipment, processes or key staff change.</li><li>After a food safety incident, a complaint of illness, or an environmental health visit.</li></ul>
<h2>Review log</h2><table class="blank"><tr><th>Version</th><th>Locked</th><th>Reason for review or change</th><th>Prepared by</th><th>Signed off by</th></tr>
${vers.map((v) => { const s = (meta.signoffs || []).find((x) => x.version === v.version); return `<tr><td>${v.version}</td><td>${e(fdate(v.locked_at))}</td><td>${e(v.reason)}${v.restored_from ? ` (restored from version ${v.restored_from})` : ''}</td><td>${e(v.locked_by_name || 'Safetybiz')}</td><td>${s ? e(s.full_name + ', ' + fdate(s.signed_at)) : ''}</td></tr>`; }).join('')}${'<tr><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(Math.max(0, 3 - vers.length))}</table>
<h2>External verification by Safetybiz</h2><table class="blank"><tr><th>Date</th><th>Verified by</th><th>Findings</th><th>Signed</th></tr>${'<tr><td></td><td></td><td></td><td></td></tr>'.repeat(4)}</table></div>`);
  o.push(`<div class="sec"><h1>13. Records and checklists</h1><p>These records show the plan is being followed. Printable templates are supplied with this plan. Keep completed records for at least 12 months.</p><table><tr><th>No.</th><th>Record</th><th>How often</th></tr>${cks.map((k) => `<tr><td>${e(k.code)}</td><td>${e(k.name)}</td><td>${e(k.period)}</td></tr>`).join('')}</table></div>`);
  o.push(`<div class="sec"><h1>Appendix: deciding whether a step is a CCP</h1><p>The HACCP team asks these questions for each significant hazard at each step.</p><ol>${(c.ccp_questions || []).map((q) => `<li style="margin:2mm 0">${e(q.replace(/^Q\d\.\s*/, ''))}</li>`).join('')}</ol></div>`);
  const foot = `${(b.name || meta.org || '')} · Food safety management system and HACCP plan · ${draft ? 'Working draft' : 'Version ' + meta.version} · ${meta.issued ? 'Issued ' + meta.issued + ' · ' : ''}Prepared by Safetybiz`;
  return page('Food safety management system and HACCP plan', o.join(''), foot);
}

export function checklistsHTML(c, meta = {}) {
  const b = c.business || {}, B = e(b.name || meta.org || ''), S = e(b.site || meta.site || '');
  const ver = meta.version === 'Draft' ? 'Working draft' : 'Plan version ' + meta.version;
  const lim = limitsFor(c);
  const o = (c.checklists || []).filter((k) => k.on !== false).map((k, i) => {
    const cls = (i ? 'sec ' : '') + 'ck' + (k.orientation === 'landscape' ? ' land' : '');
    const hdr = `<div class="hdr"><div>Business: <span>${B || '&nbsp;'}</span></div><div>Site: <span>${S || '&nbsp;'}</span></div><div>Week commencing / date: <span>&nbsp;</span></div></div>`;
    const body = ckBody(k, lim);
    return `<div class="${cls}"><h1>${e(k.code)} ${e(k.name)}</h1><div class="muted" style="margin-bottom:2mm">${e(k.period)} · ${ver}</div>${hdr}${body}</div>`;
  });
  return page('Food safety checklists', o.join(''), `${b.name || meta.org || ''} · Food safety checklists · ${ver} · Prepared by Safetybiz`);
}
// The table part of one printed checklist (also used by the Template library).
export function ckBody(k, lim = {}) {
  const days = Array.isArray(k.days) && k.days.length ? k.days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  if (k.kind === 'tick') return `<table class="tick"><tr><th>Check</th>${days.map((d) => `<th style="width:8%">${d}</th>`).join('')}</tr>${(k.items || []).map((x) => `<tr><td>${e(x)}</td>${'<td></td>'.repeat(days.length)}</tr>`).join('')}<tr><td><b>Initials</b></td>${'<td></td>'.repeat(days.length)}</tr></table><p class="muted">${e(k.tick_note || 'Tick each check. If anything is wrong, put a cross and write what you did in the corrective action log.')}</p>`;
  else if (k.kind === 'units') return `<table><tr><th style="width:16%">Fridge / freezer</th>${days.map((d) => `<th colspan="2" style="text-align:center">${d}</th>`).join('')}</tr><tr><th></th>${'<th>AM</th><th>PM</th>'.repeat(7)}</tr>${(`<tr><td></td>${'<td></td>'.repeat(14)}</tr>`).repeat(k.units || 6)}<tr><td><b>Initials</b></td>${'<td></td>'.repeat(14)}</tr></table>
<p class="muted">${e(lim.fridge ? `Fridges: critical limit ${lim.fridge}. Freezers: critical limit ${lim.freezer || '-15 °C or below'}.` : k.note || '')} Record AM and PM. If out of range, follow the corrective actions in the plan and write them below.</p><table><tr><th>Date and time</th><th>Unit</th><th>Reading</th><th>Action taken</th><th>Initials</th></tr>${'<tr><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(4)}</table>`;
  else if (k.kind === 'questions') return `<table><tr><th style="width:45%">Question</th><th>Answer and action</th></tr>${(k.items || []).map((x) => `<tr><td style="height:15mm">${e(x)}</td><td></td></tr>`).join('')}</table>`;
  return `<table><tr>${(k.columns || []).map((h) => `<th>${e(h)}</th>`).join('')}</tr>${(`<tr>${'<td></td>'.repeat((k.columns || []).length)}</tr>`).repeat(k.rows || 14)}</table>`;
}
// critical limits from the plan for the temperature sheets
function limitsFor(c) {
  const lim = (code) => stepOf(c, code)?.hazards?.[0]?.controls?.[0]?.limit || '';
  return { fridge: lim('3A'), freezer: lim('3B') };
}

export function openPrint(html) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (_) { /* the person can print from the window */ } }, 600);
  return true;
}

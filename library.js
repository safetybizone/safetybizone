// Template library. Three parts (Risk assessment templates live in ratpl.js):
//  * Job templates (Safetybiz only): versions of the service job forms that engineers pick when starting a job.
//  * Shop check templates: ready-made Safetybiz documents for health and safety, fire safety and food safety
// (assessments, checklists, logs, forms, policies and procedures). Separate from the Topic library.
// Only Safetybiz superadmins add or change templates; organisation administrators and managers open, print and
// download them (the database decides who sees which: General plus the organisation's sectors). Staff don't see it.
import { sb, $, esc, fd, today, uid, toast, openModal, closeModal, fetchAll, rows, byId, niceError, D } from './core.js';
import { page, ckBody, openPrint } from './food-doc.js';
import { LOGO } from './pdf.js';
import { jobsView, jobPage, jobClick, jobsField, jobsCount } from './jobtpl.js';
import { rtTab } from './ratpl.js';

export const AREAS = ['Health and safety', 'Fire safety', 'Food safety'];
const KINDS = [['Assessment', 'Assessments'], ['Checklist', 'Checklists'], ['Log', 'Logs and records'], ['Form', 'Forms'], ['Policy', 'Policies'], ['SOP', 'Procedures (SOPs)']];
const AREA_ICON = { 'Health and safety': '⛑', 'Fire safety': '🔥', 'Food safety': '🍽' };
const AREA_HINT = { 'Health and safety': 'Accidents, inspections, COSHH, training, policies', 'Fire safety': 'Fire risk assessment, alarm, emergency lighting, drills', 'Food safety': 'Temperature logs, opening and closing checks, cleaning' };
const LAYOUTS = [['tick', 'Tick list (checks by day)'], ['table', 'Table with blank rows'], ['questions', 'Questions with space to answer'], ['assess', 'Assessment (details, Yes / No / N/A questions, action plan)'], ['policy', 'Policy text'], ['sop', 'Procedure (purpose and steps)']];
const MAX_MB = 20, NEW_DAYS = 60;
const S = { loaded: false, loading: null, area: '', kind: '', q: '', tab: 'jobs' };
let CTX = { super: false, admin: false, org: '', site: '', sectors: [] };

// ---------- data ----------
export async function libLoad(force) {
  if (S.loaded && !force) return;
  if (S.loading && !force) return S.loading;
  S.loading = fetchAll('library_templates').then((t) => { D.library_templates = t; S.loaded = true; })
    .catch((e) => { toast(niceError(e), true); D.library_templates = []; S.loaded = true; }).finally(() => { S.loading = null; });
  return S.loading;
}
const all = () => rows('library_templates').filter((t) => CTX.admin || t.active);
const isNew = (t) => t.version > 1 && t.reviewed_on && t.reviewed_on >= new Date(Date.now() - NEW_DAYS * 864e5).toISOString().slice(0, 10);
const kindName = (k) => (KINDS.find((x) => x[0] === k) || [k, k])[1];
const kindTag = (k) => `<span class="tag">${esc({ Assessment: 'Assessment', Checklist: 'Checklist', Log: 'Log', Form: 'Form', Policy: 'Policy', SOP: 'Procedure' }[k] || k)}</span>`;

// ---------- screens ----------
export function libView(r, ctx) {
  CTX = ctx;
  if (!S.loaded) { libLoad().then(() => window.__render()); return '<div class="page"><p class="muted">Loading templates…</p></div>'; }
  if (CTX.admin && r[1] === 'job') return jobPage(r[2], r[3], CTX);
  // Tabs: Job templates (Safetybiz only), Risk assessment templates (ratpl.js) and Shop check templates.
  if (!CTX.admin && S.tab === 'jobs') S.tab = 'shop'; // organisations land on the shop checks, as before
  const b = (k, l) => `<button class="${S.tab === k ? 'on' : ''}" data-act="lbTab" data-v="${k}">${l}</button>`;
  const tabs = `<div class="seg" style="margin-bottom:14px">${CTX.admin ? b('jobs', `Job templates (${jobsCount()})`) : ''}${b('ra', 'Risk assessment templates')}${b('shop', `Shop check templates (${all().length})`)}</div>`;
  if (S.tab === 'ra') return `<div class="page">${tabs}${rtTab()}</div>`;
  return (S.tab === 'jobs' ? jobsView(CTX, S.q) : shopView()).replace('<div class="page">', '<div class="page">' + tabs);
}

function shopView() {
  const q = S.q.toLowerCase();
  const base = all(), list = base.filter((t) => (!S.area || t.area === S.area) && (!S.kind || t.kind === S.kind)
    && (!q || [t.title, t.summary, t.code, t.frequency, (t.sectors || []).join(' ')].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title));
  const fresh = base.filter((t) => t.active && isNew(t) && t.change_note);
  const tile = (a) => { const n = base.filter((t) => t.area === a).length;
    return `<button class="lbt${S.area === a ? ' on' : ''}" data-act="lbArea" data-v="${esc(a)}"><span class="ic" aria-hidden="true">${AREA_ICON[a]}</span><b>${esc(a)}</b><span class="muted">${n} template${n === 1 ? '' : 's'}<span class="lbh"> · ${esc(AREA_HINT[a])}</span></span></button>`; };
  const kinds = KINDS.filter(([k]) => base.some((t) => t.kind === k && (!S.area || t.area === S.area)));
  const g = {}; list.forEach((t) => (g[t.area] ||= []).push(t));
  const row = (t) => `<tr${CTX.super ? ` class="click" data-act="lbEdit" data-id="${t.id}"` : ''}><td data-l="Template"><b>${esc(t.title)}</b>${t.active ? '' : ' <span class="tag">Retired</span>'}${isNew(t) ? ' <span class="tag warn">Updated</span>' : ''}${t.audience === 'admins' ? ' <span class="tag">Admins only</span>' : ''}<br><span class="muted">${esc(t.summary || '')}</span></td>
    <td data-l="Type">${kindTag(t.kind)}</td><td data-l="How often">${esc(t.frequency || '—')}</td><td data-l="Version">v${t.version}<br><span class="muted">Reviewed ${fd(t.reviewed_on)}</span></td>
    <td><div class="row" style="flex-wrap:nowrap">${hasLayout(t) ? `<button class="btn sm pri" data-act="lbPrint" data-id="${t.id}">Open and print</button>` : ''}${t.file_path ? `<button class="btn sm${hasLayout(t) ? '' : ' pri'}" data-act="lbFile" data-id="${t.id}">Download ${esc(fileKind(t.file_name))}</button>` : ''}</div></td></tr>`;
  return `<div class="page"><div class="sect"><div><h2>Template library</h2><p class="hint">Ready-made documents from Safetybiz, checked and kept up to date by us. Open one to print it or save it as a PDF, fill it in and keep it with your records.${CTX.admin ? '' : ' Risk assessments are built in Risk assessments.'}</p></div>${CTX.super ? '<button class="btn pri" data-act="lbEdit">+ Add template</button>' : ''}</div>
  <div class="lbtiles">${AREAS.map(tile).join('')}</div>
  ${fresh.length ? `<div class="panel" style="margin-bottom:14px"><h3 style="font-size:16px;margin-bottom:6px">Recently updated</h3>${fresh.map((t) => `<a class="li" href="javascript:void 0" data-act="lbPrint" data-id="${t.id}"><span class="tag warn">v${t.version}</span><span><b>${esc(t.title)}</b><br><span class="muted">${fd(t.reviewed_on)} · ${esc(t.change_note)}</span></span></a>`).join('')}</div>` : ''}
  <div class="row" style="margin-bottom:12px"><input id="lb-q" type="search" data-lb="q" value="${esc(S.q)}" placeholder="Search templates, e.g. fridge, fire drill, COSHH…" style="max-width:340px">
  <div class="seg"><button class="${S.kind ? '' : 'on'}" data-act="lbKind" data-v="">All types</button>${kinds.map(([k, n]) => `<button class="${S.kind === k ? 'on' : ''}" data-act="lbKind" data-v="${k}">${esc(n)}</button>`).join('')}</div>
  ${S.area || S.kind || S.q ? '<button class="btn sm ghost" data-act="lbClear">Clear filters</button>' : ''}<span class="muted">${list.length} template${list.length === 1 ? '' : 's'}</span></div>
  ${list.length ? AREAS.filter((a) => g[a]).map((a) => `<h3 style="font-size:16px;margin:18px 0 8px">${AREA_ICON[a]} ${esc(a)} <span class="muted">(${g[a].length})</span></h3><div class="tw"><table class="stack"><thead><tr><th>Template</th><th>Type</th><th>How often</th><th>Version</th><th></th></tr></thead><tbody>${g[a].map(row).join('')}</tbody></table></div>`).join('')
    : `<div class="empty"><h3>No templates found</h3><p class="muted">${base.length ? 'Try another search or clear the filters.' : CTX.super ? 'Run data-023-template-library.sql for the Safetybiz starter templates, or add one.' : 'Safetybiz has not shared any templates for your sectors yet.'}</p></div>`}</div>`;
}
const hasLayout = (t) => !!(t.content && t.content.kind);
const fileKind = (n) => (/\.docx?$/i.test(n || '') ? 'Word' : /\.pdf$/i.test(n || '') ? 'PDF' : /\.xlsx?$/i.test(n || '') ? 'Excel' : 'file');

// ---------- printed document ----------
const fillIn = (s, org) => esc(s).replace(/\[Business name\]/g, org ? esc(org) : '[Business name]').replace(/\[([^\]]+)\]/g, '<span class="fill">[$1]</span>');
export function docHTML(t, meta = {}) {
  const c = t.content || {}, org = meta.org || '', land = c.orientation === 'landscape';
  const head = `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8mm"><div><h1 style="margin-bottom:1.5mm">${esc(t.title)}</h1><div class="muted" style="margin-bottom:3mm">${esc([t.code, t.frequency, 'Template version ' + t.version].filter(Boolean).join(' · '))}</div></div><img src="${LOGO}" alt="Safetybiz" style="height:12mm"></div>`;
  const hdr = `<div class="hdr"><div>Business: <span>${esc(org) || '&nbsp;'}</span></div><div>Site: <span>${esc(meta.site || '') || '&nbsp;'}</span></div><div>${c.kind === 'tick' ? 'Week commencing' : 'Date'}: <span>&nbsp;</span></div></div>`;
  let body = '';
  if (c.kind === 'policy') body = (c.sections || []).map((s) => `<h2>${esc(s.h)}</h2>${(s.p || []).map((p) => `<p>${fillIn(p, org)}</p>`).join('')}${(s.items || []).length ? `<ul>${s.items.map((x) => `<li>${fillIn(x, org)}</li>`).join('')}</ul>` : ''}`).join('');
  else if (c.kind === 'sop') body = `${hdr}<h2>Purpose</h2><p>${fillIn(c.purpose || '', org)}</p>${c.ppe ? `<h2>Protective equipment</h2><p>${fillIn(c.ppe, org)}</p>` : ''}<h2>Steps</h2><ol>${(c.steps || []).map((x) => `<li style="margin:1.5mm 0">${fillIn(x, org)}</li>`).join('')}</ol>
    <h2>Staff trained in this procedure</h2><table class="sig"><tr><th>Name</th><th>Signature</th><th>Date</th><th>Trained by</th></tr>${'<tr><td></td><td></td><td></td><td></td></tr>'.repeat(6)}</table>`;
  else if (c.kind === 'assess') {
    const yn = (s) => /^(Result|\d+\. Overall)/i.test(s.h);
    body = `${(c.fields || []).length ? `<table>${c.fields.map((f) => `<tr><td style="width:38%;background:#f4f7f6"><b>${esc(f)}</b></td><td>${f.startsWith('Premises') && org ? esc(org + (meta.site ? ' · ' + meta.site : '')) : ''}</td></tr>`).join('')}</table>` : ''}
    ${(c.sections || []).map((s) => `<h2>${esc(s.h)}</h2>${yn(s) ? `<table>${s.items.map((x) => `<tr><td style="width:45%;height:11mm">${esc(x)}</td><td></td></tr>`).join('')}</table>`
      : `<table><tr><th>Check</th><th style="width:7%">Yes</th><th style="width:7%">No</th><th style="width:7%">N/A</th><th style="width:30%">Comments and evidence</th></tr>${s.items.map((x) => `<tr><td>${esc(x)}</td><td></td><td></td><td></td><td></td></tr>`).join('')}</table>`}`).join('')}
    ${c.actions ? `<h2>Action plan</h2><p class="muted">Every "No" needs an action. Priority: High (within 1 week), Medium (within 1 month), Low (within 3 months).</p><table><tr><th style="width:5%">No.</th><th>Action needed</th><th style="width:11%">Priority</th><th style="width:15%">Who</th><th style="width:12%">By when</th><th style="width:12%">Done (date)</th></tr>${Array.from({ length: 8 }, (_, i) => `<tr><td>${i + 1}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}</table>
    <table class="sig"><tr><th>Assessor signature</th><th>Date</th><th>Responsible person signature</th><th>Date</th></tr><tr><td></td><td></td><td></td><td></td></tr></table>` : ''}`;
  } else {
    const k = t.area !== 'Food safety' && c.kind === 'tick' && !c.tick_note ? { ...c, tick_note: 'Tick each check. If anything is wrong, put a cross, tell your manager and write what was done on the back of this sheet.' } : c;
    body = `${hdr}${ckBody(k)}${c.note && c.kind !== 'units' ? `<p class="muted">${esc(c.note)}</p>` : ''}`;
  }
  const foot = `${org ? org + ' · ' : ''}${t.title} · Safetybiz template ${t.code || ''} v${t.version} · ${t.area}`;
  return page(t.title, `<div class="ck${land ? ' land' : ''}">${head}${body}</div>`, foot);
}

// ---------- superadmin editor ----------
const toLines = (a) => (a || []).join('\n');
const fromLines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const sectionsToText = (secs, policy) => (secs || []).map((s) => `## ${s.h}\n${(s.p || []).join('\n')}${(s.p || []).length && (s.items || []).length ? '\n' : ''}${(s.items || []).map((x) => (policy ? '- ' : '') + x).join('\n')}`).join('\n\n');
function textToSections(txt, policy) {
  const out = []; let cur = null;
  txt.split('\n').map((x) => x.trim()).filter(Boolean).forEach((l) => {
    if (l.startsWith('##')) { cur = { h: l.replace(/^#+\s*/, ''), p: [], items: [] }; out.push(cur); return; }
    if (!cur) { cur = { h: policy ? 'Statement' : 'Checks', p: [], items: [] }; out.push(cur); }
    if (!policy || /^[-•*]\s*/.test(l)) cur.items.push(l.replace(/^[-•*]\s*/, '')); else cur.p.push(l);
  });
  return out.map((s) => (s.p.length ? s : { h: s.h, items: s.items }));
}
function layoutFields(kind, c) {
  if (kind === 'tick') return `<label class="full">Checks, one per line<textarea id="le-items" style="min-height:160px">${esc(toLines(c.items))}</textarea></label><label class="full">Columns across the top, one per line (leave empty for Mon to Sun)<textarea id="le-days" style="min-height:60px">${esc(toLines(c.days))}</textarea></label>`;
  if (kind === 'questions') return `<label class="full">Questions, one per line<textarea id="le-items" style="min-height:160px">${esc(toLines(c.items))}</textarea></label>`;
  if (kind === 'table') return `<label class="full">Column headings, one per line<textarea id="le-cols" style="min-height:140px">${esc(toLines(c.columns))}</textarea></label><label>Blank rows<input id="le-rows" type="number" min="1" max="40" value="${c.rows || 14}"></label><label class="full">Note under the table (optional)<input id="le-note" value="${esc(c.note || '')}"></label>`;
  if (kind === 'assess') return `<label class="full">Details to fill in at the top, one per line<textarea id="le-fields" style="min-height:90px">${esc(toLines(c.fields))}</textarea></label><label class="full">Questions: start each section with ## and its heading, then one question per line. A section headed "Result" gets space to write instead of Yes / No / N/A.<textarea id="le-secs" style="min-height:220px">${esc(sectionsToText(c.sections))}</textarea></label><label class="chk full"><input type="checkbox" id="le-act"${c.actions ? ' checked' : ''}> Add an action plan and signatures at the end</label>`;
  if (kind === 'policy') return `<label class="full">Policy text: start each heading with ##, bullet points with -. Words in [square brackets] print in orange for the business to fill in; [Business name] fills in automatically.<textarea id="le-secs" style="min-height:260px">${esc(sectionsToText(c.sections, true))}</textarea></label>`;
  return `<label class="full">Purpose<textarea id="le-purpose" style="min-height:60px">${esc(c.purpose || '')}</textarea></label><label class="full">Protective equipment (optional)<input id="le-ppe" value="${esc(c.ppe || '')}"></label><label class="full">Steps, one per line<textarea id="le-steps" style="min-height:160px">${esc(toLines(c.steps))}</textarea></label>`;
}
function readLayout(kind, orientation) {
  const v = (id) => ($('#' + id)?.value || '');
  const c = { kind, orientation };
  if (kind === 'tick') { c.items = fromLines(v('le-items')); const d = fromLines(v('le-days')); if (d.length) c.days = d; }
  else if (kind === 'questions') c.items = fromLines(v('le-items'));
  else if (kind === 'table') { c.columns = fromLines(v('le-cols')); c.rows = Math.min(40, Math.max(1, +v('le-rows') || 14)); if (v('le-note').trim()) c.note = v('le-note').trim(); }
  else if (kind === 'assess') { c.fields = fromLines(v('le-fields')); c.sections = textToSections(v('le-secs')).map((s) => ({ h: s.h, items: s.items })); c.actions = $('#le-act').checked; }
  else if (kind === 'policy') c.sections = textToSections(v('le-secs'), true);
  else if (kind === 'sop') { c.purpose = v('le-purpose').trim(); if (v('le-ppe').trim()) c.ppe = v('le-ppe').trim(); c.steps = fromLines(v('le-steps')); }
  return c;
}
const LAYOUT_FOR_KIND = { Assessment: 'assess', Checklist: 'tick', Log: 'table', Form: 'questions', Policy: 'policy', SOP: 'sop' };
function editModal(id) {
  const t = id ? byId('library_templates', id) : { title: '', code: '', area: S.area || 'Health and safety', kind: S.kind || 'Checklist', sectors: ['General'], summary: '', frequency: '', audience: 'everyone', active: true, version: 0, content: { kind: LAYOUT_FOR_KIND[S.kind || 'Checklist'], orientation: 'portrait' } };
  const c = t.content || {}, lay = c.kind || '', secs = ['General', ...CTX.sectors];
  openModal(`<h3>${id ? 'Edit template' : 'Add template'}</h3>${id ? `<p class="hint" style="margin-top:-6px">Version ${t.version}, reviewed ${fd(t.reviewed_on)}${t.change_note ? ' · ' + esc(t.change_note) : ''}</p>` : ''}
  <div class="g2"><label class="full">Title<input id="le-t" value="${esc(t.title)}"></label>
  <label>Area<select id="le-area">${AREAS.map((a) => `<option${a === t.area ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
  <label>Type<select id="le-kind">${KINDS.map(([k, n]) => `<option value="${k}"${k === t.kind ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
  <label>Reference code (optional)<input id="le-code" value="${esc(t.code || '')}" placeholder="e.g. FS10"></label><label>How often<input id="le-freq" value="${esc(t.frequency || '')}" placeholder="e.g. Weekly"></label>
  <label class="full">Short description (shown in the list)<textarea id="le-sum" style="min-height:56px">${esc(t.summary || '')}</textarea></label>
  <div class="full"><label>Sectors (General is shown to every organisation)</label><div class="row" id="le-secs-ck" style="margin-top:4px">${secs.map((x) => `<label class="chk"><input type="checkbox" value="${esc(x)}"${(t.sectors || []).includes(x) ? ' checked' : ''}> ${esc(x)}</label>`).join('')}</div></div>
  <label>Who can see it<select id="le-aud"><option value="everyone"${t.audience === 'everyone' ? ' selected' : ''}>Organisation administrators and managers</option><option value="admins"${t.audience === 'admins' ? ' selected' : ''}>Organisation administrators only</option></select></label>
  <label>Printed layout<select id="le-lay"><option value="">None (uploaded file only)</option>${LAYOUTS.map(([k, n]) => `<option value="${k}"${k === lay ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
  <label>Page<select id="le-or"><option value="portrait"${c.orientation !== 'landscape' ? ' selected' : ''}>Portrait</option><option value="landscape"${c.orientation === 'landscape' ? ' selected' : ''}>Landscape</option></select></label>
  <div class="full g2" id="le-layout">${lay ? layoutFields(lay, c) : ''}</div>
  <label class="full">Word or PDF file (optional, up to ${MAX_MB} MB)${t.file_name ? ` · current: <b>${esc(t.file_name)}</b> <label class="chk" style="display:inline-flex"><input type="checkbox" id="le-rmfile"> remove</label>` : ''}<input id="le-file" type="file" accept=".doc,.docx,.pdf,.xls,.xlsx,application/pdf"></label>
  ${id ? `<div class="full panel" style="padding:10px 12px"><label class="chk"><input type="checkbox" id="le-newv"> Publish as version ${t.version + 1} (organisations see it as "Updated")</label><label style="margin-top:6px">What changed<input id="le-note-v" placeholder="e.g. Added lithium-ion battery charging checks"></label><label class="chk" style="margin-top:6px"><input type="checkbox" id="le-rev"> Mark as reviewed today, no changes to the wording</label></div>` : ''}</div>
  <div class="ft">${id ? `<button class="btn ${t.active ? 'dng' : ''}" data-act="lbRetire" data-id="${id}" style="margin-right:auto">${t.active ? 'Retire' : 'Bring back'}</button>${hasLayout(t) ? `<button class="btn" data-act="lbPrint" data-id="${id}">Preview</button>` : ''}` : ''}<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="lbSave" data-id="${id || ''}">Save template</button></div>`, true);
  $('#le-lay').onchange = (e) => { $('#le-layout').innerHTML = e.target.value ? layoutFields(e.target.value, {}) : ''; };
  $('#le-kind').onchange = (e) => { if (!id && !($('#le-layout').querySelector('textarea')?.value)) { $('#le-lay').value = LAYOUT_FOR_KIND[e.target.value]; $('#le-lay').onchange({ target: $('#le-lay') }); } };
}
async function save(id, btn) {
  const t = id ? byId('library_templates', id) : null, title = $('#le-t').value.trim(), lay = $('#le-lay').value;
  if (!title) return toast('Enter a title', true);
  const sectors = [...document.querySelectorAll('#le-secs-ck input:checked')].map((x) => x.value);
  if (!sectors.length) return toast('Tick at least one sector (General for everyone)', true);
  const f = $('#le-file').files[0], rm = $('#le-rmfile')?.checked;
  if (!lay && !f && (!t || !t.file_path || rm)) return toast('Choose a printed layout or upload a file', true);
  if (f && f.size > MAX_MB * 1024 * 1024) return toast(`That file is over ${MAX_MB} MB`, true);
  const newV = $('#le-newv')?.checked, note = ($('#le-note-v')?.value || '').trim();
  if (newV && !note) return toast('Say what changed in this version', true);
  const row = { title, area: $('#le-area').value, kind: $('#le-kind').value, code: $('#le-code').value.trim() || null, frequency: $('#le-freq').value.trim() || null,
    summary: $('#le-sum').value.trim() || null, sectors, audience: $('#le-aud').value, content: lay ? readLayout(lay, $('#le-or').value) : {} };
  if (newV) Object.assign(row, { version: t.version + 1, reviewed_on: today(), change_note: note });
  else if ($('#le-rev')?.checked) row.reviewed_on = today();
  btn.disabled = true; btn.textContent = 'Saving…';
  const old = t && t.file_path;
  if (f) {
    const path = `templates/${uid()}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`;
    const { error } = await sb.storage.from('library').upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
    if (error) { btn.disabled = false; btn.textContent = 'Save template'; return toast('Upload failed: ' + error.message, true); }
    Object.assign(row, { file_path: path, file_name: f.name });
  } else if (rm) Object.assign(row, { file_path: null, file_name: null });
  const q = id ? sb.from('library_templates').update(row).eq('id', id).select().single() : sb.from('library_templates').insert(row).select().single();
  const { data, error } = await q;
  if (error) { btn.disabled = false; btn.textContent = 'Save template'; return toast(niceError(error), true); }
  if (old && (f || rm)) sb.storage.from('library').remove([old]).catch(() => {});
  D.library_templates = rows('library_templates').filter((x) => x.id !== data.id).concat(data);
  closeModal(); toast(id ? (newV ? `Published version ${data.version}` : 'Template saved') : 'Template added'); window.__render();
}

// ---------- events ----------
export async function libClick(e, b) {
  const a = b.dataset.act, t = b.dataset.id ? byId('library_templates', b.dataset.id) : null;
  if (a === 'lbTab') { S.tab = b.dataset.v; S.q = ''; return window.__render(); }
  if (CTX.admin && (a.startsWith('lbJob') || a.startsWith('lbEd') || a.startsWith('lbPv')) && await jobClick(a, b)) return;
  if (a === 'lbArea') { S.area = S.area === b.dataset.v ? '' : b.dataset.v; S.kind = ''; return window.__render(); }
  if (a === 'lbKind') { S.kind = b.dataset.v; return window.__render(); }
  if (a === 'lbClear') { S.area = ''; S.kind = ''; S.q = ''; return window.__render(); }
  if (a === 'lbPrint' && t) { if (!openPrint(docHTML(t, { org: CTX.org, site: CTX.site }))) toast('Allow pop-ups for this site to open the template', true); return; }
  if (a === 'lbFile' && t) {
    const w = window.open('', '_blank');
    const { data, error } = await sb.storage.from('library').createSignedUrl(t.file_path, 300, { download: t.file_name || true });
    if (error) { if (w) w.close(); return toast('Could not open the file: ' + error.message, true); }
    if (w) w.location = data.signedUrl; else location.href = data.signedUrl; return;
  }
  if (!CTX.super) return;
  if (a === 'lbEdit') return editModal(b.dataset.id);
  if (a === 'lbSave') return save(b.dataset.id, b);
  if (a === 'lbRetire' && t) {
    const { data, error } = await sb.from('library_templates').update({ active: !t.active }).eq('id', t.id).select().single();
    if (error) return toast(niceError(error), true);
    Object.assign(t, data); closeModal(); toast(t.active ? 'Template is back in the library' : 'Template retired: organisations no longer see it'); window.__render();
  }
}
// Search box. Returns true when the page should re-render.
export function libField(el) { if (el.dataset.lb === 'q') { S.q = el.value; return true; } return jobsField(el); }
export const libCount = () => (S.loaded ? all().filter((t) => t.active).length + jobsCount() : '');

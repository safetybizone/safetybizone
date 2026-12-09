// Job templates (Safetybiz only), shown in the Template library: the working forms engineers pick in the New service job
// picker. Each template has numbered versions: Draft → Awaiting review → Published → Superseded. New jobs use the
// published version; a job keeps a copy of the version it started with, so its record and certificate never change.
// Every version records the standards and guidance (with editions) it was checked against, the review scope, the
// evidence, and the reviewer and their competence. Superadmins copy, edit drafts, review and publish (through the
// jt_* database functions in migration 024); other Safetybiz administrators can view, preview and start jobs.
import { sb, $, esc, fd, toast, openModal, closeModal, confirmBox, fetchAll, rows, byId, niceError, D } from './core.js';
import { FORMS, mergeForm, resolveTpl, previewJobHtml, previewJobPdf } from './services.js';

export const SVC_ORDER = ['fra', 'fa', 'el', 'ext', 'pat', 'mfc'];
const SVC_HEAD = { fra: 'Fire risk assessment', fa: 'Fire alarm', el: 'Emergency lighting', ext: 'Fire extinguishers', pat: 'Portable appliances (PAT)', mfc: 'Monthly visits' };
const SCOPES = ['Whole form and client document', 'Changed sections only', 'Client document wording only'];
const J = { st: '', ed: null, pv: null };
const TOOK = 'Taken back to draft for editing.'; // note left when a version awaiting review is taken back to edit
let CTX = { super: false };

// ---------- data ----------
const vers = (tid) => rows('job_template_versions').filter((v) => v.template_id === tid).sort((a, b) => b.version - a.version);
const liveV = (t) => vers(t.id).find((v) => v.status === 'Published');
const pendingV = (t) => vers(t.id).find((v) => v.status === 'Draft' || v.status === 'Awaiting review');
export const pickable = (t) => t.active && t.published_version != null;
// A version (or a template row) as the form it gives.
const asTpl = (t, v) => ({ id: t.id, code: t.code, service: t.service, is_standard: t.is_standard, version: v ? v.version : t.version, vid: v?.id,
  name: (v || t).name, title: (v || t).title, std_long: (v || t).std_long, fields: (v || t).fields || [], groups: (v || t).groups || [], replace_groups: !!(v || t).replace_groups,
  visit_type: (v || t).visit_type, months: (v || t).months, preset: (v || t).preset || {}, doc_type: (v || t).doc_type });
const formOf = (t, v) => mergeForm(FORMS[t.service], resolveTpl(asTpl(t, v)));
const qCount = (f) => f.groups.reduce((n, g) => n + g.items.length, 0);
const formSize = (f) => `${f.groups.length} section${f.groups.length === 1 ? '' : 's'} · ${qCount(f)} questions${f.register ? ' + ' + f.register.t.toLowerCase() : ''}`;
const docTitle = (t, v) => (v || t).title || FORMS[t.service].title;
const docTypeName = (t, v) => (v || t).doc_type || rows('compliance_doc_types').find((d) => FORMS[t.service].doc.test(d.name))?.name || '—';
const jobsOn = (t, v) => rows('service_jobs').filter((j) => j.data?.tpl?.id === t.id && j.data.tpl.version === v.version).length;
const STAG = { Published: '<span class="tag ok">Published</span>', 'Awaiting review': '<span class="tag warn">Awaiting technical review</span>', Draft: '<span class="tag">Draft</span>', Superseded: '<span class="tag miss">Superseded</span>' };
const svcTag = (k) => `<span class="svt" style="background:${FORMS[k].color}">${esc(FORMS[k].short)}</span>`;
const lines = (a) => (a || []).map((x) => esc(x)).join('<br>');
async function reload() {
  const [t, v] = await Promise.all([fetchAll('job_templates'), fetchAll('job_template_versions')]);
  D.job_templates = t; D.job_template_versions = v;
}
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(niceError(error), true); return { error }; }
  await reload(); return { data };
}

// ---------- list ----------
export function jobsView(ctx, q) {
  CTX = ctx; q = (q || '').toLowerCase();
  const show = (t) => (CTX.super || pickable(t)) && (!q || [t.name, t.description, FORMS[t.service].name].join(' ').toLowerCase().includes(q))
    && (!J.st || (J.st === 'Retired' ? !t.active : t.active && (J.st === 'Published' ? !!liveV(t) : pendingV(t)?.status === J.st)));
  const row = (t) => { const lv = liveV(t), pv = pendingV(t), f = formOf(t, lv || pv);
    const status = !t.active ? '<span class="tag">Retired</span>' : lv ? STAG.Published + (pv ? `<br><span class="muted">v${pv.version} ${pv.status === 'Draft' ? 'draft in progress' : 'awaiting review'}</span>` : '')
      : pv ? STAG[pv.status] + `<br><span class="muted">v${pv.version} ${pv.status === 'Draft' ? 'not yet submitted' : 'submitted ' + fd(pv.submitted_at)}</span>` : '—';
    return `<tr class="click" data-act="lbJobOpen" data-id="${t.id}"><td data-l="Template"><b>${esc(t.name)}</b>${t.is_standard ? ' <span class="tag ok">Standard</span>' : ''}<br><span class="muted" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(t.description || '')}</span></td>
      <td data-l="Engineer form">${formSize(f)}</td><td data-l="Client receives">${esc(docTitle(t, lv || pv))}</td>
      <td data-l="Live version">${lv ? `v${lv.version}<br><span class="muted">${fd(lv.published_at)}</span>` : '—'}</td><td data-l="Status">${status}</td>
      <td><div class="row" style="flex-wrap:nowrap"><button class="btn sm" data-act="lbJobPrev" data-id="${t.id}">Preview</button>${CTX.super && t.active ? `<button class="btn sm" data-act="lbJobEdit" data-id="${t.id}">Edit</button>` : ''}${CTX.super ? `<button class="btn sm" data-act="lbJobCopy" data-id="${t.id}">Copy</button>` : ''}${pickable(t) ? `<button class="btn sm pri" data-act="svNew" data-tpl="${t.id}">Start a job</button>` : ''}</div></td></tr>`; };
  const blocks = SVC_ORDER.map((svc) => { const list = rows('job_templates').filter((t) => t.service === svc && show(t)).sort((a, b) => b.is_standard - a.is_standard || a.sort - b.sort || a.name.localeCompare(b.name));
    return list.length ? `<h3 style="font-size:16px;margin:18px 0 8px;display:flex;gap:8px;align-items:center">${svcTag(svc)} ${esc(SVC_HEAD[svc])}</h3><div class="tw"><table class="stack"><thead><tr><th>Template</th><th>Engineer form</th><th>Client receives</th><th>Live version</th><th>Status</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : ''; }).join('');
  const waiting = rows('job_templates').filter((t) => t.active && pendingV(t)?.status === 'Awaiting review').length;
  return `<div class="page"><div class="sect"><div><h2>Template library</h2><p class="hint">The working forms in the New service job picker: what the Safetybiz engineer fills in on site and the certificate or report the client receives. New jobs use the latest published version. Jobs already started, completed records and issued certificates keep the version they used.</p></div>${CTX.super ? '<button class="btn pri" data-act="lbJobNew">+ New job template</button>' : ''}</div>
  <div class="row" style="margin-bottom:6px;gap:10px"><input id="lb-q" type="search" data-lb="q" value="${esc(q)}" placeholder="Search, e.g. care home, commissioning…" style="max-width:300px">
  ${CTX.super ? `<select data-lb="st" aria-label="Status" style="max-width:230px">${[['', 'All statuses'], ['Published', 'Published'], ['Awaiting review', `Awaiting technical review (${waiting})`], ['Draft', 'Draft'], ['Retired', 'Retired']].map(([v, l]) => `<option value="${v}"${J.st === v ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}</div>
  ${blocks || '<div class="empty"><h3>No job templates found</h3><p class="muted">Try another search or status.</p></div>'}</div>`;
}
export function jobsField(el) { if (el.dataset.lb === 'st') { J.st = el.value; return true; } return false; }
export const jobsCount = () => rows('job_templates').filter((t) => t.active).length;

// ---------- template page ----------
const kv = (pairs) => `<table style="width:100%;font-size:14px;border-collapse:collapse">${pairs.map(([a, b]) => `<tr><td class="muted" style="padding:6px 10px 6px 0;vertical-align:top;width:36%;border-top:1px solid var(--line)">${a}</td><td style="padding:6px 0;border-top:1px solid var(--line)">${b}</td></tr>`).join('')}</table>`;
const reviewRec = (v) => kv([['Standards and editions', lines(v.standards) || '—'], ['Other guidance', esc(v.guidance || '—')], ['Review scope', esc(v.review_scope || '—')], ['Evidence', esc(v.evidence || '—')],
  ['Reviewer', esc(v.reviewer_name || '—')], ['Competence', esc(v.reviewer_competence || '—')], ['Approved', v.reviewed_at ? fd(v.reviewed_at) : '—']]);
export function jobPage(id, sub, ctx) {
  CTX = ctx; const t = byId('job_templates', id);
  if (!t) return '<div class="page"><div class="empty"><h3>Job template not found</h3><a class="btn" href="#/templates">Back to the Template library</a></div></div>';
  if (sub === 'edit') return editorPage(t);
  const lv = liveV(t), pv = pendingV(t), all = vers(t.id), src = t.copied_from && byId('job_templates', t.copied_from);
  const btns = `<button class="btn" data-act="lbJobPrev" data-id="${t.id}" data-tab="eng">Preview engineer form</button><button class="btn" data-act="lbJobPrev" data-id="${t.id}" data-tab="doc">Preview client document</button>
    ${CTX.super ? `<button class="btn" data-act="lbJobCopy" data-id="${t.id}">Copy to new template</button>` : ''}
    ${CTX.super && t.active ? `${pv?.status === 'Awaiting review' ? `<button class="btn pri" data-act="lbJobReview" data-id="${pv.id}">Technical review of v${pv.version}</button>` : ''}<button class="btn${pv?.status === 'Awaiting review' ? '' : ' pri'}" data-act="lbJobEdit" data-id="${t.id}">${pv?.status === 'Draft' ? `Edit v${pv.version} draft` : pv ? `Edit v${pv.version}` : `Edit (makes version ${(all[0]?.version || 0) + 1})`}</button>` : ''}
    ${pickable(t) ? `<button class="btn${CTX.super ? '' : ' pri'}" data-act="svNew" data-tpl="${t.id}">Start a job</button>` : ''}`;
  const pend = pv ? `<div class="panel" style="margin-bottom:14px;border-left:4px solid ${pv.status === 'Draft' ? 'var(--line)' : '#ffb68c'}"><div class="sect" style="margin:0"><div><b>Version ${pv.version} ${STAG[pv.status]}</b><p class="hint" style="margin:4px 0 0">${pv.status === 'Draft' ? 'Being edited. Jobs keep using ' + (lv ? 'version ' + lv.version : 'nothing yet: this template is not in the job picker until a version is published') + '.' : `Submitted ${fd(pv.submitted_at)}. ${lv ? 'New jobs use version ' + lv.version + ' until this one is approved.' : 'Not in the job picker until it is approved and published.'}`}${pv.change_note ? '<br>Change: ' + esc(pv.change_note) : ''}${pv.review_note && pv.review_note !== TOOK ? `<br><b style="color:var(--vh)">Sent back by the reviewer:</b> ${esc(pv.review_note)}` : ''}</p></div>
    ${CTX.super ? `<div class="row">${pv.status === 'Draft' ? '' : `<button class="btn pri" data-act="lbJobReview" data-id="${pv.id}">Technical review</button>`}<button class="btn" data-act="lbJobEdit" data-id="${t.id}">Edit${pv.status === 'Draft' ? ' draft' : ''}</button></div>` : ''}</div></div>` : '';
  const cur = lv || pv, f = formOf(t, cur);
  const left = `<div class="panel" style="margin-top:0"><h3 style="font-size:16px;margin-bottom:8px">${lv ? 'Live version: v' + lv.version : 'Not published yet'}</h3>${kv([['Name in the job picker', esc(cur.name)], ['Engineer form', formSize(f) + (f.fields.length ? ' · ' + f.fields.length + ' details' : '')],
    ['Client document', `${esc(docTitle(t, cur))} (PDF), filed in the Compliance centre as "${esc(docTypeName(t, cur))}"`], ['Next due after', `${cur.months || FORMS[t.service].defMonths} months`], ['Change in this version', esc(cur.change_note || '—')], ...(src ? [['Copied from', `<a href="#/templates/job/${src.id}">${esc(src.name)}</a>`]] : [])])}</div>`;
  const right = `<div class="panel" style="margin-top:0"><div class="sect" style="margin-bottom:8px"><h3 style="font-size:16px">Technical review record${lv ? ' for v' + lv.version : ''}</h3>${lv && !lv.reviewer_name && CTX.super ? `<button class="btn sm pri" data-act="lbJobRecord" data-id="${lv.id}">Add review record</button>` : ''}</div>
    ${lv ? (lv.reviewer_name ? reviewRec(lv) : '<p class="muted" style="margin:0">This version was in use before reviews were recorded. Add the standards and editions it was checked against, the reviewer and the evidence.</p>') : '<p class="muted" style="margin:0">Recorded when a version is approved and published.</p>'}</div>`;
  const vrow = (v) => `<tr${v.status === 'Published' ? ' style="background:var(--soft)"' : ''}><td data-l="Version"><b>v${v.version}</b></td><td data-l="Status">${STAG[v.status]}</td><td data-l="Change">${esc(v.change_note || '—')}</td>
    <td data-l="Reviewed by">${esc(v.reviewer_name || '—')}</td><td data-l="Date">${fd(v.published_at || v.submitted_at || v.created_at)}</td><td data-l="Jobs on it">${v.status === 'Draft' || v.status === 'Awaiting review' ? '—' : jobsOn(t, v) + ' job' + (jobsOn(t, v) === 1 ? '' : 's')}</td>
    <td><button class="btn sm" data-act="lbJobPrev" data-id="${t.id}" data-v="${v.id}">View</button></td></tr>`;
  return `<div class="page"><p class="muted" style="margin:0 0 6px"><a href="#/templates">Template library</a> › ${esc(t.name)}</p>
  <div class="sect"><div><h2>${esc(t.name)} ${t.is_standard ? '<span class="tag ok">Standard</span>' : ''}${t.active ? '' : ' <span class="tag">Retired</span>'}</h2><p class="hint">${svcTag(t.service)} ${esc(FORMS[t.service].name)}${lv ? ` · live: version ${lv.version}, published ${fd(lv.published_at)}` : ' · no published version yet'}</p></div><div class="row">${btns}</div></div>
  ${pend}<div class="g2">${left}${right}</div>
  <h3 style="font-size:16px;margin:18px 0 8px">Version history</h3><div class="tw"><table class="stack"><thead><tr><th>Version</th><th>Status</th><th>Change</th><th>Reviewed by</th><th>Date</th><th>Jobs on it</th><th></th></tr></thead><tbody>${all.map(vrow).join('')}</tbody></table></div>
  <p class="hint">Jobs and certificates keep the version they used, and keep showing and reprinting with it after a newer version is published.</p>
  ${CTX.super && !t.is_standard ? `<div class="row" style="margin-top:14px"><button class="btn sm ${t.active ? 'dng' : ''}" data-act="lbJobRetire" data-id="${t.id}">${t.active ? 'Retire this template' : 'Bring this template back'}</button></div>` : ''}</div>`;
}

// ---------- draft editor ----------
// Editor text: extra details are one per line ("Label" or "Label: option; option"; start with "Long:" for a text box).
const fieldsToText = (fs) => (fs || []).map((x) => (x.t === 'area' ? 'Long: ' : '') + x.l + (x.o ? ': ' + x.o.join('; ') : '')).join('\n');
function textToFields(txt, old) {
  return txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => { const long = /^long:\s*/i.test(l); l = l.replace(/^long:\s*/i, '');
    const m = /^([^:]+):\s*(.+;.+)$/.exec(l), label = (m ? m[1] : l).trim(), prev = (old || []).find((x) => x.l === label);
    const f = { k: prev ? prev.k : 'x' + i + '_' + label.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12), l: label };
    if (m) f.o = m[2].split(';').map((x) => x.trim()).filter(Boolean); if (long) f.t = 'area'; else if (prev && prev.t && prev.t !== 'area') f.t = prev.t; return f; });
}
const itemsToText = (g) => g.items.map(([k, q]) => `${k} | ${q}`).join('\n');
function textToItems(txt, prefix, start) {
  let n = start; return txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^([^|]{1,12})\|\s*(.+)$/.exec(l); n++; return m ? [m[1].trim(), m[2].trim()] : [`${prefix}${n}`, l]; });
}
function editorPage(t) {
  const v = pendingV(t);
  if (!CTX.super || !v || v.status !== 'Draft') return `<div class="page"><div class="empty"><h3>No draft to edit</h3><a class="btn" href="#/templates/job/${t.id}">Back to ${esc(t.name)}</a></div></div>`;
  if (!J.ed || J.ed.id !== v.id) J.ed = { id: v.id, groups: JSON.parse(JSON.stringify(v.groups || [])), dirty: false };
  const lv = liveV(t), base = new Map((lv ? lv.groups : []).map((g) => [g.t, JSON.stringify(g)])), svc = t.service;
  const vt = `<option value="">Standard (${esc(FORMS[svc].visitTypes[0])})</option>${FORMS[svc].visitTypes.map((x) => `<option${x === v.visit_type ? ' selected' : ''}>${esc(x)}</option>`).join('')}`;
  const dts = rows('compliance_doc_types').slice().sort((a, b) => a.name.localeCompare(b.name));
  const sect = (g, i) => { const changed = lv && base.get(g.t) !== JSON.stringify(g);
    return `<div class="panel" style="margin:0 0 8px;padding:10px 12px${changed ? ';border-color:#ffd2b8;background:#fff8f3' : ''}"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${esc(g.t)}${g.only ? ` <span class="muted">(only on ${esc(g.only)} visits)</span>` : g.not ? ` <span class="muted">(not on ${esc(g.not)} visits)</span>` : ''}</b>
    <span class="row" style="gap:4px;flex-wrap:nowrap">${changed ? `<span class="tag warn">${base.has(g.t) ? 'Changed' : 'New'}</span>` : ''}<button class="btn sm ghost" data-act="lbEdSec" data-i="${i}">Edit</button><button class="btn sm ghost" data-act="lbEdMove" data-i="${i}" data-d="-1" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button class="btn sm ghost" data-act="lbEdMove" data-i="${i}" data-d="1" aria-label="Move down"${i < J.ed.groups.length - 1 ? '' : ' disabled'}>↓</button><button class="btn sm ghost" data-act="lbEdDel" data-i="${i}" aria-label="Remove section">✕</button></span></div>
    <ol style="margin:6px 0 0;padding-left:20px;font-size:14px">${g.items.map(([k, q]) => `<li><b>${esc(k)}</b> ${esc(q)}</li>`).join('')}</ol></div>`; };
  return `<div class="page"><p class="muted" style="margin:0 0 6px"><a href="#/templates">Template library</a> › <a href="#/templates/job/${t.id}">${esc(t.name)}</a> › v${v.version}</p>
  <div class="sect"><div><h2>${esc(v.name)} ${STAG.Draft}</h2><p class="hint">Version ${v.version}${v.change_note ? ' · ' + esc(v.change_note) : ''} · last saved ${fd(v.updated_at)}${J.ed.dirty ? ' · <b>unsaved changes</b>' : ''}</p>${v.review_note && v.review_note !== TOOK ? `<p class="hint" style="color:var(--vh)">Sent back by the reviewer: ${esc(v.review_note)}</p>` : ''}</div>
  <div class="row"><button class="btn" data-act="lbJobPrev" data-id="${t.id}" data-v="${v.id}" data-tab="eng">Preview engineer form</button><button class="btn" data-act="lbJobPrev" data-id="${t.id}" data-v="${v.id}" data-tab="doc">Preview client document</button><button class="btn" data-act="lbEdSave">Save draft</button><button class="btn pri" data-act="lbEdSubmit">Submit for technical review</button></div></div>
  <div class="g2" style="align-items:start"><div>
  <div class="panel" style="margin-top:0"><h3 style="font-size:16px;margin-bottom:10px">Details</h3><div class="g2">
    <label class="full">Name in the job picker<input id="ed-n" value="${esc(v.name)}"></label>
    <label class="full">Short description<textarea id="ed-d" style="min-height:50px">${esc(v.description || '')}</textarea></label>
    <label>Client document title<input id="ed-ti" value="${esc(v.title || '')}" placeholder="${esc(FORMS[svc].title)}"></label>
    <label>Filed in Compliance centre as<select id="ed-dt"><option value="">${esc(docTypeName({ service: svc }, {}))} (standard)</option>${dts.map((d) => `<option${d.name === v.doc_type ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
    <label>Visit type<select id="ed-vt">${vt}</select></label><label>Next due after (months)<input id="ed-m" type="number" min="1" max="60" value="${v.months || ''}" placeholder="${FORMS[svc].defMonths}"></label>
    <label class="full">Standards sentence on the certificate ("…in accordance with")<textarea id="ed-sl" style="min-height:50px" placeholder="${esc(FORMS[svc].stdLong)}">${esc(v.std_long || '')}</textarea></label>
    <label class="full">Extra details the engineer fills in, one per line. Choices after a colon, separated by semicolons; start with "Long:" for a bigger box.<textarea id="ed-f" style="min-height:110px">${esc(fieldsToText(v.fields))}</textarea></label></div></div>
  <h3 style="font-size:16px;margin:16px 0 8px">Engineer form: sections and questions</h3>
  ${J.ed.groups.map(sect).join('')}<button class="btn" data-act="lbEdSec">+ Add section</button></div>
  <div class="panel" style="margin-top:0"><h3 style="font-size:16px;margin-bottom:8px">Change note for the reviewer</h3><textarea id="ed-cn" style="min-height:80px;width:100%" placeholder="What changed in this version and why">${esc(v.change_note || '')}</textarea>
  <h3 style="font-size:16px;margin:14px 0 8px">Standards and guidance for this version</h3><label>Standards and editions, one per line<textarea id="ed-st" style="min-height:100px">${esc((v.standards || []).join('\n'))}</textarea></label>
  <label style="margin-top:8px">Other guidance (optional)<textarea id="ed-gd" style="min-height:50px">${esc(v.guidance || '')}</textarea></label>
  <p class="hint" style="margin-top:12px">Submitting locks the draft and sends it for technical review. ${lv ? `Jobs keep using version ${lv.version} until this one is approved and published.` : 'The template appears in the job picker once a version is published.'}</p>
  <button class="btn sm dng" data-act="lbEdDiscard">Delete this draft</button></div></div></div>`;
}
const edRow = () => { const m = +$('#ed-m').value || null, std = $('#ed-st').value.split('\n').map((x) => x.trim()).filter(Boolean);
  return { name: $('#ed-n').value.trim(), description: $('#ed-d').value.trim() || null, title: $('#ed-ti').value.trim() || null, doc_type: $('#ed-dt').value || null, visit_type: $('#ed-vt').value || null,
    months: m && m >= 1 && m <= 60 ? m : null, std_long: $('#ed-sl').value.trim() || null, fields: textToFields($('#ed-f').value, byId('job_template_versions', J.ed.id)?.fields),
    groups: J.ed.groups, change_note: $('#ed-cn').value.trim() || null, standards: std, guidance: $('#ed-gd').value.trim() || null }; };
async function edSave(quiet) {
  const row = edRow(); if (!row.name) { toast('Enter a name', true); return false; }
  const refs = row.groups.flatMap((g) => g.items.map(([k]) => k)), dup = refs.find((k, i) => refs.indexOf(k) !== i);
  if (dup) { toast(`The reference "${dup}" is used twice. Give each question its own reference.`, true); return false; }
  const { data, error } = await sb.from('job_template_versions').update(row).eq('id', J.ed.id).select().single();
  if (error) { toast(niceError(error), true); return false; }
  D.job_template_versions = rows('job_template_versions').filter((x) => x.id !== data.id).concat(data); J.ed.dirty = false;
  if (!quiet) { toast('Draft saved'); window.__render(); } return true;
}
function secModal(i) {
  const g = i == null ? { t: '', items: [] } : J.ed.groups[i], vts = FORMS[byId('job_template_versions', J.ed.id) && byId('job_templates', byId('job_template_versions', J.ed.id).template_id).service].visitTypes;
  openModal(`<h3>${i == null ? 'Add section' : 'Edit section'}</h3><div class="g2"><label class="full">Section heading<input id="sc-t" value="${esc(g.t)}" placeholder="e.g. 4.5 Kitchens and laundries"></label>
  <label class="full">Shows on<select id="sc-w"><option value="">Every visit</option>${vts.map((x) => `<option value="only:${esc(x)}"${g.only === x ? ' selected' : ''}>Only on ${esc(x)} visits</option><option value="not:${esc(x)}"${g.not === x ? ' selected' : ''}>Not on ${esc(x)} visits</option>`).join('')}${g.only && !vts.includes(g.only) ? `<option value="only:${esc(g.only)}" selected>Only on ${esc(g.only)} visits</option>` : ''}${g.not && !vts.includes(g.not) ? `<option value="not:${esc(g.not)}" selected>Not on ${esc(g.not)} visits</option>` : ''}</select></label>
  <label class="full">Questions, one per line. Put the reference first, like "4.5a | question"; without one a number is given.<textarea id="sc-q" style="min-height:260px;font-family:ui-monospace,monospace;font-size:13px">${esc(itemsToText(g))}</textarea></label></div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="lbEdSecOk" data-i="${i ?? ''}">Done</button></div>`, true);
}

// ---------- copy, new version, review ----------
function copyModal(id, fresh) {
  const s = byId('job_templates', id), v = liveV(s) || vers(s.id)[0], dts = rows('compliance_doc_types').slice().sort((a, b) => a.name.localeCompare(b.name));
  openModal(`<h3>${fresh ? 'New job template' : 'Copy to a new template'}</h3><p class="hint" style="margin-top:-6px">${fresh ? 'A new template starts as a copy of a standard form. Pick the form to start from, then change it in the draft editor.' : `Copying ${esc(s.name)}, version ${v.version}${v.status === 'Published' ? ' (live)' : ''}.`} The copy starts as a draft, version 1, with its own history.</p>
  <div class="g2">${fresh ? `<label class="full">Start from<select id="cp-src">${SVC_ORDER.map((k) => rows('job_templates').find((t) => t.service === k && t.is_standard)).filter(Boolean).map((t) => `<option value="${t.id}"${t.id === id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
  <label class="full">New template name<input id="cp-n" placeholder="e.g. Fire risk assessment – HMO"></label>
  <label>Client document title<input id="cp-ti" value="${esc(v.title || '')}" placeholder="${esc(FORMS[s.service].title)}"></label>
  <label>Filed in Compliance centre as<select id="cp-dt"><option value="">${esc(docTypeName(s, v))}</option>${dts.map((d) => `<option>${esc(d.name)}</option>`).join('')}</select></label>
  <label class="full">Short description<textarea id="cp-d" style="min-height:56px">${esc(fresh ? '' : v.description || '')}</textarea></label></div>
  <p class="hint">Everything is copied: sections, questions, extra details, visit type and the certificate wording. The review record is not, because the new template needs its own technical review. Once published it is its own option in the New service job picker.</p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="lbJobCopyOk" data-id="${id}">Copy and open draft</button></div>`);
}
const myName = () => window.__me?.full_name || '';
const lastComp = () => rows('job_template_versions').filter((v) => v.reviewed_by === window.__me?.id && v.reviewer_competence).sort((a, b) => (b.reviewed_at || '').localeCompare(a.reviewed_at || ''))[0]?.reviewer_competence || '';
function reviewModal(vid, record) {
  const v = byId('job_template_versions', vid), t = byId('job_templates', v.template_id), lv = liveV(t), base = lv && lv.id !== v.id ? lv : null;
  const qs = (x) => new Set((x?.groups || []).flatMap((g) => g.items.map(([k, q]) => k + '|' + q))), a = qs(v), b = qs(base);
  const added = [...a].filter((x) => !b.has(x)).length, removed = [...b].filter((x) => !a.has(x)).length;
  openModal(`<h3>${record ? 'Review record' : 'Technical review'}: ${esc(v.name)}, v${v.version}</h3><p class="hint" style="margin-top:-6px">${record ? 'Published ' + fd(v.published_at) + '. Record how this version was checked.' : `Submitted ${fd(v.submitted_at)}${base ? ` · compared with live v${base.version}: ${added} question${added === 1 ? '' : 's'} added or changed, ${removed} removed` : ''}${v.change_note ? ' · ' + esc(v.change_note) : ''}`}</p>
  <div class="row" style="margin-bottom:8px"><button class="btn sm" data-act="lbJobPrev" data-id="${t.id}" data-v="${v.id}" data-tab="eng">Preview engineer form</button><button class="btn sm" data-act="lbJobPrev" data-id="${t.id}" data-v="${v.id}" data-tab="doc">Preview client document</button></div>
  <div class="g2"><label class="full">Standards and editions checked against, one per line<textarea id="rv-st" style="min-height:90px">${esc((v.standards || []).join('\n'))}</textarea></label>
  <label class="full">Other guidance (optional)<input id="rv-gd" value="${esc(v.guidance || '')}"></label>
  <label class="full">Review scope<select id="rv-sc">${SCOPES.map((s) => `<option${s === v.review_scope ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
  <label class="full">Evidence<textarea id="rv-ev" style="min-height:60px" placeholder="What was checked and how, e.g. side-by-side check against the guide; trial job reference">${esc(v.evidence || '')}</textarea></label>
  <label>Reviewer name<input id="rv-n" value="${esc(v.reviewer_name || myName())}"></label><label>Reviewer competence<input id="rv-c" value="${esc(v.reviewer_competence || lastComp())}" placeholder="e.g. IFE Member, registered fire risk assessor"></label>
  ${record ? '' : '<label class="full">Note to the author (shown if sent back)<textarea id="rv-no" style="min-height:50px" placeholder="Optional"></textarea></label>'}</div>
  ${record ? '' : '<label class="chk" style="margin-top:8px"><input type="checkbox" id="rv-ok"> I have reviewed this version and it is fit for Safetybiz engineers to use on site</label>'}
  <div class="ft"><button class="btn" data-act="close" style="margin-right:auto">Cancel</button>${record ? `<button class="btn pri" data-act="lbJobRecordOk" data-id="${v.id}">Save review record</button>` : `<button class="btn dng" data-act="lbJobBack" data-id="${v.id}">Send back to draft</button><button class="btn pri" data-act="lbJobApprove" data-id="${v.id}">Approve and publish v${v.version}</button>`}</div>`, true);
}
const rvArgs = () => ({ p_standards: $('#rv-st').value.split('\n').map((x) => x.trim()).filter(Boolean), p_guidance: $('#rv-gd').value.trim() || null, p_scope: $('#rv-sc').value, p_evidence: $('#rv-ev').value.trim(), p_reviewer: $('#rv-n').value.trim(), p_competence: $('#rv-c').value.trim() });

// ---------- preview ----------
function previewModal(id, vid, tab) {
  const t = byId('job_templates', id), v = vid ? byId('job_template_versions', vid) : liveV(t) || pendingV(t) || vers(t.id)[0];
  let tp = asTpl(t, v);
  if (J.ed && v && J.ed.id === v.id && $('#ed-n')) tp = { ...tp, ...edRow(), groups: J.ed.groups }; // unsaved edits in the open draft
  J.pv = { tp, tab: tab || 'eng', sample: 'blank', v };
  drawPreview();
}
async function drawPreview() {
  const { tp, tab, v } = J.pv;
  const head = `<h3>Preview: ${esc(tp.name)}, v${v?.version ?? ''} ${v ? STAG[v.status] : ''}</h3><div class="seg" style="margin:4px 0 12px"><button class="${tab === 'eng' ? 'on' : ''}" data-act="lbPvTab" data-v="eng">What the engineer fills in</button><button class="${tab === 'doc' ? 'on' : ''}" data-act="lbPvTab" data-v="doc">What the client receives</button></div>`;
  if (tab === 'eng') {
    openModal(`${head}<p class="hint" style="margin-top:0">The job screen the engineer sees on site, before anything is filled in. Buttons are switched off in the preview.</p>
    <div class="jtpv" inert style="border:1px solid var(--line);border-radius:12px;max-height:62vh;overflow:auto;background:var(--bg,#f6f7f8)">${previewJobHtml(tp)}</div>
    <div class="ft"><button class="btn" data-act="close">Close</button></div>`, true);
    return;
  }
  openModal(`${head}<p class="hint" style="margin-top:0">The certificate or report the client gets, made from this version with sample details. It says DRAFT until a real job is issued.</p>
  <div class="row" style="margin-bottom:8px"><label style="display:flex;align-items:center;gap:8px">Sample answers<select data-act-change="lbPvSample" id="pv-s">${[['blank', 'Blank form'], ['yes', 'All answered, no actions'], ['actions', 'With two actions']].map(([k, l]) => `<option value="${k}"${J.pv.sample === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <button class="btn sm" data-act="lbPvPdf">Download sample PDF</button><span class="muted">Filed in the Compliance centre as "${esc(docTypeName({ service: tp.service }, tp))}"</span></div>
  <div id="pv-doc" style="height:64vh;border:1px solid var(--line);border-radius:10px;display:grid;place-items:center"><span class="muted">Making the sample PDF…</span></div>
  <div class="ft"><button class="btn" data-act="close">Close</button></div>`, true);
  $('#pv-s').onchange = (e) => { J.pv.sample = e.target.value; drawPreview(); };
  const blob = await previewJobPdf(tp, J.pv.sample); if (!blob || !$('#pv-doc')) return;
  if (J.pv.url) URL.revokeObjectURL(J.pv.url); J.pv.url = URL.createObjectURL(blob); J.pv.blob = blob;
  $('#pv-doc').outerHTML = `<iframe id="pv-doc" title="Client document preview" src="${J.pv.url}" style="width:100%;height:64vh;border:1px solid var(--line);border-radius:10px"></iframe>`;
}

// ---------- events ----------
export async function jobClick(a, b) {
  const id = b.dataset.id;
  if (a === 'lbJobOpen') { location.hash = '#/templates/job/' + id; return true; }
  if (a === 'lbJobPrev') { previewModal(id, b.dataset.v, b.dataset.tab); return true; }
  if (a === 'lbPvTab') { J.pv.tab = b.dataset.v; drawPreview(); return true; }
  if (a === 'lbPvPdf') { if (!J.pv?.blob) return true; const l = document.createElement('a'); l.href = J.pv.url; l.download = `${J.pv.tp.name} v${J.pv.v?.version ?? ''} sample.pdf`; l.click(); return true; }
  if (!CTX.super) return false;
  if (a === 'lbJobCopy') { copyModal(id); return true; }
  if (a === 'lbJobNew') { copyModal(rows('job_templates').find((t) => t.is_standard && t.service === 'fra')?.id, true); return true; }
  if (a === 'lbJobCopyOk') {
    const src = $('#cp-src')?.value || id, n = $('#cp-n').value.trim(); if (!n) { toast('Enter a name for the new template', true); return true; }
    b.disabled = true; const r = await rpc('jt_copy', { p_source: src, p_name: n, p_description: $('#cp-d').value.trim() || null, p_title: $('#cp-ti').value.trim() || null, p_doc_type: $('#cp-dt').value || null });
    b.disabled = false; if (r.error) return true; closeModal(); J.ed = null; toast('Copied. Edit the draft, then submit it for technical review.'); location.hash = `#/templates/job/${r.data}/edit`; return true;
  }
  if (a === 'lbJobDraft') { const r = await rpc('jt_new_draft', { p_template: id }); if (!r.error) { J.ed = null; location.hash = `#/templates/job/${id}/edit`; window.__render(); } return true; }
  if (a === 'lbJobReview') { reviewModal(id); return true; }
  // Edit: open the draft; take a version awaiting review back to draft; or start a new draft from the live version.
  if (a === 'lbJobEdit') {
    const t = byId('job_templates', id), pv = pendingV(t), go = () => { J.ed = null; closeModal(); location.hash = `#/templates/job/${id}/edit`; window.__render(); };
    if (pv?.status === 'Draft') { go(); return true; }
    if (pv) { if (!(await confirmBox(`Version ${pv.version} is waiting for technical review. Take it back to draft to edit it? You can submit it again when you're done.`, 'Yes, edit it'))) return true;
      const r = await rpc('jt_review', { p_version: pv.id, p_approve: false, p_note: TOOK }); if (!r.error) go(); return true; }
    const r = await rpc('jt_new_draft', { p_template: id }); if (!r.error) { toast(`Version ${liveV(t)?.version + 1 || ''} started as a draft. The live version stays in use until it is approved.`); go(); } return true;
  }
  if (a === 'lbJobRecord') { reviewModal(id, true); return true; }
  if (a === 'lbJobApprove' || a === 'lbJobBack') {
    const ok = a === 'lbJobApprove';
    if (ok && !$('#rv-ok').checked) { toast('Tick the box to confirm you have reviewed this version', true); return true; }
    const x = rvArgs(); if (ok && (!x.p_standards.length || !x.p_evidence || !x.p_reviewer || !x.p_competence)) { toast('Record the standards and editions, evidence, reviewer and competence', true); return true; }
    if (!ok && !$('#rv-no').value.trim()) { toast('Add a note saying what needs changing', true); return true; }
    b.disabled = true; const r = await rpc('jt_review', { p_version: id, p_approve: ok, ...x, p_note: $('#rv-no').value.trim() || null }); b.disabled = false;
    if (!r.error) { closeModal(); toast(ok ? 'Approved and published. New jobs use this version from now on.' : 'Sent back to draft'); window.__render(); } return true;
  }
  if (a === 'lbJobRecordOk') { const x = rvArgs(); if (!x.p_standards.length || !x.p_reviewer) { toast('Record the standards and editions, and the reviewer', true); return true; }
    const r = await rpc('jt_record_review', { p_version: id, ...x }); if (!r.error) { closeModal(); toast('Review record saved'); window.__render(); } return true; }
  if (a === 'lbJobRetire') { const t = byId('job_templates', id); const r = await rpc('jt_set_active', { p_template: id, p_active: !t.active }); if (!r.error) { toast(t.active ? 'Template is back in the job picker' : 'Template retired: engineers can no longer pick it'); window.__render(); } return true; }
  // draft editor
  if (a === 'lbEdSec') { secModal(b.dataset.i === undefined ? null : +b.dataset.i); return true; }
  if (a === 'lbEdSecOk') {
    const i = b.dataset.i === '' ? null : +b.dataset.i, t = $('#sc-t').value.trim(); if (!t) { toast('Enter a section heading', true); return true; }
    const n = J.ed.groups.reduce((s, g, k) => s + (k === i ? 0 : g.items.length), 0), items = textToItems($('#sc-q').value, 'Q', n); if (!items.length) { toast('Add at least one question', true); return true; }
    const w = $('#sc-w').value, g = { t, items }; if (w) g[w.split(':')[0]] = w.slice(w.indexOf(':') + 1);
    keepEd(); if (i == null) J.ed.groups.push(g); else J.ed.groups[i] = g; J.ed.dirty = true; closeModal(); window.__render(); return true;
  }
  if (a === 'lbEdMove') { keepEd(); const i = +b.dataset.i, k = i + +b.dataset.d, g = J.ed.groups; [g[i], g[k]] = [g[k], g[i]]; J.ed.dirty = true; window.__render(); return true; }
  if (a === 'lbEdDel') { keepEd(); J.ed.groups.splice(+b.dataset.i, 1); J.ed.dirty = true; window.__render(); return true; }
  if (a === 'lbEdSave') { await edSave(); return true; }
  if (a === 'lbEdSubmit') {
    if (!(await edSave(true))) return true;
    if (!$('#ed-cn').value.trim()) { toast('Add a change note for the reviewer', true); return true; }
    const r = await rpc('jt_submit', { p_version: J.ed.id, p_change_note: $('#ed-cn').value.trim() });
    if (!r.error) { const v = byId('job_template_versions', J.ed.id); J.ed = null; toast('Submitted for technical review'); location.hash = '#/templates/job/' + v.template_id; } return true;
  }
  if (a === 'lbEdDiscard') { const v = byId('job_template_versions', J.ed.id), t = byId('job_templates', v.template_id);
    if (!(await confirmBox(v.version === 1 ? 'Delete this draft? The template has no other versions, so it will stay unpublished.' : `Delete the version ${v.version} draft?`, 'Yes, delete the draft'))) return true;
    const { error } = await sb.from('job_template_versions').delete().eq('id', v.id); if (error) { toast(niceError(error), true); return true; }
    await reload(); J.ed = null; location.hash = '#/templates/job/' + t.id; return true; }
  return false;
}
// The open draft's typed-in details survive a re-render (they are read back from the page).
function keepEd() { if (!$('#ed-n')) return; const r = edRow(); const v = byId('job_template_versions', J.ed.id); if (v) Object.assign(v, { ...r, groups: v.groups }); }

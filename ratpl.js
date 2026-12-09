// Risk assessment templates, COSHH and the Substance register (migration 025).
//  * A template's working copy is an `assessments` row with is_template = true, edited in the usual risk assessment
//    editor. Publishing freezes it as a version (ra_template_versions); sites only ever read published versions.
//  * A template is issued to an organisation, a brand or chosen sites, as Available to use or Required. The database
//    (ra_obligations) works out one required assessment per site, including sites that join a brand later.
//  * A site completes its assessment from the template (template controls start unconfirmed) or from scratch, or asks
//    for Not applicable. When a new template version is issued, the site reviews what changed: its own controls,
//    answers and actions are kept, and staff keep the published version until the revised one is published.
//  * COSHH is an assessment kind: each hazard is a substance from the organisation's Substance register.
import { sb, $, esc, fd, ft, today, uid, toast, openModal, closeModal, fetchAll, rows, byId, niceError, D, nowIso, confirmBox, upd, PEOPLE, chip } from './core.js';

let ME = null;
export const setRtMe = (m) => { ME = m; R.loaded = false; };
const ADM = () => ME?.role === 'admin', CO = () => ME?.role === 'client_admin', MGR = () => ME?.role === 'manager';
const myOrg = () => ME?.client_id || null;
const R = { loaded: false, loading: null, q: '', kind: '', ver: {}, verSig: {}, subQ: '', subOrg: '', subShow: 'Active', keep: {} };
const KIND = { ra: 'Risk assessment', coshh: 'COSHH' };
export const kindTag = (k) => `<span class="tag ${k === 'coshh' ? 'k-coshh' : 'k-ra'}">${KIND[k] || KIND.ra}</span>`;
const T = (cls, t) => `<span class="tag ${cls}">${esc(t)}</span>`;
const cName = (id) => byId('clients', id)?.name || 'Organisation';
const sName = (id) => byId('sites', id)?.name || 'Site';
const addMonths = (d, m) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + (m || 12)); return x.toISOString().slice(0, 10); };
const newRef = () => 'RA-' + today().replace(/-/g, '').slice(2) + '-' + uid().replace(/-/g, '').slice(0, 5).toUpperCase();
const SDS_YEARS = 3;

// ---------- data ----------
export async function rtLoad(force) {
  if (!ME || ME.role === 'staff') { R.loaded = true; R.at = Date.now(); return; }
  if (R.loaded && !force) return;
  if (R.loading && !force) return R.loading;
  const safe = (p) => p.catch((e) => { console.warn(e); return []; });
  const rpc = (f) => safe(sb.rpc(f).then(({ data, error }) => { if (error) throw error; return data || []; }));
  R.loading = Promise.all([safe(fetchAll('ra_template_versions')), safe(fetchAll('ra_template_issues')), safe(fetchAll('ra_na_requests')), rpc('ra_obligations'), rpc('ra_available'),
    safe(fetchAll('substances')), safe(fetchAll('substance_sds'))])
    .then(([v, i, n, o, av, s, sds]) => { Object.assign(D, { rt_versions: v, rt_issues: i, rt_na: n, rt_obl: o, rt_avail: av, substances: s, substance_sds: sds }); R.loaded = true; R.at = Date.now(); })
    .finally(() => { R.loading = null; });
  return R.loading;
}
// Views call this first: false means "loading", and the page re-renders once the data is in.
export function rtReady() {
  // Refresh quietly once the data is a minute old, so requests from other people show up without a reload.
  if (R.loaded) {
    if (!R.loading && Date.now() - (R.at || 0) > 60000) {
      const sig = () => JSON.stringify([D.rt_versions, D.rt_issues, D.rt_na, D.rt_obl, D.rt_avail, D.substances, D.substance_sds]), before = sig();
      R.at = Date.now(); rtLoad(true).then(() => { if (sig() !== before && window.__render) window.__render(); }).catch(() => {});
    }
    return true;
  }
  rtLoad().then(() => window.__render && window.__render()).catch((e) => toast(niceError(e), true)); return false; }
const loadingHTML = '<p class="muted">Loading templates…</p>';

// ---------- templates ----------
const versions = (tid) => rows('rt_versions').filter((v) => v.template_id === tid).sort((a, b) => b.version - a.version);
export const latestVer = (tid) => { const vs = versions(tid); return vs.find((v) => v.status === 'Published') || vs[0] || null; };
const verOf = (tid, n) => rows('rt_versions').find((v) => v.template_id === tid && v.version === n);
function tplInfo(id) {
  const d = byId('assessments', id), dd = d && d.is_template ? d : null, vs = versions(id), v = vs.find((x) => x.status === 'Published') || vs[0] || null;
  if (!dd && !v) return null;
  return { id, d: dd, v, vs, title: dd?.title || v?.title || 'Untitled template', desc: dd ? dd.description : v?.description, kind: dd?.kind || v?.kind || 'ra', owner: dd ? dd.client_id : v.owner_client_id, retired: dd ? dd.status === 'Archived' : v.status === 'Retired' };
}
function tplInfos() {
  const ids = new Set(rows('rt_versions').map((v) => v.template_id));
  rows('assessments').filter((a) => a.is_template).forEach((a) => ids.add(a.id));
  return [...ids].map(tplInfo).filter(Boolean);
}
// May the signed-in person change this template's working copy?
const canEditTpl = (t) => !!t.d && (ADM() || (CO() && t.owner === myOrg()));
// May they issue it to an organisation (ADM: any; CO: own templates and Safetybiz templates issued to them)?
const canIssue = (t) => !!t.v && !t.retired && (ADM() || (CO() && (t.owner === myOrg() || (!t.owner && issuesOf(t.id).some((i) => i.client_id === myOrg())))));
export const tplHref = (t) => (canEditTpl(t) ? `#/ra/${t.id}/details` : `#/rtpl/${t.id}`);
const issuesOf = (tid) => rows('rt_issues').filter((i) => i.template_id === tid && !i.withdrawn_at);
const oblOf = (tid) => rows('rt_obl').filter((o) => o.template_id === tid);
const siteRA = (tid, sid) => rows('assessments').find((a) => a.template_id === tid && a.site_id === sid && !a.is_template && a.status !== 'Archived');
const naOf = (tid, sid) => rows('rt_na').filter((n) => n.template_id === tid && n.site_id === sid && ['Requested', 'Agreed'].includes(n.status)).sort((a, b) => b.requested_at.localeCompare(a.requested_at))[0];
const unconfirmed = (aid) => rows('assessment_controls').filter((c) => c.assessment_id === aid && c.tpl_item_id && !c.confirmed).length;

// Where a required assessment stands at one site.
export function oblState(tid, sid) {
  const ra = siteRA(tid, sid), lv = latestVer(tid)?.version || 0, na = naOf(tid, sid);
  if (ra) {
    if ((ra.template_version || 0) < lv && ra.template_version) return { st: 'Template updated: review', cls: 'warn', ra, na, lv };
    if (!ra.published_version) return { st: 'In progress', cls: 'info', ra, na, lv };
    if (ra.review_date && ra.review_date < today()) return { st: 'Review overdue', cls: 'bad', ra, na, lv };
    return { st: 'Published', cls: 'ok', ra, na, lv };
  }
  if (na?.status === 'Agreed') return { st: 'Not applicable', cls: '', ra, na, lv };
  if (na) return { st: 'Not applicable requested', cls: 'warn', ra, na, lv };
  return { st: 'Not started', cls: 'miss', ra, na, lv };
}
// Required assessments at a site, for the Compliance centre and the site's lists.
export function siteObligations(sid) {
  if (!R.loaded) return [];
  return rows('rt_obl').filter((o) => o.site_id === sid).map((o) => ({ ...o, t: tplInfo(o.template_id), ...oblState(o.template_id, o.site_id) })).filter((o) => o.t);
}
// The template a site assessment follows, and whether a newer version is waiting.
export function raTplInfo(a) {
  if (!a?.template_id || !R.loaded) return null;
  const t = tplInfo(a.template_id), lv = latestVer(a.template_id);
  return t ? { t, lv: lv?.version || 0, behind: !!a.template_version && (a.template_version < (lv?.version || 0)), required: rows('rt_obl').some((o) => o.template_id === a.template_id && o.site_id === a.site_id) } : null;
}

// A snapshot of a working copy in the same shape as the database's ra_snapshot().
export function workSnap(a) {
  const hz = rows('assessment_hazards').filter((h) => h.assessment_id === a.id).sort((x, y) => x.sort - y.sort || (x.created_at || '').localeCompare(y.created_at || ''));
  const cs = rows('assessment_controls').filter((c) => c.assessment_id === a.id).sort((x, y) => x.sort - y.sort || (x.created_at || '').localeCompare(y.created_at || ''));
  const ctl = (c) => ({ id: c.id, title: c.title, description: c.description, type: c.type, state: c.state, tpl_item_id: c.tpl_item_id || null });
  return { assessment: { ...a }, hazards: hz.map((h) => ({ id: h.id, title: h.title, category: h.category, description: h.description, risk_l: h.risk_l, risk_s: h.risk_s, people_affected: h.people_affected || [], coshh: h.coshh || {}, controls: cs.filter((c) => c.assessment_hazard_id === h.id).map(ctl) })),
    controls: cs.filter((c) => !c.assessment_hazard_id || !hz.some((h) => h.id === c.assessment_hazard_id)).map(ctl) };
}
// Working copy differs from the last published version (content, not just a saved timestamp).
const hasUnpub = (a, v) => diffSnap(v.snapshot, workSnap(a)).length > 0;
// What changed between two template snapshots (items keep their ids from version to version).
export function diffSnap(o, n) {
  const out = [], A = o?.assessment || {}, B = n?.assessment || {};
  const txt = (x) => [x?.title || '', x?.description || ''].join('\u0001');
  if ((A.title || '') !== (B.title || '')) out.push({ k: 'chg', what: 'Name', from: A.title, to: B.title });
  if ((A.description || '') !== (B.description || '')) out.push({ k: 'chg', what: 'Description', from: A.description, to: B.description });
  if (o && (A.init_l * A.init_s !== B.init_l * B.init_s || A.res_l * A.res_s !== B.res_l * B.res_s)) out.push({ k: 'chg', what: 'Overall rating', from: `${A.init_l}×${A.init_s} → ${A.res_l}×${A.res_s}`, to: `${B.init_l}×${B.init_s} → ${B.res_l}×${B.res_s}` });
  const oh = new Map((o?.hazards || []).map((h) => [h.id, h])), nh = new Map((n?.hazards || []).map((h) => [h.id, h]));
  const ctlIn = (s) => { const m = new Map(); (s?.hazards || []).forEach((h) => (h.controls || []).forEach((c) => m.set(c.id, { ...c, hz: h }))); (s?.controls || []).forEach((c) => m.set(c.id, { ...c, hz: null })); return m; };
  const oc = ctlIn(o), nc = ctlIn(n);
  for (const [id, h] of nh) {
    const p = oh.get(id);
    if (!p) out.push({ k: 'add-h', id, title: h.title, n: (h.controls || []).length });
    else {
      if (txt(p) !== txt(h) || (p.category || '') !== (h.category || '')) out.push({ k: 'chg-h', id, from: p.title, to: h.title, desc: (p.description || '') !== (h.description || '') });
      if ((p.risk_l || 0) * (p.risk_s || 0) !== (h.risk_l || 0) * (h.risk_s || 0)) out.push({ k: 'chg-r', id, title: h.title, from: `${p.risk_l || 0}×${p.risk_s || 0}`, to: `${h.risk_l || 0}×${h.risk_s || 0}` });
    }
  }
  for (const [id, h] of oh) if (!nh.has(id)) out.push({ k: 'del-h', id, title: h.title });
  for (const [id, c] of nc) {
    const p = oc.get(id);
    if (!p) { if (!c.hz || oh.has(c.hz.id)) out.push({ k: 'add-c', id, title: c.title, hz: c.hz?.title }); }
    else if (txt(p) !== txt(c) || p.type !== c.type) out.push({ k: 'chg-c', id, from: p.title, to: c.title, hz: c.hz?.title, desc: (p.description || '') !== (c.description || '') });
  }
  for (const [id, c] of oc) if (!nc.has(id) && (!c.hz || nh.has(c.hz.id))) out.push({ k: 'del-c', id, title: c.title, hz: c.hz?.title });
  return out;
}
// Word-level highlight of a changed sentence.
function wdiff(a, b) {
  const x = String(a || '').split(/(\s+)/), y = String(b || '').split(/(\s+)/);
  let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0; while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const pre = x.slice(0, i).join(''), suf = x.slice(x.length - j).join(''), del = x.slice(i, x.length - j).join(''), ins = y.slice(i, y.length - j).join('');
  return `${esc(pre)}${del ? `<del>${esc(del)}</del>` : ''}${del && ins ? ' ' : ''}${ins ? `<ins>${esc(ins)}</ins>` : ''}${esc(suf)}`;
}
const DK = { 'add-h': ['d-add', 'Added hazard'], 'del-h': ['d-del', 'Removed hazard'], 'chg-h': ['d-chg', 'Changed hazard'], 'chg-r': ['d-chg', 'Changed rating'], 'add-c': ['d-add', 'Added control'], 'del-c': ['d-del', 'Removed control'], 'chg-c': ['d-chg', 'Changed control'], chg: ['d-chg', 'Changed'] };
function diffItem(x, extra = '', kind = 'ra') {
  const [cls, lab0] = DK[x.k]; const lab = kind === 'coshh' ? lab0.replace('hazard', 'substance') : lab0;
  const where = x.hz ? `<span class="muted">${esc(x.hz)}: </span>` : '';
  const body = x.k === 'add-h' ? `<b>${esc(x.title)}</b>${x.n ? `<div class="muted">with ${x.n} control${x.n > 1 ? 's' : ''}</div>` : ''}`
    : x.k === 'del-h' ? `<s>${esc(x.title)}</s>` : x.k === 'chg-h' ? `${wdiff(x.from, x.to)}${x.desc ? '<div class="muted">Description changed</div>' : ''}`
      : x.k === 'chg-r' ? `${esc(x.title)}: risk score ${esc(x.from)} → <b>${esc(x.to)}</b>` : x.k === 'add-c' ? `${where}${esc(x.title)}`
        : x.k === 'del-c' ? `${where}<s>${esc(x.title)}</s>` : x.k === 'chg-c' ? `${where}${wdiff(x.from, x.to)}${x.desc ? '<div class="muted">Description changed</div>' : ''}`
          : `${esc(x.what)}: ${wdiff(x.from, x.to)}`;
  return `<div class="diff ${cls}"><b class="k">${lab}</b><div>${body}${extra}</div></div>`;
}
const diffCount = (d) => { const c = (k) => d.filter((x) => x.k.startsWith(k)).length; return [c('add') && `${c('add')} added`, c('chg') && `${c('chg')} changed`, c('del') && `${c('del')} removed`].filter(Boolean).join(', ') || 'no changes'; };

// Read-only content of a version: what a site gets.
function snapHTML(s, kind) {
  const hz = s?.hazards || [], gen = s?.controls || [], A = s?.assessment || {};
  const ctl = (c) => `<div class="cl"><div>${esc(c.title)}${c.description ? `<div class="muted">${esc(c.description)}</div>` : ''}</div><span class="tag">${esc(c.type || '')}</span></div>`;
  return `${A.description ? `<p style="margin:0 0 12px">${esc(A.description)}</p>` : ''}${(A.people_exposed || []).length ? `<p class="muted" style="margin:0 0 12px">People exposed: ${esc(A.people_exposed.join(', '))}</p>` : ''}
  ${hz.map((h, i) => `<div class="hzbox"><div class="row"><span class="hn">${kind === 'coshh' ? 'S' : 'H'}${i + 1}</span><div style="flex:1"><h4>${esc(h.title || 'Untitled')}</h4>${h.description ? `<div class="muted">${esc(h.description)}</div>` : ''}</div>${(h.risk_l || 0) * (h.risk_s || 0) ? chip((h.risk_l || 0) * (h.risk_s || 0), true) : ''}</div>
    ${(h.controls || []).length ? (h.controls || []).map(ctl).join('') : '<p class="muted" style="margin:8px 0 0">No controls.</p>'}</div>`).join('')}
  ${gen.length ? `<div class="hzbox"><h4>General controls</h4>${gen.map(ctl).join('')}</div>` : ''}`;
}

// ---------- Template library: Risk assessment templates tab ----------
export function rtTab() {
  if (!rtReady()) return loadingHTML;
  const q = R.q.toLowerCase(), all = tplInfos().filter((t) => (!R.kind || t.kind === R.kind) && (!q || (t.title + ' ' + (t.desc || '')).toLowerCase().includes(q)));
  all.sort((a, b) => a.retired - b.retired || (a.kind > b.kind ? 1 : a.kind < b.kind ? -1 : 0) || a.title.localeCompare(b.title));
  const can = ADM() || CO();
  const intro = ADM() ? 'Safetybiz templates that organisations complete for their own sites. Issue a template to an organisation, a brand or chosen sites, as <b>Available to use</b> or <b>Required</b>. A new version shows each site what changed and flags their assessment for review.'
    : CO() ? `Safetybiz templates issued to ${esc(cName(myOrg()))}, and your own templates. Publish your own templates and issue them to your brands or sites.`
      : 'Templates you can use for your sites. Required ones are listed on your Risk assessments page.';
  const head = `<div class="sect"><div><h2>Risk assessment templates</h2><p class="hint">${intro}</p></div></div>
  <div class="row" style="margin-bottom:14px">${can ? '<button class="btn pri" data-act="rtNew" data-k="ra">+ New risk assessment template</button><button class="btn" data-act="rtNew" data-k="coshh">+ New COSHH template</button>' : ''}
  <input type="search" data-rt="q" value="${esc(R.q)}" placeholder="Search templates, e.g. hand tools, cleaning chemicals" style="max-width:340px" aria-label="Search templates">
  <div class="seg sp">${[['', 'All'], ['ra', 'Risk assessment'], ['coshh', 'COSHH']].map(([k, l]) => `<button class="${R.kind === k ? 'on' : ''}" data-act="rtKind" data-v="${k}">${l}</button>`).join('')}</div></div>`;
  const table = (list, opts = {}) => list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Template</th><th>Type</th><th>Version</th><th>Status</th><th>${opts.co ? 'Issued to you' : 'Issued to'}</th><th>Sites required</th><th></th></tr></thead><tbody>${list.map((t) => tplRow(t, opts)).join('')}</tbody></table></div>`
    : `<div class="empty"><h3>${q || R.kind ? 'Nothing matches' : 'No templates yet'}</h3><p class="muted">${can && !q ? 'Create one with the buttons above. It uses the same editor as risk assessments.' : ''}</p></div>`;
  let body;
  if (ADM()) {
    const sb_ = all.filter((t) => !t.owner), org = all.filter((t) => t.owner);
    body = `<h3 style="font-size:17px;margin:4px 0 10px">Safetybiz templates</h3>${table(sb_)}${org.length ? `<h3 style="font-size:17px;margin:22px 0 10px">Organisations' own templates</h3>${table(org, { org: true })}` : ''}`;
  } else if (CO()) {
    const own = all.filter((t) => t.owner === myOrg()), fromSb = all.filter((t) => !t.owner);
    body = `<h3 style="font-size:17px;margin:4px 0 10px">${esc(cName(myOrg()))} templates</h3>${table(own, { co: true })}
    <h3 style="font-size:17px;margin:22px 0 4px">From Safetybiz</h3><p class="hint" style="margin:0 0 10px">Issued to you by Safetybiz. You can't change Safetybiz's wording, but you can make one Required at your brands or sites (Issue).</p>${table(fromSb, { co: true })}`;
  } else body = table(all.filter((t) => !t.retired), { co: true, ro: true });
  return head + body;
}
function issuedSummary(t, co) {
  const is = issuesOf(t.id).filter((i) => !co || i.client_id === myOrg());
  if (!is.length) return '<span class="muted">—</span>';
  if (co) return is.map((i) => `${esc(scopeText(i, true))} · ${i.mode === 'required' ? T('req', 'Required') : T('', 'Available')}`).join('<br>');
  const orgs = new Set(is.map((i) => i.client_id)).size;
  return `${orgs} organisation${orgs === 1 ? '' : 's'}`;
}
function tplRow(t, opts) {
  const ob = oblOf(t.id).filter((o) => !opts.co || o.client_id === myOrg()), sts = ob.map((o) => oblState(o.template_id, o.site_id).st);
  const n = (s) => sts.filter((x) => x === s).length, behind = n('Template updated: review');
  const ver = t.v ? `v${t.v.version}<div class="muted">${fd(t.v.published_at)}</div>` : 'Draft';
  const unpub = t.d && t.v && hasUnpub(t.d, t.v);
  const status = t.retired ? T('', 'Retired') : !t.v ? T('', 'Draft') : T('ok', 'Published') + (unpub && canEditTpl(t) ? ' ' + T('', 'Unpublished changes') : '') + (behind ? ' ' + T('warn', `v${t.v.version}: ${behind} site${behind > 1 ? 's' : ''} reviewing`) : '');
  const req = ob.length ? `<b>${ob.length}</b><div class="muted">${[n('Published') && `${n('Published')} done`, n('In progress') && `${n('In progress')} in progress`, n('Not started') && `${n('Not started')} not started`, behind && `${behind} to review`, (n('Not applicable') + n('Not applicable requested')) && `${n('Not applicable') + n('Not applicable requested')} N/A`].filter(Boolean).join(' · ')}</div>` : issuesOf(t.id).length ? '<span class="muted">Available only</span>' : '—';
  return `<tr class="click" data-go="${tplHref(t).slice(2)}"><td data-l="Template"><b>${esc(t.title)}</b>${opts.org ? `<div class="muted">${esc(cName(t.owner))}</div>` : ''}${t.desc ? `<div class="muted" style="max-width:52ch">${esc(t.desc.length > 140 ? t.desc.slice(0, 140) + '…' : t.desc)}</div>` : ''}</td>
  <td data-l="Type">${kindTag(t.kind)}</td><td data-l="Version">${ver}</td><td data-l="Status">${status}</td><td data-l="Issued to">${issuedSummary(t, opts.co)}</td><td data-l="Sites required">${req}</td>
  <td><div class="row" style="flex-wrap:nowrap"><a class="btn sm" href="${tplHref(t)}">Open</a>${!opts.ro && canIssue(t) ? `<button class="btn sm pri" data-act="rtIssue" data-id="${t.id}">Issue</button>` : ''}</div></td></tr>`;
}
async function newTemplate(kind) {
  const org = CO() ? myOrg() : null;
  const a = { id: uid(), ref: 'TPL-' + uid().replace(/-/g, '').slice(0, 6).toUpperCase(), title: '', is_template: true, kind, client_id: org, site_id: null, status: 'Draft', review_months: 12, people_exposed: ['Colleagues'], published_version: 0, assessor: ME.full_name || '' };
  const { data, error } = await sb.from('assessments').insert(a).select().single();
  if (error) return toast(niceError(error), true);
  rows('assessments').push(data); location.hash = `#/ra/${a.id}/details`;
}

// ---------- template editor tabs (the working copy opens in the risk assessment editor) ----------
export function tplTabs(a) {
  const t = tplInfo(a.id) || { id: a.id, d: a, vs: [] }, n = a.id;
  return [['details', 'Details'], ['hazards', a.kind === 'coshh' ? 'Substances and controls' : 'Hazards and controls', rows('assessment_hazards').filter((h) => h.assessment_id === n).length], ['rating', 'Overall rating'],
    ['versions', 'Versions', t.vs.length], ['issued', 'Issued to', R.loaded ? issuesOf(n).length : null], ['sites', 'Site assessments', R.loaded ? siteRows(n).length : null], ['history', 'History']];
}
export function tplHead(a) {
  const t = tplInfo(a.id), v = t?.v, unpub = v && hasUnpub(a, v);
  return `<b style="color:var(--ink)">${esc(a.ref)}</b>${kindTag(a.kind)}${a.status === 'Archived' ? T('', 'Retired') : v ? T('ok', `v${v.version} published ${fd(v.published_at)}`) : T('', 'Draft: not published')}${unpub ? T('', 'Unpublished changes') : ''}<span>Owner <b style="color:var(--ink)">${a.client_id ? esc(cName(a.client_id)) : 'Safetybiz'}</b></span><span>Review every <b style="color:var(--ink)">${a.review_months || 12} months</b></span>`;
}
export function tTplDetails(a) {
  const id = a.id, ppl = a.people_exposed || [];
  return `<div class="panel"><div class="g2"><label class="full">Name of the template<input id="tp-t" data-b="assessments|${id}|title" value="${esc(a.title)}" placeholder="${a.kind === 'coshh' ? 'e.g. COSHH – cleaning chemicals (kitchen)' : 'e.g. Hand tools, Late-night trading'}"></label>
  <label class="full">What it covers (sites see this)<textarea id="tp-d" data-b="assessments|${id}|description">${esc(a.description)}</textarea></label>
  <label>Type<input value="${KIND[a.kind] || KIND.ra}" disabled></label>
  <label>Review every (months)<input id="tp-m" type="number" min="1" max="60" data-b="assessments|${id}|review_months" value="${a.review_months || 12}"></label>
  <div class="full"><label>People exposed</label><div class="row" style="margin-top:6px">${PEOPLE.map((p) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:6px 12px;background:${ppl.includes(p) ? 'var(--soft)' : '#fff'}"><input type="checkbox" data-act="ppl" data-v="${esc(p)}"${ppl.includes(p) ? ' checked' : ''}> ${esc(p)}</label>`).join('')}</div></div>
  <label class="full">Notes for Safetybiz and template editors (not shown to sites)<textarea id="tp-n" data-b="assessments|${id}|notes" style="min-height:60px">${esc(a.notes)}</textarea></label></div></div>
  <p class="hint">Next: add the <a href="#/ra/${id}/hazards">${a.kind === 'coshh' ? 'substances' : 'hazards'} and their controls</a>, then publish it on <a href="#/ra/${id}/versions">Versions</a>. Sites confirm each control for their own premises and add their own.</p>
  ${a.status === 'Archived' ? '<div class="banner"><b>This template is retired.</b><button class="btn sm sp" data-act="rtRetire" data-v="">Bring it back</button></div>' : (tplInfo(id)?.v ? `<p><button class="btn sm dng" data-act="rtRetire" data-v="1">Retire template</button> <span class="muted">No new issues or new site assessments. Existing site assessments are kept.</span></p>` : '')}`;
}
export function tVersions(a) {
  if (!rtReady()) return loadingHTML;
  const t = tplInfo(a.id), vs = t?.vs || [], last = vs[0];
  // A version picked earlier stays selected only until the template is edited again; then the working copy shows.
  if (R.ver[a.id] !== undefined && R.verSig[a.id] !== JSON.stringify(workSnap(a))) delete R.ver[a.id];
  const sel = R.ver[a.id] ?? 'work';
  const left = `<div class="panel"><h3 style="font-size:17px;margin-bottom:10px">Versions</h3>
  <a class="li" href="#" data-act="rtVer" data-v="work" style="${sel === 'work' ? 'background:var(--soft)' : ''}"><span class="tag">Draft</span><div><b>Working copy</b><div class="muted">${last ? `${diffCount(diffSnap(last.snapshot, workSnap(a)))} since v${last.version}` : 'Not published yet'}</div></div></a>
  ${vs.map((v) => `<a class="li" href="#" data-act="rtVer" data-v="${v.version}" style="${sel === v.version ? 'background:var(--soft)' : ''}"><span class="tag ${v.status === 'Published' ? 'ok' : ''}">v${v.version}</span><div><b>${v.status === 'Published' ? 'Published' : v.status} · ${fd(v.published_at)}</b><div class="muted">${esc(byId('profiles', v.published_by)?.full_name || '')}</div></div></a>`).join('')}</div>`;
  let right;
  if (sel === 'work') {
    const d = last ? diffSnap(last.snapshot, workSnap(a)) : null, nextV = (last?.version || 0) + 1, sites = oblOf(a.id).length;
    right = `<div class="panel"><div class="sect"><div><h3>${last ? `Changes since v${last.version}` : 'First version'}</h3><p class="hint">${last ? 'Sites see exactly this list when they review.' : 'Publishing makes it available to issue.'}</p></div></div>
    ${d ? (d.length ? d.map((x) => diffItem(x, '', a.kind)).join('') : '<p class="muted">No changes since the last version.</p>') : ''}
    ${a.status === 'Archived' ? '' : `<label style="margin-top:14px">What changed and why${last ? '' : ' (optional)'}<textarea id="rt-note" placeholder="${last ? 'e.g. HSE guidance updated; adds a hazard for deliveries after midnight' : 'e.g. First version'}"></textarea></label>
    ${last && sites ? `<div class="callout" style="margin-top:12px"><b>When you publish v${nextV}:</b> ${sites} site assessment${sites === 1 ? '' : 's'} will show <b>Template updated: review</b>. Each site keeps its own controls, answers, photos and actions, and staff keep seeing the version they have until the site publishes its revised one.</div>` : ''}
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn pri" data-act="rtPublish"${last && d && !d.length ? ' disabled' : ''}>Publish version ${nextV}</button></div>`}</div>`;
  } else {
    const v = verOf(a.id, sel), p = verOf(a.id, sel - 1), d = v ? diffSnap(p?.snapshot || null, v.snapshot) : [];
    right = v ? `<div class="panel"><div class="sect"><div><h3>Version ${v.version}</h3><p class="hint">Published ${ft(v.published_at)}${p ? ` · compared with v${p.version}` : ''}</p></div><button class="btn sm" data-act="rtVerContent" data-v="${v.version}">Show its content</button></div>
    ${v.change_note ? `<p style="margin:0 0 10px"><b>Reason for change:</b> ${esc(v.change_note)}</p>` : ''}${p ? (d.length ? d.map((x) => diffItem(x, '', a.kind)).join('') : '<p class="muted">No content changes.</p>') : '<p class="muted">First version.</p>'}
    ${R.content === `${a.id}:${v.version}` ? `<h3 style="font-size:16px;margin:16px 0 8px">Content of v${v.version}</h3>${snapHTML(v.snapshot, a.kind)}` : ''}</div>` : '';
  }
  return `<div class="g2" style="grid-template-columns:300px minmax(0,1fr);align-items:start">${left}${right}</div>`;
}
const scopeText = (i, short) => i.scope === 'org' ? 'Whole organisation' : i.scope === 'brand' ? `Brand: ${byId('org_units', i.brand_id)?.name || 'brand'}` : `${short ? '' : 'Selected sites: '}${i.site_ids.map(sName).join(', ')}`;
export function tIssued(a) {
  if (!rtReady()) return loadingHTML;
  const t = tplInfo(a.id), is = issuesOf(a.id).sort((x, y) => cName(x.client_id).localeCompare(cName(y.client_id)) || x.issued_at.localeCompare(y.issued_at)), ob = oblOf(a.id);
  const sts = ob.map((o) => oblState(o.template_id, o.site_id).st), n = (s) => sts.filter((x) => x === s).length;
  const stat = (v, l, al) => `<div class="stat${al && v ? ' alert' : ''}"><span>${l}</span><b>${v}</b></div>`;
  return `<div class="sect"><div><h2 style="font-size:20px">Issued to</h2><p class="hint">Who can use this template, and where it is required. A required issue gives each site one assessment to complete. Sites that join a brand later get it automatically.</p></div>${t && canIssue(t) ? '<button class="btn pri" data-act="rtIssue">+ Issue template</button>' : t?.v ? '' : '<span class="muted">Publish it first (Versions).</span>'}</div>
  ${is.length ? `<div class="tw"><table class="stack"><thead><tr><th>Organisation</th><th>Applies to</th><th>Type</th><th>Sites</th><th>Complete by</th><th>Issued</th><th></th></tr></thead><tbody>${is.map((i) => `<tr><td data-l="Organisation"><b>${esc(cName(i.client_id))}</b></td><td data-l="Applies to">${esc(scopeText(i))}${i.scope === 'brand' ? '<div class="muted">includes sites added to the brand later</div>' : ''}${i.note ? `<div class="muted">“${esc(i.note)}”</div>` : ''}</td>
  <td data-l="Type">${i.mode === 'required' ? T('req', 'Required') : T('', 'Available to use')}</td><td data-l="Sites">${issueSites(i).length}</td><td data-l="Complete by">${fd(i.due_date)}</td><td data-l="Issued">${fd(i.issued_at)} · ${esc(byId('profiles', i.issued_by)?.full_name || '')}</td>
  <td>${ADM() || (CO() && i.client_id === myOrg() && byId('profiles', i.issued_by)?.role !== 'admin') ? `<button class="btn sm ghost" data-act="rtWithdraw" data-id="${i.id}">Withdraw</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h3>Not issued yet</h3><p class="muted">Issue it to an organisation, a brand or chosen sites.</p></div>'}
  ${ob.length ? `<div class="panel"><div class="sect"><h3>Where it is required</h3><span class="muted">${ob.length} site${ob.length === 1 ? '' : 's'}, one assessment each, however many issues cover a site.</span></div>
  <div class="stats" style="margin-bottom:0">${stat(ob.length, 'Required at')}${stat(n('Published'), 'Published')}${stat(n('Template updated: review'), `To review for v${t?.v?.version || ''}`, 1)}${stat(n('In progress'), 'In progress')}${stat(n('Not started'), 'Not started', 1)}${stat(n('Not applicable') + n('Not applicable requested'), 'Not applicable (agreed or asked)')}</div></div>` : ''}`;
}
// Sites an issue covers, worked out here the same way as the database (open sites; brands include later sites).
function issueSites(i) {
  const live = rows('sites').filter((s) => s.client_id === i.client_id && (s.status || 'Open') !== 'Archived');
  if (i.scope === 'org') return live;
  if (i.scope === 'brand') return live.filter((s) => rows('site_brands').some((b) => b.site_id === s.id && b.brand_id === i.brand_id));
  return live.filter((s) => i.site_ids.includes(s.id));
}
function siteRows(tid) {
  const seen = new Set(), out = [];
  oblOf(tid).forEach((o) => { seen.add(o.site_id); out.push({ sid: o.site_id, cid: o.client_id, req: true, ...oblState(tid, o.site_id) }); });
  rows('assessments').filter((a) => a.template_id === tid && !a.is_template && a.status !== 'Archived' && !seen.has(a.site_id)).forEach((a) => out.push({ sid: a.site_id, cid: a.client_id, req: false, ...oblState(tid, a.site_id) }));
  return out.sort((a, b) => cName(a.cid).localeCompare(cName(b.cid)) || sName(a.sid).localeCompare(sName(b.sid)));
}
export function tTplSites(a) {
  if (!rtReady()) return loadingHTML;
  const list = siteRows(a.id);
  return `<div class="sect"><div><h2 style="font-size:20px">Site assessments</h2><p class="hint">Each site's own assessment from this template: the version it follows, and what staff see.</p></div></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Site</th><th>Required</th><th>Status</th><th>Follows</th><th>Staff see</th><th></th></tr></thead><tbody>${list.map((r) => `<tr><td data-l="Site"><b>${esc(sName(r.sid))}</b><div class="muted">${esc(cName(r.cid))}</div></td><td data-l="Required">${r.req ? T('req', 'Required') : 'Used'}</td><td data-l="Status">${T(r.cls, r.st)}${r.na ? `<div class="muted">“${esc(r.na.reason)}”</div>` : ''}</td>
  <td data-l="Follows">${r.ra?.template_version ? 'v' + r.ra.template_version : r.ra ? 'From scratch' : '—'}</td><td data-l="Staff see">${r.ra?.published_version ? 'v' + r.ra.published_version : '—'}</td><td>${r.ra && byId('assessments', r.ra.id) ? `<a class="btn sm" href="#/ra/${r.ra.id}/details">Open</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h3>No site assessments yet</h3><p class="muted">Issue the template; sites then complete their own.</p></div>'}`;
}

// Read-only template page (a Safetybiz template seen by an organisation, or any template seen by a manager).
export function rtTemplateView(id, tab = 'content') {
  if (!rtReady()) return `<div class="page">${loadingHTML}</div>`;
  const t = tplInfo(id); if (!t || !t.v) return '<div class="page"><div class="empty"><h3>Template not found</h3><p class="muted">It may not be issued to your organisation.</p></div></div>';
  if (canEditTpl(t)) { location.hash = `#/ra/${id}/details`; return ''; }
  const vs = t.vs, tabs = [['content', 'Content'], ['versions', 'What changed', vs.length]].concat(CO() ? [['issued', 'Issued to you', issuesOf(id).filter((i) => i.client_id === myOrg()).length]] : []);
  let body;
  if (tab === 'versions') body = vs.map((v) => { const p = verOf(id, v.version - 1), d = p ? diffSnap(p.snapshot, v.snapshot) : []; return `<div class="panel"><div class="sect"><h3>Version ${v.version}</h3><span class="muted">${fd(v.published_at)}</span></div>${v.change_note ? `<p style="margin:0 0 8px"><b>Reason for change:</b> ${esc(v.change_note)}</p>` : ''}${p ? (d.length ? d.map((x) => diffItem(x, '', t.kind)).join('') : '<p class="muted">No content changes.</p>') : '<p class="muted">First version.</p>'}</div>`; }).join('');
  else if (tab === 'issued' && CO()) body = tIssued({ id }).replace(/<button class="btn pri" data-act="rtIssue">/, `<button class="btn pri" data-act="rtIssue" data-id="${id}">`);
  else body = `<div class="panel">${snapHTML(t.v.snapshot, t.kind)}</div>`;
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/templates" data-act="rtBackLib">← Template library</a><div class="row sp">${canIssue(t) ? `<button class="btn sm pri" data-act="rtIssue" data-id="${id}">Issue</button>` : ''}</div></div>
  <h2>${esc(t.title)}</h2><div class="meta">${kindTag(t.kind)}${t.retired ? T('', 'Retired') : T('ok', `v${t.v.version} published ${fd(t.v.published_at)}`)}<span>Owner <b style="color:var(--ink)">${t.owner ? esc(cName(t.owner)) : 'Safetybiz'}</b></span>${t.v.review_months ? `<span>Review every <b style="color:var(--ink)">${t.v.review_months} months</b></span>` : ''}</div>
  <nav class="tabs">${tabs.map(([k, l, c]) => `<a href="#/rtpl/${id}/${k}" class="${tab === k ? 'on' : ''}">${l}${c != null ? `<span class="n">${c}</span>` : ''}</a>`).join('')}</nav></div><div class="page">${body}</div>`;
}

// ---------- issue ----------
function issueModal(tid) {
  const t = tplInfo(tid); if (!t || !canIssue(t)) return;
  const orgs = ADM() ? (t.owner ? [byId('clients', t.owner)].filter(Boolean) : rows('clients').filter((c) => !c.is_test || true)) : [byId('clients', myOrg())].filter(Boolean);
  R.is = { tid, cid: orgs[0]?.id || '', scope: 'org', brand: '', sites: new Set(), mode: 'required', due: '', note: '' };
  openModal(`<div id="rt-iss"></div>`); drawIssue();
}
function drawIssue() {
  const s = R.is, t = tplInfo(s.tid), orgs = ADM() ? (t.owner ? [byId('clients', t.owner)].filter(Boolean) : rows('clients')) : [byId('clients', myOrg())].filter(Boolean);
  const brands = rows('org_units').filter((u) => u.client_id === s.cid && u.kind === 'brand'), sites = rows('sites').filter((x) => x.client_id === s.cid && (x.status || 'Open') !== 'Archived');
  const cover = issueSites({ client_id: s.cid, scope: s.scope, brand_id: s.brand, site_ids: [...s.sites] });
  const already = cover.filter((x) => rows('rt_obl').some((o) => o.template_id === s.tid && o.site_id === x.id)), have = cover.filter((x) => siteRA(s.tid, x.id));
  const fresh = cover.length - (s.mode === 'required' ? already.length : 0);
  const box = $('#rt-iss'); if (!box) return;
  box.innerHTML = `<h3>Issue “${esc(t.title)}” (v${t.v.version})</h3><p class="muted" style="margin:0 0 14px">The sites complete it from this template, or from scratch.</p>
  <div class="g2"><label>Organisation<select data-rti="cid"${orgs.length < 2 ? ' disabled' : ''}>${orgs.map((c) => `<option value="${c.id}"${c.id === s.cid ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
  <label>Applies to<select data-rti="scope"><option value="org"${s.scope === 'org' ? ' selected' : ''}>Whole organisation</option><option value="brand"${s.scope === 'brand' ? ' selected' : ''}${brands.length ? '' : ' disabled'}>A brand${brands.length ? '' : ' (none set up)'}</option><option value="sites"${s.scope === 'sites' ? ' selected' : ''}>Selected sites</option></select></label>
  ${s.scope === 'brand' ? `<label class="full">Brand<select data-rti="brand"><option value="">Choose a brand…</option>${brands.map((b) => `<option value="${b.id}"${b.id === s.brand ? ' selected' : ''}>${esc(b.name)} (${issueSites({ client_id: s.cid, scope: 'brand', brand_id: b.id }).length} open sites)</option>`).join('')}</select></label>` : ''}
  ${s.scope === 'sites' ? `<div class="full"><label>Sites</label><div class="row" style="margin-top:6px">${sites.map((x) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:6px 12px"><input type="checkbox" data-rti="site" value="${x.id}"${s.sites.has(x.id) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('') || '<span class="muted">No open sites.</span>'}</div></div>` : ''}</div>
  <p class="note">${s.scope === 'brand' ? 'Sites that join the brand later are included automatically.' : s.scope === 'org' ? 'Sites added to the organisation later are included automatically.' : 'Only the sites ticked.'}</p>
  <div style="margin-top:14px"><label>How sites use it</label><div class="opt2" style="margin-top:6px">
  <label class="optc${s.mode === 'available' ? ' on' : ''}"><input type="radio" name="rti-m" data-rti="mode" value="available"${s.mode === 'available' ? ' checked' : ''} style="display:none"><b>Available to use</b><span class="muted">Sites can pick it when they create a risk assessment. Nothing is due.</span></label>
  <label class="optc${s.mode === 'required' ? ' on' : ''}"><input type="radio" name="rti-m" data-rti="mode" value="required"${s.mode === 'required' ? ' checked' : ''} style="display:none"><b>Required at each site</b><span class="muted">Each site gets one assessment to complete, shown in the Compliance centre until it is published or agreed not applicable.</span></label></div></div>
  <div class="g2" style="margin-top:14px">${s.mode === 'required' ? `<label>Complete by (optional)<input type="date" data-rti="due" value="${esc(s.due)}"></label>` : ''}<label class="full">Note to the organisation (optional)<textarea data-rti="note" style="min-height:60px" placeholder="e.g. Needed for every site trading after 11 pm">${esc(s.note)}</textarea></label></div>
  <div class="callout" style="margin-top:14px">${cover.length ? `<b>${cover.length} site${cover.length === 1 ? '' : 's'}.</b> ${s.mode === 'required' ? `${fresh} new assessment${fresh === 1 ? '' : 's'} to complete.${already.length ? ` ${already.map((x) => esc(x.name)).join(', ')} already ${already.length === 1 ? 'has' : 'have'} it through an earlier issue, so ${already.length === 1 ? 'it keeps its' : 'they keep their'} one assessment (no duplicate).` : ''}` : 'Sites can choose to use it.'}${have.length && s.mode === 'required' ? ` ${have.length} already ${have.length === 1 ? 'has an assessment' : 'have assessments'} from this template, which will count.` : ''}` : 'No open sites match yet.'}</div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtIssueSave"${!cover.length && s.scope !== 'brand' && s.scope !== 'org' ? ' disabled' : ''}>Issue${cover.length ? ` to ${cover.length} site${cover.length === 1 ? '' : 's'}` : ''}</button></div>`;
}
export function rtIssueField(el) {
  const s = R.is; if (!s) return;
  const k = el.dataset.rti;
  if (k === 'site') el.checked ? s.sites.add(el.value) : s.sites.delete(el.value);
  else if (k === 'cid') { s.cid = el.value; s.brand = ''; s.sites.clear(); }
  else if (k === 'scope') { s.scope = el.value; }
  else s[k] = el.value;
  if (['note', 'due'].includes(k)) return;
  drawIssue();
}
async function issueSave(b) {
  const s = R.is; if (!s) return;
  if (s.scope === 'brand' && !s.brand) return toast('Choose a brand', true);
  if (s.scope === 'sites' && !s.sites.size) return toast('Tick at least one site', true);
  b.disabled = true;
  const { error } = await sb.rpc('issue_ra_template', { tid: s.tid, cid: s.cid, scope: s.scope, mode: s.mode, brand: s.scope === 'brand' ? s.brand : null, sites: s.scope === 'sites' ? [...s.sites] : [], due: s.due || null, note: s.note || null });
  b.disabled = false;
  if (error) return toast(niceError(error), true);
  closeModal(); R.is = null; await rtLoad(true); toast(s.mode === 'required' ? 'Issued: the sites see it under Required' : 'Issued: the sites can now use it'); window.__render();
}

// ---------- site side: required and available ----------
// Panel for company administrators and managers, above their risk assessment lists.
export function rtRequiredPanel() {
  if (!(CO() || MGR())) return '';
  if (!rtReady()) return `<div class="panel" style="margin-bottom:16px">${loadingHTML}</div>`;
  const obl = rows('rt_obl').filter((o) => (CO() ? o.client_id === myOrg() : true)).map((o) => ({ ...o, t: tplInfo(o.template_id), ...oblState(o.template_id, o.site_id) })).filter((o) => o.t)
    .sort((a, b) => ORDER.indexOf(a.st) - ORDER.indexOf(b.st) || sName(a.site_id).localeCompare(sName(b.site_id)) || a.t.title.localeCompare(b.t.title));
  const reqKeys = new Set(obl.map((o) => o.template_id + '|' + o.site_id));
  const avail = new Map();
  rows('rt_avail').filter((x) => !reqKeys.has(x.template_id + '|' + x.site_id)).forEach((x) => { const t = tplInfo(x.template_id); if (t && t.v && !t.retired) avail.set(x.template_id, t); });
  tplInfos().filter((t) => t.owner === myOrg() && t.v && !t.retired).forEach((t) => avail.set(t.id, t));
  const multi = new Set(obl.map((o) => o.site_id)).size > 1;
  const row = (o) => {
    const ra = o.ra, uc = ra ? unconfirmed(ra.id) : 0, title = `${esc(o.t.title)} ${kindTag(o.t.kind)} ${T('req', 'Required')} ${T(o.cls, o.st)}`;
    const where = `${esc(sName(o.site_id))} · ${o.t.owner ? esc(cName(o.t.owner)) + ' template' : 'Safetybiz template'} v${o.lv}`;
    let info = '', btns = '';
    if (o.st === 'Template updated: review') { const d = diffSnap(verOf(o.template_id, ra.template_version)?.snapshot, verOf(o.template_id, o.lv)?.snapshot); info = `You follow v${ra.template_version}${ra.published_version ? ` · staff see your v${ra.published_version} until you publish the review` : ''}<br>${d.length} change${d.length === 1 ? '' : 's'}: ${diffCount(d)}. Your own controls, answers and actions are kept.`; btns = `<a class="btn pri" href="#/rtrev/${ra.id}">Review changes</a>`; }
    else if (o.st === 'In progress') { info = `${uc ? `${uc} template control${uc > 1 ? 's' : ''} to confirm · ` : ''}${rows('actions').filter((x) => x.assessment_id === ra.id && x.status !== 'Done').length} open action(s)${o.due_date ? ' · complete by ' + fd(o.due_date) : ''}`; btns = `<a class="btn" href="#/ra/${ra.id}/hazards">Continue</a>`; }
    else if (o.st === 'Published' || o.st === 'Review overdue') { info = `Staff see v${ra.published_version}${ra.review_date ? ' · review by ' + fd(ra.review_date) : ''}`; btns = `<a class="btn${o.st === 'Review overdue' ? ' pri' : ''}" href="#/ra/${ra.id}/details">Open</a>`; }
    else if (o.st === 'Not applicable requested') { info = `“${esc(o.na.reason)}” · asked by ${esc(o.na.requested_name || 'a manager')} ${fd(o.na.requested_at)}${CO() ? '' : ' · waiting for the company administrator'}`; btns = CO() ? `<button class="btn pri" data-act="rtNaDecide" data-id="${o.na.id}" data-v="1">Agree N/A</button><button class="btn" data-act="rtNaDecide" data-id="${o.na.id}" data-v="">Decline</button>` : (o.na.requested_by === ME.id ? `<button class="btn ghost" data-act="rtNaWithdraw" data-id="${o.na.id}">Withdraw request</button>` : ''); }
    else if (o.st === 'Not applicable') { info = `“${esc(o.na.reason)}” · agreed by ${esc(o.na.decided_name || 'the company administrator')} ${fd(o.na.decided_at)}`; btns = CO() ? `<button class="btn ghost" data-act="rtNaWithdraw" data-id="${o.na.id}">Make it required again</button>` : ''; }
    else { info = `${o.due_date ? 'Complete by ' + fd(o.due_date) : 'Not started'}${(rows('rt_na').find((n) => n.template_id === o.template_id && n.site_id === o.site_id && n.status === 'Declined')) ? ' · not applicable was declined' : ''}`; btns = `<button class="btn pri" data-act="rtStart" data-t="${o.template_id}" data-s="${o.site_id}">Start from template</button><button class="btn" data-act="rtStart" data-t="${o.template_id}" data-s="${o.site_id}" data-blank="1">Start from scratch</button><button class="btn ghost" data-act="rtNa" data-t="${o.template_id}" data-s="${o.site_id}">Not applicable…</button>`; }
    return `<div class="ob"><div><h4>${title}</h4><div class="muted">${multi || CO() ? where : where.replace(/^[^·]*· /, '')}<br>${info}</div></div><div class="row">${btns}</div></div>`;
  };
  return `<div class="panel" style="margin-bottom:16px"><div class="sect" style="margin-bottom:4px"><div><h3>Required at your sites</h3><p class="hint" style="margin:2px 0 0">Assessments ${CO() ? 'Safetybiz or your organisation has' : 'your organisation or Safetybiz has'} asked each site to have. Complete each one from the template, or start from scratch.</p></div></div>
  ${obl.length ? obl.map(row).join('') : '<p class="muted" style="margin:6px 0">Nothing required yet.</p>'}
  ${avail.size ? `<h3 style="font-size:16px;margin:16px 0 8px">Available to use</h3><div class="cards">${[...avail.values()].sort((a, b) => a.title.localeCompare(b.title)).map((t) => `<div class="pcard"><div class="row"><b>${esc(t.title)}</b><span class="sp">${kindTag(t.kind)}</span></div><div class="muted">${t.owner ? esc(cName(t.owner)) : 'Safetybiz'} · v${t.v.version}</div><div class="row" style="margin-top:8px"><button class="btn sm pri" data-act="rtUse" data-t="${t.id}">Use at a site</button><a class="btn sm" href="#/rtpl/${t.id}">View</a></div></div>`).join('')}</div>` : ''}</div>`;
}
const ORDER = ['Template updated: review', 'Review overdue', 'Not applicable requested', 'Not started', 'In progress', 'Published', 'Not applicable'];

// Create the site's assessment from the template's latest published version (or a blank one that still counts).
async function startFrom(tid, sid, blank) {
  const t = tplInfo(tid), v = t && latestVer(tid), site = byId('sites', sid);
  if (!v || !site) return toast('Template or site not found', true);
  const ex = siteRA(tid, sid); if (ex) { location.hash = `#/ra/${ex.id}/hazards`; return; }
  const s = v.snapshot, A = s.assessment || {};
  const a = { id: uid(), ref: newRef(), title: v.title, client_id: site.client_id, site_id: sid, template_id: tid, template_version: blank ? null : v.version, kind: v.kind || 'ra', status: 'Draft',
    description: blank ? null : A.description || null, people_exposed: blank ? ['Colleagues'] : [...(A.people_exposed || [])], init_l: blank ? 0 : A.init_l || 0, init_s: blank ? 0 : A.init_s || 0, res_l: blank ? 0 : A.res_l || 0, res_s: blank ? 0 : A.res_s || 0,
    assessor: ME.full_name || '', assessment_date: today(), review_date: addMonths(today(), v.review_months || 12), published_version: 0 };
  if (blank) a.template_version = null;
  const hz = [], ct = [];
  if (!blank) {
    (s.hazards || []).forEach((h, i) => { const id = uid(); hz.push({ id, assessment_id: a.id, title: h.title, category: h.category || 'Other', description: h.description, risk_l: h.risk_l || 0, risk_s: h.risk_s || 0, people_affected: h.people_affected || [], coshh: h.coshh || {}, tpl_item_id: h.id, sort: i });
      (h.controls || []).forEach((c, j) => ct.push({ assessment_id: a.id, assessment_hazard_id: id, title: c.title, description: c.description, type: c.type, state: 'In place', confirmed: false, tpl_item_id: c.id, sort: j })); });
    (s.controls || []).forEach((c, j) => ct.push({ assessment_id: a.id, assessment_hazard_id: null, title: c.title, description: c.description, type: c.type, state: 'In place', confirmed: false, tpl_item_id: c.id, sort: 100 + j }));
  }
  // Insert first, read back after: a manager's read rule only sees the row once the insert has committed.
  let r = await sb.from('assessments').insert(a);
  if (r.error) return toast(r.error.code === '23505' ? 'Someone has already started this assessment for the site. Reload the page to open it.' : niceError(r.error), true);
  if (hz.length) { r = await sb.from('assessment_hazards').insert(hz); if (r.error) return toast(niceError(r.error), true); }
  if (ct.length) { r = await sb.from('assessment_controls').insert(ct); if (r.error) return toast(niceError(r.error), true); }
  const [ra, rh, rc] = await Promise.all([sb.from('assessments').select('*').eq('id', a.id).single(), sb.from('assessment_hazards').select('*').eq('assessment_id', a.id), sb.from('assessment_controls').select('*').eq('assessment_id', a.id)]);
  const e = ra.error || rh.error || rc.error; if (e) return toast(niceError(e), true);
  rows('assessments').push(ra.data); D.assessment_hazards = rows('assessment_hazards').concat(rh.data || []); D.assessment_controls = rows('assessment_controls').concat(rc.data || []);
  closeModal(); toast(blank ? 'Started from scratch: add your own hazards and controls' : `Started from ${v.title} v${v.version}: confirm each control for ${site.name}`);
  location.hash = `#/ra/${a.id}/${blank ? 'details' : 'hazards'}`;
}
function useModal(tid) {
  const t = tplInfo(tid), ok = new Set(rows('rt_avail').filter((x) => x.template_id === tid).map((x) => x.site_id));
  const sites = rows('sites').filter((s) => (s.status || 'Open') !== 'Archived' && (ok.has(s.id) || (t.owner && s.client_id === t.owner)));
  openModal(`<h3>Use “${esc(t.title)}”</h3><label>Site<select id="rt-use-s">${sites.map((s) => `<option value="${s.id}"${siteRA(tid, s.id) ? ' disabled' : ''}>${esc(s.name)}${siteRA(tid, s.id) ? ' (already has one)' : ''}</option>`).join('')}</select></label>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtUseGo" data-t="${tid}">Start from template</button></div>`);
}
function naModal(tid, sid) {
  const t = tplInfo(tid);
  openModal(`<h3>Not applicable at ${esc(sName(sid))}?</h3><p class="muted" style="margin:0 0 12px">Ask for “${esc(t.title)}” to be agreed not applicable. ${CO() ? 'As company administrator, you can agree it straight away afterwards.' : 'Your company administrator agrees or declines it.'}</p>
  <label>Why it doesn't apply<textarea id="rt-na-r" placeholder="e.g. No deliveries over 15 kg; all stock arrives on a cage trolley"></textarea></label>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtNaSave" data-t="${tid}" data-s="${sid}">Ask for not applicable</button></div>`);
}

// ---------- reviewing a new template version ----------
export function rtReviewView(aid) {
  if (!rtReady()) return `<div class="page">${loadingHTML}</div>`;
  const a = byId('assessments', aid); if (!a || !a.template_id) return '<div class="page"><div class="empty"><h3>Risk assessment not found</h3></div></div>';
  const lv = latestVer(a.template_id), ov = verOf(a.template_id, a.template_version);
  if (!lv || !ov || lv.version <= a.template_version) return `<div class="page"><div class="empty"><h3>Up to date</h3><p class="muted">This assessment follows the latest template version.</p><a class="btn" href="#/ra/${aid}/hazards">Open it</a></div></div>`;
  const d = diffSnap(ov.snapshot, lv.snapshot), keep = (R.keep[aid] ||= new Set());
  const local = rows('assessment_controls').filter((c) => c.assessment_id === aid && !c.tpl_item_id), localHz = rows('assessment_hazards').filter((h) => h.assessment_id === aid && !h.tpl_item_id);
  const mine = (k, id) => rows(k).find((x) => x.assessment_id === aid && x.tpl_item_id === id);
  const items = d.map((x) => {
    let extra = '';
    if (x.k === 'del-c' && mine('assessment_controls', x.id)) extra = `<label class="chk" style="margin-top:8px"><input type="checkbox" data-act="rtKeep" data-id="${x.id}"${keep.has(x.id) ? ' checked' : ''}> Keep it at this site as our own control</label>`;
    if (x.k === 'del-h' && mine('assessment_hazards', x.id)) extra = `<label class="chk" style="margin-top:8px"><input type="checkbox" data-act="rtKeep" data-id="${x.id}"${keep.has(x.id) ? ' checked' : ''}> Keep it at this site as our own hazard (with its controls)</label>`;
    if (x.k === 'chg-c') { const c = mine('assessment_controls', x.id); if (c) extra = `<div class="muted" style="margin-top:6px">Yours is marked “${esc(c.state === 'Planned' ? 'Not in place' : c.state)}”: you'll confirm it again for the new wording.</div>`; }
    if (x.k === 'chg-r') extra = '<div class="muted" style="margin-top:6px">Your own hazard rating stays as you set it; change it if needed.</div>';
    if (x.k === 'add-h' || x.k === 'add-c') extra = '<div class="muted" style="margin-top:6px">Added to your assessment for you to confirm.</div>';
    return diffItem(x, extra, a.kind);
  }).join('');
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/ra/${aid}/details">← ${esc(a.title)}</a></div><h2>Review template changes</h2><div class="meta"><b style="color:var(--ink)">${esc(a.ref)}</b><span>${esc(sName(a.site_id))}</span>${T('warn', `Template v${a.template_version} → v${lv.version}`)}${a.published_version ? T('ok', `Staff see v${a.published_version}`) : ''}</div></div>
  <div class="page"><div class="banner"><div style="flex:1"><b>${lv.owner_client_id ? esc(cName(lv.owner_client_id)) : 'Safetybiz'} updated “${esc(lv.title)}” to v${lv.version}.</b><div class="muted">${lv.change_note ? 'Reason: ' + esc(lv.change_note) + '. ' : ''}Applying the changes keeps your site's answers, own controls, photos and actions. Then confirm any new or changed controls, lock, sign off and publish. ${a.published_version ? `Staff keep seeing v${a.published_version} until then.` : ''}</div></div></div>
  ${items || '<p class="muted">No content changes; applying just records the new version.</p>'}
  ${local.length || localHz.length ? `<h3 style="font-size:17px;margin:22px 0 10px">Your own items (kept)</h3><div class="hzbox">${localHz.map((h) => `<div class="cl" style="border-top:0"><div><span class="src site">Your hazard</span><div>${esc(h.title)}</div></div></div>`).join('')}${local.map((c) => `<div class="cl"><div><span class="src site">Your control</span><div>${esc(c.title)}</div></div>${T(c.state === 'In place' ? 'ok' : c.state === 'N/A' ? '' : 'warn', c.state === 'Planned' ? 'Not in place' : c.state)}</div>`).join('')}</div>` : ''}
  <div class="row" style="justify-content:flex-end;margin-top:12px"><a class="btn" href="#/ra/${aid}/details">Later</a><button class="btn pri" data-act="rtApply" data-id="${aid}">Apply v${lv.version} to my working copy</button></div></div>`;
}
async function applyUpdate(aid, b) {
  const a = byId('assessments', aid), lv = latestVer(a.template_id), ov = verOf(a.template_id, a.template_version), keep = R.keep[aid] || new Set();
  if (!lv || !ov) return;
  b.disabled = true;
  const hz = rows('assessment_hazards').filter((h) => h.assessment_id === aid), cs = rows('assessment_controls').filter((c) => c.assessment_id === aid);
  const hByT = new Map(hz.filter((h) => h.tpl_item_id).map((h) => [h.tpl_item_id, h])), cByT = new Map(cs.filter((c) => c.tpl_item_id).map((c) => [c.tpl_item_id, c]));
  const oldH = new Map((ov.snapshot.hazards || []).map((h) => [h.id, h])), oldC = new Set([...(ov.snapshot.hazards || []).flatMap((h) => (h.controls || []).map((c) => c.id)), ...(ov.snapshot.controls || []).map((c) => c.id)]);
  const newC = new Set(), ops = [];
  const call = (p) => ops.push(p.then((r) => { if (r.error) throw r.error; return r; }));
  let sort = hz.length;
  for (const h of lv.snapshot.hazards || []) {
    let mineH = hByT.get(h.id);
    if (!mineH && !oldH.has(h.id)) { mineH = { id: uid(), assessment_id: aid, title: h.title, category: h.category || 'Other', description: h.description, risk_l: h.risk_l || 0, risk_s: h.risk_s || 0, people_affected: h.people_affected || [], coshh: h.coshh || {}, tpl_item_id: h.id, sort: sort++ }; await sb.from('assessment_hazards').insert(mineH).then((r) => { if (r.error) throw r.error; }); rows('assessment_hazards').push(mineH); }
    else if (mineH && oldH.has(h.id)) { const o = oldH.get(h.id); if ((o.title || '') !== (h.title || '') || (o.description || '') !== (h.description || '') || o.category !== h.category) { const p = { title: h.title, description: h.description, category: h.category || mineH.category }; Object.assign(mineH, p); call(sb.from('assessment_hazards').update(p).eq('id', mineH.id)); } }
    if (!mineH) { (h.controls || []).forEach((c) => newC.add(c.id)); continue; } // the site removed this hazard on purpose
    for (const c of h.controls || []) { newC.add(c.id); syncCtl(c, mineH.id); }
  }
  for (const c of lv.snapshot.controls || []) { newC.add(c.id); syncCtl(c, null); }
  function syncCtl(c, hid) {
    const m = cByT.get(c.id);
    if (!m) { if (oldC.has(c.id)) return; /* the site removed it on purpose */ const row = { id: uid(), assessment_id: aid, assessment_hazard_id: hid, title: c.title, description: c.description, type: c.type, state: 'In place', confirmed: false, tpl_item_id: c.id, sort: 50 }; rows('assessment_controls').push(row); call(sb.from('assessment_controls').insert(row)); return; }
    const old = (ov.snapshot.hazards || []).flatMap((h) => h.controls || []).concat(ov.snapshot.controls || []).find((x) => x.id === c.id);
    if (old && ((old.title || '') !== (c.title || '') || (old.description || '') !== (c.description || '') || old.type !== c.type)) { const p = { title: c.title, description: c.description, type: c.type, confirmed: false }; Object.assign(m, p); call(sb.from('assessment_controls').update(p).eq('id', m.id)); }
  }
  // Removed from the template: deleted here unless the site keeps them as its own.
  for (const [tid, c] of cByT) if (oldC.has(tid) && !newC.has(tid)) {
    if (keep.has(tid)) { c.tpl_item_id = null; c.confirmed = true; call(sb.from('assessment_controls').update({ tpl_item_id: null, confirmed: true }).eq('id', c.id)); }
    else { D.assessment_controls = rows('assessment_controls').filter((x) => x.id !== c.id); call(sb.from('assessment_controls').delete().eq('id', c.id)); }
  }
  const newH = new Set((lv.snapshot.hazards || []).map((h) => h.id));
  for (const [tid, h] of hByT) if (oldH.has(tid) && !newH.has(tid)) {
    const ownKids = rows('assessment_controls').some((c) => c.assessment_hazard_id === h.id && !c.tpl_item_id) || rows('actions').some((x) => x.assessment_hazard_id === h.id);
    if (keep.has(tid) || ownKids) { h.tpl_item_id = null; call(sb.from('assessment_hazards').update({ tpl_item_id: null }).eq('id', h.id)); rows('assessment_controls').filter((c) => c.assessment_hazard_id === h.id).forEach((c) => { if (c.tpl_item_id) { c.tpl_item_id = null; call(sb.from('assessment_controls').update({ tpl_item_id: null }).eq('id', c.id)); } }); }
    else { D.assessment_hazards = rows('assessment_hazards').filter((x) => x.id !== h.id); D.assessment_controls = rows('assessment_controls').filter((c) => c.assessment_hazard_id !== h.id); call(sb.from('assessment_hazards').delete().eq('id', h.id)); }
  }
  try {
    await Promise.all(ops);
    const p = { template_version: lv.version, status: a.status === 'Active' ? 'Under review' : a.status, updated_at: nowIso() };
    const r = await sb.from('assessments').update({ template_version: p.template_version, status: p.status }).eq('id', aid); if (r.error) throw r.error;
    Object.assign(a, p);
  } catch (e) { b.disabled = false; return toast(niceError(e), true); }
  const n = unconfirmed(aid); delete R.keep[aid];
  toast(`Updated to template v${lv.version}${n ? `: ${n} control${n > 1 ? 's' : ''} to confirm` : ''}`); location.hash = `#/ra/${aid}/hazards`;
}

// ---------- editor additions (used by admin.js) ----------
// Banner on a site assessment that follows a template.
export function raTplBanner(a) {
  if (a.is_template || !a.template_id) return '';
  const i = raTplInfo(a); if (!i) return '';
  const uc = unconfirmed(a.id);
  if (i.behind) return `<div class="banner"><div style="flex:1"><b>The template “${esc(i.t.title)}” is now v${i.lv}.</b><div class="muted">You follow v${a.template_version}. Review what changed: your own controls, answers and actions are kept.${a.published_version ? ` Staff keep seeing v${a.published_version} until you publish the review.` : ''}</div></div><a class="btn pri" href="#/rtrev/${a.id}">Review changes</a></div>`;
  if (uc) return `<div class="banner teal"><div style="flex:1"><b>Confirm each template control for ${esc(sName(a.site_id))}.</b><div class="muted">${uc} still to confirm. Mark each one In place, Not in place (then raise an action) or N/A, and add your own controls anywhere.</div></div></div>`;
  return '';
}
export const raTplMeta = (a) => { if (!a.template_id) return ''; const i = raTplInfo(a); return i ? `<span>${a.template_version ? `From ${i.t.owner ? 'template' : 'Safetybiz template'} <b style="color:var(--ink)">v${a.template_version}</b>` : 'Required template, started from scratch'}</span>${i.required ? T('req', 'Required') : ''}${a.kind === 'coshh' ? kindTag('coshh') : ''}` : ''; };
// Label in front of a control that came from a template.
export const ctlSrc = (c) => (c.tpl_item_id ? `<div class="src">From template${c.confirmed ? '' : ' · <span style="color:var(--vh)">to confirm</span>'}</div>` : '');
export const raUnconfirmed = unconfirmed;

// COSHH: the substance block at the top of a hazard.
const SDS_OLD = () => addMonths(today(), -12 * SDS_YEARS);
export const sdsOf = (subId) => rows('substance_sds').filter((d) => d.substance_id === subId).sort((a, b) => String(b.issued_on || '').localeCompare(String(a.issued_on || '')) || b.uploaded_at.localeCompare(a.uploaded_at));
export function sdsFlag(subId) { const d = sdsOf(subId)[0]; return !d ? T('bad', 'SDS missing') : d.issued_on && d.issued_on < SDS_OLD() ? T('bad', `SDS older than ${SDS_YEARS} years`) : ''; }
const ROUTES = ['Skin', 'Eyes', 'Inhalation', 'Ingestion'];
export function coshhBlock(a, h) {
  rtReady();
  const subs = rows('substances').filter((s) => s.client_id === a.client_id && (s.status === 'Active' || s.id === h.substance_id)).sort((x, y) => x.name.localeCompare(y.name));
  const s = byId('substances', h.substance_id), c = h.coshh || {}, sd = s ? sdsOf(s.id)[0] : null;
  const pick = a.client_id ? `<label>Product in the Substance register<select data-b="assessment_hazards|${h.id}|substance_id"><option value="">Not linked yet…</option>${subs.map((x) => `<option value="${x.id}"${x.id === h.substance_id ? ' selected' : ''}>${esc(x.name)}${x.supplier ? ' · ' + esc(x.supplier) : ''}</option>`).join('')}</select></label>`
    : '<p class="hint" style="margin:0">Sites link this to the exact product in their Substance register.</p>';
  return `<div class="panel" style="margin-top:10px;background:#faf7fd;border-color:#e4d8ef"><div class="g2">${pick}<div>${s ? `<span class="muted">Supplier</span><br><b>${esc(s.supplier || '—')}</b> · SDS ${sd ? `rev ${esc(sd.revision || '?')}, ${fd(sd.issued_on)}` : '—'} ${sdsFlag(s.id)} <a class="btn sm" href="#/sub/${s.id}">Open</a>${s.hazard_statements ? `<div class="muted" style="margin-top:4px">${esc(s.hazard_statements)}</div>` : ''}` : a.client_id ? '<span class="muted">Link the exact product so everyone uses the same safety data sheet.</span>' : ''}</div>
  <label>Used for<input data-rt="coshh|${h.id}|used_for" value="${esc(c.used_for)}" placeholder="e.g. Oven and grill cleaning after close"></label><label>Who, and how often<input data-rt="coshh|${h.id}|who" value="${esc(c.who)}" placeholder="e.g. Closing chef, nightly, about 10 minutes"></label>
  <label>Amount used<input data-rt="coshh|${h.id}|amount" value="${esc(c.amount)}" placeholder="e.g. About 200 ml per clean"></label>
  <div><label>Route of exposure</label><div class="row" style="margin-top:6px">${ROUTES.map((r) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:4px 10px;background:${(c.routes || []).includes(r) ? 'var(--soft)' : '#fff'}"><input type="checkbox" data-rt="route|${h.id}|${r}"${(c.routes || []).includes(r) ? ' checked' : ''}> ${r}</label>`).join('')}</div></div></div></div>`;
}
export function coshhAddModal(a) {
  rtReady();
  const subs = rows('substances').filter((s) => s.client_id === a.client_id && s.status === 'Active' && !rows('assessment_hazards').some((h) => h.assessment_id === a.id && h.substance_id === s.id)).sort((x, y) => x.name.localeCompare(y.name));
  openModal(`<h3>Add a substance</h3>${a.client_id ? `<label>From the Substance register<select id="rt-sub"><option value="">A substance not linked to a product (name it below)</option>${subs.map((s) => `<option value="${s.id}">${esc(s.name)}${s.supplier ? ' · ' + esc(s.supplier) : ''}</option>`).join('')}</select></label>` : ''}
  <label style="margin-top:10px">Name<input id="rt-sub-n" placeholder="${a.client_id ? 'Only if not picked above, e.g. Oven cleaner' : 'e.g. Oven cleaner (caustic)'}"></label>
  <p class="hint">${a.client_id ? 'Not in the register yet? <a href="#/subs">Add it to the Substance register</a> first.' : 'Templates name the kind of product; each site links its exact product from its own register.'}</p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtSubAdd">Add</button></div>`);
}
async function coshhAdd(a) {
  const sid = $('#rt-sub')?.value || null, s = sid ? byId('substances', sid) : null, title = s ? s.name : $('#rt-sub-n').value.trim();
  if (!title) return toast('Pick a product or type a name', true);
  const h = { id: uid(), assessment_id: a.id, title, category: 'Hazardous substances (COSHH)', substance_id: s ? s.id : null, coshh: { used_for: s?.uses || '' }, sort: rows('assessment_hazards').filter((x) => x.assessment_id === a.id).length };
  const r = await sb.from('assessment_hazards').insert(h).select().single(); if (r.error) return toast(niceError(r.error), true);
  rows('assessment_hazards').push(r.data); closeModal(); window.__render();
  setTimeout(() => document.getElementById('hz-' + h.id)?.scrollIntoView({ block: 'start' }), 50);
}

// ---------- Substance register ----------
export function rtSubsView() {
  if (!rtReady()) return `<div class="page">${loadingHTML}</div>`;
  const org = ADM() ? (R.subOrg || rows('clients')[0]?.id || '') : myOrg(), can = ADM() || CO() || MGR();
  const all = rows('substances').filter((s) => s.client_id === org), q = R.subQ.toLowerCase();
  const list = all.filter((s) => s.status === R.subShow && (!q || [s.name, s.supplier, s.uses, s.product_code].join(' ').toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
  const act = all.filter((s) => s.status === 'Active'), missing = act.filter((s) => !sdsOf(s.id).length).length, old = act.filter((s) => { const d = sdsOf(s.id)[0]; return d && d.issued_on && d.issued_on < SDS_OLD(); }).length;
  const used = (sid) => rows('assessment_hazards').filter((h) => h.substance_id === sid).map((h) => byId('assessments', h.assessment_id)).filter((a) => a && !a.is_template && a.status !== 'Archived');
  const unassessed = act.filter((s) => !used(s.id).length).length;
  const stat = (v, l, al) => `<div class="stat${al && v ? ' alert' : ''}"><span>${l}</span><b>${v}</b></div>`;
  return `<div class="page"><div class="sect"><div><h2>Substance register</h2><p class="hint">Every hazardous product ${esc(cName(org))} uses, with its exact name, supplier and safety data sheet (SDS). COSHH assessments pick products from here, so each site uses the same SDS.</p></div><div class="row">${ADM() ? `<select data-rt="subOrg" style="width:auto">${rows('clients').map((c) => `<option value="${c.id}"${c.id === org ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}${can ? '<button class="btn pri" data-act="rtSubEdit">+ Add substance</button>' : ''}</div></div>
  <div class="stats">${stat(act.length, 'Substances')}${stat(act.length - missing - old, 'With a current SDS')}${stat(missing, 'SDS missing', 1)}${stat(old, `SDS older than ${SDS_YEARS} years`, 1)}${stat(unassessed, 'Not in any COSHH assessment', 1)}</div>
  <div class="row" style="margin-bottom:12px"><input type="search" data-rt="subQ" value="${esc(R.subQ)}" placeholder="Search product, supplier or use" style="max-width:320px" aria-label="Search substances"><div class="seg sp">${['Active', 'Discontinued'].map((k) => `<button class="${R.subShow === k ? 'on' : ''}" data-act="rtSubShow" data-v="${k}">${k} (${all.filter((s) => s.status === k).length})</button>`).join('')}</div></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Product (exact name)</th><th>Supplier</th><th>Hazards</th><th>SDS revision</th><th>COSHH assessments</th></tr></thead><tbody>${list.map((s) => { const d = sdsOf(s.id)[0], u = used(s.id);
    return `<tr class="click" data-go="sub/${s.id}"><td data-l="Product"><b>${esc(s.name)}</b>${s.uses ? `<div class="muted">${esc(s.uses)}</div>` : ''}</td><td data-l="Supplier">${esc(s.supplier || '—')}</td><td data-l="Hazards">${(s.pictograms || []).map((p) => `<span class="tag bad" title="${esc(p)}">${esc(p)}</span>`).join(' ') || '<span class="muted">—</span>'}</td>
    <td data-l="SDS revision">${d ? `Rev ${esc(d.revision || '?')} · ${fd(d.issued_on)}` : '—'}<div>${sdsFlag(s.id)}</div></td><td data-l="COSHH assessments">${u.length ? `${u.length} site assessment${u.length > 1 ? 's' : ''}` : T('warn', 'Not assessed')}</td></tr>`; }).join('')}</tbody></table></div>`
    : `<div class="empty"><h3>${all.length ? 'Nothing matches' : 'No substances yet'}</h3><p class="muted">Add each hazardous product with its supplier and current safety data sheet.</p></div>`}
  <p class="hint">Company administrators and managers add and update products; staff see the substance and its SDS revision in the published COSHH assessment. Uploading a newer SDS keeps the earlier ones.</p></div>`;
}
const GHS = ['Explosive', 'Flammable', 'Oxidising', 'Gas under pressure', 'Corrosive', 'Acute toxicity', 'Harmful / irritant', 'Health hazard', 'Environment'];
export function rtSubView(id) {
  if (!rtReady()) return `<div class="page">${loadingHTML}</div>`;
  const s = byId('substances', id); if (!s) return '<div class="page"><div class="empty"><h3>Substance not found</h3></div></div>';
  const sds = sdsOf(id), u = rows('assessment_hazards').filter((h) => h.substance_id === id).map((h) => byId('assessments', h.assessment_id)).filter((a) => a && !a.is_template);
  const kv = (k, v) => `<dt>${k}</dt><dd>${v ? esc(v) : '<span class="muted">—</span>'}</dd>`;
  return `<div class="page"><a class="btn sm ghost" href="#/subs">← Substance register</a>
  <div class="sect" style="margin-top:8px"><div><h2>${esc(s.name)}</h2><p class="hint">${esc(s.supplier || 'No supplier recorded')}${s.product_code ? ' · product code ' + esc(s.product_code) : ''}${s.status === 'Discontinued' ? ' · ' + T('', 'Discontinued') : ''}</p></div><div class="row"><button class="btn" data-act="rtSubEdit" data-id="${id}">Edit</button><button class="btn" data-act="rtSubStatus" data-id="${id}">${s.status === 'Active' ? 'Mark discontinued' : 'Back in use'}</button><button class="btn pri" data-act="rtSds" data-id="${id}">Upload new SDS revision</button></div></div>
  <div class="g2" style="align-items:start"><div class="panel"><h3 style="font-size:17px;margin-bottom:12px">Product</h3><dl class="kv">${kv('Exact product name', s.name)}${kv('Supplier', s.supplier)}${kv('Manufacturer', s.manufacturer)}${kv('Form', s.form)}${kv('Hazard statements', s.hazard_statements)}${kv('Pictograms', (s.pictograms || []).join(', '))}${kv('Workplace exposure limit', s.wel)}${kv('Used for', s.uses)}${kv('Notes', s.notes)}</dl></div>
  <div class="panel"><h3 style="font-size:17px;margin-bottom:12px">Safety data sheets</h3>
  ${sds.length ? sds.map((d, i) => `<div class="li"><span class="tag ${i ? '' : d.issued_on && d.issued_on < SDS_OLD() ? 'bad' : 'ok'}">${i ? 'Earlier' : 'Current'}</span><div style="flex:1"><b>Revision ${esc(d.revision || '?')} · issued ${fd(d.issued_on)}</b><div class="muted">Uploaded ${fd(d.uploaded_at)}${byId('profiles', d.uploaded_by) ? ' by ' + esc(byId('profiles', d.uploaded_by).full_name) : ''}${d.file_name ? ' · ' + esc(d.file_name) : ''}</div></div>${d.file_path ? `<button class="btn sm" data-act="rtSdsOpen" data-id="${d.id}">View</button>` : ''}</div>`).join('') : '<p class="muted">No safety data sheet yet. Ask the supplier for the current one.</p>'}
  ${sds[0] && sds[0].issued_on && sds[0].issued_on < SDS_OLD() ? `<div class="callout" style="background:#fdeeea;margin-top:8px">This SDS is more than ${SDS_YEARS} years old. Ask the supplier whether a newer revision exists.</div>` : ''}
  <h3 style="font-size:17px;margin:18px 0 8px">Used in COSHH assessments</h3>${u.length ? u.map((a) => `<a class="li" href="#/ra/${a.id}/hazards">${a.published_version ? T('ok', 'Published v' + a.published_version) : T('', a.status)}<div><b>${esc(a.title)}</b><div class="muted">${esc(sName(a.site_id))}</div></div></a>`).join('') : '<p class="muted">Not in any COSHH assessment yet.</p>'}</div></div></div>`;
}
function subModal(id) {
  const s = id ? byId('substances', id) : {}, org = ADM() ? (s.client_id || R.subOrg || rows('clients')[0]?.id) : myOrg();
  openModal(`<h3>${id ? 'Edit substance' : 'Add a substance'}</h3><div class="g2"><label class="full">Exact product name (as on the label)<input id="sb-n" value="${esc(s.name)}" placeholder="e.g. Kleen Oven Pro Heavy Duty Oven Cleaner 5L"></label>
  <label>Supplier<input id="sb-s" value="${esc(s.supplier)}"></label><label>Manufacturer<input id="sb-m" value="${esc(s.manufacturer)}"></label><label>Product code<input id="sb-c" value="${esc(s.product_code)}"></label><label>Form<input id="sb-f" value="${esc(s.form)}" placeholder="e.g. Liquid, trigger spray"></label>
  <label class="full">Used for<input id="sb-u" value="${esc(s.uses)}" placeholder="e.g. Oven and grill cleaning"></label><label class="full">Hazard statements (from the SDS)<textarea id="sb-h" style="min-height:60px" placeholder="e.g. H314 Causes severe skin burns and eye damage">${esc(s.hazard_statements)}</textarea></label>
  <div class="full"><label>Hazard pictograms</label><div class="row" style="margin-top:6px">${GHS.map((g) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:4px 10px"><input type="checkbox" class="sb-g" value="${g}"${(s.pictograms || []).includes(g) ? ' checked' : ''}> ${g}</label>`).join('')}</div></div>
  <label>Workplace exposure limit<input id="sb-w" value="${esc(s.wel)}" placeholder="If the SDS gives one"></label><label>Notes<input id="sb-o" value="${esc(s.notes)}"></label></div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtSubSave" data-id="${id || ''}" data-org="${org}">Save</button></div>`);
}
async function subSave(b) {
  const id = b.dataset.id, row = { name: $('#sb-n').value.trim(), supplier: $('#sb-s').value.trim() || null, manufacturer: $('#sb-m').value.trim() || null, product_code: $('#sb-c').value.trim() || null, form: $('#sb-f').value.trim() || null, uses: $('#sb-u').value.trim() || null,
    hazard_statements: $('#sb-h').value.trim() || null, pictograms: [...document.querySelectorAll('.sb-g:checked')].map((x) => x.value), wel: $('#sb-w').value.trim() || null, notes: $('#sb-o').value.trim() || null };
  if (row.name.length < 2) return toast('Enter the exact product name', true);
  const r = id ? await sb.from('substances').update(row).eq('id', id).select().single() : await sb.from('substances').insert({ ...row, client_id: b.dataset.org }).select().single();
  if (r.error) return toast(niceError(r.error), true);
  if (id) Object.assign(byId('substances', id), r.data); else rows('substances').push(r.data);
  closeModal(); toast('Saved'); if (!id) location.hash = '#/sub/' + r.data.id; else window.__render();
}
function sdsModal(id) {
  openModal(`<h3>Upload a safety data sheet</h3><div class="g2"><label>Revision<input id="sd-r" placeholder="e.g. 5"></label><label>Issued on (date on the SDS)<input id="sd-d" type="date"></label>
  <label class="full">File (PDF)<input id="sd-f" type="file" accept="application/pdf,image/*"></label></div><p class="hint">The earlier revisions are kept.</p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtSdsSave" data-id="${id}">Upload</button></div>`);
}
async function sdsSave(b) {
  const s = byId('substances', b.dataset.id), f = $('#sd-f').files[0], issued = $('#sd-d').value || null, rev = $('#sd-r').value.trim() || null;
  if (!issued) return toast('Enter the date on the safety data sheet', true);
  if (f && f.size > 20 * 1048576) return toast('That file is over 20 MB', true);
  b.disabled = true;
  let path = null;
  if (f) { path = `${s.client_id}/sds/${s.id}/${uid()}-${f.name.replace(/[^\w.-]+/g, '_')}`; const up = await sb.storage.from('compliance').upload(path, f, { contentType: f.type || 'application/pdf' }); if (up.error) { b.disabled = false; return toast('Upload failed: ' + up.error.message, true); } }
  const r = await sb.from('substance_sds').insert({ substance_id: s.id, revision: rev, issued_on: issued, file_path: path, file_name: f ? f.name : null, uploaded_by: ME.id }).select().single();
  b.disabled = false; if (r.error) return toast(niceError(r.error), true);
  rows('substance_sds').push(r.data); closeModal(); toast('Safety data sheet added'); window.__render();
}

// ---------- events ----------
export async function rtClick(e, b) {
  const d = b.dataset, a = d.act, route = location.hash.replace(/^#\/?/, '').split('/');
  switch (a) {
    case 'rtNew': return newTemplate(d.k || 'ra');
    case 'rtKind': R.kind = d.v; return window.__render();
    case 'rtVer': R.ver[route[1]] = d.v === 'work' ? 'work' : +d.v; R.verSig[route[1]] = JSON.stringify(workSnap(byId('assessments', route[1]))); R.content = ''; return window.__render();
    case 'rtVerContent': R.content = `${route[1]}:${d.v}`; return window.__render();
    case 'rtPublish': {
      const tid = route[1], note = $('#rt-note')?.value.trim() || '';
      b.disabled = true; const { data, error } = await sb.rpc('publish_ra_template', { tid, note: note || null }); b.disabled = false;
      if (error) return toast(niceError(error), true);
      const t = byId('assessments', tid); if (t) Object.assign(t, { published_version: data, status: 'Active', updated_at: nowIso() });
      await rtLoad(true); R.ver[tid] = data; R.verSig[tid] = JSON.stringify(workSnap(byId('assessments', tid))); toast(`Version ${data} published`); return window.__render();
    }
    case 'rtRetire': {
      const tid = route[1]; if (d.v && !(await confirmBox('Retire this template? No new issues or new site assessments; existing site assessments and their history are kept.', 'Retire'))) return;
      const { error } = await sb.rpc('retire_ra_template', { tid, retire: !!d.v }); if (error) return toast(niceError(error), true);
      const t = byId('assessments', tid); if (t) t.status = d.v ? 'Archived' : 'Active'; await rtLoad(true); return window.__render();
    }
    case 'rtIssue': return issueModal(d.id || route[1]);
    case 'rtIssueSave': return issueSave(b);
    case 'rtWithdraw': {
      if (!(await confirmBox('Withdraw this issue? Sites keep any assessments they made; it just stops being required or offered through this issue.', 'Withdraw'))) return;
      const { error } = await sb.rpc('withdraw_ra_issue', { iid: d.id }); if (error) return toast(niceError(error), true);
      await rtLoad(true); return window.__render();
    }
    case 'rtStart': b.disabled = true; await startFrom(d.t, d.s, !!d.blank); b.disabled = false; return;
    case 'rtUse': return useModal(d.t);
    case 'rtUseGo': return startFrom(d.t, $('#rt-use-s').value, false);
    case 'rtNa': return naModal(d.t, d.s);
    case 'rtNaSave': {
      const reason = $('#rt-na-r').value.trim(); if (reason.length < 5) return toast('Say why it doesn\'t apply', true);
      const { error } = await sb.from('ra_na_requests').insert({ template_id: d.t, site_id: d.s, client_id: byId('sites', d.s)?.client_id, reason });
      if (error) return toast(niceError(error), true); closeModal(); await rtLoad(true); toast(CO() ? 'Asked: agree it below' : 'Asked: your company administrator will decide'); return window.__render();
    }
    case 'rtNaDecide': {
      let note = null;
      if (!d.v) { openModal(`<h3>Decline not applicable</h3><label>Why it is still needed<textarea id="rt-na-n"></textarea></label><div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="rtNaDecline" data-id="${d.id}">Decline</button></div>`); return; }
      const { error } = await sb.rpc('decide_ra_na', { rid: d.id, agree: true, note }); if (error) return toast(niceError(error), true);
      await rtLoad(true); toast('Agreed: not applicable at this site'); return window.__render();
    }
    case 'rtNaDecline': {
      const { error } = await sb.rpc('decide_ra_na', { rid: d.id, agree: false, note: $('#rt-na-n').value.trim() }); if (error) return toast(niceError(error), true);
      closeModal(); await rtLoad(true); toast('Declined: the site still needs it'); return window.__render();
    }
    case 'rtNaWithdraw': { const { error } = await sb.rpc('withdraw_ra_na', { rid: d.id }); if (error) return toast(niceError(error), true); await rtLoad(true); return window.__render(); }
    case 'rtKeep': { const s = (R.keep[route[1]] ||= new Set()); b.checked ? s.add(d.id) : s.delete(d.id); return; }
    case 'rtApply': return applyUpdate(d.id, b);
    case 'rtSubAdd': { const ra = byId('assessments', route[1]); return ra && coshhAdd(ra); }
    case 'rtSubAddOpen': { const ra = byId('assessments', route[1]); return ra && coshhAddModal(ra); }
    case 'rtSubShow': R.subShow = d.v; return window.__render();
    case 'rtSubEdit': return subModal(d.id);
    case 'rtSubSave': return subSave(b);
    case 'rtSubStatus': { const s = byId('substances', d.id), st = s.status === 'Active' ? 'Discontinued' : 'Active'; const { error } = await sb.from('substances').update({ status: st }).eq('id', s.id); if (error) return toast(niceError(error), true); s.status = st; return window.__render(); }
    case 'rtSds': return sdsModal(d.id);
    case 'rtSdsSave': return sdsSave(b);
    case 'rtSdsOpen': {
      const x = byId('substance_sds', d.id), w = window.open('', '_blank');
      const { data, error } = await sb.storage.from('compliance').createSignedUrl(x.file_path, 300);
      if (error) { if (w) w.close(); return toast('Could not open the file: ' + error.message, true); }
      if (w) w.location = data.signedUrl; else location.href = data.signedUrl; return;
    }
    case 'rtBackLib': return;
  }
}
// Fields. Returns true when the page should re-render.
export function rtField(el, isChange) {
  const k = el.dataset.rt;
  if (k === 'q') { R.q = el.value; return true; }
  if (k === 'subQ') { R.subQ = el.value; return true; }
  if (k === 'subOrg') { R.subOrg = el.value; return true; }
  const [what, hid, key] = k.split('|'), h = byId('assessment_hazards', hid); if (!h) return false;
  const c = { ...(h.coshh || {}) };
  if (what === 'coshh') { if (isChange && el.type !== 'checkbox' && el.tagName !== 'SELECT') return false; c[key] = el.value; }
  if (what === 'route') { const s = new Set(c.routes || []); el.checked ? s.add(key) : s.delete(key); c.routes = [...s]; }
  h.coshh = c; upd('assessment_hazards', hid, { coshh: c }, what === 'coshh' ? 700 : 0).catch(() => {});
  return what === 'route';
}
export const rtIsField = (el) => !!(el.dataset.rt || el.dataset.rti);
export function rtOnField(el, isChange) { if (el.dataset.rti) { if (isChange || el.tagName === 'TEXTAREA' || el.type === 'date') rtIssueField(el); return false; } return rtField(el, isChange); }

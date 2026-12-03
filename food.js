// Food safety management system and HACCP plans (migration 022).
// Safetybiz builds and edits each plan (a JSON document: business details, team, products, flow charts, steps with hazards
// and controls, prerequisite policies, checklists). "Lock as version N" freezes it with a reason for change. The
// organisation administrator reads the locked version and signs it off; it is then the plan in force. Old versions can be
// opened, printed, compared and restored (a restore becomes the next version). No staff acknowledgement; checklists are printed.
import { sb, D, $, esc, uid, today, fd, ft, toast, openModal, closeModal, confirmBox, rows, byId, fetchAll, niceError, ICON, signaturePad } from './core.js';
import { planHTML, checklistsHTML, flowSVG, openPrint, stepLabel } from './food-doc.js';

ICON.food = '<path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-2 0-3 2-3 5s1 4 3 4v9"/>';
const S = { loaded: false, loading: null, content: {}, dirty: {}, timers: {}, saving: 0, cmp: {}, logs: {}, open: {}, client: '', lastLog: {} };
const PCOLS = 'id,client_id,site_id,brand_id,title,template_key,status,locked_version,published_version,review_date,created_at,updated_at';
const TABS = [['details', 'Details and team'], ['products', 'Products'], ['flows', 'Flow charts'], ['haccp', 'Hazard analysis'], ['prereqs', 'Prerequisites'], ['checklists', 'Checklists'], ['versions', 'Versions']];
const HTYPES = ['Microbiological', 'Chemical', 'Physical', 'Allergen'];
let CTX = { admin: false, co: null };

// ---------- data ----------
export async function loadFood(force) {
  if (S.loaded && !force) return;
  if (S.loading && !force) return S.loading;
  S.loading = Promise.all([fetchAll('food_plans', PCOLS), fetchAll('food_plan_versions'), fetchAll('food_plan_signoffs'), fetchAll('food_templates').catch(() => [])])
    .then(([p, v, s, t]) => { Object.assign(D, { food_plans: p, food_plan_versions: v, food_plan_signoffs: s, food_templates: t }); S.loaded = true; S.at = Date.now(); })
    .catch((e) => toast(niceError(e), true)).finally(() => { S.loading = null; });
  return S.loading;
}
const reload = async () => { await loadFood(true); window.__render(); };
const plans = () => rows('food_plans').filter((p) => !CTX.co || p.client_id === CTX.co);
const versions = (pid) => rows('food_plan_versions').filter((v) => v.plan_id === pid).sort((a, b) => b.version - a.version);
const signoffs = (pid) => rows('food_plan_signoffs').filter((s) => s.plan_id === pid);
const signOf = (pid, ver) => signoffs(pid).find((s) => s.version === ver);
const verOf = (pid, ver) => versions(pid).find((v) => v.version === +ver);
const cName = (id) => byId('clients', id)?.name || 'Unknown organisation';
const site = (id) => byId('sites', id) || {};
const brandName = (id) => (id ? byId('org_units', id)?.name || '' : '');
// Where the plan applies: the site, and the brand when the plan is for one brand at a shared site
// A plan is for one site, or for a brand (every site linked to the brand, including sites added later)
const brandSites = (bid) => rows('site_brands').filter((x) => x.brand_id === bid).map((x) => site(x.site_id)).filter((x) => x.id && x.status !== 'Archived' && !x.archived_at).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
const where = (p) => (p.brand_id ? `${brandName(p.brand_id)} brand (${brandSites(p.brand_id).length} sites)` : site(p.site_id).name || '');
const placeText = (p) => (p.brand_id ? `All ${brandName(p.brand_id)} sites: ${brandSites(p.brand_id).map((x) => x.name).join(', ') || 'none linked yet'}` : site(p.site_id).name || '');
export const foodCounts = () => (S.loaded ? { awaiting: plans().filter((p) => p.locked_version > p.published_version && p.status !== 'Archived').length } : {});
const meta = (p, ver) => ({ org: brandName(p.brand_id) || cName(p.client_id), site: placeText(p), address: p.brand_id ? '' : site(p.site_id).address, version: ver, review: ver === 'Draft' ? p.review_date : verOf(p.id, ver)?.review_date,
  issued: ver === 'Draft' ? fd(today()) : fd(signOf(p.id, +ver)?.signed_at || verOf(p.id, ver)?.locked_at), versions: versions(p.id), signoffs: signoffs(p.id) });

// path helpers: "steps.3.hazards.0.controls.1.limit"
const getP = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, path, v) { const ks = path.split('.'); const last = ks.pop(); const t = ks.reduce((x, k) => (x[k] == null ? (x[k] = /^\d+$/.test(k) ? [] : {}) : x[k]), o); t[last] = v; }

async function loadContent(pid) {
  if (S.content[pid]) return S.content[pid];
  const { data, error } = await sb.from('food_plan_drafts').select('content').eq('plan_id', pid).maybeSingle();
  if (error) { toast(niceError(error), true); return null; }
  S.content[pid] = data?.content || {}; return S.content[pid];
}
function save(pid, section) {
  S.dirty[pid] = true; clearTimeout(S.timers[pid]); saveState();
  S.timers[pid] = setTimeout(() => flush(pid, section), 700);
}
async function flush(pid, section) {
  if (!S.dirty[pid]) return;
  S.dirty[pid] = false; S.saving++; saveState();
  const { error } = await sb.from('food_plan_drafts').update({ content: S.content[pid] }).eq('plan_id', pid);
  S.saving--; saveState();
  if (error) { toast(niceError(error), true); S.dirty[pid] = true; return; }
  const k = pid + ':' + section, now = Date.now();
  if (!S.lastLog[k] || now - S.lastLog[k] > 10 * 60 * 1000) { S.lastLog[k] = now; await sb.from('food_plan_log').insert({ plan_id: pid, user_id: window.__me?.id, user_name: window.__me?.full_name || window.__me?.email, what: 'Edited ' + section }); delete S.logs[pid]; }
}
export const foodFlush = () => Promise.all(Object.keys(S.timers).map((pid) => { clearTimeout(S.timers[pid]); return flush(pid, 'plan'); }));
function saveState() { const el = $('#fd-save'); if (el) el.textContent = S.saving ? 'Saving…' : Object.values(S.dirty).some(Boolean) ? 'Unsaved changes' : 'All changes saved'; }
window.addEventListener('beforeunload', (e) => { if (Object.values(S.dirty).some(Boolean) || S.saving) { e.preventDefault(); e.returnValue = ''; } });

// ---------- inputs (data-fp = plan id, data-p = path; data-l = list of lines; data-k = checkbox) ----------
const SECTION = { business: 'details', team: 'details', people: 'details', consumers: 'details', verification: 'details', products: 'products', flows: 'flow charts', steps: 'hazard analysis', policies: 'prerequisites', time_separation: 'prerequisites', shelf_life: 'prerequisites', colours: 'prerequisites', checklists: 'checklists' };
function onInput(ev) {
  const el = ev.target; if (!el.dataset || !el.dataset.fp) return;
  const isText = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'date'].includes(el.type));
  if ((ev.type === 'input') !== isText) return;
  const pid = el.dataset.fp, c = S.content[pid]; if (!c) return;
  if (el.dataset.p === '_review') { sb.from('food_plans').update({ review_date: el.value || null }).eq('id', pid).then(({ error }) => { if (error) toast(niceError(error), true); else { const p = byId('food_plans', pid); if (p) p.review_date = el.value || null; } }); return; }
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.l != null) v = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
  if (el.dataset.n != null) v = el.value === '' ? null : el.value;
  setP(c, el.dataset.p, v);
  save(pid, SECTION[el.dataset.p.split('.')[0]] || 'plan');
  if (el.dataset.rr != null) window.__render();
}
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);

// ---------- small view helpers ----------
const inp = (pid, path, v, label, ph = '', extra = '') => `<label${extra}>${label}<input data-fp="${pid}" data-p="${path}" value="${esc(v)}" placeholder="${esc(ph)}"></label>`;
const ta = (pid, path, v, label, rowsN = 3, extra = '') => `<label${extra}>${label}<textarea rows="${rowsN}" data-fp="${pid}" data-p="${path}">${esc(v)}</textarea></label>`;
const lines = (pid, path, arr, label, rowsN = 4, extra = '') => `<label${extra}>${label} <span class="muted" style="font-weight:400">(one per line)</span><textarea rows="${rowsN}" data-fp="${pid}" data-p="${path}" data-l>${esc((arr || []).join('\n'))}</textarea></label>`;
const cell = (pid, path, v, ph = '') => `<input data-fp="${pid}" data-p="${path}" value="${esc(v)}" placeholder="${esc(ph)}">`;
const rm = (pid, path, i, what) => `<button class="btn sm ghost" data-act="fdDel" data-id="${pid}" data-p="${path}" data-i="${i}" aria-label="Remove ${esc(what)}" title="Remove">✕</button>`;
const mv = (pid, path, i, dir) => `<button class="btn sm ghost" data-act="fdMove" data-id="${pid}" data-p="${path}" data-i="${i}" data-d="${dir}" title="Move ${dir < 0 ? 'up' : 'down'}">${dir < 0 ? '↑' : '↓'}</button>`;
const add = (pid, path, label, kind = '') => `<button class="btn sm" data-act="fdAdd" data-id="${pid}" data-p="${path}" data-k="${kind}">+ ${label}</button>`;
const statusTag = (p) => p.status === 'Archived' ? '<span class="tag">Archived</span>' : p.published_version ? `<span class="tag ok">In force: v${p.published_version}</span>` : '<span class="tag warn">Not in force yet</span>';
const awaitTag = (p) => (p.locked_version > p.published_version && p.status !== 'Archived' ? `<span class="tag warn">v${p.locked_version} awaiting sign-off</span>` : '');
const empty = (h, p, btn = '') => `<div class="empty"><h3>${h}</h3><p class="muted">${p}</p>${btn}</div>`;

// ---------- views ----------
// ctx: { admin: Safetybiz (builds plans), co: organisation id when the organisation administrator (or "Open as company") is viewing }
export function fdView(r, ctx) {
  CTX = ctx;
  if (!S.loaded) { loadFood().then(() => window.__render()); return '<div class="page"><p class="muted">Loading food safety plans…</p></div>'; }
  if (Date.now() - (S.at || 0) > 60000 && !S.loading) loadFood(true).then(() => window.__render()); // keep versions and sign-offs fresh
  const [, id, tab] = r;
  if (!id) return vList();
  const p = byId('food_plans', id); if (!p || (CTX.co && p.client_id !== CTX.co)) return `<div class="page">${empty('Plan not found', 'It may have been removed, or you do not have access.')}</div>`;
  return CTX.admin ? vEditor(p, tab) : vClientPlan(p, tab);
}

function vList() {
  let list = plans();
  if (CTX.admin && S.client) list = list.filter((p) => p.client_id === S.client);
  list = list.slice().sort((a, b) => cName(a.client_id).localeCompare(cName(b.client_id)) || (site(a.site_id).name || '').localeCompare(site(b.site_id).name || ''));
  const orgs = [...new Set(plans().map((p) => p.client_id))].sort((a, b) => cName(a).localeCompare(cName(b)));
  const intro = CTX.admin ? 'Food safety management systems and HACCP plans. Only Safetybiz builds and edits plans; the organisation administrator signs off each version, which then becomes the plan in force.'
    : 'Your food safety management system and HACCP plans, prepared by Safetybiz. When a new version is ready, read it and sign it off: it then becomes the plan in force for that site.';
  return `<div class="page"><div class="sect"><div><h2>Food safety plans</h2><p class="hint">${intro}</p></div><div class="row">
  ${CTX.admin && orgs.length > 1 ? `<select data-act-sel="fdClient" onchange="window.__fdClient(this.value)"><option value="">All organisations</option>${orgs.map((c) => `<option value="${c}"${c === S.client ? ' selected' : ''}>${esc(cName(c))}</option>`).join('')}</select>` : ''}
  ${CTX.admin ? '<button class="btn pri" data-act="fdNew">+ New food safety plan</button>' : ''}</div></div>
  ${list.length ? `<div class="panel" style="padding:0"><div class="tw"><table class="stack"><thead><tr>${CTX.co ? '' : '<th>Organisation</th>'}<th>Covers</th><th>Plan</th><th>Status</th><th>Review due</th><th>Updated</th></tr></thead><tbody>
  ${list.map((p) => `<tr data-go="food/${p.id}" style="cursor:pointer">${CTX.co ? '' : `<td>${esc(cName(p.client_id))}</td>`}<td><b>${esc(where(p) || '—')}</b></td><td><a href="#/food/${p.id}">${esc(p.title)}</a></td><td>${statusTag(p)} ${awaitTag(p)}</td><td>${p.review_date ? fd(p.review_date) : '—'}</td><td>${fd(p.updated_at)}</td></tr>`).join('')}</tbody></table></div></div>`
    : empty(CTX.admin ? 'No food safety plans yet' : 'No food safety plan yet', CTX.admin ? 'Create a plan for a site from a template, build it, then lock a version for the organisation administrator to sign off.' : 'Safetybiz will prepare your plan and let you know when it is ready to sign off.', CTX.admin ? '<button class="btn pri" data-act="fdNew">+ New food safety plan</button>' : '')}</div>`;
}
window.__fdClient = (v) => { S.client = v; window.__render(); };

function newModal() {
  const ss = rows('sites').filter((s) => s.status !== 'Archived' && !s.archived_at).sort((a, b) => cName(a.client_id).localeCompare(cName(b.client_id)) || a.name.localeCompare(b.name));
  const ts = rows('food_templates').filter((t) => t.active);
  const withSite = new Set(ss.map((s) => s.client_id));
  const brands = rows('org_units').filter((u) => u.kind === 'brand' && !u.archived_at).sort((a, b) => cName(a.client_id).localeCompare(cName(b.client_id)) || a.name.localeCompare(b.name));
  const noSite = rows('clients').filter((c) => !withSite.has(c.id) && !c.archived_at).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  if (!ts.length) return toast('No food safety templates are loaded yet (run data-022-food-templates.sql)', true);
  openModal(`<h3>New food safety plan</h3><p class="hint">The plan starts from a template. Everything in it can be changed.</p>
  <label>Plan covers<select id="fd-site"><option value="">Choose a brand or a site…</option>
  ${brands.length ? `<optgroup label="Brand (covers all its sites)">${brands.map((b) => `<option value="b|${b.id}">${esc(cName(b.client_id))} — ${esc(b.name)} (${brandSites(b.id).length} sites)</option>`).join('')}</optgroup>` : ''}
  <optgroup label="One site">${ss.map((s) => `<option value="s|${s.id}">${esc(cName(s.client_id))} — ${esc(s.name)}</option>`).join('')}</optgroup>${noSite.map((c) => `<option disabled>${esc(c.name)} — add a site first</option>`).join('')}</select></label>
  ${noSite.length ? `<p class="hint">A plan covers one site, or a brand and every site under it. Organisations with no site yet are greyed out: open the organisation and add its site first.</p>` : ''}
  <label style="margin-top:10px">Template<select id="fd-tpl">${ts.map((t) => `<option value="${t.key}">${esc(t.name)}</option>`).join('')}</select></label>
  <label style="margin-top:10px">Plan title<input id="fd-title" value="Food safety management system and HACCP plan"></label>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="fdCreate">Create plan</button></div>`);
}
async function createPlan() {
  const [kind, ref] = ($('#fd-site').value || '|').split('|'), key = $('#fd-tpl').value, title = $('#fd-title').value.trim() || 'Food safety management system and HACCP plan';
  if (!ref) return toast('Choose a brand or a site', true);
  const sid = kind === 's' ? ref : null, bid = kind === 'b' ? ref : null;
  const s = sid ? byId('sites', sid) : { client_id: byId('org_units', bid).client_id, name: placeText({ brand_id: bid }), address: '' }, t = rows('food_templates').find((x) => x.key === key), lib = JSON.parse(JSON.stringify(t.content));
  const content = {
    ...lib, template: key, depth_label: t.name,
    business: { name: brandName(bid) || byId('clients', s.client_id)?.name || '', site: sid ? s.name : '', address: s.address || '', scope: '', excluded: '', intended_use: 'Food is intended to be eaten on the premises, or within an hour of collection or delivery.' },
    team: [{ name: '', quals: '', role: 'Team leader', position: 'Food safety consultant, Safetybiz' }, { name: '', quals: '', role: 'Team member', position: 'Head chef' }, { name: '', quals: '', role: 'Team member', position: 'Manager / owner' }],
    people: [], time_separation: [], verification: { safetybiz: '' },
    consumers: [['General public', 'Yes'], ['Young children', ''], ['Pregnant women', ''], ['Older people', ''], ['People who are unwell or have weakened immunity', ''], ['People with food allergies', 'Allergen information available on request; see allergen control']].map(([group, answer]) => ({ group, answer })),
    products: (lib.flows || []).map((f) => ({ name: '', flow: f.code, examples: f.examples })),
    policies: (lib.policies || []).map((p) => ({ ...p, on: true })), checklists: (lib.checklists || []).map((k) => ({ ...k, on: true })),
  };
  const data = { id: uid() };
  const r1 = await sb.from('food_plans').insert({ id: data.id, client_id: s.client_id, site_id: sid, brand_id: bid, title, template_key: key });
  if (r1.error) return toast(niceError(r1.error), true);
  const r2 = await sb.from('food_plan_drafts').insert({ plan_id: data.id, content });
  if (r2.error) { await sb.from('food_plans').delete().eq('id', data.id); return toast(niceError(r2.error), true); }
  await sb.from('food_plan_log').insert({ plan_id: data.id, user_id: window.__me?.id, user_name: window.__me?.full_name || window.__me?.email, what: 'Created from the ' + t.name + ' template' });
  closeModal(); S.content[data.id] = content; await loadFood(true); location.hash = '#/food/' + data.id;
}

// ---------- Safetybiz editor ----------
function vEditor(p, tab) {
  tab = TABS.some(([k]) => k === tab) ? tab : 'details';
  const c = S.content[p.id];
  if (!c) { loadContent(p.id).then(() => window.__render()); return '<div class="page"><p class="muted">Opening the plan…</p></div>'; }
  const pid = p.id, steps = c.steps || [];
  const counts = { flows: (c.flows || []).length, haccp: steps.filter((s) => s.ccp).length + ' CCP', prereqs: (c.policies || []).filter((x) => x.on !== false).length, checklists: (c.checklists || []).filter((x) => x.on !== false).length, versions: p.locked_version || null };
  const body = { details: tDetails, products: tProducts, flows: tFlows, haccp: tHaccp, prereqs: tPrereqs, checklists: tChecklists, versions: tVersions }[tab](p, c);
  const restored = c._restored_from ? `<div class="pwbar" style="margin:0 0 14px"><span>The working copy was restored from <b>version ${c._restored_from}</b>. Lock it to make it the next version.</span></div>` : '';
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/food">← Food safety plans</a><div class="row sp"><span class="muted" id="fd-save" style="font-size:13px">All changes saved</span>
  <button class="btn sm" data-act="fdPrint" data-id="${pid}" data-v="Draft">Preview plan</button><button class="btn sm" data-act="fdPrintCk" data-id="${pid}" data-v="Draft">Preview checklists</button>
  ${p.status === 'Archived' ? '' : `<button class="btn sm pri" data-act="fdLock" data-id="${pid}">Lock as version ${p.locked_version + 1}</button>`}</div></div>
  <h2>${esc(p.title)}</h2><div class="meta"><span>${esc(cName(p.client_id))} · ${esc(where(p))}</span>${statusTag(p)}${awaitTag(p)}<span>Working copy (only Safetybiz sees it)</span></div>
  <nav class="tabs">${TABS.map(([k, l]) => `<a href="#/food/${pid}/${k}" class="${tab === k ? 'on' : ''}">${l}${counts[k] ? `<span class="n">${counts[k]}</span>` : ''}</a>`).join('')}</nav></div><div class="page">${restored}${body}</div>`;
}

function tDetails(p, c) {
  const pid = p.id, b = c.business || {};
  return `<div class="panel"><h3>Business</h3><div class="g2" style="margin-top:10px">${inp(pid, 'business.name', b.name, 'Business name')}${inp(pid, 'business.site', b.site, 'Site name')}
  ${inp(pid, 'business.address', b.address, 'Site address', '', ' class="full"')}
  ${inp(pid, 'business.scope', b.scope, 'Scope: also covers', 'e.g. delivery and takeaway, outside catering', ' class="full"')}${inp(pid, 'business.excluded', b.excluded, 'Not covered', 'e.g. pre-packed drinks')}
  <label>Next review due<input type="date" data-fp="${pid}" data-p="_review" value="${esc(p.review_date || '')}"></label>
  ${ta(pid, 'business.intended_use', b.intended_use, 'Intended use', 2, ' class="full"')}
  ${inp(pid, 'verification.safetybiz', c.verification?.safetybiz, 'Safetybiz verification visits', 'e.g. every 6 months', ' class="full"')}</div></div>
  <div class="panel"><div class="sect"><div><h3>HACCP team</h3><p class="hint">Safetybiz leads the team. Include qualifications: an EHO will look for them.</p></div>${add(pid, 'team', 'Team member', 'team')}</div>
  <div class="tw"><table class="svreg"><thead><tr><th>Name</th><th>Qualifications</th><th>Role</th><th>Position</th><th></th></tr></thead><tbody>
  ${(c.team || []).map((t, i) => `<tr><td>${cell(pid, `team.${i}.name`, t.name, 'Name')}</td><td>${cell(pid, `team.${i}.quals`, t.quals, 'e.g. HACCP Level 3')}</td><td>${cell(pid, `team.${i}.role`, t.role)}</td><td>${cell(pid, `team.${i}.position`, t.position)}</td><td>${rm(pid, 'team', i, 'team member')}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="panel"><div class="sect"><div><h3>Day-to-day responsibility</h3><p class="hint">Who runs the plan at the site (printed in section 3; left blank rows are for signatures).</p></div>${add(pid, 'people', 'Person', 'person')}</div>
  ${(c.people || []).length ? `<div class="tw"><table class="svreg"><thead><tr><th>Name</th><th>Job title</th><th>Responsible for</th><th></th></tr></thead><tbody>${c.people.map((x, i) => `<tr><td>${cell(pid, `people.${i}.name`, x.name)}</td><td>${cell(pid, `people.${i}.job`, x.job)}</td><td>${cell(pid, `people.${i}.resp`, x.resp, 'e.g. CCP checks, deliveries')}</td><td>${rm(pid, 'people', i, 'person')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Nobody added yet.</p>'}</div>
  <div class="panel"><div class="sect"><div><h3>Who eats the food</h3><p class="hint">Vulnerable groups change the controls (for example pasteurised egg for older people).</p></div>${add(pid, 'consumers', 'Group', 'consumer')}</div>
  <div class="tw"><table class="svreg"><thead><tr><th>Consumer group</th><th>Served / suitable?</th><th></th></tr></thead><tbody>${(c.consumers || []).map((x, i) => `<tr><td>${cell(pid, `consumers.${i}.group`, x.group)}</td><td>${cell(pid, `consumers.${i}.answer`, x.answer, 'Yes / No / notes')}</td><td>${rm(pid, 'consumers', i, 'group')}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function tProducts(p, c) {
  const pid = p.id, fl = c.flows || [];
  return `<div class="panel"><div class="sect"><div><h3>Products and menu groups</h3><p class="hint">Each product group follows one flow chart. A brunch café might use all five standard flows; a central kitchen adds its own product flows.</p></div>${add(pid, 'products', 'Product group', 'product')}</div>
  <div class="tw"><table class="svreg"><thead><tr><th>Product group</th><th>Flow chart</th><th>Examples</th><th></th></tr></thead><tbody>
  ${(c.products || []).map((x, i) => `<tr><td>${cell(pid, `products.${i}.name`, x.name, 'e.g. Curries')}</td><td><select data-fp="${pid}" data-p="products.${i}.flow"><option value="">—</option>${fl.map((f) => `<option value="${esc(f.code)}"${f.code === x.flow ? ' selected' : ''}>${esc(f.code)}: ${esc(f.name)}</option>`).join('')}</select></td><td>${cell(pid, `products.${i}.examples`, x.examples)}</td><td>${rm(pid, 'products', i, 'product group')}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function tFlows(p, c) {
  const pid = p.id, codes = (c.steps || []).map((s) => s.code);
  const opts = (v) => codes.concat(codes.map((x) => x + '*')).map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x.replace(/\*$/, ''))}. ${esc(stepLabel(c, x))}</option>`).join('');
  return `<p class="hint" style="margin-top:0">Flow charts are drawn from the steps you link. Step numbers come from the <a href="#/food/${pid}/haccp">hazard analysis</a> and are the same on every chart. A step marked * is a repeat of that step later in the flow (for example chilled storage after cooling). CCPs show in red.</p>
  ${(c.flows || []).map((f, i) => `<div class="panel"><div class="sect"><h3>${esc(f.code)}: ${esc(f.name)}</h3><div class="row">${mv(pid, 'flows', i, -1)}${mv(pid, 'flows', i, 1)}${rm(pid, 'flows', i, 'flow chart')}</div></div>
  <div class="g2">${inp(pid, `flows.${i}.code`, f.code, 'Code')}${inp(pid, `flows.${i}.name`, f.name, 'Name')}${inp(pid, `flows.${i}.examples`, f.examples, 'Examples', '', ' class="full"')}
  ${inp(pid, `flows.${i}.checked_by`, f.checked_by, 'Checked on site by')}<label>Date checked<input type="date" data-fp="${pid}" data-p="flows.${i}.checked_on" value="${esc(f.checked_on || '')}"></label></div>
  <div class="g2" style="margin-top:14px;align-items:start"><div><b>Links (from → to)</b><div class="tw" style="margin-top:6px"><table class="svreg"><tbody>
  ${(f.edges || []).map((ed, j) => `<tr><td><select data-fp="${pid}" data-p="flows.${i}.edges.${j}.0" data-rr>${opts(ed[0])}</select></td><td>→</td><td><select data-fp="${pid}" data-p="flows.${i}.edges.${j}.1" data-rr>${opts(ed[1])}</select></td><td>${rm(pid, `flows.${i}.edges`, j, 'link')}</td></tr>`).join('')}</tbody></table></div>
  <div class="row" style="margin-top:8px">${add(pid, `flows.${i}.edges`, 'Link', 'edge')}</div></div>
  <div style="border:1px solid var(--line);border-radius:10px;padding:10px;background:#fff">${flowSVG(c, f, { maxh: '560px' })}</div></div></div>`).join('')}
  <div class="row" style="margin-top:14px">${add(pid, 'flows', 'Flow chart', 'flow')}</div>`;
}

function tHaccp(p, c) {
  const pid = p.id, recs = (c.checklists || []).map((k) => k.name);
  const QS = ['Is there a control measure for this hazard here?', 'Is this step designed to remove the hazard or reduce it to a safe level?', 'Could the hazard increase to an unsafe level here?', 'Will a later step remove it or reduce it to a safe level?'];
  return `<datalist id="fd-recs">${recs.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
  <p class="hint" style="margin-top:0">Each step lists its hazards; each hazard its control measures, and each control its limit, monitoring, corrective actions and record. Tick CCP for steps where control is essential (use the four questions). The summary of CCPs in the plan uses the first control of each CCP step.</p>
  ${(c.steps || []).map((s, i) => { const open = S.open[pid + ':' + i]; const nh = (s.hazards || []).length;
    return `<div class="panel" style="padding:12px 16px"><div class="row" style="flex-wrap:nowrap"><button class="btn sm ghost" data-act="fdTog" data-k="${pid}:${i}" style="min-width:36px">${open ? '▾' : '▸'}</button>
    <b style="flex:1">${esc(s.code)}. ${esc(s.name)} ${s.ccp ? '<span class="tag bad">CCP</span>' : ''} <span class="muted" style="font-weight:400">${nh} hazard${nh === 1 ? '' : 's'}</span></b>${mv(pid, 'steps', i, -1)}${mv(pid, 'steps', i, 1)}${rm(pid, 'steps', i, 'step')}</div>
    ${open ? `<div class="g2" style="margin-top:12px">${inp(pid, `steps.${i}.code`, s.code, 'Step number')}${inp(pid, `steps.${i}.name`, s.name, 'Step name')}
    <label class="chk full"><input type="checkbox" data-fp="${pid}" data-p="steps.${i}.ccp" data-rr${s.ccp ? ' checked' : ''}> This step is a critical control point (CCP)</label>
    <div class="full"><b style="font-size:13.5px">CCP questions</b><div class="g2" style="margin-top:6px">${QS.map((q, k) => `<label style="font-size:13.5px">Q${k + 1}. ${q}<select data-fp="${pid}" data-p="steps.${i}.decision.q${k + 1}">${['', 'Yes', 'No', 'N/A'].map((x) => `<option${(s.decision || {})['q' + (k + 1)] === x ? ' selected' : ''}>${x}</option>`).join('')}</select></label>`).join('')}</div></div></div>
    ${(s.hazards || []).map((h, j) => `<div style="border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:12px;background:#fbfcfc"><div class="row"><b>Hazard ${j + 1}</b><div class="row sp">${rm(pid, `steps.${i}.hazards`, j, 'hazard')}</div></div>
      <div class="g2" style="margin-top:8px"><label>Type<input data-fp="${pid}" data-p="steps.${i}.hazards.${j}.type" value="${esc(h.type)}" list="fd-htypes" placeholder="${HTYPES.join(', ')}"></label>${ta(pid, `steps.${i}.hazards.${j}.hazard`, h.hazard, 'Hazard', 2)}</div>
      ${(h.controls || []).map((k, m) => `<div style="border-left:3px solid var(--or);padding:4px 0 4px 12px;margin-top:12px"><div class="row"><b style="font-size:13.5px">Control ${m + 1}</b><div class="row sp">${rm(pid, `steps.${i}.hazards.${j}.controls`, m, 'control')}</div></div>
        <div class="g2" style="margin-top:6px">${ta(pid, `steps.${i}.hazards.${j}.controls.${m}.control`, k.control, 'Control measure', 2, ' class="full"')}
        ${ta(pid, `steps.${i}.hazards.${j}.controls.${m}.limit`, k.limit, 'Critical limit (temperature, time, pH, weight, presence or absence)', 2)}${ta(pid, `steps.${i}.hazards.${j}.controls.${m}.target`, k.target, 'Target (inside the limit)', 2)}
        ${ta(pid, `steps.${i}.hazards.${j}.controls.${m}.monitoring`, k.monitoring, 'Monitoring: what and how', 2)}${inp(pid, `steps.${i}.hazards.${j}.controls.${m}.frequency`, k.frequency, 'How often and who')}
        ${lines(pid, `steps.${i}.hazards.${j}.controls.${m}.corrective`, k.corrective, 'Corrective actions, in order', 4, ' class="full"')}
        <label class="full">Record<input data-fp="${pid}" data-p="steps.${i}.hazards.${j}.controls.${m}.record" value="${esc(k.record)}" list="fd-recs"></label></div></div>`).join('')}
      <div class="row" style="margin-top:10px">${add(pid, `steps.${i}.hazards.${j}.controls`, 'Control', 'control')}</div></div>`).join('')}
    <div class="row" style="margin-top:12px">${add(pid, `steps.${i}.hazards`, 'Hazard', 'hazard')}</div>` : ''}</div>`; }).join('')}
  <datalist id="fd-htypes">${HTYPES.map((x) => `<option value="${x}">`).join('')}<option value="Microbiological, Allergen"><option value="Physical, Chemical"><option value="Microbiological, Chemical, Physical, Allergen"></datalist>
  <div class="row" style="margin-top:14px">${add(pid, 'steps', 'Step', 'step')}<button class="btn sm ghost" data-act="fdOpenAll" data-id="${pid}">Open all</button><button class="btn sm ghost" data-act="fdCloseAll" data-id="${pid}">Close all</button></div>`;
}

function tPrereqs(p, c) {
  const pid = p.id;
  const tbl2 = (path, arr, h1, h2) => `<div class="tw"><table class="svreg"><thead><tr><th>${h1}</th><th>${h2}</th><th></th></tr></thead><tbody>${(arr || []).map((r, i) => `<tr><td>${cell(pid, `${path}.${i}.0`, r[0])}</td><td>${cell(pid, `${path}.${i}.1`, r[1])}</td><td>${rm(pid, path, i, 'row')}</td></tr>`).join('')}</tbody></table></div><div class="row" style="margin-top:8px">${add(pid, path, 'Row', 'pair')}</div>`;
  return `<p class="hint" style="margin-top:0">Good hygiene practices that support the plan. Untick a policy to leave it out of this plan; add your own for anything special (pickling, vacuum packing, sous vide, metal detection).</p>
  ${(c.policies || []).map((x, i) => { const open = S.open[pid + ':pol' + i];
    return `<div class="panel" style="padding:12px 16px"><div class="row" style="flex-wrap:nowrap"><button class="btn sm ghost" data-act="fdTog" data-k="${pid}:pol${i}" style="min-width:36px">${open ? '▾' : '▸'}</button>
    <label class="chk" style="flex:1;margin:0"><input type="checkbox" data-fp="${pid}" data-p="policies.${i}.on" data-rr${x.on !== false ? ' checked' : ''}> <b style="${x.on === false ? 'color:var(--mute);text-decoration:line-through' : ''}">${esc(x.title || 'Untitled policy')}</b></label>${mv(pid, 'policies', i, -1)}${mv(pid, 'policies', i, 1)}${rm(pid, 'policies', i, 'policy')}</div>
    ${open ? `<div class="g2" style="margin-top:12px">${inp(pid, `policies.${i}.title`, x.title, 'Title', '', ' class="full"')}${ta(pid, `policies.${i}.purpose`, x.purpose, 'Purpose', 2, ' class="full"')}
    ${inp(pid, `policies.${i}.responsibility`, x.responsibility, 'Responsible')}${inp(pid, `policies.${i}.frequency`, x.frequency, 'How often')}
    ${lines(pid, `policies.${i}.procedure`, x.procedure, 'Procedure', 7, ' class="full"')}${lines(pid, `policies.${i}.records`, x.records, 'Records', 2, ' class="full"')}</div>` : ''}</div>`; }).join('')}
  <div class="row" style="margin-top:14px">${add(pid, 'policies', 'Policy', 'policy')}</div>
  <div class="panel"><div class="sect"><div><h3>Time separation</h3><p class="hint">Only if raw and ready-to-eat food share an area. Printed under the cross-contamination policy.</p></div>${add(pid, 'time_separation', 'Area', 'tsep')}</div>
  ${(c.time_separation || []).length ? `<div class="tw"><table class="svreg"><thead><tr><th>Area of kitchen</th><th>Raw food times</th><th>Ready-to-eat times</th><th>Cleaning in between</th><th></th></tr></thead><tbody>${c.time_separation.map((r, i) => `<tr><td>${cell(pid, `time_separation.${i}.area`, r.area)}</td><td>${cell(pid, `time_separation.${i}.raw`, r.raw, 'e.g. 8:00–10:00')}</td><td>${cell(pid, `time_separation.${i}.rte`, r.rte)}</td><td>${cell(pid, `time_separation.${i}.clean`, r.clean, 'Two-stage clean')}</td><td>${rm(pid, 'time_separation', i, 'area')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Not used.</p>'}</div>
  <div class="g2"><div class="panel"><h3>Shelf-life table</h3>${tbl2('shelf_life', c.shelf_life, 'Food', 'Use within')}</div><div class="panel"><h3>Colour coding</h3>${tbl2('colours', c.colours, 'Colour', 'Used for')}</div></div>`;
}

function tChecklists(p, c) {
  const pid = p.id;
  return `<div class="panel"><div class="sect"><div><h3>Checklists printed with this plan</h3><p class="hint">Untick any the site does not need (for example hot holding when nothing is held hot). The fridge sheet prints the limits from the plan.</p></div><button class="btn sm" data-act="fdPrintCk" data-id="${pid}" data-v="Draft">Preview checklists</button></div>
  <div class="tw"><table class="svreg"><thead><tr><th></th><th>No.</th><th>Checklist</th><th>How often</th></tr></thead><tbody>${(c.checklists || []).map((k, i) => `<tr><td class="ck"><input type="checkbox" data-fp="${pid}" data-p="checklists.${i}.on"${k.on !== false ? ' checked' : ''}></td><td>${esc(k.code)}</td><td>${cell(pid, `checklists.${i}.name`, k.name)}</td><td>${cell(pid, `checklists.${i}.period`, k.period)}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function verRows(p, admin) {
  return versions(p.id).map((v) => { const s = signOf(p.id, v.version), inForce = v.version === p.published_version;
    return `<tr><td><b>v${v.version}</b> ${inForce ? '<span class="tag ok">In force</span>' : ''}</td><td>${ft(v.locked_at)}<br><span class="muted">${esc(v.locked_by_name || 'Safetybiz')}</span></td><td>${esc(v.reason)}${v.restored_from ? `<br><span class="muted">Restored from v${v.restored_from}</span>` : ''}</td>
    <td>${s ? `${esc(s.full_name)}${s.job_title ? ', ' + esc(s.job_title) : ''}<br><span class="muted">${ft(s.signed_at)}</span>` : v.version > p.published_version ? '<span class="tag warn">Awaiting sign-off</span>' : '<span class="muted">Not signed (replaced)</span>'}</td>
    <td><div class="row" style="flex-wrap:nowrap"><button class="btn sm" data-act="fdPrint" data-id="${p.id}" data-v="${v.version}">Plan</button><button class="btn sm" data-act="fdPrintCk" data-id="${p.id}" data-v="${v.version}">Checklists</button>${admin ? `<button class="btn sm ghost" data-act="fdRestore" data-id="${p.id}" data-v="${v.version}">Restore</button>` : ''}</div></td></tr>`; }).join('');
}
function tVersions(p, c) {
  const pid = p.id, vs = versions(pid), cmp = S.cmp[pid] || { a: vs[0] ? String(vs[0].version) : '', b: 'W' };
  if (!S.logs[pid]) sb.from('food_plan_log').select('*').eq('plan_id', pid).order('at', { ascending: false }).limit(60).then(({ data }) => { S.logs[pid] = data || []; window.__render(); });
  const vopts = (v) => [['W', 'Working copy']].concat(vs.map((x) => [String(x.version), 'Version ' + x.version])).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
  return `<div class="panel"><div class="sect"><div><h3>Lock a new version</h3><p class="hint">Locking freezes the working copy exactly as it is now, as version ${p.locked_version + 1}. The organisation administrator then reads it and signs it off, and it becomes the plan in force. You can keep editing the working copy afterwards for the next version.</p></div></div>
  ${p.status === 'Archived' ? '<p class="muted">This plan is archived.</p>' : `<label>Reason for this version<input id="fd-why" placeholder="e.g. First issue; New menu: added hot holding; Annual review; EHO advice"></label><div class="row" style="margin-top:10px"><button class="btn pri" data-act="fdLockGo" data-id="${pid}">Lock as version ${p.locked_version + 1}</button></div>`}</div>
  <div class="panel"><h3>Version history</h3>${vs.length ? `<div class="tw" style="margin-top:10px"><table class="stack"><thead><tr><th>Version</th><th>Locked</th><th>Reason for change</th><th>Signed off</th><th></th></tr></thead><tbody>${verRows(p, true)}</tbody></table></div>` : '<p class="muted">No versions yet.</p>'}</div>
  ${vs.length ? `<div class="panel"><h3>Compare versions</h3><div class="row" style="margin-top:10px"><select id="fd-ca" onchange="window.__fdCmp('${pid}')">${vopts(cmp.a)}</select><span>with</span><select id="fd-cb" onchange="window.__fdCmp('${pid}')">${vopts(cmp.b)}</select></div>${compareHTML(p, c, cmp.a, cmp.b)}</div>` : ''}
  <div class="panel"><h3>Activity</h3>${S.logs[pid] ? (S.logs[pid].length ? `<table class="mini" style="margin-top:8px">${S.logs[pid].map((l) => `<tr><td style="white-space:nowrap">${ft(l.at)}</td><td>${esc(l.user_name || '')}</td><td>${esc(l.what)}</td></tr>`).join('')}</table>` : '<p class="muted">Nothing yet.</p>') : '<p class="muted">Loading…</p>'}</div>
  <div class="panel"><div class="sect" style="margin:0"><div><h3>Archive this plan</h3><p class="hint">For a site that has closed or a plan that has been replaced. Versions and sign-offs are kept.</p></div><button class="btn sm ${p.status === 'Archived' ? '' : 'dng'}" data-act="fdArchive" data-id="${pid}">${p.status === 'Archived' ? 'Bring back' : 'Archive'}</button></div></div>`;
}
window.__fdCmp = (pid) => { S.cmp[pid] = { a: $('#fd-ca').value, b: $('#fd-cb').value }; window.__render(); };

// ---------- compare two versions ----------
function flat(c, out = {}, path = '', label = '') {
  if (c == null) return out;
  if (Array.isArray(c) && c.every((x) => typeof x !== 'object' || x === null)) { out[path] = { label, v: c.join('\n') }; return out; }
  if (typeof c !== 'object') { out[path] = { label, v: String(c) }; return out; }
  Object.entries(c).forEach(([k, v]) => {
    if (k === '_restored_from' || k === 'template' || k === 'depth_label') return;
    const p = path ? path + '.' + k : k; let l = label;
    if (/^\d+$/.test(k)) { const n = +k + 1, base = path.split('.').pop();
      l += (base === 'steps' ? ` › Step ${v?.code || n} ${v?.name || ''}` : base === 'policies' ? ` › ${v?.title || 'Policy ' + n}` : base === 'flows' ? ` › Flow ${v?.code || n}` : base === 'hazards' ? ` › Hazard ${n}` : base === 'controls' ? ` › Control ${n}` : base === 'checklists' ? ` › ${v?.name || 'Checklist ' + n}` : ` › ${n}`); }
    else l += (l ? ' › ' : '') + ({ business: 'Business', team: 'HACCP team', people: 'Responsibilities', consumers: 'Consumers', products: 'Products', flows: 'Flow charts', steps: 'Hazard analysis', policies: 'Prerequisites', checklists: 'Checklists', shelf_life: 'Shelf life', colours: 'Colour coding', time_separation: 'Time separation', edges: 'links', ccp: 'CCP', on: 'included', laws: 'References', terms: 'Terms', ccp_questions: 'CCP questions', verification: 'Verification' }[k] || k);
    flat(v, out, p, l);
  });
  return out;
}
function compareHTML(p, c, a, b) {
  const get = (k) => (k === 'W' ? c : verOf(p.id, k)?.snapshot);
  const A = get(a), B = get(b); if (!A || !B) return '';
  if (a === b) return '<p class="muted" style="margin-top:10px">Pick two different versions.</p>';
  const fa = flat(A), fb = flat(B), keys = [...new Set(Object.keys(fa).concat(Object.keys(fb)))];
  const ch = keys.filter((k) => (fa[k]?.v ?? '') !== (fb[k]?.v ?? ''));
  const nm = (k) => (k === 'W' ? 'Working copy' : 'Version ' + k);
  if (!ch.length) return `<p class="muted" style="margin-top:10px">No differences between ${nm(a)} and ${nm(b)}.</p>`;
  const shown = ch.slice(0, 200);
  return `<p class="hint">${ch.length} change${ch.length === 1 ? '' : 's'} from ${nm(a)} to ${nm(b)}.</p><div class="tw" style="margin-top:8px"><table class="stack"><thead><tr><th>Where</th><th>${nm(a)}</th><th>${nm(b)}</th></tr></thead><tbody>
  ${shown.map((k) => `<tr><td style="font-size:13px">${esc((fa[k] || fb[k]).label)}</td><td style="white-space:pre-wrap;font-size:13px;background:#fdeeea">${esc(fa[k]?.v ?? '(not there)')}</td><td style="white-space:pre-wrap;font-size:13px;background:#eaf7f3">${esc(fb[k]?.v ?? '(removed)')}</td></tr>`).join('')}</tbody></table></div>${ch.length > shown.length ? `<p class="muted">Showing the first ${shown.length}.</p>` : ''}`;
}

// ---------- organisation administrator (and Safetybiz "Open as company") ----------
function vClientPlan(p) {
  const vs = versions(p.id), pending = p.locked_version > p.published_version && p.status !== 'Archived' ? verOf(p.id, p.locked_version) : null;
  const canSign = window.__me?.role === 'client_admin';
  const prev = pending && p.published_version ? `<p class="hint">Changes since version ${p.published_version}: <a href="#" data-act="fdCmpOpen" data-id="${p.id}" data-a="${p.published_version}" data-b="${pending.version}">show what changed</a></p>` : '';
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/food">← Food safety plans</a></div><h2>${esc(p.title)}</h2><div class="meta"><span>${esc(where(p))}</span>${statusTag(p)}${p.review_date ? `<span>Review due ${fd(p.review_date)}</span>` : ''}</div></div><div class="page">
  ${pending ? `<div class="panel" style="border-color:#ffd2b8"><div class="sect"><div><h3>Version ${pending.version} is ready for your sign-off</h3><p class="hint">Prepared by ${esc(pending.locked_by_name || 'Safetybiz')} on ${fd(pending.locked_at)}. Reason: ${esc(pending.reason)}</p>${prev}</div><button class="btn" data-act="fdPrint" data-id="${p.id}" data-v="${pending.version}">Read the plan</button></div>
    ${canSign ? `<div class="stmt">${esc(statement(p, pending.version))}</div><div class="g2"><label>Full name<input id="fd-sg-name" value="${esc(window.__me?.full_name || '')}" autocomplete="name"></label><label>Job title<input id="fd-sg-job" value="${esc(window.__me?.job_title || '')}"></label></div>
    <label style="margin-top:12px">Signature<canvas class="sigpad" id="fd-sg-pad" aria-label="Signature pad"></canvas></label><div class="row" style="margin-top:8px"><button class="btn sm" type="button" data-act="fdSgClear">Clear signature</button><label class="chk sp"><input type="checkbox" id="fd-sg-ok"> I have read this plan and sign it off</label></div>
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn pri" data-act="fdSign" data-id="${p.id}" data-v="${pending.version}">Sign off version ${pending.version}</button></div>`
    : '<p class="muted">The organisation administrator signs off each version.</p>'}</div>` : ''}
  ${p.published_version ? `<div class="panel"><div class="sect"><div><h3>Plan in force: version ${p.published_version}</h3><p class="hint">Signed off by ${esc(signOf(p.id, p.published_version)?.full_name || '')} on ${fd(signOf(p.id, p.published_version)?.signed_at)}. Print the plan for the kitchen file and the checklists for staff to fill in.</p></div>
    <div class="row"><button class="btn pri" data-act="fdPrint" data-id="${p.id}" data-v="${p.published_version}">Print plan</button><button class="btn" data-act="fdPrintCk" data-id="${p.id}" data-v="${p.published_version}">Print checklists</button></div></div></div>` : pending ? '' : '<div class="panel"><p class="muted">No version yet.</p></div>'}
  <div class="panel"><h3>All versions</h3><div class="tw" style="margin-top:10px"><table class="stack"><thead><tr><th>Version</th><th>Prepared</th><th>Reason for change</th><th>Signed off</th><th></th></tr></thead><tbody>${verRows(p, false)}</tbody></table></div></div>
  ${S.cmpOpen === p.id ? `<div class="panel" id="fd-cmp"><h3>What changed</h3>${compareHTML(p, {}, String(S.cmpA), String(S.cmpB))}</div>` : ''}</div>`;
}
const statement = (p, v) => `I confirm that I have read this food safety management system and HACCP plan (version ${v}) for ${where(p) || 'this site'}, that it describes how food is handled at this site, and that I accept responsibility for making sure it is followed.`;
export function fdMount() { const c = $('#fd-sg-pad'); if (c && !c.dataset.on) { c.dataset.on = '1'; window.__fdPad = signaturePad(c); } }

// ---------- actions ----------
const blank = {
  team: () => ({ name: '', quals: '', role: 'Team member', position: '' }), person: () => ({ name: '', job: '', resp: '' }), consumer: () => ({ group: '', answer: '' }),
  product: () => ({ name: '', flow: '', examples: '' }), edge: () => ['1', '2'], flow: (c) => ({ code: 'F' + ((c.flows || []).length + 1), name: 'New flow', examples: '', edges: [['1', '2']] }),
  hazard: () => ({ type: 'Microbiological', hazard: '', controls: [blank.control()] }), control: () => ({ control: '', limit: '', target: '', monitoring: '', frequency: '', corrective: [], record: '' }),
  step: (c) => ({ code: String((c.steps || []).length + 1), name: 'New step', ccp: false, hazards: [] }), policy: () => ({ title: 'New policy', purpose: '', responsibility: '', frequency: '', procedure: [], records: [], on: true }),
  tsep: () => ({ area: '', raw: '', rte: '', clean: '' }), pair: () => ['', ''],
};
export async function fdClick(d, btn) {
  const p = d.id && byId('food_plans', d.id), c = d.id && S.content[d.id];
  switch (d.act) {
    case 'fdNew': newModal(); return true;
    case 'fdCreate': btn.disabled = true; await createPlan(); btn.disabled = false; return true;
    case 'fdTog': S.open[d.k] = !S.open[d.k]; window.__render(); return true;
    case 'fdOpenAll': case 'fdCloseAll': (c.steps || []).forEach((_, i) => (S.open[d.id + ':' + i] = d.act === 'fdOpenAll')); window.__render(); return true;
    case 'fdAdd': { const arr = getP(c, d.p) || (setP(c, d.p, []), getP(c, d.p)); arr.push(blank[d.k](c)); if (d.k === 'step') S.open[d.id + ':' + (arr.length - 1)] = true; if (d.k === 'policy') S.open[d.id + ':pol' + (arr.length - 1)] = true; save(d.id, SECTION[d.p.split('.')[0]]); window.__render(); return true; }
    case 'fdDel': { const arr = getP(c, d.p), it = arr[+d.i];
      const big = d.p === 'steps' || d.p === 'flows' || /hazards$/.test(d.p) || d.p === 'policies';
      if (big && !(await confirmBox(`Remove this ${d.p === 'steps' ? 'step' : d.p === 'flows' ? 'flow chart' : d.p === 'policies' ? 'policy' : 'hazard'} from the working copy? Locked versions keep it.`, 'Remove'))) return true;
      if (d.p === 'steps' && (c.flows || []).some((f) => (f.edges || []).some((e) => e.some((x) => x.replace(/\*$/, '') === it.code)))) { toast(`Step ${it.code} is used in a flow chart: remove its links first`, true); return true; }
      arr.splice(+d.i, 1); save(d.id, SECTION[d.p.split('.')[0]]); window.__render(); return true; }
    case 'fdMove': { const arr = getP(c, d.p), i = +d.i, j = i + +d.d; if (j < 0 || j >= arr.length) return true; [arr[i], arr[j]] = [arr[j], arr[i]]; save(d.id, SECTION[d.p.split('.')[0]]); window.__render(); return true; }
    case 'fdLock': location.hash = `#/food/${d.id}/versions`; setTimeout(() => $('#fd-why')?.focus(), 50); return true;
    case 'fdLockGo': { const why = $('#fd-why').value.trim(); if (why.length < 3) { toast('Give the reason for this version', true); return true; }
      btn.disabled = true; await foodFlush(); const { data, error } = await sb.rpc('food_lock_version', { pid: d.id, why }); btn.disabled = false;
      if (error) { toast(niceError(error), true); return true; }
      delete c._restored_from; delete S.logs[d.id]; toast(`Locked as version ${data}. The organisation administrator can now sign it off.`); await reload(); return true; }
    case 'fdRestore': if (!(await confirmBox(`Replace the working copy with version ${d.v}? Unlocked changes in the working copy are lost. When you lock it, it becomes the next version.`, 'Restore'))) return true;
      { await foodFlush(); const { error } = await sb.rpc('food_restore_version', { pid: d.id, ver: +d.v }); if (error) { toast(niceError(error), true); return true; }
        delete S.content[d.id]; delete S.logs[d.id]; toast(`Working copy restored from version ${d.v}`); await reload(); location.hash = `#/food/${d.id}/details`; return true; }
    case 'fdArchive': { const to = p.status === 'Archived' ? (p.published_version ? 'Active' : 'Draft') : 'Archived';
      if (to === 'Archived' && !(await confirmBox('Archive this plan? It stays readable with all its versions and sign-offs.', 'Archive'))) return true;
      const { error } = await sb.from('food_plans').update({ status: to }).eq('id', d.id); if (error) toast(niceError(error), true); else { await sb.from('food_plan_log').insert({ plan_id: d.id, user_id: window.__me?.id, user_name: window.__me?.full_name || window.__me?.email, what: to === 'Archived' ? 'Archived' : 'Brought back from the archive' }); delete S.logs[d.id]; await reload(); } return true; }
    case 'fdPrint': case 'fdPrintCk': {
      let content; if (d.v === 'Draft') { await foodFlush(); content = S.content[d.id] || (await loadContent(d.id)); } else content = verOf(d.id, d.v)?.snapshot;
      if (!content) { toast('That version could not be opened', true); return true; }
      const html = (d.act === 'fdPrint' ? planHTML : checklistsHTML)(content, meta(p, d.v === 'Draft' ? 'Draft' : +d.v));
      if (!openPrint(html)) toast('Allow pop-ups for this site to print', true); return true; }
    case 'fdSgClear': window.__fdPad?.clear(); return true;
    case 'fdSign': { const name = $('#fd-sg-name').value.trim(), job = $('#fd-sg-job').value.trim();
      if (name.length < 2) { toast('Enter your full name', true); return true; }
      if (!window.__fdPad || window.__fdPad.isEmpty()) { toast('Please sign in the box', true); return true; }
      if (!$('#fd-sg-ok').checked) { toast('Tick the box to confirm you have read the plan', true); return true; }
      btn.disabled = true;
      const { error } = await sb.rpc('food_sign_version', { pid: d.id, ver: +d.v, p_name: name, p_job: job, p_signature: window.__fdPad.toDataURL(), p_statement: statement(p, d.v) });
      btn.disabled = false; if (error) { toast(niceError(error), true); return true; }
      toast(`Version ${d.v} signed off. It is now the plan in force.`); await reload(); return true; }
    case 'fdCmpOpen': S.cmpOpen = d.id; S.cmpA = d.a; S.cmpB = d.b; window.__render(); setTimeout(() => $('#fd-cmp')?.scrollIntoView({ behavior: 'smooth' }), 50); return true;
  }
  return false;
}

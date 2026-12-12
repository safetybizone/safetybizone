// Admin (your company) side.
import {
  sb, D, $, esc, uid, today, addDays, fd, ft, nowIso, band, chip, scoreOf, reduction, isOd, picker, ratingCard,
  CTYPES, CATS, PEOPLE, STATUSES, ASTAT, PRI, QS, auditScore, auditOutcome, ocol, toast, openModal, closeModal, confirmBox,
  fetchAll, rows, byId, ins, upd, del, queue, niceError, field, area, sel, shell, signFormHTML, mountPad, submitSignOff, onRerender, sendInvite, sendReset,
} from './core.js';
import { assessmentPDF, signOffsPDF, ctlScore, raScore, ctlLabel } from './pdf.js';
import { photoStrip } from './photos.js';
import { ccView, ccClick, ccTotals, ccAttention, raTotals, fhrsChip, fhrsLow, fhrsRefreshStale, isSuper } from './compliance.js';
import { svList, svView, svField, svClick, setSvQuery, FORMS } from './services.js';
import { blView, blInvoiceView, blClick, canBill, billingCounts, loadBilling } from './billing.js';
import { aiView, aiSummaryPanel } from './ai.js';
import { fdView, fdClick, foodCounts, loadFood } from './food.js';
import { libView, libCount, libLoad } from './library.js';
import { tplTabs, tplHead, tTplDetails, tVersions, tIssued, tTplSites, rtRequiredPanel, rtReviewView, rtTemplateView, rtSubsView, rtSubView, raTplBanner, raTplMeta, ctlSrc, raUnconfirmed, coshhBlock, coshhAddModal, raTplInfo, kindTag } from './ratpl.js';

const S = { me: null, asCo: null, sel: new Set(), ccClient: '', q: '', fClient: '', fStatus: '', af: 'open', draft: null, logs: {}, sigs: {}, hq: '', hcat: '', cq: '', so: {}, tq: '', tsec: '', hzOpen: {}, hzProb: false, msigs: {}, sf: null, showStruct: {}, showArch: {}, chPick: null, lePick: null };
let route = [];
// Company administrators (client_admin) use this same builder, limited by the database to their own company.
// A Safetybiz admin can "Open as company" (S.asCo): the builder then shows only that company, as its administrator sees it.
// Managers (B2) edit their own sites' risk assessments in the same screens, limited by the database to those sites.
const MGR = () => S.me.role === 'manager';
const CO = () => S.me.role === 'client_admin' || MGR() || !!S.asCo;
const SUPER = () => S.me.role === 'admin' && !!S.me.is_super && !S.asCo;
const myCo = () => S.asCo || S.me.client_id;
// Who may add, change and remove people (see the Permission master sheet): superadmins and company administrators.
// A Safetybiz administrator only adds a company's first company administrator.
const BILL = () => !S.asCo && canBill(S.me);
const PEOPLE_OK = () => SUPER() || S.me.role === 'client_admin';
const hasCoAdmin = (cid) => rows('portal_invites').some((i) => i.client_id === cid && i.role === 'client_admin');
// Topic library sectors a company can be in (General topics are always shown).
const SECTORS = () => [...new Set(rows('topic_library').map((t) => t.sector))].filter((x) => x && x !== 'General').sort();

// ---------- Companies House ----------
// Lookups go through the "companies-house" edge function, which holds the API key.
async function chCall(body) {
  const { data, error } = await sb.functions.invoke('companies-house', { body });
  if (error) throw new Error('Companies House lookup is not available right now');
  if (!data || !data.ok) throw new Error((data && data.error) || 'Companies House lookup failed');
  return data.data;
}
// Suggest topic library sectors from the company's SIC codes (UK SIC 2007).
const SIC_SECTOR = [[/^0[1-3]/, 'Farming and agriculture'], [/^(1\d|2\d|3[0-3])/, 'Manufacturing'], [/^3[89]/, 'Waste and recycling'], [/^4[1-3]/, 'Construction'],
  [/^4[57]/, 'Retail'], [/^(49|50|51|53)/, 'Transport and distribution'], [/^52/, 'Warehousing'], [/^55/, 'Hotels'], [/^56/, 'Restaurants, takeaways, pubs and catering'],
  [/^75/, 'Veterinary'], [/^8130/, 'Horticulture'], [/^(8510|8891)/, 'Childcare and nurseries'], [/^85/, 'Education'], [/^86/, 'Medical and dental'], [/^8[78]/, 'Care'],
  [/^93/, 'Sport, fitness and leisure'], [/^(6[4-9]|7[0-4]|82)/, 'Commercial']];
const sicSectors = (codes) => [...new Set((codes || []).map((c) => (SIC_SECTOR.find(([re]) => re.test(c)) || [])[1]).filter((x) => x && SECTORS().includes(x)))];
const CH_STATUS = { active: 'Active', dissolved: 'Dissolved', liquidation: 'In liquidation', receivership: 'In receivership', administration: 'In administration', 'voluntary-arrangement': 'Voluntary arrangement', 'converted-closed': 'Closed', 'insolvency-proceedings': 'Insolvency proceedings', registered: 'Registered', removed: 'Removed', closed: 'Closed', open: 'Open' };
const chTag = (st) => `<span class="tag ${st === 'active' ? 'ok' : 'bad'}">${esc(CH_STATUS[st] || st || 'Unknown')}</span>`;
const chLink = (n) => `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(n)}`;
const CH_TYPE = { ltd: 'Limited company', plc: 'Limited company', 'private-unlimited': 'Limited company', 'private-limited-guarant-nsc': 'Limited company', 'private-limited-guarant-nsc-limited-exemption': 'Limited company', llp: 'LLP', 'limited-partnership': 'Partnership', 'charitable-incorporated-organisation': 'Charity', 'scottish-charitable-incorporated-organisation': 'Charity' };
const ETYPES = ['Limited company', 'LLP', 'Sole trader', 'Partnership', 'Charity', 'Other'];
// A Companies House result as a legal entity row (directors are not kept).
const chEntity = (d) => ({ name: d.name, entity_type: CH_TYPE[d.type] || 'Other', company_number: d.number, company_status: d.status || null, company_type: d.type || null, incorporated_on: d.incorporated || null, registered_address: d.address || null, sic_codes: d.sic || [], source: 'companies_house', ch_checked_at: nowIso() });
const chSearchBox = (ctx) => `<div class="chfind"><div class="row" style="flex-wrap:nowrap"><input id="chq-${ctx}" data-chq="${ctx}" placeholder="Company name or number, e.g. ZK Group" autocomplete="off"><button class="btn" data-act="chSearch" data-ctx="${ctx}">Search</button></div><div id="chr-${ctx}"></div></div>`;
// One company's Companies House details (onboarding and the legal entity form).
const chCard = (d) => `<div class="chcard"><div class="row"><b>${esc(d.name)}</b>${chTag(d.status)}<a class="muted" href="${chLink(d.number)}" target="_blank" rel="noopener">Company ${esc(d.number)} ↗</a></div>
  <div class="g2" style="margin-top:8px"><div><span class="muted">Registered office</span><br>${esc(d.address || '—')}</div><div><span class="muted">Incorporated</span><br>${fd(d.incorporated)}</div>
  <div><span class="muted">Nature of business (SIC)</span><br>${(d.sic || []).map(esc).join(', ') || '—'}</div><div><span class="muted">Type</span><br>${esc(CH_TYPE[d.type] || d.type || '—')}</div></div></div>`;
document.addEventListener('keydown', (e) => { const q = e.target.dataset && e.target.dataset.chq; if (q && e.key === 'Enter') { e.preventDefault(); document.querySelector(`[data-act=chSearch][data-ctx="${q}"]`)?.click(); } });
async function chSearch(ctx, btn) {
  const q = ($(`#chq-${ctx}`)?.value || '').trim(), out = $(`#chr-${ctx}`); if (!out) return;
  if (q.length < 2) return toast('Type the company name or number', true);
  btn.disabled = true; out.innerHTML = '<p class="muted" style="margin:8px 0 0">Searching Companies House…</p>';
  try {
    const list = await chCall({ action: 'search', q });
    out.innerHTML = list.length ? `<div class="pick" style="margin-top:8px;max-height:260px">${list.map((x) => `<button class="opt chopt" data-act="chPick" data-ctx="${ctx}" data-n="${esc(x.number)}"><span style="flex:1;text-align:left"><b>${esc(x.name)}</b> ${chTag(x.status)}<br><span class="muted">${esc(x.number)} · ${esc(x.address)}${x.incorporated ? ' · incorporated ' + fd(x.incorporated) : ''}</span></span></button>`).join('')}</div>`
      : '<p class="muted" style="margin:8px 0 0">No companies found. Try the registered name or the 8-character company number.</p>';
  } catch (e) { out.innerHTML = `<p class="od-t" style="margin:8px 0 0">${esc(e.message)}</p>`; }
  btn.disabled = false;
}
// ctx 'ob' = onboarding; 'le' = the legal entity form (S.lePick holds the result until Save).
async function chPick(ctx, num, btn) {
  const out = $(`#chr-${ctx}`); btn.disabled = true;
  try {
    const d = await chCall({ action: 'get', number: num }); if (!d) { btn.disabled = false; return toast('Company not found', true); }
    if (ctx === 'ob') {
      const other = rows('legal_entities').find((e) => e.company_number === d.number);
      if (other) toast(`Note: ${cName(other.client_id)} already uses company ${d.number}`, true);
      S.chPick = d;
      if (!$('#ob-name').value.trim()) $('#ob-name').value = d.name;
      const sug = sicSectors(d.sic); document.querySelectorAll('#ob-sec input').forEach((i) => { if (sug.includes(i.value)) i.checked = true; });
      $('#ob-et').value = '';
      out.innerHTML = chCard(d) + `<p class="hint">Saved as the organisation's legal entity${sug.length ? `; sectors suggested from the SIC codes: <b>${sug.map(esc).join(', ')}</b>` : ''}.</p>`;
    } else {
      const cid = $('#le-c').value, dupe = rows('legal_entities').find((e) => e.client_id === cid && e.company_number === d.number && e.id !== $('#le-id').value);
      if (dupe) { btn.disabled = false; return toast(`This organisation already has ${dupe.name} (company ${d.number})`, true); }
      S.lePick = d; $('#le-n').value = d.name; $('#le-t').value = CH_TYPE[d.type] || 'Other'; $('#le-no').value = d.number; $('#le-a').value = d.address || '';
      out.innerHTML = chCard(d);
    }
    if (d.status !== 'active') toast(`Companies House shows this company as ${(CH_STATUS[d.status] || d.status).toLowerCase()}`, true);
  } catch (e) { toast(e.message, true); }
  btn.disabled = false;
}

// ---------- delete an organisation (superadmin only; the database checks and logs it) ----------
function orgDeleteModal(cid) {
  const c = byId('clients', cid); if (!c || !SUPER() || !c.is_test) return;
  const k = (t) => rows(t).filter((r) => r.client_id === cid).length, pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const sites = clientSites(cid), raIds = new Set(rows('assessments').filter((a) => a.client_id === cid && !a.is_template).map((a) => a.id));
  const acts = rows('actions').filter((x) => raIds.has(x.assessment_id) || sites.some((st) => st.id === x.site_id)).length;
  const files = rows('site_documents').filter((x) => x.client_id === cid && x.file_path).length;
  openModal(`<h3>Delete test organisation ${esc(c.name)}?</h3><p>These records are removed permanently and cannot be recovered:</p>
  <ul class="ctlist"><li>${pl(sites.length, 'site', 'sites')}${sites.length ? ': ' + sites.map((st) => esc(st.name)).join(', ') : ''}</li>
  <li>${pl(k('site_documents'), 'certificate', 'certificates')} (${pl(files, 'file', 'files')}) and ${pl(k('service_jobs'), 'service job', 'service jobs')}</li>
  <li>${pl(raIds.size, 'risk assessment', 'risk assessments')}, with their sign-offs and audits</li>
  <li>${pl(acts, 'action', 'actions')}</li>
  <li>${pl(k('legal_entities'), 'legal entity', 'legal entities')}, ${pl(k('org_units'), 'brand or region', 'brands and regions')}</li>
  <li>${pl(k('portal_invites'), 'person loses', 'people lose')} access to this organisation (their login accounts are kept)</li></ul>
  <p class="hint">Other organisations and Safetybiz accounts are not affected. The deletion, these counts and your reason are kept in the admin log.</p>
  <label>Type the organisation name to confirm<input id="od-n" autocomplete="off" placeholder="${esc(c.name)}"></label>
  <label style="margin-top:10px">Reason (required)<textarea id="od-r" style="min-height:60px" placeholder="e.g. Test organisation no longer needed"></textarea></label>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn dng" data-act="delClientGo" data-id="${cid}">Delete permanently</button></div>`, true);
}
async function orgDelete(cid, btn) {
  const c = byId('clients', cid), name = ($('#od-n')?.value || '').trim(), reason = ($('#od-r')?.value || '').trim();
  if (name.toLowerCase() !== (c?.name || '').trim().toLowerCase()) return toast('Type the organisation name exactly', true);
  if (reason.length < 3) return toast('Give a reason', true);
  btn.disabled = true;
  const { data: paths, error } = await sb.rpc('delete_organisation', { cid, confirm_name: name, reason });
  if (error) { btn.disabled = false; return toast(niceError(error), true); }
  for (let i = 0; paths && i < paths.length; i += 100) await sb.storage.from('compliance').remove(paths.slice(i, i + 100)).catch(() => {});
  closeModal(); toast(`${c.name} deleted`);
  $('#root').innerHTML = '<div class="boot"><p>Refreshing…</p></div>'; await loadAdmin(S.me); location.hash = '#/clients'; window.__render();
}

// ---------- legal entities (per organisation, reusable across its sites) ----------
const entities = (cid) => rows('legal_entities').filter((e) => e.client_id === cid).sort((a, b) => a.name.localeCompare(b.name));
const entSites = (eid) => rows('sites').filter((x) => x.legal_entity_id === eid);
const entName = (id) => byId('legal_entities', id)?.name || '';
const entLine = (e) => `${esc(e.entity_type)}${e.company_number ? ' · ' + esc(e.company_number) : ''}`;
function entityPanel(cid) {
  const list = entities(cid);
  return `<div class="panel"><div class="sect"><div><h3>Legal entities</h3><p class="hint">The registered companies or sole traders the sites trade under. One entity can cover many sites; a group can have several.</p></div><button class="btn sm" data-act="leAdd" data-c="${cid}">+ Add legal entity</button></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Legal entity</th><th>Company number</th><th>Registered office</th><th>Sites</th><th></th></tr></thead><tbody>${list.map((e) => `<tr><td data-l="Legal entity"><b>${esc(e.name)}</b><br><span class="muted">${esc(e.entity_type)}</span></td>
  <td data-l="Company number">${e.company_number ? `<a href="${chLink(e.company_number)}" target="_blank" rel="noopener">${esc(e.company_number)} ↗</a> ${e.company_status ? chTag(e.company_status) : ''}${e.ch_checked_at ? `<br><span class="muted">Checked ${fd(e.ch_checked_at)}</span>` : ''}` : '<span class="muted">Not registered</span>'}</td>
  <td data-l="Registered office">${esc(e.registered_address || '—')}</td><td data-l="Sites">${entSites(e.id).length}</td>
  <td><div class="row" style="flex-wrap:nowrap">${e.source === 'companies_house' ? `<button class="btn sm" data-act="leRefresh" data-id="${e.id}">Refresh</button>` : ''}<button class="btn sm" data-act="leEdit" data-id="${e.id}">Edit</button>${entSites(e.id).length ? '' : `<button class="btn sm ghost" data-act="leDel" data-id="${e.id}" aria-label="Remove">✕</button>`}</div></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted" style="margin:0">None yet. Add the company from Companies House, or enter a sole trader or partnership by hand.</p>'}</div>`;
}
function leModal(cid, id, fromSite) {
  const e = id ? byId('legal_entities', id) : null, ch = e?.source === 'companies_house';
  S.lePick = null;
  openModal(`<h3>${e ? 'Edit legal entity' : 'Add a legal entity'}</h3><input type="hidden" id="le-c" value="${cid}"><input type="hidden" id="le-id" value="${e?.id || ''}"><input type="hidden" id="le-fs" value="${fromSite ? '1' : ''}">
  ${e ? '' : `<h4 style="margin:0 0 6px">Find on Companies House</h4>${chSearchBox('le')}<p class="hint">Not on Companies House (a sole trader or partnership)? Fill in the details below instead.</p>`}
  <div class="g2" style="margin-top:10px"><label class="full">Registered name<input id="le-n" value="${esc(e?.name || '')}"${ch ? ' disabled' : ''}></label>
  <label>Type<select id="le-t"${ch ? ' disabled' : ''}>${ETYPES.map((t) => `<option${t === (e?.entity_type || 'Sole trader') ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
  <label>Company number<input id="le-no" value="${esc(e?.company_number || '')}" placeholder="Leave blank if not registered"${ch ? ' disabled' : ''}></label>
  <label class="full">Registered or business address<textarea id="le-a" style="min-height:60px"${ch ? ' disabled' : ''}>${esc(e?.registered_address || '')}</textarea></label></div>
  ${ch ? '<p class="hint">These details come from Companies House. Use Refresh to update them.</p>' : ''}
  <div class="ft"><button class="btn" data-act="close">Cancel</button>${ch ? '' : `<button class="btn pri" data-act="leSave">${e ? 'Save' : 'Add legal entity'}</button>`}</div>`);
}
async function leSave() {
  const cid = $('#le-c').value, id = $('#le-id').value, fromSite = !!$('#le-fs').value, pick = S.lePick;
  const row = pick ? chEntity(pick) : { name: $('#le-n').value.trim(), entity_type: $('#le-t').value, company_number: $('#le-no').value.trim().toUpperCase() || null, registered_address: $('#le-a').value.trim() || null, source: 'manual' };
  if (!row.name) return toast('Enter the registered name', true);
  if (row.company_number && !/^[A-Z0-9]{8}$/.test(row.company_number)) return toast('A company number has 8 characters, e.g. 01234567', true);
  if (row.company_number && rows('legal_entities').some((e) => e.client_id === cid && e.company_number === row.company_number && e.id !== id)) return toast('This organisation already has that company number', true);
  closeModal();
  try {
    if (id) await upd('legal_entities', id, row);
    else { row.client_id = cid; await ins('legal_entities', row); if (fromSite && S.sf) S.sf.legal_entity_id = row.id; }
    toast(id ? 'Saved' : 'Legal entity added');
  } catch (e) { /* shown */ }
  window.__render();
}
// ---------- load ----------
const PUB_COLS = 'id,assessment_id,client_id,site_id,version,note,published_at,published_by,released_at';
const MS_COLS = 'id,assessment_id,version,user_id,site_id,full_name,job_title,statement,signed_at';
export async function loadAdmin(me) {
  S.me = me; window.__me = me;
  const ackCols = 'id,assessment_id,version,user_id,email,full_name,job_title,method,site_id,statement,acknowledged_at';
  const [clients, sites, invites, profiles, hreg, creg, hrc, ras, hz, ctl, acts, audits, pubs, acks, topics, thz, tct, cdt, sdocs, fhist, units, svjobs, ents, sbrands, smgrs, btypes, msigns] = await Promise.all([
    fetchAll('clients'), fetchAll('sites'), fetchAll('portal_invites'), fetchAll('profiles'), fetchAll('hazard_register'), fetchAll('control_register'),
    fetchAll('hazard_register_controls'), fetchAll('assessments'), fetchAll('assessment_hazards'), fetchAll('assessment_controls'), fetchAll('actions'),
    fetchAll('audits'), fetchAll('published_assessments', PUB_COLS), fetchAll('acknowledgements', ackCols),
    fetchAll('topic_library'), fetchAll('topic_hazards'), fetchAll('topic_controls'), fetchAll('compliance_doc_types'), fetchAll('site_documents'),
    fetchAll('site_fhrs_history'), fetchAll('org_units'), fetchAll('service_jobs'), fetchAll('legal_entities'), fetchAll('site_brands'), fetchAll('site_managers', 'site_id,invite_id,created_at'), fetchAll('business_types'), fetchAll('manager_signoffs', MS_COLS),
  ]);
  Object.assign(D, { clients, sites, portal_invites: invites, profiles, hazard_register: hreg, control_register: creg, hazard_register_controls: hrc, assessments: ras,
    assessment_hazards: hz, assessment_controls: ctl, actions: acts, audits, published_assessments: pubs, acknowledgements: acks, topic_library: topics, topic_hazards: thz, topic_controls: tct, compliance_doc_types: cdt, site_documents: sdocs, site_fhrs_history: fhist, org_units: units, service_jobs: svjobs, legal_entities: ents, site_brands: sbrands, site_managers: smgrs, business_types: btypes, manager_signoffs: msigns });
  if (me.role === 'admin') [D.job_templates, D.job_template_versions] = await Promise.all([fetchAll('job_templates').catch(() => []), fetchAll('job_template_versions').catch(() => [])]); // job templates and their versions (Template library)
  if (S.asCo) viewAs(S.asCo);
}
// Managers (B2): the portal is loaded first; this adds what the risk assessment screens need. The database limits every table to their sites.
export async function loadMgrEditor(me) {
  S.me = me; window.__me = me;
  const t = ['assessments', 'assessment_hazards', 'assessment_controls', 'hazard_register', 'control_register', 'hazard_register_controls', 'topic_library', 'topic_hazards', 'topic_controls', 'audits', 'business_types', 'site_managers', 'site_brands'];
  const got = await Promise.all(t.map((x) => fetchAll(x)).concat([fetchAll('manager_signoffs', MS_COLS)]));
  t.forEach((x, i) => (D[x] = got[i])); D.manager_signoffs = got[t.length];
}
// Keep only one company's records in memory (Open as company).
function viewAs(cid) {
  const raIds = new Set(rows('assessments').filter((a) => a.client_id === cid).map((a) => a.id));
  const byClient = ['clients', 'sites', 'org_units', 'legal_entities', 'portal_invites', 'assessments', 'published_assessments', 'site_documents', 'site_fhrs_history', 'service_jobs'];
  byClient.forEach((t) => (D[t] = rows(t).filter((r) => (t === 'clients' ? r.id : r.client_id) === cid)));
  ['assessment_hazards', 'assessment_controls', 'actions', 'audits', 'acknowledgements', 'manager_signoffs'].forEach((t) => (D[t] = rows(t).filter((r) => raIds.has(r.assessment_id) || (t === 'actions' && r.site_id && byId('sites', r.site_id)))));
  D.service_jobs = rows('service_jobs').filter((j) => j.status === 'Issued');
  const sids = new Set(rows('sites').map((x) => x.id)); D.site_brands = rows('site_brands').filter((x) => sids.has(x.site_id)); D.site_managers = rows('site_managers').filter((x) => sids.has(x.site_id));
  const secs = byId('clients', cid)?.sectors || [];
  D.topic_library = rows('topic_library').filter((t) => t.active && (t.sector === 'General' || secs.includes(t.sector)));
  D.profiles = rows('profiles').filter((p) => p.client_id === cid || p.id === S.me.id);
  S.sel.clear(); S.fClient = ''; S.so = {};
}

// ---------- lookups ----------
const cName = (id) => byId('clients', id)?.name || 'Unknown client';
const sName = (id) => byId('sites', id)?.name || '';
const clientSites = (cid) => rows('sites').filter((s) => s.client_id === cid).sort((a, b) => (b.is_head_office - a.is_head_office) || a.name.localeCompare(b.name));
const raHz = (aid) => rows('assessment_hazards').filter((h) => h.assessment_id === aid).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const raCtl = (aid) => rows('assessment_controls').filter((c) => c.assessment_id === aid).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const raActs = (aid) => rows('actions').filter((x) => x.assessment_id === aid);
const raAcks = (aid) => rows('acknowledgements').filter((x) => x.assessment_id === aid).sort((a, b) => b.acknowledged_at.localeCompare(a.acknowledged_at));
// Published or signed assessments keep their organisation and site (also enforced by the database).
const raLocked = (a) => a.published_version > 0 || rows('published_assessments').some((p) => p.assessment_id === a.id) || rows('acknowledgements').some((k) => k.assessment_id === a.id);
const raPubs = (aid) => rows('published_assessments').filter((x) => x.assessment_id === aid).sort((a, b) => b.version - a.version);
const live = () => rows('assessments').filter((a) => a.status !== 'Archived' && !a.is_template);
const person = (id) => { const p = byId('profiles', id); return p ? p.full_name || p.email : id ? 'Someone' : 'System'; };
const newRef = () => 'RA-' + today().replace(/-/g, '').slice(2) + '-' + uid().replace(/-/g, '').slice(0, 5).toUpperCase();
const ratingLine = (a) => `${chip(scoreOf(a, 'res'), true)}<div class="muted" style="font-size:12px">with ${raCtl(a.id).length} controls</div>`;
const pubTag = (a) => (a.published_version ? `<span class="tag ok">Published v${a.published_version}</span>` : '<span class="tag">Not published</span>');
const statusTag = (s) => `<span class="tag${s === 'Active' ? ' ok' : s === 'Under review' ? ' warn' : ''}">${esc(s)}</span>`;
// An action belongs to a risk assessment, or to a site (a defect from a service visit).
const actA = (x) => byId('assessments', x.assessment_id);
const actClient = (x) => actA(x)?.client_id || byId('sites', x.site_id)?.client_id;
const actSite = (x) => actA(x)?.site_id || x.site_id;
const actFrom = (x) => { const a = actA(x), j = x.service_job_id && byId('service_jobs', x.service_job_id);
  return a ? `<a href="#/ra/${x.assessment_id}/actions">${esc(a.title || '')}</a>` : j ? `<a href="#/service/${j.id}">${esc(FORMS[j.type].short)} · ${esc(j.cert_no)}</a>` : x.service_job_id ? 'Service visit defect' : ''; };
const empty = (h, p, btn = '') => `<div class="empty"><h3>${h}</h3><p class="muted">${p}</p>${btn}</div>`;

// ---------- company structure (brand → region → area → site) ----------
const KIND = { brand: 'Brand', region: 'Region', area: 'Area' };
const MGR_TITLE = { brand: 'Brand manager', region: 'Regional manager', area: 'Area manager' };
const ROLE = { client_admin: 'Company administrator', manager: 'Regional / area manager', staff: 'Staff' };
const units = (cid) => rows('org_units').filter((u) => u.client_id === cid);
const kids = (uid, cid) => units(cid).filter((u) => (u.parent_id || null) === (uid || null)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
function unitTree(cid) { const out = []; const walk = (pid, d) => kids(pid, cid).forEach((u) => { out.push([u, d]); walk(u.id, d + 1); }); walk(null, 0); return out; }
const unitDesc = (uid) => { const ids = new Set([uid]); let grew = true; while (grew) { grew = false; rows('org_units').forEach((u) => { if (u.parent_id && ids.has(u.parent_id) && !ids.has(u.id)) { ids.add(u.id); grew = true; } }); } return ids; };
// A brand covers the sites carrying it; a region covers its sites and those of its areas.
const siteBrands = (sid) => rows('site_brands').filter((x) => x.site_id === sid).map((x) => x.brand_id);
const unitSites = (uid) => { const ids = unitDesc(uid); return rows('sites').filter((s) => ids.has(s.region_id) || siteBrands(s.id).some((b) => ids.has(b))); };
const isOpen = (s) => (s.status || 'Open') !== 'Archived';
const liveSites = (cid) => clientSites(cid).filter(isOpen);
// Site managers: people (invites with role manager) assigned directly to a site. An open site needs at least one.
const siteMgrs = (sid) => rows('site_managers').filter((m) => m.site_id === sid).map((m) => byId('portal_invites', m.invite_id)).filter(Boolean);
const mgrSiteIds = (iid) => rows('site_managers').filter((m) => m.invite_id === iid).map((m) => m.site_id);
const pendingSites = (cid) => liveSites(cid).filter((x) => x.status === 'Pending setup');
const joinedEmail = (email) => rows('profiles').some((p) => p.email === email);
async function refreshSites(ids) { const fresh = await fetchAll('sites', '*', (q) => q.in('id', ids)); D.sites = rows('sites').filter((x) => !ids.includes(x.id)).concat(fresh); }
const brandsOf = (cid) => units(cid).filter((u) => u.kind === 'brand').sort((a, b) => a.name.localeCompare(b.name));
const uName = (id) => byId('org_units', id)?.name || '';
const regionOpts = (cid) => [['', 'No region']].concat(unitTree(cid).filter(([u]) => u.kind !== 'brand').map(([u, d]) => [u.id, '  '.repeat(d) + (u.name || 'Untitled') + (u.kind === 'area' ? ' (area)' : '')]));
const unitPath = (uid) => { const p = []; let u = byId('org_units', uid); while (u) { p.unshift(u.name || KIND[u.kind]); u = byId('org_units', u.parent_id); } return p.join(' › '); };
const unitOpts = (cid, blank = 'Not grouped') => [['', blank]].concat(unitTree(cid).map(([u, d]) => [u.id, '  '.repeat(d) + (u.name || 'Untitled') + ' (' + KIND[u.kind].toLowerCase() + ')']));
const mgrLabel = (i) => { const u = byId('org_units', i.unit_id); return u ? `${MGR_TITLE[u.kind]} · ${u.name}` : 'Manager'; };
// Where an assessment lives: a site, or a brand (master).
const raWhere = (a) => (a.is_master ? (a.unit_id ? `Brand master · ${byId('org_units', a.unit_id)?.name || 'brand'}` : 'Organisation master') : sName(a.site_id));
const copiesOf = (mid) => rows('assessments').filter((x) => x.master_id === mid);
// Brands and regions are optional and independent: a site can carry a brand, a region, both or neither.
function structurePanel(cid, which) {
  const all = units(cid), mgrs = rows('portal_invites').filter((i) => i.client_id === cid && i.role === 'manager');
  if (!which && !all.length && !S.showStruct[cid]) return `<div class="panel"><div class="sect" style="margin:0"><div><h3>Brands and regions</h3><p class="hint">Optional. Only needed for more than one brand, or for regional and area managers.</p></div><button class="btn sm" data-act="structShow" data-c="${cid}">Set up brands or regions</button></div></div>`;
  const row = (u, d) => { const n = unitSites(u.id).filter(isOpen).length, m = mgrs.filter((i) => i.unit_id === u.id);
    return `<div class="tn" style="margin-left:${d * 26}px"><span class="tag k-${u.kind}">${KIND[u.kind]}</span><input id="u-${u.id}-n" data-b="org_units|${u.id}|name" value="${esc(u.name)}" aria-label="${KIND[u.kind]} name">
    <span class="muted">${n} site${n === 1 ? '' : 's'}${m.length ? ' · ' + m.map((i) => esc(i.full_name || i.email)).join(', ') : ''}</span>
    <div class="row sp" style="flex-wrap:nowrap">${u.kind === 'region' ? `<button class="btn sm ghost" data-act="unitAdd" data-c="${cid}" data-k="area" data-p="${u.id}">+ Area</button>` : ''}<button class="btn sm ghost" data-act="unitDel" data-id="${u.id}" aria-label="Remove">✕</button></div></div>`; };
  const brands = unitTree(cid).filter(([u]) => u.kind === 'brand'), regs = unitTree(cid).filter(([u]) => u.kind !== 'brand');
  const colB = `<div><div class="row" style="margin-bottom:8px"><b>Brands</b><button class="btn sm sp" data-act="unitAdd" data-c="${cid}" data-k="brand">+ Brand</button></div><div class="tree">${brands.map(([u, d]) => row(u, d)).join('') || '<p class="muted" style="margin:0">No brands.</p>'}</div></div>`;
  const colR = `<div><div class="row" style="margin-bottom:8px"><b>Regions and areas</b><button class="btn sm sp" data-act="unitAdd" data-c="${cid}" data-k="region">+ Region</button></div><div class="tree">${regs.map(([u, d]) => row(u, d)).join('') || '<p class="muted" style="margin:0">No regions.</p>'}</div></div>`;
  if (which) return `<div class="panel"><p class="hint" style="margin-top:0">${which === 'brand' ? 'Optional. A site can carry several brands; a brand manager sees every site carrying the brand.' : 'Optional. A regional or area manager sees every site in their region or area, whatever the brand.'}</p>${which === 'brand' ? colB : colR}</div>`;
  return `<div class="panel"><div class="sect"><div><h3>Brands and regions</h3><p class="hint">Both optional and independent. A regional manager sees every brand's sites in their region; a brand manager sees the brand's sites in every region.</p></div></div>
  <div class="g2"><div><div class="row" style="margin-bottom:8px"><b>Brands</b><button class="btn sm sp" data-act="unitAdd" data-c="${cid}" data-k="brand">+ Brand</button></div><div class="tree">${brands.map(([u, d]) => row(u, d)).join('') || '<p class="muted" style="margin:0">No brands.</p>'}</div></div>
  <div><div class="row" style="margin-bottom:8px"><b>Regions and areas</b><button class="btn sm sp" data-act="unitAdd" data-c="${cid}" data-k="region">+ Region</button></div><div class="tree">${regs.map(([u, d]) => row(u, d)).join('') || '<p class="muted" style="margin:0">No regions.</p>'}</div></div></div></div>`;
}

// people who can see an assessment in the portal
function audienceFor(a) {
  return rows('portal_invites').filter((i) => i.client_id === a.client_id && (i.role === 'client_admin' || !i.site_id || i.site_id === a.site_id));
}

// ---------- view ----------
export function adminView(r) {
  route = r;
  const [p0, p1, p2] = r;
  if (p0 !== 'site') S.sf = null;
  const open = rows('actions').filter((x) => x.status !== 'Done').length;
  const nav = [
    { k: 'dash', href: '', icon: 'dash', label: 'Dashboard' },
    { k: 'clients', href: 'clients', icon: 'clients', label: 'Organisations', c: rows('clients').length },
    { k: 'ras', href: 'ras', icon: 'ra', label: 'Risk assessments', c: live().length },
    { k: 'compliance', href: 'compliance', icon: 'cert', label: 'Compliance centre', c: (() => { const ids = rows('sites').filter(isOpen).map((x) => x.id), t = ccTotals(ids), r = raTotals(ids); return t.Expired + t['Due soon'] + r['Review overdue'] + r['Review due soon'] || ''; })() },
    { k: 'services', href: 'services', icon: 'svc', label: 'Service jobs', c: rows('service_jobs').filter((j) => j.status === 'Draft').length || '' },
    { k: 'food', href: 'food', icon: 'food', label: 'Food safety plans', c: foodCounts().awaiting || '' },
    { k: 'topics', href: 'topics', icon: 'lib', label: 'Topic library', c: rows('topic_library').filter((t) => t.active).length },
    { k: 'templates', href: 'templates', icon: 'tpl', label: 'Template library', c: libCount() },
    { k: 'subs', href: 'subs', icon: 'flask', label: 'Substance register' },
    { k: 'hazards', href: 'hazards', icon: 'hz', label: 'Hazard register' },
    { k: 'controls', href: 'controls', icon: 'ctl', label: 'Control register' },
    { k: 'actions', href: 'actions', icon: 'acts', label: 'Actions', c: open },
    { k: 'signoffs', href: 'signoffs', icon: 'sign', label: 'Sign-offs' },
    { k: 'team', href: 'team', icon: 'team', label: 'Team and administrators' },
  ];
  if (BILL()) { const bc = billingCounts(); nav.splice(nav.length - 1, 0, { k: 'billing', href: 'billing', icon: 'bill', label: 'Billing', c: (bc.review || 0) + (bc.overdue || 0) || '' }); if (!p0 || p0 === 'billing') loadBilling().then(() => (!S.billNav && (S.billNav = 1) && window.__render())); }
  if (SUPER()) nav.push({ k: 'ai', href: 'ai', icon: 'ai', label: 'Safetybiz AI' });
  if (!MGR() && !S.libNav) { S.libNav = 1; libLoad().then(() => window.__render()); }
  if (!MGR() && !S.foodNav) { S.foodNav = 1; loadFood().then(() => window.__render()); }
  if (MGR()) {
    // Managers keep their own menu (portal.js); only the risk assessment screens come from here.
    nav.splice(0, nav.length, { k: 'home', href: '', icon: 'dash', label: 'Dashboard' }, { k: 'sites', href: 'sites', icon: 'site', label: 'Assigned sites' }, { k: 'ras', href: 'ras', icon: 'ra', label: 'Risk assessments' },
      { k: 'compliance', href: 'compliance', icon: 'cert', label: 'Compliance centre' }, { k: 'templates', href: 'templates', icon: 'tpl', label: 'Template library' }, { k: 'subs', href: 'subs', icon: 'flask', label: 'Substance register' }, { k: 'actions', href: 'actions', icon: 'acts', label: 'Actions' }, { k: 'staff', href: 'staff', icon: 'team', label: 'People' }, { k: 'records', href: 'records', icon: 'sign', label: 'Sign-offs' });
  } else if (CO()) {
    // Company administrators: Dashboard, Sites, Risk assessments, Compliance centre, Actions, People, Sign-offs, Settings.
    const by = Object.fromEntries(nav.map((n) => [n.k, n])), pend = pendingSites(myCo()).length;
    nav.splice(0, nav.length, by.dash, { k: 'sites', href: 'sites', icon: 'site', label: 'Sites', c: pend ? pend + ' pending' : '' }, by.ras, by.compliance, { ...by.food, label: 'Food safety' }, by.templates, by.subs, by.actions,
      { k: 'people', href: 'people', icon: 'team', label: 'People' }, by.signoffs, { k: 'settings', href: 'settings', icon: 'gear', label: 'Settings' });
  }
  let active = 'dash', title = 'Dashboard', body;
  if (CO() && ['sites', 'clients', 'client', 'hazards', 'controls', 'team'].includes(p0)) { active = 'sites'; title = 'Sites'; body = `<div class="page">${sitesPanel(myCo())}</div>`; }
  else if (CO() && p0 === 'people') { active = 'people'; title = 'People'; body = `<div class="page">${peoplePanel(myCo())}</div>`; }
  else if (CO() && p0 === 'settings') { active = 'settings'; title = 'Settings'; body = vCoSettings(p1); }
  else if (p0 === 'clients') { active = 'clients'; title = 'Organisations'; body = vClients(); }
  else if (p0 === 'client') { active = 'clients'; title = 'Organisation'; body = vClient(p1, p2); }
  else if (p0 === 'site') { active = CO() ? 'sites' : 'clients'; title = 'Site'; body = vSite(p1, p2); }
  else if (p0 === 'ras') { active = 'ras'; title = 'Risk assessments'; body = vRAs(); }
  else if (p0 === 'ra') { const tp = byId('assessments', p1)?.is_template; active = tp ? 'templates' : 'ras'; title = tp ? 'Template library' : 'Risk assessment'; body = vRA(p1, p2 || 'details'); }
  else if (p0 === 'compliance') { active = 'compliance'; title = 'Compliance centre'; body = ccView(r, CO() ? { admin: false, base: 'compliance', siteDetails: true, builder: true } : { admin: true, base: 'compliance', clientName: cName, clientFilter: S.ccClient, siteDetails: true, builder: true }); }
  else if (p0 === 'services' && !CO()) { active = 'services'; title = 'Service jobs'; body = svList(); }
  else if (p0 === 'service') { active = CO() ? 'compliance' : 'services'; title = 'Service job'; body = svView(p1);
    // Superadmin only: delete an issued certificate (with a reason; see compliance.js). The button sits beside "Certificate PDF".
    if (isSuper() && byId('service_jobs', p1)?.status === 'Issued') body = body.replace('>Certificate PDF</button>', `>Certificate PDF</button><button class="btn sm dng" data-act="ccDel" data-kind="job" data-id="${p1}">Delete certificate</button>`); }
  else if (p0 === 'food' && !MGR()) { active = 'food'; title = CO() ? 'Food safety' : 'Food safety plans'; body = fdView(r, { admin: !CO(), co: CO() ? myCo() : null }); }
  else if (p0 === 'billing' && BILL()) { active = 'billing'; title = 'Billing'; body = blView(p1); }
  else if (p0 === 'invoice' && BILL()) { active = 'billing'; title = 'Billing'; body = blInvoiceView(p1); }
  else if (p0 === 'rtpl') { active = 'templates'; title = 'Template library'; body = rtTemplateView(p1, p2 || 'content'); }
  else if (p0 === 'rtrev') { active = 'ras'; title = 'Risk assessment'; body = rtReviewView(p1); }
  else if (p0 === 'subs') { active = 'subs'; title = 'Substance register'; body = rtSubsView(); }
  else if (p0 === 'sub') { active = 'subs'; title = 'Substance register'; body = rtSubView(p1); }
  else if (p0 === 'templates') { active = 'templates'; title = 'Template library'; body = libView(r, { super: SUPER(), admin: !CO(), org: CO() ? byId('clients', myCo())?.name || '' : '', site: '', sectors: SECTORS() }); }
  else if (p0 === 'topics') { active = 'topics'; title = 'Topic library'; body = vTopics(); }
  else if (p0 === 'hazards') { active = 'hazards'; title = 'Hazard register'; body = vHazReg(); }
  else if (p0 === 'controls') { active = 'controls'; title = 'Control register'; body = vCtlReg(); }
  else if (p0 === 'actions') { active = 'actions'; title = 'Actions'; body = vActions(); }
  else if (p0 === 'signoffs') { active = 'signoffs'; title = 'Sign-offs'; body = vSignoffs(); }
  else if (p0 === 'team') { active = 'team'; title = 'Team and administrators'; body = vTeam(); }
  else if (p0 === 'ai' && SUPER()) { active = 'ai'; title = 'Safetybiz AI'; body = aiView(p1); }
  else body = vDash();
  const right = S.asCo ? `<span class="asbar">Viewing as <b>${esc(cName(S.asCo))}</b> — what their company administrator sees<button class="btn sm" data-act="exitAs">Exit</button></span>` : '';
  return shell({ nav, active, title, body, right, me: { group: CO() ? (byId('clients', myCo())?.name || 'COMPANY').toUpperCase() : 'RISK MANAGEMENT', name: S.me.full_name || S.me.email, sub: MGR() ? 'Manager' : CO() ? 'Company administrator' : SUPER() ? 'Superadmin' : 'Administrator' } });
}

// ---------- dashboard ----------
function vDash() {
  const L = live().filter((a) => !a.is_master), acts = rows('actions').filter((x) => byId('assessments', x.assessment_id)?.status !== 'Archived');
  const soon = addDays(today(), 30), month = addDays(today(), -30);
  const od = acts.filter(isOd), due = L.filter((a) => a.review_date && a.review_date <= soon).sort((a, b) => a.review_date.localeCompare(b.review_date));
  const hi = [...L].filter((a) => scoreOf(a, 'res') || scoreOf(a, 'init')).sort((a, b) => (scoreOf(b, 'res') || scoreOf(b, 'init')) - (scoreOf(a, 'res') || scoreOf(a, 'init'))).slice(0, 6);
  const openIds = rows('sites').filter(isOpen).map((x) => x.id), cc = ccTotals(openIds), ccAtt = ccAttention(openIds, 4), lowF = fhrsLow(openIds);
  fhrsRefreshStale(rows('sites').filter(isOpen));
  const recent = [...rows('acknowledgements')].sort((a, b) => b.acknowledged_at.localeCompare(a.acknowledged_at)).slice(0, 6);
  const st = [CO() ? [openIds.length, 'Sites'] : [rows('clients').length, 'Organisations'], [L.length, 'Live risk assessments'], [L.filter((a) => scoreOf(a, 'res') >= 10).length, 'High risk with controls', 1],
    [acts.filter((x) => x.status !== 'Done').length, 'Open actions'], [od.length, 'Overdue actions', 1], [due.length, 'Renewals due in 30 days', 1],
    [rows('acknowledgements').filter((a) => a.acknowledged_at >= month).length, 'Sign-offs in last 30 days'], [cc.Expired, 'Certificates expired', 1], [cc['Due soon'], 'Certificates due in 30 days', 1], [lowF.length, 'Food hygiene 2 or below', 1]];
  const st1 = `<div class="stats">${st.map(([n, l, al]) => `<div class="stat${al && n ? ' alert' : ''}"><span>${l}</span><b>${n}</b></div>`).join('')}</div>`;
  if (!rows('clients').length) return `<div class="page">${st1}${empty('Start by onboarding a client', 'Add the client\'s head office and sites, then create risk assessments for them from your hazard and control registers.', '<button class="btn pri" data-act="onboard">+ Onboard a client</button>')}</div>`;
  const pend = CO() ? pendingSites(myCo()).length : 0;
  return `<div class="page">${pend ? `<a class="pwbar" href="#/sites" style="margin:0 0 16px;text-decoration:none;color:inherit"><span><b>${pend} site${pend > 1 ? 's need' : ' needs'} a site manager.</b> Appoint a manager to open ${pend > 1 ? 'them' : 'it'}; records stay available meanwhile.</span><span class="btn sm pri">Appoint managers</span></a>` : ''}<div class="sect"><div><h2>Risk overview</h2><p class="muted" style="margin:4px 0 0">${CO() ? 'Your sites, highest risks' : 'Every client, their highest risks'} and what needs doing next.</p></div><div class="row">${CO() ? '' : '<button class="btn" data-act="onboard">+ Onboard client</button>'}<button class="btn pri" data-act="newRA">+ Create risk assessment</button></div></div>${st1}
  <div class="g2" style="margin-bottom:18px"><div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Highest risk ratings</h3>${hi.length ? hi.map((a) => `<a class="li" href="#/ra/${a.id}/rating">${chip(scoreOf(a, 'res') || scoreOf(a, 'init'), true)}<span><b>${esc(a.title || 'Untitled')}</b><br><span class="muted">${esc(cName(a.client_id))} · ${esc(sName(a.site_id))}${scoreOf(a, 'res') ? '' : ' · not rated with controls'}</span></span></a>`).join('') : '<p class="muted">Nothing rated yet.</p>'}</div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Needs attention</h3>${od.slice(0, 5).map((x) => `<a class="li" href="${x.assessment_id ? `#/ra/${x.assessment_id}/actions` : '#/actions'}"><span class="tag bad">Overdue</span><span><b>${esc(x.title || 'Untitled action')}</b><br><span class="muted">Due ${fd(x.due_date)} · ${esc(x.owner || 'No owner')} · ${esc(cName(actClient(x)))}${x.assessment_id ? '' : ' · ' + esc(sName(x.site_id))}</span></span></a>`).join('')}
  ${due.slice(0, 4).map((a) => `<a class="li" href="#/ra/${a.id}/details"><span class="tag warn">Renewal</span><span><b>${esc(a.title || 'Untitled')}</b><br><span class="muted">${a.review_date < today() ? 'Was due' : 'Due'} ${fd(a.review_date)} · ${esc(cName(a.client_id))}</span></span></a>`).join('')}
  ${L.filter((a) => !a.published_version && a.status === 'Active').slice(0, 3).map((a) => `<a class="li" href="#/ra/${a.id}/publish"><span class="tag">Unpublished</span><span><b>${esc(a.title || 'Untitled')}</b><br><span class="muted">Active but ${CO() ? 'staff' : 'the client'} can't see it yet</span></span></a>`).join('')}
  ${ccAtt.map(({ sid, t, d, s: st }) => { const site = byId('sites', sid); return `<a class="li" href="#/compliance/${sid}"><span class="tag ${st === 'Expired' ? 'bad' : 'warn'}">${st === 'Expired' ? 'Expired' : 'Due soon'}</span><span><b>${esc(t.name)}</b><br><span class="muted">${esc(cName(site?.client_id))} · ${esc(site?.name)} · ${fd(d.expiry_date)}</span></span></a>`; }).join('')}
  ${lowF.slice(0, 4).map((st) => `<a class="li" href="#/compliance/${st.id}">${fhrsChip(st)}<span><b>Food hygiene rating</b><br><span class="muted">${esc(cName(st.client_id))} · ${esc(st.name)} · inspected ${fd(st.fhrs.ratingDate)}</span></span></a>`).join('')}
  ${!od.length && !due.length && !ccAtt.length && !lowF.length ? '<p class="muted">Nothing overdue, no renewals and no certificates due in the next 30 days.</p>' : ''}</div></div>
  <div class="panel"><div class="sect"><h3>Latest sign-offs</h3><a class="btn sm" href="#/signoffs">All sign-offs</a></div>${recent.length ? recent.map((k) => { const a = byId('assessments', k.assessment_id); return `<a class="li" href="#/ra/${k.assessment_id}/publish"><span class="tag ok">Signed</span><span><b>${esc(k.full_name)}</b>${k.job_title ? ', ' + esc(k.job_title) : ''}<br><span class="muted">${esc(a?.title || '')} v${k.version} · ${esc(cName(a?.client_id))} · ${ft(k.acknowledged_at)}${k.method === 'In person' ? ' · in person' : ''}</span></span></a>`; }).join('') : '<p class="muted">No sign-offs yet. Publish an assessment and invite the client\'s staff.</p>'}</div></div>`;
}

// ---------- organisations ----------
function vClients() {
  const cs = [...rows('clients')].sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="page"><div class="sect"><h2>Organisations</h2><button class="btn pri" data-act="onboard">+ Add organisation</button></div>
  ${cs.length ? `<div class="tw"><table class="stack"><thead><tr><th>Organisation</th><th>Sites</th><th>Legal entities</th><th>Risk assessments</th><th>Portal users</th><th>Open actions</th></tr></thead><tbody>${cs.map((c) => {
    const ras = rows('assessments').filter((a) => a.client_id === c.id && !a.is_template);
    return `<tr class="click" data-go="client/${c.id}"><td data-l="Organisation"><b>${esc(c.name)}</b>${c.is_test ? ' <span class="tag warn">Test</span>' : ''}<br><span class="muted">${esc(c.contact_name || '')}</span></td><td data-l="Sites">${liveSites(c.id).length}</td><td data-l="Legal entities">${entities(c.id).map((e) => esc(e.name)).join(', ') || '—'}</td><td data-l="Risk assessments">${ras.length}</td><td data-l="Portal users">${rows('portal_invites').filter((i) => i.client_id === c.id).length}</td><td data-l="Open actions">${rows('actions').filter((x) => x.status !== 'Done' && actClient(x) === c.id).length}</td></tr>`;
  }).join('')}</tbody></table></div>` : empty('No organisations yet', 'Add an organisation with its legal entity, sites and company administrator.', '<button class="btn pri" data-act="onboard">+ Add organisation</button>')}</div>`;
}

function onboardModal() {
  S.chPick = null;
  openModal(`<h3>Add an organisation</h3><h4 style="margin:0 0 6px">Legal entity — find on Companies House</h4>${chSearchBox('ob')}
  <label style="margin-top:8px">Not on Companies House?<select id="ob-et"><option value="">Search above, or add the legal entity later</option>${ETYPES.filter((t) => t !== 'Limited company' && t !== 'LLP').map((t) => `<option>${t}</option>`).join('')}</select></label>
  <div class="g2" style="margin-top:14px"><label class="full">Organisation name<input id="ob-name" placeholder="e.g. Harbourside Joinery"></label>
  <label>Main contact<input id="ob-cn"></label><label>Contact email<input id="ob-ce" type="email"></label><label>Phone<input id="ob-ph"></label>
  <label class="full">Correspondence address (optional — not a site)<textarea id="ob-addr" style="min-height:52px"></textarea></label></div>
  <h4 style="margin:18px 0 6px">Sectors</h4><p class="hint" style="margin:0 0 6px">The company administrator sees the topic library topics for these sectors, plus General topics.</p>
  <div class="row" id="ob-sec">${SECTORS().map((x) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:5px 11px"><input type="checkbox" value="${esc(x)}"> ${esc(x)}</label>`).join('')}</div>
  <h4 style="margin:18px 0 6px">Sites (optional)</h4><p class="hint" style="margin:0 0 6px">The physical premises to manage. One per line: <b>Site name — address</b>. Add more later. No head office is created; add it here if it is a workplace.</p>
  <textarea id="ob-sites" placeholder="Crawley — 12 High Street, Crawley&#10;Central kitchen — Unit 4, Quay Road"></textarea>
  <h4 style="margin:18px 0 6px">Company administrator (required)</h4><p class="hint" style="margin:0 0 6px">Linked to this organisation only. They add its other administrators, regional and area managers and staff.</p>
  <div class="g3"><label>Name<input id="ob-mn"></label><label>Email<input id="ob-me" type="email"></label><label>Job title<input id="ob-mj"></label></div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="onboardSave">Add organisation</button></div>`, true);
}
async function onboardSave() {
  const name = $('#ob-name').value.trim(); if (!name) return toast('Enter the organisation name', true);
  const sectors = [...document.querySelectorAll('#ob-sec input:checked')].map((i) => i.value);
  const mn = $('#ob-mn').value.trim(), me = $('#ob-me').value.trim().toLowerCase(), mj = $('#ob-mj').value.trim();
  if (!mn || !me) return toast('Enter the company administrator\'s name and email', true);
  if (!/^\S+@\S+\.\S+$/.test(me)) return toast('Enter a valid email for the company administrator', true);
  if (!sectors.length) return toast('Choose at least one sector', true);
  const c = { id: uid(), name, sectors, address: $('#ob-addr').value.trim() || null, contact_name: $('#ob-cn').value.trim() || null, contact_email: $('#ob-ce').value.trim() || null, phone: $('#ob-ph').value.trim() || null };
  const et = $('#ob-et').value, ent = S.chPick ? chEntity(S.chPick) : et ? { name, entity_type: et, source: 'manual' } : null;
  const siteLines = ($('#ob-sites').value || '').split('\n').map((x) => x.trim()).filter(Boolean);
  closeModal();
  try {
    await ins('clients', c);
    if (ent) { ent.client_id = c.id; await ins('legal_entities', ent); }
    for (const ln of siteLines) { const [n, ...ad] = ln.split(/\s+[—–-]\s+/); await ins('sites', { client_id: c.id, name: n.trim(), address: ad.join(' - ').trim() || null, legal_entity_id: ent ? ent.id : null }); }
    if (siteLines.length) D.sites = rows('sites').filter((x) => x.client_id !== c.id).concat(await fetchAll('sites', '*', (q) => q.eq('client_id', c.id)));
    const inv = { email: me, role: 'client_admin', client_id: c.id, full_name: mn || null, job_title: mj || null };
    await ins('portal_invites', inv);
    toast('Organisation added'); location.hash = '#/client/' + c.id; sendInvite(inv.id);
  } catch (e) { /* toast already shown */ }
}

const ST_TAG = { Open: '', 'Pending setup': 'warn', 'Temporarily closed': 'warn', Archived: 'bad' };
const pendingNote = (cid) => { const n = pendingSites(cid).length; return n ? `<p class="hint" style="margin:0 0 10px"><span class="tag warn">Action needed</span> ${n} site${n > 1 ? 's are' : ' is'} <b>Pending setup</b>: appoint a site manager to open ${n > 1 ? 'them' : 'it'}. Records stay available meanwhile.</p>` : ''; };
const siteStatus = (s) => { const v = s.status || 'Open'; return v === 'Open' ? '' : `<span class="tag ${ST_TAG[v]}">${esc(v)}</span>`; };
function sitesPanel(cid) {
  const all = clientSites(cid), arch = all.filter((x) => !isOpen(x)), list = S.showArch[cid] ? all : all.filter(isOpen), grp = units(cid).length;
  return `<div class="panel"><div class="sect"><div><h3>Sites</h3><p class="hint">The physical premises. Certificates, risk assessments and actions belong to a site.</p></div><div class="row">${arch.length ? `<button class="btn sm ghost" data-act="archTog" data-c="${cid}">${S.showArch[cid] ? 'Hide' : 'Show'} ${arch.length} archived</button>` : ''}${CO() ? '' : `<a class="btn sm pri" href="#/site/new/${cid}">+ Add site</a>`}</div></div>${pendingNote(cid)}
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Site</th><th>Address</th><th>Legal entity</th><th>Site managers</th>${grp ? '<th>Brands</th><th>Region</th>' : ''}<th>Food hygiene</th><th></th></tr></thead><tbody>${list.map((x) => `<tr class="click" data-go="site/${x.id}"><td data-l="Site"><b>${esc(x.name)}</b> ${siteStatus(x)}${x.trading_name ? `<br><span class="muted">Trading as ${esc(x.trading_name)}</span>` : ''}</td><td data-l="Address">${esc(x.address || '—')}</td><td data-l="Legal entity">${esc(entName(x.legal_entity_id) || '—')}</td><td data-l="Site managers">${siteMgrs(x.id).map((i) => esc(i.full_name || i.email)).join(', ') || (isOpen(x) ? '<span class="tag warn">None</span>' : '—')}</td>${grp ? `<td data-l="Brands">${siteBrands(x.id).map((b) => `<span class="tag k-brand">${esc(uName(b))}</span>`).join(' ') || '—'}</td><td data-l="Region">${esc(uName(x.region_id) || '—')}</td>` : ''}<td data-l="Food hygiene">${fhrsChip(x)}</td><td><a class="btn sm" href="#/site/${x.id}">Open</a></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted" style="margin:0">No sites yet. Add the first premises.</p>'}</div>`;
}

// ---------- organisation profile (tabs) ----------
const ORG_TABS = [['overview', 'Overview'], ['sites', 'Sites'], ['entities', 'Legal entities'], ['structure', 'Brands and regions'], ['people', 'People'], ['settings', 'Settings']];
function vClient(id, tab = 'overview') {
  const c = byId('clients', id); if (!c) return `<div class="page">${empty('Organisation not found', '')}</div>`;
  if (!ORG_TABS.some(([k]) => k === tab)) tab = 'overview';
  const body = { overview: orgOverview, sites: sitesPanel, entities: entityPanel, structure: (x) => structurePanel(x), people: peoplePanel, settings: orgSettings }[tab](id);
  return `<div class="page"><a class="btn sm ghost" href="#/clients">← All organisations</a>
  <div class="sect" style="margin-top:8px"><h2>${esc(c.name)}${c.is_test ? ' <span class="tag warn">Test</span>' : ''}</h2><div class="row"><button class="btn" data-act="newRA" data-client="${id}">+ Create risk assessment</button><button class="btn teal" data-act="openAs" data-id="${id}">Open as company</button></div></div>
  <nav class="tabs" style="margin:0 0 16px">${ORG_TABS.map(([k, l]) => `<a href="#/client/${id}/${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>${body}</div>`;
}
function orgOverview(id) {
  const c = byId('clients', id), all = clientSites(id), live = all.filter(isOpen), ids = live.map((x) => x.id), cc = ccTotals(ids);
  const ras = rows('assessments').filter((a) => a.client_id === id && !a.is_template), acts = rows('actions').filter((x) => x.status !== 'Done' && actClient(x) === id);
  const tile = (n, l, href, al) => `<a class="stat${al && n ? ' alert' : ''}" href="${href}" style="text-decoration:none;color:inherit"><span>${l}</span><b>${n}</b></a>`;
  return `${pendingNote(id)}${SUPER() ? aiSummaryPanel(id) : ''}<div class="stats" style="${SUPER() ? 'margin-top:16px' : ''}">${tile(live.length, 'Sites', `#/client/${id}/sites`)}${tile(pendingSites(id).length, 'Pending setup', `#/client/${id}/sites`, 1)}${tile(entities(id).length, 'Legal entities', `#/client/${id}/entities`)}${tile(rows('portal_invites').filter((i) => i.client_id === id).length, 'People', `#/client/${id}/people`)}${tile(ras.filter((a) => !a.is_master).length, 'Risk assessments', '#/ras')}${tile(cc.Expired, 'Certificates expired', '#/compliance', 1)}${tile(cc['Due soon'], 'Certificates due in 30 days', '#/compliance', 1)}${tile(acts.length, 'Open actions', '#/actions')}</div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Main contact</h3><p style="margin:0">${esc(c.contact_name || '—')}${c.contact_email ? ' · ' + esc(c.contact_email) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</p>${c.address ? `<p class="muted" style="margin:6px 0 0">${esc(c.address)}</p>` : ''}<p class="hint" style="margin:8px 0 0">Edit under <a href="#/client/${id}/settings">Settings</a>.</p></div>
  <div class="panel"><div class="sect"><h3>Risk assessments</h3></div>${ras.length ? raTable(ras) : '<p class="muted">None yet.</p>'}</div>`;
}
function detailsPanel(id) {
  const c = byId('clients', id);
  return `<div class="panel"><h3 style="font-size:16px;margin-bottom:12px">Organisation details</h3><div class="g2">${field(`clients|${id}|name`, c.name, 'Organisation name')}${field(`clients|${id}|contact_name`, c.contact_name, 'Main contact')}${field(`clients|${id}|contact_email`, c.contact_email, 'Contact email', 'email')}${field(`clients|${id}|phone`, c.phone, 'Phone')}${area(`clients|${id}|address`, c.address, 'Correspondence address (not a site)')}${area(`clients|${id}|notes`, c.notes, 'Notes')}</div></div>`;
}
function sectorsPanel(id) {
  const secs = byId('clients', id).sectors || [];
  return `<div class="panel"><h3 style="font-size:16px;margin-bottom:4px">Sectors</h3><p class="hint" style="margin:0 0 8px">${CO() ? 'Set by Safetybiz. The topic library shows topics for these sectors and General topics.' : 'The company administrator sees topic library topics for these sectors, plus General topics.'}</p>
  <div class="row">${CO() ? (secs.map((x) => `<span class="tag">${esc(x)}</span>`).join('') || '<span class="muted">None set</span>') : SECTORS().concat(secs.filter((x) => !SECTORS().includes(x))).map((x) => `<button class="chipbtn${secs.includes(x) ? ' on' : ''}" data-act="secTog" data-id="${id}" data-v="${esc(x)}">${secs.includes(x) ? '✓ ' : ''}${esc(x)}</button>`).join('')}</div></div>`;
}
function orgSettings(id) {
  const c = byId('clients', id);
  return `${detailsPanel(id)}${sectorsPanel(id)}${SUPER() ? `<div class="panel"><h3 style="font-size:16px;margin-bottom:4px">Test organisation</h3><p class="hint" style="margin:0 0 10px">${c.is_test ? '<span class="tag warn">Test organisation</span> Marked by a superadmin as test data. Only test organisations can be deleted.' : 'Mark an organisation as test data to allow a superadmin to delete it permanently. Never mark a real client.'}</p><div class="row"><button class="btn" data-act="testTog" data-id="${id}">${c.is_test ? 'Unmark test' : 'Mark as test'}</button>${c.is_test ? `<button class="btn dng" data-act="delClient" data-id="${id}">Delete test organisation</button>` : ''}</div></div>` : ''}`;
}
// Company administrator's Settings: organisation details, legal entities, brands, regions and areas.
const CO_SET = [['details', 'Organisation details'], ['entities', 'Legal entities'], ['brands', 'Brands'], ['regions', 'Regions and areas']];
function vCoSettings(tab) {
  const id = myCo(); if (!CO_SET.some(([k]) => k === tab)) tab = 'details';
  const body = { details: (x) => detailsPanel(x) + sectorsPanel(x), entities: entityPanel, brands: (x) => structurePanel(x, 'brand'), regions: (x) => structurePanel(x, 'region') }[tab](id);
  return `<div class="page"><nav class="tabs" style="margin:0 0 16px">${CO_SET.map(([k, l]) => `<a href="#/settings/${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>${body}</div>`;
}
// People: company administrators, managers (sites and/or brand, region or area) and staff.
function peoplePanel(id) {
  const inv = rows('portal_invites').filter((i) => i.client_id === id).sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email));
  const portal = location.origin + location.pathname, canP = PEOPLE_OK();
  const looks = (i) => i.role === 'client_admin' ? 'Whole organisation' : i.role === 'manager' ? [mgrSiteIds(i.id).map(sName).filter(Boolean).join(', '), unitPath(i.unit_id)].filter(Boolean).join(' · ') || '<span class="tag warn">Nothing assigned</span>' : esc(sName(i.site_id) || 'All sites');
  return `<div class="panel"><div class="sect"><div><h3>Company administrators, managers and staff</h3><p class="hint">${canP ? '' : '<b>The company administrator adds the company\'s managers and staff.</b> '}Company administrators run the whole organisation. Site managers look after their sites (and any brand, region or area given to them): they close actions, upload certificates, record sign-offs and add staff. Staff see their site and sign. New people get an invitation email. Portal address: <b>${esc(portal)}</b> <button class="btn sm" data-act="copy" data-v="${esc(portal)}">Copy</button></p></div>${canP ? `<button class="btn sm pri" data-act="invite" data-client="${id}">+ Add person</button>` : !hasCoAdmin(id) && !CO() ? `<button class="btn sm pri" data-act="invite" data-client="${id}" data-role="client_admin">+ Add company administrator</button>` : ''}</div>
  ${inv.length ? `<div class="tw"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Looks after</th><th>Job title</th><th>Status</th><th></th></tr></thead><tbody>${inv.map((i) => { const j = joinedEmail(i.email); return `<tr><td data-l="Name">${esc(i.full_name || '—')}</td><td data-l="Email">${esc(i.email)}</td><td data-l="Role">${canP ? sel(`portal_invites|${i.id}|role`, i.role, [['client_admin', 'Company administrator'], ['manager', 'Site manager'], ['staff', 'Staff']], '') : esc(ROLE[i.role] || i.role)}</td>
  <td data-l="Looks after">${i.role === 'manager' ? `${looks(i)}${canP ? ` <button class="btn sm ghost" data-act="mgrEdit" data-id="${i.id}">Change</button>` : ''}` : i.role === 'client_admin' || !canP ? looks(i) : sel(`portal_invites|${i.id}|site_id`, i.site_id || '', [['', 'All sites']].concat(liveSites(id).map((x) => [x.id, x.name])), '')}</td><td data-l="Job title">${esc(i.job_title || '—')}</td><td data-l="Status">${j ? '<span class="tag ok">Joined</span>' : '<span class="tag">Invited</span>'}</td>
  <td><div class="row" style="flex-wrap:nowrap">${canP || !CO() ? `<button class="btn sm ghost" data-act="reinvite" data-id="${i.id}">${j ? 'Send sign-in link' : 'Send invitation'}</button>` : ''}${SUPER() && j ? `<button class="btn sm ghost" data-act="pwReset" data-email="${esc(i.email)}">Reset password</button>` : ''}${canP ? `<button class="btn sm ghost" data-act="delInvite" data-id="${i.id}" aria-label="Remove access">Remove</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">Nobody yet. Add the company administrator first; they add their own managers and staff.</p>'}</div>`;
}

// ---------- site page ----------
// The form edits a draft (S.sf) and saves on Save, so nothing is half-saved on a phone.
// Certificates, service records, assessments, actions or sign-offs: such a site is archived, never deleted (also enforced by the database).
const hasHistory = (sid) => ['site_documents', 'service_jobs', 'assessments', 'actions', 'acknowledgements'].some((t) => rows(t).some((r) => r.site_id === sid));
const SF_KEYS = ['name', 'trading_name', 'address', 'legal_entity_id', 'business_type_id', 'site_contact', 'contact_email', 'phone', 'region_id', 'status'];
function vSite(id, cidNew) {
  const isNew = id === 'new', s = isNew ? null : byId('sites', id), cid = isNew ? (CO() ? myCo() : cidNew) : s?.client_id;
  if (!isNew && !s) return `<div class="page">${empty('Site not found', '')}</div>`;
  if (isNew && CO()) return `<div class="page">${empty('Sites are set up by Safetybiz', 'To add a new site, contact Safetybiz. You can appoint its manager once it is set up.', '<a class="btn" href="#/sites">Back to sites</a>')}</div>`;
  if (!S.sf || S.sf._id !== id) S.sf = { _id: id, client_id: cid, brands: isNew ? [] : siteBrands(id), ...Object.fromEntries(SF_KEYS.map((k) => [k, (s && s[k]) || (k === 'status' ? 'Pending setup' : '')])) };
  const f = S.sf, inp = (k, lbl, type = 'text', cls = '') => `<label${cls}>${lbl}<input id="sf-${k}" data-sf="${k}" type="${type}" value="${esc(f[k])}"></label>`;
  const ents = entities(cid), brands = brandsOf(cid), regs = regionOpts(cid);
  const openA = isNew ? [] : rows('actions').filter((x) => x.status !== 'Done' && actSite(x) === id), odA = openA.filter(isOd), c = isNew ? null : ccTotals([id]);
  const ras = isNew ? [] : rows('assessments').filter((a) => a.site_id === id).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  const tile = (n, l, href, al) => `<a class="stat${al && n ? ' alert' : ''}" href="${href}" style="text-decoration:none;color:inherit"><span>${l}</span><b>${n}</b></a>`;
  return `<div class="page"><a class="btn sm ghost" href="${CO() ? '#/sites' : `#/client/${cid}/sites`}">← ${CO() ? 'Sites' : esc(cName(cid))}</a>
  <div class="sect" style="margin-top:8px"><div><h2>${isNew ? 'Add a site' : esc(s.name)} ${isNew ? '' : siteStatus(s)}</h2>${isNew ? '' : `<p class="hint">${esc(s.address || 'No address recorded')}</p>`}</div>${isNew ? '' : `<div class="row"><a class="btn" href="#/compliance/${id}">Certificates</a></div>`}</div>
  ${isNew ? '' : `<div class="stats">${tile(c.Valid, 'Certificates valid', `#/compliance/${id}`)}${tile(c['Due soon'], 'Due in 30 days', `#/compliance/${id}`, 1)}${tile(c.Expired, 'Expired', `#/compliance/${id}`, 1)}${tile(c.Missing, 'Missing', `#/compliance/${id}`, 1)}${tile(openA.length, 'Open actions', '#/actions')}${tile(odA.length, 'Overdue actions', '#/actions', 1)}</div>`}
  <div class="panel"><h3 style="font-size:16px;margin-bottom:12px">Site details</h3><div class="g2">
  ${inp('name', 'Site name')}${inp('trading_name', 'Trading name (if different)')}
  <label class="full">Physical address<textarea id="sf-address" data-sf="address" style="min-height:52px">${esc(f.address)}</textarea></label>
  <label>Legal entity<select id="sf-legal_entity_id" data-sf="legal_entity_id"><option value="">Not set</option>${ents.map((e) => `<option value="${e.id}"${f.legal_entity_id === e.id ? ' selected' : ''}>${esc(e.name)} — ${entLine(e)}</option>`).join('')}<option value="__new">+ Add a legal entity…</option></select></label>
  <label>Business type<select id="sf-business_type_id" data-sf="business_type_id"><option value="">Choose…</option>${rows('business_types').filter((b) => b.active || b.id === f.business_type_id).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)).map((b) => `<option value="${b.id}"${f.business_type_id === b.id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>${!isNew && s.business_activity ? `<span class="hint">Previously recorded: ${esc(s.business_activity)}</span>` : ''}</label>
  ${inp('site_contact', 'Site contact (day to day)')}${inp('contact_email', 'Site contact email', 'email')}${inp('phone', 'Phone')}
  <label>Status<select id="sf-status" data-sf="status">${['Pending setup', 'Open', 'Temporarily closed', 'Archived'].map((v) => `<option${f.status === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
  ${brands.length ? `<div class="full"><label>Brands at this site (optional, any number)</label><div class="row" style="margin-top:6px">${brands.map((b) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:5px 11px"><input type="checkbox" data-sf="brand" value="${b.id}"${f.brands.includes(b.id) ? ' checked' : ''}> ${esc(b.name)}</label>`).join('')}</div></div>` : ''}
  ${regs.length > 1 ? `<label>Region (optional)<select id="sf-region_id" data-sf="region_id">${regs.map(([v, t]) => `<option value="${v}"${f.region_id === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
  </div>${f.status === 'Archived' ? '<p class="hint">Archived: hidden from lists, pickers and totals. Its certificates, assessments, sign-offs and actions stay readable.</p>' : ''}
  <div class="row" style="margin-top:14px"><button class="btn pri" data-act="siteSave">${isNew ? 'Add site' : 'Save changes'}</button>${isNew ? '' : '<button class="btn ghost" data-act="siteReset">Discard changes</button>'}${!isNew && !CO() && !hasHistory(id) ? `<button class="btn dng sp" data-act="delSite" data-id="${id}">Delete site</button>` : ''}</div>${!isNew && hasHistory(id) && f.status !== 'Archived' ? '<p class="hint">This site has compliance records. To close it, set Status to Archived: it is hidden from lists and totals and its records are kept.</p>' : ''}</div>
  ${isNew ? '<p class="hint">New sites start as <b>Pending setup</b> and open when a site manager is appointed.</p>' : siteMgrPanel(s)}
  ${isNew ? '' : `<div class="panel"><div class="sect"><h3>Risk assessments at this site</h3><a class="btn sm" href="#/ras">All risk assessments</a></div>${ras.length ? ras.map((a) => `<a class="li" href="#/ra/${a.id}/details">${statusTag(a.status)}<span style="flex:1"><b>${esc(a.title || 'Untitled')}</b><br><span class="muted">${a.published_version ? 'Published v' + a.published_version : 'Not published'} · renewal ${fd(a.review_date)}${a.master_id ? ' · from a master' : ''}</span></span></a>`).join('') : '<p class="muted" style="margin:0">None yet.</p>'}</div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Food hygiene rating</h3>${fhrsChip(s)} <a class="btn sm" href="#/compliance/${id}">Manage on the certificates page</a></div>`}</div>`;
}
function siteMgrPanel(s) {
  const ms = siteMgrs(s.id), avail = rows('portal_invites').filter((i) => i.client_id === s.client_id && i.role === 'manager' && !ms.includes(i));
  return `<div class="panel"><div class="sect"><div><h3>Site managers</h3><p class="hint">Every open site needs at least one manager with a user account. A manager can look after several sites.</p></div></div>
  ${s.status === 'Pending setup' ? '<p style="margin:0 0 10px"><span class="tag warn">Pending setup</span> Appoint a manager to open this site. Its records stay available meanwhile.</p>' : ''}
  ${ms.map((i) => `<div class="li"><span style="flex:1"><b>${esc(i.full_name || i.email)}</b><br><span class="muted">${esc(i.email)}${joinedEmail(i.email) ? '' : ' · invited, not signed in yet'}</span></span><button class="btn sm ghost" data-act="smDel" data-s="${s.id}" data-i="${i.id}">Remove</button></div>`).join('') || '<p class="muted" style="margin:0">No manager yet.</p>'}
  <div class="row" style="margin-top:12px">${avail.length ? `<select id="sm-add" style="width:auto;max-width:280px">${avail.map((i) => `<option value="${i.id}">${esc(i.full_name || i.email)}</option>`).join('')}</select><button class="btn sm" data-act="smAdd" data-s="${s.id}">Assign</button>` : ''}${PEOPLE_OK() ? `<button class="btn sm pri" data-act="invite" data-client="${s.client_id}" data-role="manager" data-site="${s.id}">+ New manager</button>` : ''}</div></div>`;
}
async function siteSave() {
  const f = S.sf, name = (f.name || '').trim(); if (!name) return toast('Enter the site name', true);
  if (f.contact_email && !/^\S+@\S+\.\S+$/.test(f.contact_email)) return toast('Enter a valid site contact email', true);
  const row = Object.fromEntries(SF_KEYS.map((k) => [k, typeof f[k] === 'string' ? f[k].trim() || null : f[k] || null]));
  row.name = name; row.status = f.status || 'Pending setup';
  try {
    let id = f._id;
    if (id === 'new') { row.client_id = f.client_id; await ins('sites', row); id = row.id; }
    else await upd('sites', id, row);
    const have = siteBrands(id), want = f.brands;
    for (const b of have.filter((x) => !want.includes(x))) { await queue(() => sb.from('site_brands').delete().eq('site_id', id).eq('brand_id', b)); D.site_brands = rows('site_brands').filter((x) => !(x.site_id === id && x.brand_id === b)); }
    for (const b of want.filter((x) => !have.includes(x))) { const r = { site_id: id, brand_id: b }; await queue(() => sb.from('site_brands').insert(r)); rows('site_brands').push(r); }
    const fresh = await fetchAll('sites', '*', (q) => q.eq('id', id)); if (fresh[0]) D.sites = rows('sites').filter((x) => x.id !== id).concat(fresh);
    S.sf = null; toast(f._id === 'new' ? 'Site added' : 'Saved');
    if (f._id === 'new') location.hash = '#/site/' + id; else window.__render();
  } catch (e) { toast(niceError(e), true); }
}
function inviteModal(clientId, role = 'staff', siteId = '') {
  const sites = liveSites(clientId);
  openModal(`<h3>Add a person — ${esc(cName(clientId))}</h3><div class="g2"><label>Full name<input id="iv-n"></label><label>Email<input id="iv-e" type="email"></label><label>Job title<input id="iv-j"></label>
  <label>Role<select id="iv-r"><option value="client_admin"${role === 'client_admin' ? ' selected' : ''}>Company administrator — runs the whole organisation</option>${PEOPLE_OK() ? `<option value="manager"${role === 'manager' ? ' selected' : ''}>Site manager — their sites, brand, region or area</option><option value="staff"${role === 'staff' ? ' selected' : ''}>Staff — reads and signs</option>` : ''}</select></label>
  <label class="full" id="iv-sl">Site<select id="iv-s"><option value="">— Choose their site —</option>${sites.map((x) => `<option value="${x.id}"${x.id === siteId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="all">All sites</option></select></label>
  <div class="full" id="iv-ml" style="display:none"><label>Sites they manage</label><div class="row" style="margin-top:6px" id="iv-ms">${sites.map((x) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:5px 11px"><input type="checkbox" value="${x.id}"${x.id === siteId ? ' checked' : ''}> ${esc(x.name)}${x.status === 'Pending setup' ? ' <span class="muted">(pending)</span>' : ''}</label>`).join('') || '<span class="muted">No sites yet.</span>'}</div>
  ${units(clientId).length ? `<label style="margin-top:10px">Also looks after a brand, region or area (optional)<select id="iv-u"><option value="">— None —</option>${unitOpts(clientId).slice(1).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></label>` : ''}</div></div>
  <p class="hint">They get an invitation email. They can sign in with an email link, and set a password if they want one.</p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="inviteSave" data-client="${clientId}">Add and send invitation</button></div>`);
  const sync = () => { const m = $('#iv-r').value; $('#iv-ml').style.display = m === 'manager' ? '' : 'none'; $('#iv-sl').style.display = m === 'staff' ? '' : 'none'; };
  $('#iv-r').onchange = sync; sync();
}
// Change which sites (and brand, region or area) a manager looks after.
function mgrEditModal(iid) {
  const i = byId('portal_invites', iid), cid = i.client_id, have = new Set(mgrSiteIds(iid));
  openModal(`<h3>${esc(i.full_name || i.email)} — what they look after</h3><label>Sites they manage</label><div class="row" style="margin:6px 0 12px" id="me-ms">${liveSites(cid).map((x) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:5px 11px"><input type="checkbox" value="${x.id}"${have.has(x.id) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
  ${units(cid).length ? `<label>Brand, region or area (optional)<select id="me-u"><option value="">— None —</option>${unitOpts(cid).slice(1).map(([v, t]) => `<option value="${v}"${i.unit_id === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
  <p class="hint">Removing the last manager from an open site returns it to Pending setup.</p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="mgrEditSave" data-id="${iid}">Save</button></div>`);
}
async function setMgrSites(iid, want) {
  const have = mgrSiteIds(iid), touched = [...new Set([...have, ...want])];
  for (const sid of have.filter((x) => !want.includes(x))) { await queue(() => sb.from('site_managers').delete().eq('site_id', sid).eq('invite_id', iid)); D.site_managers = rows('site_managers').filter((m) => !(m.site_id === sid && m.invite_id === iid)); }
  for (const sid of want.filter((x) => !have.includes(x))) { const r = { site_id: sid, invite_id: iid }; await queue(() => sb.from('site_managers').insert(r)); rows('site_managers').push(r); }
  if (touched.length) await refreshSites(touched);
}

// ---------- assessments ----------
function raTable(list) {
  const allOn = list.length && list.every((a) => S.sel.has(a.id));
  return `${S.sel.size ? `<div class="bulk"><b>${S.sel.size} selected</b><button class="btn sm pri" data-act="copyMany">Copy to other sites</button><button class="btn sm ghost" data-act="selClear">Clear</button></div>` : ''}<div class="tw"><table class="stack"><thead><tr><th class="ck"><input type="checkbox" data-act="selAll" data-ids="${list.map((a) => a.id).join(',')}"${allOn ? ' checked' : ''} aria-label="Select all"></th><th>Name</th><th>Client · site</th><th>Published</th><th>Status</th><th>Risk rating</th><th>Renewal date</th><th>Sign-offs</th></tr></thead><tbody>${list.map((a) => {
    const n = raAcks(a.id).filter((k) => k.version === a.published_version).length, aud = a.published_version ? audienceFor(a).length : 0;
    return `<tr class="click${S.sel.has(a.id) ? ' on' : ''}" data-go="ra/${a.id}/details"><td class="ck"><input type="checkbox" data-act="selRA" data-id="${a.id}"${S.sel.has(a.id) ? ' checked' : ''} aria-label="Select"></td><td data-l="Name"><a href="#/ra/${a.id}/details"><b>${esc(a.title || 'Untitled')}</b></a><br><span class="muted">${esc(a.ref)}</span></td><td data-l="Client · site">${esc(cName(a.client_id))}<br><span class="muted">${esc(raWhere(a))}</span></td><td data-l="Published">${a.is_master ? `<span class="tag k-brand">Brand master</span><br><span class="muted">${copiesOf(a.id).length} site copies</span>` : pubTag(a)}${a.master_id ? '<br><span class="muted">From brand master</span>' : ''}</td><td data-l="Status">${statusTag(a.status)}</td><td data-l="Risk rating">${ratingLine(a)}</td><td data-l="Renewal date" class="${a.review_date && a.review_date < today() ? 'od-t' : ''}">${fd(a.review_date)}</td><td data-l="Sign-offs">${a.published_version ? `${n}${aud ? ' of ' + aud : ''} on v${a.published_version}` : '—'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function vRAs() {
  const q = S.q.toLowerCase();
  const list = [...rows('assessments')].filter((a) => !a.is_template && (!S.fClient || a.client_id === S.fClient) && (!S.fStatus || a.status === S.fStatus) && (!q || [a.title, a.ref, cName(a.client_id), sName(a.site_id)].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  return `<div class="page">${CO() && !S.asCo ? rtRequiredPanel() : ''}<div class="panel" style="margin-bottom:16px"><div class="row"><input id="ras-q" type="search" placeholder="Search by name, ref, client or site…" value="${esc(S.q)}" data-ui="q" style="max-width:340px">
  ${CO() ? '' : `<select id="ras-c" data-ui="fClient" style="width:auto"><option value="">All clients</option>${rows('clients').map((c) => `<option value="${c.id}"${S.fClient === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`}
  <select id="ras-s" data-ui="fStatus" style="width:auto"><option value="">All statuses</option>${STATUSES.map((s) => `<option${S.fStatus === s ? ' selected' : ''}>${s}</option>`).join('')}</select>
  <button class="btn pri sp" data-act="newRA">+ Create risk assessment</button></div></div>
  <div class="sect"><h2>${list.length} risk assessment${list.length === 1 ? '' : 's'}</h2></div>
  ${list.length ? raTable(list) : empty(rows('assessments').length ? 'Nothing matches' : 'No risk assessments yet', rows('clients').length ? 'Create one for a client site, then pick hazards and controls from your registers.' : 'Onboard a client first.', rows('clients').length ? '<button class="btn pri" data-act="newRA">+ Create risk assessment</button>' : '<button class="btn pri" data-act="onboard">+ Onboard client</button>')}</div>`;
}
// Business type of a site (configurable list; each type maps to a topic library sector).
const siteType = (sid) => byId('business_types', byId('sites', sid)?.business_type_id);
const btTopics = (bt) => (bt?.sector ? rows('topic_library').filter((t) => t.active && t.sector === bt.sector) : []);
const btIds = (bt, tbl, key) => new Set(rows(tbl).filter((l) => btTopics(bt).some((t) => t.id === l.topic_id)).map((l) => l[key]));
// Topics for the site's business type are suggested first; every topic stays available and everything is editable afterwards.
function topicOptions(sel, bt) {
  const g = {}; rows('topic_library').filter((t) => t.active).forEach((t) => (g[t.sector] ||= []).push(t));
  const og = (label, list) => `<optgroup label="${esc(label)}">${list.sort((a, b) => a.title.localeCompare(b.title)).map((t) => `<option value="t:${t.id}"${t.id === sel ? ' selected' : ''}>${esc(t.title)}</option>`).join('')}</optgroup>`;
  const sug = bt?.sector && g[bt.sector] ? og(`★ Suggested for ${bt.name}`, g[bt.sector]) : '';
  return sug + Object.keys(g).sort().filter((x) => !sug || x !== bt.sector).map((x) => og(`Topic library — ${x}`, g[x])).join('');
}
function newRAModal(clientId, topicId, siteId) {
  if (!rows('clients').length) return onboardModal();
  const cid = clientId || rows('clients')[0].id;
  openModal(`<h3>Create risk assessment</h3><div class="g2"><label class="full">Name<input id="nr-t" placeholder="e.g. In house maintenance"></label>
  <label>Client<select id="nr-c">${rows('clients').map((c) => `<option value="${c.id}"${c.id === cid ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
  <label>Site<select id="nr-s">${siteOrBrandOpts(cid)}</select></label>
  <label class="full">Start from<select id="nr-from"></select></label></div>
  <p class="hint" id="nr-hint"></p>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="newRASave">Create</button></div>`);
  const fromOpts = () => { const cur = $('#nr-from').value || (topicId ? 't:' + topicId : ''), bt = siteType($('#nr-s').value);
    $('#nr-from').innerHTML = `<option value="">A blank assessment</option>${topicOptions(cur.startsWith('t:') ? cur.slice(2) : '', bt)}<optgroup label="Copy an existing assessment">${[...rows('assessments')].filter((a) => !a.is_template).sort((a, b) => (a.title || '').localeCompare(b.title || '')).map((a) => `<option value="a:${a.id}"${cur === 'a:' + a.id ? ' selected' : ''}>${esc(a.title || 'Untitled')} (${esc(cName(a.client_id))} · ${esc(raWhere(a))})</option>`).join('')}</optgroup>`;
    $('#nr-hint').innerHTML = `${bt?.sector ? `Topics for <b>${esc(bt.name)}</b> are suggested first. ` : ''}A topic brings in its description, people exposed, hazards, controls and ratings for you to review and adjust. Copying an assessment does the same, without actions, audits or sign-offs.`; };
  fromOpts();
  $('#nr-from').onchange = (e) => { const v = e.target.value; if (!$('#nr-t').value.trim() && v.startsWith('t:')) $('#nr-t').value = byId('topic_library', v.slice(2))?.title || ''; };
  if (topicId) $('#nr-t').value = byId('topic_library', topicId)?.title || '';
  if (siteId && $('#nr-s').querySelector(`option[value="${siteId}"]`)) { $('#nr-s').value = siteId; fromOpts(); }
  $('#nr-c').onchange = (e) => { $('#nr-s').innerHTML = siteOrBrandOpts(e.target.value); fromOpts(); };
  $('#nr-s').onchange = fromOpts;
}
// Only Safetybiz creates masters (organisation-wide or for a brand); organisations create site assessments.
function siteOrBrandOpts(cid) {
  const brands = brandsOf(cid);
  return `<optgroup label="Sites">${liveSites(cid).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</optgroup>${CO() ? '' : `<optgroup label="Master — copied to sites, managed by Safetybiz"><option value="o:${cid}">★ Whole organisation — master</option>${brands.map((b) => `<option value="m:${b.id}">★ ${esc(b.name)} — brand master</option>`).join('')}</optgroup>`}`;
}
async function newRASave() {
  const fv = $('#nr-from').value, from = fv.startsWith('a:') ? byId('assessments', fv.slice(2)) : fv.startsWith('t:') ? byId('topic_library', fv.slice(2)) : null, isTopic = fv.startsWith('t:');
  const sv = $('#nr-s').value, brand = sv.startsWith('m:') ? byId('org_units', sv.slice(2)) : null, org = sv.startsWith('o:') ? byId('clients', sv.slice(2)) : null, site = brand || org ? null : byId('sites', sv);
  if (!site && !brand && !org) return toast('Choose a site', true);
  const a = { id: uid(), ref: newRef(), title: $('#nr-t').value.trim() || from?.title || '', client_id: org ? org.id : (site || brand).client_id, site_id: site ? site.id : null, is_master: !!(brand || org), unit_id: brand ? brand.id : null, status: 'Draft', assessor: S.me.full_name || '', assessment_date: today(), review_date: addDays(today(), 365),
    topic_id: isTopic ? from.id : from?.topic_id || null, description: from?.description || null, people_exposed: from ? [...from.people_exposed] : ['Colleagues'], init_l: from?.init_l || 0, init_s: from?.init_s || 0, res_l: from?.res_l || 0, res_s: from?.res_s || 0, published_version: 0, updated_at: nowIso() };
  closeModal();
  try {
    await ins('assessments', a);
    if (from && isTopic) {
      // Each topic control goes under the first topic hazard it is linked to in the registers; others become general controls.
      const tH = rows('topic_hazards').filter((l) => l.topic_id === from.id).sort((x, y) => x.sort - y.sort), hmap = {};
      tH.forEach((l, i) => { const r = byId('hazard_register', l.hazard_id); if (!r) return; hmap[r.id] = uid(); ins('assessment_hazards', { id: hmap[r.id], assessment_id: a.id, register_id: r.id, title: r.title, category: r.category, description: r.description, sort: i }); });
      rows('topic_controls').filter((l) => l.topic_id === from.id).sort((x, y) => x.sort - y.sort).forEach((l, i) => {
        const r = byId('control_register', l.control_id); if (!r) return;
        const owner = tH.find((t) => hmap[t.hazard_id] && rows('hazard_register_controls').some((x) => x.hazard_id === t.hazard_id && x.control_id === r.id));
        ins('assessment_controls', { assessment_id: a.id, assessment_hazard_id: owner ? hmap[owner.hazard_id] : null, register_id: r.id, title: r.title, description: r.description, type: r.type, state: 'In place', sort: i });
      });
    } else if (from) {
      const hmap = {};
      for (const h of raHz(from.id)) { hmap[h.id] = uid(); ins('assessment_hazards', { id: hmap[h.id], assessment_id: a.id, register_id: h.register_id, title: h.title, category: h.category, description: h.description, risk_l: h.risk_l || 0, risk_s: h.risk_s || 0, people_affected: [...(h.people_affected || [])], sort: h.sort }); }
      for (const c of raCtl(from.id)) ins('assessment_controls', { assessment_id: a.id, assessment_hazard_id: hmap[c.assessment_hazard_id] || null, register_id: c.register_id, title: c.title, description: c.description, type: c.type, state: c.state, sort: c.sort });
    }
    location.hash = `#/ra/${a.id}/${from ? 'details' : 'hazards'}`;
  } catch (e) { /* shown */ }
}

function vRA(id, tab) {
  const a = byId('assessments', id); if (!a) return `<div class="page">${empty('Risk assessment not found', '')}</div>`;
  if (a.is_template) return vTpl(a, tab);
  const tabs = a.is_master
    ? (CO() ? [['mview', 'Master (managed by Safetybiz)'], ['brandsites', 'Sites using it', copiesOf(id).length]]
      : [['details', 'Details'], ['hazards', 'Hazards and controls', raHz(id).length], ['rating', 'Overall rating'], ['summary', 'Summary and approval'], ['brandsites', 'Sites using it', copiesOf(id).length], ['history', 'History']])
    : [['details', 'Details'], ['hazards', 'Hazards and controls', raHz(id).length], ['rating', 'Overall rating'], ['actions', 'Actions', raActs(id).filter((x) => x.status !== 'Done').length], ['audits', 'Audits', rows('audits').filter((u) => u.assessment_id === id).length], ['summary', 'Summary and approval'], ['publish', 'Publish and sign-offs', raAcks(id).length], ['history', 'History']];
  if (tab === 'controls') tab = 'hazards';
  if (a.is_master && ['actions', 'audits', 'publish'].includes(tab)) tab = 'brandsites';
  if (a.is_master && CO() && tab !== 'brandsites') tab = 'mview';
  const fn = { details: tDetails, hazards: tHazards, controls: tHazards, rating: tRating, summary: tSummary, actions: tActions, audits: tAudits, publish: tPublish, history: tHistory, brandsites: tBrandSites, mview: tMasterView }[tab] || tDetails;
  if (a.kind === 'coshh') tabs[1][1] = 'Substances and controls';
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/ras">← Risk assessments</a><div class="row sp"><button class="btn sm" data-act="pdf" data-id="${id}">Export PDF</button><button class="btn sm" data-act="dupRA" data-id="${id}">Copy to other sites</button>${(a.is_master && CO()) || (MGR() && a.published_version) ? '' : `<button class="btn sm dng" data-act="delRA" data-id="${id}">Delete</button>`}</div></div>
  <h2>${esc(a.title || 'Untitled risk assessment')}</h2><div class="meta"><b style="color:var(--ink)">${esc(a.ref)}</b><span>${esc(cName(a.client_id))} · ${esc(raWhere(a))}</span>${a.is_master ? '<span class="tag k-brand">Brand master</span>' : statusTag(a.status) + pubTag(a)}${a.master_id && byId('assessments', a.master_id) ? `<a class="tag" href="#/ra/${a.master_id}/brandsites">From brand master</a>` : ''}${raTplMeta(a)}${(() => { const k = raK(a); return `<span>Flagged <b style="color:${k.f ? 'var(--vh)' : 'var(--ink)'}">${k.f}</b></span><span>Actions <b style="color:var(--ink)">${raActs(a.id).filter((x) => x.status !== 'Done').length}</b></span>`; })()}${a.is_master ? '' : signChip(a)}<span>Renewal <b class="${a.review_date && a.review_date < today() ? 'od-t' : ''}">${fd(a.review_date)}</b></span></div>
  <nav class="tabs">${tabs.map(([k, l, n]) => `<a href="#/ra/${id}/${k}" class="${tab === k ? 'on' : ''}">${l}${n != null ? `<span class="n">${n}</span>` : ''}</a>`).join('')}</nav></div><div class="page">${raTplBanner(a)}${fn(a)}</div>`;
}
// A template's working copy: the same editor, with Versions, Issued to and Site assessments instead of publishing to staff.
function vTpl(a, tab) {
  const tabs = tplTabs(a), id = a.id, ro = CO() && a.client_id !== myCo();
  if (tab === 'controls') tab = 'hazards';
  if (!tabs.some(([k]) => k === tab)) tab = 'details';
  const fn = { details: tTplDetails, hazards: tHazards, rating: tRating, versions: tVersions, issued: tIssued, sites: tTplSites, history: tHistory }[tab];
  return `<div class="head"><div class="row"><a class="btn sm ghost" href="#/templates">← Template library</a><div class="row sp">${!a.published_version && !ro ? `<button class="btn sm dng" data-act="delRA" data-id="${id}">Delete draft</button>` : ''}<a class="btn sm pri" href="#/ra/${id}/versions">Publish…</a></div></div>
  <h2>${esc(a.title || 'Untitled template')}</h2><div class="meta">${tplHead(a)}</div>
  <nav class="tabs">${tabs.map(([k, l, n]) => `<a href="#/ra/${id}/${k}" class="${tab === k ? 'on' : ''}">${l}${n != null ? `<span class="n">${n}</span>` : ''}</a>`).join('')}</nav></div><div class="page">${fn(a)}</div>`;
}
function tDetails(a) {
  const id = a.id, ppl = a.people_exposed || [], extra = ppl.filter((p) => !PEOPLE.includes(p));
  return `<div class="panel"><div class="g2">${field(`assessments|${id}|title`, a.title, 'Name of the risk assessment', 'text', ' class="full"')}
  ${a.is_master || raLocked(a) ? `<label>Client<input value="${esc(cName(a.client_id))}" disabled></label><label>${a.is_master ? 'Applies to' : 'Site'}<input value="${esc(raWhere(a))}" disabled></label>${a.is_master ? '' : `<p class="hint full" style="margin:-4px 0 0">Published or signed, so its organisation and site are fixed and its history is kept. To use it elsewhere, <a href="#" data-act="dupRA" data-id="${id}">copy it to the other site</a>${a.status === 'Archived' ? '.' : ', then set this one\'s Status to Archived.'}</p>`}` : sel(`assessments|${id}|client_id`, a.client_id, rows('clients').map((c) => [c.id, c.name]), 'Client') + sel(`assessments|${id}|site_id`, a.site_id, clientSites(a.client_id).filter((s) => isOpen(s) || s.id === a.site_id).map((s) => [s.id, s.name]), 'Site')}
  ${area(`assessments|${id}|description`, a.description, 'Description — what this assessment covers', ' class="full"')}
  <div class="full"><label>People exposed</label><div class="row" style="margin-top:6px">${PEOPLE.concat(extra).map((p) => `<label class="chk" style="border:1px solid var(--line);border-radius:20px;padding:6px 12px;background:${ppl.includes(p) ? 'var(--soft)' : '#fff'}"><input type="checkbox" data-act="ppl" data-v="${esc(p)}"${ppl.includes(p) ? ' checked' : ''}> ${esc(p)}</label>`).join('')}
  <input id="ppl-new" placeholder="Add other…" style="width:180px"><button class="btn sm" data-act="pplAdd">Add</button></div></div>
  ${field(`assessments|${id}|assessor`, a.assessor, 'Prepared by')}${field(`assessments|${id}|accompanied_by`, a.accompanied_by, 'Accompanied by')}${sel(`assessments|${id}|status`, a.status, STATUSES, 'Status')}
  ${field(`assessments|${id}|assessment_date`, a.assessment_date, 'Conducted on', 'date')}${field(`assessments|${id}|review_date`, a.review_date, 'Renewal date', 'date')}
  ${area(`assessments|${id}|notes`, a.notes, CO() ? 'Notes (not shown to staff)' : 'Internal notes (not shown to the client)', ' class="full"')}</div></div>
  <p class="hint">Next: pick the <a href="#/ra/${id}/hazards">hazards and their controls</a>.</p>`;
}
const hzCtl = (aid, hid) => raCtl(aid).filter((c) => (c.assessment_hazard_id || null) === (hid || null));
const genCtl = (a) => { const hz = raHz(a.id); return raCtl(a.id).filter((c) => !c.assessment_hazard_id || !hz.some((h) => h.id === c.assessment_hazard_id)); };
// Whole-assessment score: a hazard with no controls counts as flagged.
const raK = (a) => raScore(raHz(a.id).map((h) => ({ controls: hzCtl(a.id, h.id) })), genCtl(a));
// How a hazard stands: no controls / controls not in place (red), not rated (amber), or fine.
function hzState(a, h) {
  const cs = hzCtl(a.id, h.id), k = ctlScore(cs), rs = (h.risk_l || 0) * (h.risk_s || 0);
  const uc = cs.filter((c) => c.tpl_item_id && !c.confirmed).length;
  const why = !cs.length ? 'No controls' : k.f ? `${k.f} not in place` : uc ? `${uc} to confirm` : !rs ? 'Not rated' : '';
  return { cs, k, rs, why, cls: !cs.length || k.f ? 'bad' : uc || !rs ? 'warn' : 'ok' };
}
const hzOpenSet = (a, hz) => (S.hzOpen[a.id] ||= new Set(hz.length <= 4 ? hz.map((h) => h.id) : []));
function suggestedFor(a, h) {
  if (!h.register_id) return [];
  const have = new Set(hzCtl(a.id, h.id).map((c) => c.register_id).filter(Boolean));
  return rows('hazard_register_controls').filter((l) => l.hazard_id === h.register_id && !have.has(l.control_id)).map((l) => byId('control_register', l.control_id)).filter((c) => c && c.active);
}
function ctlRow(a, c) {
  const act = rows('actions').find((x) => x.assessment_control_id === c.id);
  return `<div class="cbox${c.tpl_item_id && !c.confirmed ? ' uc' : ''}">${ctlSrc(c)}<div class="ctl">${sel(`assessment_controls|${c.id}|type`, c.type, CTYPES, '')}<input id="c-${c.id}-t" data-b="assessment_controls|${c.id}|title" value="${esc(c.title)}" placeholder="Control measure" aria-label="Control measure">${a.is_template ? '<span></span><span></span>' : sel(`assessment_controls|${c.id}|state`, c.state, [['In place', 'Yes — in place'], ['Planned', 'No — not in place'], ['N/A', 'N/A']], '')}
  ${a.is_template ? '' : act ? `<a class="linked" href="#/ra/${a.id}/actions">✓ Action ${act.status === 'Done' ? 'done' : act.status.toLowerCase()}</a>` : c.state === 'Planned' ? `<button class="btn sm" data-act="ctlAct" data-id="${c.id}">Create action</button>` : '<span></span>'}<button class="btn sm ghost" data-act="delCtl" data-id="${c.id}" aria-label="Remove control">✕</button></div>
  <textarea id="c-${c.id}-d" data-b="assessment_controls|${c.id}|description" placeholder="Description (optional)" style="min-height:48px">${esc(c.description)}</textarea>
  <div style="margin-top:6px">${photoStrip('assessment_controls', c, false)}</div></div>`;
}
const RL = [[0, '–'], [1, '1 Rare'], [2, '2 Unlikely'], [3, '3 Possible'], [4, '4 Likely'], [5, '5 Almost certain']], RS = [[0, '–'], [1, '1 Negligible'], [2, '2 Minor'], [3, '3 Moderate'], [4, '4 Major'], [5, '5 Catastrophic']];
function hzMeta(a, h) {
  const rs = (h.risk_l || 0) * (h.risk_s || 0), pa = h.people_affected || [], acts = raActs(a.id).filter((x) => x.assessment_hazard_id === h.id);
  return `<div class="hzm"><div><h4>Risk score</h4><div class="row" style="flex-wrap:nowrap">${sel(`assessment_hazards|${h.id}|risk_l`, h.risk_l || 0, RL, '')}<span>×</span>${sel(`assessment_hazards|${h.id}|risk_s`, h.risk_s || 0, RS, '')}</div><div style="margin-top:6px">${chip(rs)}</div><p class="hint" style="margin-top:4px">Likelihood × severity, with the controls above in place.</p></div>
  <div><h4>Person affected</h4><div class="row">${PEOPLE.slice(0, 9).concat(pa.filter((p) => !PEOPLE.slice(0, 9).includes(p))).map((p) => `<button class="chipbtn${pa.includes(p) ? ' on' : ''}" data-act="hzPpl" data-h="${h.id}" data-v="${esc(p)}">${pa.includes(p) ? '✓ ' : ''}${esc(p)}</button>`).join('')}</div></div>
  <div class="full"><div class="row"><h4>Actions <span class="muted">(${acts.length})</span></h4><button class="btn sm sp" data-act="addAct" data-h="${h.id}">+ Add action</button></div>
  ${acts.length ? acts.map((x) => `<div class="li" style="padding:6px 0"><span class="tag ${x.status === 'Done' ? 'ok' : isOd(x) ? 'bad' : ''}">${esc(x.status)}</span><span style="flex:1"><b>${esc(x.title || 'Untitled action')}</b><br><span class="muted">${esc(x.owner || 'No owner')} · due ${fd(x.due_date)}</span>${photoStrip('actions', x, false)}</span></div>`).join('') + `<a class="hint" href="#/ra/${a.id}/actions">Edit actions</a>` : '<p class="muted" style="margin:2px 0">No actions for this hazard.</p>'}</div></div>`;
}
function ctlBlock(a, h) {
  const list = hzCtl(a.id, h?.id), sug = h ? suggestedFor(a, h) : [], hid = h ? h.id : '';
  return `<div class="hzc"><div class="row" style="margin-bottom:8px"><h4 style="font-size:14.5px">Control measures ${h && !list.length ? '<span class="tag bad">No controls — flagged</span>' : `<span class="muted">${h ? ctlLabel(list) : '(' + list.length + ')'}</span>`}</h4><div class="row sp"><button class="btn sm" data-act="ctlPick" data-h="${hid}">Choose from control register</button><button class="btn sm pri" data-act="ctlNew" data-h="${hid}">+ Create control</button></div></div>
  ${sug.length ? `<div class="sugg"><div class="row" style="margin-bottom:6px"><b style="font-size:13px">Suggested for this hazard</b><button class="btn sm sp" data-act="ctlAddAll" data-h="${hid}">Add all ${sug.length}</button></div><div class="row">${sug.map((c) => `<button class="chipbtn" data-act="ctlAddReg" data-id="${c.id}" data-h="${hid}">+ ${esc(c.title)}</button>`).join('')}</div></div>` : ''}
  ${list.length ? list.map((c) => ctlRow(a, c)).join('') : `<p class="muted" style="margin:4px 0">No controls yet — choose from the control register or create one.</p>`}</div>`;
}
// Contents of the hazards: one chip per hazard, coloured by how it stands. Tap to jump there.
function hzIndex(a, hz) {
  const st = hz.map((h) => hzState(a, h)), prob = st.filter((x) => x.why).length;
  return `<div class="hzindex"><div class="row" style="margin-bottom:6px"><b>Contents</b><span class="muted">${hz.length} hazards${prob ? ` · <b style="color:var(--vh)">${prob} need${prob === 1 ? 's' : ''} attention</b>` : ' · all complete'}</span>
  <div class="row sp"><button class="btn sm${S.hzProb ? ' pri' : ''}" data-act="hzProb">${S.hzProb ? 'Showing problems only' : `Only problems (${prob})`}</button><button class="btn sm" data-act="hzAll" data-v="1">Expand all</button><button class="btn sm" data-act="hzAll" data-v="">Collapse all</button></div></div>
  <div class="hzchips">${hz.map((h, i) => `<button class="hzchip ${st[i].cls}" data-act="hzJump" data-h="${h.id}" title="${esc(h.title || 'Untitled hazard')}"><b>${i + 1}</b><span class="t">${esc(h.title || 'Untitled hazard')}</span><span class="s">${st[i].why || '✓'}</span></button>`).join('')}</div></div>`;
}
function hzCard(a, h, i) {
  const open = hzOpenSet(a, raHz(a.id)).has(h.id), st = hzState(a, h), acts = raActs(a.id).filter((x) => x.assessment_hazard_id === h.id && x.status !== 'Done').length;
  const nph = st.cs.reduce((n, c) => n + (c.photos || []).length, 0);
  return `<div class="hz${open ? '' : ' shut'}" id="hz-${h.id}"><div class="hzh"><button class="hn hnb" data-act="hzTog" data-h="${h.id}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'} hazard ${i + 1}">${open ? '▾' : '▸'} ${i + 1}</button><input class="t" id="h-${h.id}-t" data-b="assessment_hazards|${h.id}|title" value="${esc(h.title)}" placeholder="Hazard, e.g. Fire" aria-label="Hazard">${sel(`assessment_hazards|${h.id}|category`, h.category, CATS, '')}<button class="btn sm ghost" data-act="delHz" data-id="${h.id}">Remove</button></div>
  ${open ? `${a.kind === 'coshh' ? coshhBlock(a, h) : ''}<div style="margin-top:10px">${area(`assessment_hazards|${h.id}|description`, h.description, a.kind === 'coshh' ? 'Notes (storage, first aid, spills, disposal)' : 'Description')}</div>${ctlBlock(a, h)}${a.is_template ? '' : hzMeta(a, h)}`
    : `<div class="hzsum" data-act="hzTog" data-h="${h.id}">${st.why ? `<span class="tag ${st.cls === 'bad' ? 'bad' : 'warn'}">${esc(st.why)}</span>` : '<span class="tag ok">Complete</span>'}<span class="muted">${st.cs.length ? `${st.k.y} of ${st.k.n} controls in place` : 'No controls yet'}</span>${st.rs ? chip(st.rs, true) : ''}${acts ? `<span class="muted">· ${acts} open action${acts > 1 ? 's' : ''}</span>` : ''}${nph ? `<span class="muted">· ${nph} photo${nph > 1 ? 's' : ''}</span>` : ''}<span class="muted" style="margin-left:auto">Show</span></div>`}</div>`;
}
function tHazards(a) {
  const hz = raHz(a.id), gen = raCtl(a.id).filter((c) => !c.assessment_hazard_id || !hz.some((h) => h.id === c.assessment_hazard_id));
  if (a.kind === 'coshh') return `<div class="sect"><div><h2>Substances and controls</h2><p class="hint">One section per substance: link the exact product from the Substance register, how it is used and who is exposed, then the controls.${a.is_template ? ' Sites confirm each control for their own premises.' : ''}</p></div><div class="row"><button class="btn pri" data-act="rtSubAddOpen">+ Add substance</button></div></div>
  ${hz.length > 1 ? hzIndex(a, hz) : ''}${hz.map((h, i) => hzCard(a, h, i)).join('') || empty('No substances yet', 'Add each hazardous product used for this task or area.', '<button class="btn pri" data-act="rtSubAddOpen">+ Add substance</button>')}
  ${gen.length ? `<div class="hz"><div class="hzh" style="grid-template-columns:auto minmax(0,1fr)"><span class="hn">+</span><b style="font-size:16px">General controls</b></div>${ctlBlock(a, null)}</div>` : hz.length ? '<p class="hint"><a href="#" data-act="ctlNew" data-h="">+ Add a general control</a> that applies to every substance.</p>' : ''}`;
  return `<div class="sect"><div><h2>Hazards and controls</h2><p class="hint">Pick the hazards for this activity, then choose or create the controls for each one.</p></div><div class="row"><button class="btn" data-act="hzCustom">+ Custom hazard</button><button class="btn pri" data-act="hzPick">+ Add hazards from register</button></div></div>
  ${hz.length > 1 ? hzIndex(a, hz) : ''}
  ${hz.length ? hz.map((h, i) => [h, i]).filter(([h]) => !S.hzProb || hzState(a, h).why).map(([h, i]) => hzCard(a, h, i)).join('') + (S.hzProb && !hz.some((h) => hzState(a, h).why) ? '<p class="muted">Every hazard has its controls in place and a risk score. <a href="#" data-act="hzProb">Show all hazards</a></p>' : '')
    : empty('No hazards yet', 'Pick the hazards for this activity — for example Fire, Slips, trips and falls, Manual handling — from your hazard register, or add your own.', '<button class="btn pri" data-act="hzPick">+ Add hazards from register</button>')}
  ${gen.length ? `<div class="hz"><div class="hzh" style="grid-template-columns:auto minmax(0,1fr)"><span class="hn">+</span><b style="font-size:16px">General controls <span class="muted" style="font-weight:400">— apply to the whole activity</span></b></div>${ctlBlock(a, null)}</div>` : hz.length ? '<p class="hint"><a href="#" data-act="ctlNew" data-h="">+ Add a general control</a> that applies to the whole activity.</p>' : ''}
  ${hz.length ? `<p class="hint">Next: set the <a href="#/ra/${a.id}/rating">risk rating</a> without and with controls.</p>` : ''}`;
}
function tRating(a) {
  return `${ratingCard(a)}<div class="g2" style="margin-top:16px"><div class="panel"><h3 style="font-size:16px;margin-bottom:10px">Without controls</h3>${picker(a, 'init', 'pick')}</div><div class="panel"><h3 style="font-size:16px;margin-bottom:10px">With controls</h3>${picker(a, 'res', 'pick')}</div></div>
  <p class="hint">Score = likelihood × severity. 1–4 low, 5–9 medium, 10–16 high, 20–25 very high.</p>`;
}
function actionModal(a, hid) {
  const h = hid ? byId('assessment_hazards', hid) : null, r = h ? (h.risk_l || 0) * (h.risk_s || 0) : 0;
  openModal(`<h3>Raise an action${h ? ` — ${esc(h.title || 'hazard')}` : ''}</h3><div class="g2"><label class="full">What needs doing<textarea id="ac-t" style="min-height:70px" placeholder="e.g. Fit splash guards to both fryers"></textarea></label>
  <label>Owner<input id="ac-o" placeholder="Name"></label><label>Due date<input id="ac-d" type="date" value="${addDays(today(), r >= 10 ? 7 : 30)}"></label>
  <label>Priority<select id="ac-p">${PRI.map((p) => `<option${p === (r >= 20 ? 'Urgent' : r >= 10 ? 'High' : 'Medium') ? ' selected' : ''}>${p}</option>`).join('')}</select></label>
  <label>Hazard<select id="ac-h"><option value="">General</option>${raHz(a.id).map((x) => `<option value="${x.id}"${x.id === hid ? ' selected' : ''}>${esc(x.title || 'Untitled hazard')}</option>`).join('')}</select></label></div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="actSave">Raise action</button></div>`);
}
function tSummary(a) {
  const k = raK(a), v = a.locked_version || 0, sg = v ? raSigns(a.id, v) : [];
  return `<div class="panel"><h3 style="font-size:16px;margin-bottom:10px">Summary</h3>${area(`assessments|${a.id}|summary`, a.summary, 'Comments')}
  <p class="hint">${k.f} flagged${k.gaps ? ` (${k.gaps} hazard${k.gaps > 1 ? 's' : ''} with no controls)` : ''} · ${raActs(a.id).filter((x) => x.status !== 'Done').length} open actions.</p></div>
  <div class="panel"><div class="sect"><h3>Manager sign-off</h3>${sg.length ? `<span class="tag ok">Signed off v${v}</span>` : '<span class="tag warn">Not signed off</span>'}</div>
  <p class="hint" style="margin-top:0">A draft is never signed. Lock a version on <a href="#/ra/${a.id}/publish">Publish and sign-offs</a>, and the site's managers or the company administrator sign that version. Staff acknowledgements are recorded separately.</p>
  ${sg.map((x) => `<div class="li"><span class="tag ok">v${x.version}</span><span><b>${esc(x.full_name)}</b>${x.job_title ? ', ' + esc(x.job_title) : ''}<br><span class="muted">Signed ${ft(x.signed_at)}</span></span></div>`).join('')}
  ${a.approved_at ? `<div style="margin-top:12px"><span class="muted">Earlier approval (before version sign-off)</span><br><b>${esc(a.approved_by)}</b> · ${ft(a.approved_at)}${a.approval_signature ? `<br><img src="${esc(a.approval_signature)}" alt="Approver's signature" style="max-width:260px;margin-top:6px;border:1px solid var(--line);border-radius:6px;background:#fff">` : ''}${CO() ? '' : '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="unapprove">Remove earlier approval</button></div>'}</div>` : ''}</div>`;
}
function tActions(a) {
  const list = raActs(a.id).sort((x, y) => (x.status === 'Done') - (y.status === 'Done') || String(x.due_date || '9').localeCompare(String(y.due_date || '9')));
  const copts = [['', '—']].concat(raCtl(a.id).map((c) => { const h = byId('assessment_hazards', c.assessment_hazard_id); return [c.id, ((h ? h.title + ': ' : '') + (c.title || 'Untitled control')).slice(0, 60)]; }));
  const hopts = [['', 'General']].concat(raHz(a.id).map((h) => [h.id, (h.title || 'Untitled hazard').slice(0, 40)]));
  return `<div class="sect"><h2>Actions</h2><button class="btn pri" data-act="addAct">+ Add action</button></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Action</th><th>Hazard</th><th>Control</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th><th>Photos</th><th></th></tr></thead><tbody>${list.map((x) => `<tr class="${isOd(x) ? 'od' : ''}"><td data-l="Action" style="min-width:220px"><input id="a-${x.id}-t" data-b="actions|${x.id}|title" value="${esc(x.title)}" placeholder="What needs doing" aria-label="Action"></td><td data-l="Hazard">${sel(`actions|${x.id}|assessment_hazard_id`, x.assessment_hazard_id || '', hopts, '')}</td>
  <td data-l="Control">${sel(`actions|${x.id}|assessment_control_id`, x.assessment_control_id || '', copts, '')}</td><td data-l="Owner"><input id="a-${x.id}-o" data-b="actions|${x.id}|owner" value="${esc(x.owner)}" aria-label="Owner"></td>
  <td data-l="Due"><input id="a-${x.id}-d" type="date" data-b="actions|${x.id}|due_date" value="${esc(x.due_date)}" aria-label="Due">${isOd(x) ? '<span class="od-t">Overdue</span>' : ''}</td><td data-l="Priority">${sel(`actions|${x.id}|priority`, x.priority, PRI, '')}</td>
  <td data-l="Status">${sel(`actions|${x.id}|status`, x.status, ASTAT, '')}${x.completed_on ? `<div class="muted">Done ${fd(x.completed_on)}</div>` : ''}</td><td data-l="Photos">${photoStrip('actions', x, false)}</td><td><button class="btn sm ghost" data-act="delAct" data-id="${x.id}" aria-label="Delete action">✕</button></td></tr>`).join('')}</tbody></table></div><p class="hint">The client can see the live status of these actions in their portal.</p>`
    : empty('No actions', 'Add actions here, from a planned control, or from an audit finding.', '')}`;
}
function tAudits(a) {
  const d = S.draft && S.draft.ra === a.id ? S.draft : null, list = rows('audits').filter((u) => u.assessment_id === a.id).sort((x, y) => y.created_at.localeCompare(x.created_at));
  if (d) {
    const p = auditScore(d.items);
    return `<div class="sect"><h2>New audit</h2><div class="row"><button class="btn" data-act="auDiscard">Discard</button><button class="btn pri" data-act="auComplete">Complete audit</button></div></div>
    <div class="panel"><div class="score"><b style="color:${p == null ? 'inherit' : ocol(p)}">${p == null ? '—' : p + '%'}</b><span>${auditOutcome(p)} · ${d.items.filter((i) => i.a).length} of ${d.items.length} answered</span></div>
    <div class="g2"><label>Auditor<input id="au-auditor" data-au="auditor" value="${esc(d.auditor)}"></label><label>Audit date<input id="au-date" type="date" data-au="date" value="${esc(d.date)}"></label></div>
    ${d.items.map((it, i) => `<div class="aq"><span><b>${i + 1}.</b> ${esc(it.q)}</span><div class="seg">${['Yes', 'Partial', 'No', 'N/A'].map((v) => `<button class="${it.a === v ? 'on' : ''}" data-act="auAns" data-i="${i}" data-v="${v}">${v}</button>`).join('')}</div>
    ${it.a === 'No' || it.a === 'Partial' ? `<div class="nt"><input id="au-n${i}" data-au="n${i}" value="${esc(it.note)}" placeholder="Finding — what was wrong?">${it.act ? '<span class="linked">✓ Action raised</span>' : `<button class="btn sm" data-act="auRaise" data-i="${i}">Raise action</button>`}</div>` : ''}</div>`).join('')}
    <div class="g2" style="margin-top:14px"><label class="full">Summary<textarea id="au-sum" data-au="summary">${esc(d.summary)}</textarea></label><label>Set next renewal date<input id="au-next" type="date" data-au="next" value="${esc(d.next)}"></label></div>
    <p class="hint">Saved when you press Complete audit. Completed audits can't be changed.</p></div>`;
  }
  return `<div class="sect"><h2>Audits</h2><button class="btn pri" data-act="auStart">+ Start audit</button></div>
  ${list.length ? list.map((u) => `<details class="panel"><summary style="cursor:pointer;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><b style="font-size:22px;color:${ocol(u.score)}">${u.score}%</b><b>${esc(u.outcome)}</b><span class="muted">${fd(u.audit_date)} · ${esc(u.auditor || person(u.created_by))}</span></summary>${u.summary ? `<p>${esc(u.summary)}</p>` : ''}<ul>${(u.items || []).map((it) => `<li>${esc(it.q)} — <b>${esc(it.a || 'Not answered')}</b>${it.note ? ': ' + esc(it.note) : ''}</li>`).join('')}</ul></details>`).join('')
    : empty('No audits yet', 'Audit the assessment on site against a checklist and get a score.', '')}`;
}
// Versions (B2): a version is locked (frozen, not visible to staff), optionally signed off by managers, then published to staff.
const raSigns = (aid, v) => rows('manager_signoffs').filter((x) => x.assessment_id === aid && (v == null || x.version === v)).sort((x, y) => (y.signed_at || '').localeCompare(x.signed_at || ''));
const nextVer = (a) => Math.max(a.locked_version || 0, a.published_version || 0) + 1;
const lockedWaiting = (a) => ((a.locked_version || 0) > (a.published_version || 0) ? a.locked_version : 0);
const canMgrSign = () => !S.asCo && (S.me.role === 'client_admin' || MGR());
const mgrStatement = (v) => `I have reviewed version ${v} of this risk assessment and, as a manager responsible for this site, I confirm it is suitable and sufficient for the activities it covers.`;
const signChip = (a) => { const v = a.locked_version || 0, n = v ? raSigns(a.id, v).length : 0; return n ? `<span class="tag ok">Signed off v${v}</span>` : a.approved_at ? '<span class="tag ok">Complete</span>' : `<span class="tag warn">${v ? `v${v} not signed off` : 'Not signed off'}</span>`; };
async function refreshPubs(aid) { D.published_assessments = rows('published_assessments').filter((x) => x.assessment_id !== aid).concat(await fetchAll('published_assessments', MGR() ? '*' : PUB_COLS, (q) => q.eq('assessment_id', aid))); }
async function loadMsigs(aid) {
  S.msigs[aid] = {};
  const { data } = await sb.from('manager_signoffs').select('id,signature').eq('assessment_id', aid);
  (data || []).forEach((r) => (S.msigs[aid][r.id] = r.signature && r.signature.startsWith('data:image/') ? r.signature : ''));
  if (route[0] === 'ra' && route[1] === aid) window.__render();
}
function tPublish(a) {
  const pubs = raPubs(a.id), acks = raAcks(a.id), aud = audienceFor(a), cur = a.published_version, wait = lockedWaiting(a), nv = nextVer(a);
  const signedBy = new Set(acks.filter((k) => k.version === cur && k.method === 'Own account').map((k) => k.user_id));
  const prof = (email) => rows('profiles').find((p) => p.email === email);
  if (!S.sigs[a.id]) loadSigs(a.id);
  if (!S.msigs[a.id]) loadMsigs(a.id);
  const sv = a.locked_version || 0, ms = sv ? raSigns(a.id, sv) : [], mine = ms.some((x) => x.user_id === S.me.id), msig = S.msigs[a.id] || {};
  const verRow = (p) => { const n = raSigns(a.id, p.version).length; return `<div class="li"><span class="tag ${p.released_at ? 'ok' : 'warn'}">v${p.version}</span><span>${p.released_at ? `Published ${ft(p.released_at)}` : `Locked ${ft(p.published_at)} · not visible to staff`} · ${esc(person(p.published_by))}${n ? ` · ${n} manager sign-off${n > 1 ? 's' : ''}` : ''}${p.note ? '<br><span class="muted">' + esc(p.note) + '</span>' : ''}</span></div>`; };
  return `<div class="g2"><div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Versions</h3>
  <p class="muted" style="margin-top:0">${cur ? `Staff see <b>version ${cur}</b>, published ${ft(pubs.find((p) => p.version === cur)?.released_at || pubs.find((p) => p.version === cur)?.published_at)}.` : 'Not published yet: staff see nothing until a version is published.'}${wait ? ` <b>Version ${wait}</b> is locked and not visible to staff yet.` : ''}</p>
  <label>Note for this version (optional)<input id="pub-note" placeholder="e.g. Added lone working controls"></label>
  <div class="row" style="margin-top:12px">${wait ? `<button class="btn pri" data-act="pubLocked" data-v="${wait}">Publish version ${wait} to staff</button>` : ''}<button class="btn" data-act="lockVer">Lock as version ${nv} for sign-off</button><button class="btn${wait ? '' : ' pri'}" data-act="publish" data-id="${a.id}">Publish the working copy as version ${nv}</button></div>
  <p class="hint">Locking freezes the working copy for manager sign-off; staff don't see it until it is published. Publishing shows a version to staff, who are asked to read and sign it. The working copy stays editable and becomes the next version.${a.status === 'Draft' ? ' Status changes to Active when published.' : ''}</p>
  ${pubs.length ? `<h4 style="margin:16px 0 6px">Versions</h4>${pubs.map(verRow).join('')}` : ''}</div>
  <div class="panel" id="mgr-signoff"><div class="sect"><h3>Manager sign-off${sv ? ` — version ${sv}` : ''}</h3>${ms.length ? '<span class="tag ok">Signed off</span>' : ''}</div>
  ${!sv ? '<p class="muted" style="margin:0">Lock a version first. A draft is never signed off.</p>'
    : `${ms.map((x) => `<div class="li"><span class="tag ok">Signed</span><span style="flex:1"><b>${esc(x.full_name)}</b>${x.job_title ? ', ' + esc(x.job_title) : ''}<br><span class="muted">${ft(x.signed_at)} · version ${x.version}</span></span>${msig[x.id] ? `<img class="sig" src="${esc(msig[x.id])}" alt="Signature of ${esc(x.full_name)}">` : ''}</div>`).join('') || '<p class="muted" style="margin:0 0 8px">Not signed off yet. Sign-off is optional before publishing.</p>'}
    ${canMgrSign() && !mine ? `<div style="margin-top:12px"><p class="stmt">${esc(mgrStatement(sv))}</p><div class="g2"><label>Your name<input id="ms-n" value="${esc(S.me.full_name || '')}"></label><label>Job title<input id="ms-j" value="${esc(S.me.job_title || '')}"></label></div>
    <label style="margin-top:10px">Signature<canvas class="sigpad" id="sg-pad" aria-label="Signature pad"></canvas></label>
    <div class="row" style="margin-top:8px"><button class="btn sm" type="button" id="sg-clear">Clear signature</button><button class="btn pri sp" data-act="mgrSign" data-v="${sv}">Sign off version ${sv}</button></div></div>` : canMgrSign() ? '' : '<p class="hint">The site\'s managers or the company administrator sign off.</p>'}`}</div></div>
  <div class="g2"><div class="panel"><div class="sect"><h3>Staff who have signed version ${cur || '–'}</h3>${PEOPLE_OK() ? `<button class="btn sm" data-act="invite" data-client="${a.client_id}">+ Portal user</button>` : ''}</div>
  ${aud.length ? aud.map((i) => { const p = prof(i.email), ok = p && signedBy.has(p.id); return `<div class="li">${ok ? '<span class="tag ok">Signed</span>' : cur ? '<span class="tag warn">Not yet</span>' : '<span class="tag">—</span>'}<span><b>${esc(i.full_name || i.email)}</b> · ${i.role === 'client_admin' ? 'Manager' : 'Staff'}<br><span class="muted">${esc(i.email)}${p ? '' : ' · hasn\'t signed in yet'}</span></span></div>`; }).join('') : '<p class="muted">No portal users can see this site yet. Add them on the client page.</p>'}
  <p class="hint">In-person sign-offs appear in the record below.</p></div>
  <div class="panel"><div class="sect"><h3>Acknowledgement record</h3><div class="row">${cur ? `<button class="btn sm" data-act="signInPerson" data-id="${a.id}">Record in-person sign-off</button>` : ''}<button class="btn sm" data-act="ackPdf" data-id="${a.id}">Export sign-offs PDF</button></div></div>
  ${acks.length ? ackTable(acks, S.sigs[a.id] || {}) : '<p class="muted">No sign-offs yet.</p>'}</div></div>`;
}
function ackTable(acks, sigs, showRA) {
  return `<div class="tw"><table class="stack"><thead><tr><th>Signed</th><th>Name</th><th>Job title</th>${showRA ? '<th>Assessment</th><th>Client · site</th>' : ''}<th>Version</th><th>Method</th><th>Signature</th></tr></thead><tbody>${acks.map((k) => { const a = byId('assessments', k.assessment_id); return `<tr><td data-l="Signed">${ft(k.acknowledged_at)}</td><td data-l="Name"><b>${esc(k.full_name)}</b><br><span class="muted">${esc(k.email || '')}</span></td><td data-l="Job title">${esc(k.job_title || '—')}</td>${showRA ? `<td data-l="Assessment"><a href="#/ra/${k.assessment_id}/publish">${esc(a?.title || '')}</a></td><td data-l="Client · site">${esc(cName(a?.client_id))} · ${esc(sName(k.site_id))}</td>` : ''}<td data-l="Version">v${k.version}</td><td data-l="Method">${esc(k.method)}${k.method === 'In person' ? `<br><span class="muted">by ${esc(person(k.user_id))}</span>` : ''}</td><td data-l="Signature">${sigs[k.id] ? `<img class="sig" src="${esc(sigs[k.id])}" alt="Signature of ${esc(k.full_name)}">` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
}
async function loadSigs(aid) {
  S.sigs[aid] = {};
  const { data } = await sb.from('acknowledgements').select('id,signature').eq('assessment_id', aid);
  (data || []).forEach((r) => (S.sigs[aid][r.id] = r.signature && r.signature.startsWith('data:image/') ? r.signature : ''));
  if (route[0] === 'ra' && route[1] === aid) window.__render();
}
function tHistory(a) {
  if (!S.logs[a.id]) {
    S.logs[a.id] = 'loading';
    sb.from('activity_log').select('*').eq('assessment_id', a.id).order('created_at', { ascending: false }).limit(500).then(({ data, error }) => { S.logs[a.id] = error ? [] : data; window.__render(); });
  }
  const L = S.logs[a.id];
  return `<div class="sect"><h2>History</h2><button class="btn sm" data-act="reloadLog" data-id="${a.id}">Refresh</button></div><div class="panel log"><ul>${L === 'loading' ? '<li>Loading…</li>' : L.length ? L.map((l) => `<li><span class="muted">${ft(l.created_at)}</span><b>${esc(person(l.user_id))}</b><span>${esc(l.action)}</span></li>`).join('') : '<li>No history yet.</li>'}</ul></div>`;
}

// pick from registers
function pickModal(kind, a, hid) {
  const isHz = kind === 'hz', h = hid ? byId('assessment_hazards', hid) : null, reg = rows(isHz ? 'hazard_register' : 'control_register').filter((r) => r.active);
  const have = new Set((isHz ? raHz(a.id) : hzCtl(a.id, hid)).map((x) => x.register_id));
  const sugIds = new Set(!isHz && h?.register_id ? rows('hazard_register_controls').filter((l) => l.hazard_id === h.register_id).map((l) => l.control_id) : []);
  const bt = siteType(a.site_id), btSet = bt?.sector ? btIds(bt, isHz ? 'topic_hazards' : 'topic_controls', isHz ? 'hazard_id' : 'control_id') : new Set();
  const groups = {}; reg.forEach((r) => (groups[sugIds.has(r.id) ? '  Suggested for this hazard' : btSet.has(r.id) ? ` Common for ${bt.name}` : isHz ? r.category : r.type] ||= []).push(r));
  openModal(`<h3>${isHz ? 'Add hazards from the hazard register' : `Choose controls${h ? ` for “${esc(h.title || 'this hazard')}”` : ' (general)'}`}</h3><input id="pk-q" type="search" placeholder="Search…" style="margin-bottom:10px">
  <div class="pick" id="pk-list">${Object.keys(groups).sort().map((g) => `<div class="cat">${esc(g.trim())}</div>${groups[g].sort((x, y) => x.title.localeCompare(y.title)).map((r) => `<label class="opt" data-txt="${esc((r.title + ' ' + (r.description || '')).toLowerCase())}"><input type="checkbox" value="${r.id}"${have.has(r.id) ? ' checked disabled' : ''}><span><b>${esc(r.title)}</b>${have.has(r.id) ? ' <span class="muted">(added)</span>' : ''}<br><span class="muted">${esc(r.description || '')}</span></span></label>`).join('')}`).join('') || '<p class="muted" style="padding:12px">The register is empty. Add entries on the register page.</p>'}</div>
  <div class="ft">${isHz ? '' : `<button class="btn" data-act="ctlNew" data-h="${hid || ''}" style="margin-right:auto">+ Create a new control instead</button>`}<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="${isHz ? 'hzPickSave' : 'ctlPickSave'}" data-h="${hid || ''}">Add selected</button></div>`, true);
  $('#pk-q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#pk-list .opt').forEach((o) => (o.style.display = o.dataset.txt.includes(q) ? '' : 'none')); };
}
function ctlNewModal(a, hid) {
  const h = hid ? byId('assessment_hazards', hid) : null;
  openModal(`<h3>Create a control${h ? ` for “${esc(h.title || 'this hazard')}”` : ' (general)'}</h3><div class="g2"><label class="full">Control measure<input id="cn-t" placeholder="e.g. Fire extinguishers checked monthly"></label>
  <label>Type<select id="cn-y">${CTYPES.map((t) => `<option${t === 'Administrative' ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label>Status<select id="cn-s"><option value="In place">Yes — in place</option><option value="Planned">No — not in place</option><option value="N/A">N/A</option></select></label>
  <label class="full">Description (optional)<textarea id="cn-d"></textarea></label>
  ${CO() ? '' : `<label class="chk full"><input type="checkbox" id="cn-reg" checked> Also save to the control register${h?.register_id ? ' and suggest it for this hazard next time' : ''}</label>`}</div>
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="ctlNewSave" data-h="${hid || ''}">Add control</button></div>`);
}
async function ctlNewSave(a, hid) {
  const title = $('#cn-t').value.trim(); if (!title) return toast('Enter the control measure', true);
  const type = $('#cn-y').value, state = $('#cn-s').value, description = $('#cn-d').value.trim() || null, toReg = !CO() && !!$('#cn-reg')?.checked, h = hid ? byId('assessment_hazards', hid) : null;
  closeModal();
  let register_id = null;
  try {
    if (toReg) {
      register_id = uid(); await ins('control_register', { id: register_id, title, type, description });
      if (h?.register_id) { const row = { hazard_id: h.register_id, control_id: register_id }; rows('hazard_register_controls').push(row); queue(() => sb.from('hazard_register_controls').insert(row)).catch(() => {}); }
    }
    await ins('assessment_controls', { assessment_id: a.id, assessment_hazard_id: hid || null, register_id, title, type, description, state, sort: raCtl(a.id).length });
    toast(toReg ? 'Control added and saved to the register' : 'Control added');
  } catch (e) { /* shown */ }
  window.__render();
}
const addCtlFromReg = (a, r, i = 0, hid = null) => ins('assessment_controls', { assessment_id: a.id, assessment_hazard_id: hid || null, register_id: r.id, title: r.title, description: r.description, type: r.type, state: 'In place', sort: raCtl(a.id).length + i });

// ---------- topic library ----------
const tHz = (id) => rows('topic_hazards').filter((l) => l.topic_id === id).sort((a, b) => a.sort - b.sort);
const tCt = (id) => rows('topic_controls').filter((l) => l.topic_id === id).sort((a, b) => a.sort - b.sort);
function vTopics() {
  const q = S.tq.toLowerCase(), list = rows('topic_library').filter((t) => (!S.tsec || t.sector === S.tsec) && (!q || (t.title + ' ' + (t.description || '') + ' ' + t.sector).toLowerCase().includes(q)));
  const secs = [...new Set(rows('topic_library').map((t) => t.sector))].sort(), g = {};
  list.forEach((t) => (g[t.sector] ||= []).push(t));
  return `<div class="page"><div class="sect"><div><h2>Topic library</h2><p class="hint">Ready-made Safetybiz risk assessments. Start an assessment from a topic, then tailor it to the site.${CO() ? ` Showing General topics and your sectors: <b>${esc((byId('clients', myCo())?.sectors || []).join(', ') || 'none set yet — ask Safetybiz')}</b>.` : SUPER() ? '' : ' Only a Safetybiz superadmin can change the library.'}</p></div>${SUPER() ? '<div class="row"><button class="btn" data-act="btEdit">Business types</button><button class="btn pri" data-act="tEdit">+ Add topic</button></div>' : ''}</div>
  <div class="row" style="margin-bottom:12px"><input id="tq" type="search" data-ui="tq" value="${esc(S.tq)}" placeholder="Search topics…" style="max-width:320px"><select id="tsec" data-ui="tsec" style="width:auto"><option value="">All sectors</option>${secs.map((s) => `<option${S.tsec === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="muted">${list.length} topics</span></div>
  ${list.length ? Object.keys(g).sort().map((s) => `<h3 style="font-size:16px;margin:18px 0 8px">${esc(s)} <span class="muted">(${g[s].length})</span></h3><div class="tw"><table class="stack"><thead><tr><th>Topic</th><th>Hazards</th><th>Controls</th><th>With controls</th><th>Used</th><th></th></tr></thead><tbody>${g[s].sort((a, b) => a.title.localeCompare(b.title)).map((t) => `<tr${SUPER() ? ` class="click" data-act="tEdit" data-id="${t.id}"` : ''}><td data-l="Topic"><b>${esc(t.title)}</b>${t.active ? '' : ' <span class="tag">Retired</span>'}<br><span class="muted">${esc((t.description || '').slice(0, 140))}</span></td><td data-l="Hazards">${tHz(t.id).length}</td><td data-l="Controls">${tCt(t.id).length}</td><td data-l="With controls">${chip(scoreOf(t, 'res'), true)}</td><td data-l="Used">${rows('assessments').filter((a) => a.topic_id === t.id).length}</td><td><button class="btn sm pri" data-act="newRA" data-topic="${t.id}">Use</button></td></tr>`).join('')}</tbody></table></div>`).join('') : empty('No topics', 'Run seed.sql for the Safetybiz starter library, or add your own.', '')}</div>`;
}
// Business types (superadmin): the site dropdown, each mapped to a topic library sector for suggestions.
function btModal() {
  const secs = [...new Set(rows('topic_library').map((t) => t.sector))].filter((x) => x && x !== 'General').sort();
  const so = (v) => `<option value="">General topics only</option>${secs.map((x) => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}`;
  const list = [...rows('business_types')].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  openModal(`<h3>Business types</h3><p class="hint" style="margin-top:-6px">Shown in the site's Business type dropdown. The matching topic library sector is suggested first when creating risk assessments, with its hazards and controls.</p>
  <div class="tw"><table class="stack"><thead><tr><th>Business type</th><th>Suggests topics from</th><th>Sites</th><th>In use</th></tr></thead><tbody>${list.map((b) => `<tr><td data-l="Business type"><input id="bt-${b.id}-n" data-b="business_types|${b.id}|name" value="${esc(b.name)}"></td><td data-l="Suggests topics from"><select id="bt-${b.id}-s" data-b="business_types|${b.id}|sector">${so(b.sector)}</select></td><td data-l="Sites">${rows('sites').filter((x) => x.business_type_id === b.id).length}</td><td data-l="In use"><input type="checkbox" id="bt-${b.id}-a" data-b="business_types|${b.id}|active"${b.active ? ' checked' : ''} aria-label="Active"></td></tr>`).join('')}</tbody></table></div>
  <div class="row" style="margin-top:12px"><input id="bt-new" placeholder="New business type, e.g. Bakery" style="max-width:260px"><select id="bt-newsec" style="width:auto">${so('')}</select><button class="btn" data-act="btAdd">Add</button></div>
  <div class="ft"><button class="btn pri" data-act="close">Done</button></div>`, true);
}
function topicModal(id) {
  const t = id ? byId('topic_library', id) : { title: '', sector: S.tsec || 'General', description: '', people_exposed: ['Colleagues'], init_l: 0, init_s: 0, res_l: 0, res_s: 0, active: true };
  const hs = new Set(tHz(id).map((l) => l.hazard_id)), cs = new Set(tCt(id).map((l) => l.control_id)), secs = [...new Set(rows('topic_library').map((x) => x.sector))].sort();
  const num = (k, lbl) => `<label>${lbl}<select id="te-${k}">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}"${+t[k] === n ? ' selected' : ''}>${n || '–'}</option>`).join('')}</select></label>`;
  const list = (idp, items, have) => `<input type="search" placeholder="Search…" data-filter="${idp}" style="margin-bottom:6px"><div class="pick" id="${idp}" style="max-height:30vh">${items.map((r) => `<label class="opt" data-txt="${esc(r.title.toLowerCase())}"><input type="checkbox" value="${r.id}"${have.has(r.id) ? ' checked' : ''}><span>${esc(r.title)} <span class="muted">· ${esc(r.category || r.type)}</span></span></label>`).join('')}</div>`;
  openModal(`<h3>${id ? 'Edit topic' : 'Add topic'}</h3><div class="g2"><label class="full">Title<input id="te-t" value="${esc(t.title)}"></label>
  <label>Sector<input id="te-s" list="te-secs" value="${esc(t.sector)}"><datalist id="te-secs">${secs.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label><label class="chk" style="align-self:end"><input type="checkbox" id="te-a"${t.active ? ' checked' : ''}> Active</label>
  <label class="full">Description<textarea id="te-d">${esc(t.description)}</textarea></label>
  <div class="full"><label>People exposed</label><div class="row" style="margin-top:4px">${PEOPLE.map((p) => `<label class="chk"><input type="checkbox" class="te-p" value="${esc(p)}"${(t.people_exposed || []).includes(p) ? ' checked' : ''}> ${esc(p)}</label>`).join('')}</div></div>
  <div class="full g3" style="grid-template-columns:repeat(4,minmax(0,1fr))">${num('init_l', 'Likelihood without controls')}${num('init_s', 'Severity without controls')}${num('res_l', 'Likelihood with controls')}${num('res_s', 'Severity with controls')}</div></div>
  <h4 style="margin:16px 0 6px">Hazards</h4>${list('te-hz', [...rows('hazard_register')].sort((a, b) => a.title.localeCompare(b.title)), hs)}
  <h4 style="margin:16px 0 6px">Control measures</h4>${list('te-ct', [...rows('control_register')].sort((a, b) => a.title.localeCompare(b.title)), cs)}
  <div class="ft">${id ? `<button class="btn dng" data-act="tDel" data-id="${id}" style="margin-right:auto">Delete</button>` : ''}<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="tSave" data-id="${id || ''}">Save topic</button></div>`, true);
  document.querySelectorAll('[data-filter]').forEach((inp) => (inp.oninput = () => { const q = inp.value.toLowerCase(); document.querySelectorAll('#' + inp.dataset.filter + ' .opt').forEach((o) => (o.style.display = o.dataset.txt.includes(q) ? '' : 'none')); }));
}
async function topicSave(id) {
  const title = $('#te-t').value.trim(); if (!title) return toast('Enter a title', true);
  const patch = { title, sector: $('#te-s').value.trim() || 'General', description: $('#te-d').value.trim() || null, active: $('#te-a').checked,
    people_exposed: [...document.querySelectorAll('.te-p:checked')].map((i) => i.value), init_l: +$('#te-init_l').value, init_s: +$('#te-init_s').value, res_l: +$('#te-res_l').value, res_s: +$('#te-res_s').value };
  const wantH = [...document.querySelectorAll('#te-hz input:checked')].map((i) => i.value), wantC = [...document.querySelectorAll('#te-ct input:checked')].map((i) => i.value);
  closeModal();
  if (id) upd('topic_library', id, patch); else { id = uid(); await ins('topic_library', { id, ...patch }).catch(() => {}); }
  for (const [tbl, key, want] of [['topic_hazards', 'hazard_id', wantH], ['topic_controls', 'control_id', wantC]]) {
    const have = rows(tbl).filter((l) => l.topic_id === id);
    for (const l of have) if (!want.includes(l[key])) { D[tbl] = rows(tbl).filter((x) => x !== l); queue(() => sb.from(tbl).delete().eq('topic_id', id).eq(key, l[key])); }
    want.forEach((v, i) => { if (!have.some((l) => l[key] === v)) { const row = { topic_id: id, [key]: v, sort: have.length + i }; rows(tbl).push(row); queue(() => sb.from(tbl).insert(row)); } });
  }
  toast('Topic saved'); window.__render();
}

// ---------- registers ----------
function vHazReg() {
  const q = S.hq.toLowerCase(), list = [...rows('hazard_register')].filter((h) => (!S.hcat || h.category === S.hcat) && (!q || (h.title + ' ' + (h.description || '')).toLowerCase().includes(q))).sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  return `<div class="page"><div class="sect"><div><h2>Hazard register</h2><p class="hint">Your library of hazards. Pick from it when building a client's assessment. Linked controls are suggested automatically.</p></div><button class="btn pri" data-act="hzEdit">+ Add hazard</button></div>
  <div class="row" style="margin-bottom:12px"><input id="hq" type="search" data-ui="hq" value="${esc(S.hq)}" placeholder="Search hazards…" style="max-width:320px"><select id="hcat" data-ui="hcat" style="width:auto"><option value="">All categories</option>${CATS.map((c) => `<option${S.hcat === c ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Hazard</th><th>Category</th><th>Suggested controls</th><th>Used in</th><th>Status</th></tr></thead><tbody>${list.map((h) => `<tr class="click" data-act="hzEdit" data-id="${h.id}"><td data-l="Hazard"><b>${esc(h.title)}</b><br><span class="muted">${esc((h.description || '').slice(0, 120))}</span></td><td data-l="Category">${esc(h.category)}</td><td data-l="Suggested controls">${rows('hazard_register_controls').filter((l) => l.hazard_id === h.id).length}</td><td data-l="Used in">${new Set(rows('assessment_hazards').filter((x) => x.register_id === h.id).map((x) => x.assessment_id)).size} assessments</td><td data-l="Status">${h.active ? '<span class="tag ok">Active</span>' : '<span class="tag">Retired</span>'}</td></tr>`).join('')}</tbody></table></div>` : empty('No hazards', 'Add hazards, or run seed.sql for a starter register.', '')}</div>`;
}
function hzEditModal(id) {
  const h = id ? byId('hazard_register', id) : { title: '', category: 'Other', description: '', active: true };
  const linked = new Set(rows('hazard_register_controls').filter((l) => l.hazard_id === id).map((l) => l.control_id));
  openModal(`<h3>${id ? 'Edit hazard' : 'Add hazard'}</h3><div class="g2"><label class="full">Hazard<input id="he-t" value="${esc(h.title)}"></label><label>Category<select id="he-c">${CATS.map((c) => `<option${c === h.category ? ' selected' : ''}>${c}</option>`).join('')}</select></label><label class="chk" style="align-self:end"><input type="checkbox" id="he-a"${h.active ? ' checked' : ''}> Active (shown when picking)</label><label class="full">Description<textarea id="he-d">${esc(h.description)}</textarea></label></div>
  <h4 style="margin:16px 0 6px">Suggested controls</h4><input id="pk-q" type="search" placeholder="Search controls…" style="margin-bottom:8px"><div class="pick" id="pk-list" style="max-height:34vh">${[...rows('control_register')].sort((a, b) => a.title.localeCompare(b.title)).map((c) => `<label class="opt" data-txt="${esc(c.title.toLowerCase())}"><input type="checkbox" value="${c.id}"${linked.has(c.id) ? ' checked' : ''}><span>${esc(c.title)} <span class="muted">· ${esc(c.type)}</span></span></label>`).join('')}</div>
  <div class="ft">${id ? `<button class="btn dng" data-act="hzRegDel" data-id="${id}" style="margin-right:auto">Delete</button>` : ''}<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="hzRegSave" data-id="${id || ''}">Save</button></div>`, true);
  $('#pk-q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#pk-list .opt').forEach((o) => (o.style.display = o.dataset.txt.includes(q) ? '' : 'none')); };
}
async function hzRegSave(id) {
  const t = $('#he-t').value.trim(); if (!t) return toast('Enter the hazard', true);
  const patch = { title: t, category: $('#he-c').value, description: $('#he-d').value.trim() || null, active: $('#he-a').checked };
  const want = new Set([...document.querySelectorAll('#pk-list input:checked')].map((i) => i.value));
  closeModal();
  if (id) upd('hazard_register', id, patch); else { id = uid(); await ins('hazard_register', { id, ...patch }); }
  const have = rows('hazard_register_controls').filter((l) => l.hazard_id === id);
  for (const l of have) if (!want.has(l.control_id)) { D.hazard_register_controls = rows('hazard_register_controls').filter((x) => x !== l); queue(() => sb.from('hazard_register_controls').delete().eq('hazard_id', id).eq('control_id', l.control_id)); }
  for (const cid of want) if (!have.some((l) => l.control_id === cid)) { const row = { hazard_id: id, control_id: cid }; rows('hazard_register_controls').push(row); queue(() => sb.from('hazard_register_controls').insert(row)); }
  window.__render();
}
function vCtlReg() {
  const q = S.cq.toLowerCase(), list = [...rows('control_register')].filter((c) => !q || (c.title + ' ' + (c.description || '')).toLowerCase().includes(q)).sort((a, b) => CTYPES.indexOf(a.type) - CTYPES.indexOf(b.type) || a.title.localeCompare(b.title));
  return `<div class="page"><div class="sect"><div><h2>Control register</h2><p class="hint">Your library of control measures, ordered by the hierarchy of control.</p></div><button class="btn pri" data-act="ctlEdit">+ Add control</button></div>
  <input id="cq" type="search" data-ui="cq" value="${esc(S.cq)}" placeholder="Search controls…" style="max-width:320px;margin-bottom:12px">
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Control measure</th><th>Type</th><th>Linked hazards</th><th>Used in</th><th>Status</th></tr></thead><tbody>${list.map((c) => `<tr class="click" data-act="ctlEdit" data-id="${c.id}"><td data-l="Control"><b>${esc(c.title)}</b><br><span class="muted">${esc((c.description || '').slice(0, 120))}</span></td><td data-l="Type">${esc(c.type)}</td><td data-l="Linked hazards">${rows('hazard_register_controls').filter((l) => l.control_id === c.id).length}</td><td data-l="Used in">${new Set(rows('assessment_controls').filter((x) => x.register_id === c.id).map((x) => x.assessment_id)).size} assessments</td><td data-l="Status">${c.active ? '<span class="tag ok">Active</span>' : '<span class="tag">Retired</span>'}</td></tr>`).join('')}</tbody></table></div>` : empty('No controls', 'Add control measures, or run seed.sql for a starter register.', '')}</div>`;
}
function ctlEditModal(id) {
  const c = id ? byId('control_register', id) : { title: '', type: 'Administrative', description: '', active: true };
  openModal(`<h3>${id ? 'Edit control' : 'Add control'}</h3><div class="g2"><label class="full">Control measure<input id="ce-t" value="${esc(c.title)}"></label><label>Type<select id="ce-y">${CTYPES.map((t) => `<option${t === c.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label class="chk" style="align-self:end"><input type="checkbox" id="ce-a"${c.active ? ' checked' : ''}> Active</label><label class="full">Description<textarea id="ce-d">${esc(c.description)}</textarea></label></div>
  <p class="hint">Link it to hazards from the hazard's edit screen.</p><div class="ft">${id ? `<button class="btn dng" data-act="ctlRegDel" data-id="${id}" style="margin-right:auto">Delete</button>` : ''}<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="ctlRegSave" data-id="${id || ''}">Save</button></div>`);
}

// ---------- actions / sign-offs / team ----------
function vActions() {
  const f = S.af, list = rows('actions').filter((x) => (f === 'all' || (f === 'open' && x.status !== 'Done') || (f === 'overdue' && isOd(x)) || (f === 'done' && x.status === 'Done')) && (!S.fClient || actClient(x) === S.fClient))
    .sort((x, y) => (x.status === 'Done') - (y.status === 'Done') || String(x.due_date || '9').localeCompare(String(y.due_date || '9')));
  return `<div class="page"><div class="sect"><h2>Actions</h2><div class="row"><select id="af-c" data-ui="fClient" style="width:auto"><option value="">All clients</option>${rows('clients').map((c) => `<option value="${c.id}"${S.fClient === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select><div class="seg">${[['open', 'Open'], ['overdue', 'Overdue'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="af" data-v="${k}">${l}</button>`).join('')}</div></div></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Action</th><th>From</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th></tr></thead><tbody>${list.map((x) => `<tr class="${isOd(x) ? 'od' : ''}"><td data-l="Action"><b>${esc(x.title || 'Untitled')}</b>${x.severity ? `<br><span class="muted">${esc(x.severity)} severity · ${esc(x.timescale || '')}</span>` : ''}</td><td data-l="From">${actFrom(x)}<br><span class="muted">${esc(cName(actClient(x)))} · ${esc(sName(actSite(x)))}</span></td><td data-l="Owner">${esc(x.owner || '—')}</td><td data-l="Due" class="${isOd(x) ? 'od-t' : ''}">${fd(x.due_date)}</td><td data-l="Priority">${esc(x.priority)}</td><td data-l="Status">${sel(`actions|${x.id}|status`, x.status, ASTAT, '')}</td></tr>`).join('')}</tbody></table></div>` : empty('No actions here', 'Actions are raised inside risk assessments and from defects found on service visits.', '')}</div>`;
}
function filteredAcks() {
  const f = S.so;
  return [...rows('acknowledgements')].filter((k) => { const a = byId('assessments', k.assessment_id); return a && (!f.c || a.client_id === f.c) && (!f.s || k.site_id === f.s) && (!f.a || a.id === f.a) && (!f.from || k.acknowledged_at.slice(0, 10) >= f.from) && (!f.to || k.acknowledged_at.slice(0, 10) <= f.to); })
    .sort((a, b) => b.acknowledged_at.localeCompare(a.acknowledged_at));
}
function vSignoffs() {
  const f = S.so, list = filteredAcks(), sigs = Object.assign({}, ...Object.values(S.sigs));
  const ras = rows('assessments').filter((a) => !a.is_template && (!f.c || a.client_id === f.c));
  return `<div class="page"><div class="panel" style="margin-bottom:16px"><div class="row">
  <select id="so-c" data-so="c" style="width:auto"><option value="">All clients</option>${rows('clients').map((c) => `<option value="${c.id}"${f.c === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <select id="so-s" data-so="s" style="width:auto"><option value="">All sites</option>${rows('sites').filter((s) => !f.c || s.client_id === f.c).map((s) => `<option value="${s.id}"${f.s === s.id ? ' selected' : ''}>${esc(s.name)}${f.c ? '' : ' · ' + esc(cName(s.client_id))}</option>`).join('')}</select>
  <select id="so-a" data-so="a" style="width:auto;max-width:260px"><option value="">All assessments</option>${ras.map((a) => `<option value="${a.id}"${f.a === a.id ? ' selected' : ''}>${esc(a.title || a.ref)}</option>`).join('')}</select>
  <label style="flex-direction:row">From<input id="so-from" type="date" data-so="from" value="${esc(f.from || '')}" style="width:auto"></label><label>To<input id="so-to" type="date" data-so="to" value="${esc(f.to || '')}" style="width:auto"></label>
  <button class="btn pri sp" data-act="soPdf">Export PDF</button></div></div>
  <div class="sect"><h2>${list.length} sign-off${list.length === 1 ? '' : 's'}</h2></div>${list.length ? ackTable(list, sigs, true) : empty('No sign-offs', 'They appear here when client staff sign published assessments.', '')}</div>`;
}
async function fetchSigsFor(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 100) { const { data } = await sb.from('acknowledgements').select('id,signature').in('id', ids.slice(i, i + 100)); (data || []).forEach((r) => (out[r.id] = r.signature)); }
  return out;
}
function vTeam() {
  const admins = rows('profiles').filter((p) => p.role === 'admin'), pending = rows('portal_invites').filter((i) => i.role === 'admin' && !admins.some((p) => p.email === i.email));
  const access = (sup, bill) => (sup ? '<span class="tag ok">Superadmin</span>' : '<span class="tag">Administrator</span>') + (!sup && bill ? ' <span class="tag ok">Billing</span>' : '');
  const billBtn = (p) => (SUPER() && p && p.role === 'admin' && !p.is_super && p.id !== S.me.id ? `<button class="btn sm ghost" data-act="billToggle" data-id="${p.id}" data-v="${p.can_bill ? '' : '1'}">${p.can_bill ? 'Remove billing' : 'Allow billing'}</button>` : '');
  const btns = (email, sup, self) => (SUPER() && !self ? `<div class="row" style="flex-wrap:nowrap"><button class="btn sm" data-act="superToggle" data-email="${esc(email)}" data-v="${sup ? '' : '1'}">${sup ? 'Make administrator' : 'Make superadmin'}</button><button class="btn sm ghost" data-act="pwReset" data-email="${esc(email)}">Reset password</button><button class="btn sm ghost" data-act="adminRemove" data-email="${esc(email)}">Remove</button></div>` : '');
  return `<div class="page"><div class="sect"><div><h2>Safetybiz administrators</h2><p class="hint">Administrators work across every client: onboarding, risk assessments, registers, publishing and sign-off records. <b>Superadmins</b> can also add and remove administrators, delete clients and edit the topic library.</p></div>${SUPER() ? '<button class="btn pri" data-act="adminInvite">+ Add administrator</button>' : ''}</div>
  <div class="tw"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Access</th><th>Status</th><th></th></tr></thead><tbody>${admins.map((p) => `<tr><td data-l="Name"><b>${esc(p.full_name || '—')}</b>${p.id === S.me.id ? ' <span class="muted">(you)</span>' : ''}</td><td data-l="Email">${esc(p.email)}</td><td data-l="Access">${access(p.is_super, p.can_bill)}</td><td data-l="Status"><span class="tag ok">Active</span></td><td>${btns(p.email, p.is_super, p.id === S.me.id)}${billBtn(p)}</td></tr>`).join('')}
  ${pending.map((i) => `<tr><td data-l="Name">${esc(i.full_name || '—')}</td><td data-l="Email">${esc(i.email)}</td><td data-l="Access">${access(i.is_super)}</td><td data-l="Status"><span class="tag">Invited</span></td><td>${SUPER() ? `<button class="btn sm ghost" data-act="reinvite" data-id="${i.id}">Send invitation</button>` : ''}${btns(i.email, i.is_super, false)}</td></tr>`).join('')}</tbody></table></div>
  <p class="hint">${SUPER() ? 'New administrators sign in at ' + esc(location.origin + location.pathname) + ' with their email. People from a client company should be added on that client\'s page as a <b>Company administrator</b> instead, so they only see their own company.' : 'Only a superadmin can add or remove administrators.'}</p></div>`;
}

// ---------- brand masters ----------
const masterSites = (m) => (m.unit_id ? unitSites(m.unit_id).filter(isOpen) : liveSites(m.client_id));
const brandSitesWithout = (m) => { const have = new Set(copiesOf(m.id).map((x) => x.site_id)); return masterSites(m).filter((st) => !have.has(st.id)).map((st) => st.id); };
// Organisations see a master read-only: Safetybiz owns it; each site's copy is theirs to adjust.
function tMasterView(a) {
  const hz = raHz(a.id), gen = genCtl(a);
  const ctls = (list) => list.length ? `<ul class="ctlist">${list.map((c) => `<li>${esc(c.title)} <span class="muted">· ${esc(c.type)}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:4px 0">No controls.</p>';
  return `<div class="panel"><p class="hint" style="margin-top:0">This master is managed by Safetybiz. Copy it to your sites from <a href="#/ra/${a.id}/brandsites">Sites using it</a>; each site's copy is yours to adjust, publish and sign.</p>
  ${a.description ? `<p>${esc(a.description)}</p>` : ''}<p class="muted">People exposed: ${esc((a.people_exposed || []).join(', ') || '—')}</p></div>
  ${hz.map((h, i) => `<div class="panel"><h3 style="font-size:16px">${i + 1}. ${esc(h.title || 'Untitled hazard')} <span class="muted" style="font-weight:400">· ${esc(h.category || '')}</span></h3>${h.description ? `<p class="muted">${esc(h.description)}</p>` : ''}${ctls(hzCtl(a.id, h.id))}</div>`).join('')}
  ${gen.length ? `<div class="panel"><h3 style="font-size:16px">General controls</h3>${ctls(gen)}</div>` : ''}`;
}
function tBrandSites(a) {
  const cs = copiesOf(a.id).sort((x, y) => sName(x.site_id).localeCompare(sName(y.site_id))), missing = brandSitesWithout(a);
  return `<div class="sect"><div><h2>Sites using it</h2><p class="hint">This master is the ${a.unit_id ? 'brand\'s' : 'organisation\'s'} standard. Each site has its own copy, where the site sets its own answers and can add local hazards or controls.</p></div>
  <div class="row"><button class="btn" data-act="dupRA" data-id="${a.id}">Copy to ${a.unit_id ? 'brand' : 'organisation'} sites${missing.length ? ` (${missing.length} without a copy)` : ''}</button>${cs.length ? `<button class="btn pri" data-act="syncAll">Update all ${cs.length} site cop${cs.length === 1 ? 'y' : 'ies'}</button>` : ''}</div></div>
  ${cs.length ? `<div class="tw"><table class="stack"><thead><tr><th>Site</th><th>Copy</th><th>Status</th><th>Published</th><th>Last updated from master</th></tr></thead><tbody>${cs.map((x) => `<tr class="click" data-go="ra/${x.id}/details"><td data-l="Site"><b>${esc(sName(x.site_id))}</b></td><td data-l="Copy">${esc(x.ref)}</td><td data-l="Status">${statusTag(x.status)}</td><td data-l="Published">${pubTag(x)}</td><td data-l="Last updated">${x.master_synced_at ? ft(x.master_synced_at) : '—'}</td></tr>`).join('')}</tbody></table></div>`
    : empty('No site copies yet', masterSites(a).length ? 'Copy this master to the sites to get started.' : 'Add the brand to its sites on each site page, then copy the master to them.', '')}
  ${missing.length && cs.length ? `<p class="hint">${missing.length} site${missing.length > 1 ? 's don\'t' : ' doesn\'t'} have a copy yet: ${missing.map((sid) => esc(sName(sid))).join(', ')}.</p>` : ''}`;
}
function syncModal(m) {
  const cs = copiesOf(m.id), pub = cs.filter((x) => x.published_version > 0).length;
  openModal(`<h3>Update ${cs.length} site cop${cs.length === 1 ? 'y' : 'ies'} from the master</h3>
  <p>Each copy gets the master's current wording: title, description, people exposed, overall rating, hazards and controls.</p>
  <ul class="ctlist"><li>Each site <b>keeps its own answers</b> (Yes / No / N/A, hazard risk scores and people affected) for hazards and controls it already has.</li><li>Hazards or controls the site <b>added itself are kept</b>.</li><li>Anything removed from the master is removed from the copies.</li></ul>
  ${pub ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="sy-pub" checked> Publish a new version at the ${pub} site${pub > 1 ? 's' : ''} already published, so staff are asked to read and sign it again</label>` : ''}
  <div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="syncGo">Update copies</button></div>`);
}
async function syncCopy(m, c) {
  const jobs = [], mh = raHz(m.id), ch = raHz(c.id), hmap = {}, mhIds = new Set(mh.map((h) => h.id));
  jobs.push(upd('assessments', c.id, { title: m.title, description: m.description, people_exposed: [...(m.people_exposed || [])], init_l: m.init_l, init_s: m.init_s, res_l: m.res_l, res_s: m.res_s, master_synced_at: nowIso() }));
  for (const h of mh) {
    const ex = ch.find((x) => x.master_item_id === h.id);
    if (ex) { hmap[h.id] = ex.id; jobs.push(upd('assessment_hazards', ex.id, { title: h.title, category: h.category, description: h.description, sort: h.sort })); }
    else { hmap[h.id] = uid(); jobs.push(ins('assessment_hazards', { id: hmap[h.id], assessment_id: c.id, register_id: h.register_id, title: h.title, category: h.category, description: h.description, risk_l: h.risk_l || 0, risk_s: h.risk_s || 0, people_affected: [...(h.people_affected || [])], sort: h.sort, master_item_id: h.id })); }
  }
  for (const x of ch) if (x.master_item_id && !mhIds.has(x.master_item_id)) { jobs.push(del('assessment_hazards', x.id)); D.assessment_controls = rows('assessment_controls').filter((k) => k.assessment_hazard_id !== x.id); }
  const mc = raCtl(m.id), cc = raCtl(c.id), mcIds = new Set(mc.map((k) => k.id));
  for (const k of mc) {
    const ex = cc.find((x) => x.master_item_id === k.id), hz = k.assessment_hazard_id ? hmap[k.assessment_hazard_id] || null : null;
    if (ex) jobs.push(upd('assessment_controls', ex.id, { title: k.title, description: k.description, type: k.type, assessment_hazard_id: hz, sort: k.sort }));
    else jobs.push(ins('assessment_controls', { assessment_id: c.id, assessment_hazard_id: hz, register_id: k.register_id, title: k.title, description: k.description, type: k.type, state: k.state, sort: k.sort, master_item_id: k.id }));
  }
  for (const x of cc) if (x.master_item_id && !mcIds.has(x.master_item_id) && byId('assessment_controls', x.id)) jobs.push(del('assessment_controls', x.id));
  await Promise.all(jobs);
}
async function syncGo(m, btn) {
  const pub = !!$('#sy-pub')?.checked, cs = copiesOf(m.id); let done = 0, failed = 0, published = 0;
  btn.disabled = true;
  for (const c of cs) {
    btn.textContent = `Updating ${done + failed + 1} of ${cs.length}…`;
    try {
      await syncCopy(m, c); done++;
      if (pub && c.published_version > 0) { const { data, error } = await sb.rpc('publish_assessment', { aid: c.id, note: 'Updated from the brand master' }); if (!error) { c.published_version = data; published++; } }
    } catch (e) { failed++; }
  }
  if (published) D.published_assessments = await fetchAll('published_assessments', PUB_COLS).then((r) => (S.asCo ? r.filter((x) => x.client_id === S.asCo) : r));
  closeModal(); toast(failed ? `${done} updated, ${failed} failed` : `${done} cop${done === 1 ? 'y' : 'ies'} updated${published ? `, ${published} published` : ''}`, !!failed); window.__render();
}

// ---------- copy assessments to other sites ----------
async function copyRA(src, site) {
  const mid = src.is_master ? src.id : src.master_id || null, mItem = (x) => (src.is_master ? x.id : x.master_item_id || null);
  const a = { id: uid(), ref: newRef(), title: src.title, client_id: site.client_id, site_id: site.id, master_id: mid, master_synced_at: mid ? nowIso() : null, status: 'Draft', assessor: S.me.full_name || '', assessment_date: today(), review_date: addDays(today(), 365),
    topic_id: src.topic_id || null, description: src.description || null, activity: src.activity || null, people_exposed: [...(src.people_exposed || [])], init_l: src.init_l || 0, init_s: src.init_s || 0, res_l: src.res_l || 0, res_s: src.res_s || 0, published_version: 0, updated_at: nowIso() };
  await ins('assessments', a);
  const hmap = {}, jobs = [];
  for (const h of raHz(src.id)) { hmap[h.id] = uid(); jobs.push(ins('assessment_hazards', { id: hmap[h.id], assessment_id: a.id, register_id: h.register_id, title: h.title, category: h.category, description: h.description, risk_l: h.risk_l || 0, risk_s: h.risk_s || 0, people_affected: [...(h.people_affected || [])], sort: h.sort, master_item_id: mItem(h) })); }
  for (const c of raCtl(src.id)) jobs.push(ins('assessment_controls', { assessment_id: a.id, assessment_hazard_id: hmap[c.assessment_hazard_id] || null, register_id: c.register_id, title: c.title, description: c.description, type: c.type, state: c.state, sort: c.sort, master_item_id: mItem(c) }));
  await Promise.all(jobs);
  return a;
}
function copyModal(ids, pre = []) {
  const src = ids.map((id) => byId('assessments', id)).filter(Boolean); if (!src.length) return;
  const preset = new Set(pre);
  const from = new Set(src.map((a) => a.site_id));
  const groups = [...rows('clients')].sort((a, b) => a.name.localeCompare(b.name)).map((c) => [c, liveSites(c.id)]).filter(([, ss]) => ss.length);
  openModal(`<h3>Copy ${src.length === 1 ? '“' + esc(src[0].title || 'Untitled') + '”' : src.length + ' risk assessments'} to other sites</h3>
  ${src.length > 1 ? `<p class="muted" style="margin-top:-6px">${src.map((a) => esc(a.title || 'Untitled')).join(' · ')}</p>` : ''}
  <p class="hint" style="margin-top:0">Each site gets its own Draft copy with the hazards, controls, risk scores and people affected. Actions, audits, approval and sign-offs are not copied.</p>
  <input id="cp-q" type="search" placeholder="Search sites…" style="margin:8px 0">
  <div class="pick" id="cp-list">${groups.map(([c, ss]) => `${CO() ? '' : `<div class="cat">${esc(c.name)}</div>`}${ss.map((st) => `<label class="opt" data-txt="${esc((c.name + ' ' + st.name + ' ' + (st.address || '')).toLowerCase())}"><input type="checkbox" value="${st.id}"${preset.has(st.id) ? ' checked' : ''}><span><b>${esc(st.name)}</b>${from.has(st.id) ? ' <span class="muted">(copying from here)</span>' : ''}${src.length === 1 && copiesOf(src[0].id).some((x) => x.site_id === st.id) ? ' <span class="tag ok">has a copy</span>' : ''}<br><span class="muted">${esc(st.address || '')}</span></span></label>`).join('')}`).join('')}</div>
  <div class="ft"><span class="muted" id="cp-n" style="margin-right:auto">No sites chosen</span><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="copySave" data-ids="${ids.join(',')}">Make copies</button></div>`, true);
  $('#cp-q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#cp-list .opt').forEach((o) => (o.style.display = o.dataset.txt.includes(q) ? '' : 'none')); };
  if (preset.size) setTimeout(() => $('#cp-list').onchange(), 0);
  $('#cp-list').onchange = () => { const n = document.querySelectorAll('#cp-list input:checked').length, t = n * src.length; $('#cp-n').textContent = n ? `${n} site${n > 1 ? 's' : ''} · ${t} cop${t > 1 ? 'ies' : 'y'} will be made` : 'No sites chosen'; };
}
async function copySave(ids, btn) {
  const sites = [...document.querySelectorAll('#cp-list input:checked')].map((i) => byId('sites', i.value)).filter(Boolean);
  if (!sites.length) return toast('Choose at least one site', true);
  const src = ids.map((id) => byId('assessments', id)).filter(Boolean), total = sites.length * src.length;
  btn.disabled = true; let done = 0, failed = 0;
  for (const st of sites) for (const a of src) {
    btn.textContent = `Copying ${done + failed + 1} of ${total}…`;
    try { await copyRA(a, st); done++; } catch (e) { failed++; }
  }
  closeModal(); S.sel.clear();
  toast(failed ? `${done} copied, ${failed} failed` : `${done} draft cop${done === 1 ? 'y' : 'ies'} created`, !!failed);
  if (route[0] === 'ras') window.__render(); else location.hash = '#/ras';
}

// ---------- events ----------
export async function adminClick(e, b) {
  const d = b.dataset, aid = route[0] === 'ra' ? route[1] : null, a = aid && byId('assessments', aid);
  if (d.act && d.act.startsWith('cc') && (await ccClick(d, b))) return;
  if (d.act && d.act.startsWith('sv') && (await svClick(d, b))) return;
  if (d.act && d.act.startsWith('bl') && BILL() && (await blClick(d, b))) return;
  if (d.act && d.act.startsWith('fd') && !MGR() && (await fdClick(d, b))) return;
  switch (d.act) {
    case 'close': return closeModal();
    case 'copy': try { await navigator.clipboard.writeText(d.v); toast('Copied'); } catch { toast('Copy failed', true); } return;
    case 'onboard': return onboardModal();
    case 'onboardSave': return onboardSave();
    case 'delSite': { const cid = byId('sites', d.id)?.client_id; if (await confirmBox('Delete this site? Only a site with no records can be deleted — archive it instead (Status → Archived) to keep its history.', 'Delete')) { try { await del('sites', d.id); S.sf = null; location.hash = '#/client/' + cid + '/sites'; } catch (e) { /* shown */ } } return; }
    case 'delClient': return orgDeleteModal(d.id);
    case 'delClientGo': return orgDelete(d.id, b);
    case 'testTog': { const c = byId('clients', d.id); if (!c || !SUPER()) return;
      if (!c.is_test && !(await confirmBox(`Mark ${c.name} as a test organisation? A superadmin can then delete it and all its records permanently. Never mark a real client.`, 'Mark as test'))) return;
      await upd('clients', c.id, { is_test: !c.is_test }).catch(() => {}); return window.__render(); }
    case 'invite': return inviteModal(d.client || a?.client_id, d.role || (PEOPLE_OK() ? 'staff' : 'client_admin'), d.site || '');
    case 'reinvite': return sendInvite(d.id);
    case 'pwReset': if (SUPER() && (await confirmBox(`Email ${d.email} a link to choose a new password?`, 'Send reset email'))) await sendReset(d.email); return;
    case 'smAdd': { const iid = $('#sm-add')?.value; if (!iid) return; try { await setMgrSites(iid, [...new Set([...mgrSiteIds(iid), d.s])]); toast('Site manager assigned'); } catch (er) { toast(niceError(er), true); } return window.__render(); }
    case 'smDel': if (await confirmBox('Remove this manager from the site? If it is the last manager, an open site returns to Pending setup.', 'Remove')) { try { await setMgrSites(d.i, mgrSiteIds(d.i).filter((x) => x !== d.s)); } catch (er) { toast(niceError(er), true); } window.__render(); } return;
    case 'mgrEdit': return mgrEditModal(d.id);
    case 'mgrEditSave': { const want = [...document.querySelectorAll('#me-ms input:checked')].map((x) => x.value), u = $('#me-u') ? $('#me-u').value || null : byId('portal_invites', d.id).unit_id;
      closeModal(); try { if (u !== byId('portal_invites', d.id).unit_id) await upd('portal_invites', d.id, { unit_id: u }); await setMgrSites(d.id, want); toast('Saved'); } catch (er) { toast(niceError(er), true); } return window.__render(); }
    case 'chSearch': return chSearch(d.ctx, b);
    case 'chPick': return chPick(d.ctx, d.n, b);
    case 'leAdd': return leModal(d.c, null, false);
    case 'leEdit': return leModal(byId('legal_entities', d.id).client_id, d.id, false);
    case 'leSave': return leSave();
    case 'leRefresh': { b.disabled = true; try { const e = byId('legal_entities', d.id), x = await chCall({ action: 'get', number: e.company_number }); if (x) { const r = chEntity(x); delete r.entity_type; await upd('legal_entities', e.id, r); toast('Updated from Companies House'); } else toast('Companies House no longer has this company number', true); } catch (er) { toast(er.message, true); } return window.__render(); }
    case 'leDel': if (await confirmBox('Remove this legal entity? It is not used by any site.', 'Remove')) { await del('legal_entities', d.id).catch(() => {}); window.__render(); } return;
    case 'structShow': S.showStruct[d.c] = true; return window.__render();
    case 'archTog': S.showArch[d.c] = !S.showArch[d.c]; return window.__render();
    case 'siteSave': return siteSave();
    case 'siteReset': S.sf = null; return window.__render();
    case 'secTog': { const c = byId('clients', d.id), set = new Set(c.sectors || []); set.has(d.v) ? set.delete(d.v) : set.add(d.v); upd('clients', c.id, { sectors: [...set] }).catch(() => {}); return window.__render(); }
    case 'inviteSave': {
      const email = $('#iv-e').value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(email)) return toast('Enter a valid email', true);
      const role = $('#iv-r').value, unit = $('#iv-u')?.value || null, sv = $('#iv-s').value, msites = [...document.querySelectorAll('#iv-ms input:checked')].map((x) => x.value);
      if (role === 'staff' && !sv) return toast('Choose their site, or All sites', true);
      if (role === 'manager' && !msites.length && !unit) return toast('Choose the sites they manage (or a brand, region or area)', true);
      const row = { email, role, client_id: d.client, site_id: role === 'staff' && sv !== 'all' ? sv : null, unit_id: role === 'manager' ? unit : null, full_name: $('#iv-n').value.trim() || null, job_title: $('#iv-j').value.trim() || null };
      closeModal();
      try { await ins('portal_invites', row); if (role === 'manager' && msites.length) await setMgrSites(row.id, msites); } catch (er) { await refreshProfiles(); return window.__render(); }
      await refreshProfiles(); window.__render(); await sendInvite(row.id); return;
    }
    case 'delInvite': if (await confirmBox('Remove this person\'s portal access? Their past sign-offs are kept.', 'Remove access')) { await del('portal_invites', d.id).catch(() => {}); await refreshProfiles(); window.__render(); } return;
    case 'newRA': return newRAModal(d.client, d.topic, d.site);
    case 'tEdit': return topicModal(d.id);
    case 'btEdit': return btModal();
    case 'btAdd': { const n = ($('#bt-new')?.value || '').trim(); if (!n) return toast('Type the business type', true);
      if (rows('business_types').some((b) => b.name.toLowerCase() === n.toLowerCase())) return toast('That business type already exists', true);
      await ins('business_types', { name: n, sector: $('#bt-newsec').value || null, sort: 500 }).catch(() => {}); return btModal(); }
    case 'tSave': return topicSave(d.id);
    case 'tDel': if (await confirmBox('Delete this topic from the library? Assessments made from it are not affected.')) { closeModal(); await del('topic_library', d.id).catch(() => {}); window.__render(); } return;
    case 'newRASave': return newRASave();
    case 'dupRA': return a.is_master ? copyModal([a.id], brandSitesWithout(a)) : copyModal([a.id]);
    case 'syncAll': return syncModal(a);
    case 'syncGo': return syncGo(a, b);
    case 'openAs': S.asCo = d.id; window.__viewAs = true; viewAs(d.id); location.hash = '#/'; return window.__render();
    case 'exitAs': { const back = S.asCo; S.asCo = null; window.__viewAs = false; $('#root').innerHTML = '<div class="boot"><p>Returning to Safetybiz view…</p></div>'; await loadAdmin(S.me); location.hash = '#/client/' + back + '/overview'; return window.__render(); }
    case 'unitAdd': { const k = d.k, base = 'New ' + KIND[k].toLowerCase(), taken = new Set(units(d.c).filter((u) => u.kind === k && (u.parent_id || null) === (d.p || null)).map((u) => u.name.trim().toLowerCase()));
      let nm = base, n = 2; while (taken.has(nm.toLowerCase())) nm = `${base} ${n++}`;
      const row = { client_id: d.c, parent_id: d.p || null, kind: k, name: nm, sort: units(d.c).length };
      await ins('org_units', row).catch(() => {}); window.__render(); return $(`#u-${row.id}-n`)?.select(); }
    case 'unitDel': { const n = unitSites(d.id).length; if (await confirmBox(`Remove this ${KIND[byId('org_units', d.id).kind].toLowerCase()} and everything under it?${n ? ` Its ${n} site${n > 1 ? 's' : ''} will no longer carry it.` : ''} Managers linked to it lose access.`, 'Remove')) {
      const ids = unitDesc(d.id); await del('org_units', d.id).catch(() => {}); D.org_units = rows('org_units').filter((u) => !ids.has(u.id)); D.site_brands = rows('site_brands').filter((x) => !ids.has(x.brand_id)); rows('sites').forEach((st) => { if (ids.has(st.region_id)) { st.region_id = null; st.unit_id = null; } }); window.__render(); } return; }
    case 'selRA': b.checked ? S.sel.add(d.id) : S.sel.delete(d.id); return window.__render();
    case 'selAll': { const ids = d.ids ? d.ids.split(',') : []; ids.forEach((id) => (b.checked ? S.sel.add(id) : S.sel.delete(id))); return window.__render(); }
    case 'selClear': S.sel.clear(); return window.__render();
    case 'copyMany': return copyModal([...S.sel]);
    case 'copySave': return copySave(d.ids.split(','), b);
    case 'delRA': if (await confirmBox('Delete this risk assessment? Assessments with sign-offs cannot be deleted — archive them instead.')) { del('assessments', a.id).then(() => (location.hash = '#/ras')).catch(() => {}); } return;
    case 'pdf': return exportRA(a);
    case 'ppl': { const set = new Set(a.people_exposed || []); b.checked ? set.add(d.v) : set.delete(d.v); upd('assessments', a.id, { people_exposed: [...set] }); return window.__render(); }
    case 'pplAdd': { const v = $('#ppl-new').value.trim(); if (!v) return; upd('assessments', a.id, { people_exposed: [...new Set([...(a.people_exposed || []), v])] }); return window.__render(); }
    case 'hzPick': return pickModal('hz', a);
    case 'hzPickSave': {
      const ids = [...document.querySelectorAll('#pk-list input:checked:not(:disabled)')].map((i) => i.value); closeModal();
      const open = hzOpenSet(a, raHz(a.id));
      ids.forEach((rid, i) => { const r = byId('hazard_register', rid), nid = uid(); open.add(nid); ins('assessment_hazards', { id: nid, assessment_id: a.id, register_id: r.id, title: r.title, category: r.category, description: r.description, sort: raHz(a.id).length + i }).catch(() => {}); });
      if (ids.length) toast(`${ids.length} hazard${ids.length > 1 ? 's' : ''} added — now choose the controls for each one`);
      return window.__render();
    }
    case 'hzCustom': { const id = uid(); hzOpenSet(a, raHz(a.id)).add(id); ins('assessment_hazards', { id, assessment_id: a.id, title: '', category: 'Other', sort: raHz(a.id).length }).catch(() => {}); window.__render(); return $(`#h-${id}-t`)?.focus(); }
    case 'hzTog': { const o = hzOpenSet(a, raHz(a.id)); o.has(d.h) ? o.delete(d.h) : o.add(d.h); return window.__render(); }
    case 'hzAll': S.hzOpen[a.id] = new Set(d.v ? raHz(a.id).map((h) => h.id) : []); return window.__render();
    case 'hzProb': S.hzProb = !S.hzProb; return window.__render();
    case 'hzJump': { const h = byId('assessment_hazards', d.h); if (S.hzProb && h && !hzState(a, h).why) S.hzProb = false; hzOpenSet(a, raHz(a.id)).add(d.h); window.__render(); document.getElementById('hz-' + d.h)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    case 'delHz': if (await confirmBox('Remove this hazard and its controls from the assessment?', 'Remove')) { await del('assessment_hazards', d.id).catch(() => {}); D.assessment_controls = rows('assessment_controls').filter((c) => c.assessment_hazard_id !== d.id); window.__render(); } return;
    case 'ctlPick': return pickModal('ctl', a, d.h);
    case 'ctlPickSave': { const ids = [...document.querySelectorAll('#pk-list input:checked:not(:disabled)')].map((i) => i.value); closeModal(); ids.forEach((rid, i) => addCtlFromReg(a, byId('control_register', rid), i, d.h).catch(() => {})); return window.__render(); }
    case 'ctlAddReg': addCtlFromReg(a, byId('control_register', d.id), 0, d.h).catch(() => {}); return window.__render();
    case 'ctlAddAll': { const h = byId('assessment_hazards', d.h); if (h) suggestedFor(a, h).forEach((r, i) => addCtlFromReg(a, r, i, h.id).catch(() => {})); return window.__render(); }
    case 'ctlNew': return ctlNewModal(a, d.h);
    case 'hzPpl': { const h = byId('assessment_hazards', d.h), set = new Set(h.people_affected || []); set.has(d.v) ? set.delete(d.v) : set.add(d.v); upd('assessment_hazards', h.id, { people_affected: [...set] }).catch(() => {}); return window.__render(); }
    case 'unapprove': if (!CO() && await confirmBox('Remove the earlier approval? Sign-off now happens on a locked version.', 'Remove approval')) { await upd('assessments', a.id, { approved_by: null, approved_at: null, approval_signature: null }).catch(() => {}); window.__render(); } return;
    case 'ctlNewSave': return ctlNewSave(a, d.h);
    case 'delCtl': if (await confirmBox('Remove this control from the assessment?', 'Remove')) { await del('assessment_controls', d.id).catch(() => {}); window.__render(); } return;
    case 'ctlAct': { const c = byId('assessment_controls', d.id), r = scoreOf(a, 'res') || scoreOf(a, 'init'); await ins('actions', { assessment_id: a.id, assessment_control_id: c.id, assessment_hazard_id: c.assessment_hazard_id || null, source: 'control', title: c.title || 'Put control in place', due_date: addDays(today(), r >= 10 ? 7 : 30), priority: r >= 20 ? 'Urgent' : r >= 10 ? 'High' : 'Medium', status: 'Open' }).catch(() => {}); toast('Action created'); return window.__render(); }
    case 'pick': upd('assessments', a.id, { [d.w + '_l']: +d.l, [d.w + '_s']: +d.s }); return window.__render();
    case 'addAct': return actionModal(a, d.h);
    case 'actSave': {
      const title = $('#ac-t').value.trim(); if (!title) return toast('Describe what needs doing', true);
      const row = { assessment_id: a.id, assessment_hazard_id: $('#ac-h').value || null, title, owner: $('#ac-o').value.trim() || null, due_date: $('#ac-d').value || null, priority: $('#ac-p').value, source: 'manual', status: 'Open' };
      closeModal(); await ins('actions', row).catch(() => {}); toast('Action raised'); return window.__render();
    }
    case 'delAct': if (await confirmBox('Delete this action?')) { await del('actions', d.id).catch(() => {}); window.__render(); } return;
    case 'af': S.af = d.v; return window.__render();
    case 'auStart': S.draft = { ra: a.id, auditor: S.me.full_name || '', date: today(), summary: '', next: addDays(today(), 365), items: QS.map((q) => ({ q, a: '', note: '', act: '' })) }; return window.__render();
    case 'auAns': S.draft.items[+d.i].a = d.v; return window.__render();
    case 'auDiscard': S.draft = null; return window.__render();
    case 'auRaise': { const it = S.draft.items[+d.i], id = uid(); it.act = id; await ins('actions', { id, assessment_id: a.id, source: 'audit', title: it.note || 'Audit finding: ' + it.q, due_date: addDays(today(), 30), priority: it.a === 'No' ? 'High' : 'Medium', status: 'Open' }).catch(() => {}); return window.__render(); }
    case 'auComplete': {
      const dr = S.draft, p = auditScore(dr.items); if (p == null) return toast('Answer at least one question', true);
      try { await ins('audits', { assessment_id: a.id, audit_date: dr.date, auditor: dr.auditor, score: p, outcome: auditOutcome(p), summary: dr.summary, items: dr.items.map(({ q, a: ans, note }) => ({ q, a: ans, note })), next_review: dr.next || null, created_by: S.me.id });
        if (dr.next) upd('assessments', a.id, { review_date: dr.next }); S.draft = null; toast('Audit saved'); } catch (e) { /* shown */ }
      return window.__render();
    }
    case 'publish': {
      const note = $('#pub-note').value.trim();
      if (raUnconfirmed(a.id)) return toast(`Confirm the ${raUnconfirmed(a.id)} template control(s) first (Hazards and controls)`, true);
      if (raTplInfo(a)?.behind && !(await confirmBox('A newer template version is waiting. Lock this version without reviewing it?', 'Lock anyway'))) return;
      if (!raHz(a.id).length || !scoreOf(a, 'res')) { if (!(await confirmBox('This assessment has no hazards or no rating with controls yet. Publish anyway?', 'Publish'))) return; }
      if (!(await confirmBox(`Publish the working copy as version ${nextVer(a)}? Staff at the site will see it and be asked to sign.`, 'Publish'))) return;
      if (a.status === 'Draft') await upd('assessments', a.id, { status: 'Active' });
      const { data, error } = await sb.rpc('publish_assessment', { aid: a.id, note: note || null });
      if (error) return toast(niceError(error), true);
      a.published_version = data; a.locked_version = data; await refreshPubs(a.id);
      delete S.logs[a.id]; toast(`Version ${data} published to staff`); return window.__render();
    }
    case 'lockVer': {
      const note = $('#pub-note').value.trim();
      if (raUnconfirmed(a.id)) return toast(`Confirm the ${raUnconfirmed(a.id)} template control(s) first (Hazards and controls)`, true);
      if (raTplInfo(a)?.behind && !(await confirmBox('A newer template version is waiting. Lock this version without reviewing it?', 'Lock anyway'))) return;
      if (!raHz(a.id).length || !scoreOf(a, 'res')) { if (!(await confirmBox('This assessment has no hazards or no rating with controls yet. Lock it anyway?', 'Lock'))) return; }
      const { data, error } = await sb.rpc('lock_assessment', { aid: a.id, note: note || null });
      if (error) return toast(niceError(error), true);
      a.locked_version = data; await refreshPubs(a.id);
      delete S.logs[a.id]; toast(`Version ${data} locked for sign-off. Staff don't see it until it is published.`); return window.__render();
    }
    case 'pubLocked': {
      const v = +d.v, note = $('#pub-note').value.trim(), n = raSigns(a.id, v).length;
      if (!(await confirmBox(`Publish version ${v} to staff, exactly as it was locked?${n ? '' : ' It has no manager sign-off yet (optional).'} Staff at the site will be asked to read and sign it.`, 'Publish'))) return;
      if (a.status === 'Draft') await upd('assessments', a.id, { status: 'Active' });
      const { data, error } = await sb.rpc('publish_assessment', { aid: a.id, note: note || null, ver: v });
      if (error) return toast(niceError(error), true);
      a.published_version = data; await refreshPubs(a.id);
      delete S.logs[a.id]; toast(`Version ${data} published to staff`); return window.__render();
    }
    case 'mgrSign': {
      const v = +d.v, n = $('#ms-n').value.trim();
      if (n.length < 2) return toast('Enter your name', true);
      if (!window.__pad || window.__pad.isEmpty()) return toast('Please sign in the box', true);
      const row = { assessment_id: a.id, version: v, full_name: n, job_title: $('#ms-j').value.trim() || null, signature: window.__pad.toDataURL(), statement: mgrStatement(v) };
      b.disabled = true;
      const { data, error } = await sb.from('manager_signoffs').insert(row).select(MS_COLS).single();
      b.disabled = false;
      if (error) return toast(niceError(error), true);
      rows('manager_signoffs').push(data); S.msigs[a.id] = { ...(S.msigs[a.id] || {}), [data.id]: row.signature };
      delete S.logs[a.id]; toast(`Version ${v} signed off`); return window.__render();
    }
    case 'signInPerson': {
      openModal(`<h3>Record an in-person sign-off</h3><p class="muted">Hand your device to the person. They read version ${a.published_version} and sign below.</p>${signFormHTML({ version: a.published_version, method: 'In person' })}<div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="signInPersonSave">Save sign-off</button></div>`);
      return mountPad();
    }
    case 'signInPersonSave': { const r = await submitSignOff({ assessmentId: a.id, version: a.published_version, method: 'In person' }); if (!r) return; S.sigs[a.id] = { ...(S.sigs[a.id] || {}), [r.id]: r.signature }; delete r.signature; rows('acknowledgements').push(r); closeModal(); toast('Sign-off recorded'); return window.__render(); }
    case 'ackPdf': { const acks = raAcks(a.id), sg = await fetchSigsFor(acks.map((k) => k.id)); return signOffsPDF({ title: 'Acknowledgement record', subtitle: `${a.title} · ${a.ref} · ${cName(a.client_id)} · ${sName(a.site_id)}`, acks: acks.map((k) => ({ ...k, signature: sg[k.id], _assessment: a.title, _site: sName(k.site_id) })) }); }
    case 'soPdf': { const acks = filteredAcks(), sg = await fetchSigsFor(acks.map((k) => k.id)), f = S.so;
      const sub = [f.c ? cName(f.c) : 'All clients', f.s ? sName(f.s) : '', f.a ? byId('assessments', f.a)?.title : '', f.from ? 'from ' + fd(f.from) : '', f.to ? 'to ' + fd(f.to) : ''].filter(Boolean).join(' · ');
      return signOffsPDF({ title: 'Acknowledgement record', subtitle: sub, acks: acks.map((k) => ({ ...k, signature: sg[k.id], _assessment: byId('assessments', k.assessment_id)?.title, _site: sName(k.site_id) })) }); }
    case 'reloadLog': delete S.logs[d.id]; return window.__render();
    case 'hzEdit': return hzEditModal(d.id);
    case 'hzRegSave': return hzRegSave(d.id);
    case 'hzRegDel': if (await confirmBox('Delete this hazard from the register? Assessments that used it keep their copy.')) { closeModal(); await del('hazard_register', d.id).catch(() => {}); D.hazard_register_controls = rows('hazard_register_controls').filter((l) => l.hazard_id !== d.id); window.__render(); } return;
    case 'ctlEdit': return ctlEditModal(d.id);
    case 'ctlRegSave': { const t = $('#ce-t').value.trim(); if (!t) return toast('Enter the control', true); const patch = { title: t, type: $('#ce-y').value, description: $('#ce-d').value.trim() || null, active: $('#ce-a').checked }; closeModal(); if (d.id) upd('control_register', d.id, patch); else await ins('control_register', patch).catch(() => {}); return window.__render(); }
    case 'ctlRegDel': if (await confirmBox('Delete this control from the register? Assessments that used it keep their copy.')) { closeModal(); await del('control_register', d.id).catch(() => {}); D.hazard_register_controls = rows('hazard_register_controls').filter((l) => l.control_id !== d.id); window.__render(); } return;
    case 'superToggle': { const inv = rows('portal_invites').find((i) => i.email === d.email && i.role === 'admin');
      if (inv) await upd('portal_invites', inv.id, { is_super: !!d.v }).catch(() => {}); else { const p = rows('profiles').find((x) => x.email === d.email); if (p) await upd('profiles', p.id, { is_super: !!d.v }).catch(() => {}); }
      await refreshProfiles(); toast(d.v ? 'Now a superadmin' : 'Now an administrator'); return window.__render(); }
    case 'billToggle': if (!SUPER()) return; await upd('profiles', d.id, { can_bill: !!d.v }).catch(() => {}); await refreshProfiles(); toast(d.v ? 'Billing allowed' : 'Billing removed'); return window.__render();
    case 'adminInvite': openModal(`<h3>Add Safetybiz administrator</h3><div class="g2"><label>Full name<input id="ad-n"></label><label>Email<input id="ad-e" type="email"></label><label class="chk full"><input type="checkbox" id="ad-s"> Superadmin — can also add and remove administrators, delete clients and edit the topic library</label></div><p class="hint">Administrators see every client. For someone from a client company, add them on that client's page as a Company administrator instead.</p><div class="ft"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="adminInviteSave">Add administrator</button></div>`); return;
    case 'adminInviteSave': { const email = $('#ad-e').value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(email)) return toast('Enter a valid email', true); const n = $('#ad-n').value.trim(); const sup = $('#ad-s').checked; closeModal(); const row = { email, role: 'admin', client_id: null, full_name: n || null, is_super: sup }; try { await ins('portal_invites', row); } catch (er) { return; } await refreshProfiles(); window.__render(); await sendInvite(row.id); return; }
    case 'adminRemove': if (await confirmBox(`Remove administrator access for ${d.email}?`, 'Remove access')) { const inv = rows('portal_invites').find((i) => i.email === d.email); if (inv) await del('portal_invites', inv.id).catch(() => {}); else { const p = rows('profiles').find((x) => x.email === d.email); if (p) await upd('profiles', p.id, { role: 'none' }); } await refreshProfiles(); window.__render(); } return;
  }
}
async function refreshProfiles() { D.profiles = await fetchAll('profiles'); }

async function exportRA(a) {
  const { data: sg } = await sb.from('acknowledgements').select('id,signature').eq('assessment_id', a.id);
  const sigs = Object.fromEntries((sg || []).map((r) => [r.id, r.signature]));
  const sv = a.locked_version || 0, ms = sv ? raSigns(a.id, sv) : [];
  const msg = ms.length ? await sb.from('manager_signoffs').select('id,signature').in('id', ms.map((x) => x.id)).then((r) => Object.fromEntries((r.data || []).map((x) => [x.id, x.signature]))) : {};
  assessmentPDF({ ...a, signoffVersion: sv, signoffs: ms.map((x) => ({ ...x, signature: msg[x.id] })), client: cName(a.client_id), site: raWhere(a), siteAddress: byId('sites', a.site_id)?.address, people: a.people_exposed || [], hazards: raHz(a.id).map((h) => ({ ...h, controls: hzCtl(a.id, h.id), actions: raActs(a.id).filter((x) => x.assessment_hazard_id === h.id) })), controls: raCtl(a.id).filter((c) => !c.assessment_hazard_id || !raHz(a.id).some((h) => h.id === c.assessment_hazard_id)),
    versionLabel: a.published_version ? `Working copy · last published as version ${a.published_version}` : 'Working copy · not yet published',
    actions: raActs(a.id), audits: rows('audits').filter((u) => u.assessment_id === a.id), acks: raAcks(a.id).map((k) => ({ ...k, signature: sigs[k.id] })) });
}

// field edits: data-b="table|id|field"
export function adminField(el, isChange) {
  if (el.dataset.sj) return svField(el, isChange);
  if (el.dataset.sf && S.sf) {
    const k = el.dataset.sf;
    if (k === 'brand') { const set = new Set(S.sf.brands); el.checked ? set.add(el.value) : set.delete(el.value); S.sf.brands = [...set]; return false; }
    if (k === 'legal_entity_id' && el.value === '__new') { el.value = S.sf.legal_entity_id || ''; leModal(S.sf.client_id, null, true); return false; }
    S.sf[k] = el.value; return k === 'status';
  }
  if (el.dataset.ui === 'svq') { setSvQuery(el.value); return true; }
  if (el.dataset.ui) { S[el.dataset.ui] = el.value; return true; }
  if (el.dataset.so) { S.so[el.dataset.so] = el.value; if (el.dataset.so === 'c') { S.so.s = ''; S.so.a = ''; } return true; }
  if (el.dataset.au != null && S.draft) { const k = el.dataset.au; if (k[0] === 'n' && /^n\d+$/.test(k)) S.draft.items[+k.slice(1)].note = el.value; else S.draft[k] = el.value; return false; }
  const [t, id, f] = (el.dataset.b || '').split('|'); if (!t) return false;
  let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : el.value;
  if (v === '' && (f.endsWith('_id') || el.type === 'date')) v = null;
  const patch = { [f]: v };
  if (t === 'actions' && f === 'status') patch.completed_on = v === 'Done' ? today() : null;
  if (t === 'assessment_controls' && f === 'state' && byId(t, id)?.tpl_item_id) patch.confirmed = true;
  if (t === 'assessments' && f === 'client_id') { const s = liveSites(v)[0]; if (!s) { toast('That organisation has no open sites yet', true); window.__render(); return false; } patch.site_id = s.id; }
  if (t === 'assessments') patch.updated_at = nowIso();
  if (t === 'assessment_controls' && patch.confirmed) { upd(t, id, patch).catch(() => {}); return true; }
  if (t === 'portal_invites' && f === 'role') {
    const inv = byId('portal_invites', id);
    if (v === 'manager') { Object.assign(patch, { unit_id: inv.unit_id || null, site_id: null }); setTimeout(() => mgrEditModal(id), 300); }
    else { patch.unit_id = null; if (inv.role === 'manager') D.site_managers = rows('site_managers').filter((m) => m.invite_id !== id); }
  }
  if (t === 'portal_invites') { upd(t, id, patch).then(refreshProfiles).then(() => refreshSites(rows('sites').filter((x) => x.client_id === byId('portal_invites', id)?.client_id).map((x) => x.id))).then(() => window.__render()).catch(() => {}); return false; }
  const sendPatch = { ...patch }; delete sendPatch.updated_at;
  const r = byId(t, id); if (r && t === 'assessments') r.updated_at = patch.updated_at;
  upd(t, id, sendPatch, isChange ? 0 : 700).catch(() => {});
  return isChange && (el.tagName === 'SELECT' || el.type === 'date');
}
onRerender(() => window.__render && window.__render());

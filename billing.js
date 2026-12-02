// Billing, Phase 1 (migration 017). Zoho Invoice issues the invoices; Safetybiz One keeps:
// agreed rates per organisation, billable work (issued service jobs + work done outside the portal),
// one draft per organisation per completion day, and the Zoho invoice number, due date, payment status and balance.
// Only superadmins and Safetybiz admins with the Billing permission see any of it (the database enforces this).
// Phase 2 (Zoho API) will use billing_accounts.zoho_customer_id, billing_services.zoho_item_id and billing_drafts.zoho_invoice_id.
import { sb, D, $, esc, today, addDays, fd, toast, openModal, closeModal, confirmBox, rows, byId, ins, upd, fetchAll, niceError, ICON } from './core.js';

ICON.bill = '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>';
const S = { loaded: false, loading: null, client: '', inv: 'open', q: '' };
const TABS = [['work', 'To bill'], ['drafts', 'Drafts'], ['invoices', 'Invoices'], ['rates', 'Rate cards']];
export const canBill = (me) => !!me && me.role === 'admin' && (me.is_super || me.can_bill);

// ---------- data ----------
export async function loadBilling(force) {
  if (S.loaded && !force) return;
  if (S.loading && !force) return S.loading;
  S.loading = Promise.all(['billing_services', 'rate_cards', 'billing_lines', 'billing_drafts', 'billing_accounts', 'billing_invoices_v'].map((t) => fetchAll(t)))
    .then(([svc, rc, bl, bd, ba, iv]) => { Object.assign(D, { billing_services: svc, rate_cards: rc, billing_lines: bl, billing_drafts: bd, billing_accounts: ba }); S.state = Object.fromEntries(iv.map((x) => [x.id, x.state])); S.loaded = true; })
    .catch((e) => toast(niceError(e), true)).finally(() => { S.loading = null; });
  return S.loading;
}
const reload = async () => { await loadBilling(true); window.__render(); };
async function rpc(fn, args, ok) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(niceError(error), true); return null; }
  if (ok) toast(typeof ok === 'function' ? ok(data) : ok);
  await reload(); return data ?? true;
}

// ---------- helpers ----------
const money = (n) => (n == null || n === '' ? '—' : '£' + (+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const cName = (id) => byId('clients', id)?.name || 'Unknown organisation';
const sName = (id) => byId('sites', id)?.name || '—';
const svc = (id) => byId('billing_services', id);
const svcName = (id) => svc(id)?.name || 'No service';
const job = (l) => l.service_job_id && byId('service_jobs', l.service_job_id);
const lineRef = (l) => (job(l) ? `<a href="#/service/${l.service_job_id}">${esc(job(l).cert_no)}</a>` : l.source === 'manual' ? '<span class="tag">Added by hand</span>' : '');
const lineDesc = (l) => esc(l.description || svcName(l.service_id));
const lines = (f) => rows('billing_lines').filter(f);
const draftLines = (did) => lines((l) => l.draft_id === did).sort((a, b) => sName(a.site_id).localeCompare(sName(b.site_id)) || svcName(a.service_id).localeCompare(svcName(b.service_id)));
const clientsOpts = (blank) => [['', blank]].concat(rows('clients').filter((c) => !c.is_test || blank).slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => [c.id, c.name]));
const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(v ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const PRE = 'Completed before billing';
const isPre = (l) => (l.review_reason || '').startsWith(PRE);
export const invState = (d) => (d.status !== 'issued' ? d.status : +d.balance > 0 ? (d.due_date < today() ? 'overdue' : 'outstanding') : 'paid');
const STATE = { draft: ['Draft', 'warn'], approved: ['Approved, ready for Zoho', 'ok'], outstanding: ['Outstanding', 'warn'], overdue: ['Overdue', 'bad'], paid: ['Paid', 'ok'], cancelled: ['Cancelled', ''] };
const stateTag = (d) => { const [l, c] = STATE[invState(d)] || [d.status, '']; return `<span class="tag ${c}">${l}</span>`; };
const PAY = { unpaid: 'Unpaid', part_paid: 'Part paid', paid: 'Paid', void: 'Void in Zoho' };
function currentRate(cid, sid, on = today()) {
  return rows('rate_cards').filter((r) => r.client_id === cid && r.service_id === sid && r.valid_from <= on && (!r.valid_to || r.valid_to >= on)).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
}
export const billingCounts = () => (S.loaded ? { review: lines((l) => l.status === 'needs_review').length, overdue: rows('billing_drafts').filter((d) => invState(d) === 'overdue').length } : {});

// ---------- views ----------
export function blView(tab) {
  if (!S.loaded) { loadBilling().then(() => window.__render()); return '<div class="page"><p class="muted">Loading billing…</p></div>'; }
  tab = TABS.some(([k]) => k === tab) ? tab : 'work';
  const c = { work: lines((l) => l.status === 'needs_review').length || null, drafts: rows('billing_drafts').filter((d) => ['draft', 'approved'].includes(d.status)).length || null,
    invoices: rows('billing_drafts').filter((d) => ['outstanding', 'overdue'].includes(invState(d))).length || null };
  const body = { work: vWork, drafts: vDrafts, invoices: vInvoices, rates: vRates }[tab]();
  return `<div class="page"><p class="hint" style="margin-top:0">Invoices are issued in <b>Zoho Invoice</b>. Here you keep agreed rates, collect billable work into daily drafts, and record each Zoho invoice and its payment. Only Safetybiz billing users can see this.</p>
  <nav class="tabs" style="margin:0 0 16px">${TABS.map(([k, l]) => `<a href="#/billing/${k}" class="${tab === k ? 'on' : ''}">${l}${c[k] ? `<span class="n">${c[k]}</span>` : ''}</a>`).join('')}</nav>${body}</div>`;
}
export function blDraftView(id) {
  if (!S.loaded) { loadBilling().then(() => window.__render()); return '<div class="page"><p class="muted">Loading…</p></div>'; }
  const d = byId('billing_drafts', id); if (!d) return '<div class="page"><div class="empty"><h3>Draft not found</h3><p class="muted"><a href="#/billing/drafts">Back to drafts</a></p></div></div>';
  const ls = draftLines(id), sites = new Set(ls.map((l) => l.site_id)), editable = d.status === 'draft', acct = byId('billing_accounts', d.client_id);
  const act = d.status === 'draft' ? `<button class="btn pri" data-act="blApprove" data-id="${id}"${ls.length ? '' : ' disabled'}>Approve draft</button>`
    : d.status === 'approved' ? `<button class="btn" data-act="blReopen" data-id="${id}">Reopen to change</button><button class="btn" data-act="blCopy" data-id="${id}">Copy lines for Zoho</button><button class="btn pri" data-act="blZoho" data-id="${id}">Record Zoho invoice</button>`
    : d.status === 'issued' ? `<button class="btn pri" data-act="blPay" data-id="${id}">Update payment</button>` : '';
  return `<div class="page"><p><a href="#/billing/${d.status === 'issued' ? 'invoices' : 'drafts'}">← ${d.status === 'issued' ? 'Invoices' : 'Drafts'}</a></p>
  <div class="sect"><div><h2>${esc(cName(d.client_id))} · work completed ${fd(d.draft_date)}</h2><p class="hint">${ls.length} line${ls.length === 1 ? '' : 's'} across ${sites.size} site${sites.size === 1 ? '' : 's'} · ${stateTag(d)}${acct?.payment_terms_days ? ` · terms ${acct.payment_terms_days} days` : ''}</p></div><div class="row">${act}</div></div>
  ${d.status === 'issued' ? `<div class="stats"><div class="stat"><span>Zoho invoice</span><b style="font-size:20px">${esc(d.zoho_invoice_number)}</b></div><div class="stat"><span>Issued</span><b style="font-size:20px">${fd(d.issued_on)}</b></div><div class="stat${invState(d) === 'overdue' ? ' alert' : ''}"><span>Due</span><b style="font-size:20px">${fd(d.due_date)}</b></div><div class="stat"><span>Payment</span><b style="font-size:20px">${PAY[d.payment_status] || '—'}</b></div><div class="stat${+d.balance > 0 ? ' alert' : ''}"><span>Outstanding</span><b style="font-size:20px">${money(d.balance)}</b></div></div>${d.notes ? `<p class="hint">Note: ${esc(d.notes)}</p>` : ''}` : ''}
  ${d.status === 'approved' ? '<div class="panel" style="margin-bottom:16px"><b>Next:</b> create the invoice in Zoho Invoice using these lines (use <b>Copy lines for Zoho</b>), then come back and <b>Record Zoho invoice</b> with its number and due date. To change a line, reopen the draft first.</div>' : ''}
  <div class="tw"><table class="stack"><thead><tr><th>Site</th><th>Service</th><th>Completed</th><th>Reference</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Charge</th>${editable ? '<th></th>' : ''}</tr></thead><tbody>
  ${ls.map((l) => `<tr><td data-l="Site"><b>${esc(sName(l.site_id))}</b></td><td data-l="Service">${lineDesc(l)}</td><td data-l="Completed">${fd(l.completed_on)}</td><td data-l="Reference">${lineRef(l)}</td>
    <td data-l="Qty" style="text-align:right">${editable ? `<input type="number" min="0.01" step="any" value="${+l.qty}" data-bl="qty|${l.id}" style="width:80px;text-align:right">` : +l.qty}</td><td data-l="Rate" style="text-align:right">${money(l.unit_rate)}</td><td data-l="Charge" style="text-align:right"><b>${money(l.amount)}</b></td>
    ${editable ? `<td><button class="btn sm ghost" data-act="blHold" data-id="${l.id}">Take out</button></td>` : ''}</tr>`).join('')}
  <tr><td colspan="6" style="text-align:right"><b>Total (before VAT)</b></td><td style="text-align:right"><b>${money(d.total)}</b></td>${editable ? '<td></td>' : ''}</tr></tbody></table></div>
  <p class="hint">VAT is added in Zoho Invoice. A line taken out goes back to <a href="#/billing/work">To bill</a> for review.</p></div>`;
}

function vWork() {
  const rev = lines((l) => l.status === 'needs_review').sort((a, b) => a.completed_on.localeCompare(b.completed_on)), ready = lines((l) => l.status === 'ready');
  const pre = rev.filter(isPre), other = rev.filter((l) => !isPre(l));
  const row = (l, btns) => `<tr><td data-l="Organisation · site"><b>${esc(cName(l.client_id))}</b><br><span class="muted">${esc(sName(l.site_id))}</span></td><td data-l="Service">${lineDesc(l)}<br>${lineRef(l)}</td><td data-l="Completed">${fd(l.completed_on)}</td><td data-l="Qty">${+l.qty}</td><td data-l="Charge">${l.unit_rate != null ? money(l.amount) : '<span class="tag bad">No rate</span>'}</td><td data-l="Why">${esc(l.review_reason || '')}</td><td><div class="row" style="flex-wrap:nowrap">${btns(l)}</div></td></tr>`;
  const head = '<thead><tr><th>Organisation · site</th><th>Service</th><th>Completed</th><th>Qty</th><th>Charge</th><th>Why</th><th></th></tr></thead>';
  return `<div class="sect"><div><h2>Billable work</h2><p class="hint">Issued service jobs arrive here automatically at the organisation's agreed rate. Add work done outside the portal with <b>Add work</b>.</p></div><div class="row"><button class="btn" data-act="blAdd">+ Add work</button><button class="btn pri" data-act="blBuild"${ready.length ? '' : ' disabled'}>Build drafts${ready.length ? ` (${ready.length} ready)` : ''}</button></div></div>
  ${other.length ? `<div class="panel" style="margin-bottom:16px"><h3 style="font-size:16px;margin-bottom:4px">Needs review (${other.length})</h3><p class="hint" style="margin-top:0">No agreed rate or no charge yet. Set the charge (or add a rate on <a href="#/billing/rates">Rate cards</a>), then it is ready to bill.</p>
    <div class="tw"><table class="stack">${head}<tbody>${other.map((l) => row(l, (x) => `<button class="btn sm" data-act="blFix" data-id="${x.id}">Set charge</button><button class="btn sm ghost" data-act="blVoid" data-id="${x.id}">Don't bill</button>`)).join('')}</tbody></table></div></div>` : ''}
  ${pre.length ? `<div class="panel" style="margin-bottom:16px"><h3 style="font-size:16px;margin-bottom:4px">Completed before billing started (${pre.length})</h3><p class="hint" style="margin-top:0">Certificates issued before billing was switched on. Check Zoho: if it is already invoiced, choose <b>Already billed</b> so it is never billed twice; otherwise <b>Bill it</b>.</p>
    <div class="tw"><table class="stack">${head}<tbody>${pre.map((l) => row(l, (x) => `<button class="btn sm" data-act="blFix" data-id="${x.id}">Bill it</button><button class="btn sm ghost" data-act="blElse" data-id="${x.id}">Already billed</button>`)).join('')}</tbody></table></div></div>` : ''}
  <div class="panel"><h3 style="font-size:16px;margin-bottom:4px">Ready to bill (${ready.length})</h3><p class="hint" style="margin-top:0"><b>Build drafts</b> puts these into one draft per organisation per completion day.</p>
  ${ready.length ? `<div class="tw"><table class="stack">${head}<tbody>${ready.sort((a, b) => a.completed_on.localeCompare(b.completed_on)).map((l) => row(l, (x) => `<button class="btn sm ghost" data-act="blFix" data-id="${x.id}">Change</button>`)).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Nothing waiting.</p>'}</div>`;
}

function vDrafts() {
  const ds = rows('billing_drafts').filter((d) => ['draft', 'approved'].includes(d.status)).sort((a, b) => a.draft_date.localeCompare(b.draft_date) || cName(a.client_id).localeCompare(cName(b.client_id)));
  if (!ds.length) return '<div class="empty"><h3>No drafts</h3><p class="muted">Build drafts from the work that is ready to bill.</p><a class="btn" href="#/billing/work">Go to To bill</a></div>';
  return `<div class="tw"><table class="stack"><thead><tr><th>Organisation</th><th>Work completed</th><th>Lines</th><th>Sites</th><th style="text-align:right">Total</th><th>Status</th></tr></thead><tbody>
  ${ds.map((d) => { const ls = draftLines(d.id); return `<tr class="click" data-go="billing-draft/${d.id}"><td data-l="Organisation"><b>${esc(cName(d.client_id))}</b></td><td data-l="Work completed">${fd(d.draft_date)}</td><td data-l="Lines">${ls.length}</td><td data-l="Sites">${new Set(ls.map((l) => l.site_id)).size}</td><td data-l="Total" style="text-align:right"><b>${money(d.total)}</b></td><td data-l="Status">${stateTag(d)}</td></tr>`; }).join('')}</tbody></table></div>`;
}

function vInvoices() {
  const all = rows('billing_drafts').filter((d) => d.status === 'issued'), st = (d) => invState(d);
  const out = all.filter((d) => st(d) !== 'paid'), od = all.filter((d) => st(d) === 'overdue');
  const sum = (l) => l.reduce((t, d) => t + +(d.balance || 0), 0);
  const q = S.q.toLowerCase();
  const list = all.filter((d) => (S.inv === 'all' || (S.inv === 'open' ? st(d) !== 'paid' : st(d) === S.inv)) && (!q || [d.zoho_invoice_number, cName(d.client_id)].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
  return `<div class="stats"><div class="stat${out.length ? ' alert' : ''}"><span>Outstanding invoices</span><b>${out.length}</b></div><div class="stat"><span>Outstanding balance</span><b>${money(sum(out))}</b></div><div class="stat${od.length ? ' alert' : ''}"><span>Overdue invoices</span><b>${od.length}</b></div><div class="stat${od.length ? ' alert' : ''}"><span>Overdue balance</span><b>${money(sum(od))}</b></div></div>
  <div class="row" style="margin:16px 0 10px"><select data-blui="inv" style="max-width:220px">${opt([['open', 'Outstanding and overdue'], ['overdue', 'Overdue only'], ['paid', 'Paid'], ['all', 'All invoices']], S.inv)}</select><input id="bl-q" type="search" data-blui="q" value="${esc(S.q)}" placeholder="Search Zoho number or organisation…" style="max-width:320px"></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Zoho invoice</th><th>Organisation</th><th>Issued</th><th>Due</th><th style="text-align:right">Total</th><th style="text-align:right">Outstanding</th><th>Status</th><th></th></tr></thead><tbody>
  ${list.map((d) => `<tr><td data-l="Zoho invoice"><a href="#/billing-draft/${d.id}"><b>${esc(d.zoho_invoice_number)}</b></a></td><td data-l="Organisation">${esc(cName(d.client_id))}</td><td data-l="Issued">${fd(d.issued_on)}</td><td data-l="Due">${fd(d.due_date)}</td><td data-l="Total" style="text-align:right">${money(d.total)}</td><td data-l="Outstanding" style="text-align:right"><b>${money(d.balance)}</b></td><td data-l="Status">${stateTag(d)}${d.payment_status === 'part_paid' ? ' <span class="tag">Part paid</span>' : ''}</td><td><button class="btn sm" data-act="blPay" data-id="${d.id}">Update payment</button></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty"><h3>No invoices here</h3><p class="muted">${all.length ? 'Try another filter.' : 'Record a Zoho invoice from an approved draft and it appears here.'}</p></div>`}
  <p class="hint">Balances are updated here by hand from Zoho for now. Syncing with Zoho automatically comes in Phase 2.</p>`;
}

function vRates() {
  const cid = S.client;
  const pick = `<div class="row" style="margin-bottom:12px"><select data-blui="client" style="max-width:340px">${opt(clientsOpts('Choose an organisation…'), cid)}</select></div>`;
  const services = rows('billing_services').slice().sort((a, b) => a.name.localeCompare(b.name));
  const svcPanel = `<div class="panel" style="margin-top:16px"><div class="sect" style="margin:0 0 8px"><div><h3 style="font-size:16px">Services</h3><p class="hint" style="margin:0">What Safetybiz bills for. Portal job types are linked so issued jobs pick the right service.</p></div><button class="btn sm" data-act="blSvcAdd">+ Add service</button></div>
    <table class="mini"><tbody>${services.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td class="muted">per ${esc(s.unit)}</td><td class="muted">${s.job_type ? 'Portal job: ' + esc(s.job_type.toUpperCase()) : 'Added by hand'}</td><td>${s.active ? '' : '<span class="tag">Not in use</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  if (!cid) return pick + '<div class="empty"><h3>Choose an organisation</h3><p class="muted">Each organisation has its own agreed rate for each service.</p></div>' + svcPanel;
  const acct = byId('billing_accounts', cid) || {}, rc = rows('rate_cards').filter((r) => r.client_id === cid);
  return `${pick}<div class="sect"><div><h2>${esc(cName(cid))}</h2><p class="hint">A new rate applies to work completed from its start date. Work already recorded keeps the rate it was given.</p></div><button class="btn pri" data-act="blRate" data-c="${cid}">+ Set a rate</button></div>
  <div class="tw"><table class="stack"><thead><tr><th>Service</th><th style="text-align:right">Agreed rate</th><th>From</th><th>Earlier rates</th><th></th></tr></thead><tbody>
  ${services.filter((s) => s.active).map((s) => { const cur = currentRate(cid, s.id), old = rc.filter((r) => r.service_id === s.id && r !== cur).sort((a, b) => b.valid_from.localeCompare(a.valid_from)), next = rc.find((r) => r.service_id === s.id && r.valid_from > today());
    return `<tr><td data-l="Service"><b>${esc(s.name)}</b> <span class="muted">per ${esc(s.unit)}</span></td><td data-l="Agreed rate" style="text-align:right">${cur ? `<b>${money(cur.rate)}</b>` : '<span class="tag warn">No rate</span>'}</td><td data-l="From">${cur ? fd(cur.valid_from) : '—'}${next ? `<br><span class="muted">${money(next.rate)} from ${fd(next.valid_from)}</span>` : ''}</td>
    <td data-l="Earlier rates" class="muted">${old.filter((r) => r !== next).map((r) => `${money(r.rate)} ${fd(r.valid_from)}–${r.valid_to ? fd(r.valid_to) : ''}`).join('<br>') || '—'}</td><td><button class="btn sm" data-act="blRate" data-c="${cid}" data-s="${s.id}">${cur ? 'Change' : 'Set rate'}</button></td></tr>`; }).join('')}</tbody></table></div>
  <div class="panel" style="margin-top:16px"><h3 style="font-size:16px;margin-bottom:8px">Billing details</h3><div class="g2">
    <label>Payment terms (days)<input type="number" min="0" value="${esc(acct.payment_terms_days ?? 30)}" data-ba="payment_terms_days|${cid}"></label>
    <label>Billing email<input type="email" value="${esc(acct.billing_email || '')}" data-ba="billing_email|${cid}" placeholder="${esc(byId('clients', cid)?.contact_email || '')}"></label>
    <label>Zoho customer ID <span class="muted">(for Phase 2, optional)</span><input value="${esc(acct.zoho_customer_id || '')}" data-ba="zoho_customer_id|${cid}"></label>
    <label>Notes<input value="${esc(acct.notes || '')}" data-ba="notes|${cid}"></label></div></div>${svcPanel}`;
}

// ---------- modals ----------
function addModal() {
  const cid = S.client || '';
  openModal(`<h3>Add billable work</h3><p class="hint" style="margin-top:0">For work done outside the portal. Portal service jobs are added automatically when the certificate is issued.</p><div class="g2">
  <label>Organisation<select id="bw-c" data-blui="addc">${opt(clientsOpts('Choose…'), cid)}</select></label>
  <label>Site<select id="bw-s">${opt([['', 'Choose…']].concat(rows('sites').filter((s) => s.client_id === cid && s.status !== 'Archived').map((s) => [s.id, s.name])), '')}</select></label>
  <label>Service<select id="bw-v" data-blf="1">${opt([['', 'Choose…']].concat(rows('billing_services').filter((s) => s.active).map((s) => [s.id, s.name])), '')}</select></label>
  <label>Completed on<input id="bw-d" type="date" data-blf="1" value="${today()}" max="${today()}"></label>
  <label>Quantity<input id="bw-q" type="number" min="0.01" step="any" value="1"></label>
  <label>Agreed charge per unit (£)<input id="bw-r" type="number" min="0" step="0.01" placeholder="From the rate card"></label>
  <label class="full">Description <span class="muted">(optional, shown on the line)</span><input id="bw-t" placeholder="e.g. Fire door survey, paper report"></label></div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blAddSave">Add work</button></div>`);
}
function fillRate() {
  const c = $('#bw-c')?.value, v = $('#bw-v')?.value, d = $('#bw-d')?.value, r = $('#bw-r');
  if (!r || !c || !v) return; const cur = currentRate(c, v, d || today());
  r.placeholder = cur ? `Agreed rate ${money(cur.rate)}` : 'No agreed rate: enter the charge';
  if (cur && !r.dataset.touched) r.value = cur.rate;
}
async function addSave() {
  const c = $('#bw-c').value, s = $('#bw-s').value, v = $('#bw-v').value, d = $('#bw-d').value, q = +$('#bw-q').value, r = $('#bw-r').value, desc = $('#bw-t').value.trim() || null;
  if (!c || !s || !v || !d) return toast('Choose the organisation, site, service and date', true);
  if (!(q > 0)) return toast('Quantity must be more than 0', true);
  if (d > today()) return toast('The completion date can’t be in the future', true);
  const cur = currentRate(c, v, d);
  const row = { client_id: c, site_id: s, service_id: v, source: 'manual', completed_on: d, qty: q, unit_rate: r === '' ? null : +r, rate_card_id: cur && r !== '' && +r === +cur.rate ? cur.id : null, description: desc };
  closeModal();
  const { error } = await sb.from('billing_lines').insert(row); if (error) return toast(niceError(error), true);
  toast(row.unit_rate == null ? 'Added, needs a charge before it can be billed' : 'Added, ready to bill'); reload();
}
function fixModal(l) {
  const cur = l.service_id && currentRate(l.client_id, l.service_id, l.completed_on);
  openModal(`<h3>${isPre(l) ? 'Bill this work' : 'Set the charge'}</h3><p class="hint" style="margin-top:0">${esc(cName(l.client_id))} · ${esc(sName(l.site_id))} · ${lineDesc(l)} · completed ${fd(l.completed_on)}</p><div class="g2">
  <label>Service<select id="fx-v">${opt([['', 'Choose…']].concat(rows('billing_services').filter((s) => s.active || s.id === l.service_id).map((s) => [s.id, s.name])), l.service_id)}</select></label>
  <label>Quantity<input id="fx-q" type="number" min="0.01" step="any" value="${+l.qty}"></label>
  <label>Charge per unit (£)<input id="fx-r" type="number" min="0" step="0.01" value="${l.unit_rate ?? cur?.rate ?? ''}"></label>
  <label>${cur ? `Agreed rate on that date: <b>${money(cur.rate)}</b>` : '<span class="muted">No agreed rate for that date</span>'}</label></div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blFixSave" data-id="${l.id}">Save, ready to bill</button></div>`);
}
async function fixSave(id) {
  const l = byId('billing_lines', id), v = $('#fx-v').value, q = +$('#fx-q').value, r = $('#fx-r').value;
  if (!v || r === '' || !(q > 0)) return toast('Choose the service, quantity and charge', true);
  const cur = currentRate(l.client_id, v, l.completed_on);
  closeModal();
  const { error } = await sb.from('billing_lines').update({ service_id: v, qty: q, unit_rate: +r, rate_card_id: cur && +cur.rate === +r ? cur.id : null, status: 'ready', review_reason: null }).eq('id', id);
  if (error) return toast(niceError(error), true); toast('Ready to bill'); reload();
}
function rateModal(cid, sid) {
  const cur = sid && currentRate(cid, sid);
  openModal(`<h3>Set an agreed rate</h3><p class="hint" style="margin-top:0">${esc(cName(cid))}. Work already recorded keeps its rate; the new rate applies to work completed from the start date.</p><div class="g2">
  <label>Service<select id="rt-s">${opt([['', 'Choose…']].concat(rows('billing_services').filter((s) => s.active).map((s) => [s.id, `${s.name} (per ${s.unit})`])), sid)}</select></label>
  <label>Rate (£, before VAT)<input id="rt-r" type="number" min="0" step="0.01" value="${cur ? cur.rate : ''}"></label>
  <label>Applies from<input id="rt-d" type="date" value="${today()}"></label>
  <label>Note <span class="muted">(optional)</span><input id="rt-n" placeholder="e.g. 2027 price list"></label></div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blRateSave" data-c="${cid}">Save rate</button></div>`);
}
async function rateSave(cid) {
  const s = $('#rt-s').value, r = $('#rt-r').value, d = $('#rt-d').value, note = $('#rt-n').value.trim() || null;
  if (!s || r === '' || +r < 0 || !d) return toast('Choose the service, rate and start date', true);
  const open = rows('rate_cards').filter((x) => x.client_id === cid && x.service_id === s && (!x.valid_to || x.valid_to >= d));
  if (open.some((x) => x.valid_from >= d)) return toast('There is already a rate starting on or after that date for this service', true);
  closeModal();
  for (const x of open) { const { error } = await sb.from('rate_cards').update({ valid_to: addDays(d, -1) }).eq('id', x.id); if (error) return toast(niceError(error), true); }
  const { error } = await sb.from('rate_cards').insert({ client_id: cid, service_id: s, rate: +r, valid_from: d, note });
  if (error) return toast(niceError(error), true); toast('Rate saved'); reload();
}
function zohoModal(d) {
  const acct = byId('billing_accounts', d.client_id), due = addDays(today(), acct?.payment_terms_days ?? 30);
  openModal(`<h3>Record the Zoho invoice</h3><p class="hint" style="margin-top:0">${esc(cName(d.client_id))} · ${money(d.total)} before VAT. Enter the details from the invoice you created in Zoho Invoice.</p><div class="g2">
  <label>Zoho invoice number<input id="zo-n" placeholder="e.g. INV-000123"></label><label>Invoice date<input id="zo-i" type="date" value="${today()}"></label>
  <label>Due date<input id="zo-d" type="date" value="${due}"></label></div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blZohoSave" data-id="${d.id}">Save</button></div>`);
}
function payModal(d) {
  openModal(`<h3>Update payment · ${esc(d.zoho_invoice_number)}</h3><p class="hint" style="margin-top:0">${esc(cName(d.client_id))} · invoice total ${money(d.total)} before VAT · due ${fd(d.due_date)}. Copy the status and balance from Zoho.</p><div class="g2">
  <label>Payment status<select id="py-s">${opt([['unpaid', 'Unpaid'], ['part_paid', 'Part paid'], ['paid', 'Paid in full'], ['void', 'Void in Zoho']], d.payment_status)}</select></label>
  <label>Outstanding balance (£)<input id="py-b" type="number" min="0" step="0.01" value="${d.balance ?? d.total}"></label>
  <label class="full">Note <span class="muted">(e.g. date received, bank reference)</span><input id="py-n" value=""></label></div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blPaySave" data-id="${d.id}">Save</button></div>`);
}
function copyText(d) {
  const ls = draftLines(d.id);
  return ls.map((l) => [`${sName(l.site_id)} – ${l.description || svcName(l.service_id)}${job(l) ? ' (' + job(l).cert_no + ')' : ''} – completed ${fd(l.completed_on)}`, +l.qty, (+l.unit_rate).toFixed(2), (+l.amount).toFixed(2)].join('\t')).join('\n');
}

// ---------- events ----------
// Billing inputs are handled here (main.js only routes the older data-* fields): selects and number boxes on change, search as you type.
const BL_SEL = '[data-bl],[data-ba],[data-blui],[data-blf]';
document.addEventListener('change', (e) => { const el = e.target; if (el.matches && el.matches(BL_SEL) && el.dataset.blui !== 'q' && blField(el, true)) window.__render(); });
document.addEventListener('input', (e) => { const el = e.target; if (el.matches && el.matches('[data-blui=q],#bw-r') && blField(el, false)) window.__render(); });
export function blField(el, isChange) {
  if (el.dataset.blui) {
    const k = el.dataset.blui;
    if (k === 'addc') { const s = $('#bw-s'); s.innerHTML = opt([['', 'Choose…']].concat(rows('sites').filter((x) => x.client_id === el.value && x.status !== 'Archived').map((x) => [x.id, x.name])), ''); fillRate(); return false; }
    S[k] = el.value; return true;
  }
  if (el.dataset.blf) { fillRate(); return false; }
  if (el.id === 'bw-r') { el.dataset.touched = '1'; return false; }
  if (el.dataset.bl) {
    if (!isChange) return false;
    const [f, id] = el.dataset.bl.split('|'), v = +el.value;
    if (!(v > 0)) { toast('Quantity must be more than 0', true); return false; }
    sb.from('billing_lines').update({ [f]: v }).eq('id', id).then(({ error }) => { if (error) toast(niceError(error), true); reload(); });
    return false;
  }
  if (el.dataset.ba) {
    if (!isChange) return false;
    const [f, cid] = el.dataset.ba.split('|'); let v = el.type === 'number' ? (el.value === '' ? 30 : +el.value) : el.value.trim() || null;
    const has = byId('billing_accounts', cid);
    const p = has ? sb.from('billing_accounts').update({ [f]: v, updated_at: new Date().toISOString() }).eq('client_id', cid) : sb.from('billing_accounts').insert({ client_id: cid, [f]: v });
    p.then(({ error }) => { if (error) toast(niceError(error), true); else toast('Saved'); reload(); });
    return false;
  }
  return null;
}

export async function blClick(d, btn) {
  switch (d.act) {
    case 'blAdd': addModal(); return true;
    case 'blAddSave': await addSave(); return true;
    case 'blFix': fixModal(byId('billing_lines', d.id)); return true;
    case 'blFixSave': await fixSave(d.id); return true;
    case 'blVoid': { openModal(`<h3>Don't bill this work</h3><label>Reason<input id="vd-r" placeholder="e.g. Free revisit under warranty"></label><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blVoidSave" data-id="${d.id}">Don't bill</button></div>`); return true; }
    case 'blVoidSave': { const r = $('#vd-r').value.trim(); if (!r) { toast('Give a reason', true); return true; } closeModal(); const { error } = await sb.from('billing_lines').update({ status: 'void', void_reason: r }).eq('id', d.id); if (error) toast(niceError(error), true); else toast('Marked as not billable'); await reload(); return true; }
    case 'blElse': openModal(`<h3>Already billed in Zoho</h3><p class="hint" style="margin-top:0">This work will never go into a draft.</p><label>Zoho invoice number or note<input id="el-r" placeholder="e.g. INV-000098"></label><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blElseSave" data-id="${d.id}">Mark as already billed</button></div>`); return true;
    case 'blElseSave': { const r = $('#el-r').value.trim(); if (!r) { toast('Enter the Zoho invoice number or a note', true); return true; } closeModal(); const { error } = await sb.from('billing_lines').update({ status: 'billed_elsewhere', review_reason: 'Already billed: ' + r }).eq('id', d.id); if (error) toast(niceError(error), true); else toast('Marked as already billed'); await reload(); return true; }
    case 'blBuild': btn.disabled = true; await rpc('build_billing_drafts', {}, (n) => (n ? `${n} line${n === 1 ? '' : 's'} added to drafts` : 'Nothing new to add (a day already invoiced keeps its lines waiting)')); if (!location.hash.includes('drafts')) location.hash = '#/billing/drafts'; return true;
    case 'blHold': if (await confirmBox('Take this line out of the draft? It goes back to To bill for review.', 'Take out')) { const { error } = await sb.from('billing_lines').update({ draft_id: null, status: 'needs_review', review_reason: 'Taken out of a draft' }).eq('id', d.id); if (error) toast(niceError(error), true); await reload(); } return true;
    case 'blApprove': await rpc('approve_billing_draft', { did: d.id }, 'Approved. Now create the invoice in Zoho.'); return true;
    case 'blReopen': await rpc('reopen_billing_draft', { did: d.id }, 'Reopened'); return true;
    case 'blCopy': { try { await navigator.clipboard.writeText(copyText(byId('billing_drafts', d.id))); toast('Lines copied: description, qty, rate, amount'); } catch { openModal(`<h3>Lines for Zoho</h3><textarea style="min-height:200px">${esc(copyText(byId('billing_drafts', d.id)))}</textarea><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Close</button></div>`, true); } return true; }
    case 'blZoho': zohoModal(byId('billing_drafts', d.id)); return true;
    case 'blZohoSave': { const n = $('#zo-n').value.trim(), i = $('#zo-i').value, du = $('#zo-d').value; if (!n || !du) { toast('Enter the Zoho invoice number and due date', true); return true; }
      if (rows('billing_drafts').some((x) => (x.zoho_invoice_number || '').toLowerCase() === n.toLowerCase())) { toast('That Zoho invoice number is already recorded', true); return true; }
      closeModal(); await rpc('record_zoho_invoice', { did: d.id, inv_no: n, issued: i || null, due: du }, 'Zoho invoice recorded'); return true; }
    case 'blPay': payModal(byId('billing_drafts', d.id)); return true;
    case 'blPaySave': { const s = $('#py-s').value, b = $('#py-b').value, dr = byId('billing_drafts', d.id);
      const bal = s === 'paid' || s === 'void' ? 0 : +b; if (b === '' || bal < 0 || bal > +dr.total) { toast(`Balance must be between £0 and ${money(dr.total)}`, true); return true; }
      if (s === 'part_paid' && (bal === 0 || bal === +dr.total)) { toast('For part paid, the balance is between £0 and the total', true); return true; }
      const note = $('#py-n').value.trim() || null; closeModal(); await rpc('record_invoice_payment', { did: d.id, pstatus: s, outstanding: bal, note }, 'Payment updated'); return true; }
    case 'blRate': rateModal(d.c, d.s); return true;
    case 'blRateSave': await rateSave(d.c); return true;
    case 'blSvcAdd': openModal(`<h3>Add a service</h3><div class="g2"><label>Name<input id="sv-n" placeholder="e.g. Fire door inspection"></label><label>Charged per<select id="sv-u">${opt([['visit', 'visit'], ['site', 'site'], ['item', 'item'], ['hour', 'hour'], ['day', 'day'], ['person', 'person']], 'visit')}</select></label></div><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="blSvcSave">Add</button></div>`); return true;
    case 'blSvcSave': { const n = $('#sv-n').value.trim(), unit = $('#sv-u').value; if (!n) { toast('Name the service', true); return true; } closeModal(); const code = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'service';
      const { error } = await sb.from('billing_services').insert({ code, name: n, unit }); if (error) toast(niceError(error), true); else toast('Service added'); await reload(); return true; }
  }
  return false;
}

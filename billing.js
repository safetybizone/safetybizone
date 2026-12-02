// Billing, Phase 1 (migration 017).
// Safetybiz One prices the work (a rate card per organisation), collects it into one draft invoice per organisation per
// completion day, approves and numbers invoices, makes the PDF and emails it to the client. Payments are matched in Xero;
// in Phase 1 an authorised Safetybiz admin records each matched payment here, which gives the outstanding balance and overdue status.
// Phase 2 (not built): sync matched payments and balances from Xero (billing_accounts.xero_contact_id,
// invoices.xero_invoice_id, invoice_payments.xero_payment_id / source 'xero').
// Only superadmins and Safetybiz admins with the Billing permission see any of it (the database enforces this).
import { sb, D, $, esc, today, addDays, fd, ft, toast, openModal, closeModal, confirmBox, rows, byId, fetchAll, niceError, ICON } from './core.js';
import { invoicePDF } from './pdf.js';

ICON.bill = '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>';
const S = { loaded: false, loading: null, client: '', inv: 'open', q: '' };
const TABS = [['work', 'To bill'], ['drafts', 'Drafts'], ['invoices', 'Invoices'], ['rates', 'Rate cards'], ['settings', 'Settings']];
export const canBill = (me) => !!me && me.role === 'admin' && (me.is_super || me.can_bill);
const isSuper = () => !!window.__me?.is_super;

// ---------- data ----------
export async function loadBilling(force) {
  if (S.loaded && !force) return;
  if (S.loading && !force) return S.loading;
  S.loading = Promise.all(['billing_services', 'rate_cards', 'billing_lines', 'invoices_v', 'billing_accounts', 'invoice_payments', 'billing_settings'].map((t) => fetchAll(t))
    .concat(['billing_deals', 'billing_deal_services'].map((t) => fetchAll(t).catch(() => []))))
    .then(([svc, rc, bl, iv, ba, ip, bs, dl, dls]) => { Object.assign(D, { billing_services: svc, rate_cards: rc, billing_lines: bl, invoices: iv, billing_accounts: ba, invoice_payments: ip, billing_deals: dl, billing_deal_services: dls }); S.settings = bs[0] || {}; S.loaded = true; })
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
const money = (n) => (n == null || n === '' ? '—' : (+n < 0 ? '-£' : '£') + Math.abs(+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const cName = (id) => byId('clients', id)?.name || 'Unknown organisation';
const sName = (id) => byId('sites', id)?.name || '—';
const svcName = (id) => byId('billing_services', id)?.name || 'No service';
const jid = (l) => l.service_job_id || l.extra_for_job;
const job = (l) => jid(l) && byId('service_jobs', jid(l));
const lineRef = (l) => (job(l) ? `<a href="#/service/${jid(l)}">${esc(job(l).cert_no)}</a>` : l.source === 'manual' ? '<span class="tag">Added in portal</span>' : '');
const lineText = (l) => (l.description || svcName(l.service_id)) + (job(l) ? ` (${job(l).cert_no})` : '');
const lines = (f) => rows('billing_lines').filter(f);
const acctOf = (cid) => rows('billing_accounts').find((a) => a.client_id === cid);
const dealSvcs = (did) => rows('billing_deal_services').filter((x) => x.deal_id === did).map((x) => x.service_id);
const dealsFor = (cid) => rows('billing_deals').filter((d) => !d.client_id || d.client_id === cid).sort((a, b) => a.name.localeCompare(b.name));
// sites on a draft where a deal would save money and isn't applied yet
const dealSites = (i, d) => { const sv = dealSvcs(d.id), ls = invLines(i.id); if (sv.length < 2) return [];
  return [...new Set(ls.map((l) => l.site_id))].filter((st) => { const at = ls.filter((l) => l.site_id === st && sv.includes(l.service_id));
    return sv.every((v) => at.some((l) => l.service_id === v)) && at.reduce((t, l) => t + +l.amount, 0) > +d.price && !ls.some((l) => l.deal_id === d.id && l.site_id === st); }); };
const isDisc = (l) => byId('billing_services', l.service_id)?.code === 'discount';
const invLines = (iid) => lines((l) => l.invoice_id === iid).sort((a, b) => isDisc(a) - isDisc(b) || sName(a.site_id).localeCompare(sName(b.site_id)) || svcName(a.service_id).localeCompare(svcName(b.service_id)));
const pays = (iid) => rows('invoice_payments').filter((p) => p.invoice_id === iid).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
const clientsOpts = (blank) => [['', blank]].concat(rows('clients').slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => [c.id, c.name]));
const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(v ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const isPre = (l) => (l.review_reason || '').startsWith('Completed before billing');
// state comes from the database view (invoices_v): draft; approved → outstanding / part_paid / overdue / paid; cancelled
const STATE = { draft: ['Draft', 'warn'], outstanding: ['Outstanding', 'warn'], part_paid: ['Part paid', 'warn'], overdue: ['Overdue', 'bad'], paid: ['Paid', 'ok'], cancelled: ['Cancelled', ''] };
const grpTag = (i) => (i.invoice_group === 'consultancy' ? ' <span class="tag k-region">Consultancy</span>' : '');
const stateTag = (i) => { const [l, c] = STATE[i.state] || [i.state, '']; return `<span class="tag ${c}">${l}</span>`; };
const sentTag = (i) => (i.status !== 'approved' ? '' : i.sent_at ? `<span class="tag ok" title="${esc(i.sent_to || '')}">Emailed ${fd(i.sent_at)}</span>` : '<span class="tag warn">Not emailed</span>');
function currentRate(cid, sid, on = today()) {
  return rows('rate_cards').filter((r) => r.client_id === cid && r.service_id === sid && r.valid_from <= on && (!r.valid_to || r.valid_to >= on)).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
}
const settingsReady = () => { const s = S.settings || {}; return !!(s.legal_name && s.address && s.bank_sort_code && s.bank_account_no && (!s.vat_registered || s.vat_number)); };
const nextNo = () => (S.settings?.number_prefix || 'SB-') + String(S.settings?.next_number || 1).padStart(5, '0');
export const billingCounts = () => (S.loaded ? { review: lines((l) => l.status === 'needs_review').length, overdue: rows('invoices').filter((i) => i.state === 'overdue').length } : {});
const pdfLines = (iid) => invLines(iid).map((l) => ({ site: l.site_id ? sName(l.site_id) : '', description: lineText(l), completed_on: l.completed_on, qty: l.qty, unit_rate: l.unit_rate, amount: l.amount }));
const btnRow = (cancel, act, id, yes, extra = '') => `<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close">${cancel}</button><button class="btn pri" data-act="${act}"${id ? ` data-id="${id}"` : ''}${extra}>${yes}</button></div>`;

// ---------- views ----------
export function blView(tab) {
  if (!S.loaded) { loadBilling().then(() => window.__render()); return '<div class="page"><p class="muted">Loading billing…</p></div>'; }
  tab = TABS.some(([k]) => k === tab) ? tab : 'work';
  const c = { work: lines((l) => l.status === 'needs_review').length || null, drafts: rows('invoices').filter((i) => i.status === 'draft').length || null,
    invoices: rows('invoices').filter((i) => ['outstanding', 'part_paid', 'overdue'].includes(i.state)).length || null, settings: settingsReady() ? null : '!' };
  const body = { work: vWork, drafts: vDrafts, invoices: vInvoices, rates: vRates, settings: vSettings }[tab]();
  return `<div class="page"><p class="hint" style="margin-top:0">Price the work, then approve and email invoices from here. Payments are matched in <b>Xero</b>: record each matched payment on its invoice. Only Safetybiz billing users can see this.</p>
  <nav class="tabs" style="margin:0 0 16px">${TABS.map(([k, l]) => `<a href="#/billing/${k}" class="${tab === k ? 'on' : ''}">${l}${c[k] ? `<span class="n">${c[k]}</span>` : ''}</a>`).join('')}</nav>${body}</div>`;
}

function vWork() {
  const rev = lines((l) => l.status === 'needs_review').sort((a, b) => a.completed_on.localeCompare(b.completed_on)), ready = lines((l) => l.status === 'ready');
  const pre = rev.filter(isPre), other = rev.filter((l) => !isPre(l));
  const row = (l, btns) => `<tr><td data-l="Organisation · site"><b>${esc(cName(l.client_id))}</b><br><span class="muted">${esc(sName(l.site_id))}</span></td><td data-l="Service">${esc(l.description || svcName(l.service_id))}<br>${lineRef(l)}</td><td data-l="Completed">${fd(l.completed_on)}</td><td data-l="Qty">${+l.qty}</td><td data-l="Charge">${l.unit_rate != null ? money(l.amount) : '<span class="tag bad">No rate</span>'}</td><td data-l="Why">${esc(l.review_reason || '')}</td><td><div class="row" style="flex-wrap:nowrap">${btns(l)}</div></td></tr>`;
  const head = '<thead><tr><th>Organisation · site</th><th>Service</th><th>Completed</th><th>Qty</th><th>Charge</th><th>Why</th><th></th></tr></thead>';
  return `<div class="sect"><div><h2>Billable work</h2><p class="hint">Issued service jobs arrive here automatically at the organisation's agreed rate. Add work done outside the portal, or items supplied to a store (such as a new extinguisher), with <b>Add work or items</b>. Prices are before VAT.</p></div><div class="row"><button class="btn" data-act="blAdd">+ Add work or items</button><button class="btn pri" data-act="blBuild"${ready.length ? '' : ' disabled'}>Build drafts${ready.length ? ` (${ready.length} ready)` : ''}</button></div></div>
  ${other.length ? `<div class="panel" style="margin-bottom:16px"><h3 style="font-size:16px;margin-bottom:4px">Needs review (${other.length})</h3><p class="hint" style="margin-top:0">No agreed rate, no charge yet, or taken off an invoice. Set the charge (or add a rate on <a href="#/billing/rates">Rate cards</a>), then it is ready to bill.</p>
    <div class="tw"><table class="stack">${head}<tbody>${other.map((l) => row(l, (x) => `<button class="btn sm" data-act="blFix" data-id="${x.id}">Set charge</button><button class="btn sm ghost" data-act="blVoid" data-id="${x.id}">Don't bill</button>`)).join('')}</tbody></table></div></div>` : ''}
  ${pre.length ? `<div class="panel" style="margin-bottom:16px"><h3 style="font-size:16px;margin-bottom:4px">Completed before billing started (${pre.length})</h3><p class="hint" style="margin-top:0">Certificates issued before billing was switched on. If one was already invoiced (for example in Zoho or Xero), choose <b>Already billed</b> so it is never billed twice; otherwise <b>Bill it</b>.</p>
    <div class="tw"><table class="stack">${head}<tbody>${pre.map((l) => row(l, (x) => `<button class="btn sm" data-act="blFix" data-id="${x.id}">Bill it</button><button class="btn sm ghost" data-act="blElse" data-id="${x.id}">Already billed</button>`)).join('')}</tbody></table></div></div>` : ''}
  <div class="panel"><h3 style="font-size:16px;margin-bottom:4px">Ready to bill (${ready.length})</h3><p class="hint" style="margin-top:0"><b>Build drafts</b> puts these into one draft invoice per organisation per completion day. Consultancy visits go on their own invoice.</p>
  ${ready.length ? `<div class="tw"><table class="stack">${head}<tbody>${ready.sort((a, b) => a.completed_on.localeCompare(b.completed_on)).map((l) => row(l, (x) => `<button class="btn sm ghost" data-act="blFix" data-id="${x.id}">Change</button>`)).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Nothing waiting.</p>'}</div>`;
}

function vDrafts() {
  const ds = rows('invoices').filter((i) => i.status === 'draft').sort((a, b) => a.work_date.localeCompare(b.work_date) || cName(a.client_id).localeCompare(cName(b.client_id)));
  if (!ds.length) return '<div class="empty"><h3>No draft invoices</h3><p class="muted">Build drafts from the work that is ready to bill.</p><a class="btn" href="#/billing/work">Go to To bill</a></div>';
  return `${settingsReady() ? '' : '<div class="panel" style="margin-bottom:16px"><b>Before the first approval:</b> a superadmin fills in Safetybiz\'s invoice details (name, address, VAT, bank) under <a href="#/billing/settings">Settings</a>.</div>'}
  <div class="tw"><table class="stack"><thead><tr><th>Organisation</th><th>Work completed</th><th>Lines</th><th>Sites</th><th style="text-align:right">Subtotal</th><th>Status</th></tr></thead><tbody>
  ${ds.map((d) => { const ls = invLines(d.id); return `<tr class="click" data-go="invoice/${d.id}"><td data-l="Organisation"><b>${esc(cName(d.client_id))}</b>${grpTag(d)}</td><td data-l="Work completed">${fd(d.work_date)}</td><td data-l="Lines">${ls.length}</td><td data-l="Sites">${new Set(ls.map((l) => l.site_id)).size}</td><td data-l="Subtotal" style="text-align:right"><b>${money(d.subtotal)}</b></td><td data-l="Status">${stateTag(d)}</td></tr>`; }).join('')}</tbody></table></div>`;
}

export function blInvoiceView(id) {
  if (!S.loaded) { loadBilling().then(() => window.__render()); return '<div class="page"><p class="muted">Loading…</p></div>'; }
  const i = byId('invoices', id); if (!i) return '<div class="page"><div class="empty"><h3>Invoice not found</h3><p class="muted"><a href="#/billing/invoices">Back to invoices</a></p></div></div>';
  const ls = invLines(id), sites = new Set(ls.map((l) => l.site_id).filter(Boolean)), draft = i.status === 'draft', ps = pays(id), live = ps.filter((p) => !p.removed_at);
  const acts = draft ? `<button class="btn" data-act="blLine" data-id="${id}">+ Add line</button><button class="btn" data-act="blDisc" data-id="${id}"${ls.length ? '' : ' disabled'}>Discount</button><button class="btn pri" data-act="blApprove" data-id="${id}"${ls.length && settingsReady() ? '' : ' disabled'}>${i.number ? 'Approve again' : 'Approve and number'}</button>`
    : i.status === 'approved' ? `${live.length ? '' : `<button class="btn" data-act="blReopen" data-id="${id}">Edit invoice</button>`}<button class="btn" data-act="blPdf" data-id="${id}">Download PDF</button><button class="btn${i.sent_at ? '' : ' pri'}" data-act="blEmail" data-id="${id}">${i.sent_at ? 'Email again' : 'Email to client'}</button>${+i.balance > 0 ? `<button class="btn${i.sent_at ? ' pri' : ''}" data-act="blPay" data-id="${id}">Record payment</button>` : ''}`
    : `<button class="btn" data-act="blPdf" data-id="${id}">Download PDF</button>`;
  const kind = i.invoice_group === 'consultancy' ? 'consultancy invoice' : 'invoice';
  const title = draft ? (i.number ? `${kind[0].toUpperCase() + kind.slice(1)} ${esc(i.number)} (editing) · ${esc(cName(i.client_id))}` : `Draft ${kind} · ${esc(cName(i.client_id))}`) : `${kind[0].toUpperCase() + kind.slice(1)} ${esc(i.number)} · ${esc(cName(i.client_id))}`;
  const stat = (l, v, al) => `<div class="stat${al ? ' alert' : ''}"><span>${l}</span><b style="font-size:20px">${v}</b></div>`;
  const facts = draft ? '' : `<div class="stats">${stat('Invoice date', fd(i.issue_date))}${stat('Due', fd(i.due_date), i.state === 'overdue')}${stat('Total (inc. VAT)', money(i.total))}${stat('Paid', money(i.paid))}${stat('Outstanding', i.status === 'cancelled' ? '—' : money(i.balance), +i.balance > 0 && i.status === 'approved')}</div>
    <p class="hint">Bill to <b>${esc(i.bill_to_name || '')}</b>${i.bill_to_email ? ' · ' + esc(i.bill_to_email) : ''}${i.po_number ? ' · PO ' + esc(i.po_number) : ''} · ${sentTag(i)}${i.cancel_reason ? ` · Cancelled: ${esc(i.cancel_reason)}` : ''}</p>`;
  const span = draft ? '<td></td>' : '';
  const vatRows = draft ? `<tr><td colspan="6" style="text-align:right" class="muted">VAT is added when the invoice is approved${S.settings?.vat_registered ? ` (${+S.settings.vat_rate}%)` : ' (not VAT registered)'}</td>${span}</tr>`
    : `<tr><td colspan="6" style="text-align:right">VAT${+i.vat_rate ? ` at ${+i.vat_rate}%` : ''}</td><td style="text-align:right">${money(i.vat)}</td></tr><tr><td colspan="6" style="text-align:right"><b>Total</b></td><td style="text-align:right"><b>${money(i.total)}</b></td></tr>`;
  return `<div class="page"><p><a href="#/billing/${draft ? 'drafts' : 'invoices'}">← ${draft ? 'Drafts' : 'Invoices'}</a></p>
  <div class="sect"><div><h2>${title}</h2><p class="hint">Work completed ${fd(i.work_date)} · ${ls.length} line${ls.length === 1 ? '' : 's'} across ${sites.size} site${sites.size === 1 ? '' : 's'} · ${stateTag(i)}</p></div><div class="row">${acts}</div></div>
  ${facts}
  ${draft ? (() => { const av = dealsFor(i.client_id).filter((d) => d.active && dealSites(i, d).length); return av.length ? `<div class="panel" style="margin-bottom:16px"><b>Deal available.</b> ${av.map((d) => `${esc(d.name)}: ${money(d.price)} per site (${dealSites(i, d).length} site${dealSites(i, d).length === 1 ? '' : 's'}) <button class="btn sm pri" data-act="blDealApply" data-id="${id}" data-d="${d.id}">Apply deal</button>`).join('<br>')}</div>` : ''; })() : ''}
  ${draft && !settingsReady() ? '<div class="panel" style="margin-bottom:16px">Safetybiz\'s invoice details aren\'t complete yet, so this draft can\'t be approved. A superadmin fills them in under <a href="#/billing/settings">Settings</a>.</div>' : ''}
  <div class="tw"><table class="stack"><thead><tr><th>Site</th><th>Service</th><th>Completed</th><th>Reference</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th>${draft ? '<th></th>' : ''}</tr></thead><tbody>
  ${ls.map((l) => `<tr><td data-l="Site"><b>${l.site_id ? esc(sName(l.site_id)) : ''}</b></td><td data-l="Service">${esc(l.description || svcName(l.service_id))}${l.description ? `<br><span class="muted">${esc(svcName(l.service_id))}</span>` : ''}</td><td data-l="Completed">${fd(l.completed_on)}</td><td data-l="Reference">${lineRef(l)}</td>
    <td data-l="Qty" style="text-align:right">${draft ? `<input type="number" min="0.01" step="any" value="${+l.qty}" data-bl="qty|${l.id}" style="width:80px;text-align:right">` : +l.qty}</td><td data-l="Rate" style="text-align:right;white-space:nowrap">${money(l.unit_rate)}</td><td data-l="Amount" style="text-align:right;white-space:nowrap"><b>${money(l.amount)}</b></td>
    ${draft ? `<td>${l.source === 'manual' ? `<button class="btn sm ghost" data-act="blLineDel" data-id="${l.id}">Remove</button>` : `<button class="btn sm ghost" data-act="blHold" data-id="${l.id}">Take out</button>`}</td>` : ''}</tr>`).join('')}
  <tr><td colspan="6" style="text-align:right">Subtotal</td><td style="text-align:right"><b>${money(i.subtotal)}</b></td>${span}</tr>${vatRows}</tbody></table></div>
  ${draft ? `<p class="hint">Use <b>+ Add line</b> for anything else to bill on this invoice, such as items supplied. ${i.number ? `This is invoice ${esc(i.number)} being edited. Approving again keeps its number and dates and locks it.${i.sent_at ? ' The client already has the earlier version: email them the corrected one after approving.' : ''}` : `Approving gives the invoice the next number (${esc(nextNo())}) and locks it.`} A line taken out goes back to <a href="#/billing/work">To bill</a>.</p>` : ''}
  ${!draft ? `<div class="panel" style="margin-top:16px"><h3 style="font-size:16px">Payments matched in Xero</h3><p class="hint" style="margin-top:0">Record each payment once it is matched in Xero, with its Xero reference.</p>
    ${ps.length ? `<div class="tw"><table class="stack"><thead><tr><th>Received</th><th>Amount</th><th>Method</th><th>Xero reference</th><th>Note</th><th></th></tr></thead><tbody>${ps.map((p) => `<tr${p.removed_at ? ' style="opacity:.55"' : ''}><td data-l="Received">${fd(p.paid_on)}</td><td data-l="Amount"><b>${money(p.amount)}</b></td><td data-l="Method">${esc(p.method)}</td><td data-l="Xero reference"><b>${esc(p.xero_ref)}</b></td><td data-l="Note" class="muted">${esc(p.note || '')}${p.removed_at ? ` · Removed: ${esc(p.remove_reason)}` : ''}</td><td>${p.removed_at || p.source !== 'manual' ? '' : `<button class="btn sm ghost" data-act="blPayDel" data-id="${p.id}">Remove</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">No payments recorded yet.</p>'}</div>
    ${i.status === 'approved' && !live.length ? `<p class="hint" style="margin-top:12px">Raised in error? <a href="#" data-act="blCancel" data-id="${id}">Cancel this invoice</a> (the number is kept and its work goes back to To bill).</p>` : ''}` : ''}</div>`;
}

function vInvoices() {
  const all = rows('invoices').filter((i) => i.status !== 'draft');
  const open = all.filter((i) => ['outstanding', 'part_paid', 'overdue'].includes(i.state)), od = all.filter((i) => i.state === 'overdue');
  const sum = (l) => l.reduce((t, i) => t + +(i.balance || 0), 0), q = S.q.toLowerCase();
  const match = (i) => S.inv === 'all' || (S.inv === 'open' ? open.includes(i) : S.inv === 'unsent' ? i.status === 'approved' && !i.sent_at : i.state === S.inv);
  const list = all.filter((i) => match(i) && (!q || [i.number, cName(i.client_id)].join(' ').toLowerCase().includes(q))).sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
  const unsent = all.filter((i) => i.status === 'approved' && !i.sent_at).length;
  const tile = (l, v, al) => `<div class="stat${al ? ' alert' : ''}"><span>${l}</span><b>${v}</b></div>`;
  return `<div class="stats">${tile('Outstanding invoices', open.length, open.length)}${tile('Outstanding balance', money(sum(open)))}${tile('Overdue invoices', od.length, od.length)}${tile('Overdue balance', money(sum(od)), od.length)}</div>
  ${unsent ? `<p class="hint">${unsent} approved invoice${unsent === 1 ? ' has' : 's have'} not been emailed yet.</p>` : ''}
  <div class="row" style="margin:16px 0 10px"><select data-blui="inv" style="max-width:240px">${opt([['open', 'Outstanding and overdue'], ['overdue', 'Overdue only'], ['unsent', 'Not emailed yet'], ['paid', 'Paid'], ['cancelled', 'Cancelled'], ['all', 'All invoices']], S.inv)}</select><input id="bl-q" type="search" data-blui="q" value="${esc(S.q)}" placeholder="Search invoice number or organisation…" style="max-width:320px"></div>
  ${list.length ? `<div class="tw"><table class="stack"><thead><tr><th>Invoice</th><th>Organisation</th><th>Issued</th><th>Due</th><th style="text-align:right">Total</th><th style="text-align:right">Outstanding</th><th>Status</th><th></th></tr></thead><tbody>
  ${list.map((i) => `<tr><td data-l="Invoice"><a href="#/invoice/${i.id}"><b>${esc(i.number)}</b></a></td><td data-l="Organisation">${esc(cName(i.client_id))}${grpTag(i)}</td><td data-l="Issued">${fd(i.issue_date)}</td><td data-l="Due">${fd(i.due_date)}</td><td data-l="Total" style="text-align:right">${money(i.total)}</td><td data-l="Outstanding" style="text-align:right"><b>${i.status === 'cancelled' ? '—' : money(i.balance)}</b></td><td data-l="Status">${stateTag(i)} ${sentTag(i)}</td><td>${+i.balance > 0 && i.status === 'approved' ? `<button class="btn sm" data-act="blPay" data-id="${i.id}">Record payment</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty"><h3>No invoices here</h3><p class="muted">${all.length ? 'Try another filter.' : 'Approve a draft and it appears here.'}</p></div>`}
  <p class="hint">Balances follow the payments recorded here from Xero. Syncing them from Xero automatically comes in Phase 2.</p>`;
}

function vRates() {
  const cid = S.client;
  const pick = `<div class="row" style="margin-bottom:12px"><select data-blui="client" style="max-width:340px">${opt(clientsOpts('Choose an organisation…'), cid)}</select></div>`;
  const services = rows('billing_services').slice().sort((a, b) => a.name.localeCompare(b.name));
  const svcPanel = `<div class="panel" style="margin-top:16px"><div class="sect" style="margin:0 0 8px"><div><h3 style="font-size:16px">Services and items</h3><p class="hint" style="margin:0">What Safetybiz bills for: services (portal job types are linked, so issued jobs pick the right one) and items supplied to stores, such as a new fire extinguisher. An item's list price is used when an organisation has no agreed price for it.</p></div><div class="row"><button class="btn sm" data-act="blSvcAdd" data-k="service">+ Add service</button><button class="btn sm" data-act="blSvcAdd" data-k="item">+ Add item</button></div></div>
    <div class="tw"><table class="mini"><tbody>${services.filter((s) => s.code !== 'discount').map((s) => `<tr><td><b>${esc(s.name)}</b></td><td>${s.kind === 'item' ? '<span class="tag k-brand">Item</span>' : '<span class="tag">Service</span>'}</td><td class="muted">per ${esc(s.unit)}</td><td class="muted">${s.kind === 'item' ? (s.default_price != null ? 'List price ' + money(s.default_price) : 'No list price') : s.job_type ? 'Portal job: ' + esc(s.job_type.toUpperCase()) + (s.included_qty ? ` · covers up to ${s.included_qty} items` : '') : services.some((x) => x.extra_service_id === s.id) ? 'Added automatically for items over ' + services.find((x) => x.extra_service_id === s.id).included_qty : 'Added in portal'}</td><td>${s.kind === 'item' ? `<button class="btn sm ghost" data-act="blSvcEdit" data-id="${s.id}">Edit</button>` : ''}${s.active ? '' : '<span class="tag">Not in use</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
  if (!cid) return pick + '<div class="empty"><h3>Choose an organisation</h3><p class="muted">Every organisation has its own rate card: its own agreed price for each service.</p></div>' + svcPanel;
  const acct = acctOf(cid) || {}, rc = rows('rate_cards').filter((r) => r.client_id === cid), cl = byId('clients', cid) || {};
  return `${pick}<div class="sect"><div><h2>${esc(cName(cid))} rate card</h2><p class="hint">This organisation's own prices, before VAT. A new rate applies to work completed from its start date; work already recorded keeps the rate it was given.</p></div><button class="btn pri" data-act="blRate" data-c="${cid}">+ Set a rate</button></div>
  <div class="tw"><table class="stack"><thead><tr><th>Service or item</th><th style="text-align:right">Agreed rate</th><th>From</th><th>Earlier rates</th><th></th></tr></thead><tbody>
  ${services.filter((s) => s.active).map((s) => { const cur = currentRate(cid, s.id), next = rc.find((r) => r.service_id === s.id && r.valid_from > today()), old = rc.filter((r) => r.service_id === s.id && r !== cur && r !== next).sort((a, b) => b.valid_from.localeCompare(a.valid_from));
    return `<tr><td data-l="Service or item"><b>${esc(s.name)}</b> <span class="muted">per ${esc(s.unit)}</span>${s.kind === 'item' ? ' <span class="tag k-brand">Item</span>' : ''}</td><td data-l="Agreed rate" style="text-align:right">${cur ? `<b>${money(cur.rate)}</b>` : s.kind === 'item' && s.default_price != null ? `<span class="muted">List ${money(s.default_price)}</span>` : '<span class="tag warn">No rate</span>'}</td><td data-l="From">${cur ? fd(cur.valid_from) : '—'}${next ? `<br><span class="muted">${money(next.rate)} from ${fd(next.valid_from)}</span>` : ''}</td>
    <td data-l="Earlier rates" class="muted">${old.map((r) => `${money(r.rate)} ${fd(r.valid_from)}–${r.valid_to ? fd(r.valid_to) : ''}`).join('<br>') || '—'}</td><td><button class="btn sm" data-act="blRate" data-c="${cid}" data-s="${s.id}">${cur ? 'Change' : 'Set rate'}</button></td></tr>`; }).join('')}</tbody></table></div>
  <div class="panel" style="margin-top:16px"><h3 style="font-size:16px;margin-bottom:8px">Invoice details for ${esc(cName(cid))}</h3><p class="hint" style="margin-top:0">Printed on new invoices when they are approved. Leave blank to use the organisation's own name, address and contact email.</p><div class="g2">
    <label>Invoice to (name)<input value="${esc(acct.billing_name || '')}" data-ba="billing_name|${cid}" placeholder="${esc(cName(cid))}"></label>
    <label>Invoice email (where invoices are sent)<input type="email" value="${esc(acct.billing_email || '')}" data-ba="billing_email|${cid}" placeholder="${esc(cl.contact_email || '')}"></label>
    <label class="full">Invoice address<textarea data-ba="billing_address|${cid}" placeholder="${esc(cl.registered_address || cl.address || '')}" style="min-height:60px">${esc(acct.billing_address || '')}</textarea></label>
    <label>Payment terms (days)<input type="number" min="0" max="365" value="${esc(acct.payment_terms_days ?? S.settings?.payment_terms_days ?? 30)}" data-ba="payment_terms_days|${cid}"></label>
    <label>Purchase order number <span class="muted">(optional)</span><input value="${esc(acct.po_number || '')}" data-ba="po_number|${cid}"></label>
    <label>Xero contact ID <span class="muted">(for Phase 2, optional)</span><input value="${esc(acct.xero_contact_id || '')}" data-ba="xero_contact_id|${cid}"></label></div></div>${dealPanel(cid)}${svcPanel}`;
}

function dealPanel(cid) {
  const ds = dealsFor(cid);
  return `<div class="panel" style="margin-top:16px"><div class="sect" style="margin:0 0 8px"><div><h3 style="font-size:16px">Deals</h3><p class="hint" style="margin:0">A bundled price for services done together at a site, e.g. extinguishers + PAT testing for £90. On a draft invoice, <b>Apply deal</b> adds the saving as a minus line.</p></div><button class="btn sm" data-act="blDeal" data-c="${cid}">+ Add deal</button></div>
  ${ds.length ? `<div class="tw"><table class="mini"><tbody>${ds.map((d) => `<tr${d.active ? '' : ' style="opacity:.55"'}><td><b>${esc(d.name)}</b><br><span class="muted">${dealSvcs(d.id).map((v) => esc(svcName(v))).join(' + ')}</span></td><td style="white-space:nowrap"><b>${money(d.price)}</b> <span class="muted">per site</span></td><td>${d.client_id ? '<span class="tag">This organisation</span>' : '<span class="tag k-brand">All organisations</span>'}${d.active ? '' : ' <span class="tag">Off</span>'}</td><td><button class="btn sm ghost" data-act="blDealTog" data-id="${d.id}">${d.active ? 'Switch off' : 'Switch on'}</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">No deals yet.</p>'}</div>`;
}
function dealModal(cid) {
  const sv = rows('billing_services').filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name));
  openModal(`<h3>Add a deal</h3><p class="hint" style="margin-top:0">When a site has all the ticked services on the same invoice, together they cost the deal price. Prices are before VAT.</p><div class="g2">
  <label class="full">Name<input id="dl-n" placeholder="e.g. Extinguishers + PAT"></label>
  <div class="full"><b style="font-size:13px">Services in the deal</b>${sv.map((s) => `<label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" data-dls value="${s.id}" style="width:auto"> ${esc(s.name)}</label>`).join('')}</div>
  <label>Deal price per site (£)<input id="dl-p" type="number" min="0" step="0.01"></label>
  <label>For<select id="dl-c"><option value="${cid}">${esc(cName(cid))} only</option><option value="">All organisations</option></select></label></div>${btnRow('Cancel', 'blDealSave', '', 'Save deal')}`);
}
async function dealSave() {
  const n = $('#dl-n').value.trim(), p = $('#dl-p').value, c = $('#dl-c').value || null, sv = [...document.querySelectorAll('[data-dls]:checked')].map((x) => x.value);
  if (!n || p === '' || +p < 0) return toast('Give the deal a name and a price', true);
  if (sv.length < 2) return toast('Tick at least two services', true);
  closeModal();
  const { data, error } = await sb.from('billing_deals').insert({ name: n, price: +p, client_id: c }).select().single();
  if (error) return toast(niceError(error), true);
  const { error: e2 } = await sb.from('billing_deal_services').insert(sv.map((v) => ({ deal_id: data.id, service_id: v })));
  if (e2) return toast(niceError(e2), true); toast('Deal saved'); reload();
}

const SET_FIELDS = [['legal_name', 'Legal name', 'Safetybiz Ltd'], ['trading_name', 'Trading name', 'Safetybiz'], ['address', 'Address', 'Linton Avenue, Quedgeley, Gloucester GL2 2HR', 'area'], ['company_number', 'Company number', ''],
  ['email', 'Accounts email (client replies go here)', 'accounts@safetybiz.co.uk', 'email'], ['phone', 'Phone', '01452 452309'], ['website', 'Website', 'www.safetybiz.co.uk'],
  ['bank_name', 'Bank', ''], ['bank_account_name', 'Account name', ''], ['bank_sort_code', 'Sort code', '00-00-00'], ['bank_account_no', 'Account number', '12345678']];
function vSettings() {
  const s = S.settings || {}, dis = isSuper() ? '' : ' disabled';
  const f = ([k, l, ph, t]) => (t === 'area' ? `<label class="full">${l}<textarea data-bs="${k}"${dis} placeholder="${esc(ph)}" style="min-height:60px">${esc(s[k] || '')}</textarea></label>` : `<label>${l}<input${t ? ` type="${t}"` : ''} data-bs="${k}" value="${esc(s[k] || '')}" placeholder="${esc(ph)}"${dis}></label>`);
  return `${dis ? '<p class="hint">Only a superadmin can change these.</p>' : ''}${settingsReady() ? '' : `<div class="panel" style="margin-bottom:16px"><b>Needed before the first invoice:</b> legal name, address, sort code and account number${s.vat_registered ? ', VAT number' : ''}.</div>`}
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Safetybiz details on invoices</h3><p class="hint" style="margin-top:0">Each invoice keeps the details it was approved with, so changing them later doesn't alter earlier invoices.</p><div class="g2">${SET_FIELDS.slice(0, 7).map(f).join('')}</div></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">VAT</h3><div class="g2"><label class="chk full"><input type="checkbox" data-bs="vat_registered"${s.vat_registered ? ' checked' : ''}${dis}> Safetybiz is VAT registered (VAT is added to invoices)</label>
    ${s.vat_registered ? `<label>VAT number<input data-bs="vat_number" value="${esc(s.vat_number || '')}" placeholder="GB123456789"${dis}></label><label>VAT rate (%)<input type="number" min="0" max="100" step="0.01" data-bs="vat_rate" value="${esc(s.vat_rate ?? 20)}"${dis}></label>` : '<p class="hint full" style="margin:0">Invoices will show VAT as £0.00 (not VAT registered).</p>'}</div></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">How clients pay</h3><div class="g2">${SET_FIELDS.slice(7).map(f).join('')}
    <label>Default payment terms (days)<input type="number" min="0" max="365" data-bs="payment_terms_days" value="${esc(s.payment_terms_days ?? 30)}"${dis}></label></div></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Invoice numbers</h3><div class="g2"><label>Prefix<input data-bs="number_prefix" value="${esc(s.number_prefix || 'SB-')}"${dis}></label><label>Next number<input type="number" min="${esc(s.next_number || 1)}" data-bs="next_number" value="${esc(s.next_number || 1)}"${dis}></label>
    <p class="hint full" style="margin:0">The next invoice will be <b>${esc(nextNo())}</b>. Numbers are given in order on approval and never reused. To carry on from your current numbering, set the next number (it can only go up).</p></div></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:8px">Invoice email</h3><label>Message<textarea data-bs="email_message" style="min-height:70px"${dis}>${esc(s.email_message || '')}</textarea></label><p class="hint" style="margin-bottom:0">Sent from Safetybiz's email address with the PDF attached; client replies go to the accounts email above.</p></div>`;
}

// ---------- modals ----------
function addModal() {
  const cid = S.client || '';
  const grp = (k, l) => { const o = rows('billing_services').filter((s) => s.active && (s.kind || 'service') === k).sort((a, b) => a.name.localeCompare(b.name)); return o.length ? `<optgroup label="${l}">${opt(o.map((s) => [s.id, s.name]), '')}</optgroup>` : ''; };
  openModal(`<h3>Add work or items</h3><p class="hint" style="margin-top:0">For work done outside the portal, and items supplied to a store (for example a new fire extinguisher). Portal service jobs are added automatically when the certificate is issued.</p><div class="g2">
  <label>Organisation<select id="bw-c" data-blui="addc">${opt(clientsOpts('Choose…'), cid)}</select></label>
  <label>Site<select id="bw-s">${opt([['', 'Choose…']].concat(rows('sites').filter((s) => s.client_id === cid && s.status !== 'Archived').map((s) => [s.id, s.name])), '')}</select></label>
  <label>Service or item<select id="bw-v" data-blf="1"><option value="">Choose…</option>${grp('service', 'Services')}${grp('item', 'Items supplied')}</select></label>
  <label>Completed or supplied on<input id="bw-d" type="date" data-blf="1" value="${today()}" max="${today()}"></label>
  <label>Quantity<input id="bw-q" type="number" min="0.01" step="any" value="1"></label>
  <label>Agreed charge per unit (£, before VAT)<input id="bw-r" type="number" min="0" step="0.01" placeholder="From the rate card"></label>
  <label class="full">Description <span class="muted">(optional, shown on the invoice)</span><input id="bw-t" placeholder="e.g. 6 litre foam extinguisher, replaced after discharge"></label></div>${btnRow('Cancel', 'blAddSave', '', 'Add')}`);
}
function lineModal(i) {
  const grp = (k, l) => { const o = rows('billing_services').filter((s) => s.active && (s.kind || 'service') === k).sort((a, b) => a.name.localeCompare(b.name)); return o.length ? `<optgroup label="${l}">${opt(o.map((s) => [s.id, s.name]), '')}</optgroup>` : ''; };
  openModal(`<h3>Add a line</h3><p class="hint" style="margin-top:0">On the draft ${i.invoice_group === 'consultancy' ? 'consultancy ' : ''}invoice for ${esc(cName(i.client_id))}. Prices are before VAT.</p><div class="g2">
  <input type="hidden" id="bw-c" value="${i.client_id}">
  <label>Site<select id="bw-s">${opt([['', 'Choose…']].concat(rows('sites').filter((s) => s.client_id === i.client_id && s.status !== 'Archived').map((s) => [s.id, s.name])), '')}</select></label>
  <label>Service or item<select id="bw-v" data-blf="1"><option value="">Choose…</option>${grp('service', 'Services')}${grp('item', 'Items supplied')}</select></label>
  <label>Date<input id="bw-d" type="date" data-blf="1" value="${i.work_date}" max="${today()}"></label>
  <label>Quantity<input id="bw-q" type="number" min="0.01" step="any" value="1"></label>
  <label>Charge per unit (£)<input id="bw-r" type="number" min="0" step="0.01"></label>
  <label class="full">Description <span class="muted">(shown on the invoice)</span><input id="bw-t" placeholder="e.g. New 6 litre foam extinguisher"></label></div>${btnRow('Cancel', 'blLineSave', i.id, 'Add line')}`);
}
function discModal(i) {
  openModal(`<h3>Add a discount</h3><p class="hint" style="margin-top:0">Taken off this draft invoice${i.invoice_group === 'consultancy' ? ' (consultancy)' : ''} for ${esc(cName(i.client_id))}. The subtotal now is ${money(i.subtotal)}, before VAT.</p><div class="g2">
  <label>Discount as<select id="dc-k"><option value="pct">% of the subtotal</option><option value="gbp">£ amount</option></select></label>
  <label>How much<input id="dc-v" type="number" min="0.01" step="0.01" placeholder="e.g. 10"></label>
  <label class="full">Description <span class="muted">(shown on the invoice)</span><input id="dc-t" placeholder="Discount"></label></div>
  <p class="hint">A % discount is worked out on today's subtotal. If you change the lines afterwards, remove the discount and add it again.</p>${btnRow('Cancel', 'blDiscSave', i.id, 'Add discount')}`);
}
async function discSave(iid) {
  const i = byId('invoices', iid), k = $('#dc-k').value, v = +$('#dc-v').value, t = $('#dc-t').value.trim();
  const ds = rows('billing_services').find((s) => s.code === 'discount');
  if (!ds) return toast('Discounts are not set up yet', true);
  if (!(v > 0) || (k === 'pct' && v > 100)) return toast(k === 'pct' ? 'Enter a percentage between 0 and 100' : 'Enter the amount to take off', true);
  const amt = k === 'pct' ? Math.round(+i.subtotal * v) / 100 : Math.round(v * 100) / 100;
  if (!(amt > 0)) return toast('That discount works out at £0', true);
  if (amt > +i.subtotal) return toast(`That is more than the subtotal (${money(i.subtotal)})`, true);
  const desc = (t || 'Discount') + (k === 'pct' ? ` (${v}%)` : '');
  closeModal();
  const { error } = await sb.from('billing_lines').insert({ client_id: i.client_id, site_id: null, service_id: ds.id, source: 'manual', completed_on: i.work_date, qty: 1, unit_rate: -amt, description: desc, invoice_id: iid });
  if (error) return toast(niceError(error), true); toast(`Discount of ${money(amt)} added`); reload();
}
async function lineSave(iid) {
  const i = byId('invoices', iid), s = $('#bw-s').value, v = $('#bw-v').value, d = $('#bw-d').value, q = +$('#bw-q').value, r = $('#bw-r').value, desc = $('#bw-t').value.trim() || null;
  if (!s || !v || !d || r === '') return toast('Choose the site and what it is, and enter the charge', true);
  if (!(q > 0)) return toast('Quantity must be more than 0', true);
  const cur = currentRate(i.client_id, v, d);
  closeModal();
  const { error } = await sb.from('billing_lines').insert({ client_id: i.client_id, site_id: s, service_id: v, source: 'manual', completed_on: d, qty: q, unit_rate: +r, rate_card_id: cur && +cur.rate === +r ? cur.id : null, description: desc, invoice_id: iid });
  if (error) return toast(niceError(error), true); toast('Line added'); reload();
}
function fillRate() {
  const c = $('#bw-c')?.value, v = $('#bw-v')?.value, d = $('#bw-d')?.value, r = $('#bw-r');
  if (!r || !c || !v) return; const cur = currentRate(c, v, d || today()), it = byId('billing_services', v), list = it?.kind === 'item' ? it.default_price : null;
  r.placeholder = cur ? `Agreed rate ${money(cur.rate)}` : list != null ? `List price ${money(list)}` : 'No agreed rate: enter the charge';
  if (!r.dataset.touched) r.value = cur ? cur.rate : list ?? '';
}
async function addSave() {
  const c = $('#bw-c').value, s = $('#bw-s').value, v = $('#bw-v').value, d = $('#bw-d').value, q = +$('#bw-q').value, r = $('#bw-r').value, desc = $('#bw-t').value.trim() || null;
  if (!c || !s || !v || !d) return toast('Choose the organisation, site, service or item, and date', true);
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
  openModal(`<h3>${isPre(l) ? 'Bill this work' : 'Set the charge'}</h3><p class="hint" style="margin-top:0">${esc(cName(l.client_id))} · ${esc(sName(l.site_id))} · ${esc(l.description || svcName(l.service_id))} · completed ${fd(l.completed_on)}</p><div class="g2">
  <label>Service<select id="fx-v">${opt([['', 'Choose…']].concat(rows('billing_services').filter((s) => s.active || s.id === l.service_id).map((s) => [s.id, s.name])), l.service_id)}</select></label>
  <label>Quantity<input id="fx-q" type="number" min="0.01" step="any" value="${+l.qty}"></label>
  <label>Charge per unit (£, before VAT)<input id="fx-r" type="number" min="0" step="0.01" value="${l.unit_rate ?? cur?.rate ?? ''}"></label>
  <label>${cur ? `Agreed rate on that date: <b>${money(cur.rate)}</b>` : '<span class="muted">No agreed rate for that date</span>'}</label></div>${btnRow('Cancel', 'blFixSave', l.id, 'Save, ready to bill')}`);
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
  openModal(`<h3>Set an agreed rate for ${esc(cName(cid))}</h3><p class="hint" style="margin-top:0">This organisation only. Work already recorded keeps its rate; the new rate applies to work completed from the start date.</p><div class="g2">
  <label>Service<select id="rt-s">${opt([['', 'Choose…']].concat(rows('billing_services').filter((s) => s.active).map((s) => [s.id, `${s.name} (per ${s.unit})`])), sid)}</select></label>
  <label>Rate (£, before VAT)<input id="rt-r" type="number" min="0" step="0.01" value="${cur ? cur.rate : ''}"></label>
  <label>Applies from<input id="rt-d" type="date" value="${today()}"></label>
  <label>Note <span class="muted">(optional)</span><input id="rt-n" placeholder="e.g. 2027 price list"></label></div>${btnRow('Cancel', 'blRateSave', '', 'Save rate', ` data-c="${cid}"`)}`);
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
function emailModal(i) {
  openModal(`<h3>Email invoice ${esc(i.number)}</h3><p class="hint" style="margin-top:0">${esc(cName(i.client_id))} · ${money(i.balance)} due by ${fd(i.due_date)}. The PDF is attached.${i.sent_at ? ` Last emailed ${ft(i.sent_at)} to ${esc(i.sent_to)}.` : ''}</p>
  <label>To <span class="muted">(separate several with commas)</span><input id="em-to" value="${esc(i.bill_to_email || '')}" placeholder="accounts@client.co.uk"></label>
  <label>Message<textarea id="em-m" style="min-height:90px">${esc(S.settings?.email_message || '')}</textarea></label>${btnRow('Cancel', 'blEmailSend', i.id, 'Send email')}`);
}
async function emailSend(id, btn) {
  const i = byId('invoices', id), to = $('#em-to').value.trim(), message = $('#em-m').value;
  if (!to) return toast('Enter an email address', true);
  btn.disabled = true; btn.textContent = 'Sending…';
  const pdf = invoicePDF(i, pdfLines(id), 'base64');
  const { data, error } = await sb.functions.invoke('send-invoice', { body: { invoice_id: id, pdf_base64: pdf.data, to, message } });
  if (error || !data?.ok) { btn.disabled = false; btn.textContent = 'Send email'; return toast((data && data.error) || (error && error.message) || 'Email not sent', true); }
  closeModal(); toast('Invoice emailed to ' + data.to.join(', ')); reload();
}
function payModal(i) {
  openModal(`<h3>Record a payment · ${esc(i.number)}</h3><p class="hint" style="margin-top:0">${esc(cName(i.client_id))} · ${money(i.balance)} outstanding of ${money(i.total)}. Record the payment once it is matched in Xero.</p><div class="g2">
  <label>Amount (£)<input id="py-a" type="number" min="0.01" step="0.01" max="${+i.balance}" value="${+i.balance}"></label>
  <label>Date received<input id="py-d" type="date" value="${today()}" max="${today()}"></label>
  <label>Xero payment reference<input id="py-x" placeholder="e.g. bank transaction or payment ref"></label>
  <label>Method<select id="py-m">${opt([['Bank transfer', 'Bank transfer'], ['Card', 'Card'], ['Cheque', 'Cheque'], ['Cash', 'Cash'], ['Other', 'Other']], 'Bank transfer')}</select></label>
  <label class="full">Note <span class="muted">(optional)</span><input id="py-n"></label></div>${btnRow('Cancel', 'blPaySave', i.id, 'Record payment')}`);
}
const reasonModal = (title, hint, label, act, id, yes) => openModal(`<h3>${title}</h3>${hint ? `<p class="hint" style="margin-top:0">${hint}</p>` : ''}<label>${label}<input id="rs-r"></label>${btnRow('Back', act, id, yes)}`);
const reason = () => { const r = ($('#rs-r')?.value || '').trim(); if (!r) toast('Give a reason', true); return r; };

// ---------- events ----------
// Billing inputs are handled here (main.js routes only the older data-* fields): selects, dates and numbers save on change; search filters as you type.
document.addEventListener('change', (e) => { const el = e.target; if (el.matches && el.matches('[data-bl],[data-ba],[data-blui],[data-blf],[data-bs]') && el.dataset.blui !== 'q' && blField(el, true)) window.__render(); });
document.addEventListener('input', (e) => { const el = e.target; if (el.matches && el.matches('[data-blui=q],#bw-r') && blField(el, false)) window.__render(); });
function blField(el, isChange) {
  if (el.dataset.blui) {
    const k = el.dataset.blui;
    if (k === 'addc') { $('#bw-s').innerHTML = opt([['', 'Choose…']].concat(rows('sites').filter((x) => x.client_id === el.value && x.status !== 'Archived').map((x) => [x.id, x.name])), ''); fillRate(); return false; }
    S[k] = el.value; return true;
  }
  if (el.dataset.blf) { fillRate(); return false; }
  if (el.id === 'bw-r') { el.dataset.touched = '1'; return false; }
  if (!isChange) return false;
  const done = ({ error }) => { if (error) toast(niceError(error), true); else toast('Saved'); reload(); };
  if (el.dataset.bl) {
    const [f, id] = el.dataset.bl.split('|'), v = +el.value;
    if (!(v > 0)) { toast('Quantity must be more than 0', true); return false; }
    sb.from('billing_lines').update({ [f]: v }).eq('id', id).then(({ error }) => { if (error) toast(niceError(error), true); reload(); });
    return false;
  }
  if (el.dataset.ba) {
    const [f, cid] = el.dataset.ba.split('|'), v = el.type === 'number' ? (el.value === '' ? null : +el.value) : el.value.trim() || null;
    (acctOf(cid) ? sb.from('billing_accounts').update({ [f]: v, updated_at: new Date().toISOString() }).eq('client_id', cid) : sb.from('billing_accounts').insert({ client_id: cid, [f]: v })).then(done);
    return false;
  }
  if (el.dataset.bs && isSuper()) {
    const k = el.dataset.bs, v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : el.value.trim() || null;
    if (k === 'next_number' && !(v >= (S.settings.next_number || 1))) { toast('The next number can only go up', true); el.value = S.settings.next_number; return false; }
    if (k === 'bank_sort_code' && v && !/^\d{2}-?\d{2}-?\d{2}$/.test(v)) { toast('Sort code looks wrong: use 12-34-56', true); return false; }
    if (k === 'bank_account_no' && v && !/^\d{6,10}$/.test(v)) { toast('Account number should be 8 digits', true); return false; }
    sb.from('billing_settings').update({ [k]: v, updated_at: new Date().toISOString() }).eq('id', true).then(done);
  }
  return false;
}

export async function blClick(d, btn) {
  const i = d.id && byId('invoices', d.id);
  const upLine = async (patch, msg) => { const { error } = await sb.from('billing_lines').update(patch).eq('id', d.id); if (error) toast(niceError(error), true); else toast(msg); await reload(); };
  switch (d.act) {
    case 'blAdd': addModal(); return true;
    case 'blAddSave': await addSave(); return true;
    case 'blFix': fixModal(byId('billing_lines', d.id)); return true;
    case 'blFixSave': await fixSave(d.id); return true;
    case 'blVoid': reasonModal("Don't bill this work", 'It will never go on an invoice.', 'Reason', 'blVoidSave', d.id, "Don't bill"); return true;
    case 'blVoidSave': { const r = reason(); if (r) { closeModal(); await upLine({ status: 'void', void_reason: r }, 'Marked as not billable'); } return true; }
    case 'blElse': reasonModal('Already billed', 'This work will never go on an invoice.', 'Invoice number or note', 'blElseSave', d.id, 'Mark as already billed'); return true;
    case 'blElseSave': { const r = reason(); if (r) { closeModal(); await upLine({ status: 'billed_elsewhere', review_reason: 'Already billed: ' + r }, 'Marked as already billed'); } return true; }
    case 'blBuild': btn.disabled = true; await rpc('build_billing_drafts', {}, (n) => (n ? `${n} line${n === 1 ? '' : 's'} added to draft invoices` : 'Nothing new to add')); location.hash = '#/billing/drafts'; return true;
    case 'blLine': lineModal(i); return true;
    case 'blLineSave': await lineSave(d.id); return true;
    case 'blDisc': discModal(i); return true;
    case 'blDeal': dealModal(d.c); return true;
    case 'blDealSave': await dealSave(); return true;
    case 'blDealTog': { const x = byId('billing_deals', d.id); const { error } = await sb.from('billing_deals').update({ active: !x.active }).eq('id', d.id); if (error) toast(niceError(error), true); else toast(x.active ? 'Deal switched off' : 'Deal switched on'); await reload(); return true; }
    case 'blDealApply': await rpc('apply_deal', { iid: d.id, did: d.d }, (n) => `Deal applied to ${n} site${n === 1 ? '' : 's'}`); return true;
    case 'blDiscSave': await discSave(d.id); return true;
    case 'blLineDel': if (await confirmBox('Remove this line from the draft invoice?', 'Remove')) { const { error } = await sb.from('billing_lines').delete().eq('id', d.id); if (error) toast(niceError(error), true); else toast('Line removed'); await reload(); } return true;
    case 'blHold': if (await confirmBox('Take this line off the draft invoice? It goes back to To bill for review.', 'Take out')) await upLine({ invoice_id: null, status: 'needs_review', review_reason: 'Taken out of a draft' }, 'Taken out'); return true;
    case 'blReopen': { const i = byId('invoices', d.id); reasonModal(`Edit invoice ${esc(i.number)}`, `It goes back to draft with the same number, so you can change, add or take out lines, then approve it again.${i.sent_at ? ' The client already has it: email the corrected one after approving.' : ''}`, 'Reason for the change', 'blReopenSave', d.id, 'Edit invoice'); return true; }
    case 'blReopenSave': { const r = reason(); if (r) { closeModal(); await rpc('reopen_invoice', { iid: d.id, reason: r }, 'Invoice is back in draft: make your changes, then approve it again'); } return true; }
    case 'blApprove': if (await confirmBox(byId('invoices', d.id)?.number ? `Approve invoice ${esc(byId('invoices', d.id).number)} again? It keeps its number and dates and is locked again.` : `Approve this invoice? It gets the next invoice number (${esc(nextNo())}) and can no longer be changed.`, 'Approve')) await rpc('approve_invoice', { iid: d.id }, (r) => `Approved as ${r.number}`); return true;
    case 'blPdf': invoicePDF(i, pdfLines(d.id)); return true;
    case 'blEmail': emailModal(i); return true;
    case 'blEmailSend': await emailSend(d.id, btn); return true;
    case 'blPay': payModal(i); return true;
    case 'blPaySave': { const a = +$('#py-a').value, dt = $('#py-d').value, x = $('#py-x').value.trim(), m = $('#py-m').value, n = $('#py-n').value.trim() || null;
      if (!(a > 0) || a > +i.balance) { toast(`Enter an amount between £0.01 and ${money(i.balance)}`, true); return true; }
      if (!dt || dt > today()) { toast('Enter the date received (not in the future)', true); return true; }
      if (!x) { toast('Enter the Xero payment reference', true); return true; }
      closeModal(); await rpc('record_invoice_payment', { iid: d.id, amount: a, paid_on: dt, xero_ref: x, note: n, method: m }, a === +i.balance ? 'Paid in full' : 'Payment recorded'); return true; }
    case 'blPayDel': reasonModal('Remove this payment', 'For a payment recorded by mistake. It stays on file as removed.', 'Reason', 'blPayDelSave', d.id, 'Remove payment'); return true;
    case 'blPayDelSave': { const r = reason(); if (r) { closeModal(); await rpc('remove_invoice_payment', { pid: d.id, reason: r }, 'Payment removed'); } return true; }
    case 'blCancel': reasonModal(`Cancel invoice ${esc(i.number)}`, 'The number is kept and not reused. Its work goes back to To bill so it can be invoiced correctly. If the client already has it, let them know.', 'Reason', 'blCancelSave', d.id, 'Cancel invoice'); return true;
    case 'blCancelSave': { const r = reason(); if (r) { closeModal(); await rpc('cancel_invoice', { iid: d.id, reason: r }, 'Invoice cancelled'); } return true; }
    case 'blRate': rateModal(d.c, d.s); return true;
    case 'blRateSave': await rateSave(d.c); return true;
    case 'blSvcAdd': case 'blSvcEdit': { const it = d.id ? byId('billing_services', d.id) : { kind: d.k, unit: d.k === 'item' ? 'item' : 'visit', active: true }, item = it.kind === 'item';
      openModal(`<h3>${d.id ? 'Edit' : 'Add'} ${item ? 'an item' : 'a service'}</h3><div class="g2"><label>Name<input id="sv-n" value="${esc(it.name || '')}" placeholder="${item ? 'e.g. 6 litre foam fire extinguisher' : 'e.g. Fire door inspection'}"></label><label>Charged per<select id="sv-u">${opt(['item', 'visit', 'site', 'extinguisher', 'appliance', 'hour', 'day', 'person'].map((x) => [x, x]), it.unit)}</select></label>
      ${item ? `<label>List price (£, before VAT) <span class="muted">(optional)</span><input id="sv-p" type="number" min="0" step="0.01" value="${it.default_price ?? ''}"></label>` : ''}${d.id ? `<label class="chk"><input type="checkbox" id="sv-a"${it.active ? ' checked' : ''}> In use</label>` : ''}</div>${btnRow('Cancel', 'blSvcSave', d.id || '', d.id ? 'Save' : 'Add', ` data-k="${it.kind}"`)}`); return true; }
    case 'blSvcSave': { const n = $('#sv-n').value.trim(), unit = $('#sv-u').value, pr = $('#sv-p') ? $('#sv-p').value : '', act = $('#sv-a') ? $('#sv-a').checked : true; if (!n) { toast('Give it a name', true); return true; } closeModal();
      const row = { name: n, unit, kind: d.k || 'service', default_price: d.k === 'item' && pr !== '' ? +pr : null, active: act };
      const { error } = d.id ? await sb.from('billing_services').update(row).eq('id', d.id) : await sb.from('billing_services').insert({ ...row, code: (n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item') + '-' + Date.now().toString(36).slice(-4) });
      if (error) toast(niceError(error), true); else toast('Saved'); await reload(); return true; }
  }
  return false;
}

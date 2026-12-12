// Safetybiz AI (Phase 1, superadmins only): Ask Safetybiz AI (#/ai), the AI compliance summary on each organisation's
// Overview, and Usage and settings (#/ai/settings). Answers come from the "ai-assistant" edge function, which reads
// the portal through read-only database functions; nothing here changes records except the cap and on/off switch.
import { sb, $, esc, ft, toast, byId, ICON } from './core.js';

ICON.ai = '<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9zM5 15l.6 1.4L7 17l-1.4.6L5 19l-.6-1.4L3 17l1.4-.6z"/>';
const JOB_TYPES = new Set(['fra', 'fa', 'el', 'ext', 'pat', 'mfc']);
const SUGGEST = ['What is expiring in the next 60 days, and what could we offer?', 'Which clients need the most attention right now?', 'Which sites have no risk assessment published to staff?',
  'Which certificates have already expired?', 'List overdue actions by client', 'Which sites have a food hygiene rating of 2 or below?'];
const S = { msgs: [], busy: false, loaded: false, loading: null, settings: null, spent: 0, log: [], sums: {}, sumBusy: {}, draft: '' };

// ---------- data ----------
export function aiLoad(force) {
  if (S.loaded && !force) return Promise.resolve();
  if (S.loading) return S.loading;
  S.loading = Promise.all([
    sb.from('ai_settings').select('*').maybeSingle(),
    sb.rpc('ai_month_spend'),
    sb.from('ai_log').select('id,at,user_id,email,kind,client_id,question,records,model,input_tokens,output_tokens,cost_gbp,ok,error').order('at', { ascending: false }).limit(100),
    sb.from('ai_summaries').select('*'),
  ]).then(([st, sp, lg, sm]) => {
    S.settings = st.data || null; S.spent = Number(sp.data) || 0; S.log = lg.data || [];
    S.sums = Object.fromEntries((sm.data || []).map((x) => [x.client_id, x]));
    S.loaded = true; S.loading = null;
  }).catch(() => { S.loading = null; });
  return S.loading;
}
const ensure = () => { if (!S.loaded && !S.loading) aiLoad().then(() => window.__render()); };
const money = (n) => '£' + (Number(n) || 0).toFixed(2);
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString(); };

// ---------- safe Markdown (bold, lists, ### headings, pipe tables, and portal links only) ----------
function inline(t) {
  let h = esc(t);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  return h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
    const [k, id, ty] = href.split(':');
    if (k === 'site' && byId('sites', id)) return `<a href="#/site/${id}">${label}</a>`;
    if (k === 'client' && byId('clients', id)) return `<a href="#/client/${id}/overview">${label}</a>`;
    if (k === 'job' && byId('sites', id) && JOB_TYPES.has(ty)) return `<button class="btn sm" data-act="svNew" data-s="${id}" data-t="${ty}">${label}</button>`;
    return label;   // any other link is shown as plain text
  });
}
export function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i].trim();
    if (!l) { i++; continue; }
    if (l.startsWith('|')) {
      const tl = []; while (i < lines.length && lines[i].trim().startsWith('|')) tl.push(lines[i++].trim());
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = tl.filter((r, k) => !(k === 1 && /^\|?[\s:|-]+\|?$/.test(r)));
      const [head, ...rest] = body;
      out.push(`<div class="tw"><table class="aitbl"><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^[-*] /.test(l)) {
      const li = []; while (i < lines.length && /^[-*] /.test(lines[i].trim())) li.push(lines[i++].trim().slice(2));
      out.push(`<ul>${li.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); continue;
    }
    if (/^#{1,4} /.test(l)) { out.push(`<h4>${inline(l.replace(/^#+ /, ''))}</h4>`); i++; continue; }
    const p = []; while (i < lines.length && lines[i].trim() && !/^([-*] |#{1,4} |\|)/.test(lines[i].trim())) p.push(lines[i++].trim());
    out.push(`<p>${p.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

// ---------- calling the assistant ----------
async function call(body) {
  const { data, error } = await sb.functions.invoke('ai-assistant', { body });
  if (error || !data) throw new Error('Safetybiz AI could not be reached. Try again in a minute.');
  if (!data.ok) throw new Error(data.error || 'Safetybiz AI could not answer.');
  return data;
}
async function ask(q) {
  q = String(q || '').trim(); if (!q || S.busy) return;
  S.msgs.push({ role: 'user', content: q }); S.busy = true; S.draft = ''; window.__render(); scrollEnd();
  try {
    const r = await call({ mode: 'ask', messages: S.msgs.filter((m) => !m.err).map(({ role, content }) => ({ role, content })) });
    S.msgs.push({ role: 'assistant', content: r.answer, records: r.records, at: new Date().toISOString() });
  } catch (e) { S.msgs.push({ role: 'assistant', content: e.message, err: true }); }
  S.busy = false; aiLoad(true).then(() => { window.__render(); scrollEnd(); });
}
async function summarise(cid) {
  if (S.sumBusy[cid]) return;
  S.sumBusy[cid] = true; window.__render();
  try { const r = await call({ mode: 'summary', client_id: cid }); S.sums[cid] = { client_id: cid, body: r.answer, written_at: r.written_at, records: r.records, written_by: window.__me?.id }; }
  catch (e) { toast(e.message, true); }
  S.sumBusy[cid] = false; aiLoad(true).then(() => window.__render());
}
const scrollEnd = () => setTimeout(() => { const el = $('#ai-end'); if (el) el.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, 30);

export async function aiClick(e, b) {
  const d = b.dataset;
  switch (d.act) {
    case 'aiAsk': return ask($('#ai-q')?.value);
    case 'aiSuggest': return ask(d.q);
    case 'aiReuse': { const el = $('#ai-q'); if (el) { el.value = d.q; S.draft = d.q; el.focus(); } return; }
    case 'aiNew': S.msgs = []; S.draft = ''; return window.__render();
    case 'aiCopy': { const m = S.msgs[+d.i]; try { await navigator.clipboard.writeText(m.content.replace(/\]\((site|client|job):[^)]*\)/g, ']').replace(/\[([^\]]+)\]/g, '$1')); toast('Copied'); } catch { toast('Copy failed', true); } return; }
    case 'aiSum': return summarise(d.c);
    case 'aiSumCopy': { const s = S.sums[d.c]; try { await navigator.clipboard.writeText(s.body.replace(/\]\((site|client|job):[^)]*\)/g, ']').replace(/\[([^\]]+)\]/g, '$1')); toast('Copied for your notes'); } catch { toast('Copy failed', true); } return; }
    case 'aiEmail': { const c = byId('clients', d.c); location.hash = '#/ai'; S.msgs = []; return ask(`Draft a short, friendly email to ${c?.name || 'this organisation'} (client_id ${d.c}) about what is expired or due soon at their sites and the Safetybiz services we can book to put it right, with prices from their rate card. Plain text I can paste into an email, signed off from the Safetybiz team.`); }
    case 'aiSetSave': {
      const cap = Number($('#ai-cap').value), on = $('#ai-on').checked;
      if (!(cap >= 0 && cap <= 10000)) return toast('Enter a monthly cap between £0 and £10,000', true);
      const { error } = await sb.from('ai_settings').update({ monthly_cap: cap, enabled: on, updated_at: new Date().toISOString(), updated_by: window.__me?.id }).eq('id', true);
      if (error) return toast(error.message, true);
      toast('Settings saved'); await aiLoad(true); return window.__render();
    }
  }
}
// Enter sends, Shift+Enter adds a line.
document.addEventListener('keydown', (e) => {
  if (e.target?.id === 'ai-q' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(e.target.value); }
});
document.addEventListener('input', (e) => { if (e.target?.id === 'ai-q') S.draft = e.target.value; });

// ---------- screens ----------
const tabs = (on) => `<nav class="tabs" style="margin:0 0 16px"><a href="#/ai" class="${on === 'ask' ? 'on' : ''}">Ask</a><a href="#/ai/settings" class="${on === 'settings' ? 'on' : ''}">Usage and settings</a></nav>`;
export function aiView(sub) {
  ensure();
  return sub === 'settings' ? settingsView() : askView();
}
function askView() {
  const off = S.settings && !S.settings.enabled, capped = S.settings && S.spent >= Number(S.settings.monthly_cap);
  const me = window.__me?.id, recent = [...new Set(S.log.filter((x) => x.kind === 'ask' && x.user_id === me).map((x) => x.question))].slice(0, 6);
  const msgs = S.msgs.map((m, i) => m.role === 'user' ? `<div class="aiq">${esc(m.content).replace(/\n/g, '<br>')}</div>`
    : `<div class="aia${m.err ? ' err' : ''}"><div class="who">✦ SAFETYBIZ AI</div>${m.err ? `<p>${esc(m.content)}</p>` : md(m.content)}
      ${m.err ? '' : `<div class="aisrc"><span>Read ${m.records || 0} record${m.records === 1 ? '' : 's'} · read only · ${ft(m.at)}</span><button class="btn sm ghost" data-act="aiCopy" data-i="${i}">Copy</button></div>`}</div>`).join('');
  const intro = S.msgs.length ? '' : `<div class="aiintro"><h3>Ask about your clients' compliance</h3><p class="muted">Safetybiz AI reads certificates, risk assessments, actions, food hygiene ratings and rate cards across every organisation, and tells you what is out of date and what Safetybiz can offer. Try one of the questions on the right.</p></div>`;
  const note = off ? '<div class="pwbar" style="margin:0 0 12px">Safetybiz AI is switched off. Switch it on under <a href="#/ai/settings">Usage and settings</a>.</div>'
    : capped ? `<div class="pwbar" style="margin:0 0 12px">This month's spending cap (${money(S.settings.monthly_cap)}) has been reached. Raise it under <a href="#/ai/settings">Usage and settings</a>, or wait until the 1st.</div>` : '';
  return `<div class="page">${tabs('ask')}<div class="aichat"><div>${note}${intro}${msgs}
    ${S.busy ? '<div class="aia busy"><div class="who">✦ SAFETYBIZ AI</div><p class="muted"><span class="aidot"></span>Reading the portal data…</p></div>' : ''}<div id="ai-end"></div>
    <div class="aicomp"><textarea id="ai-q" rows="1" placeholder="Ask about clients, sites, certificates, actions or rate cards…"${S.busy ? ' disabled' : ''}>${esc(S.draft)}</textarea><button class="btn pri" data-act="aiAsk"${S.busy ? ' disabled' : ''}>Ask</button></div>
    <p class="hint">Safetybiz AI only reads what your account can see. It never changes records or sends anything. It can make mistakes, so check anything you send to a client.${S.msgs.length ? ' <a href="#" data-act="aiNew">Start a new conversation</a>' : ''}</p></div>
    <div class="aiside"><h4>TRY ASKING</h4>${SUGGEST.map((q) => `<button class="chipbtn" data-act="aiSuggest" data-q="${esc(q)}"${S.busy ? ' disabled' : ''}>${esc(q)}</button>`).join('')}
    ${recent.length ? `<h4 style="margin-top:18px">YOUR RECENT QUESTIONS</h4>${recent.map((q) => `<a href="#" class="airec" data-act="aiReuse" data-q="${esc(q)}">${esc(q.length > 70 ? q.slice(0, 68) + '…' : q)}</a>`).join('')}` : ''}</div></div></div>`;
}
function settingsView() {
  if (!S.loaded) return `<div class="page">${tabs('settings')}<p class="muted">Loading…</p></div>`;
  const st = S.settings || { enabled: false, monthly_cap: 0, model: '' }, cap = Number(st.monthly_cap) || 0, ms = monthStart();
  const month = S.log.filter((x) => x.at >= ms), pc = cap ? Math.min(100, Math.round(S.spent / cap * 100)) : 100;
  const who = (x) => esc(byId('profiles', x.user_id)?.full_name || x.email || '—');
  const tile = (l, v, al) => `<div class="stat${al ? ' alert' : ''}"><span>${l}</span><b>${v}</b></div>`;
  return `<div class="page">${tabs('settings')}
  <div class="stats">${tile('Questions this month', month.filter((x) => x.kind === 'ask').length)}${tile('Client summaries this month', month.filter((x) => x.kind === 'summary').length)}${tile('Cost this month', money(S.spent))}${tile('Monthly cap', money(cap), S.spent >= cap)}</div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:10px">Spend against cap</h3><div class="aibar"><i style="width:${pc}%"></i></div>
    <p class="hint">${money(S.spent)} of ${money(cap)} this month. At the cap Safetybiz AI pauses until the 1st. Costs are estimates from the tokens used, in pounds.</p>
    <div class="g2" style="margin-top:12px;align-items:end"><label>Monthly cap (£)<input id="ai-cap" type="number" min="0" max="10000" step="5" value="${cap}"></label>
    <label class="chk" style="display:flex;gap:8px;align-items:center;min-height:42px"><input id="ai-on" type="checkbox"${st.enabled ? ' checked' : ''}> Safetybiz AI is switched on</label></div>
    <div class="row" style="margin-top:10px"><button class="btn pri" data-act="aiSetSave">Save settings</button><span class="muted">Model: ${esc(st.model || '—')}</span></div></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:10px">Who can use it</h3><table class="mini"><tbody>
    <tr><td><b>Superadmins</b></td><td><span class="tag ok">On</span></td><td class="muted">Every organisation, read only</td></tr>
    <tr><td><b>Safetybiz administrators</b></td><td><span class="tag miss">Off</span></td><td class="muted">Later phase</td></tr>
    <tr><td><b>Company administrators and managers</b></td><td><span class="tag miss">Off</span></td><td class="muted">Later phase: only their own company</td></tr></tbody></table></div>
  <div class="panel"><h3 style="font-size:16px;margin-bottom:4px">Activity log</h3><p class="hint" style="margin:0 0 10px">Every question: who asked, how many records it read and what it cost. Nobody can edit or delete this log.</p>
    ${S.log.length ? `<div class="tw"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>Question</th><th>Records</th><th>Cost</th></tr></thead><tbody>${S.log.slice(0, 50).map((x) => `<tr><td data-l="When">${ft(x.at)}</td><td data-l="Who">${who(x)}</td><td data-l="Question">${x.kind === 'summary' ? `Summary: ${esc(byId('clients', x.client_id)?.name || 'organisation')}` : esc(x.question.length > 90 ? x.question.slice(0, 88) + '…' : x.question)}${x.ok ? '' : ' <span class="tag bad">Failed</span>'}</td><td data-l="Records">${x.records}</td><td data-l="Cost">${money(x.cost_gbp)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">No questions yet.</p>'}</div></div>`;
}

// The AI compliance summary card on an organisation's Overview.
export function aiSummaryPanel(cid) {
  ensure();
  const s = S.sums[cid], busy = S.sumBusy[cid], c = byId('clients', cid);
  const by = s && (byId('profiles', s.written_by)?.full_name || '');
  const btns = `<div class="row">${s ? `<span class="tag info">Written ${esc(ft(s.written_at))}${by ? ' by ' + esc(by) : ''}</span>` : ''}<button class="btn sm${s ? '' : ' pri'}" data-act="aiSum" data-c="${cid}"${busy ? ' disabled' : ''}>${busy ? 'Writing…' : s ? 'Refresh' : 'Write summary'}</button></div>`;
  return `<div class="panel aisum"><div class="sect" style="margin-bottom:8px"><h3>✦ AI compliance summary</h3>${btns}</div>
  ${busy && !s ? `<p class="muted"><span class="aidot"></span>Reading ${esc(c?.name || 'the organisation')}'s sites, certificates, actions and rate card…</p>`
    : s ? `<div class="aimd">${md(s.body)}</div><div class="row" style="margin-top:10px"><button class="btn sm pri" data-act="aiEmail" data-c="${cid}">Draft email to ${esc(c?.name || 'client')}</button><button class="btn sm" data-act="aiSumCopy" data-c="${cid}">Copy for meeting notes</button></div>
      <p class="aisrc">Based on ${s.records} records at the time it was written. AI can make mistakes: check before sending anything to a client.</p>`
    : `<p class="muted" style="margin:0">A plain-English summary of where ${esc(c?.name || 'this organisation')} stands: the legal risks at each site and the Safetybiz services that would fix them, priced from their rate card.</p>`}</div>`;
}

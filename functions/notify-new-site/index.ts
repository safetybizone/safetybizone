// Safetybiz One — Supabase Edge Function "notify-new-site".
// Emails the organisation when Safetybiz adds a new site to it.
//   { site_id, link? }  -> { ok: true, to: [...] }   or { ok: true, to: [], skipped: '...' } when there is nobody to tell
// Who gets it: the organisation's company administrators (portal_invites, role client_admin). If it has none yet,
// the organisation's contact email instead.
// Who may send: Safetybiz administrators only (only they can add sites). The function reads everything as the
// signed-in user, so the database's row-level security decides what it can see. It only sends for a site added in
// the last 30 minutes, so it can't be used to resend old sites again and again.
// Email goes through Resend's API: needs the secret RESEND_API_KEY (already set for invoices) and, optionally,
// NOTIFY_FROM, e.g. "Safetybiz One <no-reply@safetybiz.co.uk>".
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'content-type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const okEmail = (x: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
const F = "Inter,'Segoe UI',Helvetica,Arial,sans-serif";

function siteEmail(o: { orgName: string; greet: string; why: string; site: Record<string, string | null>; link: string; base: string }) {
  const s = o.site;
  const row = (k: string, v: string | null) => (v ? `<tr><td style="padding:6px 16px 6px 0;font:14px/1.5 ${F};color:#5d6f70;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:6px 0;font:14px/1.5 ${F};color:#10292b"><b>${esc(v)}</b></td></tr>` : '');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>New site added</title></head>
<body style="margin:0;padding:0;background:#F4F6F6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(s.name)} has been added to ${esc(o.orgName)} on Safetybiz One.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F6"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e3e8e7">
<tr><td style="background:#153F43;padding:26px 32px">
<img src="${esc(o.base)}/logo-dark-bg.png" width="190" alt="Safetybiz One" style="display:block;border:0;width:190px;max-width:60%;height:auto;color:#ffffff;font:700 20px ${F}">
</td></tr>
<tr><td style="height:4px;background:#FA4616;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:34px 32px 8px 32px">
<h1 style="margin:0 0 14px 0;font:700 24px/1.3 ${F};color:#10292b">New site added</h1>
<p style="margin:0 0 16px 0;font:15px/1.6 ${F};color:#10292b">${o.greet ? `Hello ${esc(o.greet)},` : 'Hello,'}</p>
<p style="margin:0 0 16px 0;font:15px/1.6 ${F};color:#10292b">Safetybiz has added a new site to <b>${esc(o.orgName)}</b> on Safetybiz One.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;border-top:1px solid #e3e8e7;border-bottom:1px solid #e3e8e7;width:100%">
${row('Site', s.name)}${row('Trading as', s.trading_name && s.trading_name !== s.name ? s.trading_name : null)}${row('Address', s.address)}${row('Status', s.status)}
</table>
<p style="margin:0 0 8px 0;font:15px/1.6 ${F};color:#10292b"><b>What happens next:</b> ${s.status === 'Pending setup'
    ? 'the site opens once it has a site manager. Sign in and appoint a manager for it, or reply to this email and we will help.'
    : 'sign in to see the site, its certificates and its risk assessments.'}</p>
</td></tr>
<tr><td style="padding:12px 32px 8px 32px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#FA4616;border-radius:8px">
<a href="${esc(o.link)}" style="display:inline-block;padding:14px 28px;font:700 16px ${F};color:#ffffff;text-decoration:none;border-radius:8px">Open the site</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:18px 32px 28px 32px">
<p style="margin:0;font:13px/1.6 ${F};color:#5d6f70">You are receiving this because ${esc(o.why)}. If this site looks wrong, just reply to this email.</p>
</td></tr>
<tr><td style="background:#EFF7F5;padding:18px 32px;border-top:1px solid #e3e8e7">
<p style="margin:0;font:13px/1.6 ${F};color:#5d6f70"><b style="color:#10292b">Safetybiz One</b> &middot; Health, safety and fire compliance, made easy.<br>Questions? Just reply to this email and the Safetybiz team will help.</p>
</td></tr>
</table>
<p style="margin:16px 0 0 0;font:12px/1.5 ${F};color:#8a9a9b">Safetybiz &middot; safetybiz.co.uk</p>
</td></tr></table>
</body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) return reply({ ok: false, error: 'Email is not set up yet (RESEND_API_KEY missing)' });
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const db = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return reply({ ok: false, error: 'Sign in first' });
    const { data: isAdmin } = await db.rpc('is_admin');
    if (isAdmin !== true) return reply({ ok: false, error: 'Only Safetybiz administrators can send this' });

    const { site_id, link } = await req.json().catch(() => ({}));
    if (!site_id) return reply({ ok: false, error: 'Missing site' });
    const { data: s } = await db.from('sites').select('id,client_id,name,trading_name,address,status,created_at').eq('id', site_id).maybeSingle();
    if (!s) return reply({ ok: false, error: 'Site not found' });
    if (Date.now() - new Date(s.created_at).getTime() > 30 * 60 * 1000) return reply({ ok: false, error: 'Only a site added in the last 30 minutes can be announced' });
    const { data: c } = await db.from('clients').select('id,name,contact_name,contact_email').eq('id', s.client_id).maybeSingle();
    if (!c) return reply({ ok: false, error: 'Organisation not found' });

    const { data: admins } = await db.from('portal_invites').select('email,full_name').eq('client_id', c.id).eq('role', 'client_admin');
    let why = `you are a company administrator for ${c.name} on Safetybiz One`;
    let people = (admins || []).map((a) => ({ email: String(a.email || '').trim().toLowerCase(), name: a.full_name || '' })).filter((a) => okEmail(a.email));
    if (!people.length && c.contact_email) why = `you are the contact for ${c.name} with Safetybiz`;
    if (!people.length && c.contact_email) people = String(c.contact_email).split(/[,;\s]+/).map((e) => ({ email: e.trim().toLowerCase(), name: c.contact_name || '' })).filter((a) => okEmail(a.email));
    people = people.filter((a, i) => people.findIndex((b) => b.email === a.email) === i).slice(0, 10);
    if (!people.length) return reply({ ok: true, to: [], skipped: 'The organisation has no company administrator or contact email yet' });

    const base = typeof link === 'string' && /^https?:\/\/[^\s"'<>]+$/.test(link) ? link.replace(/[#?].*$/, '').replace(/\/+$/, '') : 'https://safetybiz.co.uk';
    const from = Deno.env.get('NOTIFY_FROM') || Deno.env.get('INVOICE_FROM') || 'Safetybiz One <no-reply@safetybiz.co.uk>';
    // Replies go to Safetybiz: NOTIFY_REPLY_TO if set, otherwise the email on the billing settings (if this user can read it).
    const { data: bs } = await db.from('billing_settings').select('email').maybeSingle();
    const replyTo = Deno.env.get('NOTIFY_REPLY_TO') || (bs?.email && okEmail(bs.email) ? bs.email : undefined);
    const sent: string[] = [], failed: string[] = [];
    for (const p of people) {
      const html = siteEmail({ orgName: c.name, why, greet: (p.name || '').split(/\s+/)[0], site: s, link: `${base}/#/site/${s.id}`, base });
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [p.email], reply_to: replyTo, subject: `New site added: ${s.name}`, html }),
      });
      (r.ok ? sent : failed).push(p.email);
    }
    if (!sent.length) return reply({ ok: false, error: 'Email not sent to ' + failed.join(', ') });
    return reply({ ok: true, to: sent, failed });
  } catch (e) {
    return reply({ ok: false, error: (e as Error).message || 'Email failed' });
  }
});

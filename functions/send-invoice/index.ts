// Safetybiz One — Supabase Edge Function "send-invoice" (billing, migration 017).
// Emails an approved invoice, with its PDF attached, to the client.
//   { invoice_id, pdf_base64, to?, message? }  -> { ok: true, to }
// Who may send: billing users only. The function reads the invoice as the signed-in user, so the database's
// row-level security decides (only superadmins and admins with the Billing permission can see invoices),
// and records the send with mark_invoice_sent() as that user (logged in admin_log).
// Email goes through Resend's API: set the secrets RESEND_API_KEY and (optional) INVOICE_FROM,
// e.g. "Safetybiz <accounts@safetybiz.co.uk>" (the domain safetybiz.co.uk is already verified in Resend).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'content-type': 'application/json' } });
const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const gbp = (n: number) => '£' + (+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fd = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) return reply({ ok: false, error: 'Invoice email is not set up yet (RESEND_API_KEY missing)' });
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const db = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return reply({ ok: false, error: 'Sign in first' });

    const { invoice_id, pdf_base64, to, message } = await req.json().catch(() => ({}));
    if (!invoice_id || typeof pdf_base64 !== 'string' || pdf_base64.length < 100 || pdf_base64.length > 8_000_000) return reply({ ok: false, error: 'Missing invoice or PDF' });
    const { data: inv } = await db.from('invoices_v').select('id,number,status,client_name,bill_to_name,bill_to_email,due_date,total,balance,seller').eq('id', invoice_id).maybeSingle();
    if (!inv) return reply({ ok: false, error: 'Invoice not found (billing users only)' });
    if (inv.status !== 'approved') return reply({ ok: false, error: 'Only an approved invoice can be emailed' });

    const list = String(to || inv.bill_to_email || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!list.length) return reply({ ok: false, error: 'No email address for this organisation: add a billing email first' });
    if (list.length > 5 || list.some((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) return reply({ ok: false, error: 'Check the email addresses (up to 5)' });

    const s = inv.seller || {}, from = Deno.env.get('INVOICE_FROM') || 'Safetybiz <no-reply@safetybiz.co.uk>';
    const note = typeof message === 'string' && message.trim() ? message.trim().slice(0, 2000) : 'Please find attached our invoice. Payment details are on the invoice. If you have any questions, just reply to this email.';
    const html = `<div style="font-family:Arial,sans-serif;color:#10292b;max-width:560px">
      <p>Dear ${esc(inv.bill_to_name || inv.client_name)},</p><p>${esc(note).replace(/\n/g, '<br>')}</p>
      <table style="border-collapse:collapse;margin:14px 0"><tr><td style="padding:4px 14px 4px 0;color:#5d6f70">Invoice</td><td><b>${esc(inv.number)}</b></td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#5d6f70">Amount due</td><td><b>${gbp(inv.balance)}</b></td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#5d6f70">Due by</td><td>${fd(inv.due_date)}</td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#5d6f70">Pay to</td><td>Sort code ${esc(s.bank_sort_code || '')} · Account ${esc(s.bank_account_no || '')}<br>Reference ${esc(inv.number)}</td></tr></table>
      <p>Kind regards,<br>${esc(s.legal_name || 'Safetybiz')}</p></div>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: list, reply_to: s.email || undefined, subject: `Invoice ${inv.number} from ${s.trading_name || s.legal_name || 'Safetybiz'}`, html,
        attachments: [{ filename: `Invoice-${inv.number}.pdf`, content: pdf_base64 }] }),
    });
    if (!r.ok) return reply({ ok: false, error: 'Email not sent: ' + (await r.text()).slice(0, 300) });
    const { error } = await db.rpc('mark_invoice_sent', { iid: invoice_id, sent_to: list.join(', ') });
    if (error) return reply({ ok: false, error: 'Email sent, but not recorded: ' + error.message });
    return reply({ ok: true, to: list });
  } catch (e) {
    return reply({ ok: false, error: (e as Error).message || 'Email failed' });
  }
});

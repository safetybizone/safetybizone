# Builds the Supabase email templates (Authentication -> Emails -> Templates).
# Links go to the app's Continue page ({{ .SiteURL }}/?token_hash=...&type=...), so email scanners cannot use up the one-time link.
import pathlib
OUT = pathlib.Path(__file__).parent
TEAL, OR, INK, MUTE, LINE, BG, MINT = '#153F43', '#FA4616', '#10292b', '#5d6f70', '#e3e8e7', '#F4F6F6', '#EFF7F5'
FONT = "Inter,'Segoe UI',Helvetica,Arial,sans-serif"

def email(preheader, heading, intro, points, button, type_, footnote):
    link = '{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=' + type_
    pts = ''.join(f'<tr><td style="padding:0 0 10px 0;font:15px/1.5 {FONT};color:{INK}"><span style="color:{OR};font-weight:700">&#10003;</span>&nbsp; {p}</td></tr>' for p in points)
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>{heading}</title></head>
<body style="margin:0;padding:0;background:{BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{BG}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid {LINE}">
<tr><td style="background:{TEAL};padding:26px 32px">
<img src="{{{{ .SiteURL }}}}/logo-dark-bg.png" width="190" alt="Safetybiz One" style="display:block;border:0;width:190px;max-width:60%;height:auto;color:#ffffff;font:700 20px {FONT}">
</td></tr>
<tr><td style="height:4px;background:{OR};line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:34px 32px 8px 32px">
<h1 style="margin:0 0 14px 0;font:700 24px/1.3 {FONT};color:{INK}">{heading}</h1>
<p style="margin:0 0 20px 0;font:15px/1.6 {FONT};color:{INK}">{intro}</p>
{f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px 0">{pts}</table>' if points else ''}
</td></tr>
<tr><td style="padding:12px 32px 8px 32px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:{OR};border-radius:8px">
<a href="{link}" style="display:inline-block;padding:14px 28px;font:700 16px {FONT};color:#ffffff;text-decoration:none;border-radius:8px">{button}</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:18px 32px 28px 32px">
<p style="margin:0 0 14px 0;font:13px/1.6 {FONT};color:{MUTE}">{footnote}</p>
<p style="margin:0;font:13px/1.6 {FONT};color:{MUTE}">If the button doesn't work, copy this link into your browser:<br><a href="{link}" style="color:{TEAL};word-break:break-all">{link}</a></p>
</td></tr>
<tr><td style="background:{MINT};padding:18px 32px;border-top:1px solid {LINE}">
<p style="margin:0;font:13px/1.6 {FONT};color:{MUTE}"><b style="color:{INK}">Safetybiz One</b> &middot; Health, safety and fire compliance, made easy.<br>Questions? Just reply to this email and the Safetybiz team will help.</p>
</td></tr>
</table>
<p style="margin:16px 0 0 0;font:12px/1.5 {FONT};color:#8a9a9b">Safetybiz &middot; safetybiz.co.uk</p>
</td></tr></table>
</body></html>
'''

T = {
 'invite': ('You\'re invited to Safetybiz One', email(
   'Your organisation has given you access to Safetybiz One.',
   'You\'re invited to Safetybiz One',
   'Your organisation uses <b>Safetybiz One</b> to manage health, safety and fire compliance, and has given you access.',
   ['See your sites, risk assessments and certificates in one place', 'Read and sign the documents that apply to you', 'Works on your phone, tablet or computer'],
   'Accept invitation', 'invite',
   'This invitation works once. If it has expired, ask the person who invited you to send a new one. If you weren\'t expecting it, you can ignore this email.')),
 'magic-link': ('Your Safetybiz One sign-in link', email(
   'Your secure one-time link to sign in to Safetybiz One.',
   'Sign in to Safetybiz One',
   'Use the button below to sign in. No password needed.',
   [], 'Sign in to Safetybiz One', 'magiclink',
   'This link works once and expires shortly. If you didn\'t ask to sign in, you can ignore this email: your account is safe.')),
 'reset-password': ('Reset your Safetybiz One password', email(
   'Choose a new password for Safetybiz One.',
   'Reset your password',
   'We received a request to reset the password for your Safetybiz One account. Use the button below to choose a new one.',
   [], 'Choose a new password', 'recovery',
   'This link works once and expires shortly. If you didn\'t ask to reset your password, you can ignore this email: your password won\'t change.')),
}
for name, (subject, html) in T.items():
    (OUT / f'{name}.html').write_text(html, encoding='utf-8')
    print(f'{name}.html  subject: {subject}')
# A preview page with sample values, to see the design in a browser.
prev = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Safetybiz One emails (preview)</title></head><body style="margin:0;background:#dfe5e4;font-family:Inter,Arial">' + ''.join(
  f'<h2 style="font:600 15px Inter,Arial;color:#10292b;padding:24px 24px 0;margin:0">{n}: subject "{s}"</h2>' + h.split('<body style="margin:0;padding:0;background:#F4F6F6">')[1].split('</body>')[0]
  for n, (s, h) in T.items()).replace('{{ .SiteURL }}', 'https://safetybizone.netlify.app').replace('{{ .TokenHash }}', 'sample') + '</body></html>'
(OUT / 'preview.html').write_text(prev, encoding='utf-8')

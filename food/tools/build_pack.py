"""Builds the Safetybiz HACCP template pack (HTML) from food/library/catering.json.

  python3 food/tools/build_pack.py OUTDIR [--business "Name"] [--site "Site"] [--version 1] [--issued "3 December 2026"]
  node food/tools/print.js OUTDIR          -> OUTDIR/*.pdf

Two documents: the HACCP plan (with flow charts) and the printable checklists.
"""
import json, os, re, sys, html, argparse

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
LIB = json.load(open(os.path.join(ROOT, "food", "library", "catering.json")))
TEAL, ORANGE, INK, MUTE, LINE, RED = "#153f43", "#fa4616", "#10292b", "#5d6f70", "#e3e8e7", "#c62828"

def logo():
    src = open(os.path.join(ROOT, "pdf.js")).read()
    return re.search(r"export const LOGO = '([^']+)'", src).group(1)

e = html.escape
STEP = {s["code"]: s for s in LIB["steps"]}

def step_name(code):
    base = code.rstrip("*")
    n = STEP[base]["name"]
    return n + (" (after cooling)" if code.endswith("*") else "")

# ---------------------------------------------------------------- flow chart (layered layout, SVG)
def flow_svg(flow):
    edges = [tuple(x) for x in flow["edges"]]
    nodes = []
    for a, b in edges:
        for n in (a, b):
            if n not in nodes: nodes.append(n)
    preds = {n: [a for a, b in edges if b == n] for n in nodes}
    depth = {}
    def d(n):
        if n not in depth: depth[n] = 0 if not preds[n] else 1 + max(d(p) for p in preds[n])
        return depth[n]
    for n in nodes: d(n)
    layers = {}
    for n in nodes: layers.setdefault(depth[n], []).append(n)
    W, H, GX, GY = 150, 42, 26, 34
    maxw = max(len(v) for v in layers.values())
    width = maxw * (W + GX) + 40
    pos = {}
    for lv, ns in layers.items():
        row_w = len(ns) * W + (len(ns) - 1) * GX
        x0 = (width - row_w) / 2
        for i, n in enumerate(ns):
            pos[n] = (x0 + i * (W + GX), 20 + lv * (H + GY))
    height = 20 + (max(layers) + 1) * (H + GY) + 10
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="100%" style="max-height:205mm">',
           f'<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{TEAL}"/></marker></defs>']
    for a, b in edges:
        (x1, y1), (x2, y2) = pos[a], pos[b]
        sx, sy, ex, ey = x1 + W / 2, y1 + H, x2 + W / 2, y2
        my = ey - GY / 2
        out.append(f'<path d="M{sx},{sy} L{sx},{my} L{ex},{my} L{ex},{ey - 2}" fill="none" stroke="{TEAL}" stroke-width="1.4" marker-end="url(#ar)"/>')
    ccpn = 0
    for n in nodes:
        x, y = pos[n]
        ccp = STEP[n.rstrip("*")]["ccp"]
        fill, stroke, tc = ("#fdecea", RED, RED) if ccp else ("#ffffff", TEAL, INK)
        out.append(f'<rect x="{x}" y="{y}" width="{W}" height="{H}" rx="7" fill="{fill}" stroke="{stroke}" stroke-width="{2.2 if ccp else 1.4}"/>')
        label = f'{n.rstrip("*")}. {step_name(n)}'
        words, lines, cur = label.split(), [], ""
        for w in words:
            if len(cur) + len(w) + 1 > 22: lines.append(cur); cur = w
            else: cur = (cur + " " + w).strip()
        lines.append(cur)
        if ccp: lines.append("CCP")
        ty = y + H / 2 - (len(lines) - 1) * 6 + 4
        for i, ln in enumerate(lines):
            wt = "700" if (ccp and ln == "CCP") or i == 0 else "500"
            out.append(f'<text x="{x + W / 2}" y="{ty + i * 12}" text-anchor="middle" font-size="10.5" font-family="Helvetica, Arial" font-weight="{wt}" fill="{tc}">{e(ln)}</text>')
    out.append("</svg>")
    return "".join(out)

# ---------------------------------------------------------------- shared CSS
CSS = f"""
@page {{ size: A4; margin: 16mm 14mm 18mm 14mm; }}
@page land {{ size: A4 landscape; margin: 12mm 12mm 16mm 12mm; }}
.land {{ page: land; }}
* {{ box-sizing: border-box; }}
body {{ font-family: Helvetica, Arial, sans-serif; color: {INK}; font-size: 10pt; line-height: 1.38; margin: 0; }}
h1 {{ color: {TEAL}; font-size: 19pt; margin: 0 0 6mm; border-bottom: 2.5px solid {ORANGE}; padding-bottom: 2mm; }}
h2 {{ color: {TEAL}; font-size: 13pt; margin: 6mm 0 2mm; }}
h3 {{ color: {TEAL}; font-size: 11pt; margin: 4mm 0 1.5mm; }}
.sec {{ break-before: page; }}
table {{ border-collapse: collapse; width: 100%; margin: 2mm 0 4mm; }}
th {{ background: {TEAL}; color: #fff; text-align: left; font-size: 8.6pt; padding: 4px 5px; vertical-align: bottom; }}
td {{ border: 1px solid {LINE}; padding: 4px 5px; vertical-align: top; font-size: 9pt; }}
tr {{ break-inside: avoid; }}
.blank td {{ height: 9mm; }}
.muted {{ color: {MUTE}; }}
.fill {{ color: {ORANGE}; font-weight: 700; }}
.ccp {{ color: {RED}; font-weight: 700; }}
.pol {{ break-inside: avoid; border-left: 3px solid {ORANGE}; padding: 1mm 0 1mm 4mm; margin: 0 0 4mm; }}
.pol .meta {{ font-size: 8.6pt; color: {MUTE}; margin-bottom: 1mm; }}
ul {{ margin: 1mm 0 2mm 5mm; padding-left: 3mm; }} li {{ margin: 0.6mm 0; }}
ol.ca {{ margin: 0; padding-left: 4mm; }} ol.ca li {{ margin: 0 0 1mm; }}
.cover {{ height: 255mm; display: flex; flex-direction: column; justify-content: space-between; }}
.cover .t {{ font-size: 26pt; color: {TEAL}; font-weight: 700; line-height: 1.15; }}
.cover .s {{ font-size: 14pt; color: {INK}; margin-top: 5mm; }}
.cover .box {{ border: 1px solid {LINE}; border-left: 4px solid {ORANGE}; padding: 4mm 5mm; font-size: 10pt; }}
.note {{ background: #fff6f2; border: 1px solid #fbd3c4; padding: 3mm 4mm; font-size: 9pt; margin: 3mm 0; }}
.sig td {{ height: 12mm; }}
.toc li {{ margin: 1mm 0; }}
.haccp td {{ font-size: 8.2pt; }} .haccp th {{ font-size: 8pt; }}
.stepcell {{ font-weight: 700; color: {TEAL}; }}
.legend span {{ display: inline-block; padding: 1px 6px; border-radius: 4px; margin-right: 6px; font-size: 8.5pt; }}
.ck h1 {{ font-size: 15pt; margin-bottom: 2mm; }}
.ck .hdr {{ display: flex; justify-content: space-between; font-size: 9pt; margin-bottom: 2mm; }}
.ck .hdr span {{ border-bottom: 1px solid {MUTE}; min-width: 55mm; display: inline-block; }}
.ck td {{ height: 8.2mm; }}
.ck .tick td:first-child {{ height: auto; }}
"""

def page_html(title, body):
    return f'<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>{e(title)}</title><style>{CSS}</style></head><body>{body}</body></html>'

def fillin(text):
    return f'<span class="fill">[{e(text)}]</span>'

# ---------------------------------------------------------------- the HACCP plan
def plan(a):
    B = e(a.business) if a.business else fillin("Business name")
    S = e(a.site) if a.site else fillin("Site name and address")
    L = LIB
    o = []
    o.append(f'''<div class="cover">
<div><img src="{logo()}" style="height:20mm"></div>
<div><div class="t">Food Safety Management System<br>and HACCP Plan</div>
<div class="s">{B}<br>{S}</div>
<div class="s muted" style="font-size:11pt">Catering: restaurants, takeaways, caf&eacute;s and pubs</div></div>
<div class="box"><b>Version</b> {e(a.version)} &nbsp;&middot;&nbsp; <b>Issued</b> {e(a.issued)} &nbsp;&middot;&nbsp; <b>Next review due</b> {fillin("date")}<br>
<b>Prepared by</b> Safetybiz &nbsp;&middot;&nbsp; <b>Signed off by</b> {fillin("Organisation administrator")}<br>
<span class="muted">This plan is written for food businesses in England and Wales. Default limits follow current UK guidance and must be confirmed for this business by the Safetybiz HACCP team leader.</span></div></div>''')
    toc = ["About this plan", "Food safety policy", "Responsibilities", "HACCP team", "Products and intended use", "Terms used in this plan",
           "How this plan follows the HACCP principles", "Prerequisites: good hygiene practice", "Flow charts", "Hazard analysis and critical control points",
           "Summary of critical control points", "Verification, validation and review", "Records and checklists", "Appendix: deciding whether a step is a CCP"]
    o.append('<div class="sec"><h1>Contents</h1><ol class="toc">' + "".join(f"<li>{e(t)}</li>" for t in toc) + "</ol></div>")

    o.append(f'''<div class="sec"><h1>1. About this plan</h1>
<p>This document is the food safety management system for {B}. It sets out how food is kept safe at every step, from buying ingredients to serving customers, using the principles of Hazard Analysis and Critical Control Points (HACCP), as the law requires.</p>
<h2>Aims</h2><ul><li>Identify the hazards in the food we handle and the steps where they could arise.</li><li>Decide which steps are critical control points (CCPs), set limits, and say how they are checked.</li><li>Say what staff must do when something goes wrong.</li><li>Set out the good hygiene practices (prerequisites) that support the plan.</li><li>Keep records that show the plan is followed, and review it so it stays up to date.</li></ul>
<h2>Scope</h2><p>This plan covers all food stored, prepared, cooked and served at {S}, including {fillin("delivery / takeaway / catering for events, as applicable")}. It does not cover {fillin("anything excluded")}.</p>
<h2>Legal and guidance references</h2><ul>{"".join(f"<li>{e(x)}</li>" for x in L["laws"])}</ul></div>''')

    o.append(f'''<div class="sec"><h1>2. Food safety policy</h1>
<p>{B} is committed to serving food that is safe to eat. We will:</p>
<ul><li>follow this food safety management system and keep it up to date with the help of Safetybiz;</li><li>make sure everyone who handles food is fit to work, trained and supervised;</li><li>provide premises and equipment suitable for the food we prepare;</li><li>keep the records set out in this plan and act on any problem they show;</li><li>give customers accurate allergen information;</li><li>review this plan at least once a year and whenever our food or processes change.</li></ul>
<table class="sig"><tr><th style="width:30%">Organisation administrator</th><th style="width:25%">Job title</th><th style="width:25%">Signature</th><th>Date</th></tr><tr><td></td><td></td><td></td><td></td></tr></table>
<p class="muted">When this plan is issued through Safetybiz One, this sign-off is recorded in the portal with the version number, name, job title, signature and time.</p></div>''')

    o.append(f'''<div class="sec"><h1>3. Responsibilities</h1>
<h3>Organisation administrator (business owner)</h3><ul><li>Overall responsibility for food safety; signs off each version of this plan.</li><li>Provides the resources, equipment and training needed.</li><li>Is told about any environmental health visit, complaint of illness or serious incident.</li></ul>
<h3>Manager</h3><ul><li>Makes sure the plan is followed day to day and records are complete.</li><li>Carries out the 4-weekly review and deals with problems it finds.</li><li>Keeps training, supplier and pest control records; tells Safetybiz about changes to the menu, suppliers, equipment or staff.</li></ul>
<h3>Head chef / person in charge of the kitchen</h3><ul><li>Makes sure food is handled as this plan sets out, CCP checks are done and corrective actions are taken and recorded.</li><li>Trains and supervises kitchen staff; looks after probe thermometers.</li></ul>
<h3>All staff</h3><ul><li>Follow this plan and the personal hygiene rules; report illness before starting work.</li><li>Report anything that could make food unsafe: equipment faults, pests, damaged deliveries, out-of-date food.</li></ul>
<h2>Day-to-day responsibility</h2>
<table class="blank"><tr><th>Name</th><th>Job title</th><th>Responsible for</th><th>Signature</th><th>Date</th></tr>{"<tr><td></td><td></td><td></td><td></td><td></td></tr>" * 4}</table></div>''')

    o.append(f'''<div class="sec"><h1>4. HACCP team</h1>
<p>The HACCP team prepared this plan and reviews it. Safetybiz leads the team.</p>
<table><tr><th>Name</th><th>Qualifications</th><th>Role</th><th>Position</th></tr>
<tr><td>{fillin("Safetybiz consultant")}</td><td>{fillin("e.g. Level 4 Food Safety, HACCP Level 3")}</td><td>Team leader</td><td>Food safety consultant, Safetybiz</td></tr>
<tr><td>{fillin("Name")}</td><td>{fillin("e.g. Level 3 Food Safety")}</td><td>Team member</td><td>{fillin("Head chef")}</td></tr>
<tr><td>{fillin("Name")}</td><td></td><td>Team member</td><td>{fillin("Manager / owner")}</td></tr></table></div>''')

    o.append(f'''<div class="sec"><h1>5. Products and intended use</h1>
<table><tr><th style="width:28%">Product group</th><th>How it is made (flow chart)</th><th style="width:22%">Examples</th></tr>
{"".join(f"<tr><td>{fillin('Product group')}</td><td>{e(f['code'])}: {e(f['name'])}</td><td>{e(f['examples'])}</td></tr>" for f in L["flows"])}</table>
<h2>Who eats our food</h2>
<table><tr><th style="width:45%">Consumer group</th><th>Served? / suitable?</th></tr>
<tr><td>General public</td><td>{fillin("Yes")}</td></tr><tr><td>Young children</td><td>{fillin("")}</td></tr><tr><td>Pregnant women</td><td>{fillin("")}</td></tr><tr><td>Older people</td><td>{fillin("")}</td></tr><tr><td>People who are unwell or have weakened immunity</td><td>{fillin("")}</td></tr><tr><td>People with food allergies</td><td>{fillin("Allergen information available on request; see allergen control")}</td></tr></table>
<p>Food is intended to be eaten {fillin("on the premises / within 1 hour of collection or delivery")}.</p></div>''')

    o.append('<div class="sec"><h1>6. Terms used in this plan</h1><table><tr><th style="width:26%">Term</th><th>Meaning</th></tr>' +
             "".join(f"<tr><td><b>{e(t)}</b></td><td>{e(m)}</td></tr>" for t, m in L["terms"]) + "</table></div>")

    o.append('''<div class="sec"><h1>7. How this plan follows the HACCP principles</h1>
<table><tr><th style="width:34%">Principle</th><th>Where it is in this plan</th></tr>
<tr><td>Preliminary steps: team, products, intended use, flow charts checked on site</td><td>Sections 4, 5 and 9</td></tr>
<tr><td>1. Identify hazards and control measures</td><td>Section 10, hazard analysis</td></tr>
<tr><td>2. Decide the critical control points</td><td>Section 10 and the appendix</td></tr>
<tr><td>3. Set critical limits</td><td>Sections 10 and 11</td></tr>
<tr><td>4. Monitor the CCPs</td><td>Sections 10 and 11; checklists in section 13</td></tr>
<tr><td>5. Corrective actions</td><td>Sections 10 and 11</td></tr>
<tr><td>6. Verification</td><td>Section 12</td></tr>
<tr><td>7. Records and documents</td><td>Section 13 and version history</td></tr></table></div>''')

    pol = []
    for i, p in enumerate(L["policies"], 1):
        extra = ""
        if p["title"].startswith("Cross-contamination"):
            extra = ('<h3>Time separation (complete if raw and ready-to-eat food share an area)</h3><table class="blank"><tr><th>Area of kitchen</th><th>Raw food times</th><th>Ready-to-eat times</th><th>Cleaning in between</th></tr>' + "<tr><td></td><td></td><td></td><td></td></tr>" * 3 + "</table>"
                     '<h3>Colour coding</h3><table><tr><th style="width:25%">Colour</th><th>Used for</th></tr>' + "".join(f"<tr><td>{e(c)}</td><td>{e(u)}</td></tr>" for c, u in L["colours"]) + "</table>")
        if p["title"].startswith("Stock rotation"):
            extra = '<h3>Shelf-life table</h3><table><tr><th style="width:50%">Food</th><th>Use within</th></tr>' + "".join(f"<tr><td>{e(f)}</td><td>{e(s)}</td></tr>" for f, s in L["shelf_life"]) + "</table>"
        recs = ", ".join(p["records"]) or "None"
        pol.append(f'''<div class="pol"><h3>8.{i} {e(p["title"])}</h3><div class="meta"><b>Purpose:</b> {e(p["purpose"])} &nbsp;&middot;&nbsp; <b>Responsible:</b> {e(p["responsibility"])} &nbsp;&middot;&nbsp; <b>How often:</b> {e(p["frequency"])}</div>
<ul>{"".join(f"<li>{e(x)}</li>" for x in p["procedure"])}</ul>{extra}<div class="meta"><b>Records:</b> {e(recs)}</div></div>''')
    o.append('<div class="sec"><h1>8. Prerequisites: good hygiene practice</h1><p>These practices apply throughout the business. They keep general hazards under control so the CCPs can focus on the steps that are critical.</p>' + "".join(pol) + "</div>")

    o.append('<div class="sec"><h1>9. Flow charts</h1><p>Each chart shows the steps for one way of producing food. Step numbers are the same on every chart and in the hazard analysis. <span class="ccp">Red boxes are critical control points (CCPs).</span> Safetybiz checks each chart on site against what actually happens.</p>'
             '<table><tr><th>Chart</th><th>Used for</th><th>Checked on site by</th><th>Date</th></tr>' + "".join(f"<tr><td>{e(f['code'])}</td><td>{e(f['name'])}</td><td></td><td></td></tr>" for f in L["flows"]) + "</table></div>")
    for f in L["flows"]:
        o.append(f'<div class="sec"><h2>{e(f["code"])}: {e(f["name"])}</h2><p class="muted">Examples: {e(f["examples"])}</p>{flow_svg(f)}</div>')

    rows = []
    for s in L["steps"]:
        span = sum(len(h["controls"]) for h in s["hazards"])
        first = True
        for h in s["hazards"]:
            hfirst = True
            for c in h["controls"]:
                td = ""
                if first:
                    td += f'<td rowspan="{span}" class="stepcell">{e(s["code"])}. {e(s["name"])}' + ('<br><span class="ccp">CCP</span>' if s["ccp"] else "") + "</td>"
                if hfirst:
                    td += f'<td rowspan="{len(h["controls"])}"><b>{e(h["type"])}</b><br>{e(h["hazard"])}</td>'
                lim = e(c["limit"]) + (f'<br><span class="muted">Target: {e(c["target"])}</span>' if c["target"] else "")
                ca = '<ol class="ca">' + "".join(f"<li>{e(x)}</li>" for x in c["corrective"]) + "</ol>"
                td += f'<td>{e(c["control"])}</td><td>{lim}</td><td>{e(c["monitoring"])}</td><td>{e(c["frequency"])}</td><td>{ca}</td><td>{e(c["record"])}</td>'
                rows.append(f"<tr>{td}</tr>")
                first = hfirst = False
    o.append('<div class="sec land"><h1>10. Hazard analysis and critical control points</h1><p>Hazard types: microbiological, chemical, physical and allergen. Each step lists its hazards, the control measures, and for each control its limit, monitoring, corrective action and record.</p>'
             '<table class="haccp"><thead><tr><th style="width:9%">Step</th><th style="width:14%">Hazard</th><th style="width:15%">Control measure</th><th style="width:13%">Critical limit / target</th><th style="width:12%">Monitoring</th><th style="width:9%">How often</th><th style="width:18%">Corrective action</th><th style="width:10%">Record</th></tr></thead><tbody>'
             + "".join(rows) + "</tbody></table></div>")

    ccps = []
    n = 0
    for s in L["steps"]:
        if not s["ccp"]: continue
        n += 1
        c = s["hazards"][0]["controls"][0]
        ccps.append(f'<tr><td class="ccp">CCP{n}</td><td><b>{e(s["code"])}. {e(s["name"])}</b></td><td>{e(c["limit"])}</td><td>{e(c["target"] or "")}</td><td>{e(c["frequency"])}</td><td>{e(c["record"])}</td></tr>')
    o.append('<div class="sec land"><h1>11. Summary of critical control points</h1><table><tr><th>CCP</th><th>Step</th><th>Critical limit</th><th>Target</th><th>How often</th><th>Record</th></tr>' + "".join(ccps) + "</table>"
             '<div class="note">Temperatures are measured in the centre of the food with a clean, disinfected, calibrated probe thermometer unless the table says otherwise.</div></div>')

    o.append(f'''<div class="sec"><h1>12. Verification, validation and review</h1>
<h2>Validation (is the plan right?)</h2><ul><li>Safetybiz walks through each flow chart on site before the plan is issued and records the check in section 9.</li><li>Limits are taken from UK guidance for catering and confirmed by the HACCP team leader.</li></ul>
<h2>Verification (is it being followed and does it work?)</h2><ul><li>Manager: 4-weekly review of all records (checklist C10).</li><li>Probe thermometers checked monthly (checklist C08).</li><li>Safetybiz: {fillin("visit or audit frequency, e.g. every 6 months")}, checking records, observing practice and probing food.</li><li>Customer complaints, environmental health inspection reports and the food hygiene rating are reviewed.</li></ul>
<h2>When this plan is reviewed</h2><ul><li>At least once a year.</li><li>When the menu, recipes, suppliers, equipment, processes or key staff change.</li><li>After a food safety incident, a complaint of illness, or an environmental health visit.</li></ul>
<h2>Review log</h2><p class="muted">In Safetybiz One this log is produced from the plan's version history.</p>
<table class="blank"><tr><th>Version</th><th>Date</th><th>Reason for review or change</th><th>Reviewed by</th><th>Signed off by</th></tr>{"<tr><td></td><td></td><td></td><td></td><td></td></tr>" * 5}</table>
<h2>External verification by Safetybiz</h2>
<table class="blank"><tr><th>Date</th><th>Verified by</th><th>Findings</th><th>Signed</th></tr>{"<tr><td></td><td></td><td></td><td></td></tr>" * 4}</table></div>''')

    o.append('<div class="sec"><h1>13. Records and checklists</h1><p>These records show the plan is being followed. Printable templates are supplied with this plan. Keep completed records for at least 12 months.</p><table><tr><th>No.</th><th>Record</th><th>How often</th></tr>'
             + "".join(f"<tr><td>{e(c['code'])}</td><td>{e(c['name'])}</td><td>{e(c['period'])}</td></tr>" for c in LIB["checklists"]) + "</table></div>")

    o.append('<div class="sec"><h1>Appendix: deciding whether a step is a CCP</h1><p>The HACCP team asks these questions for each significant hazard at each step. The answers for this plan are recorded in the builder and summarised in section 10.</p><ol>'
             + "".join(f"<li style='margin:2mm 0'>{e(q[4:])}</li>" for q in LIB["ccp_questions"]) + "</ol></div>")
    return page_html("Food Safety Management System and HACCP Plan", "".join(o))

# ---------------------------------------------------------------- checklists
def checklists(a):
    B = e(a.business) if a.business else "&nbsp;"
    o = []
    for c in LIB["checklists"]:
        cls = "sec ck" + (" land" if c["orientation"] == "landscape" else "")
        hdr = f'<div class="hdr"><div>Business: <span>{B}</span></div><div>Site: <span>{e(a.site) if a.site else "&nbsp;"}</span></div><div>Week commencing / date: <span>&nbsp;</span></div></div>'
        body = ""
        if c["kind"] == "tick":
            days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            body = '<table class="tick"><tr><th>Check</th>' + "".join(f"<th style='width:8%'>{d}</th>" for d in days) + "</tr>" + "".join(f"<tr><td>{e(i)}</td>" + "<td></td>" * 7 + "</tr>" for i in c["items"]) + "<tr><td><b>Initials</b></td>" + "<td></td>" * 7 + "</tr></table>"
            body += '<p class="muted">Tick each check. If anything is wrong, put a cross and write what you did in the corrective action log (C15).</p>'
        elif c["kind"] in ("table", "schedule"):
            body = "<table><tr>" + "".join(f"<th>{e(h)}</th>" for h in c["columns"]) + "</tr>" + ("<tr>" + "<td></td>" * len(c["columns"]) + "</tr>") * c["rows"] + "</table>"
        elif c["kind"] == "units":
            days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            body = "<table><tr><th style='width:16%'>Fridge / freezer</th>" + "".join(f"<th colspan='2' style='text-align:center'>{d}</th>" for d in days) + "</tr><tr><th></th>" + "<th>AM</th><th>PM</th>" * 7 + "</tr>" + ("<tr><td></td>" + "<td></td>" * 14 + "</tr>") * c["units"] + "<tr><td><b>Initials</b></td>" + "<td></td>" * 14 + "</tr></table>"
            body += f'<p class="muted">{e(c["note"])}</p><table><tr><th>Date and time</th><th>Unit</th><th>Reading</th><th>Action taken</th><th>Initials</th></tr>' + "<tr><td></td><td></td><td></td><td></td><td></td></tr>" * 4 + "</table>"
        elif c["kind"] == "questions":
            body = "<table><tr><th style='width:45%'>Question</th><th>Answer and action</th></tr>" + "".join(f"<tr><td style='height:15mm'>{e(i)}</td><td></td></tr>" for i in c["items"]) + "</table>"
            if c["code"] == "C10":
                body += "<table class='sig'><tr><th>Reviewed by</th><th>Signature</th><th>Date</th></tr><tr><td></td><td></td><td></td></tr></table>"
        o.append(f'<div class="{cls}"><h1>{e(c["code"])} {e(c["name"])}</h1><div class="muted" style="margin-bottom:2mm">{e(c["period"])}</div>{hdr}{body}</div>')
    return page_html("Food safety checklists", "".join(o)).replace('<div class="sec ck', '<div class="ck', 1)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out"); ap.add_argument("--business", default=""); ap.add_argument("--site", default="")
    ap.add_argument("--version", default="1"); ap.add_argument("--issued", default="[issue date]")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    open(os.path.join(a.out, "haccp-plan.html"), "w").write(plan(a))
    open(os.path.join(a.out, "checklists.html"), "w").write(checklists(a))
    json.dump({"business": a.business or "[Business name]", "version": a.version, "issued": a.issued}, open(os.path.join(a.out, "meta.json"), "w"))
    print("built", a.out)

#!/usr/bin/env python3
"""Builds data-024-job-templates.sql: Safetybiz starter job templates (our own wording).
Run from the repository root: python3 library/build_jobs.py. Re-runnable (upserts on code)."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = []
def add(**t): T.append(t)

add(code='FRA-CARE', service='fra', name='Fire risk assessment – care home',
    description='The standard fire risk assessment plus care home sections: residents and dependency, PEEPs, night-time staffing and evacuation, bedroom fire doors, oxygen, emollients and smoking.',
    title='Fire Risk Assessment – Care Home', visit_type=None, months=12,
    stdLong='the Regulatory Reform (Fire Safety) Order 2005, following a structured method in line with PAS 79-1 and the government guide to fire safety in residential care premises',
    preset={'use': 'Care home', 'sleeping': 'Yes', 'disabled': 'Yes', 'policy': 'Progressive horizontal evacuation'},
    fields=[{'k': 'ch_reg', 'l': 'CQC / Care Inspectorate registration number'}, {'k': 'ch_mgr', 'l': 'Registered manager'},
            {'k': 'ch_beds', 'l': 'Registered beds'}, {'k': 'ch_res', 'l': 'Residents on the day of assessment'},
            {'k': 'ch_dep', 'l': 'Residents needing help to evacuate (1 staff / 2 staff / bed evacuation)', 't': 'area'},
            {'k': 'ch_day', 'l': 'Minimum staff on duty: day'}, {'k': 'ch_night', 'l': 'Minimum staff on duty: night'},
            {'k': 'ch_comp', 'l': 'Largest protected zone or compartment (number of beds)'},
            {'k': 'ch_spr', 'l': 'Sprinklers or watermist', 'o': ['None', 'Whole building', 'Part of building', 'Personal protection systems']}],
    groups=[
        {'t': '4.1 Residents and their dependency', 'items': [
            ['4.1a', 'Each resident has a fire risk and dependency assessment, reviewed on admission and when their needs change'],
            ['4.1b', 'Each resident who needs help to evacuate has a personal emergency evacuation plan (PEEP) that staff know'],
            ['4.1c', 'An up-to-date list of residents, their rooms and the help they need is ready for the fire and rescue service'],
            ['4.1d', 'Residents who smoke are risk assessed, with a safe smoking area and fire-retardant aprons or blankets where needed'],
            ['4.1e', 'The fire risk from emollient (paraffin-based) skin products is known: bedding and clothing changed often, residents using them do not smoke'],
            ['4.1f', 'Medical oxygen is stored and used safely, with signs, no smoking and no naked flames nearby'],
            ['4.1g', 'Mattresses, bedding, curtains and upholstered furniture meet fire-retardant standards'],
            ['4.1h', 'Residents’ own electrical items are checked on arrival and kept in safe condition'],
            ['4.1i', 'Mobility scooters and powered wheelchairs are charged in a safe place, away from escape routes']]},
        {'t': '4.2 Evacuation strategy and staffing', 'items': [
            ['4.2a', 'The evacuation strategy (e.g. progressive horizontal evacuation) suits the building and the residents'],
            ['4.2b', 'Each protected zone has room for the residents moved into it from the next zone'],
            ['4.2c', 'Night-time staffing is enough to move everyone out of the largest zone in the time it gives'],
            ['4.2d', 'Evacuation aids (evacuation mats, sheets, chairs) are provided where needed, kept close by, and staff are trained to use them'],
            ['4.2e', 'All staff, including night and agency staff, are trained in the evacuation strategy and in moving residents'],
            ['4.2f', 'Fire drills include night-time staffing levels and a horizontal move, and are recorded with timings'],
            ['4.2g', 'Staff know the actions on hearing the alarm: go to the panel, find the zone, investigate, call 999 and start the move'],
            ['4.2h', 'A premises information box or plan is available for the fire and rescue service on arrival']]},
        {'t': '4.3 Fire doors and compartmentation', 'items': [
            ['4.3a', 'Bedroom doors are fire doors that close fully and latch on their own'],
            ['4.3b', 'Doors residents want kept open use free-swing closers or hold-open devices that release when the alarm sounds (no wedges)'],
            ['4.3c', 'Fire doors have intact intumescent and smoke seals, correct gaps and undamaged leaves and frames'],
            ['4.3d', 'Fire doors are inspected at least every three months and the checks are recorded'],
            ['4.3e', 'Protected zone walls, ceilings and service openings are intact and fire-stopped'],
            ['4.3f', 'High-risk rooms (laundry, kitchen, stores, plant, sluice) are separated by fire-resisting construction with self-closing doors']]},
        {'t': '4.4 Warning and detection in a care setting', 'items': [
            ['4.4a', 'Automatic detection covers all areas, including bedrooms (normally category L1)'],
            ['4.4b', 'Residents with hearing loss are alerted (visual or vibrating devices) where needed'],
            ['4.4c', 'The zone plan at the panel is clear enough for staff to find a fire quickly at night'],
            ['4.4d', 'False alarms are recorded and their causes dealt with'],
            ['4.4e', 'Laundry dryers are cleaned of lint every load and maintained']]},
    ])

add(code='EXT-COMM', service='ext', name='Fire extinguisher commissioning',
    description='For new extinguishers and fire blankets: right type for the risk, siting and mounting, seals and labels, weight or pressure checked, handover to the customer, and a register of everything supplied.',
    title='Fire Extinguisher Commissioning Certificate', visit_type='Commissioning', months=12,
    stdLong='the commissioning recommendations of BS 5306-3, with selection and siting in line with BS 5306-8',
    preset={}, fields=[{'k': 'cm_order', 'l': 'Order or quote reference'}, {'k': 'cm_floor', 'l': 'Floor areas covered (m2 per floor)', 't': 'area'}],
    replace=True, groups=[
        {'t': 'Selection', 'items': [
            ['1', 'Extinguishers supplied suit the classes of fire on site (A, B, C, electrical, F for cooking oils)'],
            ['2', 'Enough Class A rating is provided for each floor (at least the minimum for the floor area, and no fewer than two per floor)'],
            ['3', 'No more than 30 m to reach an extinguisher from anywhere on the floor'],
            ['4', 'Wet chemical extinguishers and fire blankets are provided beside deep fat fryers and cooking areas']]},
        {'t': 'Siting and mounting', 'items': [
            ['5', 'Sited on escape routes, near exits and next to specific hazards, where they can be seen'],
            ['6', 'Wall-mounted on brackets or on floor stands, with the handle at a safe height'],
            ['7', 'An identification sign is fitted above each extinguisher'],
            ['8', 'Not exposed to heat, frost, weather or damage where they are sited']]},
        {'t': 'Commissioning checks', 'items': [
            ['9', 'Each extinguisher unpacked and checked for damage in transit'],
            ['10', 'Safety pins and tamper seals fitted'],
            ['11', 'Pressure gauge in the green, or weight checked against the stamped weight (CO2)'],
            ['12', 'Instructions and type labels legible and facing outwards'],
            ['13', 'Maintenance label completed with the commissioning date and engineer'],
            ['14', 'Any old or condemned extinguishers removed from site']]},
        {'t': 'Handover', 'items': [
            ['15', 'The responsible person was shown how each type works and what it must not be used on'],
            ['16', 'The responsible person was shown the monthly visual check and how to record it'],
            ['17', 'The next service date (12 months) was agreed']]},
    ])

STD = json.load(open(os.path.join(ROOT, 'library/standard_forms.json')))
STD_DESC = {'fra': 'The standard fire risk assessment, following PAS 79-1.', 'fa': 'Fire alarm inspection and servicing to BS 5839-1. 12-month tasks show on annual visits.',
            'el': 'Emergency lighting inspection and testing to BS 5266-1. Sections follow the visit type (monthly, annual, five-yearly).',
            'ext': 'Annual fire extinguisher service to BS 5306-3.', 'pat': 'Portable appliance inspection and testing (IET Code of Practice).',
            'mfc': 'Monthly check of the fire alarm, emergency lighting, extinguishers, fire doors, escape routes and records.'}
STD_NAME = {'ext': 'Fire extinguisher servicing'}
STDROWS = [dict(code='STD-' + k.upper(), service=k, name=STD_NAME.get(k, v['name']), description=STD_DESC[k], title=None, stdLong=None, visit_type=None, months=None,
                preset={}, fields=v['fields'], groups=v['groups'], replace=True, standard=True) for k, v in STD.items()]
# Copies are complete forms: the care home FRA holds the whole standard FRA plus its own sections.
for t in T:
    t['fields'] = STD[t['service']]['fields'] + t['fields']
    if not t.get('replace'): t['groups'] = STD[t['service']]['groups'] + t['groups']; t['replace'] = True
# Version 1 of each template. The forms already in use start Published (their review record is added in the app);
# the new ones start Awaiting technical review, with the standards proposed for the reviewer to confirm.
PUBLISHED = {'STD-FRA', 'STD-FA', 'STD-EL', 'STD-EXT', 'STD-PAT'}
PROPOSED = {
    'STD-MFC': ['Regulatory Reform (Fire Safety) Order 2005, article 17 (maintenance)', 'BS 5839-1:2025 (user checks and routine testing)', 'BS 5266-1 (edition to confirm): routine testing of emergency lighting', 'BS 5306-3 (edition to confirm): monthly inspection by the user'],
    'FRA-CARE': ['Regulatory Reform (Fire Safety) Order 2005', 'PAS 79-1:2020', 'HM Government: Fire safety risk assessment – residential care premises (2006)'],
    'EXT-COMM': ['BS 5306-3 (edition to confirm): commissioning', 'BS 5306-8:2023: selection and positioning of portable fire extinguishers'],
}
NOTE = {'FRA-CARE': 'Copied from Fire risk assessment v1. Added sections 4.1 to 4.4 for residents, evacuation and staffing, fire doors and detection in care homes, and care home details.',
        'EXT-COMM': 'New form for commissioning new extinguishers, separate from servicing.', 'STD-MFC': 'New monthly fire safety check by a Safetybiz engineer.'}

def q(s): return 'null' if s is None else "'" + str(s).replace("'", "''") + "'"
def j(v): return '$jt$' + json.dumps(v, ensure_ascii=False) + '$jt$::jsonb'
out = ['-- Safetybiz starter job templates and their version 1 records (generated by library/build_jobs.py).',
       '-- Re-runnable: templates and versions are only added if missing, so changes made in the app are kept.']
for i, t in enumerate(STDROWS + T):
    pub = t['code'] in PUBLISHED
    out.append(f"insert into public.job_templates (code, service, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, is_standard, sort, version, published_version) values "
               f"({q(t['code'])}, {q(t['service'])}, {q(t['name'])}, {q(t['description'])}, {q(t['title'])}, {q(t['stdLong'])}, {q(t['visit_type'])}, {t['months'] or 'null'}, {j(t['preset'])}, {j(t['fields'])}, {j(t['groups'])}, {'true' if t.get('replace') else 'false'}, {'true' if t.get('standard') else 'false'}, {i}, 1, {'1' if pub else 'null'})\n"
               "on conflict do nothing;")
    out.append(f"insert into public.job_template_versions (template_id, version, status, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, change_note, standards, submitted_at, published_at)\n"
               f"select id, 1, {q('Published' if pub else 'Awaiting review')}, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, "
               f"{q('The form in use before versioning.' if pub else NOTE[t['code']])}, {j(PROPOSED.get(t['code'], []))}, {'null' if pub else 'now()'}, {'now()' if pub else 'null'}\n"
               f"from public.job_templates where code = {q(t['code'])} and not exists (select 1 from public.job_template_versions v where v.template_id = job_templates.id);")
out.append("update public.job_templates t set published_version_id = v.id from public.job_template_versions v where v.template_id = t.id and v.status = 'Published' and v.version = t.published_version and t.published_version_id is null;")
open(os.path.join(ROOT, 'data-024-job-templates.sql'), 'w').write('\n'.join(out) + '\n')
print(len(STDROWS) + len(T), 'job templates')

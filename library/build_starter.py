#!/usr/bin/env python3
"""Builds data-023-template-library.sql: the Safetybiz starter templates for the Template library.
Food safety checklists come from food/library/catering.json (the same wording as the HACCP plan pack).
Run from the repository root: python3 library/build_starter.py. Re-runnable (upserts on code)."""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOOD_SECTORS = ['Restaurants, takeaways, pubs and catering', 'Hotels', 'Care', 'Childcare and nurseries', 'Education']
T = []

def add(code, title, area, kind, summary, frequency, content, sectors=None, audience='everyone'):
    T.append(dict(code=code, title=title, area=area, kind=kind, summary=summary, frequency=frequency,
                  content=content, sectors=sectors or ['General'], audience=audience))

# ---------- Fire safety ----------
add('FS01', 'Weekly fire alarm test log', 'Fire safety', 'Log',
    'Test one manual call point each week, in rotation, and record it. Any fault is reported to the fire alarm engineer.',
    'Weekly', {'orientation': 'landscape', 'kind': 'table', 'rows': 16,
     'columns': ['Date and time', 'Call point no.', 'Location', 'Alarm heard in all areas (Y/N)', 'Doors released / systems shut down (Y/N)', 'Fault found', 'Action taken', 'Tested by']})
add('FS02', 'Monthly emergency lighting test log', 'Fire safety', 'Log',
    'A short "flick test" of every emergency light each month: each light comes on when the power is cut and goes off when it returns.',
    'Monthly', {'orientation': 'landscape', 'kind': 'table', 'rows': 14,
     'columns': ['Date', 'Lights / circuits tested', 'All lights lit (Y/N)', 'Lights not working (number and location)', 'Signs lit and clean (Y/N)', 'Action taken', 'Date fixed', 'Tested by']})
add('FS03', 'Daily fire safety checks', 'Fire safety', 'Checklist',
    'Quick opening checks that escape routes, fire exits and fire doors are ready to use.', 'Daily (one sheet per week)',
    {'orientation': 'landscape', 'kind': 'tick', 'items': [
        'Escape routes and corridors clear of obstructions', 'Fire exits unlocked and open easily (no keys needed)',
        'Fire exit signs in place and visible', 'Fire doors close fully on their own and are not wedged open',
        'Fire alarm panel shows normal (no fault lights)', 'Extinguishers in place, not blocked, pins and tags intact',
        'Outside assembly point and routes to it clear', 'Rubbish and combustibles not stored near exits or heat sources',
        'Electrical heaters and equipment in good order, nothing charging unattended overnight']})
add('FS04', 'Monthly fire extinguisher check', 'Fire safety', 'Checklist',
    'A visual check of each extinguisher and fire blanket between the yearly service.', 'Monthly',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 14,
     'columns': ['Date', 'Location', 'Type (water, foam, CO2, powder, wet chemical, blanket)', 'In place and visible (Y/N)', 'Pin and tag intact (Y/N)', 'Pressure gauge in green (Y/N or N/A)', 'No damage (Y/N)', 'Action taken', 'Checked by']})
add('FS05', 'Fire drill record', 'Fire safety', 'Form',
    'Record every fire drill: how long it took, what went well and what needs to change.', 'At least once a year (twice a year if you have sleeping accommodation)',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Date, time and who ran the drill', 'Was the drill announced or unannounced?', 'Time from alarm to everyone at the assembly point',
        'Number of people evacuated (staff, customers, visitors)', 'Were all areas checked and a roll call taken?',
        'Did anyone not hear the alarm, or use the wrong route?', 'Did any fire doors or exits not work properly?',
        'Were people who need help (PEEPs) evacuated as planned?', 'Problems found and actions to take (who and by when)',
        'Manager signature and date']})
add('FS06', 'Fire safety training record', 'Fire safety', 'Log',
    'Who has had fire safety induction, fire marshal or extinguisher training, and when it is due again.', 'Ongoing',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 16,
     'columns': ['Name', 'Job title', 'Induction (date)', 'Fire marshal / warden (date)', 'Extinguisher training (date)', 'Refresher due', 'Trainer', "Manager's initials"]})
add('FS07', 'Personal emergency evacuation plan (PEEP)', 'Fire safety', 'Form',
    'For any staff member who may need help to leave the building in an emergency.', 'For each person who needs one; review yearly',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Name, job title and usual work area', 'Why help may be needed (mobility, hearing, sight, temporary injury, pregnancy, other)',
        'How the person will be told about a fire (alarm, vibrating pager, buddy)', 'Escape route to use and where to wait if needed (refuge)',
        'Who will help (named buddies) and their training', 'Equipment needed (e.g. evacuation chair)',
        'How this plan will be practised in fire drills', 'Signed by the person and the manager, with the date', 'Review date']})
add('FS08', 'Hot work permit', 'Fire safety', 'Form',
    'A permit for welding, cutting, grinding or any work with a naked flame or sparks, issued before work starts.', 'Each job',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Contractor / person doing the work and their company', 'Exact location and description of the work',
        'Date and time the permit is valid from and to', 'Combustibles moved at least 10 m away or covered with fire-resistant sheets (Y/N)',
        'Suitable extinguisher at the work area (Y/N)', 'Fire detectors in the area isolated? Who will reinstate them?',
        'Fire watch during the work and for at least 60 minutes after (name)', 'Area checked after the fire watch (time and initials)',
        'Permit issued by (name, signature, date)', 'Permit closed by (name, signature, date)']})
add('FS09', 'Fire safety policy', 'Fire safety', 'Policy',
    'A fire safety policy for your business to adopt: who is responsible, and the fire safety arrangements in place.', 'Review yearly',
    {'orientation': 'portrait', 'kind': 'policy', 'sections': [
        {'h': 'Statement', 'p': ['[Business name] will take all reasonable steps to protect employees, customers, visitors and contractors from fire, and to meet the Regulatory Reform (Fire Safety) Order 2005 and the Fire Safety Act 2021 (Fire (Scotland) Act 2005 in Scotland).']},
        {'h': 'Responsibilities', 'items': ['The responsible person is [name and job title].', 'Site managers make sure daily checks, tests and drills are done and recorded.', 'Fire marshals check their area during an evacuation and report to the person in charge.', 'Every member of staff knows the fire procedure, keeps routes clear and reports problems.']},
        {'h': 'Arrangements', 'items': ['A fire risk assessment is kept for every premises and reviewed at least yearly, and after any significant change.', 'The fire alarm is tested weekly and serviced every 6 months.', 'Emergency lighting is tested monthly and fully tested yearly.', 'Extinguishers are checked monthly and serviced yearly.', 'Fire drills are held at least once a year and recorded.', 'All staff receive fire safety training at induction and refresher training every year.', 'Hot work is only carried out under a hot work permit.', 'People who need help to evacuate have a personal emergency evacuation plan.']},
        {'h': 'Signed', 'p': ['Signed: [name]    Position: [job title]    Date: [date]    Review date: [date]']}]})

add('FA01', 'Fire risk assessment', 'Fire safety', 'Assessment',
    'A full fire risk assessment for one premises: fire hazards, people at risk, fire precautions, management and an action plan. Our own wording, laid out to follow PAS 79-1.', 'At least yearly, and after any significant change',
    {'orientation': 'portrait', 'kind': 'assess',
     'fields': ['Premises name and address', 'Responsible person', 'Assessor (name and competence)', 'Date of assessment', 'Use of the premises and opening hours', 'Building: floors, construction, approximate floor area', 'Number of people (staff, public) at busiest time', 'Sleeping accommodation (Y/N)', 'Date of next review'],
     'sections': [
        {'h': '1. Fire hazards: sources of ignition', 'items': ['Electrical installation tested within the last 5 years (EICR) and satisfactory', 'Portable appliances inspected or tested (PAT) and in good order', 'No overloaded sockets or damaged leads; extension leads not daisy-chained', 'Cooking equipment, extraction and ductwork cleaned and maintained', 'Heaters fixed or guarded, away from combustibles', 'Smoking controlled: no smoking inside; outdoor area with suitable bins', 'Arson risk controlled: bins away from the building, secure at night', 'Hot work controlled by a permit system', 'Lithium-ion battery charging (e-bikes, scooters, tools) controlled']},
        {'h': '2. Fire hazards: fuel and oxygen', 'items': ['Combustible waste removed regularly and stored safely', 'Flammable liquids and gases (LPG, aerosols, chemicals) stored correctly and kept to a minimum', 'Storage not in escape routes, plant rooms or under stairs', 'No oxygen cylinders or oxidising materials stored near combustibles']},
        {'h': '3. People at risk', 'items': ['Staff, customers, visitors and contractors identified', 'People at higher risk identified (lone workers, people with disabilities, young people, people who do not speak English)', 'Personal emergency evacuation plans (PEEPs) in place where needed', 'Sleeping occupants protected (if any)']},
        {'h': '4. Means of escape', 'items': ['Enough exits for the number of people; travel distances reasonable', 'Escape routes clear, at least the right width, and free from combustibles', 'Final exit doors open easily in the direction of escape without a key', 'Fire doors self-close fully, are not wedged open, and seals and gaps are OK', 'Fire exit signs in place and visible from all areas', 'Inner rooms and single-direction routes are acceptable']},
        {'h': '5. Fire protection', 'items': ['Fire detection and alarm system suitable for the premises (category recorded)', 'Fire alarm serviced every 6 months (date of last service)', 'Weekly fire alarm tests recorded', 'Emergency lighting covers escape routes, exits and changes of direction', 'Emergency lighting tested monthly and serviced yearly (date of last annual test)', 'Fire extinguishers suitable for the risks, serviced within 12 months', 'Fire blanket and wet chemical extinguisher in kitchens with deep fat fryers', 'Compartmentation: no holes in fire-resisting walls and ceilings; services sealed']},
        {'h': '6. Fire safety management', 'items': ['A written fire procedure; staff know what to do', 'Fire safety training at induction and refresher training recorded', 'Fire marshals / wardens appointed and trained', 'Fire drills at least yearly and recorded', 'Fire safety log book kept up to date', 'Co-operation with other occupants of a shared building', 'Information for the fire service (plans, hazards, isolation points) available']},
        {'h': '7. Overall risk', 'items': ['Likelihood of fire: Low / Normal / High (circle)', 'Harm to people if a fire starts: Slight / Moderate / Extreme (circle)', 'Overall risk: Trivial / Tolerable / Moderate / Substantial / Intolerable (circle)']}],
     'actions': True})
add('FA02', 'Fire alarm service record', 'Fire safety', 'Assessment',
    'For the engineer or competent person servicing the fire alarm every 6 months. Our own wording, following the checks in BS 5839-1.', 'Every 6 months',
    {'orientation': 'portrait', 'kind': 'assess',
     'fields': ['Premises name and address', 'System category (e.g. L1, L2, L3, L4, L5, M, P1, P2)', 'Control panel make and model; number of zones', 'Date of service', 'Engineer (name and company)', 'Previous service date'],
     'sections': [
        {'h': 'Checks', 'items': ['Log book reviewed; faults and false alarms since last service noted', 'Control panel: all indicators, buzzer and controls work', 'Standby batteries and charger checked (voltage and condition); battery date', 'Mains supply and isolation labelled', 'Every manual call point tested this year (record number tested at this visit)', 'Detectors tested with suitable test equipment (record number tested)', 'Sounders and visual alarms heard / seen in all areas', 'Fire alarm interfaces work (door releases, plant shutdown, alarm transmission)', 'Remote monitoring / alarm receiving centre signal received (if fitted)', 'Changes to the building that affect the system (new rooms, partitions)', 'Zone plan displayed next to the panel']},
        {'h': 'Result', 'items': ['System left in full working order (Y/N)', 'Faults and defects found', 'Recommended work and priority', 'Engineer signature and date', 'Responsible person signature and date']}]})
add('FA03', 'Emergency lighting service and annual test record', 'Fire safety', 'Assessment',
    'For the yearly full-duration test and service of the emergency lighting. Our own wording, following the checks in BS 5266-1.', 'Every 12 months',
    {'orientation': 'portrait', 'kind': 'assess',
     'fields': ['Premises name and address', 'System type (self-contained / central battery)', 'Rated duration (1 hour / 3 hours)', 'Number of luminaires and exit signs', 'Date of test', 'Engineer (name and company)'],
     'sections': [
        {'h': 'Checks', 'items': ['Monthly flick tests recorded since the last annual test', 'Full rated-duration test carried out with the mains supply removed', 'Every luminaire and sign stayed lit for the full duration (list any failures)', 'Covers clean; no damage; correct signs (running man) in place', 'Escape routes, exits, changes of direction, stairs, fire points and first aid points covered', 'Key switches and test facilities labelled and working', 'Batteries charged after the test (recharge period noted)', 'Changes to the building that need extra emergency lighting']},
        {'h': 'Result', 'items': ['System left in working order (Y/N)', 'Faults and failed luminaires (location)', 'Recommended work and priority', 'Engineer signature and date', 'Responsible person signature and date']}]})
add('FA04', 'Fire extinguisher service record', 'Fire safety', 'Assessment',
    'For the yearly extinguisher service: each extinguisher, its condition and what was done.', 'Every 12 months',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 14,
     'columns': ['Location', 'Type and size', 'Manufactured (year)', 'Basic service (Y/N)', 'Extended service / discharge test due', 'Condition OK (Y/N)', 'Action (replaced, recharged, removed)', 'Engineer initials']})
add('FA05', 'Fire safety log book', 'Fire safety', 'Log',
    'The front sheet of your fire safety log book: services, visits, false alarms and faults in one place.', 'Ongoing',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 16,
     'columns': ['Date', 'What (service, test, false alarm, fault, drill, training, inspection)', 'Details', 'Action taken', 'By (name / company)', 'Signed']})

# ---------- Health and safety ----------
add('HS01', 'Accident and incident report', 'Health and safety', 'Form',
    'Record any accident, injury, near miss or dangerous occurrence. Includes prompts for RIDDOR reporting.', 'When it happens',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Date, time and exact location', 'Name, address and job title of the injured person (or "near miss")',
        'What happened? (in the person\'s own words if possible)', 'Injury and part of the body affected', 'First aid given and by whom',
        'Taken to hospital or sent home? Time off work?', 'Witnesses (names and contact details)',
        'RIDDOR check: death, specified injury, over 7 days off work, member of the public taken to hospital, or dangerous occurrence? If yes, report to the HSE at www.hse.gov.uk/riddor (within 10 days; 15 days for over-7-day injuries).',
        'Cause and what will be done to stop it happening again', 'Manager name, signature and date']})
add('HS02', 'Near miss report', 'Health and safety', 'Form',
    'A quick form for staff to report something that could have hurt someone.', 'When it happens',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Date, time and location', 'What happened, or what could have happened?', 'Who was involved or nearby?',
        'What did you do straight away?', 'What should change to stop it happening again?', 'Reported by (name) and manager review (name, date, action)']})
add('HS03', 'Weekly workplace safety inspection', 'Health and safety', 'Checklist',
    'A walk-round check of the premises by the manager or a nominated person.', 'Weekly',
    {'orientation': 'landscape', 'kind': 'tick', 'days': ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4', 'Wk 5'], 'items': [
        'Floors clean, dry and free from trip hazards', 'Stairs, handrails and lighting in good condition', 'Shelving stable; heavy items stored low',
        'Electrical leads, plugs and sockets undamaged; no overloaded sockets', 'Chemicals labelled, stored safely, COSHH sheets available',
        'First aid kit stocked; first aider on duty is known', 'Welfare: toilets, hand washing and drinking water available',
        'Ladders and steps in good condition', 'Machinery guards in place', 'Health and safety law poster displayed; insurance certificate available',
        'Outside areas: paths, bins and car park safe']})
add('HS04', 'First aid kit check', 'Health and safety', 'Log',
    'Check each first aid kit is complete and in date, and restock it.', 'Monthly',
    {'orientation': 'portrait', 'kind': 'table', 'rows': 16,
     'columns': ['Date', 'Kit location', 'Complete (Y/N)', 'Items out of date or missing', 'Restocked (Y/N)', 'Checked by']})
add('HS05', 'COSHH register', 'Health and safety', 'Log',
    'A list of every hazardous substance used, with its safety data sheet and COSHH assessment.', 'Review yearly and when products change',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 14,
     'columns': ['Product name', 'Supplier', 'Used for', 'Where stored', 'Hazard symbols', 'Safety data sheet held (Y/N)', 'COSHH assessment done (Y/N)', 'PPE needed', 'Date reviewed']})
add('HS06', 'New starter induction checklist', 'Health and safety', 'Checklist',
    'Make sure every new member of staff is shown the essentials on their first day.', 'Each new starter',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Name, job title and start date', 'Fire procedure, exits, assembly point and alarm sound', 'First aid: first aiders, kit location, accident reporting',
        'Risk assessments for their job read and signed', 'Safe use of equipment and machinery they will use', 'Chemicals (COSHH) and personal protective equipment',
        'Manual handling and lifting', 'Welfare facilities, breaks and who to report concerns to', 'Food hygiene and allergen basics (if handling food)',
        'Signed by the new starter and the manager, with the date']})
add('HS07', 'Health and safety training record', 'Health and safety', 'Log',
    'One place to record training, certificates and refresher dates for each person.', 'Ongoing',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 16,
     'columns': ['Name', 'Job title', 'Course', 'Date completed', 'Provider', 'Certificate held (Y/N)', 'Refresher due', "Manager's initials"]})
add('HS08', 'Contractor sign-in and control log', 'Health and safety', 'Log',
    'Sign contractors in and out, check their insurance and RAMS, and brief them on site rules.', 'Every visit',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 14,
     'columns': ['Date', 'Contractor and company', 'Work being done', 'RAMS / insurance seen (Y/N)', 'Site rules and fire briefing given (Y/N)', 'Permit needed (type)', 'Time in', 'Time out', 'Signed in by']})
add('HS09', 'Ladder and stepladder pre-use check', 'Health and safety', 'Checklist',
    'Check a ladder or stepladder before every use. Do not use it if any answer is no.', 'Before each use (one sheet per week)',
    {'orientation': 'landscape', 'kind': 'tick', 'items': [
        'Stiles not bent, split or damaged', 'Feet present, not worn or missing', 'Rungs / treads not bent, loose or missing',
        'Locking bars and platform work properly', 'Clean: no paint, oil, mud or grease', 'Label shows the right class (EN 131 professional)', 'Placed on firm, level ground; 1 in 4 angle for leaning ladders']})
add('HS10', 'Display screen equipment (DSE) self-assessment', 'Health and safety', 'Form',
    'For anyone who uses a computer for an hour or more at a time. The manager acts on any "no".', 'New users, then every 2 years or after a change',
    {'orientation': 'portrait', 'kind': 'questions', 'items': [
        'Name, job title and workstation location', 'Screen at arm\'s length, top at or slightly below eye level? (Y/N)', 'Chair adjustable and gives good back support? (Y/N)',
        'Feet flat on the floor or a footrest? (Y/N)', 'Keyboard and mouse close, wrists straight? (Y/N)', 'No glare or reflections on the screen? (Y/N)',
        'Regular breaks or changes of activity? (Y/N)', 'Any aches, pains or eye strain? Eye test offered?', 'Actions agreed (who and by when)', 'Signed by the user and the manager, with the date']})
add('HS11', 'Health and safety policy', 'Health and safety', 'Policy',
    'A health and safety policy in three parts: statement of intent, responsibilities and arrangements. Required in writing if you have five or more employees.', 'Review yearly',
    {'orientation': 'portrait', 'kind': 'policy', 'sections': [
        {'h': 'Part 1: Statement of intent', 'p': ['[Business name] will provide healthy and safe working conditions, equipment and systems of work for all employees, and the information, training and supervision they need. We accept our responsibility for the health and safety of others who may be affected by our activities.', 'This policy will be reviewed at least every year, and whenever there is a significant change.']},
        {'h': 'Part 2: Responsibilities', 'items': ['Overall responsibility for health and safety: [name, job title].', 'Day-to-day responsibility at each site: the site manager.', 'Competent health and safety advice: Safetybiz.', 'All employees: co-operate with supervisors and managers, follow training and risk assessments, and report anything unsafe.']},
        {'h': 'Part 3: Arrangements', 'items': ['Risk assessments are carried out, shared with staff and reviewed at least yearly.', 'Accidents and near misses are recorded; RIDDOR incidents are reported to the HSE.', 'First aid: [number] trained first aiders; kits at [locations].', 'Hazardous substances: COSHH assessments for every product; safety data sheets kept.', 'Equipment is maintained, and electrical equipment is checked (PAT) at suitable intervals.', 'Training: induction for every new starter; refresher training as needed.', 'Consultation: staff are consulted through [team meetings / representatives].', 'Fire and emergency arrangements are set out in the fire safety policy and fire risk assessment.', 'Contractors are checked, briefed and controlled while on site.']},
        {'h': 'Signed', 'p': ['Signed: [name]    Position: [job title]    Date: [date]    Review date: [date]']}]})
add('HS12', 'Lone working procedure', 'Health and safety', 'SOP',
    'How staff who work alone (opening, closing, deliveries) stay in contact and get help.', 'Review yearly',
    {'orientation': 'portrait', 'kind': 'sop', 'purpose': 'Keep staff who work alone safe and make sure someone knows where they are.',
     'steps': ['Tell [named contact] when you start and finish a lone shift.', 'Keep a charged phone with you at all times.', 'Keep the doors locked when the business is closed; do not let anyone in unless expected.', 'Do not carry out high-risk tasks (working at height, handling large cash amounts, using dangerous machinery) when alone.', 'If you do not check in by the agreed time, [named contact] calls you, then the site manager, then the police if there is no answer.', 'Report any incident or concern to your manager straight away.']})

add('HS13', 'General risk assessment (blank form)', 'Health and safety', 'Assessment',
    'A blank paper risk assessment for a task or area, with a 5 x 5 risk rating. For full assessments, use Risk assessments in the portal.', 'Review yearly or after a change',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 10, 'note': 'Risk rating = likelihood (1 rare to 5 almost certain) x severity (1 negligible to 5 catastrophic). 1-4 low, 5-9 medium, 10-19 high, 20-25 very high.',
     'columns': ['Hazard', 'Who might be harmed and how', 'Rating without controls (L x S)', 'Control measures in place', 'Further action needed', 'Who and by when', 'Rating with controls (L x S)']})
add('HS14', 'Portable appliance register (PAT)', 'Health and safety', 'Log',
    'A list of portable electrical equipment with its last inspection or test, so nothing is missed.', 'Review at each inspection',
    {'orientation': 'landscape', 'kind': 'table', 'rows': 16,
     'columns': ['Asset no.', 'Appliance', 'Location', 'Class (I / II)', 'Visual inspection date', 'Electrical test date (if tested)', 'Result (pass / fail)', 'Next due', 'Checked by']})

# ---------- Food safety (from the HACCP plan checklists) ----------
food = json.load(open(os.path.join(ROOT, 'food/library/catering.json')))
KIND = {'tick': 'Checklist', 'units': 'Log', 'schedule': 'Checklist', 'questions': 'Form', 'table': 'Log'}
SUMMARY = {
    'C01': 'Opening checks before service: temperatures, hand washing, cleaning and pests.',
    'C02': 'Closing checks at the end of the day: food stored, cleaning done, equipment off.',
    'C03': 'Check deliveries for temperature, packaging and dates; record anything rejected.',
    'C04': 'Fridge and freezer temperatures, morning and evening, with action taken if out of range.',
    'C05': 'Cooking, cooling and reheating temperatures for each batch.',
    'C06': 'Hot holding temperatures every two hours.',
    'C07': 'Chilled display temperatures, including the 4-hour rule.',
    'C08': 'Monthly probe thermometer check in iced and boiling water.',
    'C09': 'Weekly cleaning schedule for each item or area, ticked when done.',
    'C10': 'A 4-weekly review of your checks, problems and changes.',
    'C11': 'Food hygiene and allergen training for each member of staff.',
    'C12': 'Fitness to work questions for new starters and staff returning after illness.',
    'C13': 'Record any sign of pests and what was done.',
    'C14': 'Approved suppliers and when they were checked.',
    'C15': 'What went wrong, what happened to the food, and how it was put right.',
}
for k in food['checklists']:
    if k['code'] == 'C16':
        continue  # HACCP-plan-specific
    c = {x: k[x] for x in ('orientation', 'kind', 'items', 'columns', 'rows', 'units', 'note') if x in k}
    add('FD' + k['code'][1:], k['name'], 'Food safety', KIND[k['kind']], SUMMARY.get(k['code'], ''), k['period'], c, FOOD_SECTORS)
add('FD20', 'Two-stage cleaning and disinfection', 'Food safety', 'SOP',
    'How to clean and disinfect food contact surfaces and equipment properly.', 'Each time a surface is cleaned',
    {'orientation': 'portrait', 'kind': 'sop', 'purpose': 'Remove dirt and grease, then kill harmful bacteria such as E. coli O157 on food contact surfaces.',
     'ppe': 'Gloves and eye protection when the product label says so.',
     'steps': ['Remove loose food and debris.', 'Clean: wash with hot soapy water or a detergent to remove grease and dirt.', 'Rinse off the detergent with clean water.', 'Disinfect: apply a disinfectant or sanitiser that meets BS EN 1276 or BS EN 13697.', 'Leave it for the contact time on the label (e.g. 30 seconds or 5 minutes).', 'Rinse if the label says to, then air dry or dry with a single-use cloth.', 'Never use the same cloth for raw and ready-to-eat areas. Use colour-coded cloths.']}, FOOD_SECTORS)
add('FD21', 'Allergen information procedure', 'Food safety', 'SOP',
    'How to give customers accurate allergen information and avoid cross-contact, including Natasha\'s Law for prepacked for direct sale food.', 'Review when menus or recipes change',
    {'orientation': 'portrait', 'kind': 'sop', 'purpose': 'Make sure customers with food allergies get accurate information about the 14 allergens and safe food.',
     'steps': ['Keep an up-to-date allergen matrix for every dish, checked against supplier labels.', 'Display a notice telling customers to ask staff about allergens.', 'When a customer tells you about an allergy, check the matrix. Never guess. Ask the manager or chef if unsure.', 'Prepare allergy orders separately with clean equipment, boards and utensils, and wash hands first.', 'Label prepacked for direct sale (PPDS) food with the name, full ingredients and allergens in bold.', 'Re-check the matrix when a recipe or supplier changes, and tell staff.', 'Record staff allergen training on the staff training record.']}, FOOD_SECTORS)

# ---------- SQL ----------
def q(s):
    return 'null' if s is None else "'" + str(s).replace("'", "''") + "'"
out = ['-- Safetybiz starter templates for the Template library (generated by library/build_starter.py). Re-runnable.']
for i, t in enumerate(T):
    secs = 'array[' + ','.join(q(s) for s in t['sectors']) + ']::text[]'
    out.append(f"insert into public.library_templates (code, title, area, kind, sectors, summary, frequency, content, audience, sort) values ({q(t['code'])}, {q(t['title'])}, {q(t['area'])}, {q(t['kind'])}, {secs}, {q(t['summary'])}, {q(t['frequency'])}, $lib${json.dumps(t['content'], ensure_ascii=False)}$lib$::jsonb, {q(t['audience'])}, {i})\n"
               "on conflict (code) where code is not null do update set title = excluded.title, area = excluded.area, kind = excluded.kind, sectors = excluded.sectors, summary = excluded.summary, frequency = excluded.frequency, content = excluded.content, sort = excluded.sort;")
open(os.path.join(ROOT, 'data-023-template-library.sql'), 'w').write('\n'.join(out) + '\n')
print(len(T), 'templates')

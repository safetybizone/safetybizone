"""Safetybiz food safety library: catering depth (restaurants, takeaways, cafes, pubs).

Our own wording. Written for England and Wales. Default limits are a starting point:
Safetybiz's food safety reviewer must confirm them before a plan is issued, and every
value can be changed per plan in the builder.

Run:  python3 food/tools/catering_library.py  -> writes food/library/catering.json
"""
import json, os

M, C, P, A = "Microbiological", "Chemical", "Physical", "Allergen"

# ---------------------------------------------------------------------------------------------
# Process steps. Codes are shared by every flow chart, so a step keeps its number everywhere.
# ---------------------------------------------------------------------------------------------
STEPS = [
  {"code": "1", "name": "Purchase", "ccp": False, "hazards": [
    {"type": f"{M}, {C}, {P}, {A}", "hazard": "Food arrives already contaminated, or contains allergens we do not know about, because the supplier's own controls are poor.",
     "controls": [
       {"control": "Buy only from suppliers on our approved supplier list (registered or approved food businesses with a good hygiene record, or third-party certified).",
        "limit": "No food bought from a supplier that is not on the list.", "target": None,
        "monitoring": "Manager checks each new supplier before first order and reviews the list.", "frequency": "Each new supplier; review every 12 months",
        "corrective": ["Do not use food from an unapproved supplier until it has been checked.", "Return or discard food that cannot be traced to an approved supplier."],
        "record": "Approved supplier list"},
       {"control": "Supplier tells us about ingredient and allergen changes; we keep product specifications or labels for ingredients that contain allergens.",
        "limit": "Allergen information held for every ingredient used.", "target": None,
        "monitoring": "Check labels of new or substituted products on arrival.", "frequency": "Every new or substituted product",
        "corrective": ["Hold the product until its allergen information is checked.", "Update dish allergen information before the dish is served."],
        "record": "Delivery record"}]}]},

  {"code": "2", "name": "Delivery and receipt", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria grow in chilled or frozen food that has warmed up during delivery.",
     "controls": [
       {"control": "Probe one chilled and one frozen item from each delivery and check delivery vehicle conditions.",
        "limit": "Chilled food 8 °C or below. Frozen food -15 °C or below.", "target": "Chilled 5 °C or below. Frozen -18 °C or below.",
        "monitoring": "Probe thermometer between packs (or core if packs can be opened without risk).", "frequency": "Every delivery of chilled or frozen food",
        "corrective": ["Reject chilled food above 8 °C and frozen food above -15 °C, or showing signs of thawing.", "Tell the supplier and record the rejection.", "Review the supplier if it happens again."],
        "record": "Delivery record"}]},
    {"type": f"{M}, {P}, {C}", "hazard": "Damaged or dirty packaging, out-of-date food, or signs of pests let contamination into the kitchen.",
     "controls": [
       {"control": "Visual check of packaging, dates and condition. Put chilled and frozen food away straight after checking.",
        "limit": "Packaging intact and clean, within date, no pest damage.", "target": "Chilled and frozen food put away within 15 minutes of arrival.",
        "monitoring": "Visual check by the person receiving the delivery.", "frequency": "Every delivery",
        "corrective": ["Reject damaged, out-of-date or pest-damaged items.", "Record the rejection and tell the supplier."],
        "record": "Delivery record"}]}]},

  {"code": "3A", "name": "Chilled storage", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria grow in high-risk food if the fridge is too warm.",
     "controls": [
       {"control": "Store high-risk food in fridges working at the right temperature. Do not overload fridges or block air flow.",
        "limit": "Food 8 °C or below.", "target": "Fridge air 5 °C or below.",
        "monitoring": "Read the fridge display or a fridge thermometer; probe a food item if the reading is above 5 °C.", "frequency": "At opening and at closing, every day",
        "corrective": ["Between 5 °C and 8 °C: check the door is shut and the fridge is not overloaded, adjust and recheck after 30 minutes.", "Still above 5 °C: move high-risk food to another fridge at 5 °C or below.", "Food above 8 °C for more than 4 hours, or for an unknown time: throw it away.", "Call the engineer if the fridge cannot hold 5 °C."],
        "record": "Fridge and freezer temperature record"}]},
    {"type": M, "hazard": "Bacteria grow in food kept past its use-by date.",
     "controls": [
       {"control": "Stock rotation (first in, first out) and date labels on everything opened, prepared or decanted.",
        "limit": "No food used after its use-by date or our own shelf-life date.", "target": None,
        "monitoring": "Check dates when putting food away and at the closing check.", "frequency": "Daily",
        "corrective": ["Throw away out-of-date food and record it.", "Retrain staff on date labelling if unlabelled food is found."],
        "record": "Closing checks; Food waste and corrective action log"}]},
    {"type": f"{M}, {A}", "hazard": "Raw food contaminates ready-to-eat food, or allergens spread between foods.",
     "controls": [
       {"control": "Keep raw meat, fish and unwashed vegetables in a separate fridge, or below and away from ready-to-eat food. Cover and label all food.",
        "limit": "No raw food stored above or touching ready-to-eat food. All food covered.", "target": None,
        "monitoring": "Visual check of fridge layout.", "frequency": "At opening and closing",
        "corrective": ["Throw away ready-to-eat food that may have been contaminated.", "Rearrange the fridge and remind staff of the layout."],
        "record": "Opening checks"}]}]},

  {"code": "3B", "name": "Frozen storage", "ccp": False, "hazards": [
    {"type": M, "hazard": "Frozen food thaws and bacteria start to grow.",
     "controls": [
       {"control": "Keep freezers working at the right temperature and defrost them when needed.",
        "limit": "Freezer -15 °C or below.", "target": "-18 °C or below.",
        "monitoring": "Read the freezer display or thermometer.", "frequency": "At opening and at closing, every day",
        "corrective": ["Above -15 °C: check the door and the load, adjust and recheck after 30 minutes.", "Food that has started to thaw: move to a working freezer if still hard frozen; otherwise defrost in the fridge and use within 24 hours, or throw away.", "Call the engineer if the freezer cannot hold -18 °C."],
        "record": "Fridge and freezer temperature record"}]}]},

  {"code": "3C", "name": "Dry goods storage", "ccp": False, "hazards": [
    {"type": f"{M}, {P}, {C}", "hazard": "Pests, damp, chemicals or loose items contaminate dry food.",
     "controls": [
       {"control": "Store dry food off the floor in sealed or lidded containers, away from chemicals, in a clean, dry, pest-proofed store.",
        "limit": "All opened dry food in lidded containers with its best-before date. No pest activity.", "target": None,
        "monitoring": "Visual check of the store.", "frequency": "Daily",
        "corrective": ["Throw away damaged or contaminated food.", "Report pest activity to the manager and the pest contractor straight away."],
        "record": "Opening checks; Pest sighting log"}]}]},

  {"code": "4", "name": "Defrosting", "ccp": False, "hazards": [
    {"type": M, "hazard": "Bacteria grow on the outside while the inside is still frozen, or food is cooked while still frozen in the middle and does not reach a safe temperature.",
     "controls": [
       {"control": "Defrost in the fridge on the bottom shelf in a covered tray, or in a microwave on its defrost setting and cook straight away. Never defrost at room temperature for long periods.",
        "limit": "Food fully defrosted before cooking (no ice crystals; joints flexible). Defrosted food used within 24 hours and never refrozen raw.", "target": None,
        "monitoring": "Label with date and time out of the freezer; check food is fully defrosted before cooking.", "frequency": "Every item defrosted",
        "corrective": ["Not fully defrosted: return to the fridge until it is, or extend cooking and check the core temperature.", "Defrosted food past its 24 hours: throw away."],
        "record": "Date labels; Food waste and corrective action log"}]}]},

  {"code": "5", "name": "Preparation", "ccp": False, "hazards": [
    {"type": M, "hazard": "Bacteria grow in high-risk food left out of the fridge.",
     "controls": [
       {"control": "Prepare high-risk food in small batches and return it to the fridge as soon as possible.",
        "limit": "High-risk food out of the fridge for no more than 90 minutes in total during preparation.", "target": "As short as possible.",
        "monitoring": "Supervision by the chef in charge.", "frequency": "Every service",
        "corrective": ["Food left out longer than 90 minutes: throw away."],
        "record": "Food waste and corrective action log"}]},
    {"type": f"{M}, {A}", "hazard": "Bacteria such as E. coli O157 spread from raw food to ready-to-eat food, or allergens spread between dishes.",
     "controls": [
       {"control": "Separate areas, equipment and colour-coded boards and knives for raw and ready-to-eat food, or time separation with two-stage cleaning in between. Hand washing between tasks. Separate utensils for allergen-free orders.",
        "limit": "No shared equipment or surfaces between raw and ready-to-eat food without cleaning and disinfection in between.", "target": None,
        "monitoring": "Supervision and visual check.", "frequency": "Throughout preparation",
        "corrective": ["Throw away ready-to-eat food that may be contaminated.", "Clean and disinfect the area and equipment.", "Retrain the person involved."],
        "record": "Food waste and corrective action log; Training record"}]},
    {"type": f"{P}, {C}", "hazard": "Glass, packaging, metal, hair, jewellery or cleaning chemicals get into food.",
     "controls": [
       {"control": "Glass and brittle plastic policy, chemical control, equipment kept in good repair, hair covered, no jewellery except a plain band.",
        "limit": "No foreign bodies or chemicals in food.", "target": None,
        "monitoring": "Visual checks; opening and closing checks of equipment condition.", "frequency": "Throughout preparation",
        "corrective": ["Throw away affected food.", "Find the source and repair or remove it.", "Record what happened."],
        "record": "Opening checks; Food waste and corrective action log"}]}]},

  {"code": "6", "name": "Cooking", "ccp": True, "hazards": [
    {"type": M, "hazard": "Harmful bacteria survive because food is not cooked thoroughly.",
     "controls": [
       {"control": "Cook food thoroughly, checking the centre of the thickest part with a clean, disinfected probe.",
        "limit": "Core 75 °C or above, or another time and temperature from the table: 70 °C for 2 minutes, 80 °C for 6 seconds.", "target": "Core 75 °C or above.",
        "monitoring": "Probe the core temperature. Visual checks (juices run clear, steaming hot throughout) for dishes cooked to order where probing is not practical.", "frequency": "Every batch of high-risk food cooked in advance; at least two dishes cooked to order each service",
        "corrective": ["Keep cooking until the limit is reached, then probe again.", "If the limit cannot be reached, do not serve the food and check the equipment."],
        "record": "Cooking, cooling and reheating record"}]}]},

  {"code": "7", "name": "Cooling", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria that survive cooking, or their spores, grow while hot food cools slowly.",
     "controls": [
       {"control": "Cool cooked food quickly: divide into smaller or shallower containers, stir, use a blast chiller or an ice bath, and keep it covered.",
        "limit": "Cooked food cooled and in the fridge (or blast chiller) within 90 minutes of the end of cooking.", "target": "Below 8 °C within 90 minutes when a blast chiller is used.",
        "monitoring": "Record the time cooking ended and the time and temperature when it went into the fridge.", "frequency": "Every batch cooked for later use",
        "corrective": ["Not cooled in time: throw away, or reheat to 75 °C and serve straight away.", "Use smaller batches or a blast chiller in future."],
        "record": "Cooking, cooling and reheating record"}]},
    {"type": f"{M}, {P}", "hazard": "Food is contaminated while it cools.",
     "controls": [
       {"control": "Cool in a clean area away from raw food, covered, not on the floor.",
        "limit": "No contamination.", "target": None,
        "monitoring": "Visual check.", "frequency": "Every batch",
        "corrective": ["Throw away contaminated food."],
        "record": "Food waste and corrective action log"}]}]},

  {"code": "8", "name": "Reheating", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria that grew during storage survive because food is not reheated thoroughly.",
     "controls": [
       {"control": "Reheat food thoroughly, once only.",
        "limit": "Core 75 °C or above (or 70 °C for 2 minutes).", "target": "Steaming hot throughout and 75 °C or above.",
        "monitoring": "Probe the core temperature.", "frequency": "Every batch reheated",
        "corrective": ["Keep reheating until the limit is reached.", "Food that has already been reheated once: throw away, never reheat again."],
        "record": "Cooking, cooling and reheating record"}]}]},

  {"code": "9", "name": "Hot holding", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria grow in hot food that is kept below 63 °C.",
     "controls": [
       {"control": "Keep hot food in preheated equipment (bain-marie, hot cupboard, soup kettle). Put food in hot; never use hot holding to heat food up.",
        "limit": "Food 63 °C or above. Food may fall below 63 °C once, for no more than 2 hours.", "target": "Food 70 °C or above.",
        "monitoring": "Probe the food.", "frequency": "When food goes in, then every 2 hours",
        "corrective": ["Below 63 °C for less than 2 hours: reheat to 75 °C (if not already reheated) and return to hot holding, or serve straight away.", "Below 63 °C for 2 hours or longer, or for an unknown time: throw away.", "Check and adjust the equipment."],
        "record": "Hot holding record"}]},
    {"type": f"{P}, {C}, {M}", "hazard": "Food on display is contaminated by customers, staff or the surroundings.",
     "controls": [
       {"control": "Sneeze screens or covers, clean serving utensils, glass and chemical policies.",
        "limit": "No contamination.", "target": None,
        "monitoring": "Visual check.", "frequency": "During service",
        "corrective": ["Throw away contaminated food."],
        "record": "Food waste and corrective action log"}]}]},

  {"code": "10", "name": "Chilled display and service", "ccp": True, "hazards": [
    {"type": M, "hazard": "Bacteria grow in high-risk food on display.",
     "controls": [
       {"control": "Display high-risk cold food in chilled display equipment, or use the 4-hour rule for food out of temperature control.",
        "limit": "Food 8 °C or below. Food above 8 °C on display once, for no more than 4 hours, then thrown away (or chilled and never displayed again).", "target": "5 °C or below.",
        "monitoring": "Probe one item in each display; write the time on food displayed under the 4-hour rule.", "frequency": "When food goes on display, then every 4 hours",
        "corrective": ["Food above 8 °C: move to a fridge at 5 °C or below, or start the 4-hour clock if not already used.", "Over 4 hours above 8 °C: throw away.", "Check and adjust the display unit; do not use it until it holds 8 °C or below."],
        "record": "Chilled display record"}]}]},

  {"code": "11", "name": "Ambient display", "ccp": False, "hazards": [
    {"type": M, "hazard": "Bacteria grow in high-risk food kept at room temperature.",
     "controls": [
       {"control": "Only display high-risk food at room temperature for a limited time, labelled with the time it went out.",
        "limit": "No more than 4 hours at room temperature, then thrown away.", "target": None,
        "monitoring": "Time label on each batch.", "frequency": "Each batch",
        "corrective": ["Throw away food that has been out more than 4 hours or has no time label."],
        "record": "Chilled display record (4-hour rule section)"}]}]},

  {"code": "12", "name": "Serving", "ccp": False, "hazards": [
    {"type": f"{M}, {P}, {A}", "hazard": "Food is contaminated during serving, or a customer with an allergy is given the wrong food.",
     "controls": [
       {"control": "Clean utensils and plates, hands washed, food served promptly. Allergen requests written on the order and checked by the chef and the server.",
        "limit": "Every allergen request confirmed by the chef before the dish leaves the kitchen.", "target": None,
        "monitoring": "Supervision by the manager on duty.", "frequency": "Every service",
        "corrective": ["Remake any dish that may contain the allergen.", "Record and investigate any mistake."],
        "record": "Food waste and corrective action log"}]}]},

  {"code": "13", "name": "Delivery to the customer", "ccp": False, "hazards": [
    {"type": M, "hazard": "Bacteria grow in food that cools down or warms up on the way to the customer.",
     "controls": [
       {"control": "Pack hot and cold food separately in insulated bags; deliver promptly; drivers keep bags clean.",
        "limit": "Delivered within 60 minutes of leaving the kitchen.", "target": "Within 30 minutes.",
        "monitoring": "Order time and dispatch time on the ticket.", "frequency": "Spot check each week",
        "corrective": ["Review delivery area or driver numbers if times are exceeded.", "Clean or replace dirty delivery bags."],
        "record": "Opening checks (delivery bags); 4-weekly review"}]}]},
]

# ---------------------------------------------------------------------------------------------
# Standard catering flows. Each is a list of edges (from, to); the chart is drawn from them.
# ---------------------------------------------------------------------------------------------
STORE = [("1", "2"), ("2", "3A"), ("2", "3B"), ("2", "3C"), ("3B", "4"), ("4", "5"), ("3A", "5"), ("3C", "5")]
FLOWS = [
  {"code": "F1", "name": "Food received, stored, prepared and served cold (no cooking)",
   "examples": "Salads, sandwiches, desserts bought in ready to eat, cold drinks garnishes",
   "edges": STORE + [("5", "10"), ("5", "11"), ("10", "12"), ("11", "12")]},
  {"code": "F2", "name": "Food cooked to order and served straight away",
   "examples": "Grills, fried dishes, eggs, pasta, stir-fries",
   "edges": STORE + [("5", "6"), ("6", "12"), ("12", "13")]},
  {"code": "F3", "name": "Food cooked, cooled and served cold",
   "examples": "Cooked meats, rice salads, cheesecakes, set desserts",
   "edges": STORE + [("5", "6"), ("6", "7"), ("7", "3A*"), ("3A*", "10"), ("10", "12")]},
  {"code": "F4", "name": "Food cooked, cooled, stored and reheated",
   "examples": "Curries, sauces, soups, stews and gravies made in advance",
   "edges": STORE + [("5", "6"), ("6", "7"), ("7", "3A*"), ("3A*", "8"), ("8", "9"), ("8", "12"), ("9", "12"), ("12", "13")]},
  {"code": "F5", "name": "Food cooked (or reheated) and held hot until served",
   "examples": "Carvery, buffet, takeaway counter dishes, rice held hot",
   "edges": STORE + [("5", "6"), ("6", "9"), ("9", "12"), ("12", "13")]},
]

# ---------------------------------------------------------------------------------------------
# Prerequisite policies (catering depth). Each: purpose, responsibility, frequency, procedure, records.
# ---------------------------------------------------------------------------------------------
POLICIES = [
  ("Premises and equipment",
   "Keep the premises and equipment in a condition that lets food be prepared safely.",
   "Manager", "Daily checks; repairs as needed",
   ["Food rooms, surfaces and equipment are easy to clean, in good repair and kept clean.",
    "Enough space, lighting, ventilation and drainage for the work done.",
    "Separate wash-hand basin with hot and cold (or mixed) water, soap and paper towels in each food room, used for hands only.",
    "Food-washing and equipment-washing sinks are kept separate from the wash-hand basin.",
    "Chemicals are stored away from food.",
    "Damage is reported to the manager and repaired promptly; damaged equipment is taken out of use."],
   ["Opening checks", "Closing checks"]),
  ("Cross-contamination and E. coli O157",
   "Stop harmful bacteria such as E. coli O157 spreading from raw food to ready-to-eat food.",
   "Head chef", "At all times",
   ["Raw meat, poultry, fish, eggs and unwashed vegetables are treated as contaminated.",
    "Separate areas, equipment and staff for raw and ready-to-eat food wherever possible. Where space does not allow, time separation is used and recorded in the table below, with two-stage cleaning and disinfection between raw and ready-to-eat work.",
    "Colour-coded boards and knives: red raw meat, blue raw fish, yellow cooked meat, green salad and fruit, brown vegetables, white bakery and dairy (adjust to match the kitchen).",
    "Complex equipment that is hard to clean (vacuum packers, slicers, mincers) is used for either raw or ready-to-eat food, never both, and is labelled.",
    "Raw food is stored below or away from ready-to-eat food.",
    "Hands are washed after handling raw food and before handling ready-to-eat food.",
    "Disposable cloths or colour-coded cloths for raw and ready-to-eat areas."],
   ["Time separation table (in this plan)", "Cleaning schedule"]),
  ("Cleaning and disinfection",
   "Remove dirt and kill bacteria on food-contact surfaces, equipment and hand-contact points.",
   "Head chef; all staff", "As set out in the cleaning schedule",
   ["Two-stage cleaning: clean to remove dirt and grease, then disinfect with a disinfectant that meets BS EN 1276 or BS EN 13697, leaving it for the contact time on the label.",
    "Clean as you go; full cleaning set out in a cleaning schedule (what, how, how often, who).",
    "Hand-contact points (taps, handles, switches) disinfected at least daily.",
    "Dishwashers used where available; final rinse hot enough to disinfect.",
    "Chemicals used as the label says and stored in their original, labelled containers."],
   ["Cleaning schedule", "Closing checks"]),
  ("Personal hygiene",
   "Stop food handlers contaminating food.",
   "All food handlers; manager supervises", "At all times",
   ["Hands washed before starting work, after breaks, after the toilet, after handling raw food, waste or chemicals, after touching face or hair, and before putting on gloves.",
    "Clean protective clothing worn only at work; hair tied back and covered.",
    "No jewellery except a plain band; no nail varnish or false nails; cuts covered with a blue waterproof dressing.",
    "No eating, drinking, smoking or vaping in food rooms.",
    "Personal belongings and phones kept out of food rooms."],
   ["Training record"]),
  ("Fitness to work and exclusion",
   "Stop people who may carry food poisoning bacteria or viruses from handling food.",
   "Manager", "Before starting work; after any illness",
   ["New staff complete a health questionnaire before handling food.",
    "Staff tell the manager before their shift if they have diarrhoea or vomiting, or someone at home has.",
    "Anyone with diarrhoea or vomiting stays off work until 48 hours after symptoms stop.",
    "Staff with infected cuts, boils or eye or ear discharge do not handle open food until treated.",
    "Staff complete a return-to-work form after illness; the manager seeks advice from the local environmental health service if food poisoning is confirmed."],
   ["Fitness to work and return to work form"]),
  ("Training and supervision",
   "Make sure everyone who handles food knows how to do it safely.",
   "Manager", "On induction; refresher at least every 3 years",
   ["Induction covers this plan, personal hygiene, cross-contamination, allergens and the checks each person does.",
    "Food handlers hold at least a Level 2 food hygiene qualification, or equivalent, within an agreed time of starting.",
    "Supervisors and chefs who run this plan are trained in HACCP (Level 3 or equivalent recommended).",
    "Chefs sign the HACCP training confirmation sheet to show they have been taken through this plan.",
    "Training records are kept for each person."],
   ["Training record", "HACCP training confirmation sheet"]),
  ("Allergen control",
   "Protect customers with food allergies and meet the law on allergen information.",
   "Head chef; manager on duty", "At all times",
   ["We know which of the 14 allergens are in each dish, from recipes and ingredient labels, and keep that information up to date.",
    "Allergen information is available to customers in writing or verbally, and staff ask customers about allergies.",
    "Allergen requests are written on the order and confirmed by the chef before the dish goes out.",
    "Separate, clean equipment and surfaces are used for allergen-free orders; hands washed first.",
    "Ingredient or supplier changes are checked for allergens before use and staff are told.",
    "If a customer has a reaction: call 999, do not move them unless needed, keep the food and packaging, and record what happened.",
    "(The full dish allergen matrix is outside this plan.)"],
   ["Food waste and corrective action log", "Training record"]),
  ("Suppliers and traceability",
   "Buy safe food and be able to trace where it came from.",
   "Manager", "Each new supplier; review yearly",
   ["Food is bought only from approved suppliers (see the approved supplier list).",
    "Records of purchases (invoices or delivery notes) are kept so food can be traced one step back.",
    "Products of animal origin come from approved establishments (oval health mark) where required."],
   ["Approved supplier list", "Delivery record"]),
  ("Stock rotation and date labelling",
   "Make sure food is used while it is safe.",
   "All kitchen staff", "Daily",
   ["First in, first out.",
    "Never use food after its use-by date.",
    "Food prepared, cooked, opened or decanted on site is labelled with what it is, the date made and the date to use by.",
    "Our own shelf lives (unless the manufacturer says shorter): see the shelf-life table in this plan."],
   ["Closing checks"]),
  ("Temperature control and equipment",
   "Keep the cold chain and hot chain under control.",
   "Head chef", "As set out in the CCPs",
   ["Fridges, freezers, hot-holding and display units are suitable for the volume of food and serviced regularly.",
    "Fridges and freezers are not overloaded; air flow is not blocked; freezers are defrosted as needed.",
    "Temperatures are checked and recorded as set out in the CCP table."],
   ["Fridge and freezer temperature record", "Hot holding record", "Chilled display record"]),
  ("Probe thermometer care and calibration",
   "Make sure temperature readings can be trusted.",
   "Head chef", "Monthly, and if dropped or in doubt",
   ["Probes are cleaned and disinfected before and after each use with a probe wipe.",
    "Each probe is checked in iced water (reading between -1 °C and +1 °C) and in boiling water (between 99 °C and 101 °C).",
    "A probe outside these readings is replaced or recalibrated, and readings taken since the last good check are reviewed."],
   ["Probe calibration record"]),
  ("Equipment breakdown",
   "Keep food safe if a fridge, freezer or hot cabinet fails.",
   "Manager on duty", "When it happens",
   ["Move food to working equipment straight away.",
    "Decide what to do with the food using the corrective actions in the CCP table; if in doubt, throw it out.",
    "Take the equipment out of use and call the engineer.",
    "Record what happened and what was done with the food."],
   ["Food waste and corrective action log"]),
  ("Pest control",
   "Keep pests out of the premises and food.",
   "Manager", "Daily checks; contractor visits as agreed",
   ["The premises are proofed: doors close properly, gaps sealed, fly screens on opening windows.",
    "Staff check for signs of pests (droppings, gnawing, insects, damaged packaging) at opening.",
    "A pest control contractor visits regularly and their recommendations are acted on and signed off.",
    "Any sign of pests is reported to the manager straight away; the contractor is called; affected food is thrown away and surfaces cleaned and disinfected.",
    "Electric fly killers are kept working and serviced."],
   ["Opening checks", "Pest sighting log", "Contractor reports (Compliance centre)"]),
  ("Waste",
   "Stop waste attracting pests or contaminating food.",
   "All staff", "Daily",
   ["Kitchen bins have lids and liners and are emptied when full and at the end of the day.",
    "External bins are lidded and kept away from doors; the bin area is kept clean.",
    "Waste is collected by a licensed waste carrier; waste transfer notes are kept.",
    "Used cooking oil is collected by a licensed collector."],
   ["Closing checks"]),
  ("Water and ice",
   "Make sure water and ice used in food are safe to drink.",
   "Manager", "Ongoing",
   ["Only mains drinking water is used for food, drinks and ice.",
    "Ice machines are cleaned and disinfected as the maker recommends and scoops are stored outside the ice.",
    "A private water supply, if used, is tested and meets the Private Water Supplies Regulations."],
   ["Cleaning schedule"]),
  ("Glass, brittle plastic and foreign bodies",
   "Stop physical contamination of food.",
   "All staff", "At all times",
   ["No glass in food preparation areas except where it cannot be avoided; glass jars stored low and in trays.",
    "Light fittings in food rooms are shielded.",
    "If glass breaks near food: stop work, throw away exposed food, clean the area and check it before restarting.",
    "Staples, packaging, wooden items and loose parts are kept away from open food; equipment is kept in good repair."],
   ["Food waste and corrective action log"]),
  ("Chemical control",
   "Stop chemical contamination of food.",
   "Manager", "At all times",
   ["Only approved cleaning chemicals are used, with safety data sheets held.",
    "Chemicals are kept in labelled containers, stored away from food, and never decanted into food containers.",
    "Food is covered or removed while cleaning or pest treatment is carried out."],
   ["COSHH assessments (Health and safety section)"]),
  ("Eggs",
   "Control salmonella from eggs.",
   "Head chef", "At all times",
   ["Shell eggs are British Lion marked or from an equivalent scheme.",
    "Eggs are stored in the fridge, away from ready-to-eat food, and used by their best-before date.",
    "Pasteurised egg is used for dishes that are not cooked thoroughly when serving vulnerable people.",
    "Hands are washed after handling shell eggs; cracked eggs are not used."],
   []),
  ("Washing fruit and vegetables",
   "Remove soil, bacteria and pests from produce eaten raw.",
   "Kitchen staff", "Each batch",
   ["Produce to be eaten raw is washed thoroughly in a clean sink used only for food washing (or cleaned and disinfected first).",
    "Soiled vegetables are prepared separately from ready-to-eat salad and fruit.",
    "Bought-in ready-to-eat salad is used as labelled."],
   []),
  ("Laundry and protective clothing",
   "Stop clothing and cloths spreading bacteria.",
   "Manager", "Daily",
   ["Clean protective clothing is worn each shift and not worn outside.",
    "Clothing and reusable cloths are washed on a hot wash of at least 60 °C."],
   []),
  ("Customer complaints and suspected food poisoning",
   "Deal properly with complaints about food and allegations of illness.",
   "Manager", "When it happens",
   ["Record the complaint, the customer's details, what they ate and when.",
    "Keep any remaining food and packaging, labelled and in the fridge or freezer.",
    "Do not admit liability; tell Safetybiz. For alleged food poisoning, tell the local environmental health service if asked or if several people are affected.",
    "Review the relevant controls and record what was found."],
   ["Food waste and corrective action log"]),
  ("Food withdrawal and recall",
   "Remove unsafe food quickly if a supplier or the Food Standards Agency issues a withdrawal or recall.",
   "Manager", "When notified",
   ["The manager checks Food Standards Agency alerts and supplier notices.",
    "Affected stock is found, separated, labelled \"do not use\" and returned or thrown away as instructed.",
    "Record the action taken."],
   ["Food waste and corrective action log"]),
  ("Document control and review",
   "Keep this plan up to date and show it is working.",
   "Safetybiz and the organisation administrator", "Every 4 weeks (records) and at least yearly (plan)",
   ["The manager reviews records every 4 weeks using the 4-weekly review form.",
    "Safetybiz reviews the plan at least once a year and whenever the menu, processes, equipment, suppliers or key staff change, or after an incident or an inspection.",
    "Each change is issued as a new version with the reason for change; the organisation administrator signs off each version.",
    "Completed records are kept for at least 12 months (longer if a product's shelf life is longer)."],
   ["4-weekly review", "Version history (in the portal)"]),
]

SHELF_LIFE = [
  ("Food cooked and cooled on site", "Day of cooking + 2 days"),
  ("Cold food prepared on site (salads, fillings, sauces)", "Day of preparation + 2 days"),
  ("Food defrosted in the fridge", "Use within 24 hours of fully defrosting"),
  ("Food frozen on site", "Frozen before its use-by date; use within 3 months"),
  ("Opened chilled products (bought in)", "As the label says once opened, never beyond the use-by date"),
  ("Opened or decanted dry goods", "Best-before date transferred to the new container"),
]

COLOURS = [("Red", "Raw meat and poultry"), ("Blue", "Raw fish"), ("Yellow", "Cooked meat"), ("Green", "Salad and fruit"), ("Brown", "Vegetables (unwashed)"), ("White", "Bakery and dairy")]

# ---------------------------------------------------------------------------------------------
# Checklist templates. columns: list of headings; rows: number of blank rows; period text.
# ---------------------------------------------------------------------------------------------
CHECKLISTS = [
  {"code": "C01", "name": "Opening checks", "period": "Daily (one sheet per week)", "orientation": "landscape",
   "kind": "tick", "items": ["Fridges at 5 °C or below (record on temperature sheet)", "Freezers at -18 °C or below", "Hot water at wash-hand basins; soap and paper towels", "Food rooms and equipment clean", "No signs of pests", "Probe thermometer working and wipes available", "Staff fit for work and in clean uniform", "Raw and ready-to-eat food stored separately; everything covered and labelled", "Chemicals stored away from food", "Delivery bags clean (if delivering)"],
   "days": True},
  {"code": "C02", "name": "Closing checks", "period": "Daily (one sheet per week)", "orientation": "landscape",
   "kind": "tick", "items": ["Food covered, labelled and put away", "Out-of-date food thrown away", "High-risk food not left out", "Surfaces, equipment and floors cleaned", "Bins emptied", "Fridges and freezers working (record temperature)", "Dishwasher emptied and cleaned", "Doors and windows secure (pest proofing)"],
   "days": True},
  {"code": "C03", "name": "Delivery record", "period": "Every delivery", "orientation": "landscape",
   "kind": "table", "columns": ["Date", "Supplier", "Chilled item (°C) ≤ 8", "Frozen item (°C) ≤ -15", "Packaging and dates OK (Y/N)", "Accepted / rejected", "Action taken", "Initials"], "rows": 18},
  {"code": "C04", "name": "Fridge and freezer temperature record", "period": "Twice daily (one sheet per week)", "orientation": "landscape",
   "kind": "units", "units": 6, "note": "Fridges: target 5 °C or below, critical limit 8 °C. Freezers: target -18 °C or below, critical limit -15 °C. Record AM and PM. If out of range, follow the corrective actions and write them below."},
  {"code": "C05", "name": "Cooking, cooling and reheating record", "period": "Every batch cooked in advance; two dishes cooked to order each service", "orientation": "landscape",
   "kind": "table", "columns": ["Date", "Food", "Cooked: core °C (≥ 75)", "Time cooking ended", "Time into fridge", "Minutes to fridge (≤ 90)", "Temp into fridge (°C)", "Reheated: core °C (≥ 75)", "Action taken", "Initials"], "rows": 16},
  {"code": "C06", "name": "Hot holding record", "period": "When food goes in, then every 2 hours", "orientation": "landscape",
   "kind": "table", "columns": ["Date", "Food", "Time in", "Temp °C (≥ 63)", "Time", "Temp °C", "Time", "Temp °C", "Action taken", "Initials"], "rows": 16},
  {"code": "C07", "name": "Chilled display record (with 4-hour rule)", "period": "When food goes on display, then every 4 hours", "orientation": "landscape",
   "kind": "table", "columns": ["Date", "Display unit / food", "Time", "Temp °C (≤ 8)", "Time", "Temp °C", "4-hour rule: time out", "Thrown away at", "Initials"], "rows": 16},
  {"code": "C08", "name": "Probe calibration record", "period": "Monthly", "orientation": "portrait",
   "kind": "table", "columns": ["Date", "Probe", "Iced water (°C) -1 to +1", "Boiling water (°C) 99 to 101", "Pass / fail", "Action taken", "Initials"], "rows": 14},
  {"code": "C09", "name": "Cleaning schedule", "period": "Weekly", "orientation": "landscape",
   "kind": "schedule", "columns": ["Item or area", "How (method and chemical)", "How often", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "rows": 16},
  {"code": "C10", "name": "4-weekly review", "period": "Every 4 weeks", "orientation": "portrait",
   "kind": "questions", "items": ["Have all checks been done and recorded?", "Have any limits been missed? What was done?", "Has the same problem happened more than once?", "Any new dishes, suppliers, equipment or processes?", "Any new staff? Are they trained?", "Any complaints, pest sightings or equipment faults?", "Any visit from the environmental health officer? Actions?", "Does Safetybiz need to update the plan?"]},
  {"code": "C11", "name": "Staff training record", "period": "Ongoing", "orientation": "landscape",
   "kind": "table", "columns": ["Name", "Job title", "Start date", "Induction date", "Food hygiene level", "Date achieved", "Refresher due", "Allergen training date", "Manager's initials"], "rows": 16},
  {"code": "C12", "name": "Fitness to work and return to work form", "period": "New starters and after illness", "orientation": "portrait",
   "kind": "questions", "items": ["Name and job title", "In the last 7 days, have you had diarrhoea or vomiting?", "Has anyone you live with had diarrhoea or vomiting?", "Do you have any infected cuts, boils, or eye or ear discharge?", "Date your symptoms stopped (must be at least 48 hours ago)", "Fit to handle food? (manager to decide)", "Employee signature and date", "Manager signature and date"]},
  {"code": "C13", "name": "Pest sighting log", "period": "When seen", "orientation": "portrait",
   "kind": "table", "columns": ["Date", "Where", "What was seen", "Action taken", "Contractor called (Y/N)", "Initials"], "rows": 16},
  {"code": "C14", "name": "Approved supplier list", "period": "Review yearly", "orientation": "landscape",
   "kind": "table", "columns": ["Supplier", "What they supply", "Contact", "How approved (certificate, rating, visit)", "Date approved", "Next review", "Approved by"], "rows": 14},
  {"code": "C15", "name": "Food waste and corrective action log", "period": "When it happens", "orientation": "landscape",
   "kind": "table", "columns": ["Date and time", "What went wrong", "Food affected", "What was done with the food", "What was done to stop it happening again", "Initials", "Manager check"], "rows": 14},
  {"code": "C16", "name": "HACCP training confirmation for chefs", "period": "When trained and at each new version", "orientation": "portrait",
   "kind": "table", "columns": ["Name", "Position", "Plan version", "Date", "Signature"], "rows": 16},
]

LAWS = [
  "Food Safety Act 1990",
  "Regulation (EC) No 852/2004 on the hygiene of foodstuffs, as retained in UK law (Article 5: procedures based on HACCP principles)",
  "Regulation (EC) No 178/2002, general food law, as retained in UK law (traceability and withdrawal)",
  "The Food Safety and Hygiene (England) Regulations 2013 / The Food Hygiene (Wales) Regulations 2006",
  "The Food Information Regulations 2014 and Regulation (EU) No 1169/2011 as retained (allergen information)",
  "Food Standards Agency: E. coli O157 control of cross-contamination guidance",
  "Industry Guide to Good Hygiene Practice: Catering",
]

TERMS = [
  ("Hazard", "Anything in food that could harm the person eating it: microbiological (bacteria, viruses), chemical (cleaning products), physical (glass, metal) or allergen."),
  ("Step", "A stage in handling food, from buying it to serving it, for example chilled storage."),
  ("Control measure", "What we do to prevent a hazard, remove it, or reduce it to a safe level."),
  ("Critical control point (CCP)", "A step where control is essential, because a hazard will not be removed later."),
  ("Critical limit", "The value that separates safe from unsafe at a CCP, for example 8 °C for chilled food."),
  ("Target", "The value we aim for, set inside the critical limit so problems are caught early."),
  ("Monitoring", "The planned checks that show whether a CCP is under control."),
  ("Corrective action", "What we do when monitoring shows a critical limit has been missed: deal with the food and fix the cause."),
  ("Verification", "Checks, other than monitoring, that show the plan is being followed and works: reviews, audits, probe calibration."),
  ("Prerequisites", "The good hygiene practices that support the plan, such as cleaning, pest control and training."),
  ("High-risk food", "Ready-to-eat food that supports the growth of bacteria and is not cooked again, such as cooked meat, rice, dairy desserts and prepared salads."),
]

CCP_QUESTIONS = [
  "Q1. Is there a control measure for this hazard at this step? (If no: is control needed here for safety? If yes, change the process.)",
  "Q2. Is this step designed to remove the hazard or reduce it to a safe level? (If yes: CCP.)",
  "Q3. Could the hazard increase to an unsafe level at this step? (If no: not a CCP.)",
  "Q4. Will a later step remove the hazard or reduce it to a safe level? (If yes: not a CCP. If no: CCP.)",
]

def build():
    return {"depth": "catering", "version": "draft-1", "nations": ["England", "Wales"],
            "laws": LAWS, "terms": TERMS, "ccp_questions": CCP_QUESTIONS,
            "steps": STEPS, "flows": FLOWS,
            "policies": [dict(zip(["title", "purpose", "responsibility", "frequency", "procedure", "records"], p)) for p in POLICIES],
            "shelf_life": SHELF_LIFE, "colours": COLOURS, "checklists": CHECKLISTS}

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "library", "catering.json")
    with open(out, "w") as f:
        json.dump(build(), f, indent=1, ensure_ascii=False)
    print("wrote", os.path.normpath(out))

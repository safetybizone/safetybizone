"""Kiosk desserts template (chocolate-dipped fruit, cheesecake, chilled desserts sold from a kiosk or stall).
Built from the catering library (shared steps, policies, checklists) plus kiosk-only steps. Our own wording.
Writes food/library/kiosk_desserts.json."""
import json, os, copy
ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
cat = json.load(open(os.path.join(ROOT, "food", "library", "catering.json")))
by = {s["code"]: s for s in cat["steps"]}

def ctl(control, limit, target, monitoring, frequency, corrective, record):
    return dict(control=control, limit=limit, target=target, monitoring=monitoring, frequency=frequency, corrective=corrective, record=record)

KIOSK_STEPS = [
    {"code": "K1", "name": "Wash, hull and dry fruit", "ccp": False, "hazards": [
        {"type": "Microbiological, Physical", "hazard": "Soil, bacteria or viruses on fresh strawberries and other fruit are eaten because the fruit is not washed, or are spread by hands.", "controls": [
            ctl("Wash fruit under cold running drinking water in a bowl or sink used only for food, then dry on clean paper towel. Wash hands before handling washed fruit.",
                "All fresh fruit washed before dipping or serving. Mouldy, bruised or damaged fruit removed.",
                "Wash no more than needed for the next session.",
                "Visual check by the person preparing.", "Every batch",
                ["Fruit not washed: wash it before use or throw it away.", "Mouldy or damaged fruit: throw away and check the rest of the punnet.", "Retrain the person if washing was missed."],
                "Opening checks")]},
        {"type": "Physical", "hazard": "Stalks, leaves, punnet pieces or insects end up in the product.", "controls": [
            ctl("Remove leaves and stalks unless served on purpose, and check each fruit as it is dried.", "No foreign matter on finished fruit.", "", "Visual check", "Every batch",
                ["Remove the foreign matter; if a batch is affected, throw it away."], "")]}]},
    {"code": "K2", "name": "Melt chocolate", "ccp": False, "hazards": [
        {"type": "Physical, Chemical", "hazard": "Packaging, foil or pieces of broken equipment fall into the chocolate, or cleaning chemical residue is left in the melter.", "controls": [
            ctl("Open chocolate away from the melter, use a clean and dry melter or bowl, and keep chemicals away from the dipping area.",
                "Melter clean, dry and intact before use. No packaging in the chocolate.", "",
                "Visual check of the melter before filling.", "Each time the melter is filled",
                ["Contaminated chocolate: throw it away.", "Damaged melter or bowl: stop using it and replace."], "Opening checks")]},
        {"type": "Microbiological", "hazard": "Chocolate kept melted all day picks up crumbs and fruit juice and is topped up endlessly, so it is never refreshed.", "controls": [
            ctl("Keep melted chocolate covered when not dipping and empty and clean the melter at the end of each day.",
                "Melter emptied and cleaned at the end of every trading day.", "Melt only what you need for the session.",
                "Closing checks", "Daily",
                ["If the melter was not cleaned: empty and clean it before use."], "Closing checks")]}]},
    {"code": "K3", "name": "Dip, decorate and set", "ccp": False, "hazards": [
        {"type": "Microbiological", "hazard": "Bacteria or viruses are passed from hands to ready-to-eat dipped fruit.", "controls": [
            ctl("Wash hands before dipping. Hold fruit by the stalk or with a skewer or clean disposable gloves.",
                "No bare-hand contact with the dipped part of the fruit.", "",
                "Supervision", "Every session",
                ["Retrain the person.", "If hygiene was poor, throw away the batch."], "Staff training record")]},
        {"type": "Microbiological", "hazard": "Dipped fruit left warm for too long while setting lets bacteria grow and mould start.", "controls": [
            ctl("Set dipped fruit in the fridge or on a cool tray, then put it on chilled display.",
                "Dipped fruit into chilled display or the fridge within 30 minutes of dipping.", "",
                "Time check", "Every batch",
                ["Fruit left out longer than 4 hours in total: throw away."], "Chilled display record")]}]},
    {"code": "K4", "name": "Portion cheesecake and chilled desserts", "ccp": False, "hazards": [
        {"type": "Microbiological", "hazard": "Bacteria such as Listeria grow when a cheesecake is kept too long after it is opened or defrosted.", "controls": [
            ctl("Label every cheesecake with the date it was opened or defrosted and the date to use it by, following the maker's instructions.",
                "Used within the maker's time once opened or defrosted (if none is given, within 2 days, the day of opening plus 2).", "",
                "Date labels checked at opening.", "Daily",
                ["Out of date or no label: throw it away.", "Record on the waste log."], "Food waste and corrective action log")]},
        {"type": "Microbiological, Physical", "hazard": "A dirty knife or server spreads bacteria or crumbs between products.", "controls": [
            ctl("Use a clean knife and server; clean them between products and at least every 4 hours.",
                "Clean knife for each product.", "", "Supervision", "Every session",
                ["Replace the knife; clean and disinfect it before reuse."], "Cleaning schedule")]}]},
]

STEPS = [copy.deepcopy(by[c]) for c in ["1", "2", "3A", "3B", "3C", "4"]] + KIOSK_STEPS + [copy.deepcopy(by[c]) for c in ["10", "11", "12"]]
# Kiosk wording on shared steps
for s in STEPS:
    if s["code"] == "11":
        s["name"] = "Ambient display (chocolate and wrapped products)"
STORE = [["1", "2"], ["2", "3A"], ["2", "3B"], ["2", "3C"], ["3B", "4"]]
FLOWS = [
    {"code": "F1", "name": "Chocolate-dipped strawberries and fruit", "examples": "Strawberries in milk, white or dark chocolate, fruit cups with chocolate",
     "edges": [["1", "2"], ["2", "3A"], ["2", "3C"], ["3A", "K1"], ["3C", "K2"], ["K1", "K3"], ["K2", "K3"], ["K3", "10"], ["10", "12"]]},
    {"code": "F2", "name": "Cheesecake and chilled desserts bought in", "examples": "Whole cheesecakes delivered chilled or frozen, portioned at the kiosk",
     "edges": STORE + [["3A", "K4"], ["4", "K4"], ["K4", "10"], ["10", "12"]]},
    {"code": "F3", "name": "Wrapped and ambient products", "examples": "Boxed chocolates, bars, bottled drinks",
     "edges": [["1", "2"], ["2", "3C"], ["3C", "11"], ["11", "12"]]},
]
KIOSK_POLICY = {
    "title": "Kiosk set-up: water, handwashing and waste water",
    "purpose": "A kiosk has limited water and space, so handwashing and cleaning still have to work all day.",
    "responsibility": "Kiosk manager",
    "frequency": "Every trading day",
    "procedure": [
        "A wash-hand basin with hot and cold (or mixed) running water, soap and paper towels is set up before food is handled, separate from where fruit and equipment are washed.",
        "Fresh water comes from a drinking-water supply in clean, food-grade containers used only for water. Containers are cleaned and refilled at least daily.",
        "Waste water is collected in a separate, labelled container and emptied into a foul drain, never onto the ground or into a surface drain.",
        "If water runs out, food handling stops until it is restored.",
        "Food, packaging and equipment are kept off the floor and covered when the kiosk is closed."],
    "records": ["Opening checks", "Closing checks"]}
drop_pol = {"Eggs", "Laundry and protective clothing"}
POLICIES = [p for p in cat["policies"] if p["title"] not in drop_pol]
POLICIES.insert(1, KIOSK_POLICY)
drop_ck = {"C05", "C06", "C16"}
CHECKLISTS = [copy.deepcopy(c) for c in cat["checklists"] if c["code"] not in drop_ck]
for c in CHECKLISTS:
    if c["code"] == "C01":
        c["items"] = ["Fridges and display at 5 °C or below (record on temperature sheet)", "Freezer at -18 °C or below (if used)",
                      "Wash-hand basin set up: hot water, soap, paper towels", "Fresh water containers clean and full; waste water container empty",
                      "Kiosk, counter, melter and equipment clean", "No signs of pests", "Probe thermometer working and wipes available",
                      "Staff fit for work and in clean clothing", "Fruit and desserts in date, covered and labelled", "Chemicals stored away from food"]
    if c["code"] == "C02":
        c["items"] = ["Melter emptied, cleaned and dried", "Dipped fruit not sold today thrown away (or labelled and chilled if within its time)",
                      "Opened cheesecakes labelled and back in the fridge", "Counter, knives and boards cleaned and disinfected",
                      "Waste water emptied to a foul drain", "Rubbish removed", "Food covered and off the floor", "Fridges still running and doors closed"]
SHELF = [["Chocolate-dipped fresh strawberries", "Day of dipping only, kept chilled"],
         ["Cheesecake, opened or portioned", "As the maker says; if not stated, day of opening + 2 days, chilled"],
         ["Cheesecake defrosted from frozen", "As the maker says; never refreeze"],
         ["Washed fruit not yet dipped", "Same day, chilled"]]

lib = dict(cat)
lib.update(depth="catering", version=1, steps=STEPS, flows=FLOWS, policies=POLICIES, checklists=CHECKLISTS, shelf_life=SHELF,
           colours=[c for c in cat["colours"] if c[0] in ("Green", "White")])
out = os.path.join(ROOT, "food", "library", "kiosk_desserts.json")
json.dump(lib, open(out, "w"), ensure_ascii=False, indent=1)
print("wrote", out, len(STEPS), "steps", len(FLOWS), "flows", len(POLICIES), "policies", len(CHECKLISTS), "checklists")

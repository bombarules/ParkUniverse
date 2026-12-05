#!/usr/bin/env python3
"""Turn Park Check's assets.csv into SQL for the ParkUniverse "items" table.

Usage: python3 assets_to_sql.py assets.csv > import.sql

T-Deck 1.8 and newer save the app's own type code (Code column), so every type the app has
(Assets, Trees, Irrigation, Fields and Snow layers) comes through as itself. Files from 1.5-1.7
have no codes; their type names are translated with TYPE_CODES below.

Column mapping (assets.csv -> items):
  Id -> id, Type -> type (the Park Universe app's code, e.g. "Valve box" -> "valve") and layer,
  Park -> park (pools get " Pool" added to match ParkUniverse), Lat -> lat, Lng -> lng,
  Acc m -> acc, Condition -> cond, Label -> label, Notes -> notes,
  Date + Time (Mountain Time) -> created_at, and props = {"source": "t-deck"}.
Re-importing the same file is safe: rows whose id already exists are skipped.
"""
import csv
import json
import sys
from datetime import datetime


# T-Deck type names -> Park Universe app type codes (Orbit/app/src/main/assets/assets.js TYPES).
# The app works out the map layer from the type code. Bike rack, Goal or hoop, Fence or gate and
# Hose bib need Park Universe 2.9.2 or newer; older app versions show them as "Other".
# Anything with no code becomes "other" with the T-Deck type name at the front of the label.
TYPE_CODES = {
    "Bench": "bench", "Trash can": "trash", "Picnic table": "table", "Dog waste station": "dog",
    "Light pole": "light", "Sign": "sign", "Valve box": "valve", "Controller": "timer",
    "Backflow": "backflow", "Drinking fountain": "fountain", "Play equipment": "playground",
    "Shade structure": "structure", "Bike rack": "bikerack", "Goal or hoop": "goal",
    "Fence or gate": "fence", "Hose bib": "hosebib", "Other": "other",
}
IRRIGATION = {"valve", "timer", "backflow", "hosebib", "head", "coupler", "meter", "lateral", "mainline"}
# Condition words the app uses for each layer; older T-Deck files used Good / Fair / Poor
COND_BY = {
    "assets": ["Good", "Fair", "Needs repair", "Out of service"],
    "trees": ["Good", "Fair", "Poor", "Dead"],
    "irrigation": ["Working", "Needs repair", "Leaking", "Off"],
    "fields": ["Good", "Worn", "Needs replacing", "Missing"],
    "snow": ["Active", "Seasonal", "Needs review", "Retired"],
}
COND_ASSETS, COND_IRR = COND_BY["assets"], COND_BY["irrigation"]


def cond_for(code, cond, layer=None):
    if layer in COND_BY and cond in COND_BY[layer]:
        return cond
    irr = code in IRRIGATION
    ok = COND_IRR if irr else COND_ASSETS
    if cond in ok:
        return cond
    if irr:
        return {"Good": "Working", "Fair": "Working", "Poor": "Needs repair"}.get(cond, cond or None)
    return {"Poor": "Needs repair", "Working": "Good"}.get(cond, cond or None)


# T-Deck site names that are spelled differently in ParkUniverse
POOLS = {"Splash Landing", "Aviator", "F-15", "Jet Stream", "Puddle Jumper", "Maverick", "Runway 35"}


def park_name(p):
    if p in POOLS:
        return p + " Pool"
    return p.replace("Founders' Green", "Founders’ Green")


def q(v):
    if v is None or v == "":
        return "null"
    return "'" + str(v).replace("'", "''") + "'"


def num(v):
    try:
        return repr(float(v))
    except (TypeError, ValueError):
        return "null"


def clean(v):
    # the T-Deck prefixes text that starts with = + - @ with ' so spreadsheets don't run it
    v = (v or "").strip()
    return v[1:] if v.startswith("'") and len(v) > 1 and v[1] in "=+-@" else v


def created_at(date, time):
    if not date:
        return "null"
    try:
        d = datetime.strptime(date.strip(), "%m/%d/%Y")
        if time:
            t = datetime.strptime(time.strip(), "%I:%M %p")
            d = d.replace(hour=t.hour, minute=t.minute)
        return q(d.strftime("%Y-%m-%d %H:%M")) + " ::timestamp at time zone 'America/Denver'"
    except ValueError:
        return "null"


def main(path):
    rows = []
    with open(path, newline="", encoding="utf-8", errors="replace") as f:
        for r in csv.DictReader(f):
            if not r.get("Id") or not r.get("Lat") or not r.get("Lng"):
                continue
            tname = clean(r.get("Type"))
            label = clean(r.get("Label"))
            # T-Deck 1.8+ writes the app's type code in a Code column (in an older file the header
            # may not have that column yet, so the value turns up as an extra field)
            code = (r.get("Code") or (r.get(None) or [""])[0] or "").strip()
            if code:
                layer = (r.get("Layer") or "").strip() or ("irrigation" if code in IRRIGATION else "assets")
            else:
                code = TYPE_CODES.get(tname, "other")
                if code == "other" and tname and tname != "Other":
                    label = tname + (" - " + label if label else "")
                layer = "irrigation" if code in IRRIGATION else "assets"
            props = {"source": "t-deck"}
            notes = clean(r.get("Notes"))
            cond = cond_for(code, clean(r.get("Condition")), layer)
            if code == "depth":   # Snow depth: the T-Deck saves the inches in Notes
                try:
                    props["depth"] = float(notes) if "." in notes else int(notes)
                except ValueError:
                    pass
                notes, cond = "", None
            ca = created_at(r.get("Date"), r.get("Time"))
            rows.append("(" + ", ".join([
                q(r["Id"].strip()), q(layer), q(code), q(park_name(clean(r.get("Park")))),
                num(r["Lng"]), num(r["Lat"]), num(r.get("Acc m")), q(cond),
                q(label), q(notes), q(json.dumps(props)) + "::jsonb",
                "coalesce(" + ca + ", now())" if ca != "null" else "now()",
            ]) + ")")
    if not rows:
        print("-- no assets found", file=sys.stderr)
        return
    print("insert into public.items (id, layer, type, park, lng, lat, acc, cond, label, notes, props, created_at) values")
    print(",\n".join(rows))
    print("on conflict (id) do nothing;")
    print(f"-- {len(rows)} assets", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])

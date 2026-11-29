#!/usr/bin/env python3
"""The family's weekly meal planner on the kitchen board (eva-board.exe.xyz).

The board holds the plan; the family edits it by touch. This script is how you
read it and change what only you can: the meal library, a suggested week,
targets, and what someone actually ate. Standard library only. Configuration
comes from the environment:

  WALLBOARD_TOKEN   the board's HERMES_TOKEN (required)
  WALLBOARD_URL     default https://eva-board.exe.xyz

Commands:

  read                         the planner, summarised: targets (with grams), last /
                               this / next week by meal name, Eva's pending suggestion
                               or the family's request, and the library
  library                      every meal in the library with its nutrition, as JSON
  meal ID --json '{...}'       add or edit a library meal: {"name", "nutrition":
                               {"kcal","protein","fat","carbs"} per serving (grams),
                               "slot"?, "icon"?, "ingredients"? [{"name","grams","guessed"?}],
                               "portion"?, "recipeUrl"?, "image"? (https)
                               "standard"?, "note"?}
  archive ID                   take a meal out of the picker (past plans keep it)
  build --json '[...]'         nutrition for a meal built from ingredients:
                               [{"name","grams","per100":{"kcal","protein","fat","carbs"}}]
                               prints {"nutrition", "ingredients"} for `meal`
  target WHO --kcal N --protein P --fat F --carbs C
                               set someone's daily target; macros are whole percents
                               of calories adding up to 100
  target WHO --clear
  slot DAY SLOT --json '[{"mealId","who":[...],"portions"?:{"michael":1.25}}]'
                               set one slot of one day (breakfast|lunch|dinner|snack)
  suggest --file week.json     push a suggested week: {"week": monday, "note"?,
                               "meals"? [new meals, each with "id"], "days":
                               {"YYYY-MM-DD": {"dinner": [{"mealId","who","portions"?}]}},
                               "alts"? {"DAY/SLOT/FIRSTEATER": [up to 3 meal ids]}}
  swap KEY --json '{"mealId","meals"?,"alts"?}'
                               answer the family's ask for one meal of your suggested
                               week: KEY is the cell the board named (DAY/SLOT/FIRSTEATER)
  settings [--json '{...}']    show (or set) who eats what and the snack allowances:
                               {"together": [slots eaten together], "dinnerJoin":
                               [kids at dinner], "snack": {"nozomi": 150}}
  log --who W --name N --kcal K --protein P --fat F --carbs C
      [--day D] [--slot S] [--meal-id ID] [--save-as ID] [--id ID]
                               someone ate this (a food photo): the plan is the
                               log, so this changes the plan if it differs
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

URL = os.environ.get("WALLBOARD_URL", "https://eva-board.exe.xyz").rstrip("/")
SLOTS = ["breakfast", "lunch", "dinner", "snack"]
PORTIONS = (0.5, 0.75, 1, 1.25, 1.5)


def cell_key(day: str, slot: str, item: dict) -> str:
    """The board's name for one meal of a day: the alternates and swaps are keyed by it."""
    return f"{day}/{slot}/{item['who'][0]}"


def eaters(item: dict) -> str:
    """"michael ×1.25, nozomi ×0.75, mariko": who eats it, and any portion that isn't one serving."""
    p = item.get("portions") or {}
    return ", ".join(f"{w} ×{p[w]:g}" if w in p and p[w] != 1 else w for w in item["who"])


def die(msg: str, code: int = 1) -> None:
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(code)


def call(method: str, path: str, body=None):
    token = os.environ.get("WALLBOARD_TOKEN")
    if not token:
        die("WALLBOARD_TOKEN is not set (the board's HERMES_TOKEN)")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{URL}/api/eva/meals{path}", data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        text = e.read().decode(errors="replace")[:400]
        die(f"board answered {e.code}: {text}", 2 if e.code == 400 else 1)
    except urllib.error.URLError as e:
        die(f"board unreachable: {e.reason}")


def build(ingredients: list) -> dict:
    """A meal's nutrition from ingredients and weights (values per 100 g), rounded like the board."""
    total = {"kcal": 0.0, "protein": 0.0, "fat": 0.0, "carbs": 0.0}
    out = []
    for i, ing in enumerate(ingredients):
        try:
            name, grams, per = str(ing["name"]).strip(), float(ing["grams"]), ing["per100"]
        except (KeyError, TypeError, ValueError):
            raise ValueError(f"ingredient {i}: needs name, grams and per100")
        if not name or grams < 0:
            raise ValueError(f"ingredient {i}: needs a name and grams >= 0")
        for k in total:
            total[k] += float(per.get(k, 0)) * grams / 100
        out.append({"name": name, "grams": round(grams), **({"guessed": True} if ing.get("guessed") is True else {})})
    n = {"kcal": round(total["kcal"]), **{k: round(total[k], 1) for k in ("protein", "fat", "carbs")}}
    return {"nutrition": n, "ingredients": out}


def split(n: dict):
    """Each macro's share of the calories, whole percent; None when empty."""
    p, f, c = n["protein"] * 4, n["fat"] * 9, n["carbs"] * 4
    s = p + f + c
    if s <= 0:
        return None
    return {"protein": round(p / s * 100), "fat": round(f / s * 100), "carbs": round(c / s * 100)}


def missing(m: dict) -> list:
    """What a library meal still lacks for the family to cook and eat from it (fill these in)."""
    if m.get("oneOff"):  # eaten once (quick add, unsaved photo): only its numbers matter
        return ["nutrition"] if m.get("estimating") else []
    ings = m.get("ingredients") or []
    return [k for k, gone in (
        ("nutrition", m.get("estimating")),
        ("ingredients", not ings or any(g.get("grams") is None for g in ings)),
        ("portion", not m.get("portion")),
        ("picture", not m.get("image")),
    ) if gone]


def summary(v: dict) -> dict:
    """What `read` prints: names instead of ids, and each person's day against their target."""
    names = {m["id"]: m["name"] for m in v.get("library", [])}
    for m in (v.get("suggestion") or {}).get("meals", []):
        names.setdefault(m["id"], m["name"])

    def plan(days: dict) -> dict:
        return {d: {s: [f"{names.get(it['mealId'], it['mealId'])} ({eaters(it)})" for it in dp.get(s, [])]
                    for s in SLOTS if dp.get(s)} for d, dp in sorted(days.items())}

    weeks = v.get("weeks", [])
    by_week = {w: {d: dp for d, dp in v.get("days", {}).items() if w <= d < _add(w, 7)} for w in weeks}
    totals = {}
    for d, people in sorted(v.get("totals", {}).items()):
        row = {}
        for w, t in people.items():
            pl, target = t["planned"], v.get("targets", {}).get(w)
            if not pl["kcal"]:
                continue
            row[w] = {"planned_kcal": pl["kcal"], "planned_split": split(pl),
                      **({"snack_allowance": t["snack"]} if t.get("snack") else {}),
                      **({"target_kcal": target["kcal"]} if target else {})}
        if row:
            totals[d] = row
    return {
        "weeks": weeks,
        "targets": v.get("targets", {}),
        "plan": {w: plan(by_week[w]) for w in weeks},
        "totals": totals,
        "settings": v.get("settings"),
        "suggestion": v.get("suggestion") and suggestion(v["suggestion"], names, plan),
        "request": v.get("request"),
        "library": [f"{m['id']}: {m['name']} · {m['nutrition']['kcal']} kcal, {m['nutrition']['protein']} g protein"
                    + (" · standard" if m.get("standard") else "")
                    + (f" · MISSING: {', '.join(missing(m))}" if missing(m) else "") for m in v.get("library", []) if not m.get("archived") and not m.get("oneOff")],
        # Quick adds (one-offs) still waiting for their numbers: estimate and `meal <id>` them.
        "one_offs_estimating": [f"{m['id']}: {m['name']}" + (f" (typed {m['nutrition']['kcal']} kcal)" if m['nutrition']['kcal'] else "")
                                for m in v.get("library", []) if m.get("oneOff") and m.get("estimating")],
    }


def suggestion(s: dict, names: dict, plan) -> dict:
    """Your pending draft as the family has left it: what they pinned or changed, and what they asked for."""
    out = {"week": s["week"], "note": s.get("note"), "plan": plan(s["days"])}
    for k in ("pins", "edited"):
        if s.get(k):
            out[k] = s[k]
    if s.get("asking"):
        out["asking"] = {k: a["want"] for k, a in s["asking"].items()}
    if s.get("alts"):
        out["alts"] = {k: [names.get(i, i) for i in ids] for k, ids in s["alts"].items()}
    return out


def _add(day: str, n: int) -> str:
    import datetime as dt
    return (dt.date.fromisoformat(day) + dt.timedelta(days=n)).isoformat()


def load_json(text: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        die(f"not valid JSON: {e}", 2)


def show(x) -> None:
    print(json.dumps(x, ensure_ascii=False, indent=2))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("read")
    sp.add_parser("library")
    m = sp.add_parser("meal"); m.add_argument("id"); m.add_argument("--json", required=True)
    a = sp.add_parser("archive"); a.add_argument("id")
    b = sp.add_parser("build"); b.add_argument("--json", required=True)
    t = sp.add_parser("target"); t.add_argument("who")
    for k in ("kcal", "protein", "fat", "carbs"):
        t.add_argument(f"--{k}", type=int)
    t.add_argument("--clear", action="store_true")
    s = sp.add_parser("slot"); s.add_argument("day"); s.add_argument("slot", choices=SLOTS); s.add_argument("--json", required=True)
    g = sp.add_parser("suggest"); g.add_argument("--file", required=True)
    w = sp.add_parser("swap"); w.add_argument("key"); w.add_argument("--json", required=True)
    st = sp.add_parser("settings"); st.add_argument("--json")
    lg = sp.add_parser("log")
    lg.add_argument("--who", required=True); lg.add_argument("--name", required=True)
    for k in ("kcal", "protein", "fat", "carbs"):
        lg.add_argument(f"--{k}", type=float, required=True)
    for k in ("day", "slot", "meal-id", "save-as", "id"):
        lg.add_argument(f"--{k}")
    args = ap.parse_args()

    if args.cmd == "read":
        show(summary(call("GET", "")))
    elif args.cmd == "library":
        show(call("GET", "").get("library", []))
    elif args.cmd == "meal":
        show(call("PUT", f"/library/{urllib.parse.quote(args.id, safe='')}", load_json(args.json)))
    elif args.cmd == "archive":
        show(call("DELETE", f"/library/{urllib.parse.quote(args.id, safe='')}"))
    elif args.cmd == "build":
        try:
            show(build(load_json(args.json)))
        except ValueError as e:
            die(str(e), 2)
    elif args.cmd == "target":
        if args.clear:
            show(call("DELETE", f"/targets/{args.who}"))
        else:
            body = {k: getattr(args, k) for k in ("kcal", "protein", "fat", "carbs")}
            if None in body.values():
                die("give --kcal, --protein, --fat and --carbs (or --clear)", 2)
            if body["protein"] + body["fat"] + body["carbs"] != 100:
                die("protein + fat + carbs must add up to 100 (percent of calories); nothing was sent", 2)
            show(call("PUT", f"/targets/{args.who}", body))
    elif args.cmd == "slot":
        show(call("PUT", f"/days/{args.day}/{args.slot}", {"items": load_json(args.json)}))
    elif args.cmd == "suggest":
        with open(args.file, encoding="utf-8") as f:
            show(call("PUT", "/suggestion", load_json(f.read())))
    elif args.cmd == "swap":
        show(call("PUT", "/suggestion/cell", {"key": args.key, **load_json(args.json)}))
    elif args.cmd == "settings":
        if args.json:
            show(call("PUT", "/settings", load_json(args.json)))
        else:
            show(call("GET", "").get("settings"))
    elif args.cmd == "log":
        body = {"who": args.who, "name": args.name,
                "nutrition": {"kcal": args.kcal, "protein": args.protein, "fat": args.fat, "carbs": args.carbs}}
        for k, attr in (("day", "day"), ("slot", "slot"), ("mealId", "meal_id"), ("saveAs", "save_as"), ("id", "id")):
            if getattr(args, attr):
                body[k] = getattr(args, attr)
        show(call("POST", "/ate", body))


if __name__ == "__main__":
    main()

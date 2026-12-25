# Buddy (Eva Family)

The family phone app: each family member gets a private, personal helper built on Eva, with a private memory
per person and one shared family memory. For Mariko and Sarina it is a chat-based companion, a friendly
anime-style character each girl chooses and makes her own.

**Status: design only.** Nothing here runs yet. No app code, gateway or manager has been built.

## What is here

| Path | What it is |
|---|---|
| `DESIGN.md` | The design doc: goals, architecture, memory model, privacy and sharing rules, personal agents, homework helper, the girls' app, trade-offs, plan and open questions. An export of the live doc linked at its top. |
| `design/*.dc.html` | The girls' app screens as canvas artboard sources (iPhone SE 3rd gen, 375 x 667 pt). Design references, not production code. |
| `design/canvas.json` | The canvas layout for those artboards. |
| `design/assets/` | The four buddy characters as transparent PNGs, cut from `character-reference.jpg`, the picture the girls chose. On the canvas the artboards load them as uploaded assets (the `/_blob/...` addresses in the HTML), so the `.dc.html` files do not show the characters when opened on their own. |
| `design/tools/generate.py` | Regenerates every `.dc.html` from one set of worlds, character parts and components. Edit this, not the generated files. |

Design canvas: https://claude.ai/artifact/NnhreTT193kLcLFMqZxtGP

## Screens

| File | Screen |
|---|---|
| `Main.dc.html` | Home: Luna, anime friend, in Sakura (Sarina's example) |
| `HomeNight.dc.html` | Home: Mochi, magical pet, in Starlight (Mariko's example) |
| `HomeOcean.dc.html` | Home: Spark, robot, in Soda sky |
| `HomeSunset.dc.html` | Home: Stella, magical creature, in Sunset |
| `MakeYours.dc.html` | Make it mine: buddy type, world, colour tint, name. Interactive prototype |
| `Talk.dc.html` | Hold-to-talk, with a Japanese exchange |
| `Homework.dc.html` | Homework helper (explains, never solves) |
| `AskParents.dc.html` | Ask Mom and Dad |

## Regenerating the screens

```bash
python3 buddy/design/tools/generate.py   # rewrites buddy/design/*.dc.html
```

The buddy names (Luna, Mochi, Spark, Stella) and sample content are placeholders. Each character is one flat
image in one pose; the app needs a proper set per character (larger, several expressions, layered if hair,
skin and eyes are to be configurable).

## Next steps

See "Plan and open questions" in `DESIGN.md`. The two checks before any build: the model provider's terms
for under-13 users, and hard memory isolation per member.

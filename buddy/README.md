# Buddy (Eva Family)

The family phone app: each family member gets a private, personal helper built on Eva, with a private memory
per person and one shared family memory. For Mariko and Sarina it is a chat-based companion, a friendly
anime-style character each girl designs herself.

**Status: design only.** Nothing here runs yet. No app code, gateway or manager has been built.

## What is here

| Path | What it is |
|---|---|
| `DESIGN.md` | The design doc: goals, architecture, memory model, privacy and sharing rules, personal agents, homework helper, the girls' app, trade-offs, plan and open questions. An export of the live doc linked at its top. |
| `design/*.dc.html` | The girls' app screens as canvas artboard sources (iPhone SE 3rd gen, 375 x 667 pt). Design references, not production code. |
| `design/canvas.json` | The canvas layout for those artboards. |
| `design/tools/generate.py` | Regenerates every `.dc.html` from one set of worlds, character parts and components. Edit this, not the generated files. |

Design canvas: https://claude.ai/artifact/NnhreTT193kLcLFMqZxtGP

## Screens

| File | Screen |
|---|---|
| `Main.dc.html` | Home, Sakura world (Sarina's example) |
| `HomeNight.dc.html` | Home, Starlight world (Mariko's example) |
| `HomeOcean.dc.html` | Home, Soda sky world (a third look) |
| `MakeYours.dc.html` | Make it mine: world, hair, hair colour, skin, eyes, extra, name. Interactive prototype |
| `Talk.dc.html` | Hold-to-talk, with a Japanese exchange |
| `Homework.dc.html` | Homework helper (explains, never solves) |
| `AskParents.dc.html` | Ask Mom and Dad |

## Regenerating the screens

```bash
python3 buddy/design/tools/generate.py   # rewrites buddy/design/*.dc.html
```

The helper names (Mimi, Luna, Pico), characters and sample content are placeholders. The characters are
original vector drawings that show the idea; finished art is still to be commissioned.

## Next steps

See "Plan and open questions" in `DESIGN.md`. The two checks before any build: the model provider's terms
for under-13 users, and hard memory isolation per member.

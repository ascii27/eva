import unittest

import eva_meals as em


class Build(unittest.TestCase):
    def test_sums_per_100g(self):
        r = em.build([
            {"name": "Chicken breast", "grams": 150, "per100": {"kcal": 108, "protein": 22.3, "fat": 1.5, "carbs": 0}},
            {"name": "Cabbage", "grams": 100, "per100": {"kcal": 21, "protein": 1.3, "fat": 0.2, "carbs": 5.2}},
        ])
        self.assertEqual(r["nutrition"], {"kcal": 183, "protein": 34.8, "fat": 2.5, "carbs": 5.2})
        self.assertEqual(r["ingredients"], [{"name": "Chicken breast", "grams": 150}, {"name": "Cabbage", "grams": 100}])

    def test_rejects_missing(self):
        with self.assertRaises(ValueError):
            em.build([{"name": "x", "grams": 10}])


class Summary(unittest.TestCase):
    def test_names_and_split(self):
        v = {
            "weeks": ["2026-11-23", "2026-11-30", "2026-12-07"],
            "library": [{"id": "salmon", "name": "Grilled salmon", "nutrition": {"kcal": 620, "protein": 38}, "standard": True}],
            "days": {"2026-11-30": {"dinner": [{"mealId": "salmon", "who": ["michael"]}]}},
            "targets": {"michael": {"kcal": 2200, "protein": 36, "fat": 28, "carbs": 36}},
            "totals": {"2026-11-30": {"michael": {"planned": {"kcal": 620, "protein": 38, "fat": 22, "carbs": 60}}}},
            "suggestion": None, "request": None,
        }
        s = em.summary(v)
        self.assertEqual(s["plan"]["2026-11-30"], {"2026-11-30": {"dinner": ["Grilled salmon (michael)"]}})
        self.assertEqual(s["totals"]["2026-11-30"]["michael"]["planned_split"], {"protein": 26, "fat": 34, "carbs": 41})
        self.assertEqual(s["library"], ["salmon: Grilled salmon · 620 kcal, 38 g protein · standard · MISSING: ingredients, portion, picture"])
        full = {"ingredients": [{"name": "Salmon", "grams": 120}], "portion": "1 fillet", "image": "https://x.jp/a.jpg"}
        self.assertEqual(em.missing(full), [])
        self.assertEqual(em.missing({**full, "ingredients": [{"name": "Salmon", "grams": None}]}), ["ingredients"])


class Draft(unittest.TestCase):
    def test_portions_and_cells(self):
        it = {"mealId": "salmon", "who": ["michael", "nozomi", "mariko"], "portions": {"michael": 1.25, "nozomi": 0.75}}
        self.assertEqual(em.eaters(it), "michael ×1.25, nozomi ×0.75, mariko")
        self.assertEqual(em.cell_key("2026-11-30", "dinner", it), "2026-11-30/dinner/michael")

    def test_suggestion_shows_what_the_family_did(self):
        v = {
            "weeks": [], "library": [{"id": "salmon", "name": "Grilled salmon", "nutrition": {"kcal": 620, "protein": 38}}],
            "days": {}, "targets": {}, "totals": {}, "request": None, "settings": {"together": ["dinner"]},
            "suggestion": {"week": "2026-11-30", "note": "Fish", "meals": [{"id": "cod", "name": "Cod bake"}],
                           "days": {"2026-11-30": {"dinner": [{"mealId": "cod", "who": ["michael"]}]}},
                           "alts": {"2026-11-30/dinner/michael": ["salmon"]}, "pins": [], "edited": ["2026-11-30/dinner/michael"],
                           "asking": {"2026-11-30/dinner/michael": {"want": "protein", "at": 1}}},
        }
        s = em.summary(v)["suggestion"]
        self.assertEqual(s["plan"], {"2026-11-30": {"dinner": ["Cod bake (michael)"]}})
        self.assertEqual(s["alts"], {"2026-11-30/dinner/michael": ["Grilled salmon"]})
        self.assertEqual(s["asking"], {"2026-11-30/dinner/michael": "protein"})
        self.assertNotIn("pins", s)
        self.assertEqual(em.summary(v)["settings"], {"together": ["dinner"]})


if __name__ == "__main__":
    unittest.main()

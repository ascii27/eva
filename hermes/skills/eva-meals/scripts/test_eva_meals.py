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
            "totals": {"2026-11-30": {"michael": {"planned": {"kcal": 620, "protein": 38, "fat": 22, "carbs": 60}, "eaten": None}}},
            "suggestion": None, "request": None,
        }
        s = em.summary(v)
        self.assertEqual(s["plan"]["2026-11-30"], {"2026-11-30": {"dinner": ["Grilled salmon (michael)"]}})
        self.assertEqual(s["totals"]["2026-11-30"]["michael"]["planned_split"], {"protein": 26, "fat": 34, "carbs": 41})
        self.assertEqual(s["library"], ["salmon: Grilled salmon · 620 kcal, 38 g protein · standard · MISSING: ingredients, portion, picture"])
        full = {"ingredients": [{"name": "Salmon", "grams": 120}], "portion": "1 fillet", "image": "https://x.jp/a.jpg"}
        self.assertEqual(em.missing(full), [])
        self.assertEqual(em.missing({**full, "ingredients": [{"name": "Salmon", "grams": None}]}), ["ingredients"])


if __name__ == "__main__":
    unittest.main()

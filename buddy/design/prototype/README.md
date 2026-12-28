# Animated character prototype (throwaway)

`index.html` is the page that settled how the four buddies move. Open it in a browser. Replies are scripted and
silent. It is the reference for the movement numbers (springs, expressions, where each picture bends), not
production code.

`prep.py` takes the pictures in `../assets/` apart: removes the eyes and mouth, paints in the face behind them,
cuts out the eye layers and redraws the outline. It writes `art.json`, which `index.html` already has inlined.
It needs `pillow`, `numpy` and `scipy`.

`rig.js` is the script from `index.html` without the picture data, for reading. `golden.mjs` runs it and writes
`golden.json`: positions, springs and swings the app's port must reproduce (`node golden.mjs`).

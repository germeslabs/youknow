# Demo stand, chosen variant

`python build.py` builds the five variants into `Desktop/know-stand-variants` and the chosen one, `v3`, also into `Desktop/know-demo-stand.html` (works offline).

- `v3.js`, `v3.css`: one deal between two chats, 60 agents below, a stage in the middle. `BEATS` holds one object for every phrase of the pitch (the pitch text), with its time.
- `core.js`, `core.css`: shared by all variants. The simulation (`sim.js`) and the QR code are in `../stand-source`.

Keys: right arrow or Page Down next object, left arrow or Page Up back, 0 live deal, 1 to 6 a part of the speech, D on the last object switches to the ending with a deposit, Space pause, R restart, Q large QR, F full screen.

The two counters start from zero at the first object. The last object shows the latest payout; if there was none, the deposit of the current deal. The programme never restarts during a talk.

`v3-six-slides.*.txt` is the earlier version with six slides.

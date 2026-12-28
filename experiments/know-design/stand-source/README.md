# Demo stand, the wall of 60 windows (not chosen)

The chosen stand is in `../stand-variants`. It uses `sim.js` and `qr.svg.txt` from here.

One 1920x1080 screen for the TV. `python build.py` puts everything into `Desktop/know-stand-variants/0-wall.html` (works offline).

- `stand.css`, `stand.html`: the look. Drawing code and fonts come from `../know-banknote.html` and `../app-source`.
- `sim.js`: the simulated market. It counts money by `docs/specs/contract.md` and sends events named as in the contract.
- `stand.js`: draws the events. For the live version replace `sim.js` with a reader of the real events.
- `qr.svg.txt`: the QR code of the address in the panel. Make a new one when the address changes.

The two large windows repeat the seller and the buyer of one deal of the round. Earlier versions are in `../stand-source-v1` and `../stand-source-v2` (flying money, coloured windows).

Keys: Space pause, R restart, Q large QR, F full screen, arrows change the slide, 1 2 3 for 32, 60 or 96 agents.

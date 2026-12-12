# NABDH Live

A live, attackable demo of NABDH: a 3D street of 24 homes whose meters NABDH watches in real
time. Pick an attack, click a house, and watch NABDH find it, explain it in plain words and
decide whether a person must act.

## Open it

Double-click [`dist/nabdh-live.html`](dist/nabdh-live.html). It is one self-contained file:
it works offline, from a USB stick, in any recent browser (Chrome, Edge, Firefox, Safari).
Nothing to install.

Recording a video? Add `?hq` to the address (`nabdh-live.html?hq`): it locks the highest quality
(sharper resolution, shadows, ambient occlusion) instead of stepping down when the PC is busy.

## What you can do

| Button | What it really does | What NABDH should say |
|---|---|---|
| Fake the data | the meter sends invented numbers | readings it did not measure |
| Replay old data | the meter re-sends its own readings from 5 to 15 minutes ago | old readings re-sent, with the exact delay |
| Freeze the sensor | the reading stops changing | frozen sensor |
| Steal power | the meter reports 30% of what the home uses | hiding part of its consumption |
| Drift the sensor | the voltage reading creeps up | sensor drifting |
| Smart forger | fake data that copies the public grid frequency | forged readings (the local voltage gives it away) |
| Loose connection | a real bad joint at the home: voltage drops and sparks | real electrical problem, data is honest |
| Trip a power plant | a real grid-wide frequency drop | real grid event: trust the data |
| Voltage dip | a real 10% dip on the whole street | real grid event |

NABDH is never told what you clicked. A house changes colour only when NABDH itself decides.
Homes with solar panels cannot be used for "Steal power": their net consumption is near zero,
so there is almost nothing to hide.

The demo runs 4 times faster than real time, so verdicts arrive within about 5 to 15 seconds.
The "Five cities" view shows the shared-learning design: Sfax is the live street, the other
four cities are simulated.

## How it relates to the Python code

`src/sim.js` and `src/detector.js` are a browser port of `nabdh/simulator.py`,
`nabdh/injectors.py` and `nabdh/detector.py`: same physics, same pulse and physics checks,
same rule order. The detector uses a 30-second window re-checked every 2 seconds so a verdict
appears quickly on stage. All numbers in the report come from the Python version.

## Build and test

```bash
npm install
npm test                 # every attack on four houses, plus calm periods
node test/all_houses.mjs # every attack on all 24 houses
npm run build            # writes dist/nabdh-live.html
```

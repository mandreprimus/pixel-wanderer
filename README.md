# Pixel Wanderer

An endless, peaceful pixel-art walk through fifteen invented countries, under the real sky where you are: the sun, the
moon and the stars as they are right now, with seasons, weather, day and night, rare wonders and a slow story. Leave it
running as a screensaver on a television or a spare screen, or switch to game mode and walk it yourself.

It plays along with music: drop songs on the window (or choose **Play songs** in its window) and the travelers walk in
time with the beat, the wind rises with the song, the lamps breathe and the fireflies fall into step.

## Running it

**In a browser, nothing to install:** open the public page you were given.

**On your own computer** (it keeps its own world and journal there, and runs offline):

- **Any computer with Python 3** (Windows, Mac, Linux): unzip it, then run `run.py` (double-click it on Windows; or
  `python3 run.py` in a terminal). Your browser opens on it. Close that window, or press Ctrl+C, to stop it.
- **Linux, as an app in the menu** (a Raspberry Pi, Debian, Ubuntu, Fedora...): run `bash install.sh` once. It adds
  **Games > Pixel Wanderer** to your menu and starts its little server with you. `bash install.sh --remove` takes it out.

It needs a browser with WebGL2 (any current Chrome, Edge, Firefox or Safari) and runs well on a Raspberry Pi 5. The
server listens on your own computer only.

**Your own sky:** it uses a city in your time zone. To set your own place exactly, put a file `place.json` in the folder:
`{"lat": 51.5, "lon": -0.1}` (degrees; south and west are negative).

## Using it

**Enter** or **Esc** (or **+** on a gamepad) opens its window: **Mode** (screensaver or game), the **Map**, the
**Journal**, the clock, captions, music, **Listen to the room** (music playing nearby, heard through the microphone and
measured in the page only, never kept or sent). F11 is full screen.

**Game mode** (a gamepad works too, by position):

| | |
|---|---|
| left / right | walk; hold **A** to run |
| **Z** or space | jump |
| **X** | touch what is in front: skip a stone, shake a bough, ring a town's bell, blow a seed, light a fire |
| **S** | what to do here: rest, camp, cook, and where it fits a snowman, a sandcastle, a kite, fishing, the flute |
| up / down | at a fork, which country comes next |
| **Shift** | the journal |

The corner says where you are and gives clues to what is still to be found: roughly where or when, never exactly. The
journal keeps the countries walked, the things done and the wonders seen.

## What is in the folder

`index.html` the page; `src/` the world's scripts (`src/parts.js` lists every script in the order it loads) and `engine/` the engine under them; `run.py` and
`bin/pw-server.py` the little server; `install.sh`, `bin/pixel-wanderer`, `pixel-wanderer.desktop` and `systemd/` the
Linux menu entry and service.

Made by hand and by code, pixel by pixel. Free to download, run and share as it is.

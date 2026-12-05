# SNAPLINE — 1v1 Arena Shooter

A fast 1v1 arena shooter for the browser, played in first or third person (Three.js r128, all sound synthesized). You can fight a bot locally or another player online through a small Node server.

**Play it in your browser:** https://merchantsteam29.github.io/snapline/

## Play vs bot
Open `index.html` in Chrome, Edge or Firefox and click **PLAY VS BOT**. The first match goes to 7 kills. In practice mode the ping and region on the HUD are simulated. Pick a region under Settings.

## Play online (1v1)
```
cd server
npm install
npm start                      # PORT=3000 by default
# optional: set the region shown on the HUD
REGION="NA-East" npm start     # (PowerShell: $env:REGION="NA-East"; npm start)
```
Open `http://localhost:3000` in two browsers, or have a friend open `http://<your-ip>:3000`, then choose **PLAY ONLINE 1V1**. The server pairs players from a queue, keeps track of health, kills, respawns and regen, and relays player movement. The HUD shows real ping (WebSocket round-trip) and the server's region.
Hit detection runs on the shooting client, which suits friendly matches but is not cheat-proof.

## Controls
| Input | Action |
|---|---|
| WASD | move |
| Space | jump (jumping out of a slide keeps your momentum) |
| Ctrl (or C) | slide |
| Q | dash (2 charges) |
| E | quick swap |
| R | reload |
| M | loadout |
| LMB / RMB | fire / aim |
| Esc | pause / settings |

Settings: first/third person camera, sensitivity, aim sensitivity, FOV, volume, bot difficulty, practice region, fullscreen.
With fullscreen turned on, Chromium browsers capture Ctrl shortcuts, so Ctrl+W while sliding won't close the tab.

## HUD
- **Top left:** live key presses, mouse buttons and mouse movement
- **Top right:** ping and server region
- **Bottom left:** health, dash charges and slide cooldown
- **Bottom right:** both weapons and their ammo, with the active one highlighted

## Weapons
- **Vector AR:** automatic, accurate at mid range
- **Hornet SMG:** very fast fire rate and faster movement
- **Breaker 12:** 10-pellet shotgun

## Code
- `js/core.js`: settings, input, math
- `js/arena.js`: map, AABB collision, ray casts
- `js/fighter.js`: movement physics, weapon state, hitboxes, body model
- `js/bot.js`: bot AI
- `js/match.js`: local match rules and online client
- `js/hud.js`: HUD
- `js/main.js`: camera, shooting, effects, menus, game loop
- `server/server.js`: static file server, matchmaking and relay

## Hosting the server (Render, free)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/merchantsteam29/snapline)

`render.yaml` sets up a free Node web service that serves the game and runs the 1v1 server on the same address. Open that address (currently https://snapline-1.onrender.com; the GitHub Pages version connects to it automatically) in two browsers and choose **PLAY ONLINE**. Free services go to sleep after 15 minutes with no traffic, so the first visit afterward can take about a minute to load.

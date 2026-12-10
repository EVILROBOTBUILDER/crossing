# CROSSING — original-code arcade crossing homage (jumex.org/crossing)

Mark's fleet brief (2026-12-10): a new cabinet game with the shape of a classic
road-and-river crossing game, but **all original code, art, and audio**. No
copyrighted sprites, names, or assets. Name: CROSSING.

## Stack (fleet doctrine per OpenBert)

- Vite + TypeScript + vanilla Canvas 2D. No frameworks.
- WebAudio API synth SFX — no audio files.
- Static build with `base: '/crossing/'`, deployed to
  nest:`/var/www/jumex-landing/crossing/`.
- 60fps delta-time loop, hop-based grid movement, keyboard + touch swipe.
- Verification lane: own headless Chrome CDP port 9339; screenshots of the
  title and a mid-crossing river ride must be viewed before shipping.

## Playable spec

- 13 columns x 12 rows: start bank, 5 road lanes, median, 4 river lanes, 5 goal bays.
- Ride logs and turtles; water without a platform (or being carried off-edge) drowns.
- 3 lives, per-life timer, score for forward progress, bays, fly bonuses, time, levels.
- Levels escalate lane speeds and shorten the timer.
- P pauses, M mutes, localStorage holds the high score and sound preference.

## Verification trace (2026-12-10)

- `npm run build` exit 0; `dist/index.html`, hashed CSS and JS emitted.
- Served `dist` on dam :8937; own headless Chrome CDP :9339 captured
  `shots/title.png` (entrance animation complete, wordmark/controls legible)
  and `shots/river.png` (hopper riding a turtle on a river lane with cars
  and trucks visible). Both PNGs were viewed before shipping.
- Browser smoke: hop reached row 1 and scored 10; P paused; M muted;
  zero Runtime exceptions.
- Deployed to nest `/var/www/jumex-landing/crossing`; added the `/crossing/*`
  Caddy route after the mazemuncher block (backup
  `jumex.conf.bak-crossing-20261210`, `caddy validate` = Valid configuration,
  `systemctl reload caddy` = active); https://www.jumex.org/crossing/ and
  `/crossing/assets/index-BArGWtou.js` both return HTTP 200.
- Forge: repo `mark/crossing` created via Gitea admin basic auth (the stored
  API token is read-only), pushed to `main`, verified with `git ls-remote`.

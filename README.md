# digisky

**The sky, as an interface.** One colour mode in place of light and dark. It follows the actual sky where the visitor is: the sun's height, the season, the clouds, and the evening.

![A day over Prague in digisky, from night through dawn, noon and sunset back to night](docs/day.webp)

digisky computes the sun and moon for a place and moment, reads the current weather, and turns both into two things:

- A living background: a WebGL sky with soft OKLab gradients, a sun glow that sits where the sun really is, drifting clouds, haze and moonlight. If WebGL is unavailable, a layered CSS gradient takes its place.
- A set of UI tokens (`--sky-ink`, `--sky-surface`, `--sky-accent` and others). Every text colour is checked for contrast against the background it actually sits on.

After sunset an optional **circadian filter** removes blue and most of the green and moves the interface onto a 1050–2000 K amber ramp. It comes from an earlier hardware project: a two-channel lamp with a white day channel and an amber night channel, which avoided RGB because blue and green light at night are the problem. The lamp's schedule is reproduced here, generalised to any latitude and season.

## How it works

| Layer | File | What it does |
| --- | --- | --- |
| Astronomy | `src/engine/astro.ts` | Sun and moon position, rise and set times, twilight (−6°, −12°, −18°), moon phase, polar day and polar night |
| Time | `src/engine/time.ts` | Time-zone maths using `Intl` only, DST safe |
| Weather | `src/engine/weather.ts` | Open-Meteo (no key). Cloud cover, low/high cloud, precipitation, fog and wind become sky factors |
| Sky | `src/engine/sky.ts` | Clear-sky keyframes keyed by solar altitude, then weather on top: overcast flattening, rain darkening, snow and fog brightening, cirrus "blaze" at sunset, moonlight, and city glow under cloud at night |
| Stars | `src/engine/stars.ts` | 78 of the brightest stars at their real positions, coming out by magnitude after dusk and hidden by cloud, fog and moonlight |
| Lamp | `src/engine/circadian.ts` | The day/night channel schedule (below) |
| Theme | `src/engine/theme.ts` | Ember filter, contrast search for ink, glass surfaces and accent, token output |
| Render | `src/app/shader.ts` | Fragment shader: domain-warped fbm clouds, sun glow, belt of Venus, haze, dither |

The engine is plain TypeScript with no DOM. The app, the drop-in script and the API all share it.

### The lamp schedule

The schedule is carried over from the original lamp algorithm and adapted to any place:

- **Sleep** = sunset + 43 min, held between the ideal bedtime (21:00) and the latest bedtime (22:00).
- **Wind-down** starts at sunset, or 43 minutes before sleep, whichever comes first.
- **Night mode** lasts 28–90 minutes before sleep. The night channel peaks, then dims shortly before sleep.
- The day channel follows a sine curve from dawn to the wind-down. The night channel uses a cosine bell. *Warmth* is `night / (day + night)`, and it drives the filter.

The timeline at the bottom of the app draws both channels across the day.

## Use it in your own interface

All three options produce the same CSS custom properties:

```
--sky-bg  --sky-gradient  --sky-ink  --sky-ink-muted  --sky-ink-faint
--sky-surface  --sky-surface-raised  --sky-surface-solid  --sky-line
--sky-accent  --sky-accent-ink  --sky-shadow
--sky-zenith  --sky-upper  --sky-horizon  --sky-horizon-sun  --sky-glow  --sky-warmth
```

**1. One line of CSS.** The server locates the visitor by IP and computes the theme once, when the page loads.

```html
<link rel="stylesheet" href="https://YOUR-DEPLOYMENT/theme.css">
```

Query parameters: `lat`, `lon`, `tz`, `t` (ISO time), `circadian=off`, `bedtime=21:00`, `latest=22:00`, `vibrance=0.92`. Add `apply=1` to also paint `<html>` with the sky and ink.

**2. Live script.** Runs in the visitor's browser, updates every minute and refreshes the weather every 15 minutes.

```html
<script src="https://YOUR-DEPLOYMENT/digisky.js" data-circadian="on" defer></script>
```

Attributes: `data-lat`, `data-lon`, `data-tz`, `data-precise="on"` (asks for the device's location), `data-circadian`, `data-bedtime`, `data-latest`, `data-vibrance`, and `data-background="off"` (set the variables only, leave the page background alone). The script fires a `digisky:change` event on `window` and exposes `window.digisky.theme` and `window.digisky.refresh()`.

**3. JSON.** `/theme.json?lat=50.08&lon=14.42` returns the place, the time, the phase, the sun, the moon, the weather, the lamp schedule and every token.

## App URL parameters

- `?lat=…&lon=…&tz=…&name=…` sets the place without saving it.
- `?date=2026-06-21&at=21:30` previews a moment.
- `?weather=clear|cirrus|partly|overcast|rain|storm|fog|snow` forces the weather.

## Location and privacy

The app looks for a location in this order:

1. A place you chose.
2. A rough location from Vercel's edge IP headers (`/api/geo`; nothing is stored).
3. A city guessed from your browser's time zone.

The browser's precise location is used only after you ask for it, and it is never sent to digisky's server. Coordinates sent to Open-Meteo (weather) and BigDataCloud (place name) are rounded to about 1 km first.

## Develop

Needs Node 24 (see `.nvmrc`; 22.22 or later also works). No keys or environment variables.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run dev` also serves `/api/*`, `/theme.css` and `/theme.json` through a small Vite middleware. `npm run build` writes the app and `dist/digisky.js`; `npm run preview` then serves both. On your own machine there is no Vercel edge to locate you, so the app starts from your time zone.

`npm test` covers the engine, the API and the app itself (in jsdom). CI runs the tests and the build on every pull request.

The repository deploys to Vercel as-is: a static Vite build plus two Node functions in `api/`.

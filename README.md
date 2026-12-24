# Synchronic

**World history, side by side.** An open-source, bilingual (English and Persian) web app that shows who ruled where, and what was happening, across the world at the same moment.

> Status: **MVP in progress** — a chart and a map cover fourteen countries (Iran, UK, Russia, Turkey, France, Germany, China, India, Japan, United States, Italy, Spain, Austria, Greece) from 1789 to today, with a time dock, comparison by a ruler's reign, search for countries and rulers, and shareable URLs. The map goes back to 500 BCE: it draws the world's borders at 51 moments, with rulers and events from 1789 on. Each state has a politics card and historical flags from Wikimedia Commons, served from this site. Office holders, their names and years come from Wikidata through a pipeline, with curated corrections.

## Screenshots

![Iran, the United Kingdom, Russia and Turkey in 1919, anchored to the reign of Ahmad Shah Qajar](docs/screenshots/desktop-en.png)

| Persian, right to left, zoomed to 1900–1960 | The politics card | On a phone |
| --- | --- | --- |
| ![The Persian interface in 1320 SH (1941), with Iran, Germany, the UK and Japan](docs/screenshots/desktop-fa.png) | ![The politics card for Qajar Iran: flag, official name, head of state and government, system, capital](docs/screenshots/politics-card.png) | ![The Persian interface on a phone](docs/screenshots/mobile-fa.png) |

## Run it

Requires Node 22+ and pnpm 9.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000> — it redirects to `/en`; Persian (right-to-left) is at `/fa`.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Static production build for both locales |
| `pnpm typecheck` | Generate route types and run `tsc` |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest (schema, lane validation, calendars) |
| `pnpm test:e2e` | Playwright flows and axe accessibility checks; run `pnpm build` first (first time: `pnpm exec playwright install chromium`) |
| `pnpm data:audit` | Cross-check terms and Persian names against Wikidata and fetch every source URL. Fails on any open row; `--check` (what CI runs) verifies the last audit covers the committed data |
| `pnpm data:pipeline` | Build every country from Wikidata and the curated files into `data/merged/`, and report which lanes are complete (`--refresh` queries Wikidata again) |
| `pnpm data:build` | Validate the data and emit one content-hashed file per country to `public/data/` (runs before `dev`, `build` and `typecheck`) |
| `pnpm data:borders <file>` | Cut Cliopatria's GeoJSON to the snapshot years in `data/borders/` and link it to the chart's states |
| `pnpm data:events` | Fetch the map's events from Wikidata into `data/events.json` |
| `pnpm data:validate` | Validate every file in `data/merged/` |
| `pnpm fetch:flags` | List flag candidates from Wikidata and Commons in `data/raw/flags.json` |
| `pnpm mirror:flags` | Download the flags the data uses into `public/flags/` (the site serves them itself; withheld flags are skipped) |

## Layout

```
data/overrides/countries/   Curated files: states, lane, offices, ids and corrections
data/policy/                Content-policy lists (withheld symbols)
data/raw/                   Cached Wikidata and Commons responses, one folder per country
data/borders/               World border snapshots, projected and simplified (TopoJSON)
data/events.json            Events on the map, from Wikidata
data/merged/                Pipeline output: the country files the site is built from
messages/                   UI strings: en.json, fa.json
scripts/                    Data pipeline scripts
src/app/[locale]/           Pages; the locale is a root param
src/i18n/                   next-intl routing and request config
src/lib/data/               Zod schemas, validation, queries
src/lib/calendar.ts         Gregorian / Solar Hijri / Lunar Hijri years
```

## Data rules in one minute

- Years are integers; BCE is negative; there is no year 0.
- Ranges are half-open (`start ≤ year < end`); `end: null` means "still current".
- Every record has `sources[]`, and every label exists in English **and** Persian — a missing Persian label fails validation rather than falling back.
- An office term may have `start` equal to `end`: it began and ended within that year (Edward VIII, 1936).
- `office: "leader"` marks a de facto ruler outside the formal offices (Soviet general secretaries, China's paramount leaders); the lane shows these instead of the head of state.
- A lane has no gaps or overlaps. A government that contested the state is `kind: "rival"`, a second state on the same land `kind: "parallel"`; land ruled by another lane's state is `kind: "ruled-by"`; periods without a state are `kind: "no-state"` with a note.

See [CONTRIBUTING.md](docs/CONTRIBUTING.md) for the full guide.

## Found a mistake?

History data is never finished. If a date, name, ruler or flag is wrong:

1. Report a [data error](https://github.com/hashemi42/Synchronic/issues/new?template=data-error.yml) with a source, or
2. Fix it yourself: on Wikidata if it is wrong there, or in `data/overrides/countries/<country>.json`, then run `pnpm data:pipeline` and open a pull request; [CONTRIBUTING](docs/CONTRIBUTING.md) explains how.

Disputed history follows the [content policy](docs/CONTRIBUTING.md#content-policy). Wording or Persian names go in the [translation form](https://github.com/hashemi42/Synchronic/issues/new?template=translation.yml). Bugs go in the [bug form](https://github.com/hashemi42/Synchronic/issues/new?template=bug.yml); security problems are reported privately, see [SECURITY](docs/SECURITY.md). Everyone taking part follows the [code of conduct](docs/CODE_OF_CONDUCT.md).

## Known limitations

- **Search finds heads of state, not every minister.** Prime ministers appear on the cards but cannot be searched for yet.
- **Borders come in snapshots.** The map draws the one nearest to the year; its Sources tab says which. Small or short-lived territories can be missing or coarse, and Austria in 1938–1945 and Greece in 1941–1944 are drawn as the occupying powers held them.
- **The "+1" badge sits in a lane's right column**, not on the lane itself. It counts rival governments and parallel states at the selected year and opens them in place.
- **Real-device touch testing is still pending.** Taps are tested with Playwright's phone emulation (Pixel 7) only.
- **Pinch zoom and touch drag-to-reorder need a physical device.** Both are implemented and keyboard-equivalents are tested, but neither has been tried on real hardware.
- **The chart's detail track has no event dots.** Events are on the map only; the track shows ticks, the cursor and the anchor's reign only.
- **Phones shorter than 704 px (44rem) hide the era strip and detail track** to keep the floating dock compact. The lanes' own axis and the slider cover the same ground.
- **Persian years are Solar Hijri, one per Gregorian year.** A Gregorian year spans two Solar Hijri years; the UI uses the one in force on 1 July (Gregorian − 621). Dates in the data and URLs stay Gregorian.

## Licences

Code is [MIT](LICENSE). Data is licensed separately — curated data is CC BY-SA 4.0, Wikidata-derived data is CC0, and the borders are adapted from [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (Seshat Global History Databank, CC BY 4.0); see [DATA_LICENSE](DATA_LICENSE).

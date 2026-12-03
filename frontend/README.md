# NYC crime forecast: frontend

The dashboard for the Group 3 "Crime in USA" project. It shows the NYPD where
crime is expected to be above or below usual over the next three days, based
on the weather.

![The dashboard with Friday selected, the 70th Precinct opened and a tooltip on the 112th](docs/screenshot.png)

It is a **React** app written in **TypeScript** and built with **Vite**. It
talks to your webserver through two JSON endpoints (`/api/forecast` and
`/api/correlations`). Until the webserver exists it runs on **demo data**
generated in the browser, so you can work on it today.

| Requirement | Where it is in the dashboard |
| --- | --- |
| F1: live weather from New York | "Weather right now" panel, including whether it pushes today's prediction up or down |
| F2: map of predicted crime, updated every 5 minutes, at least borough level | The map: precinct or borough view, colored by change from usual or by expected crimes |
| F3: correlation between weather and crime | "How weather relates to crime" panel |
| F4: report of predicted crime from the weather forecast | "Create report" button: a printable 3-day report, saved as PDF, plus a CSV download |
| NF1: the interface updates every 5 minutes | Automatic refresh every 5 minutes, a status pill in the header and a warning when predictions stop arriving |

Other things it does: switch day (Today, Tomorrow, the day after) with the
buttons or the forecast tiles, filter by offense level (felonies,
misdemeanors, violations), click an area for a 3-day breakdown, a "Where to
add patrols" ranking, auto-written key insights, °F/°C, a layout for phones,
and clear error messages that tell you exactly which field the webserver got
wrong.

The other guides:

- [docs/INTEGRATION.md](docs/INTEGRATION.md): connecting the real webserver, and deploying (Docker, or served by the webserver)
- [docs/API.md](docs/API.md): the exact JSON the webserver must send (the contract)

---

## Contents

1. [Quick start](#1-quick-start)
2. [Step by step, for your first time with Node, React and Vite](#2-step-by-step-for-your-first-time-with-node-react-and-vite)
3. [How the code is organised](#3-how-the-code-is-organised)
4. [React and Vite in ten minutes](#4-react-and-vite-in-ten-minutes)
5. [Common changes](#5-common-changes)
6. [Settings (.env files)](#6-settings-env-files)
7. [Commands](#7-commands)
8. [Troubleshooting](#8-troubleshooting)
9. [Map data and credits](#9-map-data-and-credits)

---

## 1. Quick start

If you have used Node before:

```bash
cd frontend
npm ci          # install the exact library versions from package-lock.json
npm run dev     # start the dev server
```

Open **http://localhost:5173**. You should see the dashboard with demo data.

---

## 2. Step by step, for your first time with Node, React and Vite

### Step 1: Install Node.js

Node.js runs JavaScript outside the browser. Vite (the tool that builds and
serves the app) runs on it, and **npm**, which comes with Node, downloads the
libraries the app uses. You need **Node.js 20.19 or newer** (22 or 24 is ideal).

**Windows**

1. Go to https://nodejs.org and download the **LTS** installer (`.msi`).
2. Run it and keep the default options.
3. **Close and reopen** your terminal (PowerShell or Windows Terminal), so it
   picks up the new `node` and `npm` commands.

Or in PowerShell: `winget install OpenJS.NodeJS.LTS`, then reopen the terminal.

**macOS**: download the LTS installer from https://nodejs.org, or with
Homebrew run `brew install node`.

**Linux**: your distribution's package is often too old. Use **nvm**: install
it with the one-line command at https://github.com/nvm-sh/nvm, reopen the
terminal, then run `nvm install --lts`.

Check that it worked:

```bash
node -v     # should print v20.19 or higher, e.g. v24.11.0
npm -v      # should print a version number, e.g. 11.6.0
```

> **Windows: "running scripts is disabled on this system"?** PowerShell blocks
> npm's script by default on some machines. Run this once and reopen PowerShell:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

### Step 2: Put the folder in your repository

The zip contains one folder, `frontend/`. Put it at the top level of your Git
repository, next to the other parts of the system:

```
your-project/                  <- your Git repository
├── ingestion/                 <- whatever you already have (examples)
├── spark-jobs/
├── webserver/                 <- the webserver you build next
├── frontend/                  <- THIS FOLDER
│   ├── README.md              <- this file
│   ├── package.json
│   ├── src/
│   └── ...
└── docker-compose.yml         <- if you use one (see docs/INTEGRATION.md)
```

Unzip it into the repository folder:

- **Windows**: right-click the zip, choose **Extract All...**, and pick your
  repository folder. Or in PowerShell, from inside the repository folder:
  `Expand-Archive path\to\frontend.zip -DestinationPath .`
- **macOS / Linux**: from inside the repository folder: `unzip path/to/frontend.zip -d .`

Check that you now have `your-project/frontend/package.json` (not
`your-project/frontend/frontend/package.json`).

Then commit it:

```bash
cd your-project
git add frontend
git commit -m "Add frontend dashboard"
git push
```

What goes into Git and what doesn't is already set up in `frontend/.gitignore`:

| Commit it | Never commit it (ignored automatically) |
| --- | --- |
| `src/`, `public/`, `docs/`, `nginx/` | `node_modules/` (the downloaded libraries, about 150 MB) |
| `package.json` **and** `package-lock.json` | `dist/` (the build output) |
| `.env.example`, `.env.production` | `.env.local` (each person's own settings) |
| `Dockerfile`, `.dockerignore`, config files | |

`package-lock.json` records the exact version of every library, so everyone
in the group (and Docker) installs the same ones. Always commit it.

### Step 3: Install the libraries

Open a terminal **in the `frontend` folder** (all `npm` commands must run from
the folder that contains `package.json`):

```bash
cd your-project/frontend
npm ci
```

`npm ci` reads `package-lock.json` and downloads exactly those versions into a
new `node_modules/` folder. It takes a minute the first time. You only need to
run it again when `package.json` changes, for example after pulling a
teammate's change that adds a library.

> `npm ci` vs `npm install`: `npm ci` installs exactly what the lock file says
> and never changes it, so use it for setting up. Use `npm install <name>`
> when you deliberately add a new library; that updates both files, which you
> then commit.

### Step 4: Start the dev server and open the dashboard

```bash
npm run dev
```

You'll see something like:

```
  VITE v8.4.1  ready in 130 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose
```

Open **http://localhost:5173** in your browser. You should see:

- the map of New York with the precincts colored blue (below usual), grey
  (as usual) or red (above usual)
- **"Demo data"** in the header, and a note saying the data is generated in the browser
- the three day tiles, live weather, insights, chart, ranking and correlations on the right

Try it: click **Tomorrow**, click a precinct, hover over the map, switch to
**Boroughs**, untick **Violations**, press **Create report**.

The terminal must stay open while you work. **Ctrl+C** stops the server.

**Hot reload:** while `npm run dev` runs, every file you save shows up in the
browser right away, without reloading the page.

**See it on your phone:** run `npm run dev -- --host` and open the "Network"
address it prints on a phone on the same Wi-Fi.

### Step 5: Make your first change

1. Open the `frontend` folder in your editor. VS Code is a good choice; it
   understands TypeScript and React without extra setup.
2. Open `src/config.ts` and change `APP_TITLE` to something else.
3. Save. The title in the browser changes immediately.

### Step 6: Run the checks

```bash
npm test             # unit tests, including the API contract
npm run typecheck    # TypeScript: catches typos and wrong types
npm run lint         # code-quality rules
```

All three should finish without errors. `npm test` also checks that the demo
data and the examples in `docs/examples/` still match the API contract, so if
someone changes the contract and forgets the docs, a test fails.

### Step 7: Build the production version

```bash
npm run build
```

This checks the types and then writes the finished website into `dist/`: one
`index.html`, plus JavaScript, CSS, fonts and the map files. Those are plain
static files that any web server can host. A production build uses the real
webserver by default (`.env.production` sets `VITE_API_MODE=live`).

To look at the production build locally:

```bash
npm run preview      # serves dist/ on http://localhost:4173
```

It forwards `/api` to your webserver like the dev server does. If the
webserver isn't running yet, open http://localhost:4173/?mode=mock to see the
build with demo data.

How to deploy `dist/` for real, with Docker or from your webserver, is in
[docs/INTEGRATION.md](docs/INTEGRATION.md).

---

## 3. How the code is organised

```
frontend/
├── index.html                  The page shell. Vite injects the app into <div id="root">
├── package.json                Libraries and the npm commands (scripts)
├── package-lock.json           Exact library versions (commit it)
├── vite.config.ts              Vite settings, incl. the /api proxy to the webserver
├── tsconfig*.json              TypeScript settings (app, tests, config files)
├── .env.example                All settings, documented. Copy to .env.local
├── .env.production             Settings for `npm run build` (live data)
├── Dockerfile                  Builds the app and serves it with nginx
├── nginx/default.conf.template nginx settings: serves the files, forwards /api
├── public/                     Copied into the build as-is
│   ├── favicon.svg
│   └── geo/
│       ├── precincts.geojson   Precinct boundaries (77 precincts, 2019)
│       └── boroughs.geojson    Borough boundaries
├── docs/
│   ├── API.md                  The JSON contract with the webserver
│   ├── INTEGRATION.md          Connecting the webserver and deploying
│   ├── screenshot.png
│   └── examples/
│       ├── forecast.json       A complete, valid /api/forecast response
│       ├── correlations.json   A complete, valid /api/correlations response
│       └── fake_webserver.py   A tiny FastAPI server that serves the two examples
└── src/
    ├── main.tsx                Starts React and loads the CSS
    ├── App.tsx                 The whole page: holds the state, passes data down
    ├── config.ts               Title, refresh interval, API mode, map tiles
    ├── index.css               All styles (colors are CSS variables at the top)
    ├── env.d.ts                Lists the VITE_* settings for TypeScript
    ├── api/
    │   ├── types.ts            THE CONTRACT: the shape of both responses (zod schemas)
    │   ├── client.ts           Fetches /api/... and explains any problem
    │   ├── mock.ts             Generates demo data with the same shape
    │   └── contract.test.ts    Tests that mock data and docs/examples match the contract
    ├── hooks/
    │   ├── usePolling.ts       Fetch now, then every 5 minutes; retry after errors
    │   ├── useGeoData.ts       Loads the map boundaries once
    │   └── useStoredState.ts   Remembers °F/°C in the browser
    ├── lib/                    Plain functions, no React (easy to test)
    │   ├── aggregate.ts        API data -> rows per precinct/borough, totals, % change
    │   ├── colors.ts           Map color scales and chart colors
    │   ├── dates.ts            New York dates, "Today"/"Tomorrow", times
    │   ├── format.ts           Numbers, percentages, °F/°C, inches/mm, mph/km/h
    │   ├── geo.ts              Precinct names, borough lookup, reading GeoJSON files
    │   ├── insights.ts         Writes the "What stands out" sentences
    │   ├── labels.ts           Offense level names
    │   ├── report.ts           CSV export
    │   ├── status.ts           Works out "Live", "Delayed", "Offline", ...
    │   ├── weather.ts          Weather codes -> labels and icons
    │   └── lib.test.ts         Tests for the functions above
    └── components/             The pieces of the page
        ├── Header.tsx          Title, status pill, °F/°C, refresh, "Create report"
        ├── FilterBar.tsx       Day, areas, color mode, offense levels
        ├── StatusBanner.tsx    Error, delay and demo messages
        ├── CrimeMap.tsx        The Leaflet map, tooltips, labels, selection
        ├── MapLegend.tsx       Legend in the corner of the map
        ├── AreaDetails.tsx     Card for the clicked precinct or borough
        ├── ForecastDays.tsx    The three day tiles (click to switch day)
        ├── LiveWeatherPanel.tsx  Weather right now and its effect (F1)
        ├── InsightsPanel.tsx   "What stands out"
        ├── TrendPanel.tsx      Expected vs. usual line chart, with table view
        ├── AreaRanking.tsx     "Where to add patrols"
        ├── CorrelationsPanel.tsx  Weather vs. crime correlations (F3)
        ├── ReportView.tsx      Printable report and CSV (F4)
        └── common.tsx          Small shared pieces: panels, buttons, icons
```

### How data moves through the app

```
 webserver ──JSON──> api/client.ts ──> hooks/usePolling.ts ──> App.tsx ──props──> components
 (or api/mock.ts)    checks it against    fetches every 5 min     holds what the      only display
                     api/types.ts         keeps the last good     person selected     what they get
                                          data on errors          (day, filters...)
```

Data flows one way: **down** from `App.tsx` into components as props. When
someone clicks something, the component calls a function it got from `App`
(for example `onSelectDay`), `App` updates its state, and React redraws what
changed.

---

## 4. React and Vite in ten minutes

### Vite

Vite is the build tool. It does two jobs:

- **`npm run dev`** starts a development server. It serves `index.html`, which
  loads `src/main.tsx`; Vite translates TypeScript and JSX for the browser on
  the fly and pushes changes to the page as you save.
- **`npm run build`** bundles everything into a few optimised files in `dist/`.

Files in `public/` are copied as they are (that's why the map boundaries live
there). Settings whose names start with `VITE_` are copied into the app when
the dev server starts or the build runs (see [section 6](#6-settings-env-files)).
In `vite.config.ts`, the **proxy** forwards every request to `/api/...` to the
webserver, so the browser only ever talks to one address.

### React

React builds the page out of **components**. A component is a function that
returns what it should look like, written in **JSX** (HTML-like syntax inside
TypeScript). Look at `src/components/InsightsPanel.tsx`:

```tsx
export function InsightsPanel({ insights }: { insights: Insight[] }) {
  return (
    <Panel title="What stands out">
      <ul className="insights">
        {insights.map((insight) => (
          <li key={insight.text}>{insight.text}</li>
        ))}
      </ul>
    </Panel>
  );
}
```

- **Props** are a component's inputs: `insights` is passed in by `App.tsx`
  as `<InsightsPanel insights={insights} />`.
- `{ ... }` inside JSX runs TypeScript, e.g. `{insight.text}`.
- Lists are made with `.map(...)`, and every item needs a unique `key`.
- It's `className`, not `class`.

**State** is data that changes while the page is open. It lives in `App.tsx`:

```tsx
const [dayIndex, setDayIndex] = useState(0);   // 0 = today
```

`dayIndex` is the current value; calling `setDayIndex(2)` stores a new value
and React redraws everything that depends on it. That's the whole trick: you
never change the page directly, you change state and React updates the page.

**Derived values** are calculated from state with `useMemo`, which only
recalculates when its inputs change:

```tsx
const rows = useMemo(() => buildAreaRows(day, view, levels), [day, view, levels]);
```

**Effects** (`useEffect`) are for talking to the outside world after React
has drawn the page: fetching data, timers, listening to events. See
`src/hooks/usePolling.ts`, which fetches the forecast, sets a 5-minute timer,
and cleans the timer up when it is no longer needed.

**Hooks** are functions whose names start with `use` (`useState`,
`useEffect`, or your own like `usePolling`). Call them at the top level of a
component, never inside an `if` or a loop.

### TypeScript

TypeScript is JavaScript with types. The types for the API data come from the
contract in `src/api/types.ts`, so if you misspell a field (`row.predcited`)
or pass the wrong thing, your editor underlines it and `npm run typecheck`
fails before anything reaches the browser.

### The libraries

| Library | What it does here | Docs |
| --- | --- | --- |
| react, react-dom | Components and state | https://react.dev/learn |
| leaflet, react-leaflet | The map | https://leafletjs.com, https://react-leaflet.js.org |
| recharts | The line chart | https://recharts.org |
| zod | Checks the webserver's JSON against the contract | https://zod.dev |
| lucide-react | Icons | https://lucide.dev |
| @fontsource-variable/public-sans | The font, bundled (no Google Fonts request) | https://public-sans.digital.gov |
| vitest | Tests | https://vitest.dev |
| oxlint | Lint rules | https://oxc.rs |

---

## 5. Common changes

**Change the title or subtitle.** `src/config.ts`, `APP_TITLE` and `APP_SUBTITLE`.

**Refresh more or less often.** Set `VITE_REFRESH_SECONDS` in `.env.local`
(for example `20` to watch the refresh happen while testing), then restart
`npm run dev`.

**Show a new field from the webserver**, for example the chance of rain per day:

1. `src/api/types.ts`: add it to the schema, e.g. in `dailyWeather`:
   `precipitationProbability: z.number().min(0).max(100).optional(),`
2. `docs/API.md`: add a row to the table, so the webserver team knows.
3. `src/api/mock.ts`: give the demo data a value for it (in `demoDay`).
4. Show it, e.g. in `src/components/ForecastDays.tsx`:
   `{day.weather.precipitationProbability !== undefined && <span>{day.weather.precipitationProbability}% chance of rain</span>}`
5. Run `npm test` and `npm run typecheck`.

TypeScript knows the new field as soon as you save `types.ts`, so your editor
autocompletes it.

**Add a new panel to the right-hand column.** Create
`src/components/MyPanel.tsx` (copy `InsightsPanel.tsx` as a start), import it
in `App.tsx`, and put `<MyPanel ... />` inside `<aside className="rail">`
where you want it.

**Change the map colors.** `src/lib/colors.ts`. The color steps are
documented there; `CHART_COLORS` holds the chart colors, and the CSS
variables at the top of `src/index.css` hold the rest.

**Use the CARTO dark map instead of darkened OpenStreetMap.** Since
September 2026 CARTO's map tiles need a free key: get one at
https://carto.com/basemaps/apikey (no account needed), then in `.env.local`:
`VITE_BASEMAP=carto` and `VITE_CARTO_API_KEY=your-key`. CARTO's free tier is
meant for non-commercial use like this project; keep the attribution visible.

**Use the newest precinct boundaries (with the 116th Precinct).** See
[section 9](#9-map-data-and-credits).

**Predict per borough only.** No frontend change needed: if the webserver
sends `"precinct": null` with one row per borough, the "Precincts" button
greys out and the map shows boroughs. See [docs/API.md](docs/API.md).

---

## 6. Settings (.env files)

Settings live in `.env` files in the `frontend` folder. Copy `.env.example`
to `.env.local` and change what you need:

```bash
cp .env.example .env.local                 # macOS / Linux
Copy-Item .env.example .env.local          # Windows PowerShell
```

`.env.local` is ignored by Git, so everyone can have their own. **Restart
`npm run dev` after changing it.**

| Setting | Default | What it does |
| --- | --- | --- |
| `VITE_API_MODE` | `mock` (dev), `live` (build) | `mock`: demo data made in the browser. `live`: call the webserver. |
| `API_PROXY_TARGET` | `http://localhost:8000` | Dev and preview server only: where `/api/...` is forwarded. |
| `VITE_API_BASE_URL` | empty | Leave empty. Only set a full URL if the webserver is on another address and allows CORS. |
| `VITE_REFRESH_SECONDS` | `300` | How often the forecast is fetched again (NF1: 5 minutes). |
| `VITE_RETRY_SECONDS` | `30` | How soon to try again after a failed request. |
| `VITE_STALE_AFTER_SECONDS` | `900` | Warn when the newest predictions are older than this. |
| `VITE_BASEMAP` | `osm` | Map tiles: `osm`, `carto` (needs a key) or `none`. |
| `VITE_CARTO_API_KEY` | empty | Key for `VITE_BASEMAP=carto`. |

Good to know:

- Settings starting with `VITE_` end up **inside the JavaScript** that every
  visitor downloads. Never put a password in one. (A CARTO key is fine; it is
  meant to be public.)
- Which file wins: `.env.production` (for builds) and `.env.local` override
  `.env`, and variables set in the terminal override all files.
- You can switch the data source for one visit without rebuilding: add
  `?mode=mock` or `?mode=live` to the address.

---

## 7. Commands

Run these in the `frontend` folder.

| Command | What it does |
| --- | --- |
| `npm ci` | Install the libraries exactly as in `package-lock.json` |
| `npm run dev` | Dev server with hot reload on http://localhost:5173 |
| `npm run build` | Check types, then build the production files into `dist/` |
| `npm run preview` | Serve `dist/` on http://localhost:4173 |
| `npm test` | Run the tests once |
| `npx vitest` | Run the tests and re-run them whenever you save |
| `npm run typecheck` | TypeScript check only |
| `npm run lint` | Lint check |

---

## 8. Troubleshooting

| What you see | What to do |
| --- | --- |
| `node` or `npm` is "not recognized" / "command not found" | Node isn't installed, or the terminal was opened before installing it. Reopen the terminal; check with `node -v`. |
| PowerShell: "running scripts is disabled on this system" | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, then reopen PowerShell. |
| "Vite requires Node.js version 20.19+ or 22.12+" | Install a newer Node (step 1). |
| `npm ci` complains about `package-lock.json` | Make sure you are in the `frontend` folder. If the lock file is really out of date, run `npm install` once and commit the updated lock file. |
| `npm run dev` prints a different port, like 5174 | Something else uses 5173 (often another dev server). Use the address it prints, or stop the other one. |
| "Found another Vite dev process for this project" | A dev server for this folder is already running, maybe in another terminal. Use that one or stop it with Ctrl+C. |
| A change in `.env.local` does nothing | Restart `npm run dev`. `VITE_*` values are read only at start. |
| The areas show, but no streets underneath | The map tiles couldn't load (no internet, or a firewall). The dashboard still works; set `VITE_BASEMAP=none` to hide the tile layer. |
| The map says "API KEY REQUIRED" | You chose `VITE_BASEMAP=carto` without a valid key. Add `VITE_CARTO_API_KEY`, or go back to `osm`. |
| Some areas are dark grey ("No prediction") | The webserver sent no row for those precinct numbers. Check the precinct numbers and see section 9. |
| Every request shows up twice in the browser's Network tab | Only in development: React's StrictMode runs effects twice to catch bugs. A production build sends each request once. |
| A red banner about the webserver | It tells you what's wrong (not running, wrong address, wrong field...). See the table in [docs/INTEGRATION.md](docs/INTEGRATION.md#step-4-fix-what-the-red-banner-tells-you). |
| A yellow "newest predictions were made at..." banner | The webserver answers, but `generatedAt` is more than 15 minutes old: new predictions aren't arriving. Check the Spark streaming job and Kafka. |
| The page is blank | Open the browser's developer tools (F12), tab **Console**, and read the first red error. |

---

## 9. Map data and credits

**Precinct boundaries** (`public/geo/precincts.geojson`): the NYC Department
of City Planning's police precinct boundaries as of 2019 (77 precincts, taken
from the open `nycgeo` package), converted to longitude/latitude and
simplified to 250 kB. **Borough boundaries** (`public/geo/boroughs.geojson`):
from the NYC Health Department's `NYC_geography` repository, simplified.

These 2019 precincts match the precinct numbers in the historic NYPD complaint
data your model is trained on (`ADDR_PCT_CD`). Since 19 December 2024 there is
also a **116th Precinct** in south-east Queens, carved out of the 105th and
113th. If your data uses it:

1. Download the current boundaries from NYC Open Data:
   https://data.cityofnewyork.us/d/y76i-bdw7 → **Export** → **GeoJSON**.
2. Save the file as `public/geo/precincts.geojson` (replace the old one). The
   app reads the `precinct` property from the official file as it is.
3. Optional, to make the file smaller (about 2 MB down to 0.3 MB):
   `npx mapshaper public/geo/precincts.geojson -simplify 12% keep-shapes -o force precision=0.00001 public/geo/precincts.geojson`
4. If you also want demo data for it, add `116` to the `PRECINCTS` list in `src/api/mock.ts`.

The borough of a precinct is worked out from its number (1-34 Manhattan,
40-52 Bronx, 60-94 Brooklyn, 100-116 Queens, 120-123 Staten Island).

**Credits**: map tiles © OpenStreetMap contributors (and © CARTO when that
basemap is used); map library Leaflet; icons Lucide; font Public Sans (SIL
Open Font License). The demo data is generated and is not NYPD data.

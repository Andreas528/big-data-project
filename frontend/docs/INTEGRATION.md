# Connecting the webserver and deploying the frontend

This guide picks up when your webserver exists (or is being built). It covers:

1. [How the frontend and the webserver fit together](#how-they-fit-together)
2. [Step 1: Make the webserver send the two responses](#step-1-make-the-webserver-send-the-two-responses)
3. [Step 2: Test the frontend against a fake webserver (optional)](#step-2-test-the-frontend-against-a-fake-webserver-optional)
4. [Step 3: Point the frontend at your webserver](#step-3-point-the-frontend-at-your-webserver)
5. [Step 4: Fix what the red banner tells you](#step-4-fix-what-the-red-banner-tells-you)
6. [Step 5: Deploy](#step-5-deploy) (Docker Compose, served by the webserver, or separate servers)
7. [Step 6: Check before the demo](#step-6-check-before-the-demo)

The exact JSON format is in [API.md](API.md). Complete example responses are
in [examples/](examples/).

---

## How they fit together

In your architecture the frontend only ever talks to the webserver. AVRO,
Kafka, Redis and Hive stay behind it:

```
                       Kafka (AVRO)          Report Manager (Hive + Redis)
                            │                            │
                            ▼                            ▼
 Browser ──HTTP──>  [ proxy ] ──>  Webserver  ── GET /api/forecast      (every 5 min)
 (this app)                                    ── GET /api/correlations  (every hour)
```

The browser calls `/api/...` **on the same address the page came from**. Something in
between forwards those calls to the webserver:

| When | What forwards /api to the webserver | Configured with |
| --- | --- | --- |
| `npm run dev` / `npm run preview` | Vite's dev proxy | `API_PROXY_TARGET` in `.env.local` |
| Docker (option A) | nginx in the frontend container | `API_UPSTREAM` in `docker-compose.yml` |
| Served by the webserver (option B) | Nothing: page and API are on the same server | — |

Because the browser never calls a second address, you don't need CORS in the
first two setups, and there's no URL to change between environments.

---

## Step 1: Make the webserver send the two responses

The webserver needs two `GET` endpoints that return JSON:

| Endpoint | What | Fetched |
| --- | --- | --- |
| `/api/forecast` | Predictions per precinct for today and the next two days, the daily weather forecast and the live weather | Every 5 minutes |
| `/api/correlations` | Correlation between each weather parameter and crime | Once an hour |

Field by field, in [API.md](API.md). Where each part probably comes from in
your architecture:

| Field | Comes from |
| --- | --- |
| `days[].areas[].predicted` | MLlib predictions from the Spark Streaming job, published to Kafka (AVRO) |
| `days[].areas[].usual` | Historical average per precinct for that weekday and season: a batch query in Hive, cached in Redis by the Report Manager |
| `days[].weather` | The Open-Meteo daily forecast that the predictions were made from |
| `liveWeather` | The newest message on the live weather Kafka topic |
| `liveWeather.impact` | Spark: the prediction with the live weather compared with the prediction from the forecast alone |
| `generatedAt` | When Spark produced the predictions (not when the webserver answered) |
| `/api/correlations` | A batch job over the historical crime and weather data, via the Report Manager |

A minimal shape for the webserver, in Python with FastAPI (other frameworks
work the same way):

```python
# webserver/app.py (a sketch: your Kafka and Redis code goes where the comments are)
from fastapi import FastAPI

app = FastAPI()

# Kept up to date by a background Kafka consumer (e.g. confluent-kafka + fastavro)
# whenever Spark publishes new predictions or live weather arrives.
latest_forecast = None

@app.get("/api/forecast")
def forecast():
    return latest_forecast            # a dict shaped like docs/examples/forecast.json

@app.get("/api/correlations")
def correlations():
    return report_manager_correlations()   # e.g. read from Redis
```

`docs/examples/fake_webserver.py` is a complete, runnable version of this that
serves the example files.

Points that trip people up:

- **Field names are camelCase** (`generatedAt`, `tempMax`), not the
  snake_case Python and AVRO usually use. Rename when you build the response.
  If you forget, the banner says so: `found "generated_at": use camelCase`.
- **Numbers must be JSON numbers**, not strings (`12.4`, not `"12.4"`).
  Values from pandas or NumPy may need `float(...)` / `int(...)` first.
- **No `NaN`.** It isn't valid JSON. Send `null` (for optional fields) or
  leave the field out. FastAPI refuses to send `NaN` (500 error); Flask sends
  it and the browser can't read it.
- **Dates** are `"YYYY-MM-DD"` in New York time; **timestamps** are ISO 8601,
  ideally UTC with a `Z`: `"2026-12-02T17:25:00Z"`.
- **Units** are metric (°C, mm, cm, km/h), as Open-Meteo sends them. The
  frontend converts to °F/inches/mph itself.
- **Precinct numbers** must match the map: the 77 precincts in
  `public/geo/precincts.geojson`. Rows for other numbers are ignored on the
  precinct map (they still count in the borough view).

---

## Step 2: Test the frontend against a fake webserver (optional)

Before your webserver is finished, you can check the frontend's "live" mode
with a small fake webserver that serves the example files. You need Python 3.

```bash
cd your-project/frontend
pip install fastapi uvicorn
uvicorn --app-dir docs/examples fake_webserver:app --port 8000 --reload
```

Check that it answers: open http://localhost:8000/api/forecast in a browser.
You should see JSON. Leave it running, and continue with step 3. Once your
real webserver works, stop the fake one (Ctrl+C).

The fake one is also a template: the real webserver must answer exactly like it.

---

## Step 3: Point the frontend at your webserver

1. Start your webserver. Note the port it listens on (here 8000) and check
   that http://localhost:8000/api/forecast returns JSON in the browser.

2. In the `frontend` folder, create `.env.local` (if you haven't yet):

   ```bash
   cp .env.example .env.local              # macOS / Linux
   Copy-Item .env.example .env.local       # Windows PowerShell
   ```

3. In `.env.local`, set:

   ```ini
   VITE_API_MODE=live
   API_PROXY_TARGET=http://localhost:8000
   ```

   Change the port if your webserver uses another one. Leave
   `VITE_API_BASE_URL` empty.

4. Restart the dev server (Ctrl+C, then `npm run dev`) and open http://localhost:5173.

5. Check that it worked:
   - The header says **Live** with a green icon, and the demo-data note is gone.
   - Open the browser's developer tools (F12) → **Network** tab → type
     `forecast` in the filter box. You should see `forecast` with status 200.
     Click it and open **Response** to see what your webserver sent.
   - To watch the 5-minute refresh happen sooner, set
     `VITE_REFRESH_SECONDS=20` in `.env.local`, restart, and watch new
     `forecast` requests appear. Set it back to `300` afterwards.

If your webserver runs on another machine (for example a server in your
group), use its address: `API_PROXY_TARGET=http://192.168.1.50:8000`.

---

## Step 4: Fix what the red banner tells you

The frontend checks every response against the contract and says exactly
what's wrong. The common messages:

| The banner says | Cause | Fix |
| --- | --- | --- |
| "The proxy in front of the webserver answered 502 Bad Gateway" | The webserver isn't running, or not on that address/port | Start it; check `API_PROXY_TARGET` (dev) or `API_UPSTREAM` (Docker) |
| "Could not reach ..." | Same, or `VITE_API_BASE_URL` points somewhere unreachable or without CORS | Leave `VITE_API_BASE_URL` empty and use the proxy |
| "/api/forecast answered 404" | The webserver has no route with exactly that path | Serve `/api/forecast` including the `/api` prefix |
| "/api/forecast answered 500" | The webserver crashed while answering | Read the webserver's log; FastAPI gives a 500 for `NaN` values |
| "did not return valid JSON" + "contains NaN" | `NaN` or `Infinity` in the response | Replace them with `null` or drop the field |
| "did not return valid JSON" + "The response is HTML" | The request reached a web page instead of the API | Check the path and the proxy settings |
| "...different format than the frontend expects" | One or more fields are wrong; each is listed, e.g. `days[0].areas[2].predicted.felony: expected number, received string` | Fix exactly those fields; compare with `docs/examples/forecast.json` |
| `generatedAt: ... received undefined (found "generated_at": use camelCase ...)` | snake_case field names | Rename to camelCase |
| `days[1].areas[0].borough: must be one of MANHATTAN, BRONX, ...` | An unknown borough name | Use one of the five names (any letter case; "The Bronx" is fine too) |
| Yellow: "The newest predictions were made at ..." | The webserver answers, but `generatedAt` is older than 15 minutes | New predictions aren't arriving: check the Spark job and Kafka. Or the webserver sets `generatedAt` wrongly |

While there's an error, the dashboard keeps showing the last good data (if it
had any) and tries again every 30 seconds, plus a **Try again now** button.

---

## Step 5: Deploy

`npm run build` produces static files in `dist/`. Anything that can serve
files can host them; it just also has to get `/api/...` to the webserver.
Pick one option.

### Option A: Docker Compose (recommended if your system runs in Docker)

The `Dockerfile` in the `frontend` folder builds the app and serves it with
nginx, which also forwards `/api/...` to the webserver container.

1. Make sure your webserver is a service in `docker-compose.yml` and listens
   on a port inside the Docker network (8000 below).

2. Add the frontend service to the same `docker-compose.yml`:

   ```yaml
   services:
     webserver:
       build: ./webserver
       # ...your existing settings. The frontend reaches it at http://webserver:8000
       # through Docker's network, so it doesn't need a "ports:" entry for that.

     frontend:
       build: ./frontend
       ports:
         - "8080:80"                            # the dashboard on http://localhost:8080
       environment:
         API_UPSTREAM: http://webserver:8000    # <service name>:<port>, no trailing slash
       depends_on:
         - webserver
   ```

   `webserver` in `API_UPSTREAM` must be the **service name** of your
   webserver in the compose file, and `8000` the port it listens on
   **inside** its container.

3. Build and start it, from the folder with `docker-compose.yml`:

   ```bash
   docker compose up --build -d frontend
   ```

4. Open **http://localhost:8080**. The header should say **Live**.

After changing frontend code, run the same command again to rebuild. To see
nginx's log: `docker compose logs -f frontend`.

Settings that start with `VITE_` are baked in when the image is built. Change
them with build arguments, for example to use CARTO tiles:

```yaml
  frontend:
    build:
      context: ./frontend
      args:
        VITE_BASEMAP: carto
        VITE_CARTO_API_KEY: your-key
```

Without Compose, the same image works with plain Docker:

```bash
cd frontend
docker build -t crime-frontend .
docker run --rm -p 8080:80 -e API_UPSTREAM=http://host.docker.internal:8000 crime-frontend
```

`API_UPSTREAM` must be a name Docker's DNS knows (a service name or
`host.docker.internal` on Docker Desktop) or an IP address. `localhost` won't
work: inside the container it means the container itself. On Linux without
Docker Desktop, use the host's IP on the Docker network, usually
`http://172.17.0.1:8000`.

The frontend container starts even while the webserver is still down; the
dashboard shows "could not reach the webserver" and keeps retrying.

### Option B: Let the webserver serve the frontend

One server for both the page and the API. No proxy and no CORS needed.

1. Build the frontend:

   ```bash
   cd frontend
   npm ci
   npm run build
   ```

2. Copy everything inside `frontend/dist/` into a folder the webserver serves,
   for example `webserver/static/`. (Or point the webserver straight at
   `../frontend/dist`.)

3. Serve that folder at `/`, **after** your `/api` routes:

   **FastAPI**
   ```python
   from fastapi.staticfiles import StaticFiles
   # ...all @app.get("/api/...") routes first...
   app.mount("/", StaticFiles(directory="static", html=True), name="frontend")
   ```

   **Flask**
   ```python
   app = Flask(__name__, static_folder="static", static_url_path="")

   @app.get("/")
   def index():
       return app.send_static_file("index.html")
   ```

   **Express (Node.js)**
   ```js
   app.use(express.static(path.join(__dirname, "static")));
   ```

   **Spring Boot**: put the files in `src/main/resources/static/`. They're served at `/` automatically.

4. Open the webserver's address, e.g. http://localhost:8000.

Repeat steps 1 and 2 whenever the frontend changes. Because the build uses
relative paths, it also works from a sub-path such as `/dashboard/`.

### Option C: Separate servers (CORS)

Only if the page and the webserver must live on different addresses and you
can't proxy.

1. Allow the page's address in the webserver. FastAPI:

   ```python
   from fastapi.middleware.cors import CORSMiddleware
   app.add_middleware(
       CORSMiddleware,
       allow_origins=["http://localhost:5173", "https://your-dashboard.example"],
       allow_methods=["GET"],
       allow_headers=["*"],
   )
   ```

2. Build the frontend with the webserver's full address:

   ```bash
   VITE_API_BASE_URL=http://webserver-host:8000 npm run build             # macOS / Linux
   $env:VITE_API_BASE_URL="http://webserver-host:8000"; npm run build     # PowerShell
   ```

3. Host `dist/` anywhere that serves static files.

---

## Step 6: Check before the demo

- [ ] The header says **Live**, not "Demo data" (a build defaults to live; check `.env.local` isn't forcing mock in dev).
- [ ] The Network tab shows a new `forecast` request every 5 minutes (NF1).
- [ ] When Spark produces new predictions, `generatedAt` changes and the map updates by itself within 5 minutes.
- [ ] Stop the Spark job: after 15 minutes the yellow "newest predictions were made at..." warning appears. Start it again: the warning goes away.
- [ ] Stop the webserver: the red banner appears and the last data stays visible; start it again and press **Try again now**.
- [ ] Hover and click a few precincts; the numbers match what Spark produced.
- [ ] **Create report** → **Print or save as PDF** produces a clean report (F4).
- [ ] The correlations panel shows your real numbers (F3).
- [ ] Try it on a phone (`npm run dev -- --host`, or the Docker address from another device).

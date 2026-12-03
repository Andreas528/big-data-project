# API contract: what the webserver sends to the frontend

The frontend makes two requests, both `GET`, both answered with JSON:

| Endpoint | What | How often the frontend asks |
| --- | --- | --- |
| [`/api/forecast`](#get-apiforecast) | Predictions per area for today and the next days, the weather forecast, live weather | Every 5 minutes (NF1), every 30 seconds after an error |
| [`/api/correlations`](#get-apicorrelations) | How each weather parameter relates to crime (F3) | Every hour |

The contract is enforced in code by [`src/api/types.ts`](../src/api/types.ts).
Every response is checked against it, and anything that doesn't match is
reported in the dashboard field by field. Complete valid examples:
[examples/forecast.json](examples/forecast.json) and
[examples/correlations.json](examples/correlations.json). `npm test` checks
that those examples still match the code.

## General rules

- **HTTP 200** with `Content-Type: application/json`. Any other status is
  shown as an error. Add `Cache-Control: no-store` so browsers and proxies
  never serve an old forecast.
- **camelCase** field names, exactly as below.
- **Numbers are JSON numbers**, never strings. Decimals are fine.
- **No `NaN` or `Infinity`** (they aren't valid JSON). Use `null` where the
  table allows it, or leave out optional fields.
- **Dates** (`"date"`) are `"YYYY-MM-DD"` in New York local time.
- **Timestamps** (`...At`) are ISO 8601, preferably UTC: `"2026-12-02T17:55:00Z"`.
- **Units** are metric, like Open-Meteo: temperature °C, precipitation mm,
  snowfall cm, wind km/h, visibility metres. The frontend converts for display.
- **Optional** fields may be left out. The dashboard hides what's missing.
- Extra fields are ignored, so you can add fields before the frontend uses them.

---

## GET /api/forecast

The latest predictions. The response should only change when Spark produces
new predictions or new live weather arrives; the frontend polls it.

### Top level

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `generatedAt` | timestamp | yes | When these predictions were made. The dashboard warns if this is more than 15 minutes old, so set it to when Spark made the prediction, not when the request came in. |
| `modelVersion` | string | no | Shown in the footer and the report, e.g. `"gbt-2026-11-28"`. |
| `liveWeather` | object or `null` | no | The newest live observation. [See below.](#liveweather) |
| `days` | array, 1 to 7 items | yes | One item per forecast day, today first. The dashboard is designed for 3. [See below.](#days) |

### `liveWeather`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `observedAt` | timestamp | yes | When it was measured |
| `location` | string | no | Where, e.g. `"Brooklyn (40.65, -73.95)"` |
| `temperature` | number, °C | yes | |
| `apparentTemperature` | number, °C | no | Feels-like temperature |
| `relativeHumidity` | number, 0–100 | no | % |
| `precipitation` | number ≥ 0, mm | yes | In the last measuring interval |
| `windSpeed` | number ≥ 0, km/h | yes | |
| `windGusts` | number ≥ 0, km/h | no | |
| `visibility` | number ≥ 0, metres | no | |
| `isDay` | boolean | no | Shows a moon icon at night |
| `weatherCode` | integer | no | WMO weather code (Open-Meteo `weather_code`), picks the icon and label |
| `impact` | object or `null` | no | How the live weather changes today's prediction. `null` if you don't compute it. |
| `impact.percent` | number | yes (inside `impact`) | Change of today's predicted total caused by the live weather, compared with the forecast-only prediction. `2.8` = 2.8% more crime, `-1.5` = 1.5% less. |
| `impact.drivers` | array | no | Which parameters caused it: `[{ "label": "Temperature", "percent": 2.1 }, ...]` |

### `days[]`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `date` | `"YYYY-MM-DD"` | yes | The day, in New York time |
| `weather` | object | yes | The daily weather forecast for that day. [See below.](#daysweather) |
| `areas` | array, at least 1 | yes | One item per precinct (or per borough). [See below.](#daysareas) |

### `days[].weather`

| Field | Type | Required | Meaning | Open-Meteo daily variable |
| --- | --- | --- | --- | --- |
| `tempMin` | number, °C | yes | Lowest temperature | `temperature_2m_min` |
| `tempMax` | number, °C | yes | Highest temperature | `temperature_2m_max` |
| `precipitationSum` | number ≥ 0, mm | yes | Total precipitation | `precipitation_sum` |
| `precipitationHours` | number ≥ 0 | no | Hours with precipitation | `precipitation_hours` |
| `snowfallSum` | number ≥ 0, cm | no | Total snowfall | `snowfall_sum` |
| `windSpeedMax` | number ≥ 0, km/h | no | Strongest wind | `wind_speed_10m_max` |
| `weatherCode` | integer | no | WMO code for the icon. Without it, the icon is guessed from rain and snow. | `weather_code` |

### `days[].areas[]`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `precinct` | integer or `null` | yes | NYPD precinct number, as in the complaint data's `ADDR_PCT_CD` (1, 5, ..., 123). `null` if your model predicts per borough only. |
| `borough` | string | yes | `MANHATTAN`, `BRONX`, `BROOKLYN`, `QUEENS` or `STATEN ISLAND`. Any letter case; `"The Bronx"` is accepted. |
| `predicted` | object | yes | Expected number of crimes that day, per offense level: `{ "felony": 10.5, "misdemeanor": 13.2, "violation": 3.5 }` |
| `usual` | object | yes | The historical average for this area on a comparable day (same weekday and season), same shape. The map's "change from usual" is `predicted / usual - 1`. |

The offense levels match the complaint data's `LAW_CAT_CD` (FELONY,
MISDEMEANOR, VIOLATION). All three keys are required; use `0` if there are none.

### Example (trimmed to one day and one precinct)

```json
{
  "generatedAt": "2026-12-02T17:55:00Z",
  "modelVersion": "gbt-2026-11-28",
  "liveWeather": {
    "observedAt": "2026-12-02T17:45:00Z",
    "location": "Brooklyn (40.65, -73.95)",
    "temperature": 7.7,
    "apparentTemperature": 6.3,
    "relativeHumidity": 72,
    "precipitation": 0,
    "windSpeed": 17,
    "windGusts": 27,
    "visibility": 24000,
    "isDay": true,
    "weatherCode": 3,
    "impact": {
      "percent": 2.8,
      "drivers": [{ "label": "Temperature", "percent": 2.8 }]
    }
  },
  "days": [
    {
      "date": "2026-12-02",
      "weather": {
        "tempMin": 0,
        "tempMax": 7,
        "precipitationSum": 2.2,
        "precipitationHours": 11,
        "snowfallSum": 0,
        "windSpeedMax": 35,
        "weatherCode": 61
      },
      "areas": [
        {
          "precinct": 75,
          "borough": "BROOKLYN",
          "predicted": { "felony": 10.48, "misdemeanor": 13.16, "violation": 3.49 },
          "usual": { "felony": 10.54, "misdemeanor": 14.49, "violation": 3.77 }
        }
      ]
    }
  ]
}
```

A real response has 3 days with 77 areas each: see
[examples/forecast.json](examples/forecast.json).

### If your model predicts per borough only

Send one row per borough with `"precinct": null`:

```json
{ "precinct": null, "borough": "BROOKLYN", "predicted": { ... }, "usual": { ... } }
```

The "Precincts" button then greys out and the map shows boroughs. (F2 only
asks for borough level; each borough is a county.) Don't mix precinct rows and
borough rows in one response, or the borough totals count things twice.

---

## GET /api/correlations

How each weather parameter relates to the daily number of crimes, computed
from the historical data. Changes only when you recompute it.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `generatedAt` | timestamp | yes | When it was computed |
| `period.from`, `period.to` | `"YYYY-MM-DD"` | yes | The historical period used |
| `sampleSize` | integer | no | Number of days used |
| `correlations` | array, at least 1 | yes | One item per weather parameter |
| `correlations[].parameter` | string | yes | Machine name, e.g. `"temperature_2m"` (must be unique) |
| `correlations[].label` | string | yes | What the dashboard shows, e.g. `"Temperature"` |
| `correlations[].coefficient` | number, −1 to 1 | yes | Correlation (e.g. Pearson r) between the daily value and the daily number of crimes |
| `correlations[].byLevel` | object | no | The same per offense level: `{ "felony": 0.37, "misdemeanor": 0.49, "violation": 0.43 }` |
| `insights` | array of strings | no | Sentences shown under the chart, e.g. `"Warmer days bring more crime in every borough."` |

### Example (trimmed)

```json
{
  "generatedAt": "2026-11-30T03:00:00Z",
  "period": { "from": "2016-01-01", "to": "2025-12-31" },
  "sampleSize": 3653,
  "correlations": [
    {
      "parameter": "temperature_2m",
      "label": "Temperature",
      "coefficient": 0.46,
      "byLevel": { "felony": 0.37, "misdemeanor": 0.49, "violation": 0.43 }
    },
    {
      "parameter": "snowfall",
      "label": "Snowfall",
      "coefficient": -0.27
    }
  ],
  "insights": ["Rain and snow keep numbers down, mostly by reducing violations."]
}
```

---

## What the frontend does with errors

- Not reachable, error status, invalid JSON or wrong fields: a red banner
  with the reason and the exact fields. It keeps showing the last good data,
  retries after 30 seconds, and has a **Try again now** button.
- `generatedAt` older than 15 minutes: a yellow banner saying predictions
  have stopped arriving.
- `/api/correlations` failing only affects its own panel.

## Changing the contract

When you add or change a field, keep code, docs and examples in step:

1. Change the schema in `src/api/types.ts`.
2. Update this file.
3. Update `src/api/mock.ts` and `docs/examples/*.json`.
4. Run `npm test`: it fails if the examples or the demo data don't match the schema.
5. Tell the webserver side (or the frontend side) in your group.

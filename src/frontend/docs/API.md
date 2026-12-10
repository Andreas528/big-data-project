# API contract: what the webserver sends to the frontend

The frontend makes two requests, both `GET`:

| Endpoint | What | When the frontend asks |
| --- | --- | --- |
| [`/api/forecast`](#get-apiforecast) | The newest `crime_prediction` record from Spark, as JSON | Every 5 minutes (NF1), every 30 seconds after an error |
| [`/api/report.pdf`](#get-apireportpdf) | The report PDF from the report service (F4) | When someone presses **Report (PDF)** |

The contract is enforced in code by [`src/api/types.ts`](../src/api/types.ts).
Every response is checked against it, and anything that doesn't match is
reported in the dashboard field by field. A valid example:
[examples/forecast.json](examples/forecast.json). `npm test` checks that the
example still matches the code.

---

## GET /api/forecast

The webserver answers with the newest `crime_prediction` record that Spark put
on Kafka, **unchanged**: the same nesting and the same field names as the Avro
schema (at the end of this page). With the webserver code in
[INTEGRATION.md](INTEGRATION.md) this happens by itself: the consumer keeps the
newest record, and FastAPI turns it into JSON.

### General rules

- **HTTP 200** with JSON. Any other status is shown as an error.
- **Field names exactly as in the Avro schema** (`generated_at`,
  `offense_levels`, ...). If a field arrives as camelCase (`generatedAt`), the
  error message points that out.
- **Numbers are JSON numbers**, never strings. Decimals are fine.
- **No `NaN` or `Infinity`** (they aren't valid JSON, and FastAPI answers 500).
- **Timestamps** (`generated_at`, `timestamp`): what FastAPI makes from Avro's
  `timestamp-micros`, an ISO 8601 string such as `"2026-12-10T05:00:00+00:00"`.
  The raw Avro number (microseconds since 1970) also works. A timestamp
  without a time zone is read as UTC, as in Avro.
- **Dates** (`date`): `"YYYY-MM-DD"`, the day in New York. The raw Avro number
  (days since 1970) also works.
- **Units** are metric, like Open-Meteo: °C, mm, cm (snowfall), km/h, metres
  (visibility). The frontend converts for display.
- Extra fields are ignored, so Spark can add fields before the frontend uses them.

### Layout

```
generated_at                        when Spark made these predictions
days[]                              3 days, today first
  date
  hours[]                           24 hours per day
    timestamp                       start of the hour
    boroughs[]                      5 boroughs per hour
      borough
      weather {...}                 that hour's weather in that borough
      precincts[]
        precinct
        offense_levels[]
          offense_level, usual, predicted
```

| Field | Type | Meaning |
| --- | --- | --- |
| `generated_at` | timestamp | When Spark made the predictions (not when the webserver answered). The dashboard warns when this is more than 15 minutes old. |
| `days` | array, 1 to 7 items | One item per day. The dashboard is designed for 3. |
| `days[].date` | date | The day, in New York. |
| `days[].hours` | array, at least 1 | One item per hour. The dashboard expects 24 (one per slider step). |
| `days[].hours[].timestamp` | timestamp | The start of the hour. Shown in New York time. |
| `...hours[].boroughs` | array | One item per borough. |
| `...boroughs[].borough` | string | `MANHATTAN`, `BROOKLYN`, `STATEN_ISLAND`, `QUEENS`, `BRONX` or `UNKNOWN`, in any letter case (`"Staten Island"` works too). `UNKNOWN` is skipped, because it has no place on the map. |
| `...boroughs[].weather` | object | The hour's weather in that borough. See below. |
| `...boroughs[].precincts` | array | One item per precinct in that borough. |
| `...precincts[].precinct` | integer | The NYPD precinct number. Must match the map (`public/geo/precincts.geojson`). A number of 0 or less still counts in the borough view. |
| `...precincts[].offense_levels` | array | One item per offense level. |
| `...offense_levels[].offense_level` | string | `FELONY`, `MISDEMEANOR` or `VIOLATION`, in any letter case. Only the first three letters are read, so `Misdemeanour` works too. Other names are ignored. |
| `...offense_levels[].usual` | number | The historical average for this precinct, hour and offense level. The map's "change from usual" is `predicted / usual - 1`. |
| `...offense_levels[].predicted` | number | What the model expects for this precinct, hour and offense level. Negative values count as 0. |

`weather`:

| Field | Type | Meaning |
| --- | --- | --- |
| `latitude`, `longitude`, `timezone` | number, number, string | Where the weather is from (not shown) |
| `temperature` | number, °C | |
| `humidity` | number, % | |
| `precipitation` | number, mm | In this hour |
| `rain` | number, mm | In this hour |
| `snowfall` | number, cm | In this hour |
| `wind_speed` | number, km/h | |
| `wind_gusts` | number, km/h | |
| `visibility` | number, metres | |

### How the dashboard uses it

- **The map and the time slider** show one hour at a time. A precinct's value
  is the sum of the offense levels ticked in the filter bar; a borough's value
  is the sum of its precincts.
- **The day tiles, the chart, the ranking and "What stands out"** use whole
  days: the sum of the day's 24 hours.
- **Weather this hour** shows the borough's weather, or the average of the five
  boroughs. The day tiles show the lowest and highest temperature of the day's
  hours and the total rain and snow. There is no weather code in the schema, so
  the icons are picked from rain, snow and visibility.

### Example (trimmed to one hour, one borough and one precinct)

```json
{
  "generated_at": "2026-12-10T15:00:00+00:00",
  "days": [
    {
      "date": "2026-12-10",
      "hours": [
        {
          "timestamp": "2026-12-11T00:00:00+00:00",
          "boroughs": [
            {
              "borough": "BROOKLYN",
              "weather": {
                "latitude": 40.6782,
                "longitude": -73.9442,
                "timezone": "America/New_York",
                "temperature": 10.2,
                "humidity": 72,
                "precipitation": 0,
                "wind_gusts": 42.3,
                "rain": 0,
                "snowfall": 0,
                "wind_speed": 22.6,
                "visibility": 21431
              },
              "precincts": [
                {
                  "precinct": 75,
                  "offense_levels": [
                    {
                      "offense_level": "FELONY",
                      "usual": 0.482,
                      "predicted": 0.5318
                    },
                    {
                      "offense_level": "MISDEMEANOR",
                      "usual": 0.8241,
                      "predicted": 0.9034
                    },
                    {
                      "offense_level": "VIOLATION",
                      "usual": 0.2488,
                      "predicted": 0.3006
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

A real response has 3 days × 24 hours × 5 boroughs with every precinct. The
example file [examples/forecast.json](examples/forecast.json) has all the days,
hours and boroughs, trimmed to 3 precincts per borough.

### The Avro schema

```json
{
  "type": "record",
  "name": "crime_prediction",
  "namespace": "com.crimeprediction",
  "fields": [
    {
      "name": "generated_at",
      "type": {
        "type": "long",
        "logicalType": "timestamp-micros"
      }
    },
    {
      "name": "days",
      "type": {
        "type": "array",
        "items": {
          "type": "record",
          "name": "day",
          "fields": [
            {
              "name": "date",
              "type": {
                "type": "int",
                "logicalType": "date"
              }
            },
            {
              "name": "hours",
              "type": {
                "type": "array",
                "items": {
                  "type": "record",
                  "name": "hour",
                  "fields": [
                    {
                      "name": "timestamp",
                      "type": {
                        "type": "long",
                        "logicalType": "timestamp-micros"
                      }
                    },
                    {
                      "name": "boroughs",
                      "type": {
                        "type": "array",
                        "items": {
                          "type": "record",
                          "name": "borough_prediction",
                          "fields": [
                            {
                              "name": "borough",
                              "type": {
                                "type": "enum",
                                "name": "borough",
                                "symbols": [
                                  "MANHATTAN",
                                  "BROOKLYN",
                                  "STATEN_ISLAND",
                                  "QUEENS",
                                  "BRONX",
                                  "UNKNOWN"
                                ]
                              }
                            },
                            {
                              "name": "weather",
                              "type": {
                                "type": "record",
                                "name": "weather",
                                "fields": [
                                  {"name": "latitude", "type": "float"},
                                  {"name": "longitude", "type": "float"},
                                  {"name": "timezone", "type": "string"},
                                  {"name": "temperature", "type": "float"},
                                  {"name": "humidity", "type": "int"},
                                  {"name": "precipitation", "type": "float"},
                                  {"name": "wind_gusts", "type": "float"},
                                  {"name": "rain", "type": "float"},
                                  {"name": "snowfall", "type": "float"},
                                  {"name": "wind_speed", "type": "float"},
                                  {"name": "visibility", "type": "int"}
                                ]
                              }
                            },
                            {
                              "name": "precincts",
                              "type": {
                                "type": "array",
                                "items": {
                                  "type": "record",
                                  "name": "precinct_prediction",
                                  "fields": [
                                    {
                                      "name": "precinct",
                                      "type": "int"
                                    },
                                    {
                                      "name": "offense_levels",
                                      "type": {
                                        "type": "array",
                                        "items": {
                                          "type": "record",
                                          "name": "offense_prediction",
                                          "fields": [
                                            {"name": "offense_level", "type": "string"},
                                            {"name": "usual", "type": "float"},
                                            {"name": "predicted", "type": "float"}
                                          ]
                                        }
                                      }
                                    }
                                  ]
                                }
                              }
                            }
                          ]
                        }
                      }
                    }
                  ]
                }
              }
            }
          ]
        }
      }
    }
  ]
}
```

---

## GET /api/report.pdf

The report as a PDF (`Content-Type: application/pdf`). The webserver doesn't
make it: it asks the report service (`http://report:8000/api/report.pdf`),
which builds it from Hive and keeps it in Redis for 15 minutes, and passes the
answer on.

- The frontend shows the PDF in a window over the dashboard, with **Download
  PDF** and **Open in new tab**. It doesn't change or build anything itself.
- It waits up to 120 seconds, because the first report can take a while (Hive).
  nginx in the frontend container waits 120 seconds too.
- Any other status than 200 is shown with the status and FastAPI's `detail`
  text, for example `503: No predictions for the next three days`.

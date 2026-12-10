"""
A tiny stand-in for the real webserver, for testing the frontend in "live" mode
without Kafka, Spark or Hive. It offers the same two endpoints as the real one:

  GET /api/forecast    the example crime_prediction record in this folder
                       (forecast.json), moved so the first day is today
  GET /api/report.pdf  a one-page placeholder PDF (the real one comes from the
                       report service)

See docs/INTEGRATION.md, step 2, for the real webserver.

Run it from the frontend/ folder:

    pip install fastapi uvicorn
    uvicorn --app-dir docs/examples fake_webserver:app --port 8000 --reload

Then open http://localhost:8000/api/forecast to check that it answers.
"""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from fastapi.responses import Response

HERE = Path(__file__).parent
NEW_YORK = ZoneInfo("America/New_York")

app = FastAPI(title="Fake crime forecast webserver")


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


@app.get("/api/forecast")
def forecast() -> dict:
    data = json.loads((HERE / "forecast.json").read_text(encoding="utf-8"))
    today = datetime.now(NEW_YORK).date()
    for offset, day in enumerate(data["days"]):
        date = today + timedelta(days=offset)
        day["date"] = date.isoformat()
        midnight = datetime(date.year, date.month, date.day, tzinfo=NEW_YORK)
        for hour_index, hour in enumerate(day["hours"]):
            hour["timestamp"] = iso(midnight + timedelta(hours=hour_index))
    data["generated_at"] = iso(datetime.now(timezone.utc).replace(microsecond=0))
    return data


def tiny_pdf(lines: list[str]) -> bytes:
    """A valid one-page PDF with a few lines of text, without any PDF library."""

    def escape(text: str) -> str:
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    text = f"BT /F1 20 Tf 72 740 Td ({escape(lines[0])}) Tj /F1 12 Tf"
    for line in lines[1:]:
        text += f" 0 -24 Td ({escape(line)}) Tj"
    text += " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        " /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text)} >>\nstream\n{text}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    pdf = "%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{number} 0 obj\n{body}\nendobj\n"
    xref = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    pdf += "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    pdf += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return pdf.encode("latin-1")


@app.get("/api/report.pdf")
def report_pdf() -> Response:
    made = datetime.now(NEW_YORK).strftime("%Y-%m-%d %H:%M")
    pdf = tiny_pdf([
        "NYC crime forecast (placeholder)",
        "This PDF comes from docs/examples/fake_webserver.py.",
        "The real report is made by the report service from Hive.",
        f"Made {made}, New York time.",
    ])
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": 'inline; filename="crime-report.pdf"'})

"""The report service's API: the report as JSON and as PDF."""
from fastapi import FastAPI
from fastapi.responses import Response

from cache import cached_pdf, save_pdf
from pdf_report import build_pdf
from report import build_report

app = FastAPI()


@app.get("/api/report")
def get_report():
    return build_report()


@app.get("/api/report.pdf")
def get_report_pdf():
    pdf_bytes = cached_pdf()
    cache_status = "HIT"
    if pdf_bytes is None:
        pdf_bytes = build_pdf(build_report())
        save_pdf(pdf_bytes)
        cache_status = "MISS"

    return Response(
        pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="crime-report.pdf"', "X-Cache": cache_status},
    )
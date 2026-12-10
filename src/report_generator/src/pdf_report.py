"""Draws the report as a PDF."""
from fpdf import FPDF

from report import percent


def heading(pdf, text):
    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, text, new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=10)


def table(pdf, rows):
    """The first row is the header."""
    with pdf.table(text_align="LEFT") as t:
        for row in rows:
            cells = t.row()
            for value in row:
                cells.cell(str(value).replace("–", "-"))  # the PDF's built-in font has no "–"


def build_pdf(data):
    """data is the dict from report.build_report(). Returns the PDF as bytes."""
    days = data["days"]

    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, "NYC crime forecast", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=9)
    pdf.cell(0, 5, f"Generated {data['generatedAt']}", new_x="LMARGIN", new_y="NEXT")

    heading(pdf, "Summary")
    for line in data["summary"]:
        pdf.multi_cell(0, 6, f"- {line}", new_x="LMARGIN", new_y="NEXT")

    heading(pdf, "Citywide, day by day")
    table(pdf, [["Day", "Weather", "Temperature", "Precipitation", "Expected", "Usual", "Change"]] + [
        [d["label"], d["weather"], f"{d['tempMin']:.0f} to {d['tempMax']:.0f} °C",
         f"{d['precipitation'] or 0:.1f} mm", d["expected"], d["usual"], percent(d["change"])]
        for d in days
    ])

    heading(pdf, "Change from usual per borough")
    table(pdf, [["Borough"] + [d["label"] for d in days]] + [
        [b["borough"]] + [percent(b["changes"].get(d["date"])) for d in days]
        for b in data["boroughs"]
    ])

    heading(pdf, "Predictions furthest above usual")
    table(pdf, [["Day", "Precinct", "Borough", "Expected", "Usual", "Change"]] + [
        [t["label"], t["precinct"], t["borough"], t["expected"], t["usual"], percent(t["change"])]
        for t in data["furthestAboveUsual"]
    ])

    return bytes(pdf.output())
# -*- coding: utf-8 -*-
"""Actualiza el Word de equipo con la corrida 1000 OT."""
from copy import deepcopy
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Inches, Cm
from docx.oxml import OxmlElement

SRC = r"C:\Users\aaguado\Desktop\informe-equipo-tres-corridas-segunda propuesta.docx"
DST = SRC
IMG = r"C:\Users\aaguado\Desktop\imprendaNicole\imprenta-sistema\tests\k6\reportes\evidencias\mongo-verificacion-1000.png"
OUT_COPY = r"C:\Users\aaguado\Desktop\imprendaNicole\imprenta-sistema\tests\k6\reportes\informe-equipo-tres-corridas-segunda-propuesta.docx"


def set_run(run, text, bold=False, size=11, color=None):
    run.text = text
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = "Calibri"
    if color:
        run.font.color.rgb = color


def clear_para(p):
    for r in list(p.runs):
        r._element.getparent().remove(r._element)


def replace_para(p, text, bold=False, size=11):
    clear_para(p)
    set_run(p.add_run(text), text, bold=bold, size=size)


def set_cell(cell, text, bold=False):
    cell.text = ""
    p = cell.paragraphs[0]
    run = p.add_run(text)
    run.bold = bold
    run.font.size = Pt(10)
    run.font.name = "Calibri"


def add_table_after(paragraph, rows, cols):
    table = paragraph._parent.add_table(rows, cols, paragraph.part.sections[0].page_width)
    # move table XML after paragraph
    tbl = table._tbl
    paragraph._p.addnext(tbl)
    return table


def fill_header_row(table, headers):
    for i, h in enumerate(headers):
        set_cell(table.rows[0].cells[i], h, bold=True)


def main():
    doc = Document(SRC)

    # Meta / pills
    replace_para(doc.paragraphs[4], "Actualizado con 100 + 500 + 1000 OT", bold=True)
    replace_para(doc.paragraphs[5], "Mongo estado↔historial 100% en las tres", bold=True)
    replace_para(
        doc.paragraphs[6],
        "100 OT: corto 30 s · 500 OT: 10 min completo · 1000 OT: 10 min completo · "
        "Latencias p95 < 3 s en todas · Errores HTTP / técnicos fuera de umbral",
    )
    replace_para(
        doc.paragraphs[8],
        "Nota: resultado-equipo-100.txt sigue siendo el corto de 30 s. "
        "Las corridas largas válidas de carga son 500 y 1000 (10 minutos cada una).",
    )

    # Comparativo table row 1000
    t0 = doc.tables[0]
    vals = [
        "1000 OT",
        "k6:equipo:1000",
        "10 min 3 s",
        "Ejecutada completa",
        "17.34%",
        "28.54%",
        "1.13 s",
        "384 ms",
        "986 ms",
        "1000/1000",
    ]
    for i, v in enumerate(vals):
        set_cell(t0.rows[3].cells[i], v, bold=(i == 0))

    # Section 4 title + body
    replace_para(doc.paragraphs[31], "4. Conjunto 1000 — corrida completa (10 min) ★ agregada", bold=True, size=14)
    replace_para(
        doc.paragraphs[32],
        "Duración: 10 m 3.4 s · 4 VUs (admin, cotizador, diseñador, maquinista) · "
        "CSV CPU: cpu-ram-equipo-conjunto-1000.csv (118 muestras)",
    )
    replace_para(
        doc.paragraphs[33],
        "Umbrales: errores_tecnicos 28.54% (135/473) NO · http_req_failed 17.34% (369/2127) NO · "
        "listado p95 1.13 s SÍ · detalle p95 383.79 ms SÍ · actualizar estado p95 986.4 ms SÍ",
    )
    replace_para(
        doc.paragraphs[34],
        "Volumen: HTTP 2 127 (3.53/s) · iteraciones 473 (0.78/s) · ops completadas 338 (0.56/s) · "
        "checks login 1 419/1 419 (100%) · datos 2.4 MB / 767 kB · iteración p95 6.35 s. "
        "Latencias p95: listado 1.13 s · detalle 384 ms · historial 511 ms · estado 986 ms · "
        "avance 457 ms · usuarios 392 ms · HTTP global 847 ms. "
        "CPU % min/avg/p95/máx: 0.00 / 0.04 / 0.18 / 0.33 · "
        "Working set MB: 84.69 / 85.65 / 86.33 / 86.36 · "
        "Memoria paginada MB: 106.65 / 107.41 / 108.43 / 108.43. "
        "Mongo: 1000/1000 coincidencias, 0 discrepancias, COINCIDENCIA 100% OK. "
        "Archivos: resultado-equipo-1000.txt · cpu-ram-equipo-conjunto-1000.csv · "
        "evidencias/mongo-verificacion-1000.png",
    )

    # Comparison section
    replace_para(doc.paragraphs[35], "5. Comparación 100 / 500 / 1000", bold=True, size=14)

    # Expand comparison table: add 1000 column by rewriting cell texts into 5 columns if needed.
    # Current table has 4 cols: Métrica | 100 | 500 | Lectura
    # We'll rewrite as: Métrica | 100 | 500 | 1000 | Lectura by appending text into Lectura col header and shifting content.
    t7 = doc.tables[7]
    # If still 4 columns, encode 1000 into an extended Lectura / add column via cell merge workaround:
    # Simplest robust approach: rewrite rows with "500 | 1000" style in existing 4-col layout.
    headers = ["Métrica", "100 (30 s)", "500 / 1000 (10 min)", "Lectura"]
    for i, h in enumerate(headers):
        set_cell(t7.rows[0].cells[i], h, bold=True)

    rows = [
        ["HTTP fail", "20.47%", "17.24% / 17.34%", "Se estabiliza ~17% en 500 y 1000"],
        ["Errores técnicos", "41.17%", "27.77% / 28.54%", "Similar entre 500 y 1000; lejos del 5%"],
        ["Listado p95", "542 ms", "818 ms / 1.13 s", "Crece con el tamaño; sigue < 3 s"],
        ["Detalle p95", "411 ms", "352 ms / 384 ms", "Estable"],
        ["Actualizar estado p95", "1.26 s", "963 ms / 986 ms", "Cumple en las tres"],
        ["Ops completadas", "30", "351 / 338", "~0.56–0.58 ops/s en corridas de 10 min"],
        ["CPU máx", "n/d", "0.46% / 0.33%", "CPU no es el cuello de botella"],
        ["Integridad Mongo", "100%", "100% / 100%", "Estado OT = historial LogOT"],
    ]
    for ri, row in enumerate(rows, start=1):
        for ci, val in enumerate(row):
            set_cell(t7.rows[ri].cells[ci], val)

    # Conclusions
    replace_para(doc.paragraphs[36], "6. Conclusiones rectificadas", bold=True, size=14)
    replace_para(
        doc.paragraphs[37],
        "Latencia: con 100, 500 y 1000 OT, listado/detalle/estado cumplen el umbral de 3 s. "
        "El listado sí se nota más lento al pasar de 500 a 1000 (818 ms → 1.13 s p95), pero sigue dentro del límite.",
    )
    replace_para(
        doc.paragraphs[38],
        "Errores: el veredicto k6 es FALLIDA por tasa de error (no por lentitud). "
        "En 1000: 17.34% HTTP fail y 28.54% errores técnicos, casi igual que en 500.",
    )
    replace_para(
        doc.paragraphs[39],
        "Integridad: Mongo OK al 100% en 100, 500 y 1000. En 1000: 1000/1000 coincidencias, 0 discrepancias.",
    )
    replace_para(
        doc.paragraphs[40],
        "Recursos: en 1000, CPU máx 0.33% y RAM ~85–86 MB. No limitan la prueba.",
    )
    replace_para(
        doc.paragraphs[41],
        "Para el registro del equipo: con hasta 1000 OT las consultas/avances cumplen tiempo y la integridad "
        "es correcta, pero la calidad funcional bajo concurrencia de 4 roles no aprueba por errores HTTP/técnicos.",
    )
    # Remove old "para registro 500" duplicate by folding into evidences intro
    replace_para(doc.paragraphs[42], "7. Evidencias", bold=True, size=14)
    replace_para(doc.paragraphs[43], "tests/k6/results/resultado-equipo-100.txt (corto 30 s)")
    replace_para(doc.paragraphs[44], "tests/k6/results/resultado-equipo-500.txt (10 min completo)")
    replace_para(doc.paragraphs[45], "tests/k6/results/resultado-equipo-1000.txt (10 min completo)")
    replace_para(doc.paragraphs[46], "tests/k6/results/cpu-ram-equipo-conjunto-500.csv · cpu-ram-equipo-conjunto-1000.csv")
    replace_para(
        doc.paragraphs[47],
        "tests/k6/reportes/evidencias/mongo-verificacion-500.png · mongo-verificacion-1000.png",
    )
    replace_para(doc.paragraphs[48], "Informe HTML: tests/k6/reportes/informe-equipo-tres-corridas.html")

    # Insert Mongo JSON + image after section 4 body (para 34)
    p_img_title = doc.paragraphs[34].insert_paragraph_before(
        'Mongo 1000: { "ordenes_analizadas": 1000, "coincidencias_exactas": 1000, '
        '"porcentaje_coincidencia": "100.00%", "discrepancias_encontradas": 0, '
        '"sin_logs_registrados": 0, "veredicto": "COINCIDENCIA 100% OK" }'
    )
    # The insert_paragraph_before shifts indices; better append image at end of section via run after para 34.
    # Re-open approach: add picture to a new paragraph after 34 using element ordering.
    # Safer: add image at document end under evidencias.
    try:
        last = doc.paragraphs[-1]
        cap = last.insert_paragraph_before(
            "Evidencia captura terminal — verificación Mongo conjunto 1000 OT (1000/1000)."
        )
        img_p = last.insert_paragraph_before("")
        img_p.add_run().add_picture(IMG, width=Inches(6.3))
    except Exception as e:
        print("IMG_WARN", e)

    doc.save(DST)
    doc.save(OUT_COPY)
    print("OK", DST)
    print("OK", OUT_COPY)


if __name__ == "__main__":
    main()

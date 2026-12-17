// Branded Excel / PDF of the report. Built in the browser from exactly what
// the filters currently show, so a file can never disagree with the screen.
import { downloadBlob } from "@/lib/download";
import { formatCarriedOverMark } from "@/lib/carry-over-format";
import {
  cellText,
  formatNumber,
  submissionLists,
  type ReportCell,
  type ReportColumn,
  type ReportRow,
  type SubmissionList,
  type summarize,
} from "./report-logic";

export interface ReportExport {
  courseName: string;
  semester: string;
  lecturerName: string;
  classLabel: string;
  filters: string[];
  columns: ReportColumn[];
  rows: ReportRow[];
  stats: ReturnType<typeof summarize>;
}

const NAVY = "204788";
const GREEN = "73E89C";

export function exportFileName(d: ReportExport, ext: string): string {
  const name = `${d.courseName}-${d.classLabel}-results`;
  return `${name.replace(/[^a-z0-9.-]+/gi, "_").replace(/^_+|_+$/g, "")}.${ext}`;
}

const phaseName = (c: ReportColumn) => (c.phase === "FINAL" ? "Final" : "Midterm");

function tone(c: ReportCell): { fill: string; text: string } | null {
  if (c.state === "missing" || c.state === "started" || c.state === "absent") return { fill: "FEE2E2", text: "B91C1C" };
  if (c.state !== "submitted") return null;
  if (c.mark === null) return { fill: "ECFDF5", text: "047857" };
  const p = (c.mark / c.maximum) * 100;
  if (p >= 80) return { fill: "D1FAE5", text: "047857" };
  if (p >= 50) return { fill: "FEF3C7", text: "92400E" };
  return { fill: "FEE2E2", text: "B91C1C" };
}

async function logo(): Promise<string | null> {
  try {
    const res = await fetch("/siu_logo_mark.png");
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/* ───────────── Excel ───────────── */

export async function buildReportWorkbook(d: ReportExport, logoUrl: string | null) {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  wb.creator = "SAMS";
  wb.created = new Date();
  const image = logoUrl ? wb.addImage({ base64: logoUrl, extension: "png" }) : null;
  const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: `FF${argb}` } });

  // Navy band with the logo on rows 1-3, table header on row 5.
  function sheet(name: string, title: string, widths: number[], header: string[]) {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 5, xSplit: name === "Results" ? 2 : 0 }],
      pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:5" },
    });
    ws.columns = widths.map((width) => ({ width }));
    const last = Math.max(header.length, 6);
    [title, `${d.courseName} · ${d.classLabel}`, `${d.semester} · ${d.lecturerName}`].forEach((text, i) => {
      for (let c = 1; c <= last; c++) ws.getCell(i + 1, c).fill = fill(NAVY);
      const cell = ws.getCell(i + 1, 2);
      cell.value = text;
      cell.font = { name: "Calibri", bold: i === 0, size: i === 0 ? 16 : 11, color: { argb: i === 0 ? "FFFFFFFF" : "FFDCE6F5" } };
      cell.alignment = { vertical: "middle", indent: 1 };
      ws.getRow(i + 1).height = 24;
    });
    if (image !== null) ws.addImage(image, { tl: { col: 0.25, row: 0.2 }, ext: { width: 84, height: 84 } });
    for (let c = 1; c <= last; c++) ws.getCell(4, c).fill = fill(GREEN);
    ws.getRow(4).height = 4;
    const head = ws.getRow(5);
    head.values = header;
    head.height = 34;
    header.forEach((_, i) => {
      const cell = head.getCell(i + 1);
      cell.font = { name: "Calibri", bold: true, color: { argb: `FF${NAVY}` } };
      cell.fill = fill("EAF0F8");
      cell.alignment = { vertical: "middle", wrapText: true, horizontal: i < 4 ? "left" : "center" };
      cell.border = { bottom: { style: "medium", color: { argb: `FF${NAVY}` } } };
    });
    ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: header.length } };
    return ws;
  }

  const carried = d.rows.some((r) => r.student.carriedSubtotal);
  const ws = sheet(
    "Results",
    "Class results report",
    [16, 32, 24, 14, 12, ...d.columns.map(() => 22), 12, 12, 10, ...(carried ? [44, 16] : [])],
    [
      "Student ID",
      "Student name",
      "Class",
      "Group",
      "Submitted",
      ...d.columns.map((c) => `${c.title}\n${phaseName(c)} /${c.maximum}`),
      "Total",
      "Out of",
      "%",
      ...(carried ? ["Carried over (previous class)", "Carried total (separate)"] : []),
    ]
  );
  for (const r of d.rows) {
    const row = ws.addRow([
      r.student.studentNo,
      r.student.studentName,
      r.classLabel,
      r.student.groupName ?? "",
      r.due ? `${r.submitted} of ${r.due}` : "",
      ...d.columns.map((c) => {
        const cell = r.cells[c.key];
        return cell.state === "submitted" && cell.mark !== null ? cell.mark : cellText(cell);
      }),
      r.possible ? Math.round(r.earned * 100) / 100 : "",
      r.possible || "",
      r.percent === null ? "" : Math.round(r.percent * 10) / 10,
      ...(carried
        ? [
            r.student.carriedOver
              .map((s) => `${s.classLabel} (${s.lecturerName}): ${s.marks.map(formatCarriedOverMark).join(", ")}`)
              .join(" | "),
            r.student.carriedSubtotal
              ? `${formatNumber(r.student.carriedSubtotal.earned)} / ${formatNumber(r.student.carriedSubtotal.possible)}`
              : "",
          ]
        : []),
    ]);
    row.eachCell((cell, i) => {
      cell.border = { bottom: { style: "thin", color: { argb: "FFE3E9F2" } } };
      cell.alignment = { vertical: "middle", horizontal: i <= 4 ? "left" : "center", wrapText: i > 4 };
    });
    d.columns.forEach((c, i) => {
      const t = tone(r.cells[c.key]);
      if (!t) return;
      const cell = row.getCell(6 + i);
      cell.fill = fill(t.fill);
      cell.font = { name: "Calibri", size: 11, color: { argb: `FF${t.text}` }, bold: true };
    });
  }

  const lists = submissionLists(d.rows, d.columns);
  for (const [name, title, pick] of [
    ["Not submitted", "Students who did not submit", (l: SubmissionList) => l.notSubmitted],
    ["Submitted", "Students who submitted", (l: SubmissionList) => l.submitted],
  ] as const) {
    const s = sheet(name, title, [16, 32, 24, 32, 12, 24], ["Student ID", "Student name", "Class", "Assignment", "Part", "Mark / status"]);
    for (const list of lists) {
      for (const r of pick(list)) {
        const cell = r.cells[list.column.key];
        s.addRow([
          r.student.studentNo,
          r.student.studentName,
          r.classLabel,
          list.column.title,
          phaseName(list.column),
          cell.state === "submitted" && cell.mark !== null ? cell.mark : cellText(cell),
        ]);
      }
    }
  }
  return wb;
}

export async function downloadReportExcel(d: ReportExport) {
  const wb = await buildReportWorkbook(d, await logo());
  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    exportFileName(d, "xlsx")
  );
}

/* ───────────── PDF ───────────── */

const rgb = (hex: string): [number, number, number] => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

export async function buildReportPdf(d: ReportExport, logoUrl: string | null) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 32;
  const BAND = 70;

  const drawFrame = () => {
    doc.setFillColor(...rgb(NAVY)).rect(0, 0, W, BAND, "F");
    doc.setFillColor(...rgb(GREEN)).rect(0, BAND, W, 3, "F");
    if (logoUrl) {
      doc.setFillColor(255, 255, 255).roundedRect(M, 11, 48, 48, 8, 8, "F");
      doc.addImage(logoUrl, "PNG", M + 4, 15, 40, 40, "siu", "FAST");
    }
    const x = logoUrl ? M + 62 : M;
    doc.setTextColor(255, 255, 255).setFont("helvetica", "bold").setFontSize(15);
    doc.text(doc.splitTextToSize(d.courseName, W - x - 170)[0], x, 32);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(220, 230, 245);
    doc.text(`${d.classLabel}  |  ${d.semester}  |  ${d.lecturerName}`, x, 48);
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(...rgb(GREEN));
    doc.text("RESULTS REPORT", W - M, 32, { align: "right" });
  };
  const margin = { left: M, right: M, top: BAND + 18, bottom: 34 };

  const s = d.stats;
  const summary = [
    `${d.rows.length} student${d.rows.length === 1 ? "" : "s"} listed`,
    s.rate === null ? null : `${Math.round(s.rate)}% handed in (${s.submitted} of ${s.due})`,
    s.average === null ? null : `Average ${s.average.toFixed(1)}%`,
    d.filters.length ? `Filters: ${d.filters.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(70, 85, 110);
  const lines: string[] = doc.splitTextToSize(summary, W - 2 * M);
  doc.text(lines, M, BAND + 20);
  const startY = BAND + 20 + lines.length * 11;

  const showClass = new Set(d.rows.map((r) => r.classId)).size > 1;
  const lead = showClass ? 4 : 3;
  const size = d.columns.length > 10 ? 6 : d.columns.length > 6 ? 7 : 8;
  autoTable(doc, {
    startY,
    margin,
    head: [
      [
        "#",
        "Student",
        ...(showClass ? ["Class"] : []),
        "Submitted",
        ...d.columns.map((c) => `${c.title}\n${phaseName(c)} /${c.maximum}`),
        "Total",
        "%",
      ],
    ],
    body: d.rows.map((r, i) => [
      String(i + 1),
      `${r.student.studentName}\n${r.student.studentNo}`,
      ...(showClass ? [r.classLabel] : []),
      r.due ? `${r.submitted} / ${r.due}` : "-",
      ...d.columns.map((c) => cellText(r.cells[c.key])),
      r.possible ? `${formatNumber(r.earned)} / ${formatNumber(r.possible)}` : "-",
      r.percent === null ? "-" : `${r.percent.toFixed(1)}%`,
    ]),
    styles: { fontSize: size, cellPadding: 4, valign: "middle", halign: "center", lineColor: [227, 233, 242], lineWidth: 0.5 },
    headStyles: { fillColor: rgb("EAF0F8"), textColor: rgb(NAVY), fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 253] },
    columnStyles: { 0: { cellWidth: 24 }, 1: { halign: "left", cellWidth: 130 } },
    rowPageBreak: "avoid",
    didParseCell: (h) => {
      if (h.section !== "body") return;
      const col = d.columns[h.column.index - lead];
      if (!col) return;
      const t = tone(d.rows[h.row.index].cells[col.key]);
      if (!t) return;
      h.cell.styles.fillColor = rgb(t.fill);
      h.cell.styles.textColor = rgb(t.text);
    },
    willDrawPage: drawFrame,
  });

  const pages = doc.getNumberOfPages();
  const printed = new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130, 140, 160);
    doc.text(`Somali International University | SAMS | ${printed}`, M, H - 14);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 14, { align: "right" });
  }
  return doc;
}

export async function downloadReportPdf(d: ReportExport) {
  const doc = await buildReportPdf(d, await logo());
  downloadBlob(doc.output("blob"), exportFileName(d, "pdf"));
}

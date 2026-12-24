import type ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import {
  cellKey,
  dateToExcelSerial,
  inferNumFmtFromRaw,
  numFmtToExcel,
  parseCellKey,
  parseUserInput,
} from "./coords";
import { evaluateWorkbook } from "./engine";
import { formulaToEngine } from "./formulas";
import {
  DEFAULT_COLS,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROWS,
  DEFAULT_ROW_HEIGHT,
  type CellBorders,
  type CellData,
  type CellRange,
  type CellStyle,
  type SheetData,
  type SpreadsheetExt,
  type WorkbookData,
} from "./types";

/**
 * Carrega ExcelJS de forma lazy (não aumenta o bundle inicial do PDF/Word) e
 * compatível tanto com o build browser do Vite quanto com o Vitest em Node.
 */
async function loadExcelJS(): Promise<typeof ExcelJS> {
  const mod = (await import("exceljs")) as unknown as {
    default?: typeof ExcelJS;
    Workbook?: typeof ExcelJS.Workbook;
  };
  return (mod.Workbook ? mod : mod.default) as typeof ExcelJS;
}

/** Cria uma planilha nova em branco (pronta pra editar do zero). */
export function createEmptyWorkbook(fileName = "Planilha.xlsx"): WorkbookData {
  return {
    fileName,
    sourceExt: "xlsx",
    activeSheet: 0,
    sheets: [
      {
        id: "sheet-1",
        name: "Planilha1",
        rows: DEFAULT_ROWS,
        cols: DEFAULT_COLS,
        cells: {},
        colWidths: {},
        rowHeights: {},
        merges: [],
        freezeRows: 0,
        freezeCols: 0,
      },
    ],
  };
}

/** Detecta a extensão de planilha pelo nome ou MIME. */
export function detectSpreadsheetExt(name: string, mimeType: string): SpreadsheetExt {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv") || mimeType === "text/csv" || mimeType === "text/comma-separated-values") {
    return "csv";
  }
  if (lower.endsWith(".xls") || mimeType === "application/vnd.ms-excel") {
    return "xls";
  }
  return "xlsx";
}

/**
 * Abre bytes de uma planilha `.xlsx`, `.xls` ou `.csv` em `WorkbookData`.
 * - `.xlsx`: tenta ExcelJS (preserva cores, bordas, fontes, alinhamento, merges,
 *   larguras, alturas, freeze e fórmulas); se algum arquivo fora do padrão falhar,
 *   cai para SheetJS automaticamente.
 * - `.xls`: SheetJS (valores, fórmulas, merges, larguras).
 * - `.csv`: parser RFC-4180 com detecção automática de delimitador (`;`, `,`, `\t`)
 *   e fallback de encoding UTF-8 -> ISO-8859-1.
 */
export async function parseSpreadsheet(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): Promise<WorkbookData> {
  const ext = detectSpreadsheetExt(fileName, mimeType);
  if (ext === "csv") {
    return parseCsvBytes(bytes, fileName);
  }
  if (ext === "xlsx") {
    // Todo .xlsx válido é um container ZIP (assinatura "PK" = 0x50 0x4B)
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error("Arquivo .xlsx inválido ou corrompido");
    }
    try {
      return await parseXlsxWithExcelJS(bytes, fileName);
    } catch {
      // Fallback robusto pra .xlsx fora do padrão (ex: gerados por ERPs antigos)
      return parseWithSheetJS(bytes, fileName, "xlsx");
    }
  }
  return parseWithSheetJS(bytes, fileName, "xls");
}

/** Extrai cor #RRGGBB de um objeto Color do ExcelJS (argb). */
function argbToHex(argb?: string): string | undefined {
  if (!argb || typeof argb !== "string") return undefined;
  const clean = argb.trim().toUpperCase();
  if (/^[0-9A-F]{8}$/.test(clean)) {
    // Ignora transparente total (alpha 00)
    if (clean.startsWith("00")) return undefined;
    return `#${clean.slice(2)}`;
  }
  if (/^[0-9A-F]{6}$/.test(clean)) return `#${clean}`;
  return undefined;
}

/** Extrai o texto/fórmula de uma célula ExcelJS em formato `raw` editável. */
function excelJsCellToRaw(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "VERDADEIRO" : "FALSO";
  if (v instanceof Date) {
    const dd = String(v.getUTCDate()).padStart(2, "0");
    const mm = String(v.getUTCMonth() + 1).padStart(2, "0");
    const yyyy = v.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  if (typeof v === "object") {
    // Fórmula
    if ("formula" in v && typeof v.formula === "string" && v.formula) {
      return v.formula.startsWith("=") ? v.formula : `=${v.formula}`;
    }
    if ("sharedFormula" in v && typeof v.sharedFormula === "string") {
      // Quando sharedFormula não tem fórmula explícita na célula filha, usa o result
      if ("result" in v && v.result !== undefined && v.result !== null) {
        return String(v.result);
      }
      return "";
    }
    // RichText
    if ("richText" in v && Array.isArray(v.richText)) {
      return v.richText.map((part) => part.text ?? "").join("");
    }
    // Hyperlink
    if ("text" in v && typeof v.text === "string") {
      return v.text;
    }
    // Error
    if ("error" in v && typeof v.error === "string") {
      return v.error;
    }
  }
  return String(v);
}

/** Extrai estilo completo de uma célula ExcelJS. */
function excelJsCellToStyle(cell: ExcelJS.Cell): CellStyle | undefined {
  const style: CellStyle = {};
  let has = false;

  if (cell.font) {
    if (cell.font.bold) { style.bold = true; has = true; }
    if (cell.font.italic) { style.italic = true; has = true; }
    if (cell.font.underline) { style.underline = true; has = true; }
    if (cell.font.strike) { style.strike = true; has = true; }
    if (cell.font.size && cell.font.size !== 11) { style.fontSize = cell.font.size; has = true; }
    const fg = argbToHex(cell.font.color?.argb);
    if (fg) { style.color = fg; has = true; }
  }

  if (cell.fill && cell.fill.type === "pattern" && cell.fill.pattern === "solid") {
    const bg = argbToHex(cell.fill.fgColor?.argb);
    if (bg && bg !== "#FFFFFF") { style.bgColor = bg; has = true; }
  }

  if (cell.alignment) {
    const h = cell.alignment.horizontal;
    if (h === "left" || h === "center" || h === "right") {
      style.align = h;
      has = true;
    }
    const va = cell.alignment.vertical;
    if (va === "top" || va === "middle" || va === "bottom") {
      style.valign = va;
      has = true;
    }
    if (cell.alignment.wrapText) {
      style.wrap = true;
      has = true;
    }
  }

  if (cell.border) {
    const b: CellBorders = {};
    if (cell.border.top?.style) b.top = true;
    if (cell.border.right?.style) b.right = true;
    if (cell.border.bottom?.style) b.bottom = true;
    if (cell.border.left?.style) b.left = true;
    if (b.top || b.right || b.bottom || b.left) {
      style.borders = b;
      has = true;
    }
  }

  if (cell.numFmt && cell.numFmt !== "General") {
    const preset = inferNumFmtFromRaw(cell.numFmt);
    if (preset !== "general") {
      style.numFmt = preset;
      has = true;
    }
    style.rawNumFmt = cell.numFmt;
    has = true;
  } else if (cell.value instanceof Date) {
    style.numFmt = "date";
    has = true;
  }

  return has ? style : undefined;
}

/** Parse de referência A1:C3 vinda do ExcelJS (`ws.model.merges`). */
function parseA1Range(ref: string): CellRange | null {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  const colIdx = (letters: string) => {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  return {
    s: { r: Number(m[2]) - 1, c: colIdx(m[1]) },
    e: { r: Number(m[4]) - 1, c: colIdx(m[3]) },
  };
}

async function parseXlsxWithExcelJS(bytes: Uint8Array, fileName: string): Promise<WorkbookData> {
  const Excel = await loadExcelJS();
  const wb = new Excel.Workbook();
  // Passa cópia de ArrayBuffer puro (ExcelJS browser aceita ArrayBuffer)
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  await wb.xlsx.load(buf);

  if (wb.worksheets.length === 0) {
    throw new Error("Planilha sem abas");
  }

  const sheets: SheetData[] = wb.worksheets.map((ws, idx) => {
    const cells: Record<string, CellData> = {};
    const colWidths: Record<number, number> = {};
    const rowHeights: Record<number, number> = {};
    let maxR = 0;
    let maxC = 0;

    // Larguras de colunas (Excel usa unidades de caractere ~7.5px)
    ws.columns?.forEach((col, cIdx) => {
      if (col && typeof col.width === "number" && col.width > 0) {
        colWidths[cIdx] = Math.max(48, Math.min(360, Math.round(col.width * 7.5 + 12)));
      }
    });

    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const r = rowNumber - 1;
      if (r > maxR) maxR = r;
      if (typeof row.height === "number" && row.height > 0) {
        rowHeights[r] = Math.max(24, Math.min(240, Math.round(row.height * 1.333 + 6)));
      }
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const c = colNumber - 1;
        if (c > maxC) maxC = c;
        // Células escravas de merge não duplicam o valor da célula mestre
        if (cell.isMerged && cell.master && cell.master !== cell) {
          const style = excelJsCellToStyle(cell);
          if (style) cells[cellKey(r, c)] = { raw: "", style };
          return;
        }
        const raw = excelJsCellToRaw(cell);
        const style = excelJsCellToStyle(cell);
        if (raw !== "" || style) {
          cells[cellKey(r, c)] = style ? { raw, style } : { raw };
        }
      });
    });

    const merges: CellRange[] = [];
    const rawMerges = (ws.model as { merges?: string[] } | undefined)?.merges ?? [];
    for (const ref of rawMerges) {
      const parsed = parseA1Range(ref);
      if (parsed) merges.push(parsed);
    }

    let freezeRows = 0;
    let freezeCols = 0;
    const view = ws.views?.[0];
    if (view && view.state === "frozen") {
      freezeRows = view.ySplit ?? 0;
      freezeCols = view.xSplit ?? 0;
    }

    return {
      id: `sheet-${idx + 1}`,
      name: ws.name || `Planilha${idx + 1}`,
      rows: Math.max(DEFAULT_ROWS, maxR + 20),
      cols: Math.max(DEFAULT_COLS, maxC + 6),
      cells,
      colWidths,
      rowHeights,
      merges,
      freezeRows,
      freezeCols,
    };
  });

  return {
    fileName,
    sourceExt: "xlsx",
    activeSheet: 0,
    sheets,
  };
}

/** Parser via SheetJS (`xlsx`) para `.xls` antigo e fallback de `.xlsx`. */
function parseWithSheetJS(
  bytes: Uint8Array,
  fileName: string,
  ext: SpreadsheetExt,
): WorkbookData {
  const wb = XLSX.read(bytes, { type: "array", cellFormula: true, cellDates: true });
  if (!wb.SheetNames.length) {
    throw new Error("Planilha sem abas");
  }

  const sheets: SheetData[] = wb.SheetNames.map((name, idx) => {
    const ws = wb.Sheets[name];
    const cells: Record<string, CellData> = {};
    const colWidths: Record<number, number> = {};
    const rowHeights: Record<number, number> = {};
    let maxR = 0;
    let maxC = 0;

    if (ws["!ref"]) {
      const ref = XLSX.utils.decode_range(ws["!ref"]);
      maxR = ref.e.r;
      maxC = ref.e.c;
      for (let r = ref.s.r; r <= ref.e.r; r++) {
        for (let c = ref.s.c; c <= ref.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cell = ws[addr] as XLSX.CellObject | undefined;
          if (!cell) continue;
          let raw = "";
          let style: CellStyle | undefined;
          if (cell.f) {
            raw = cell.f.startsWith("=") ? cell.f : `=${cell.f}`;
          } else if (cell.v instanceof Date) {
            const dd = String(cell.v.getUTCDate()).padStart(2, "0");
            const mm = String(cell.v.getUTCMonth() + 1).padStart(2, "0");
            const yyyy = cell.v.getUTCFullYear();
            raw = `${dd}/${mm}/${yyyy}`;
            style = { numFmt: "date" };
          } else if (typeof cell.v === "boolean") {
            raw = cell.v ? "VERDADEIRO" : "FALSO";
          } else if (cell.v !== undefined && cell.v !== null) {
            raw = String(cell.v);
          }

          if (cell.z && typeof cell.z === "string" && cell.z !== "General") {
            const preset = inferNumFmtFromRaw(cell.z);
            style = { ...(style ?? {}), numFmt: preset !== "general" ? preset : undefined, rawNumFmt: cell.z };
          }
          if (raw !== "" || style) {
            cells[cellKey(r, c)] = style ? { raw, style } : { raw };
          }
        }
      }
    }

    const wsCols = ws["!cols"] as { wch?: number; wpx?: number }[] | undefined;
    wsCols?.forEach((col, cIdx) => {
      if (col?.wpx) colWidths[cIdx] = Math.max(48, Math.min(360, Math.round(col.wpx)));
      else if (col?.wch) colWidths[cIdx] = Math.max(48, Math.min(360, Math.round(col.wch * 7.5 + 12)));
    });

    const merges: CellRange[] = (ws["!merges"] ?? []).map((m) => ({
      s: { r: m.s.r, c: m.s.c },
      e: { r: m.e.r, c: m.e.c },
    }));

    return {
      id: `sheet-${idx + 1}`,
      name,
      rows: Math.max(DEFAULT_ROWS, maxR + 20),
      cols: Math.max(DEFAULT_COLS, maxC + 6),
      cells,
      colWidths,
      rowHeights,
      merges,
      freezeRows: 0,
      freezeCols: 0,
    };
  });

  return {
    fileName,
    sourceExt: ext,
    activeSheet: 0,
    sheets,
  };
}

/** Decodifica CSV em UTF-8 (removendo BOM) com fallback para ISO-8859-1 (comum no Excel BR). */
function decodeCsvText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const text = utf8.includes("\uFFFD")
    ? new TextDecoder("iso-8859-1").decode(bytes)
    : utf8;
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Detecta o delimitador provável (`;`, `,` ou `\t`) nas primeiras linhas do CSV. */
export function detectCsvDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 5).filter((l) => l.trim().length > 0);
  if (sample.length === 0) return ";";
  const candidates = [";", ",", "\t"];
  let best = ",";
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = sample.map((line) => countOutsideQuotes(line, delim));
    const total = counts.reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const consistent = counts.every((c) => c === counts[0]) ? 1.5 : 1;
    const score = total * consistent;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, delim: string): number {
  let inQuotes = false;
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && ch === delim) {
      count++;
    }
  }
  return count;
}

/** Parser RFC-4180 de CSV com suporte a aspas, escapes `""` e quebras internas. */
export function parseCsvRows(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Remove linha vazia sobrando no final
  while (rows.length > 1 && rows[rows.length - 1].every((c) => c === "")) {
    rows.pop();
  }
  return rows;
}

function parseCsvBytes(bytes: Uint8Array, fileName: string): WorkbookData {
  const text = decodeCsvText(bytes);
  const delim = detectCsvDelimiter(text);
  const matrix = parseCsvRows(text, delim);
  const cells: Record<string, CellData> = {};
  let maxC = 0;

  matrix.forEach((cols, r) => {
    if (cols.length - 1 > maxC) maxC = cols.length - 1;
    cols.forEach((raw, c) => {
      if (raw !== "") {
        const parsed = !raw.startsWith("=") ? parseUserInput(raw) : null;
        cells[cellKey(r, c)] = parsed?.detectedFmt
          ? { raw, style: { numFmt: parsed.detectedFmt } }
          : { raw };
      }
    });
  });

  const base = fileName.replace(/\.[^.]+$/, "").slice(0, 31) || "Planilha1";
  return {
    fileName,
    sourceExt: "csv",
    activeSheet: 0,
    sheets: [
      {
        id: "sheet-1",
        name: base,
        rows: Math.max(DEFAULT_ROWS, matrix.length + 20),
        cols: Math.max(DEFAULT_COLS, maxC + 6),
        cells,
        colWidths: {},
        rowHeights: {},
        merges: [],
        freezeRows: 0,
        freezeCols: 0,
      },
    ],
  };
}

/** Converte `#RRGGBB` para ARGB `FFRRGGBB` esperado pelo ExcelJS. */
function hexToArgb(hex?: string): string | undefined {
  if (!hex) return undefined;
  const clean = hex.replace("#", "").trim().toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return `FF${clean}`;
  return undefined;
}

/**
 * Exporta o `WorkbookData` para `.xlsx` via ExcelJS, preservando:
 * - Todas as abas, valores, fórmulas (em padrão OOXML EN) + resultado calculado cacheado
 * - Estilos (negrito, itálico, sublinhado, tachado, tamanho, cor texto/fundo, alinhamento, wrap, bordas, numFmt)
 * - Células mescladas, larguras de colunas, alturas de linhas e painéis congelados
 */
export async function exportWorkbookToXlsx(wbData: WorkbookData): Promise<Blob> {
  const Excel = await loadExcelJS();
  const wb = new Excel.Workbook();
  wb.creator = "PDFBox";
  wb.created = new Date();

  const evaluated = evaluateWorkbook(wbData);

  wbData.sheets.forEach((sheet, sIdx) => {
    const ws = wb.addWorksheet(sheet.name);
    const evalMap = evaluated.sheets[sIdx];

    if (sheet.freezeRows > 0 || sheet.freezeCols > 0) {
      ws.views = [
        {
          state: "frozen",
          ySplit: sheet.freezeRows || undefined,
          xSplit: sheet.freezeCols || undefined,
        },
      ];
    }

    // Larguras de colunas
    for (const [colStr, px] of Object.entries(sheet.colWidths)) {
      const c = Number(colStr);
      if (px !== DEFAULT_COL_WIDTH) {
        ws.getColumn(c + 1).width = Math.max(6, Math.round(((px - 12) / 7.5) * 10) / 10);
      }
    }

    // Alturas de linhas
    for (const [rowStr, px] of Object.entries(sheet.rowHeights)) {
      const r = Number(rowStr);
      if (px !== DEFAULT_ROW_HEIGHT) {
        ws.getRow(r + 1).height = Math.max(15, Math.round(((px - 6) / 1.333) * 10) / 10);
      }
    }

    // Células (valor/fórmula + estilo)
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      const exCell = ws.getCell(r + 1, c + 1);
      const raw = cell.raw;

      if (raw.startsWith("=")) {
        const enFormula = formulaToEngine(raw).slice(1); // ExcelJS guarda fórmula sem '=' inicial
        const ev = evalMap?.get(key);
        let cachedResult: string | number | boolean | { error: ExcelJS.CellErrorValue["error"] } | undefined;
        if (ev && ev.kind !== "empty") {
          if (ev.kind === "error") {
            cachedResult = undefined;
          } else if (ev.value !== null) {
            cachedResult = ev.value;
          }
        }
        exCell.value = cachedResult !== undefined
          ? { formula: enFormula, result: cachedResult }
          : { formula: enFormula };
      } else if (raw !== "") {
        if (cell.style?.numFmt === "text") {
          exCell.value = raw;
        } else {
          const parsed = parseUserInput(raw);
          if (parsed) {
            if (parsed.detectedFmt === "date" || cell.style?.numFmt === "date") {
              // ExcelJS grava Date nativamente como serial de data
              const serial = typeof parsed.value === "number" ? parsed.value : dateToExcelSerial(1970, 1, 1);
              exCell.value = new Date(Math.round((serial - 25569) * 86400 * 1000));
            } else {
              exCell.value = parsed.value;
            }
          } else {
            exCell.value = raw;
          }
        }
      }

      const st = cell.style;
      if (st) {
        const font: Partial<ExcelJS.Font> = {};
        if (st.bold) font.bold = true;
        if (st.italic) font.italic = true;
        if (st.underline) font.underline = true;
        if (st.strike) font.strike = true;
        if (st.fontSize) font.size = st.fontSize;
        const fg = hexToArgb(st.color);
        if (fg) font.color = { argb: fg };
        if (Object.keys(font).length > 0) exCell.font = font;

        const bg = hexToArgb(st.bgColor);
        if (bg) {
          exCell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: bg },
          };
        }

        const alignment: Partial<ExcelJS.Alignment> = {};
        if (st.align) alignment.horizontal = st.align;
        if (st.valign) alignment.vertical = st.valign;
        if (st.wrap) alignment.wrapText = true;
        if (Object.keys(alignment).length > 0) exCell.alignment = alignment;

        if (st.borders) {
          const border: Partial<ExcelJS.Borders> = {};
          const thin: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FF94A3B8" } };
          if (st.borders.top) border.top = thin;
          if (st.borders.right) border.right = thin;
          if (st.borders.bottom) border.bottom = thin;
          if (st.borders.left) border.left = thin;
          if (Object.keys(border).length > 0) exCell.border = border;
        }

        const excelFmt = numFmtToExcel(st.numFmt, st.rawNumFmt);
        if (excelFmt) exCell.numFmt = excelFmt;
      }
    }

    // Células mescladas
    for (const m of sheet.merges) {
      try {
        ws.mergeCells(m.s.r + 1, m.s.c + 1, m.e.r + 1, m.e.c + 1);
      } catch {
        // Ignora merge redundante/sobreposto sem derrubar a exportação
      }
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** Exporta a aba ativa para CSV UTF-8 com BOM e separador `;` (padrão Excel PT-BR). */
export function exportActiveSheetToCsv(wbData: WorkbookData, delim = ";"): Blob {
  const sheet = wbData.sheets[wbData.activeSheet];
  const evaluated = evaluateWorkbook(wbData);
  const evalMap = evaluated.sheets[wbData.activeSheet];

  let maxR = -1;
  let maxC = -1;
  for (const key of Object.keys(sheet.cells)) {
    const { r, c } = parseCellKey(key);
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }

  const lines: string[] = [];
  for (let r = 0; r <= maxR; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxC; c++) {
      const k = cellKey(r, c);
      const val = evalMap?.get(k)?.display ?? sheet.cells[k]?.raw ?? "";
      const needsQuote = val.includes(delim) || val.includes('"') || val.includes("\n");
      cols.push(needsQuote ? `"${val.replace(/"/g, '""')}"` : val);
    }
    lines.push(cols.join(delim));
  }
  return new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
}

import {
  cellKey,
  normalizeRange,
  parseCellKey,
  parseUserInput,
  rangesOverlap,
} from "./coords";
import type { SheetEvalMap } from "./engine";
import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  MAX_COL_WIDTH,
  MAX_ROW_HEIGHT,
  MIN_COL_WIDTH,
  MIN_ROW_HEIGHT,
  type CellData,
  type CellRange,
  type CellStyle,
  type SheetData,
  type SheetSearchHit,
  type WorkbookData,
} from "./types";

function updateSheet(
  wb: WorkbookData,
  sheetIdx: number,
  fn: (s: SheetData) => SheetData,
): WorkbookData {
  const sheets = wb.sheets.map((s, i) => (i === sheetIdx ? fn(s) : s));
  return { ...wb, sheets };
}

function isStyleEmpty(st?: CellStyle): boolean {
  if (!st) return true;
  return Object.values(st).every((v) => {
    if (v === undefined || v === false) return true;
    if (typeof v === "object" && v !== null) {
      return Object.values(v).every((x) => !x);
    }
    return false;
  });
}

/**
 * Define o valor `raw` de uma célula. Se o usuário digitou moeda (`R$ ...`),
 * percentual (`15%`) ou data (`24/12/2026`) e a célula não tinha formato explícito,
 * aplica automaticamente o formato correspondente (como no Google Sheets).
 */
export function setCellRaw(
  wb: WorkbookData,
  sheetIdx: number,
  r: number,
  c: number,
  raw: string,
): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    const key = cellKey(r, c);
    const prev = sheet.cells[key];
    const nextCells = { ...sheet.cells };

    if (raw === "" && isStyleEmpty(prev?.style)) {
      delete nextCells[key];
    } else {
      let nextStyle = prev?.style;
      if (raw && !raw.startsWith("=") && (!nextStyle?.numFmt || nextStyle.numFmt === "general")) {
        const parsed = parseUserInput(raw);
        if (parsed?.detectedFmt) {
          nextStyle = { ...nextStyle, numFmt: parsed.detectedFmt };
        }
      }
      nextCells[key] = nextStyle ? { raw, style: nextStyle } : { raw };
    }

    return {
      ...sheet,
      rows: Math.max(sheet.rows, r + 1),
      cols: Math.max(sheet.cols, c + 1),
      cells: nextCells,
    };
  });
}

/** Aplica patch de estilo a todas as células de um intervalo. */
export function setRangeStyle(
  wb: WorkbookData,
  sheetIdx: number,
  range: CellRange,
  patch: Partial<CellStyle>,
): WorkbookData {
  const n = normalizeRange(range);
  return updateSheet(wb, sheetIdx, (sheet) => {
    const nextCells = { ...sheet.cells };
    for (let r = n.s.r; r <= n.e.r; r++) {
      for (let c = n.s.c; c <= n.e.c; c++) {
        const key = cellKey(r, c);
        const prev = nextCells[key];
        const mergedStyle: CellStyle = { ...(prev?.style ?? {}), ...patch };
        // Remove propriedades explicitamente limpas (undefined)
        for (const k of Object.keys(mergedStyle) as (keyof CellStyle)[]) {
          if (mergedStyle[k] === undefined) delete mergedStyle[k];
        }
        const raw = prev?.raw ?? "";
        if (raw === "" && isStyleEmpty(mergedStyle)) {
          delete nextCells[key];
        } else {
          nextCells[key] = isStyleEmpty(mergedStyle) ? { raw } : { raw, style: mergedStyle };
        }
      }
    }
    return { ...sheet, cells: nextCells };
  });
}

/** Limpa apenas o conteúdo (`raw`) das células no intervalo, preservando estilos (como Del no Sheets). */
export function clearRangeValues(
  wb: WorkbookData,
  sheetIdx: number,
  range: CellRange,
): WorkbookData {
  const n = normalizeRange(range);
  return updateSheet(wb, sheetIdx, (sheet) => {
    const nextCells = { ...sheet.cells };
    for (let r = n.s.r; r <= n.e.r; r++) {
      for (let c = n.s.c; c <= n.e.c; c++) {
        const key = cellKey(r, c);
        const prev = nextCells[key];
        if (!prev) continue;
        if (isStyleEmpty(prev.style)) {
          delete nextCells[key];
        } else {
          nextCells[key] = { raw: "", style: prev.style };
        }
      }
    }
    return { ...sheet, cells: nextCells };
  });
}

/** Insere uma linha vazia em `atRow` (0-based), empurrando linhas >= atRow para baixo. */
export function insertRow(wb: WorkbookData, sheetIdx: number, atRow: number): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    const row = Math.max(0, Math.min(atRow, sheet.rows));
    const nextCells: Record<string, CellData> = {};
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      nextCells[cellKey(r >= row ? r + 1 : r, c)] = cell;
    }

    const nextHeights: Record<number, number> = {};
    for (const [k, h] of Object.entries(sheet.rowHeights)) {
      const r = Number(k);
      nextHeights[r >= row ? r + 1 : r] = h;
    }

    const nextMerges = sheet.merges.map((m) => ({
      s: { r: m.s.r >= row ? m.s.r + 1 : m.s.r, c: m.s.c },
      e: { r: m.e.r >= row ? m.e.r + 1 : m.e.r, c: m.e.c },
    }));

    return {
      ...sheet,
      rows: sheet.rows + 1,
      cells: nextCells,
      rowHeights: nextHeights,
      merges: nextMerges,
      freezeRows: sheet.freezeRows > row ? sheet.freezeRows + 1 : sheet.freezeRows,
    };
  });
}

/** Remove a linha `atRow` (0-based), puxando linhas abaixo para cima. */
export function deleteRow(wb: WorkbookData, sheetIdx: number, atRow: number): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    if (sheet.rows <= 1 || atRow < 0 || atRow >= sheet.rows) return sheet;
    const nextCells: Record<string, CellData> = {};
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (r === atRow) continue;
      nextCells[cellKey(r > atRow ? r - 1 : r, c)] = cell;
    }

    const nextHeights: Record<number, number> = {};
    for (const [k, h] of Object.entries(sheet.rowHeights)) {
      const r = Number(k);
      if (r === atRow) continue;
      nextHeights[r > atRow ? r - 1 : r] = h;
    }

    const nextMerges: CellRange[] = [];
    for (const m of sheet.merges) {
      if (m.s.r === atRow && m.e.r === atRow) continue;
      const sr = m.s.r > atRow ? m.s.r - 1 : m.s.r;
      const er = m.e.r >= atRow ? m.e.r - 1 : m.e.r;
      if (er >= sr && (er > sr || m.e.c > m.s.c)) {
        nextMerges.push({ s: { r: sr, c: m.s.c }, e: { r: er, c: m.e.c } });
      }
    }

    return {
      ...sheet,
      rows: Math.max(1, sheet.rows - 1),
      cells: nextCells,
      rowHeights: nextHeights,
      merges: nextMerges,
      freezeRows: sheet.freezeRows > atRow ? Math.max(0, sheet.freezeRows - 1) : sheet.freezeRows,
    };
  });
}

/** Insere uma coluna vazia em `atCol` (0-based), empurrando colunas >= atCol para a direita. */
export function insertCol(wb: WorkbookData, sheetIdx: number, atCol: number): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    const col = Math.max(0, Math.min(atCol, sheet.cols));
    const nextCells: Record<string, CellData> = {};
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      nextCells[cellKey(r, c >= col ? c + 1 : c)] = cell;
    }

    const nextWidths: Record<number, number> = {};
    for (const [k, w] of Object.entries(sheet.colWidths)) {
      const c = Number(k);
      nextWidths[c >= col ? c + 1 : c] = w;
    }

    const nextMerges = sheet.merges.map((m) => ({
      s: { r: m.s.r, c: m.s.c >= col ? m.s.c + 1 : m.s.c },
      e: { r: m.e.r, c: m.e.c >= col ? m.e.c + 1 : m.e.c },
    }));

    return {
      ...sheet,
      cols: sheet.cols + 1,
      cells: nextCells,
      colWidths: nextWidths,
      merges: nextMerges,
      freezeCols: sheet.freezeCols > col ? sheet.freezeCols + 1 : sheet.freezeCols,
    };
  });
}

/** Remove a coluna `atCol` (0-based), puxando colunas à direita para a esquerda. */
export function deleteCol(wb: WorkbookData, sheetIdx: number, atCol: number): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    if (sheet.cols <= 1 || atCol < 0 || atCol >= sheet.cols) return sheet;
    const nextCells: Record<string, CellData> = {};
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (c === atCol) continue;
      nextCells[cellKey(r, c > atCol ? c - 1 : c)] = cell;
    }

    const nextWidths: Record<number, number> = {};
    for (const [k, w] of Object.entries(sheet.colWidths)) {
      const c = Number(k);
      if (c === atCol) continue;
      nextWidths[c > atCol ? c - 1 : c] = w;
    }

    const nextMerges: CellRange[] = [];
    for (const m of sheet.merges) {
      if (m.s.c === atCol && m.e.c === atCol) continue;
      const sc = m.s.c > atCol ? m.s.c - 1 : m.s.c;
      const ec = m.e.c >= atCol ? m.e.c - 1 : m.e.c;
      if (ec >= sc && (ec > sc || m.e.r > m.s.r)) {
        nextMerges.push({ s: { r: m.s.r, c: sc }, e: { r: m.e.r, c: ec } });
      }
    }

    return {
      ...sheet,
      cols: Math.max(1, sheet.cols - 1),
      cells: nextCells,
      colWidths: nextWidths,
      merges: nextMerges,
      freezeCols: sheet.freezeCols > atCol ? Math.max(0, sheet.freezeCols - 1) : sheet.freezeCols,
    };
  });
}

/**
 * Mescla ou desmescla o intervalo selecionado:
 * - Se qualquer merge existente sobrepõe o intervalo, desmescla todos os sobrepostos.
 * - Senão, se o intervalo tem > 1 célula, mescla mantendo o valor da célula topo-esquerda.
 */
export function toggleMerge(wb: WorkbookData, sheetIdx: number, range: CellRange): WorkbookData {
  const n = normalizeRange(range);
  return updateSheet(wb, sheetIdx, (sheet) => {
    const overlapping = sheet.merges.filter((m) => rangesOverlap(m, n));
    if (overlapping.length > 0) {
      return {
        ...sheet,
        merges: sheet.merges.filter((m) => !rangesOverlap(m, n)),
      };
    }
    if (n.s.r === n.e.r && n.s.c === n.e.c) return sheet;

    const nextCells = { ...sheet.cells };
    const topLeftKey = cellKey(n.s.r, n.s.c);
    let topVal = nextCells[topLeftKey]?.raw ?? "";
    const topStyle = nextCells[topLeftKey]?.style;

    for (let r = n.s.r; r <= n.e.r; r++) {
      for (let c = n.s.c; c <= n.e.c; c++) {
        if (r === n.s.r && c === n.s.c) continue;
        const k = cellKey(r, c);
        if (!topVal && nextCells[k]?.raw) topVal = nextCells[k].raw;
        delete nextCells[k];
      }
    }
    if (topVal || !isStyleEmpty(topStyle)) {
      nextCells[topLeftKey] = topStyle ? { raw: topVal, style: topStyle } : { raw: topVal };
    }

    return {
      ...sheet,
      cells: nextCells,
      merges: [...sheet.merges, n],
    };
  });
}

/**
 * Ordena as linhas ocupadas da aba pela coluna `col` (`asc` ou `desc`),
 * preservando cabeçalho (linha 0 se `hasHeader = true`) e mantendo estilos por linha.
 * Células vazias sempre ficam no fim da ordenação (igual Google Sheets).
 */
export function sortSheetByColumn(
  wb: WorkbookData,
  sheetIdx: number,
  evalMap: SheetEvalMap | undefined,
  col: number,
  dir: "asc" | "desc",
  hasHeader: boolean,
): WorkbookData {
  return updateSheet(wb, sheetIdx, (sheet) => {
    const startRow = hasHeader ? 1 : 0;
    const rowBuckets = new Map<number, { c: number; cell: CellData }[]>();
    let maxUsedRow = -1;

    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (r > maxUsedRow) maxUsedRow = r;
      if (r < startRow) continue;
      const arr = rowBuckets.get(r);
      if (arr) arr.push({ c, cell });
      else rowBuckets.set(r, [{ c, cell }]);
    }

    if (maxUsedRow < startRow) return sheet;

    const rowsToSort: number[] = [];
    for (let r = startRow; r <= maxUsedRow; r++) {
      if (rowBuckets.has(r)) rowsToSort.push(r);
    }

    const sortKey = (r: number): { empty: boolean; num: number | null; str: string } => {
      const ev = evalMap?.get(cellKey(r, col));
      if (!ev || ev.kind === "empty") {
        const raw = sheet.cells[cellKey(r, col)]?.raw ?? "";
        if (!raw) return { empty: true, num: null, str: "" };
        return { empty: false, num: null, str: raw };
      }
      if (ev.kind === "number" && typeof ev.value === "number") {
        return { empty: false, num: ev.value, str: ev.display };
      }
      return { empty: false, num: null, str: ev.display };
    };

    const sorted = [...rowsToSort].sort((ra, rb) => {
      const a = sortKey(ra);
      const b = sortKey(rb);
      if (a.empty && b.empty) return ra - rb;
      if (a.empty) return 1; // vazias sempre no final
      if (b.empty) return -1;
      let cmp: number;
      if (a.num !== null && b.num !== null) {
        cmp = a.num - b.num;
      } else {
        cmp = a.str.localeCompare(b.str, "pt-BR", { numeric: true, sensitivity: "base" });
      }
      return dir === "asc" ? cmp : -cmp;
    });

    const nextCells: Record<string, CellData> = {};
    // Preserva linhas antes de startRow (cabeçalho)
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r } = parseCellKey(key);
      if (r < startRow) nextCells[key] = cell;
    }

    const nextHeights: Record<number, number> = {};
    for (const [k, h] of Object.entries(sheet.rowHeights)) {
      const r = Number(k);
      if (r < startRow) nextHeights[r] = h;
    }

    sorted.forEach((oldR, idx) => {
      const newR = startRow + idx;
      for (const item of rowBuckets.get(oldR) ?? []) {
        nextCells[cellKey(newR, item.c)] = item.cell;
      }
      if (sheet.rowHeights[oldR] !== undefined) {
        nextHeights[newR] = sheet.rowHeights[oldR];
      }
    });

    return {
      ...sheet,
      cells: nextCells,
      rowHeights: nextHeights,
    };
  });
}

/**
 * Calcula quais linhas ficam visíveis quando há filtros ativos por coluna.
 * A linha 0 (cabeçalho) fica sempre visível; linhas vazias abaixo do último
 * dado ficam ocultas enquanto houver filtro ativo (para o usuário focar nos resultados).
 */
export function computeVisibleRows(
  sheet: SheetData,
  evalMap: SheetEvalMap | undefined,
  filters: Record<number, string>,
): number[] {
  const activeEntries = Object.entries(filters)
    .map(([col, q]) => ({ col: Number(col), q: normalizeText(q) }))
    .filter((f) => f.q.length > 0);

  if (activeEntries.length === 0) {
    return Array.from({ length: sheet.rows }, (_, i) => i);
  }

  let maxUsedRow = 0;
  for (const key of Object.keys(sheet.cells)) {
    const { r } = parseCellKey(key);
    if (r > maxUsedRow) maxUsedRow = r;
  }

  const visible: number[] = [0]; // cabeçalho sempre visível
  for (let r = 1; r <= maxUsedRow; r++) {
    const matchesAll = activeEntries.every(({ col, q }) => {
      const ev = evalMap?.get(cellKey(r, col));
      const text = ev?.display ?? sheet.cells[cellKey(r, col)]?.raw ?? "";
      return normalizeText(text).includes(q);
    });
    if (matchesAll) visible.push(r);
  }
  return visible;
}

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Adiciona uma nova aba vazia e ativa ela. */
export function addSheet(wb: WorkbookData, baseName = "Planilha"): WorkbookData {
  const existing = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  let n = wb.sheets.length + 1;
  let name = `${baseName}${n}`;
  while (existing.has(name.toLowerCase())) {
    n++;
    name = `${baseName}${n}`;
  }
  const sheet: SheetData = {
    id: `sheet-${Date.now()}-${n}`,
    name,
    rows: DEFAULT_ROWS,
    cols: DEFAULT_COLS,
    cells: {},
    colWidths: {},
    rowHeights: {},
    merges: [],
    freezeRows: 0,
    freezeCols: 0,
  };
  return {
    ...wb,
    sheets: [...wb.sheets, sheet],
    activeSheet: wb.sheets.length,
  };
}

/** Renomeia uma aba (ignora nome vazio ou duplicado). */
export function renameSheet(wb: WorkbookData, sheetIdx: number, rawName: string): WorkbookData {
  const clean = rawName.trim().replace(/[\\/*?:[\]]/g, "").slice(0, 31);
  if (!clean) return wb;
  const dup = wb.sheets.some(
    (s, i) => i !== sheetIdx && s.name.toLowerCase() === clean.toLowerCase(),
  );
  if (dup) return wb;
  return updateSheet(wb, sheetIdx, (s) => ({ ...s, name: clean }));
}

/** Duplica uma aba existente. */
export function duplicateSheet(wb: WorkbookData, sheetIdx: number): WorkbookData {
  const src = wb.sheets[sheetIdx];
  if (!src) return wb;
  const existing = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  let n = 2;
  let name = `${src.name.slice(0, 26)} (${n})`;
  while (existing.has(name.toLowerCase())) {
    n++;
    name = `${src.name.slice(0, 26)} (${n})`;
  }
  const copy: SheetData = {
    ...src,
    id: `sheet-${Date.now()}-dup`,
    name,
    cells: structuredClone(src.cells),
    colWidths: { ...src.colWidths },
    rowHeights: { ...src.rowHeights },
    merges: src.merges.map((m) => ({ s: { ...m.s }, e: { ...m.e } })),
  };
  const sheets = [...wb.sheets];
  sheets.splice(sheetIdx + 1, 0, copy);
  return { ...wb, sheets, activeSheet: sheetIdx + 1 };
}

/** Remove uma aba (mantém sempre ao menos 1 aba no arquivo). */
export function deleteSheet(wb: WorkbookData, sheetIdx: number): WorkbookData {
  if (wb.sheets.length <= 1) return wb;
  const sheets = wb.sheets.filter((_, i) => i !== sheetIdx);
  const activeSheet = Math.min(wb.activeSheet, sheets.length - 1);
  return { ...wb, sheets, activeSheet };
}

export function setFreeze(
  wb: WorkbookData,
  sheetIdx: number,
  freezeRows: number,
  freezeCols: number,
): WorkbookData {
  return updateSheet(wb, sheetIdx, (s) => ({
    ...s,
    freezeRows: Math.max(0, Math.min(freezeRows, s.rows - 1)),
    freezeCols: Math.max(0, Math.min(freezeCols, s.cols - 1)),
  }));
}

export function setColWidth(
  wb: WorkbookData,
  sheetIdx: number,
  col: number,
  width: number,
): WorkbookData {
  const clamped = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.round(width)));
  return updateSheet(wb, sheetIdx, (s) => ({
    ...s,
    colWidths: { ...s.colWidths, [col]: clamped },
  }));
}

export function setRowHeight(
  wb: WorkbookData,
  sheetIdx: number,
  row: number,
  height: number,
): WorkbookData {
  const clamped = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, Math.round(height)));
  return updateSheet(wb, sheetIdx, (s) => ({
    ...s,
    rowHeights: { ...s.rowHeights, [row]: clamped },
  }));
}

/** Serializa um intervalo em TSV (compatível com colar no Google Sheets / Excel). */
export function rangeToTsv(
  sheet: SheetData,
  evalMap: SheetEvalMap | undefined,
  range: CellRange,
): string {
  const n = normalizeRange(range);
  const lines: string[] = [];
  for (let r = n.s.r; r <= n.e.r; r++) {
    const cols: string[] = [];
    for (let c = n.s.c; c <= n.e.c; c++) {
      const k = cellKey(r, c);
      const raw = sheet.cells[k]?.raw;
      const val = raw?.startsWith("=") ? raw : evalMap?.get(k)?.display ?? raw ?? "";
      cols.push(val.replace(/\t/g, " ").replace(/\r?\n/g, " "));
    }
    lines.push(cols.join("\t"));
  }
  return lines.join("\n");
}

/** Cola texto TSV (ou valor único) a partir de `(startR, startC)`. */
export function pasteTsv(
  wb: WorkbookData,
  sheetIdx: number,
  startR: number,
  startC: number,
  text: string,
): WorkbookData {
  const rows = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  // Remove linha vazia final típica de cópia do Excel
  if (rows.length > 1 && rows[rows.length - 1] === "") rows.pop();

  let next = wb;
  rows.forEach((line, dr) => {
    const cols = line.split("\t");
    cols.forEach((val, dc) => {
      next = setCellRaw(next, sheetIdx, startR + dr, startC + dc, val);
    });
  });
  return next;
}

/** Busca texto em todas as abas (tanto no valor exibido quanto na fórmula), sem acento/caixa. */
export function searchWorkbook(
  wb: WorkbookData,
  evalSheets: SheetEvalMap[],
  query: string,
): SheetSearchHit[] {
  const q = normalizeText(query);
  if (!q) return [];
  const hits: SheetSearchHit[] = [];

  wb.sheets.forEach((sheet, sheetIdx) => {
    const evalMap = evalSheets[sheetIdx];
    const entries = Object.entries(sheet.cells)
      .map(([k, cell]) => ({ ...parseCellKey(k), k, cell }))
      .sort((a, b) => (a.r !== b.r ? a.r - b.r : a.c - b.c));

    for (const { r, c, k, cell } of entries) {
      const display = evalMap?.get(k)?.display ?? "";
      if (normalizeText(display).includes(q) || normalizeText(cell.raw).includes(q)) {
        hits.push({ sheetIdx, r, c });
      }
    }
  });
  return hits;
}

/** Pilha imutável de Undo/Redo com teto de estados para economizar memória no celular. */
export interface UndoHistory<T> {
  past: T[];
  present: T;
  future: T[];
}

const MAX_UNDO = 50;

export function createHistory<T>(initial: T): UndoHistory<T> {
  return { past: [], present: initial, future: [] };
}

export function pushHistory<T>(h: UndoHistory<T>, next: T): UndoHistory<T> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  if (past.length > MAX_UNDO) past.shift();
  return { past, present: next, future: [] };
}

export function undoHistory<T>(h: UndoHistory<T>): UndoHistory<T> {
  if (h.past.length === 0) return h;
  const prev = h.past[h.past.length - 1];
  return {
    past: h.past.slice(0, -1),
    present: prev,
    future: [h.present, ...h.future],
  };
}

export function redoHistory<T>(h: UndoHistory<T>): UndoHistory<T> {
  if (h.future.length === 0) return h;
  const next = h.future[0];
  return {
    past: [...h.past, h.present],
    present: next,
    future: h.future.slice(1),
  };
}

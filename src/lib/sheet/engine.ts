import { HyperFormula, DetailedCellError } from "hyperformula";
import { cellKey, formatDisplayValue, parseCellKey, parseUserInput } from "./coords";
import { formulaToEngine } from "./formulas";
import type { CellRange, EvalValue, SheetData, WorkbookData } from "./types";
import { normalizeRange } from "./coords";

export type SheetEvalMap = Map<string, EvalValue>;

export interface WorkbookEval {
  /** Mapa por índice de aba: "r,c" -> EvalValue */
  sheets: SheetEvalMap[];
}

const EMPTY_EVAL: EvalValue = { kind: "empty", value: null, display: "" };

/**
 * Avalia todas as abas de um WorkbookData via HyperFormula (GPL-3.0).
 *
 * Monta matrizes compactas (até o maior r/c ocupado em cada aba) para ser
 * rápido mesmo com planilhas grandes, traduzindo fórmulas PT-BR -> EN e
 * respeitando referências entre abas.
 */
export function evaluateWorkbook(wb: WorkbookData): WorkbookEval {
  const sheetInputs: Record<string, (string | number | boolean | null)[][]> = {};
  const bounds: { maxR: number; maxC: number }[] = [];

  for (const sheet of wb.sheets) {
    let maxR = -1;
    let maxC = -1;
    for (const key of Object.keys(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    }
    bounds.push({ maxR, maxC });

    if (maxR < 0 || maxC < 0) {
      sheetInputs[sheet.name] = [[]];
      continue;
    }

    const matrix: (string | number | boolean | null)[][] = Array.from(
      { length: maxR + 1 },
      () => new Array<string | number | boolean | null>(maxC + 1).fill(null),
    );

    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      const raw = cell.raw;
      if (!raw) continue;
      if (raw.startsWith("=")) {
        matrix[r][c] = formulaToEngine(raw);
      } else if (cell.style?.numFmt === "text") {
        // Prefixo ' força string literal no HyperFormula
        matrix[r][c] = `'${raw}`;
      } else {
        const parsed = parseUserInput(raw);
        if (parsed) {
          matrix[r][c] = parsed.value;
        } else {
          matrix[r][c] = raw;
        }
      }
    }
    sheetInputs[sheet.name] = matrix;
  }

  let hf: HyperFormula | null = null;
  try {
    hf = HyperFormula.buildFromSheets(sheetInputs, {
      licenseKey: "gpl-v3",
      useArrayArithmetic: true,
    });

    const evalSheets: SheetEvalMap[] = wb.sheets.map((sheet, idx) => {
      const map: SheetEvalMap = new Map();
      const sheetId = hf!.getSheetId(sheet.name);
      if (sheetId === undefined) return map;

      for (const [key, cell] of Object.entries(sheet.cells)) {
        const { r, c } = parseCellKey(key);
        if (!cell.raw) continue;
        const val = hf!.getCellValue({ sheet: sheetId, row: r, col: c });
        const ev = toEvalValue(val, cell);
        map.set(key, ev);
      }
      // Garante que bounds é referenciado (útil se precisar de matriz completa)
      void bounds[idx];
      return map;
    });

    return { sheets: evalSheets };
  } finally {
    hf?.destroy();
  }
}

function toEvalValue(
  rawVal: unknown,
  cell: SheetData["cells"][string],
): EvalValue {
  if (rawVal === null || rawVal === undefined || rawVal === "") {
    return EMPTY_EVAL;
  }
  if (rawVal instanceof DetailedCellError) {
    const code = rawVal.value || "#ERROR!";
    return { kind: "error", value: code, display: code };
  }
  if (typeof rawVal === "number") {
    const base = { kind: "number" as const, value: rawVal };
    return { ...base, display: formatDisplayValue(base, cell.style) };
  }
  if (typeof rawVal === "boolean") {
    const base = { kind: "boolean" as const, value: rawVal };
    return { ...base, display: formatDisplayValue(base, cell.style) };
  }
  const str = String(rawVal);
  return { kind: "string", value: str, display: str };
}

export function getCellEval(evalMap: SheetEvalMap | undefined, r: number, c: number): EvalValue {
  return evalMap?.get(cellKey(r, c)) ?? EMPTY_EVAL;
}

export interface RangeStats {
  count: number;
  numCount: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

/** Estatísticas rápidas do intervalo selecionado (estilo barra inferior do Google Sheets). */
export function computeRangeStats(
  evalMap: SheetEvalMap | undefined,
  range: CellRange,
): RangeStats {
  const n = normalizeRange(range);
  let count = 0;
  let numCount = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  // Limita a varredura caso o usuário selecione coluna inteira muito grande
  const maxR = Math.min(n.e.r, n.s.r + 5000);
  const maxC = Math.min(n.e.c, n.s.c + 500);

  for (let r = n.s.r; r <= maxR; r++) {
    for (let c = n.s.c; c <= maxC; c++) {
      const ev = evalMap?.get(cellKey(r, c));
      if (!ev || ev.kind === "empty") continue;
      count++;
      if (ev.kind === "number" && typeof ev.value === "number" && Number.isFinite(ev.value)) {
        numCount++;
        sum += ev.value;
        if (ev.value < min) min = ev.value;
        if (ev.value > max) max = ev.value;
      }
    }
  }

  return {
    count,
    numCount,
    sum,
    avg: numCount > 0 ? sum / numCount : 0,
    min: numCount > 0 ? min : 0,
    max: numCount > 0 ? max : 0,
  };
}

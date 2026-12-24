import type { CellPos, CellRange, CellStyle, EvalValue, NumFormat } from "./types";

/** Converte índice 0-based de coluna em letra estilo Excel (0->A, 25->Z, 26->AA). */
export function colToLetter(col: number): string {
  let n = col + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Converte letra de coluna Excel para índice 0-based (A->0, AA->26). */
export function letterToCol(letters: string): number {
  let col = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    col = col * 26 + (up.charCodeAt(i) - 64);
  }
  return col - 1;
}

/** Chave esparsa da célula no mapa `SheetData.cells`. */
export const cellKey = (r: number, c: number): string => `${r},${c}`;

/** Faz parse da chave `"r,c"` em `{ r, c }`. */
export function parseCellKey(key: string): CellPos {
  const i = key.indexOf(",");
  return { r: Number(key.slice(0, i)), c: Number(key.slice(i + 1)) };
}

/** Referência humana estilo Excel: (0,0) -> "A1". */
export const cellRef = (r: number, c: number): string => `${colToLetter(c)}${r + 1}`;

/** Referência de intervalo: (0,0)-(2,2) -> "A1:C3" (ou "A1" se célula única). */
export function rangeRef(range: CellRange): string {
  const n = normalizeRange(range);
  const a = cellRef(n.s.r, n.s.c);
  const b = cellRef(n.e.r, n.e.c);
  return a === b ? a : `${a}:${b}`;
}

/** Garante s <= e em linha e coluna. */
export function normalizeRange(range: CellRange): CellRange {
  return {
    s: { r: Math.min(range.s.r, range.e.r), c: Math.min(range.s.c, range.e.c) },
    e: { r: Math.max(range.s.r, range.e.r), c: Math.max(range.s.c, range.e.c) },
  };
}

export function isInRange(r: number, c: number, range: CellRange): boolean {
  const n = normalizeRange(range);
  return r >= n.s.r && r <= n.e.r && c >= n.s.c && c <= n.e.c;
}

export function rangesOverlap(a: CellRange, b: CellRange): boolean {
  const na = normalizeRange(a);
  const nb = normalizeRange(b);
  return !(na.e.r < nb.s.r || na.s.r > nb.e.r || na.e.c < nb.s.c || na.s.c > nb.e.c);
}

/** Converte serial de data do Excel (base 1899-12-30, bug bissexto 1900) para Date UTC. */
export function excelSerialToDate(serial: number): Date {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms);
}

/** Converte Date (ano/mês/dia) para serial de data do Excel. */
export function dateToExcelSerial(year: number, month1Based: number, day: number): number {
  const utc = Date.UTC(year, month1Based - 1, day);
  return Math.round(utc / 86400000) + 25569;
}

/**
 * Tenta interpretar uma entrada digitada pelo usuário (fora de fórmula `=`)
 * como número, moeda BR (`R$ 1.234,56`), percentual (`15%`), data BR (`24/12/2026`)
 * ou booleano. Devolve `{ value, detectedFmt }` ou `null` quando é texto puro.
 */
export function parseUserInput(raw: string): {
  value: number | boolean;
  detectedFmt?: NumFormat;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Booleano PT-BR ou EN
  const up = trimmed.toUpperCase();
  if (up === "TRUE" || up === "VERDADEIRO") return { value: true };
  if (up === "FALSE" || up === "FALSO") return { value: false };

  // Data DD/MM/AAAA
  const dateMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (dateMatch) {
    const d = Number(dateMatch[1]);
    const m = Number(dateMatch[2]);
    const y = Number(dateMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const check = new Date(Date.UTC(y, m - 1, d));
      if (
        check.getUTCFullYear() === y &&
        check.getUTCMonth() === m - 1 &&
        check.getUTCDate() === d
      ) {
        return { value: dateToExcelSerial(y, m, d), detectedFmt: "date" };
      }
    }
  }

  // Moeda BR: "R$ 1.234,56", "-R$ 50,00", "R$50"
  if (/^-?\s*R\$\s*-?[\d.,]+$/i.test(trimmed)) {
    const cleaned = trimmed.replace(/R\$/i, "").replace(/\s+/g, "");
    const n = parseLocalizedNumber(cleaned);
    if (n !== null) return { value: n, detectedFmt: "currency" };
  }

  // Percentual: "15%", "12,5%"
  if (/^-?[\d.,]+\s*%$/.test(trimmed)) {
    const cleaned = trimmed.replace(/%/, "").trim();
    const n = parseLocalizedNumber(cleaned);
    if (n !== null) return { value: n / 100, detectedFmt: "percent" };
  }

  // Número puro (BR ou ISO)
  const num = parseLocalizedNumber(trimmed);
  if (num !== null) return { value: num };

  return null;
}

/**
 * Faz parse de string numérica aceitando padrão BR (`1.234,56` / `12,5`)
 * e padrão ISO (`1234.56` / `1,234.56`). Recusa textos como telefones/CPFs/zeros à esquerda.
 */
export function parseLocalizedNumber(s: string): number | null {
  if (!/^-?[\d.,]+$/.test(s)) return null;
  // Evita transformar CEP/código com zero à esquerda (ex: "00123") em número
  const unsigned = s.startsWith("-") ? s.slice(1) : s;
  if (/^0\d/.test(unsigned)) return null;

  const hasDot = unsigned.includes(".");
  const hasComma = unsigned.includes(",");

  let normalized = s;
  if (hasDot && hasComma) {
    // Último separador é o decimal
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      // BR: 1.234,56
      normalized = s.replace(/\./g, "").replace(",", ".");
    } else {
      // EN: 1,234.56
      normalized = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = unsigned.split(",");
    if (parts.length > 2) {
      // Múltiplas vírgulas -> separador de milhar (ex: 1,000,000)
      if (parts.slice(1).every((p) => p.length === 3)) {
        normalized = s.replace(/,/g, "");
      } else {
        return null;
      }
    } else {
      // Vírgula única: no Brasil "12,5" ou "12,50" é decimal
      normalized = s.replace(",", ".");
    }
  } else if (hasDot) {
    const parts = unsigned.split(".");
    if (parts.length > 2) {
      // Múltiplos pontos -> milhar BR (ex: 1.000.000)
      if (parts.slice(1).every((p) => p.length === 3)) {
        normalized = s.replace(/\./g, "");
      } else {
        return null;
      }
    }
  }

  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

const fmtCurrencyBR = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fmtNumberBR = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fmtGeneralBR = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 6,
});

const fmtPercentBR = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Formata um valor avaliado conforme o estilo da célula (formato PT-BR). */
export function formatDisplayValue(ev: Omit<EvalValue, "display">, style?: CellStyle): string {
  if (ev.kind === "empty" || ev.value === null) return "";
  if (ev.kind === "error") return String(ev.value);
  if (ev.kind === "boolean") return ev.value ? "VERDADEIRO" : "FALSO";
  if (ev.kind === "string") return String(ev.value);

  const n = ev.value as number;
  if (!Number.isFinite(n)) return "#NUM!";

  const fmt = style?.numFmt ?? inferNumFmtFromRaw(style?.rawNumFmt);
  switch (fmt) {
    case "currency":
      return fmtCurrencyBR.format(n);
    case "percent":
      return fmtPercentBR.format(n);
    case "number":
      return fmtNumberBR.format(n);
    case "date": {
      const d = excelSerialToDate(n);
      if (Number.isNaN(d.getTime())) return String(n);
      const dd = String(d.getUTCDate()).padStart(2, "0");
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      const yyyy = d.getUTCFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
    case "text":
      return String(n);
    default:
      return fmtGeneralBR.format(n);
  }
}

/** Infere um dos presets de formato a partir de uma string numFmt do Excel. */
export function inferNumFmtFromRaw(raw?: string): NumFormat {
  if (!raw) return "general";
  const s = raw.toLowerCase();
  if (s === "@") return "text";
  if (s.includes("%")) return "percent";
  if (s.includes("r$") || s.includes("$") || s.includes("€") || s.includes("£")) {
    return "currency";
  }
  if (
    (s.includes("dd") || s.includes("mm") || s.includes("yy") || s.includes("aa")) &&
    !s.includes("#")
  ) {
    return "date";
  }
  if (s.includes("#,##0") || s.includes("0.00")) return "number";
  return "general";
}

/** Converte preset de formato para código OOXML válido ao salvar em .xlsx. */
export function numFmtToExcel(fmt?: NumFormat, rawNumFmt?: string): string | undefined {
  if (!fmt || fmt === "general") return rawNumFmt;
  switch (fmt) {
    case "currency":
      return '"R$"\\ #,##0.00;-"R$"\\ #,##0.00';
    case "percent":
      return "0.00%";
    case "number":
      return "#,##0.00";
    case "date":
      return "dd/mm/yyyy";
    case "text":
      return "@";
  }
}

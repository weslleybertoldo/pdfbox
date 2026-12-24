/**
 * Modelo de dados do editor de planilhas (estilo Google Sheets Mobile).
 *
 * Representação esparsa (`cells["r,c"]`) 0-based para ficar leve em memória
 * no WebView Android mesmo com planilhas grandes, mantendo estilos completos
 * (fonte, cores, alinhamento, bordas, formato numérico), células mescladas,
 * painéis congelados e múltiplas abas.
 */

export type CellAlign = "left" | "center" | "right";
export type CellVAlign = "top" | "middle" | "bottom";
export type NumFormat = "general" | "currency" | "percent" | "number" | "date" | "text";

export interface CellBorders {
  top?: boolean;
  right?: boolean;
  bottom?: boolean;
  left?: boolean;
}

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontSize?: number;
  /** Cor do texto em hex #RRGGBB */
  color?: string;
  /** Cor de fundo em hex #RRGGBB */
  bgColor?: string;
  align?: CellAlign;
  valign?: CellVAlign;
  wrap?: boolean;
  borders?: CellBorders;
  numFmt?: NumFormat;
  /** Formato numérico original do Excel quando não coberto pelos presets */
  rawNumFmt?: string;
}

export interface CellData {
  /** Valor digitado pelo usuário (fórmulas começam com "=") */
  raw: string;
  style?: CellStyle;
}

export interface CellPos {
  r: number;
  c: number;
}

/** Intervalo retangular inclusivo (0-based). */
export interface CellRange {
  s: CellPos;
  e: CellPos;
}

export interface SheetData {
  id: string;
  name: string;
  rows: number;
  cols: number;
  /** Mapa esparso "r,c" -> CellData */
  cells: Record<string, CellData>;
  /** Largura por coluna em pixels (default DEFAULT_COL_WIDTH) */
  colWidths: Record<number, number>;
  /** Altura por linha em pixels (default DEFAULT_ROW_HEIGHT) */
  rowHeights: Record<number, number>;
  merges: CellRange[];
  freezeRows: number;
  freezeCols: number;
}

export type SpreadsheetExt = "xlsx" | "xls" | "csv";

export interface WorkbookData {
  sheets: SheetData[];
  activeSheet: number;
  fileName: string;
  sourceExt: SpreadsheetExt;
}

export type EvalKind = "empty" | "number" | "string" | "boolean" | "error";

export interface EvalValue {
  kind: EvalKind;
  value: number | string | boolean | null;
  /** Texto pronto para exibir na célula (com R$, %, data etc.) */
  display: string;
}

export interface SheetSearchHit {
  sheetIdx: number;
  r: number;
  c: number;
}

export const DEFAULT_ROWS = 50;
export const DEFAULT_COLS = 26;
export const DEFAULT_COL_WIDTH = 96;
export const DEFAULT_ROW_HEIGHT = 32;
export const MIN_COL_WIDTH = 44;
export const MAX_COL_WIDTH = 360;
export const MIN_ROW_HEIGHT = 24;
export const MAX_ROW_HEIGHT = 240;

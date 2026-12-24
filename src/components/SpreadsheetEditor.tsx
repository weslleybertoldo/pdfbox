import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Combine,
  Filter,
  Grid3x3,
  Italic,
  Palette,
  Plus,
  Redo2,
  SlidersHorizontal,
  Underline,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  cellKey,
  colToLetter,
  isInRange,
  normalizeRange,
  rangeRef,
} from "../lib/sheet/coords";
import {
  computeRangeStats,
  evaluateWorkbook,
  getCellEval,
} from "../lib/sheet/engine";
import { FORMULA_CATALOG, type FormulaCatalogItem } from "../lib/sheet/formulas";
import {
  addSheet,
  clearRangeValues,
  computeVisibleRows,
  createHistory,
  deleteCol,
  deleteRow,
  deleteSheet,
  duplicateSheet,
  insertCol,
  insertRow,
  pasteTsv,
  pushHistory,
  rangeToTsv,
  redoHistory,
  renameSheet,
  searchWorkbook,
  setCellRaw,
  setColWidth,
  setFreeze,
  setRangeStyle,
  sortSheetByColumn,
  toggleMerge,
  undoHistory,
  type UndoHistory,
} from "../lib/sheet/ops";
import {
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  type CellAlign,
  type CellPos,
  type CellRange,
  type CellStyle,
  type NumFormat,
  type SheetSearchHit,
  type WorkbookData,
} from "../lib/sheet/types";
import { FormatSheet, FormulaPickerModal, SheetToolsModal } from "./SpreadsheetMenus";

export interface SpreadsheetEditorHandle {
  /** Confirma qualquer edição em andamento na barra fx e devolve o WorkbookData mais recente. */
  commitPending: () => WorkbookData;
}

interface SpreadsheetEditorProps {
  initialWorkbook: WorkbookData;
  zoom: number;
  searchQuery?: string;
  searchActiveIndex?: number;
  onWorkbookChange: (wb: WorkbookData) => void;
  onSearchHitsChange?: (hits: SheetSearchHit[]) => void;
  onExportCsv?: (wb: WorkbookData) => void;
}

const ROW_HEADER_W = 40;
const COL_HEADER_H = 28;

const fmtStat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/**
 * Editor de planilhas touch-first estilo Google Sheets Mobile:
 * - Grade com cabeçalhos A-Z / 1-N fixos, congelamento, mesclagem e seleção por toque/alça
 * - Recálculo de fórmulas PT-BR e EN ao vivo (HyperFormula)
 * - Barra fx com autocomplete e catálogo de funções
 * - Formatação completa (negrito, itálico, sublinhado, cores, alinhamento, bordas, R$/%/data)
 * - Ordenação, filtro, inserir/excluir linhas/colunas, copiar/colar TSV, múltiplas abas e Undo/Redo
 */
const SpreadsheetEditor = forwardRef<SpreadsheetEditorHandle, SpreadsheetEditorProps>(
  (
    {
      initialWorkbook,
      zoom,
      searchQuery = "",
      searchActiveIndex = 0,
      onWorkbookChange,
      onSearchHitsChange,
      onExportCsv,
    },
    ref,
  ) => {
    const [history, setHistory] = useState<UndoHistory<WorkbookData>>(() =>
      createHistory(initialWorkbook),
    );
    const wb = history.present;
    const sheet = wb.sheets[wb.activeSheet] ?? wb.sheets[0];

    // Seleção atual (âncora `s` = célula ativa, `e` = extremo do intervalo)
    const [sel, setSel] = useState<CellRange>({ s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
    // Texto em edição na barra fx
    const [draft, setDraft] = useState<string>(() => sheet.cells["0,0"]?.raw ?? "");
    const [editingFx, setEditingFx] = useState(false);

    // Painéis / modais auxiliares
    const [formatOpen, setFormatOpen] = useState(false);
    const [formulaOpen, setFormulaOpen] = useState(false);
    const [toolsOpen, setToolsOpen] = useState(false);
    const [tabMenuIdx, setTabMenuIdx] = useState<number | null>(null);
    const [renamingTab, setRenamingTab] = useState<{ idx: number; value: string } | null>(null);

    // Filtros ativos por aba: sheetId -> { col -> query }
    const [filtersBySheet, setFiltersBySheet] = useState<Record<string, Record<number, string>>>({});
    const activeFilters = useMemo(
      () => filtersBySheet[sheet.id] ?? {},
      [filtersBySheet, sheet.id],
    );

    // Modo de expansão de seleção por toque (facilita selecionar A1:C5 no celular sem arrastar)
    const [extendMode, setExtendMode] = useState(false);

    const fxInputRef = useRef<HTMLInputElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const draggingHandleRef = useRef(false);
    const lastTapRef = useRef<{ r: number; c: number; ts: number } | null>(null);

    // Reinicia quando um novo arquivo é aberto no Viewer
    useEffect(() => {
      setHistory(createHistory(initialWorkbook));
      setSel({ s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
      setDraft(initialWorkbook.sheets[0]?.cells["0,0"]?.raw ?? "");
      setEditingFx(false);
      setFiltersBySheet({});
      setFormatOpen(false);
      setToolsOpen(false);
      setFormulaOpen(false);
    }, [initialWorkbook]);

    // Avalia fórmulas de todas as abas
    const evaluated = useMemo(() => evaluateWorkbook(wb), [wb]);
    const evalMap = evaluated.sheets[wb.activeSheet];

    // Atualiza pai sempre que o workbook muda
    const onWorkbookChangeRef = useRef(onWorkbookChange);
    onWorkbookChangeRef.current = onWorkbookChange;
    useEffect(() => {
      onWorkbookChangeRef.current(wb);
    }, [wb]);

    const applyWb = useCallback((updater: (prev: WorkbookData) => WorkbookData) => {
      setHistory((h) => pushHistory(h, updater(h.present)));
    }, []);

    // Sincroniza `draft` quando muda a célula ativa ou a aba ou undo/redo
    const activePos: CellPos = sel.s;
    const activeCell = sheet.cells[cellKey(activePos.r, activePos.c)];
    const activeRaw = activeCell?.raw ?? "";
    useEffect(() => {
      setDraft(activeRaw);
      setEditingFx(false);
    }, [activePos.r, activePos.c, wb.activeSheet, activeRaw]);

    // Confirma edição pendente da barra fx
    const commitDraft = useCallback((): WorkbookData => {
      const currentRaw = sheet.cells[cellKey(activePos.r, activePos.c)]?.raw ?? "";
      if (draft !== currentRaw) {
        const next = setCellRaw(wb, wb.activeSheet, activePos.r, activePos.c, draft);
        setHistory((h) => pushHistory(h, next));
        setEditingFx(false);
        return next;
      }
      setEditingFx(false);
      return wb;
    }, [draft, sheet.cells, activePos.r, activePos.c, wb]);

    useImperativeHandle(ref, () => ({ commitPending: commitDraft }), [commitDraft]);

    // Busca no workbook (integrada à barra Pesquisar do Viewer)
    const searchHits = useMemo(
      () => (searchQuery.trim() ? searchWorkbook(wb, evaluated.sheets, searchQuery) : []),
      [wb, evaluated.sheets, searchQuery],
    );

    const onSearchHitsRef = useRef(onSearchHitsChange);
    onSearchHitsRef.current = onSearchHitsChange;
    useEffect(() => {
      onSearchHitsRef.current?.(searchHits);
    }, [searchHits]);

    const activeHit =
      searchHits.length > 0 ? searchHits[searchActiveIndex % searchHits.length] : null;

    const hitSheet = activeHit?.sheetIdx;
    const hitRow = activeHit?.r;
    const hitCol = activeHit?.c;

    // Pula para a aba/célula da ocorrência atual da busca
    useEffect(() => {
      if (hitSheet === undefined || hitRow === undefined || hitCol === undefined) return;
      setHistory((h) =>
        h.present.activeSheet === hitSheet
          ? h
          : { ...h, present: { ...h.present, activeSheet: hitSheet } },
      );
      setSel({
        s: { r: hitRow, c: hitCol },
        e: { r: hitRow, c: hitCol },
      });
      // Rola até a célula encontrada
      requestAnimationFrame(() => {
        const el = gridRef.current?.querySelector<HTMLElement>(
          `[data-cell="${hitRow},${hitCol}"]`,
        );
        el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    }, [hitSheet, hitRow, hitCol]);

    const searchHitSet = useMemo(() => {
      const set = new Set<string>();
      for (const h of searchHits) {
        if (h.sheetIdx === wb.activeSheet) set.add(cellKey(h.r, h.c));
      }
      return set;
    }, [searchHits, wb.activeSheet]);

    // Linhas visíveis (com ou sem filtro)
    const hasActiveFilters = Object.values(activeFilters).some((v) => v.trim().length > 0);
    const visibleRows = useMemo(
      () => computeVisibleRows(sheet, evalMap, activeFilters),
      [sheet, evalMap, activeFilters],
    );

    // Mapa de células mescladas (quando sem filtro ativo)
    const mergeInfo = useMemo(() => {
      const masters = new Map<string, { rowSpan: number; colSpan: number }>();
      const covered = new Set<string>();
      if (hasActiveFilters) return { masters, covered };

      for (const m of sheet.merges) {
        const n = normalizeRange(m);
        masters.set(cellKey(n.s.r, n.s.c), {
          rowSpan: n.e.r - n.s.r + 1,
          colSpan: n.e.c - n.s.c + 1,
        });
        for (let r = n.s.r; r <= n.e.r; r++) {
          for (let c = n.s.c; c <= n.e.c; c++) {
            if (r === n.s.r && c === n.s.c) continue;
            covered.add(cellKey(r, c));
          }
        }
      }
      return { masters, covered };
    }, [sheet.merges, hasActiveFilters]);

    // Offsets acumulados para colunas/linhas congeladas
    const scale = zoom;
    const colWidthAt = useCallback(
      (c: number) => Math.round((sheet.colWidths[c] ?? DEFAULT_COL_WIDTH) * scale),
      [sheet.colWidths, scale],
    );
    const rowHeightAt = useCallback(
      (r: number) => Math.round((sheet.rowHeights[r] ?? DEFAULT_ROW_HEIGHT) * scale),
      [sheet.rowHeights, scale],
    );

    const frozenColLeft = useMemo(() => {
      const offsets: number[] = [];
      let acc = ROW_HEADER_W;
      for (let c = 0; c < sheet.freezeCols; c++) {
        offsets[c] = acc;
        acc += colWidthAt(c);
      }
      return offsets;
    }, [sheet.freezeCols, colWidthAt]);

    const frozenRowTop = useMemo(() => {
      const offsets: number[] = [];
      let acc = COL_HEADER_H;
      for (let r = 0; r < sheet.freezeRows; r++) {
        offsets[r] = acc;
        acc += rowHeightAt(r);
      }
      return offsets;
    }, [sheet.freezeRows, rowHeightAt]);

    // Seleção de célula (toque simples, duplo toque, shift ou modo intervalo)
    const selectCell = (r: number, c: number, shiftKey = false) => {
      const prevRaw = sheet.cells[cellKey(activePos.r, activePos.c)]?.raw ?? "";
      if (draft !== prevRaw) {
        applyWb((prev) => setCellRaw(prev, prev.activeSheet, activePos.r, activePos.c, draft));
      }

      if (shiftKey || extendMode) {
        setSel((prev) => ({ s: prev.s, e: { r, c } }));
        return;
      }

      const now = Date.now();
      const last = lastTapRef.current;
      const isDoubleTap = last && last.r === r && last.c === c && now - last.ts < 350;
      lastTapRef.current = { r, c, ts: now };

      setSel({ s: { r, c }, e: { r, c } });
      if (isDoubleTap) {
        setEditingFx(true);
        requestAnimationFrame(() => fxInputRef.current?.focus());
      }
    };

    // Arraste da alça azul de seleção (touch e mouse)
    const onHandlePointerDown = (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      draggingHandleRef.current = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

    const onHandlePointerMove = (e: React.PointerEvent) => {
      if (!draggingHandleRef.current) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const td = el?.closest<HTMLElement>("[data-cell]");
      if (!td?.dataset.cell) return;
      const [rs, cs] = td.dataset.cell.split(",");
      setSel((prev) => ({ s: prev.s, e: { r: Number(rs), c: Number(cs) } }));
    };

    const onHandlePointerUp = (e: React.PointerEvent) => {
      if (!draggingHandleRef.current) return;
      draggingHandleRef.current = false;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };

    // Ações de formatação no intervalo selecionado
    const normSel = normalizeRange(sel);
    const activeStyle: CellStyle = activeCell?.style ?? {};

    const patchStyle = (patch: Partial<CellStyle>) => {
      commitDraft();
      applyWb((prev) => setRangeStyle(prev, prev.activeSheet, normSel, patch));
    };

    const toggleBold = () => patchStyle({ bold: !activeStyle.bold });
    const toggleItalic = () => patchStyle({ italic: !activeStyle.italic });
    const toggleUnderline = () => patchStyle({ underline: !activeStyle.underline });
    const cycleAlign = () => {
      const next: CellAlign =
        activeStyle.align === "left"
          ? "center"
          : activeStyle.align === "center"
            ? "right"
            : "left";
      patchStyle({ align: next });
    };
    const toggleBorders = () => {
      const hasAny = Boolean(
        activeStyle.borders?.top ||
          activeStyle.borders?.right ||
          activeStyle.borders?.bottom ||
          activeStyle.borders?.left,
      );
      patchStyle({
        borders: hasAny ? undefined : { top: true, right: true, bottom: true, left: true },
      });
    };

    const handleToggleMerge = () => {
      commitDraft();
      const single = normSel.s.r === normSel.e.r && normSel.s.c === normSel.e.c;
      const hasOverlap = sheet.merges.some(
        (m) =>
          !(
            m.e.r < normSel.s.r ||
            m.s.r > normSel.e.r ||
            m.e.c < normSel.s.c ||
            m.s.c > normSel.e.c
          ),
      );
      if (single && !hasOverlap) {
        toast.info("Selecione 2 ou mais células (use a alça azul ou o botão Intervalo) para mesclar.");
        return;
      }
      applyWb((prev) => toggleMerge(prev, prev.activeSheet, normSel));
      setExtendMode(false);
    };

    // Inserir fórmula pelo catálogo `fx`
    const handlePickFormula = (item: FormulaCatalogItem) => {
      setFormulaOpen(false);
      const multi = normSel.s.r !== normSel.e.r || normSel.s.c !== normSel.e.c;
      if (multi && ["SOMA", "MÉDIA", "MÁXIMO", "MÍNIMO", "CONT.NÚM"].includes(item.pt)) {
        // Coloca a fórmula logo abaixo do intervalo selecionado (como AutoSoma do Sheets)
        const targetR = normSel.e.r + 1;
        const targetC = normSel.s.c;
        const formula = `=${item.pt}(${rangeRef(normSel)})`;
        applyWb((prev) => setCellRaw(prev, prev.activeSheet, targetR, targetC, formula));
        setSel({ s: { r: targetR, c: targetC }, e: { r: targetR, c: targetC } });
        setExtendMode(false);
        toast.success(`${formula} inserida em ${colToLetter(targetC)}${targetR + 1}`);
        return;
      }
      setDraft(item.template);
      setEditingFx(true);
      requestAnimationFrame(() => {
        fxInputRef.current?.focus();
      });
    };

    // Autocomplete simples quando digita `=...`
    const formulaSuggestions = useMemo(() => {
      if (!editingFx || !draft.startsWith("=")) return [];
      const m = /^=([A-Za-zÀ-ÿ.]+)$/.exec(draft.trim());
      if (!m) return [];
      const q = m[1].toUpperCase();
      return FORMULA_CATALOG.filter(
        (f) => f.pt.startsWith(q) || f.en.startsWith(q),
      ).slice(0, 5);
    }, [editingFx, draft]);

    // Copiar e colar TSV
    const handleCopy = async () => {
      const tsv = rangeToTsv(sheet, evalMap, normSel);
      try {
        await navigator.clipboard.writeText(tsv);
        toast.success(`Copiado (${rangeRef(normSel)})`);
      } catch {
        toast.info("Não foi possível acessar a área de transferência.");
      }
    };

    const handlePaste = async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text) return;
        applyWb((prev) => pasteTsv(prev, prev.activeSheet, normSel.s.r, normSel.s.c, text));
        toast.success("Colado na planilha");
      } catch {
        toast.info("Permita o acesso à área de transferência ou cole direto na barra fx.");
      }
    };

    // Estatísticas do intervalo quando > 1 célula selecionada
    const isMultiSelection = normSel.s.r !== normSel.e.r || normSel.s.c !== normSel.e.c;
    const stats = useMemo(
      () => (isMultiSelection ? computeRangeStats(evalMap, normSel) : null),
      [isMultiSelection, evalMap, normSel],
    );

    // Atalhos de teclado físico (Ctrl+Z, Ctrl+Y, Delete, Enter, Setas)
    const onGridKeyDown = (e: React.KeyboardEvent) => {
      if (editingFx || renamingTab) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        setHistory((h) => (e.shiftKey ? redoHistory(h) : undoHistory(h)));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        setHistory((h) => redoHistory(h));
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        applyWb((prev) => clearRangeValues(prev, prev.activeSheet, normSel));
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        setEditingFx(true);
        requestAnimationFrame(() => fxInputRef.current?.focus());
        return;
      }
      const move: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      if (move[e.key]) {
        e.preventDefault();
        const [dr, dc] = move[e.key];
        const nr = Math.max(0, Math.min(sheet.rows - 1, activePos.r + dr));
        const nc = Math.max(0, Math.min(sheet.cols - 1, activePos.c + dc));
        setSel({ s: { r: nr, c: nc }, e: { r: nr, c: nc } });
      }
    };

    // Troca de aba
    const switchSheet = (idx: number) => {
      commitDraft();
      setHistory((h) => ({
        ...h,
        present: { ...h.present, activeSheet: idx },
      }));
      setSel({ s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
      setTabMenuIdx(null);
      setExtendMode(false);
    };

    const setFilterForCol = (col: number, query: string) => {
      setFiltersBySheet((prev) => {
        const curr = { ...(prev[sheet.id] ?? {}) };
        if (!query.trim()) delete curr[col];
        else curr[col] = query;
        return { ...prev, [sheet.id]: curr };
      });
    };

    const clearAllFilters = () => {
      setFiltersBySheet((prev) => ({ ...prev, [sheet.id]: {} }));
    };

    return (
      <div
        data-spreadsheet-editor
        className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-950"
      >
        {/* 1. Barra de formatação rápida (cabe inteira em 390px sem cortar) */}
        <div
          data-sheet-toolbar
          className="flex items-center gap-1 px-1.5 py-1.5 bg-slate-900 border-b border-slate-800 overflow-x-auto shrink-0"
        >
          <button
            type="button"
            aria-label="Desfazer"
            title="Desfazer"
            disabled={history.past.length === 0}
            onClick={() => setHistory((h) => undoHistory(h))}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-200 disabled:opacity-35 shrink-0"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            aria-label="Refazer"
            title="Refazer"
            disabled={history.future.length === 0}
            onClick={() => setHistory((h) => redoHistory(h))}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-200 disabled:opacity-35 shrink-0"
          >
            <Redo2 size={14} />
          </button>

          <div className="w-px h-4 bg-slate-700 shrink-0" />

          <button
            type="button"
            aria-label="Negrito"
            title="Negrito"
            data-btn-bold
            onClick={toggleBold}
            className={`p-1.5 rounded-lg shrink-0 ${
              activeStyle.bold ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200"
            }`}
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            aria-label="Itálico"
            title="Itálico"
            data-btn-italic
            onClick={toggleItalic}
            className={`p-1.5 rounded-lg shrink-0 ${
              activeStyle.italic ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200"
            }`}
          >
            <Italic size={14} />
          </button>
          <button
            type="button"
            aria-label="Sublinhado"
            title="Sublinhado"
            onClick={toggleUnderline}
            className={`p-1.5 rounded-lg shrink-0 ${
              activeStyle.underline ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200"
            }`}
          >
            <Underline size={14} />
          </button>
          <button
            type="button"
            aria-label="Alinhamento"
            title="Alinhamento"
            onClick={cycleAlign}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-200 shrink-0"
          >
            {activeStyle.align === "center" ? (
              <AlignCenter size={14} />
            ) : activeStyle.align === "right" ? (
              <AlignRight size={14} />
            ) : (
              <AlignLeft size={14} />
            )}
          </button>
          <button
            type="button"
            aria-label="Cores e formatos"
            title="Cores e formatos"
            data-btn-format
            onClick={() => setFormatOpen((v) => !v)}
            className={`p-1.5 rounded-lg shrink-0 ${
              formatOpen ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200"
            }`}
          >
            <Palette size={14} />
          </button>
          <button
            type="button"
            aria-label="Bordas"
            title="Bordas"
            onClick={toggleBorders}
            className={`p-1.5 rounded-lg shrink-0 ${
              activeStyle.borders ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200"
            }`}
          >
            <Grid3x3 size={14} />
          </button>
          <button
            type="button"
            aria-label="Mesclar células"
            title="Mesclar células"
            data-btn-merge
            onClick={handleToggleMerge}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-200 shrink-0"
          >
            <Combine size={14} />
          </button>

          <button
            type="button"
            aria-label="Selecionar intervalo"
            title="Selecionar intervalo (toque na célula final)"
            data-btn-range
            onClick={() => setExtendMode((v) => !v)}
            className={`px-1.5 py-1 rounded-lg text-[11px] font-medium shrink-0 ${
              extendMode ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300"
            }`}
          >
            Sel.
          </button>

          <button
            type="button"
            aria-label="Mais ferramentas"
            title="Ordenar, filtrar, linhas, colunas, congelar"
            data-btn-tools
            onClick={() => {
              commitDraft();
              setToolsOpen(true);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-medium shrink-0 ml-auto"
          >
            <SlidersHorizontal size={13} className="text-blue-400" />
            Dados
          </button>
        </div>

        {/* Banner de filtros ativos */}
        {hasActiveFilters && (
          <div
            data-filter-banner
            className="flex items-center justify-between gap-2 px-3 py-1.5 bg-blue-950/80 border-b border-blue-800/60 text-xs text-blue-200 shrink-0"
          >
            <span className="truncate flex items-center gap-1.5">
              <Filter size={13} />
              Filtro ativo ({visibleRows.length - 1} linha{visibleRows.length - 1 === 1 ? "" : "s"}):{" "}
              {Object.entries(activeFilters)
                .map(([c, q]) => `${colToLetter(Number(c))}="${q}"`)
                .join(", ")}
            </span>
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2 py-0.5 bg-blue-600 rounded text-[11px] font-medium text-white shrink-0"
            >
              Limpar
            </button>
          </div>
        )}

        {/* 2. Grade principal (papel branco estilo Google Sheets) */}
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={onGridKeyDown}
          data-sheet-grid
          className="flex-1 min-h-0 overflow-auto bg-white text-slate-900 outline-none select-none"
        >
          <table
            className="border-collapse table-fixed"
            style={{ fontSize: `${Math.round(13 * scale)}px` }}
          >
            <thead>
              <tr>
                {/* Canto superior esquerdo */}
                <th
                  className="sticky top-0 left-0 z-30 bg-slate-200 border-r border-b border-slate-300 text-[11px] font-semibold text-slate-500"
                  style={{ width: ROW_HEADER_W, minWidth: ROW_HEADER_W, height: COL_HEADER_H }}
                  onClick={() =>
                    setSel({ s: { r: 0, c: 0 }, e: { r: sheet.rows - 1, c: sheet.cols - 1 } })
                  }
                >
                  #
                </th>
                {Array.from({ length: sheet.cols }, (_, c) => {
                  const colSel = c >= normSel.s.c && c <= normSel.e.c;
                  const isFrozenC = c < sheet.freezeCols;
                  const hasFilter = Boolean(activeFilters[c]);
                  const w = colWidthAt(c);
                  return (
                    <th
                      key={c}
                      data-col-header={c}
                      onClick={() => {
                        commitDraft();
                        setSel({ s: { r: 0, c }, e: { r: Math.min(sheet.rows - 1, 20), c } });
                      }}
                      className={`sticky top-0 border-r border-b border-slate-300 text-center text-[11px] font-semibold cursor-pointer ${
                        isFrozenC ? "z-30" : "z-20"
                      } ${colSel ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}
                      style={{
                        width: w,
                        minWidth: w,
                        maxWidth: w,
                        height: COL_HEADER_H,
                        left: isFrozenC ? frozenColLeft[c] : undefined,
                      }}
                    >
                      <span className="inline-flex items-center gap-0.5">
                        {colToLetter(c)}
                        {hasFilter && <Filter size={10} className="text-blue-600" />}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => {
                const rowSel = r >= normSel.s.r && r <= normSel.e.r;
                const isFrozenR = !hasActiveFilters && r < sheet.freezeRows;
                const h = rowHeightAt(r);
                return (
                  <tr key={r} style={{ height: h }}>
                    {/* Número da linha */}
                    <th
                      data-row-header={r}
                      onClick={() => {
                        commitDraft();
                        setSel({ s: { r, c: 0 }, e: { r, c: sheet.cols - 1 } });
                      }}
                      className={`sticky left-0 border-r border-b border-slate-300 text-center text-[11px] font-medium cursor-pointer ${
                        isFrozenR ? "z-30" : "z-20"
                      } ${rowSel ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-500"}`}
                      style={{
                        width: ROW_HEADER_W,
                        minWidth: ROW_HEADER_W,
                        top: isFrozenR ? frozenRowTop[r] : undefined,
                      }}
                    >
                      {r + 1}
                    </th>
                    {Array.from({ length: sheet.cols }, (_, c) => {
                      const k = cellKey(r, c);
                      if (mergeInfo.covered.has(k)) return null;
                      const span = mergeInfo.masters.get(k);
                      const cell = sheet.cells[k];
                      const ev = getCellEval(evalMap, r, c);
                      const st = cell?.style;

                      const isActive = r === activePos.r && c === activePos.c;
                      const inRange = isInRange(r, c, normSel);
                      const isEndCorner = r === normSel.e.r && c === normSel.e.c;
                      const isHit = searchHitSet.has(k);
                      const isCurrentHit =
                        activeHit?.sheetIdx === wb.activeSheet &&
                        activeHit.r === r &&
                        activeHit.c === c;

                      const isFrozenC = c < sheet.freezeCols;
                      const stickyStyle: React.CSSProperties = {};
                      let zClass = "";
                      if (isFrozenR && isFrozenC) {
                        stickyStyle.position = "sticky";
                        stickyStyle.top = frozenRowTop[r];
                        stickyStyle.left = frozenColLeft[c];
                        zClass = "z-20";
                      } else if (isFrozenR) {
                        stickyStyle.position = "sticky";
                        stickyStyle.top = frozenRowTop[r];
                        zClass = "z-10";
                      } else if (isFrozenC) {
                        stickyStyle.position = "sticky";
                        stickyStyle.left = frozenColLeft[c];
                        zClass = "z-10";
                      }

                      const align =
                        st?.align ??
                        (ev.kind === "number" ? "right" : ev.kind === "boolean" ? "center" : "left");

                      const bgColor = isCurrentHit
                        ? "#FDBA74"
                        : isHit
                          ? "#FEF08A"
                          : st?.bgColor
                            ? st.bgColor
                            : inRange && !isActive
                              ? "#DBEAFE"
                              : "#FFFFFF";

                      const textColor =
                        ev.kind === "error" ? "#DC2626" : st?.color ?? "#0F172A";

                      const borderTop = st?.borders?.top ? "1px solid #334155" : undefined;
                      const borderRight = st?.borders?.right
                        ? "1px solid #334155"
                        : "1px solid #E2E8F0";
                      const borderBottom = st?.borders?.bottom
                        ? "1px solid #334155"
                        : "1px solid #E2E8F0";
                      const borderLeft = st?.borders?.left ? "1px solid #334155" : undefined;

                      return (
                        <td
                          key={c}
                          data-cell={k}
                          rowSpan={span?.rowSpan}
                          colSpan={span?.colSpan}
                          onClick={(e) => selectCell(r, c, e.shiftKey)}
                          className={`relative px-1.5 py-0.5 align-middle overflow-hidden ${zClass} ${
                            st?.wrap ? "whitespace-pre-wrap break-words" : "whitespace-nowrap text-ellipsis"
                          }`}
                          style={{
                            ...stickyStyle,
                            backgroundColor: bgColor,
                            color: textColor,
                            fontWeight: st?.bold ? 700 : 400,
                            fontStyle: st?.italic ? "italic" : "normal",
                            textDecoration:
                              [st?.underline ? "underline" : "", st?.strike ? "line-through" : ""]
                                .filter(Boolean)
                                .join(" ") || undefined,
                            fontSize: st?.fontSize
                              ? `${Math.round(st.fontSize * 1.15 * scale)}px`
                              : undefined,
                            textAlign: align,
                            borderTop,
                            borderRight,
                            borderBottom,
                            borderLeft,
                            boxShadow: isActive
                              ? "inset 0 0 0 2px #2563EB"
                              : isFrozenR && r === sheet.freezeRows - 1
                                ? "inset 0 -2px 0 #94A3B8"
                                : isFrozenC && c === sheet.freezeCols - 1
                                  ? "inset -2px 0 0 #94A3B8"
                                  : undefined,
                          }}
                        >
                          {ev.display}
                          {isEndCorner && (
                            <span
                              data-selection-handle
                              onPointerDown={onHandlePointerDown}
                              onPointerMove={onHandlePointerMove}
                              onPointerUp={onHandlePointerUp}
                              className="absolute bottom-0 right-0 w-3 h-3 bg-blue-600 border border-white rounded-full translate-x-1/3 translate-y-1/3 touch-none cursor-crosshair z-20"
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="p-2 flex gap-2 bg-slate-50 border-t border-slate-200">
            <button
              type="button"
              onClick={() =>
                applyWb((prev) => ({
                  ...prev,
                  sheets: prev.sheets.map((s, i) =>
                    i === prev.activeSheet ? { ...s, rows: s.rows + 20 } : s,
                  ),
                }))
              }
              className="px-3 py-1 bg-white border border-slate-300 rounded text-xs text-slate-600"
            >
              +20 linhas
            </button>
            <button
              type="button"
              onClick={() =>
                applyWb((prev) => ({
                  ...prev,
                  sheets: prev.sheets.map((s, i) =>
                    i === prev.activeSheet ? { ...s, cols: s.cols + 5 } : s,
                  ),
                }))
              }
              className="px-3 py-1 bg-white border border-slate-300 rounded text-xs text-slate-600"
            >
              +5 colunas
            </button>
          </div>
        </div>

        {/* Painel expansível de formatação (cores / formato / alinhamento) */}
        {formatOpen && (
          <FormatSheet
            textColor={activeStyle.color}
            bgColor={activeStyle.bgColor}
            align={activeStyle.align}
            numFmt={activeStyle.numFmt}
            wrap={activeStyle.wrap}
            onTextColor={(hex) => patchStyle({ color: hex || undefined })}
            onBgColor={(hex) => patchStyle({ bgColor: hex || undefined })}
            onAlign={(a) => patchStyle({ align: a })}
            onNumFmt={(f: NumFormat) => patchStyle({ numFmt: f, rawNumFmt: undefined })}
            onToggleWrap={() => patchStyle({ wrap: !activeStyle.wrap })}
            onClose={() => setFormatOpen(false)}
          />
        )}

        {/* Sugestões de fórmula ao digitar =... */}
        {formulaSuggestions.length > 0 && (
          <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-900 border-t border-slate-800 overflow-x-auto shrink-0">
            {formulaSuggestions.map((f) => (
              <button
                key={f.pt}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(`=${f.pt}(`);
                  fxInputRef.current?.focus();
                }}
                className="px-2 py-1 bg-slate-800 border border-slate-700 rounded-md text-xs text-blue-300 font-mono shrink-0"
              >
                ={f.pt}()
              </button>
            ))}
          </div>
        )}

        {/* Resumo estatístico do intervalo (Soma · Média · Cont) */}
        {stats && stats.count > 0 && (
          <div
            data-range-stats
            className="flex items-center gap-3 px-3 py-1 bg-slate-900 border-t border-slate-800 text-[11px] text-slate-300 overflow-x-auto shrink-0"
          >
            <span className="text-slate-400">Cont: {stats.count}</span>
            {stats.numCount > 0 && (
              <>
                <span className="font-medium text-emerald-400">
                  Soma: {fmtStat.format(stats.sum)}
                </span>
                <span>Média: {fmtStat.format(stats.avg)}</span>
                <span>Mín: {fmtStat.format(stats.min)}</span>
                <span>Máx: {fmtStat.format(stats.max)}</span>
              </>
            )}
          </div>
        )}

        {/* 3. Barra de fórmula (fx) estilo Google Sheets Mobile */}
        <div
          data-formula-bar
          className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 border-t border-slate-700 shrink-0"
        >
          <span
            data-active-ref
            className="px-2 py-1 bg-slate-800 rounded text-xs font-mono font-semibold text-blue-300 shrink-0 min-w-[3rem] text-center"
          >
            {rangeRef(normSel)}
          </span>
          <button
            type="button"
            aria-label="Inserir fórmula"
            title="Inserir fórmula"
            data-fx-button
            onClick={() => setFormulaOpen(true)}
            className="px-2 py-1 bg-slate-800 rounded text-xs font-serif italic font-bold text-emerald-400 shrink-0"
          >
            fx
          </button>
          <input
            ref={fxInputRef}
            type="text"
            value={draft}
            onFocus={() => setEditingFx(true)}
            onChange={(e) => {
              setEditingFx(true);
              setDraft(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitDraft();
                // Desce para a linha de baixo igual Google Sheets / Excel
                setSel({
                  s: { r: Math.min(sheet.rows - 1, activePos.r + 1), c: activePos.c },
                  e: { r: Math.min(sheet.rows - 1, activePos.r + 1), c: activePos.c },
                });
              } else if (e.key === "Tab") {
                e.preventDefault();
                commitDraft();
                setSel({
                  s: { r: activePos.r, c: Math.min(sheet.cols - 1, activePos.c + 1) },
                  e: { r: activePos.r, c: Math.min(sheet.cols - 1, activePos.c + 1) },
                });
              } else if (e.key === "Escape") {
                setDraft(activeRaw);
                setEditingFx(false);
                fxInputRef.current?.blur();
              }
            }}
            placeholder="Digite texto, número ou =SOMA(A1:A5)"
            aria-label="Valor ou fórmula da célula"
            data-fx-input
            className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-800 rounded-lg text-sm text-slate-100 outline-none focus:ring-2 focus:ring-blue-500"
          />
          {(editingFx || draft !== activeRaw) && (
            <>
              <button
                type="button"
                aria-label="Cancelar edição da célula"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(activeRaw);
                  setEditingFx(false);
                  fxInputRef.current?.blur();
                }}
                className="p-1.5 bg-slate-700 rounded-lg text-slate-300 shrink-0"
              >
                <X size={15} />
              </button>
              <button
                type="button"
                aria-label="Confirmar edição da célula"
                data-fx-confirm
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  commitDraft();
                  fxInputRef.current?.blur();
                }}
                className="p-1.5 bg-emerald-600 rounded-lg text-white shrink-0"
              >
                <Check size={15} />
              </button>
            </>
          )}
        </div>

        {/* 4. Barra de abas no rodapé (estilo Google Sheets) */}
        <div
          data-sheet-tabs
          className="flex items-center gap-1 px-2 py-1 bg-slate-950 border-t border-slate-800 overflow-x-auto shrink-0"
        >
          <button
            type="button"
            aria-label="Nova aba"
            title="Adicionar aba"
            data-add-sheet
            onClick={() => {
              commitDraft();
              applyWb((prev) => addSheet(prev));
              setSel({ s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
            }}
            className="p-1.5 rounded-lg bg-slate-800 text-emerald-400 shrink-0"
          >
            <Plus size={15} />
          </button>

          {wb.sheets.map((s, idx) => {
            const active = idx === wb.activeSheet;
            return (
              <button
                key={s.id}
                type="button"
                data-sheet-tab={s.name}
                onClick={() => {
                  if (active) setTabMenuIdx(idx);
                  else switchSheet(idx);
                }}
                className={`flex items-center gap-1 px-3 py-1 rounded-t-lg text-xs font-medium shrink-0 border-b-2 ${
                  active
                    ? "bg-slate-800 text-emerald-300 border-emerald-400"
                    : "bg-slate-900/60 text-slate-400 border-transparent"
                }`}
              >
                <span>{s.name}</span>
                {active && <ChevronDown size={12} />}
              </button>
            );
          })}
        </div>

        {/* Menu da aba ativa (Renomear / Duplicar / Excluir) */}
        {tabMenuIdx !== null && wb.sheets[tabMenuIdx] && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center" data-tab-menu>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setTabMenuIdx(null)}
              className="absolute inset-0"
            />
            <div className="relative w-full max-w-lg bg-slate-900 border-t border-slate-700 rounded-t-2xl p-4 space-y-2 text-sm">
              <p className="font-semibold pb-1">Aba: {wb.sheets[tabMenuIdx].name}</p>
              <button
                type="button"
                onClick={() => {
                  setRenamingTab({ idx: tabMenuIdx, value: wb.sheets[tabMenuIdx].name });
                  setTabMenuIdx(null);
                }}
                className="w-full text-left px-3 py-2.5 bg-slate-800 rounded-xl"
              >
                Renomear aba
              </button>
              <button
                type="button"
                onClick={() => {
                  applyWb((prev) => duplicateSheet(prev, tabMenuIdx));
                  setTabMenuIdx(null);
                }}
                className="w-full text-left px-3 py-2.5 bg-slate-800 rounded-xl"
              >
                Duplicar aba
              </button>
              {wb.sheets.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    applyWb((prev) => deleteSheet(prev, tabMenuIdx));
                    setSel({ s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
                    setTabMenuIdx(null);
                  }}
                  className="w-full text-left px-3 py-2.5 bg-slate-800 rounded-xl text-red-400"
                >
                  Excluir aba
                </button>
              )}
            </div>
          </div>
        )}

        {/* Dialog de renomear aba */}
        {renamingTab && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
            <div className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3">
              <p className="text-sm font-semibold">Renomear aba</p>
              <input
                type="text"
                autoFocus
                value={renamingTab.value}
                onChange={(e) => setRenamingTab({ ...renamingTab, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    applyWb((prev) => renameSheet(prev, renamingTab.idx, renamingTab.value));
                    setRenamingTab(null);
                  }
                }}
                className="w-full px-3 py-2 bg-slate-800 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRenamingTab(null)}
                  className="flex-1 py-2 bg-slate-700 rounded-lg text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWb((prev) => renameSheet(prev, renamingTab.idx, renamingTab.value));
                    setRenamingTab(null);
                  }}
                  className="flex-1 py-2 bg-blue-600 rounded-lg text-sm font-medium"
                >
                  Salvar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Seletor rápido de fórmulas fx */}
        {formulaOpen && (
          <FormulaPickerModal
            onPick={handlePickFormula}
            onClose={() => setFormulaOpen(false)}
          />
        )}

        {/* Menu de ferramentas (ordenar, filtrar, linhas/colunas, congelar) */}
        {toolsOpen && (
          <SheetToolsModal
            col={activePos.c}
            row={activePos.r}
            freezeRows={sheet.freezeRows}
            freezeCols={sheet.freezeCols}
            currentFilter={activeFilters[activePos.c] ?? ""}
            onSort={(dir, hasHeader) =>
              applyWb((prev) =>
                sortSheetByColumn(prev, prev.activeSheet, evalMap, activePos.c, dir, hasHeader),
              )
            }
            onApplyFilter={(q) => setFilterForCol(activePos.c, q)}
            onInsertRowAbove={() => applyWb((prev) => insertRow(prev, prev.activeSheet, activePos.r))}
            onInsertRowBelow={() =>
              applyWb((prev) => insertRow(prev, prev.activeSheet, activePos.r + 1))
            }
            onDeleteRow={() => applyWb((prev) => deleteRow(prev, prev.activeSheet, activePos.r))}
            onInsertColLeft={() => applyWb((prev) => insertCol(prev, prev.activeSheet, activePos.c))}
            onInsertColRight={() =>
              applyWb((prev) => insertCol(prev, prev.activeSheet, activePos.c + 1))
            }
            onDeleteCol={() => applyWb((prev) => deleteCol(prev, prev.activeSheet, activePos.c))}
            onToggleFreezeRow={() =>
              applyWb((prev) =>
                setFreeze(prev, prev.activeSheet, sheet.freezeRows > 0 ? 0 : 1, sheet.freezeCols),
              )
            }
            onToggleFreezeCol={() =>
              applyWb((prev) =>
                setFreeze(prev, prev.activeSheet, sheet.freezeRows, sheet.freezeCols > 0 ? 0 : 1),
              )
            }
            onCopy={() => void handleCopy()}
            onPaste={() => void handlePaste()}
            onClear={() => applyWb((prev) => clearRangeValues(prev, prev.activeSheet, normSel))}
            onWidenCol={() =>
              applyWb((prev) =>
                setColWidth(
                  prev,
                  prev.activeSheet,
                  activePos.c,
                  (sheet.colWidths[activePos.c] ?? DEFAULT_COL_WIDTH) + 32,
                ),
              )
            }
            onNarrowCol={() =>
              applyWb((prev) =>
                setColWidth(
                  prev,
                  prev.activeSheet,
                  activePos.c,
                  (sheet.colWidths[activePos.c] ?? DEFAULT_COL_WIDTH) - 24,
                ),
              )
            }
            onExportCsv={() => onExportCsv?.(commitDraft())}
            onClose={() => setToolsOpen(false)}
          />
        )}
      </div>
    );
  },
);

SpreadsheetEditor.displayName = "SpreadsheetEditor";
export default SpreadsheetEditor;

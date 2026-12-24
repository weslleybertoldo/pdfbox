import { useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpZA,
  Columns3,
  Copy,
  ClipboardPaste,
  Eraser,
  Filter,
  Lock,
  Plus,
  Rows3,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { FORMULA_CATALOG, type FormulaCatalogItem } from "../lib/sheet/formulas";
import type { CellAlign, NumFormat } from "../lib/sheet/types";
import { colToLetter } from "../lib/sheet/coords";

const TEXT_COLORS = [
  { hex: "", label: "Padrão" },
  { hex: "#0F172A", label: "Preto" },
  { hex: "#DC2626", label: "Vermelho" },
  { hex: "#EA580C", label: "Laranja" },
  { hex: "#15803D", label: "Verde" },
  { hex: "#1D4ED8", label: "Azul" },
  { hex: "#7E22CE", label: "Roxo" },
  { hex: "#FFFFFF", label: "Branco" },
];

const BG_COLORS = [
  { hex: "", label: "Sem cor" },
  { hex: "#FEF08A", label: "Amarelo" },
  { hex: "#BBF7D0", label: "Verde claro" },
  { hex: "#BFDBFE", label: "Azul claro" },
  { hex: "#FECACA", label: "Vermelho claro" },
  { hex: "#E9D5FF", label: "Roxo claro" },
  { hex: "#E2E8F0", label: "Cinza claro" },
  { hex: "#1E293B", label: "Escuro" },
  { hex: "#1D4ED8", label: "Azul forte" },
  { hex: "#15803D", label: "Verde forte" },
];

const NUM_FORMATS: { id: NumFormat; label: string; sample: string }[] = [
  { id: "general", label: "Automático", sample: "1234,5" },
  { id: "currency", label: "Moeda (R$)", sample: "R$ 1.234,50" },
  { id: "percent", label: "Porcentagem", sample: "12,5%" },
  { id: "number", label: "Número", sample: "1.234,50" },
  { id: "date", label: "Data", sample: "24/12/2026" },
  { id: "text", label: "Texto puro", sample: "00123" },
];

/** Painel inferior de formatação estilo Google Sheets Mobile (cores, alinhamento, formato). */
export const FormatSheet = ({
  textColor,
  bgColor,
  align,
  numFmt,
  wrap,
  onTextColor,
  onBgColor,
  onAlign,
  onNumFmt,
  onToggleWrap,
  onClose,
}: {
  textColor?: string;
  bgColor?: string;
  align?: CellAlign;
  numFmt?: NumFormat;
  wrap?: boolean;
  onTextColor: (hex: string) => void;
  onBgColor: (hex: string) => void;
  onAlign: (a: CellAlign) => void;
  onNumFmt: (f: NumFormat) => void;
  onToggleWrap: () => void;
  onClose: () => void;
}) => (
  <div
    data-sheet-format-panel
    className="bg-slate-900 border-t border-slate-700 px-3 py-3 space-y-3 text-xs max-h-64 overflow-y-auto shrink-0"
  >
    <div className="flex items-center justify-between">
      <span className="font-semibold text-slate-200">Formatar célula</span>
      <button type="button" aria-label="Fechar formatação" onClick={onClose} className="p-1 text-slate-400">
        <X size={16} />
      </button>
    </div>

    {/* Cor do texto */}
    <div className="space-y-1">
      <p className="text-[11px] text-slate-400">Cor do texto</p>
      <div className="flex flex-wrap gap-1.5">
        {TEXT_COLORS.map((c) => (
          <button
            key={c.label}
            type="button"
            aria-label={`Cor do texto ${c.label}`}
            title={c.label}
            onClick={() => onTextColor(c.hex)}
            className={`w-7 h-7 rounded-full border border-slate-600 flex items-center justify-center text-[10px] font-bold ${
              (textColor ?? "") === c.hex ? "ring-2 ring-blue-400" : ""
            }`}
            style={{ backgroundColor: c.hex || "#ffffff", color: c.hex === "#FFFFFF" ? "#0f172a" : "#ffffff" }}
          >
            {!c.hex && <span className="text-slate-900">A</span>}
          </button>
        ))}
      </div>
    </div>

    {/* Cor de fundo */}
    <div className="space-y-1">
      <p className="text-[11px] text-slate-400">Cor de preenchimento</p>
      <div className="flex flex-wrap gap-1.5">
        {BG_COLORS.map((c) => (
          <button
            key={c.label}
            type="button"
            aria-label={`Cor de fundo ${c.label}`}
            title={c.label}
            onClick={() => onBgColor(c.hex)}
            className={`w-7 h-7 rounded-full border border-slate-600 flex items-center justify-center text-[10px] ${
              (bgColor ?? "") === c.hex ? "ring-2 ring-blue-400" : ""
            }`}
            style={{ backgroundColor: c.hex || "#ffffff" }}
          >
            {!c.hex && <span className="text-red-500 font-bold">/</span>}
          </button>
        ))}
      </div>
    </div>

    {/* Alinhamento + Quebra de linha */}
    <div className="flex items-center gap-2 flex-wrap">
      <div className="flex bg-slate-800 rounded-lg p-0.5">
        {(
          [
            ["left", "Esquerda"],
            ["center", "Centro"],
            ["right", "Direita"],
          ] as [CellAlign, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onAlign(id)}
            className={`px-2.5 py-1 rounded-md ${
              align === id ? "bg-blue-600 text-white" : "text-slate-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onToggleWrap}
        className={`px-2.5 py-1.5 rounded-lg border ${
          wrap
            ? "bg-blue-600 border-blue-500 text-white"
            : "bg-slate-800 border-slate-700 text-slate-300"
        }`}
      >
        Quebrar texto
      </button>
    </div>

    {/* Formato numérico */}
    <div className="space-y-1">
      <p className="text-[11px] text-slate-400">Formato do número</p>
      <div className="grid grid-cols-2 gap-1.5">
        {NUM_FORMATS.map((f) => (
          <button
            key={f.id}
            type="button"
            data-numfmt={f.id}
            onClick={() => onNumFmt(f.id)}
            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-left ${
              (numFmt ?? "general") === f.id
                ? "bg-blue-600/20 border-blue-500 text-blue-200"
                : "bg-slate-800 border-slate-700 text-slate-300"
            }`}
          >
            <span>{f.label}</span>
            <span className="text-[10px] text-slate-400">{f.sample}</span>
          </button>
        ))}
      </div>
    </div>
  </div>
);

/** Seletor rápido de fórmulas PT-BR (`fx`). */
export const FormulaPickerModal = ({
  onPick,
  onClose,
}: {
  onPick: (item: FormulaCatalogItem) => void;
  onClose: () => void;
}) => {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const list = q
    ? FORMULA_CATALOG.filter(
        (f) =>
          f.pt.toLowerCase().includes(q) ||
          f.en.toLowerCase().includes(q) ||
          f.desc.toLowerCase().includes(q),
      )
    : FORMULA_CATALOG;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center" data-formula-picker>
      <button type="button" aria-label="Fechar" onClick={onClose} className="absolute inset-0" />
      <div className="relative w-full max-w-lg bg-slate-900 border-t border-slate-700 rounded-t-2xl p-4 space-y-3 max-h-[75vh] flex flex-col">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Inserir fórmula</p>
          <button type="button" aria-label="Fechar" onClick={onClose} className="p-1 text-slate-400">
            <X size={18} />
          </button>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar função (SOMA, MÉDIA, SE, PROCV…)"
          className="w-full px-3 py-2 bg-slate-800 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="overflow-y-auto space-y-1.5">
          {list.map((item) => (
            <button
              key={item.pt}
              type="button"
              data-formula-item={item.pt}
              onClick={() => onPick(item)}
              className="w-full text-left px-3 py-2 bg-slate-800 active:bg-slate-700 rounded-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-blue-400">={item.pt}()</span>
                <span className="text-[11px] text-slate-400 font-mono truncate">{item.template}</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/** Sheet de ferramentas da planilha: ordenar, filtrar, linhas/colunas, congelar, copiar/colar. */
export const SheetToolsModal = ({
  col,
  row,
  freezeRows,
  freezeCols,
  currentFilter,
  onSort,
  onApplyFilter,
  onInsertRowAbove,
  onInsertRowBelow,
  onDeleteRow,
  onInsertColLeft,
  onInsertColRight,
  onDeleteCol,
  onToggleFreezeRow,
  onToggleFreezeCol,
  onCopy,
  onPaste,
  onClear,
  onWidenCol,
  onNarrowCol,
  onExportCsv,
  onClose,
}: {
  col: number;
  row: number;
  freezeRows: number;
  freezeCols: number;
  currentFilter: string;
  onSort: (dir: "asc" | "desc", hasHeader: boolean) => void;
  onApplyFilter: (query: string) => void;
  onInsertRowAbove: () => void;
  onInsertRowBelow: () => void;
  onDeleteRow: () => void;
  onInsertColLeft: () => void;
  onInsertColRight: () => void;
  onDeleteCol: () => void;
  onToggleFreezeRow: () => void;
  onToggleFreezeCol: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onClear: () => void;
  onWidenCol: () => void;
  onNarrowCol: () => void;
  onExportCsv: () => void;
  onClose: () => void;
}) => {
  const [filterText, setFilterText] = useState(currentFilter);
  const [hasHeader, setHasHeader] = useState(true);
  const colLabel = colToLetter(col);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center" data-sheet-tools>
      <button type="button" aria-label="Fechar" onClick={onClose} className="absolute inset-0" />
      <div className="relative w-full max-w-lg bg-slate-900 border-t border-slate-700 rounded-t-2xl p-4 space-y-3 max-h-[82vh] overflow-y-auto text-sm">
        <div className="flex items-center justify-between">
          <p className="font-semibold">
            Ferramentas — Coluna {colLabel} · Linha {row + 1}
          </p>
          <button type="button" aria-label="Fechar" onClick={onClose} className="p-1 text-slate-400">
            <X size={18} />
          </button>
        </div>

        {/* Ordenar e Filtrar */}
        <div className="bg-slate-800/70 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">Ordenar coluna {colLabel}</span>
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
                className="rounded"
              />
              1ª linha é cabeçalho
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-sort-asc
              onClick={() => { onSort("asc", hasHeader); onClose(); }}
              className="flex items-center justify-center gap-1.5 py-2 bg-slate-700 rounded-lg text-xs"
            >
              <ArrowDownAZ size={15} className="text-blue-400" /> Ordenar A → Z
            </button>
            <button
              type="button"
              data-sort-desc
              onClick={() => { onSort("desc", hasHeader); onClose(); }}
              className="flex items-center justify-center gap-1.5 py-2 bg-slate-700 rounded-lg text-xs"
            >
              <ArrowUpZA size={15} className="text-blue-400" /> Ordenar Z → A
            </button>
          </div>

          <div className="pt-1 border-t border-slate-700/80 space-y-1.5">
            <span className="text-xs font-medium text-slate-300 flex items-center gap-1">
              <Filter size={13} className="text-blue-400" /> Filtrar coluna {colLabel}
            </span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { onApplyFilter(filterText); onClose(); }
                }}
                placeholder="Contém o texto…"
                data-filter-input
                className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-900 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                data-filter-apply
                onClick={() => { onApplyFilter(filterText); onClose(); }}
                className="px-3 py-1.5 bg-blue-600 rounded-lg text-xs font-medium"
              >
                Filtrar
              </button>
              {currentFilter && (
                <button
                  type="button"
                  onClick={() => { onApplyFilter(""); onClose(); }}
                  className="px-2.5 py-1.5 bg-slate-700 rounded-lg text-xs"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Linhas e Colunas */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button type="button" data-insert-row-above onClick={() => { onInsertRowAbove(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            <Plus size={15} className="text-emerald-400" /> Linha acima
          </button>
          <button type="button" data-insert-row-below onClick={() => { onInsertRowBelow(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            <Rows3 size={15} className="text-emerald-400" /> Linha abaixo
          </button>
          <button type="button" data-insert-col-left onClick={() => { onInsertColLeft(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            <Plus size={15} className="text-blue-400" /> Coluna à esq.
          </button>
          <button type="button" data-insert-col-right onClick={() => { onInsertColRight(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            <Columns3 size={15} className="text-blue-400" /> Coluna à dir.
          </button>
          <button type="button" data-delete-row onClick={() => { onDeleteRow(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl text-red-300">
            <Trash2 size={15} className="text-red-400" /> Excluir linha {row + 1}
          </button>
          <button type="button" data-delete-col onClick={() => { onDeleteCol(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl text-red-300">
            <Trash2 size={15} className="text-red-400" /> Excluir col. {colLabel}
          </button>
        </div>

        {/* Congelar e Largura */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button type="button" data-freeze-row onClick={() => { onToggleFreezeRow(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            {freezeRows > 0 ? <Unlock size={15} className="text-amber-400" /> : <Lock size={15} className="text-amber-400" />}
            {freezeRows > 0 ? "Descongelar linhas" : "Congelar 1ª linha"}
          </button>
          <button type="button" data-freeze-col onClick={() => { onToggleFreezeCol(); onClose(); }}
            className="flex items-center gap-2 px-3 py-2.5 bg-slate-800 rounded-xl">
            {freezeCols > 0 ? <Unlock size={15} className="text-amber-400" /> : <Lock size={15} className="text-amber-400" />}
            {freezeCols > 0 ? "Descongelar colunas" : "Congelar 1ª coluna"}
          </button>
          <button type="button" onClick={onNarrowCol}
            className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-800 rounded-xl">
            Estreitar col. {colLabel}
          </button>
          <button type="button" onClick={onWidenCol}
            className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-800 rounded-xl">
            Alargar col. {colLabel}
          </button>
        </div>

        {/* Copiar / Colar / Limpar / CSV */}
        <div className="grid grid-cols-3 gap-2 text-xs">
          <button type="button" onClick={() => { onCopy(); onClose(); }}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-800 rounded-xl">
            <Copy size={14} className="text-blue-400" /> Copiar
          </button>
          <button type="button" onClick={() => { onPaste(); onClose(); }}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-800 rounded-xl">
            <ClipboardPaste size={14} className="text-blue-400" /> Colar
          </button>
          <button type="button" onClick={() => { onClear(); onClose(); }}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-800 rounded-xl">
            <Eraser size={14} className="text-amber-400" /> Limpar
          </button>
        </div>

        <button
          type="button"
          onClick={() => { onExportCsv(); onClose(); }}
          className="w-full py-2.5 border border-slate-700 rounded-xl text-xs text-slate-300"
        >
          Exportar aba ativa como .csv
        </button>
      </div>
    </div>
  );
};

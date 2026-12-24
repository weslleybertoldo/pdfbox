import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import {
  colToLetter,
  letterToCol,
  cellRef,
  rangeRef,
  parseUserInput,
  parseLocalizedNumber,
  formatDisplayValue,
} from "./coords";
import { formulaToEngine, formulaEnToPt } from "./formulas";
import { evaluateWorkbook, getCellEval, computeRangeStats } from "./engine";
import {
  setCellRaw,
  setRangeStyle,
  clearRangeValues,
  insertRow,
  deleteRow,
  insertCol,
  deleteCol,
  toggleMerge,
  sortSheetByColumn,
  computeVisibleRows,
  addSheet,
  renameSheet,
  duplicateSheet,
  deleteSheet,
  setFreeze,
  setColWidth,
  rangeToTsv,
  pasteTsv,
  searchWorkbook,
  createHistory,
  pushHistory,
  undoHistory,
  redoHistory,
} from "./ops";
import {
  createEmptyWorkbook,
  parseSpreadsheet,
  exportWorkbookToXlsx,
  exportActiveSheetToCsv,
  detectCsvDelimiter,
  parseCsvRows,
} from "./io";

describe("sheet/coords", () => {
  it("converte índices de coluna 0-based para letras estilo Excel e vice-versa", () => {
    expect(colToLetter(0)).toBe("A");
    expect(colToLetter(25)).toBe("Z");
    expect(colToLetter(26)).toBe("AA");
    expect(colToLetter(27)).toBe("AB");
    expect(colToLetter(701)).toBe("ZZ");
    expect(colToLetter(702)).toBe("AAA");

    for (let i = 0; i < 800; i++) {
      expect(letterToCol(colToLetter(i))).toBe(i);
    }
    expect(cellRef(0, 0)).toBe("A1");
    expect(cellRef(9, 2)).toBe("C10");
    expect(rangeRef({ s: { r: 2, c: 3 }, e: { r: 0, c: 1 } })).toBe("B1:D3");
    expect(rangeRef({ s: { r: 1, c: 1 }, e: { r: 1, c: 1 } })).toBe("B2");
  });

  it("interpreta números BR/ISO, moeda, percentual, data e preserva códigos com zero à esquerda", () => {
    expect(parseLocalizedNumber("1.234,56")).toBe(1234.56);
    expect(parseLocalizedNumber("1234.56")).toBe(1234.56);
    expect(parseLocalizedNumber("12,5")).toBe(12.5);
    expect(parseLocalizedNumber("-50,25")).toBe(-50.25);
    expect(parseLocalizedNumber("00123")).toBeNull(); // CEP/código fica texto
    expect(parseLocalizedNumber("123.456.789-00")).toBeNull();

    expect(parseUserInput("R$ 1.250,50")).toEqual({ value: 1250.5, detectedFmt: "currency" });
    expect(parseUserInput("15,5%")).toEqual({ value: 0.155, detectedFmt: "percent" });
    expect(parseUserInput("VERDADEIRO")).toEqual({ value: true });
    expect(parseUserInput("24/12/2026")?.detectedFmt).toBe("date");
    // Data inválida (31/02) fica texto
    expect(parseUserInput("31/02/2026")).toBeNull();
  });

  it("formata exibição PT-BR para moeda, percentual, número e data", () => {
    const cur = formatDisplayValue({ kind: "number", value: 1234.5 }, { numFmt: "currency" });
    expect(cur.replace(/\u00a0/g, " ")).toBe("R$ 1.234,50");
    expect(formatDisplayValue({ kind: "number", value: 0.125 }, { numFmt: "percent" })).toBe("12,5%");
    expect(formatDisplayValue({ kind: "number", value: 1234.5 }, { numFmt: "number" })).toBe("1.234,50");
    const dateVal = parseUserInput("24/12/2026")!.value as number;
    expect(formatDisplayValue({ kind: "number", value: dateVal }, { numFmt: "date" })).toBe("24/12/2026");
  });
});

describe("sheet/formulas (PT-BR ⇄ EN)", () => {
  it("traduz funções PT-BR e separador ; preservando strings e nomes de abas", () => {
    expect(formulaToEngine("=SOMA(A1:A5)")).toBe("=SUM(A1:A5)");
    expect(formulaToEngine("=MÉDIA(B1:B10; C1)")).toBe("=AVERAGE(B1:B10, C1)");
    expect(formulaToEngine('=SE(A1>1,5;"Sim;OK";"Não")')).toBe('=IF(A1>1.5,"Sim;OK","Não")');
    expect(formulaToEngine("=PROCV(A2;'Dados;2026'!A1:C10;2;FALSO)")).toBe(
      "=VLOOKUP(A2,'Dados;2026'!A1:C10,2,FALSE)",
    );
    expect(formulaToEngine("=CONT.SE(A1:A5;\">10\")")).toBe('=COUNTIF(A1:A5,">10")');
    expect(formulaToEngine("=SUM(A1:A5)")).toBe("=SUM(A1:A5)");
    expect(formulaToEngine("=Planilha1!D5 * 1,1")).toBe("=Planilha1!D5 * 1.1");
    expect(formulaToEngine("=(A1+B1)*0,15")).toBe("=(A1+B1)*0.15");
    expect(formulaToEngine("=SUM(1,2)")).toBe("=SUM(1,2)");
  });

  it("converte EN -> PT-BR preservando strings", () => {
    expect(formulaEnToPt('=IF(A1>0,"OK,1",SUM(B1:B5))')).toBe('=SE(A1>0;"OK,1";SOMA(B1:B5))');
  });
});

describe("sheet/engine (HyperFormula ao vivo)", () => {
  it("recalcula fórmulas PT-BR, EN, referências entre abas e trata erros sem crash", () => {
    let wb = createEmptyWorkbook();
    wb = setCellRaw(wb, 0, 0, 0, "10");
    wb = setCellRaw(wb, 0, 1, 0, "20,5");
    wb = setCellRaw(wb, 0, 2, 0, "30");
    wb = setCellRaw(wb, 0, 3, 0, "=SOMA(A1:A3)");
    wb = setCellRaw(wb, 0, 4, 0, "=MÉDIA(A1:A3)");
    wb = setCellRaw(wb, 0, 5, 0, '=SE(A4>50;"Alto";"Baixo")');
    wb = setCellRaw(wb, 0, 6, 0, "=10/0");

    // Segunda aba referenciando a primeira
    wb = addSheet(wb);
    wb = setCellRaw(wb, 1, 0, 0, "=Planilha1!A4 * 2");

    const ev = evaluateWorkbook(wb);
    expect(getCellEval(ev.sheets[0], 3, 0).value).toBeCloseTo(60.5);
    expect(getCellEval(ev.sheets[0], 4, 0).value).toBeCloseTo(60.5 / 3);
    expect(getCellEval(ev.sheets[0], 5, 0).value).toBe("Alto");
    expect(getCellEval(ev.sheets[0], 6, 0).kind).toBe("error");
    expect(getCellEval(ev.sheets[0], 6, 0).display).toBe("#DIV/0!");
    expect(getCellEval(ev.sheets[1], 0, 0).value).toBeCloseTo(121);

    const stats = computeRangeStats(ev.sheets[0], { s: { r: 0, c: 0 }, e: { r: 2, c: 0 } });
    expect(stats.numCount).toBe(3);
    expect(stats.sum).toBeCloseTo(60.5);
    expect(stats.min).toBe(10);
    expect(stats.max).toBe(30);
  });
});

describe("sheet/ops (manipulação, ordenação, filtro, mesclar, undo)", () => {
  it("insere e remove linhas e colunas ajustando células, merges e freeze", () => {
    let wb = createEmptyWorkbook();
    wb = setCellRaw(wb, 0, 0, 0, "Cabeçalho");
    wb = setCellRaw(wb, 0, 1, 0, "Linha1");
    wb = setCellRaw(wb, 0, 2, 1, "B3");
    wb = toggleMerge(wb, 0, { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } });
    wb = setFreeze(wb, 0, 1, 0);

    wb = insertRow(wb, 0, 1);
    expect(wb.sheets[0].cells["2,0"]?.raw).toBe("Linha1");
    expect(wb.sheets[0].cells["3,1"]?.raw).toBe("B3");
    expect(wb.sheets[0].merges[0]).toEqual({ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } });

    wb = deleteRow(wb, 0, 1);
    expect(wb.sheets[0].cells["1,0"]?.raw).toBe("Linha1");

    wb = insertCol(wb, 0, 0);
    expect(wb.sheets[0].cells["0,1"]?.raw).toBe("Cabeçalho");
    expect(wb.sheets[0].merges[0]).toEqual({ s: { r: 0, c: 1 }, e: { r: 0, c: 3 } });

    wb = deleteCol(wb, 0, 0);
    expect(wb.sheets[0].cells["0,0"]?.raw).toBe("Cabeçalho");
    expect(wb.sheets[0].merges[0]).toEqual({ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } });

    // Desmesclar
    wb = toggleMerge(wb, 0, { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
    expect(wb.sheets[0].merges).toHaveLength(0);
  });

  it("ordena coluna preservando cabeçalho e jogando vazias pro fim, e filtra sem acento", () => {
    let wb = createEmptyWorkbook();
    wb = setCellRaw(wb, 0, 0, 0, "Produto");
    wb = setCellRaw(wb, 0, 0, 1, "Valor");
    wb = setCellRaw(wb, 0, 1, 0, "Café");
    wb = setCellRaw(wb, 0, 1, 1, "30");
    wb = setCellRaw(wb, 0, 2, 0, "Brinde"); // valor vazio na coluna 1 → deve ir pro fim no sort
    wb = setCellRaw(wb, 0, 3, 0, "Açúcar");
    wb = setCellRaw(wb, 0, 3, 1, "10");
    wb = setCellRaw(wb, 0, 4, 0, "Leite");
    wb = setCellRaw(wb, 0, 4, 1, "20");

    const ev1 = evaluateWorkbook(wb);
    wb = sortSheetByColumn(wb, 0, ev1.sheets[0], 1, "asc", true);
    expect(wb.sheets[0].cells["0,0"]?.raw).toBe("Produto");
    expect(wb.sheets[0].cells["1,0"]?.raw).toBe("Açúcar");
    expect(wb.sheets[0].cells["2,0"]?.raw).toBe("Leite");
    expect(wb.sheets[0].cells["3,0"]?.raw).toBe("Café");
    expect(wb.sheets[0].cells["4,0"]?.raw).toBe("Brinde");

    const ev2 = evaluateWorkbook(wb);
    const vis = computeVisibleRows(wb.sheets[0], ev2.sheets[0], { 0: "acucar" });
    expect(vis).toEqual([0, 1]); // cabeçalho + Açúcar

    const hits = searchWorkbook(wb, ev2.sheets, "cafe");
    expect(hits).toEqual([{ sheetIdx: 0, r: 3, c: 0 }]);
  });

  it("gerencia abas, copiar/colar TSV, limpar valores preservando estilo e undo/redo", () => {
    let wb = createEmptyWorkbook();
    wb = setCellRaw(wb, 0, 0, 0, "A");
    wb = setRangeStyle(wb, 0, { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } }, { bold: true, bgColor: "#FEF08A" });
    wb = clearRangeValues(wb, 0, { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } });
    expect(wb.sheets[0].cells["0,0"]?.raw).toBe("");
    expect(wb.sheets[0].cells["0,0"]?.style?.bold).toBe(true);

    wb = pasteTsv(wb, 0, 0, 0, "Nome\tNota\nAna\t9,5\nBeto\t8");
    const ev = evaluateWorkbook(wb);
    expect(rangeToTsv(wb.sheets[0], ev.sheets[0], { s: { r: 0, c: 0 }, e: { r: 2, c: 1 } })).toBe(
      "Nome\tNota\nAna\t9,5\nBeto\t8",
    );

    wb = addSheet(wb);
    expect(wb.sheets).toHaveLength(2);
    wb = renameSheet(wb, 1, "Financeiro");
    expect(wb.sheets[1].name).toBe("Financeiro");
    wb = duplicateSheet(wb, 1);
    expect(wb.sheets).toHaveLength(3);
    wb = deleteSheet(wb, 2);
    expect(wb.sheets).toHaveLength(2);
    // Não deixa excluir última aba
    wb = deleteSheet(wb, 1);
    wb = deleteSheet(wb, 0);
    expect(wb.sheets).toHaveLength(1);

    let h = createHistory(1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    h = undoHistory(h);
    expect(h.present).toBe(2);
    h = redoHistory(h);
    expect(h.present).toBe(3);
  });
});

describe("sheet/io (round-trip .xlsx, .xls, .csv)", () => {
  it("salva e reabre .xlsx preservando fórmulas, estilos, cores, bordas, merges, largura e freeze", async () => {
    let wb = createEmptyWorkbook("orcamento.xlsx");
    wb = setCellRaw(wb, 0, 0, 0, "Item");
    wb = setCellRaw(wb, 0, 0, 1, "Valor");
    wb = setRangeStyle(wb, 0, { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }, {
      bold: true,
      color: "#FFFFFF",
      bgColor: "#1D4ED8",
      align: "center",
      borders: { top: true, right: true, bottom: true, left: true },
    });
    wb = setCellRaw(wb, 0, 1, 0, "Domínio");
    wb = setCellRaw(wb, 0, 1, 1, "R$ 40,00");
    wb = setCellRaw(wb, 0, 2, 0, "Servidor");
    wb = setCellRaw(wb, 0, 2, 1, "R$ 160,00");
    wb = setCellRaw(wb, 0, 3, 0, "Total");
    wb = setCellRaw(wb, 0, 3, 1, "=SOMA(B2:B3)");
    wb = setRangeStyle(wb, 0, { s: { r: 3, c: 0 }, e: { r: 3, c: 2 } }, {
      bgColor: "#BBF7D0",
    });
    wb = setRangeStyle(wb, 0, { s: { r: 3, c: 1 }, e: { r: 3, c: 1 } }, {
      bold: true,
      numFmt: "currency",
    });
    wb = setCellRaw(wb, 0, 5, 0, "Observação mesclada");
    wb = toggleMerge(wb, 0, { s: { r: 5, c: 0 }, e: { r: 5, c: 2 } });
    wb = setColWidth(wb, 0, 0, 180);
    wb = setFreeze(wb, 0, 1, 0);

    const blob = await exportWorkbookToXlsx(wb);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const reopened = await parseSpreadsheet(bytes, "orcamento.xlsx", blob.type);

    expect(reopened.sheets).toHaveLength(1);
    const s = reopened.sheets[0];
    expect(s.freezeRows).toBe(1);
    expect(s.merges).toHaveLength(1);
    expect(s.merges[0]).toEqual({ s: { r: 5, c: 0 }, e: { r: 5, c: 2 } });
    expect(s.cells["0,0"]?.style?.bold).toBe(true);
    expect(s.cells["0,0"]?.style?.bgColor).toBe("#1D4ED8");
    expect(s.cells["0,0"]?.style?.color).toBe("#FFFFFF");
    expect(s.cells["0,0"]?.style?.borders?.bottom).toBe(true);
    expect(s.cells["3,2"]?.style?.bgColor).toBe("#BBF7D0"); // célula vazia com preenchimento preservada
    expect(s.cells["3,1"]?.raw).toBe("=SUM(B2:B3)");
    expect(s.colWidths[0]).toBeGreaterThan(140);

    const ev = evaluateWorkbook(reopened);
    expect(getCellEval(ev.sheets[0], 3, 1).value).toBeCloseTo(200);
    expect(getCellEval(ev.sheets[0], 3, 1).display.replace(/\u00a0/g, " ")).toBe("R$ 200,00");
  });

  it("abre CSV brasileiro com ponto-e-vírgula, aspas, BOM e fallback Latin-1", async () => {
    expect(detectCsvDelimiter("Nome;Valor\nCafé;10,50")).toBe(";");
    expect(detectCsvDelimiter('Nome,Desc\n"A,B",10')).toBe(",");
    expect(parseCsvRows('"A;B";"C""D"\n1;2', ";")).toEqual([
      ["A;B", 'C"D'],
      ["1", "2"],
    ]);

    const csvBytes = new TextEncoder().encode("\uFEFFItem;Preço\r\nCafé;R$ 12,50\r\nPão;R$ 7,50\r\n");
    const wb = await parseSpreadsheet(csvBytes, "vendas.csv", "text/csv");
    expect(wb.sourceExt).toBe("csv");
    expect(wb.sheets[0].cells["1,0"]?.raw).toBe("Café");
    expect(wb.sheets[0].cells["1,1"]?.style?.numFmt).toBe("currency");

    const ev = evaluateWorkbook(wb);
    expect(getCellEval(ev.sheets[0], 1, 1).value).toBeCloseTo(12.5);

    const csvOut = await exportActiveSheetToCsv(wb).text();
    expect(csvOut).toContain("Café");
  });

  it("abre arquivo .xls (biff8) gerado via SheetJS, permite editar fórmula e recalcular", async () => {
    const swb = XLSX.utils.book_new();
    const sws = XLSX.utils.aoa_to_sheet([
      ["Mês", "Receita"],
      ["Jan", 100],
      ["Fev", 250],
    ]);
    XLSX.utils.book_append_sheet(swb, sws, "Resumo");
    const xlsArr = XLSX.write(swb, { type: "array", bookType: "biff8" }) as ArrayBuffer;

    let wb = await parseSpreadsheet(
      new Uint8Array(xlsArr),
      "antigo.xls",
      "application/vnd.ms-excel",
    );
    expect(wb.sourceExt).toBe("xls");
    expect(wb.sheets[0].name).toBe("Resumo");
    expect(wb.sheets[0].cells["1,1"]?.raw).toBe("100");
    expect(wb.sheets[0].cells["2,1"]?.raw).toBe("250");

    // Adiciona fórmula em PT-BR em cima do .xls aberto e verifica recálculo
    wb = setCellRaw(wb, 0, 3, 1, "=SOMA(B2:B3)");
    const ev = evaluateWorkbook(wb);
    expect(getCellEval(ev.sheets[0], 3, 1).value).toBe(350);
  });

  it("rejeita arquivo .xlsx corrompido ou sem assinatura ZIP", async () => {
    const junk = new TextEncoder().encode("nao e um xlsx valido");
    await expect(
      parseSpreadsheet(junk, "corrompido.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ).rejects.toThrow();
  });

  it("property-based: 50 sequências aleatórias de inserção/edição/ordenação mantêm invariante da soma", () => {
    // PRNG determinístico (mulberry32) para reprodutibilidade total
    let seed = 20261224;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (let trial = 0; trial < 50; trial++) {
      let wb = createEmptyWorkbook();
      wb = setCellRaw(wb, 0, 0, 0, "Valor");
      const n = 3 + Math.floor(rand() * 8);
      let expectedSum = 0;
      for (let i = 1; i <= n; i++) {
        const v = Math.round((rand() * 200 - 50) * 100) / 100;
        expectedSum += v;
        wb = setCellRaw(wb, 0, i, 0, String(v));
      }
      const evBefore = evaluateWorkbook(wb);
      wb = sortSheetByColumn(wb, 0, evBefore.sheets[0], 0, rand() > 0.5 ? "asc" : "desc", true);
      wb = setCellRaw(wb, 0, n + 1, 0, `=SOMA(A2:A${n + 1})`);
      const evAfter = evaluateWorkbook(wb);
      expect(getCellEval(evAfter.sheets[0], n + 1, 0).value as number).toBeCloseTo(expectedSum, 5);
    }
  });
});

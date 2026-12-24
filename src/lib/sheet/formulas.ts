/**
 * Tradução bidirecional de fórmulas PT-BR ⇄ EN (Excel / Google Sheets) e
 * catálogo de funções prontas para a barra `fx`.
 *
 * No Brasil o usuário digita `=SOMA(A1:A5)` ou `=SE(B1>10;"Sim";"Não")`
 * usando ponto e vírgula `;` como separador de argumentos. O motor interno
 * (HyperFormula) e o padrão OOXML (.xlsx) usam nomes em inglês e vírgula `,`.
 * Este módulo faz a tradução preservando literais de texto `"..."`.
 */

export interface FormulaCatalogItem {
  pt: string;
  en: string;
  template: string;
  desc: string;
}

/** Mapa completo PT-BR (maiúsculo, com e sem acento) -> EN (Excel/HyperFormula). */
export const PT_TO_EN_FUNCTIONS: Record<string, string> = {
  // Matemática / Estatística
  SOMA: "SUM",
  SOMASE: "SUMIF",
  SOMASES: "SUMIFS",
  SOMARPRODUTO: "SUMPRODUCT",
  "MÉDIA": "AVERAGE",
  MEDIA: "AVERAGE",
  "MÉDIASE": "AVERAGEIF",
  MEDIASE: "AVERAGEIF",
  "MÉDIASES": "AVERAGEIFS",
  MEDIASES: "AVERAGEIFS",
  "MÁXIMO": "MAX",
  MAXIMO: "MAX",
  "MÍNIMO": "MIN",
  MINIMO: "MIN",
  "CONT.NÚM": "COUNT",
  "CONT.NUM": "COUNT",
  "CONT.VALORES": "COUNTA",
  "CONTAR.VAZIO": "COUNTBLANK",
  "CONT.SE": "COUNTIF",
  "CONT.SES": "COUNTIFS",
  ARRED: "ROUND",
  "ARREDONDAR.PARA.CIMA": "ROUNDUP",
  "ARREDONDAR.PARA.BAIXO": "ROUNDDOWN",
  INT: "INT",
  TRUNCAR: "TRUNC",
  ABS: "ABS",
  RAIZ: "SQRT",
  "POTÊNCIA": "POWER",
  POTENCIA: "POWER",
  MOD: "MOD",
  MED: "MEDIAN",
  MAIOR: "LARGE",
  MENOR: "SMALL",
  "ALEATÓRIO": "RAND",
  ALEATORIO: "RAND",
  "ALEATÓRIOENTRE": "RANDBETWEEN",
  ALEATORIOENTRE: "RANDBETWEEN",
  SUBTOTAL: "SUBTOTAL",

  // Lógica
  SE: "IF",
  SEERRO: "IFERROR",
  SES: "IFS",
  E: "AND",
  OU: "OR",
  "NÃO": "NOT",
  NAO: "NOT",
  VERDADEIRO: "TRUE",
  FALSO: "FALSE",

  // Pesquisa e referência
  PROCV: "VLOOKUP",
  PROCH: "HLOOKUP",
  "ÍNDICE": "INDEX",
  INDICE: "INDEX",
  CORRESP: "MATCH",
  LIN: "ROW",
  COL: "COLUMN",
  LINS: "ROWS",
  COLS: "COLUMNS",
  ESCOLHER: "CHOOSE",

  // Texto
  CONCATENAR: "CONCATENATE",
  ESQUERDA: "LEFT",
  DIREITA: "RIGHT",
  "EXT.TEXTO": "MID",
  "NÚM.CARACT": "LEN",
  "NUM.CARACT": "LEN",
  "MAIÚSCULA": "UPPER",
  MAIUSCULA: "UPPER",
  "MINÚSCULA": "LOWER",
  MINUSCULA: "LOWER",
  "PRI.MAIÚSCULA": "PROPER",
  "PRI.MAIUSCULA": "PROPER",
  ARRUMAR: "TRIM",
  SUBSTITUIR: "SUBSTITUTE",
  PROCURAR: "SEARCH",
  LOCALIZAR: "FIND",
  TEXTO: "TEXT",
  VALOR: "VALUE",
  REPT: "REPT",

  // Data e hora
  HOJE: "TODAY",
  AGORA: "NOW",
  DATA: "DATE",
  ANO: "YEAR",
  "MÊS": "MONTH",
  MES: "MONTH",
  DIA: "DAY",
  DIAS: "DAYS",
  "DIA.DA.SEMANA": "WEEKDAY",
  "FIM.MÊS": "EOMONTH",
  "FIM.MES": "EOMONTH",
  HORA: "HOUR",
  MINUTO: "MINUTE",
  SEGUNDO: "SECOND",

  // Financeira
  PGTO: "PMT",
  VP: "PV",
  VF: "FV",
  TAXA: "RATE",
  NPER: "NPER",
  VPL: "NPV",
  TIR: "IRR",

  // Informação
  "ÉCÉL.VAZIA": "ISBLANK",
  "ECEL.VAZIA": "ISBLANK",
  "ÉNÚM": "ISNUMBER",
  ENUM: "ISNUMBER",
  "ÉTEXTO": "ISTEXT",
  ETEXTO: "ISTEXT",
  "ÉERRO": "ISERROR",
  EERRO: "ISERROR",
};

/** Mapa reverso EN -> PT-BR preferencial (com acento). */
export const EN_TO_PT_FUNCTIONS: Record<string, string> = {
  SUM: "SOMA",
  SUMIF: "SOMASE",
  SUMIFS: "SOMASES",
  SUMPRODUCT: "SOMARPRODUTO",
  AVERAGE: "MÉDIA",
  AVERAGEIF: "MÉDIASE",
  AVERAGEIFS: "MÉDIASES",
  MAX: "MÁXIMO",
  MIN: "MÍNIMO",
  COUNT: "CONT.NÚM",
  COUNTA: "CONT.VALORES",
  COUNTBLANK: "CONTAR.VAZIO",
  COUNTIF: "CONT.SE",
  COUNTIFS: "CONT.SES",
  ROUND: "ARRED",
  ROUNDUP: "ARREDONDAR.PARA.CIMA",
  ROUNDDOWN: "ARREDONDAR.PARA.BAIXO",
  TRUNC: "TRUNCAR",
  SQRT: "RAIZ",
  POWER: "POTÊNCIA",
  MEDIAN: "MED",
  LARGE: "MAIOR",
  SMALL: "MENOR",
  RAND: "ALEATÓRIO",
  RANDBETWEEN: "ALEATÓRIOENTRE",
  IF: "SE",
  IFERROR: "SEERRO",
  IFS: "SES",
  AND: "E",
  OR: "OU",
  NOT: "NÃO",
  VLOOKUP: "PROCV",
  HLOOKUP: "PROCH",
  INDEX: "ÍNDICE",
  MATCH: "CORRESP",
  CONCATENATE: "CONCATENAR",
  LEFT: "ESQUERDA",
  RIGHT: "DIREITA",
  MID: "EXT.TEXTO",
  LEN: "NÚM.CARACT",
  UPPER: "MAIÚSCULA",
  LOWER: "MINÚSCULA",
  PROPER: "PRI.MAIÚSCULA",
  TRIM: "ARRUMAR",
  SUBSTITUTE: "SUBSTITUIR",
  SEARCH: "PROCURAR",
  FIND: "LOCALIZAR",
  TEXT: "TEXTO",
  VALUE: "VALOR",
  TODAY: "HOJE",
  NOW: "AGORA",
  DATE: "DATA",
  YEAR: "ANO",
  MONTH: "MÊS",
  DAY: "DIA",
  DAYS: "DIAS",
  WEEKDAY: "DIA.DA.SEMANA",
  EOMONTH: "FIM.MÊS",
  PMT: "PGTO",
  PV: "VP",
  FV: "VF",
  RATE: "TAXA",
  NPV: "VPL",
  IRR: "TIR",
  ISBLANK: "ÉCÉL.VAZIA",
  ISNUMBER: "ÉNÚM",
  ISTEXT: "ÉTEXTO",
  ISERROR: "ÉERRO",
};

/** Atalhos de fórmulas mais usadas para o seletor rápido `fx`. */
export const FORMULA_CATALOG: FormulaCatalogItem[] = [
  { pt: "SOMA", en: "SUM", template: "=SOMA(A1:A10)", desc: "Soma um intervalo de células" },
  { pt: "MÉDIA", en: "AVERAGE", template: "=MÉDIA(A1:A10)", desc: "Calcula a média dos números" },
  { pt: "SE", en: "IF", template: '=SE(A1>0;"Sim";"Não")', desc: "Testa uma condição lógica" },
  { pt: "MÁXIMO", en: "MAX", template: "=MÁXIMO(A1:A10)", desc: "Retorna o maior valor" },
  { pt: "MÍNIMO", en: "MIN", template: "=MÍNIMO(A1:A10)", desc: "Retorna o menor valor" },
  { pt: "CONT.NÚM", en: "COUNT", template: "=CONT.NÚM(A1:A10)", desc: "Conta células com números" },
  { pt: "CONT.SE", en: "COUNTIF", template: '=CONT.SE(A1:A10;">0")', desc: "Conta com critério" },
  { pt: "SOMASE", en: "SUMIF", template: '=SOMASE(A1:A10;">0";B1:B10)', desc: "Soma com critério" },
  { pt: "PROCV", en: "VLOOKUP", template: "=PROCV(A1;B1:D10;2;FALSO)", desc: "Busca valor em tabela" },
  { pt: "SEERRO", en: "IFERROR", template: "=SEERRO(A1/B1;0)", desc: "Substitui erro por valor padrão" },
  { pt: "ARRED", en: "ROUND", template: "=ARRED(A1;2)", desc: "Arredonda casas decimais" },
  { pt: "HOJE", en: "TODAY", template: "=HOJE()", desc: "Data de hoje" },
];

/**
 * Converte uma fórmula digitada em PT-BR (ou EN misto) para o padrão EN/OOXML
 * esperado pelo HyperFormula e pelo Excel `.xlsx`:
 * - Nomes de funções PT-BR (ex: `SOMA`, `MÉDIA`, `SE`) -> EN (`SUM`, `AVERAGE`, `IF`)
 * - Separador `;` -> `,` fora de strings `"..."`
 * - Literais booleanos `VERDADEIRO`/`FALSO` fora de strings -> `TRUE`/`FALSE`
 * - Números decimais com vírgula quando a fórmula usa `;` como separador -> `.`
 */
export function formulaToEngine(raw: string): string {
  if (!raw.startsWith("=")) return raw;

  const usesSemicolon = hasOutsideString(raw, ";");
  // Pilha indicando se cada '(' aberto pertence a chamada de função (true) ou agrupamento (false)
  const parenIsFunc: boolean[] = [];
  let nextParenIsFunc = false;
  let out = "";
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];

    // String literal "..." (com escape "")
    if (ch === '"') {
      nextParenIsFunc = false;
      let j = i + 1;
      while (j < raw.length) {
        if (raw[j] === '"') {
          if (raw[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += raw.slice(i, j);
      i = j;
      continue;
    }

    // Nome de aba entre aspas simples 'Minha Aba'!A1
    if (ch === "'") {
      nextParenIsFunc = false;
      let j = i + 1;
      while (j < raw.length) {
        if (raw[j] === "'") {
          if (raw[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += raw.slice(i, j);
      i = j;
      continue;
    }

    if (ch === "(") {
      parenIsFunc.push(nextParenIsFunc);
      nextParenIsFunc = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === ")") {
      parenIsFunc.pop();
      nextParenIsFunc = false;
      out += ch;
      i++;
      continue;
    }

    // Separador ; -> ,
    if (ch === ";") {
      nextParenIsFunc = false;
      out += ",";
      i++;
      continue;
    }

    // Decimal BR: `1,5` -> `1.5` quando usa `;` OU quando não está em lista de args de função EN
    const inFuncArgs = parenIsFunc.length > 0 && parenIsFunc[parenIsFunc.length - 1];
    if (
      ch === "," &&
      (usesSemicolon || !inFuncArgs) &&
      i > 0 &&
      /\d/.test(raw[i - 1]) &&
      /\d/.test(raw[i + 1] ?? "")
    ) {
      out += ".";
      i++;
      continue;
    }

    // Identificador (função seguida de "(" ou booleano PT-BR)
    if (/[A-Za-zÀ-ÿ_]/.test(ch)) {
      let j = i + 1;
      while (j < raw.length && /[A-Za-zÀ-ÿ0-9_.]/.test(raw[j])) j++;
      const token = raw.slice(i, j);
      const up = token.toUpperCase();
      // Pula espaços pra ver se é chamada de função
      let k = j;
      while (k < raw.length && raw[k] === " ") k++;

      if (raw[k] === "(") {
        nextParenIsFunc = true;
        out += PT_TO_EN_FUNCTIONS[up] ?? token;
      } else if (up === "VERDADEIRO") {
        nextParenIsFunc = false;
        out += "TRUE";
      } else if (up === "FALSO") {
        nextParenIsFunc = false;
        out += "FALSE";
      } else {
        nextParenIsFunc = false;
        out += token;
      }
      i = j;
      continue;
    }

    if (ch !== " ") nextParenIsFunc = false;
    out += ch;
    i++;
  }

  return out;
}

/** Verifica se um caractere aparece fora de strings `"..."` e `'...'`. */
function hasOutsideString(s: string, target: string): boolean {
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (!inDouble && !inSingle && ch === target) return true;
  }
  return false;
}

/**
 * Converte uma fórmula EN (ex: vinda de um `.xlsx` aberto) para exibição amigável
 * ou mantém como está. Usada opcionalmente para sugestões.
 */
export function formulaEnToPt(formula: string): string {
  if (!formula.startsWith("=")) return formula;
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < formula.length) {
        if (formula[j] === q) {
          if (formula[j + 1] === q) {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += formula.slice(i, j);
      i = j;
      continue;
    }
    if (ch === ",") {
      out += ";";
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < formula.length && /[A-Za-z0-9_.]/.test(formula[j])) j++;
      const token = formula.slice(i, j);
      const up = token.toUpperCase();
      let k = j;
      while (k < formula.length && formula[k] === " ") k++;
      if (formula[k] === "(" && EN_TO_PT_FUNCTIONS[up]) {
        out += EN_TO_PT_FUNCTIONS[up];
      } else {
        out += token;
      }
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

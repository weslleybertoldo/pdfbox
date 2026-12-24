import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { blobToBase64 } from "./mediaSaver";

/** accept de imagem padrão para pickFiles (conversão e compressão de imagem). */
export const IMG_ACCEPT = "image/png,image/jpeg,image/webp";

/** MIME de .docx (viewer/editor de Word, intent "Abrir com", ResultPanel). */
export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** O arquivo é um Word .docx? (por MIME ou extensão — intents nem sempre têm os dois) */
export const isDocxFile = (name: string, mimeType: string): boolean =>
  mimeType === DOCX_MIME || /\.docx$/i.test(name);

/** MIME do Word 97-2003 (.doc) — entra convertido pra .docx (convert/docToDocx). */
export const DOC_MIME = "application/msword";

/** O arquivo é um Word 97-2003 (.doc)? (por MIME ou extensão) */
export const isLegacyDocFile = (name: string, mimeType: string): boolean =>
  !isDocxFile(name, mimeType) && (mimeType === DOC_MIME || /\.doc$/i.test(name));

/** Word de qualquer geração (.docx ou .doc). */
export const isWordFile = (name: string, mimeType: string): boolean =>
  isDocxFile(name, mimeType) || isLegacyDocFile(name, mimeType);

/** accept do seletor pra Word: .docx e o .doc antigo (MIME + extensão, pro picker do Android). */
export const WORD_ACCEPT = `${DOCX_MIME},.docx,${DOC_MIME},.doc`;

/** MIMEs de planilhas suportadas (.xlsx, .xls, .csv). */
export const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const XLS_MIME = "application/vnd.ms-excel";
export const CSV_MIME = "text/csv";

export const isXlsxFile = (name: string, mimeType: string): boolean =>
  mimeType === XLSX_MIME || /\.xlsx$/i.test(name);

export const isXlsFile = (name: string, mimeType: string): boolean =>
  !isXlsxFile(name, mimeType) && (mimeType === XLS_MIME || /\.xls$/i.test(name));

export const isCsvFile = (name: string, mimeType: string): boolean =>
  mimeType === CSV_MIME ||
  mimeType === "text/comma-separated-values" ||
  /\.csv$/i.test(name);

export const isSpreadsheetFile = (name: string, mimeType: string): boolean =>
  isXlsxFile(name, mimeType) || isXlsFile(name, mimeType) || isCsvFile(name, mimeType);

/** accept do seletor pra Planilhas: .xlsx, .xls e .csv (MIME + extensão). */
export const SPREADSHEET_ACCEPT =
  `${XLSX_MIME},.xlsx,${XLS_MIME},.xls,${CSV_MIME},text/comma-separated-values,.csv`;

/** Garante extensão .xlsx ao exportar uma planilha editada (.xls/.csv -> .xlsx). */
export const xlsxName = (name: string): string =>
  /\.xlsx$/i.test(name) ? name : `${name.replace(/\.[^.]+$/, "")}.xlsx`;

/** Abre o file picker e devolve os arquivos escolhidos. */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    // cancelamento: WebViews Chromium modernas disparam 'cancel' no input
    input.addEventListener("cancel", () => resolve([]));
    // cancelamento (fallback): resolve vazio ao voltar o foco sem seleção
    window.addEventListener(
      "focus",
      () => setTimeout(() => resolve(Array.from(input.files ?? [])), 300),
      { once: true },
    );
    input.click();
  });
}

/** Compartilha qualquer blob: grava no cache privado e abre a share sheet. */
export async function shareBlob(blob: Blob, fileName: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return;
  }
  const { uri } = await Filesystem.writeFile({
    path: fileName,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
  });
  await Share.share({ title: fileName, files: [uri] });
}

export const readFileAsBytes = async (f: File) =>
  new Uint8Array(await f.arrayBuffer());

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

import * as XLSX from "xlsx";
import { htmlToPageImages, pageImagesToPdf, pageImagesToFiles } from "./htmlPipeline";
import { isCsvFile } from "../files";
import { detectCsvDelimiter, parseCsvRows } from "../sheet/io";

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Cada aba vira uma tabela HTML; aceita .xlsx, .xls e .csv. */
export async function xlsxToHtml(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isCsvFile(file.name, file.type)) {
    const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const text = utf8.includes("\uFFFD") ? new TextDecoder("iso-8859-1").decode(bytes) : utf8;
    const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const rows = parseCsvRows(clean, detectCsvDelimiter(clean));
    const trs = rows
      .map(
        (cols) =>
          `<tr>${cols.map((c) => `<td style="border:1px solid #cbd5e1;padding:4px 8px">${escapeHtml(c)}</td>`).join("")}</tr>`,
      )
      .join("");
    return `<h3 style="font-family:sans-serif">${escapeHtml(file.name)}</h3><table style="border-collapse:collapse;font-family:sans-serif;font-size:12px">${trs}</table>`;
  }
  const wb = XLSX.read(bytes, { type: "array" }); // fórmulas → valor calculado salvo
  return wb.SheetNames.map((name) => {
    const table = XLSX.utils.sheet_to_html(wb.Sheets[name], { id: name });
    return `<h3 style="font-family:sans-serif">${escapeHtml(name)}</h3>${table}`;
  }).join('<div style="height:40px"></div>');
}
export const xlsxToPdf = async (f: File) => pageImagesToPdf(await htmlToPageImages(await xlsxToHtml(f)));
export const xlsxToImages = async (f: File, base: string, fmt: "png" | "jpg") =>
  pageImagesToFiles(await htmlToPageImages(await xlsxToHtml(f), fmt), base, fmt);

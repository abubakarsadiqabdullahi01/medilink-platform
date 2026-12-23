/**
 * Rows as CSV for a spreadsheet (RFC 4180), safe to open in Excel.
 *
 * Two things a plain join gets wrong. A comma, quote or line break inside a value must be quoted,
 * or the columns slip. And a value a person typed — a name, a reference — that begins with =, +, -
 * or @ is run as a formula when the file is opened, so it is written with a leading apostrophe,
 * which Excel shows as text. The byte-order mark makes Excel read the file as UTF-8 (₦, names).
 */
export type CsvValue = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  // A number we wrote is a number; only text somebody typed can carry a formula.
  let text = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  return '﻿' + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

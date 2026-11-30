import * as XLSX from 'xlsx';

export interface ParsedExcelData {
  headers: string[];
  rows: Array<Record<string, string>>;
  rowCount: number;
}

/**
 * Parses an Excel (.xlsx, .xls) or CSV ArrayBuffer into normalized headers and key-value rows.
 */
export function parseExcelBuffer(buffer: ArrayBuffer): ParsedExcelData {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const allRows: Array<Record<string, string>> = [];
  const headerSet = new Set<string>();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });

    for (const obj of rawObjects) {
      const normalized: Record<string, string> = {};
      let hasNonEmpty = false;

      for (const [k, v] of Object.entries(obj)) {
        const cleanKey = String(k ?? '').trim();
        if (!cleanKey || cleanKey.startsWith('__EMPTY')) continue;
        const cleanVal = String(v ?? '').trim();
        if (cleanVal !== '') {
          hasNonEmpty = true;
        }
        headerSet.add(cleanKey);
        normalized[cleanKey] = cleanVal;
      }

      if (hasNonEmpty) {
        if (workbook.SheetNames.length > 1) {
          headerSet.add('Sheet');
          normalized['Sheet'] = sheetName;
        }
        allRows.push(normalized);
      }
    }
  }

  return {
    headers: Array.from(headerSet),
    rows: allRows,
    rowCount: allRows.length,
  };
}

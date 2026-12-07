import * as XLSX from 'xlsx'

type ExportValue = string | number | boolean | Date | null | undefined
export type ExportRow = Record<string, ExportValue | unknown>
export type ExportSheet = { name: string; rows: ExportRow[] }

function serialise(value: unknown): ExportValue {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return JSON.stringify(value)
}

export function exportManagerWorkbook(sheets: ExportSheet[], filename: string): void {
  const workbook = XLSX.utils.book_new()
  for (const sheet of sheets) {
    const rows = sheet.rows.map((row) => Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, serialise(value)]),
    ))
    const worksheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Information: 'No records matched the selected filters.' }])
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31))
  }
  if (!workbook.SheetNames.length) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['No records']]), 'Manager export')
  }
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`)
}

export function exportRows(rows: unknown[], filename: string, sheetName: string): void {
  const normalised = rows.map((row) => {
    if (!row || typeof row !== 'object') return { value: row }
    return row as ExportRow
  })
  exportManagerWorkbook([{ name: sheetName, rows: normalised }], filename)
}

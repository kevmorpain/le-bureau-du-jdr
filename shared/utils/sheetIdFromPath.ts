const SHEET_ID_RE = /^\/api\/character_sheets\/(\d+)(?:\/|$|\?)/

// Handlers read the id with `Number()`, which also accepts `0x1`, `1.0` or `+1`: none may skip the ownership check.
const MALFORMED_SHEET_ID_RE = /^\/api\/character_sheets\/(?!\d+(?:\/|$|\?))[^/?]/

export const hasMalformedSheetId = (path: string): boolean => MALFORMED_SHEET_ID_RE.test(path)

export function sheetIdFromPath(path: string): number | null {
  const match = SHEET_ID_RE.exec(path)
  return match ? Number(match[1]) : null
}

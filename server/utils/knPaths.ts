const KN_API_RE = /^\/api\/ker-nethalas(?:\/|$|\?)/
const KN_CHARACTER_ID_RE = /^\/api\/ker-nethalas\/characters\/(\d+)(?:\/|$|\?)/

export const isKnApiPath = (path: string): boolean => KN_API_RE.test(path)

export function knCharacterIdFromPath(path: string): number | null {
  const match = KN_CHARACTER_ID_RE.exec(path)
  return match ? Number(match[1]) : null
}

import { parseEpub } from "./epub"
import { saveBook, type LibraryBook } from "./store"

export interface CatalogEntry {
  gutenbergId: string
  title: string
  author: string
  cover: string
}

const ORIGIN = "https://www.gutenberg.org"
const BOOK_ID = /\/ebooks\/(\d+)(?:\.opds)?$/

export const coverUrl = (gutenbergId: string) => `${ORIGIN}/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`

export function parseOpds(xml: string): CatalogEntry[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  if (doc.getElementsByTagName("parsererror").length) throw new CatalogError("unreadable")
  const entries: CatalogEntry[] = []
  const seen = new Set<string>()
  for (const entry of doc.getElementsByTagNameNS("*", "entry")) {
    const child = (name: string) => [...entry.children].find((c) => c.localName === name)?.textContent?.trim() ?? ""
    const gutenbergId = BOOK_ID.exec(child("id"))?.[1]
    if (!gutenbergId || seen.has(gutenbergId)) continue
    seen.add(gutenbergId)
    entries.push({ gutenbergId, title: child("title") || "Untitled", author: child("content") || "Unknown author", cover: coverUrl(gutenbergId) })
  }
  return entries
}

export type CatalogErrorReason = "offline" | "unreadable"

export class CatalogError extends Error {
  readonly reason: CatalogErrorReason
  constructor(reason: CatalogErrorReason) {
    super(reason === "offline" ? "Project Gutenberg can't be reached" : "Project Gutenberg sent a list Marginalia can't read")
    this.name = "CatalogError"
    this.reason = reason
  }
}

export async function searchCatalog(query: string, signal?: AbortSignal): Promise<CatalogEntry[]> {
  const q = query.trim()
  const url = `${ORIGIN}/ebooks/search.opds/?${q ? `query=${encodeURIComponent(q)}` : "sort_order=downloads"}`
  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new CatalogError("offline")
  }
  if (!response.ok) throw new CatalogError("offline")
  return parseOpds(await response.text())
}

// Gutenberg sends its EPUBs without CORS headers, so downloads go through the same-origin /gutenberg proxy.
export async function addFromCatalog(entry: CatalogEntry): Promise<LibraryBook> {
  let response: Response
  try {
    response = await fetch(`/gutenberg/ebooks/${entry.gutenbergId}.epub3.images`)
  } catch {
    throw new CatalogError("offline")
  }
  if (!response.ok) throw new CatalogError("offline")
  return saveBook(await parseEpub(await response.arrayBuffer()), { gutenbergId: entry.gutenbergId })
}

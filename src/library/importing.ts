import { CatalogError, type CatalogErrorReason } from "./catalog"
import { EpubError, parseEpub, type EpubErrorReason } from "./epub"
import { saveBook, type LibraryBook } from "./store"

const EPUB_WORDS: Record<EpubErrorReason, string> = {
  "not-epub": "This file isn’t an EPUB book, or it’s damaged.",
  "no-reading-order": "This EPUB has no pages to read.",
  drm: "This book is copy-protected. Marginalia can open only DRM-free EPUBs.",
}

const CATALOG_WORDS: Record<CatalogErrorReason, string> = {
  offline: "Project Gutenberg can’t be reached right now. Check your connection and try again.",
  unreadable: "Project Gutenberg sent something Marginalia can’t read. Try again in a moment.",
}

export function describeError(error: unknown): string {
  if (error instanceof EpubError) return EPUB_WORDS[error.reason]
  if (error instanceof CatalogError) return CATALOG_WORDS[error.reason]
  if (error instanceof DOMException && error.name === "QuotaExceededError") return "There’s no room left to store this book. Remove a book and try again."
  return "Something went wrong while adding this book."
}

export async function importFile(file: File): Promise<LibraryBook> {
  return saveBook(await parseEpub(await file.arrayBuffer()))
}

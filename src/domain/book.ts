import type { Brand } from "./model"

export type BookId = Brand<string, "BookId">
export type SectionId = Brand<string, "SectionId">
export type BlockId = Brand<string, "BlockId">

export interface Run {
  text: string
  em?: true
  strong?: true
}

export type TextRole = "paragraph" | "heading" | "quote"

export interface TextBlock {
  kind: "text"
  id: BlockId
  role: TextRole
  level?: 1 | 2 | 3
  runs: Run[]
  /** The runs joined. Every Locator offset indexes this string. */
  text: string
  speaker?: string
  margin?: string
  cfi?: string
}

export interface ImageBlock {
  kind: "image"
  id: BlockId
  asset: string
  alt: string
  cfi?: string
}

export type Block = TextBlock | ImageBlock

export interface Section {
  id: SectionId
  title: string
  blocks: Block[]
}

export type BookSource = "builtin" | "epub" | "catalog"

export interface BookMeta {
  id: BookId
  title: string
  author: string
  language: string
  source: BookSource
  cover?: string
}

export interface Book extends BookMeta {
  sections: Section[]
}

export interface Locator {
  blockId: BlockId
  start: number
  end: number
  prefix: string
  suffix: string
}

const CONTEXT = 32

export const textBlock = (id: string, runs: Run[], extra: Omit<Partial<TextBlock>, "kind" | "id" | "runs" | "text"> = {}): TextBlock => ({
  kind: "text",
  id: id as BlockId,
  role: "paragraph",
  ...extra,
  runs,
  text: runs.map((r) => r.text).join(""),
})

export interface BookText {
  book: Book
  textBlocks: TextBlock[]
  block(id: string): TextBlock | undefined
  sectionOf(blockId: string): Section | undefined
  locatorAt(blockId: string, start: number, end: number): Locator
  quoteOf(locator: Locator): string
  locate(quote: string): Locator | null
  anchor(locator: Pick<Locator, "blockId" | "start" | "end"> & Partial<Locator>, quote: string): Locator | null
}

const words = (quote: string) => quote.trim().replace(/^[“"‘']+|[”"’']+$/g, "").split(/\s+/).filter(Boolean)
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const sharedTail = (a: string, b: string) => {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1
  return n
}
const sharedHead = (a: string, b: string) => {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1
  return n
}

export function indexBook(book: Book): BookText {
  const textBlocks: TextBlock[] = []
  const sections = new Map<string, Section>()
  const blocks = new Map<string, TextBlock>()
  for (const section of book.sections) {
    for (const b of section.blocks) {
      sections.set(b.id, section)
      if (b.kind !== "text") continue
      textBlocks.push(b)
      blocks.set(b.id, b)
    }
  }

  const locatorAt = (blockId: string, start: number, end: number): Locator => {
    const text = blocks.get(blockId)?.text ?? ""
    return { blockId: blockId as BlockId, start, end, prefix: text.slice(Math.max(0, start - CONTEXT), start), suffix: text.slice(end, end + CONTEXT) }
  }

  // Finds every place the quote's words appear in order, allowing any run of whitespace between them.
  const occurrences = (quote: string) => {
    const parts = words(quote)
    if (parts.length < 3) return []
    const pattern = new RegExp(parts.map(escape).join("\\s+"), "g")
    const found: Locator[] = []
    for (const b of textBlocks) {
      for (const m of b.text.matchAll(pattern)) found.push(locatorAt(b.id, m.index, m.index + m[0].length))
    }
    return found
  }

  return {
    book,
    textBlocks,
    block: (id) => blocks.get(id),
    sectionOf: (blockId) => sections.get(blockId),
    locatorAt,
    quoteOf: (locator) => blocks.get(locator.blockId)?.text.slice(locator.start, locator.end) ?? "",
    locate: (quote) => occurrences(quote)[0] ?? null,
    anchor(locator, quote) {
      const text = blocks.get(locator.blockId)?.text
      if (text !== undefined && text.slice(locator.start, locator.end) === quote) return locatorAt(locator.blockId, locator.start, locator.end)
      const candidates = occurrences(quote)
      if (!candidates.length) return null
      const score = (c: Locator) =>
        sharedTail(c.prefix, locator.prefix ?? "") + sharedHead(c.suffix, locator.suffix ?? "") + (c.blockId === locator.blockId ? CONTEXT : 0)
      return candidates.reduce((best, c) => (score(c) > score(best) ? c : best))
    },
  }
}

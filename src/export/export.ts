import { TAG_LABELS } from "../board/labels"
import type { BookText, Locator } from "../domain/book"
import type { Board, Card } from "../domain/model"

export type ExportFormat = "markdown" | "annotations"

export interface ExportFile {
  name: string
  type: string
  body: string
}

// Cards with a passage come in the order the book reads; unsourced cards follow in the order they were made.
export function readingOrder(text: BookText, board: Board): Card[] {
  const index = new Map(text.textBlocks.map((b, i) => [b.id as string, i]))
  const place = (card: Card) => (card.span ? [index.get(card.span.blockId) ?? Infinity, card.span.start] : [Infinity, Infinity])
  return board.order
    .map((id, made) => ({ card: board.cards[id], made }))
    .sort((a, b) => {
      const [x, y] = [place(a.card), place(b.card)]
      return x[0] - y[0] || x[1] - y[1] || a.made - b.made
    })
    .map(({ card }) => card)
}

export function locationOf(text: BookText, span: Locator | null): string | null {
  const block = span && text.block(span.blockId)
  if (!block) return null
  return [text.sectionOf(block.id)?.title, block.margin].filter(Boolean).join(", ") || null
}

const arrowsFrom = (board: Board, card: Card) =>
  Object.values(board.edges)
    .filter((e) => e.from === card.id)
    .map((e) => `${e.relation} ${e.to}`)

export function toMarkdown(text: BookText, board: Board): string {
  const { title, author } = text.book
  const lines = [`# ${title}`, "", author]
  for (const card of readingOrder(text, board)) {
    lines.push("", `## ${card.id}`, "", ...card.quote.split("\n").map((l) => `> ${l}`.trimEnd()), "")
    const location = locationOf(text, card.span)
    const arrows = arrowsFrom(board, card)
    if (location) lines.push(`- Location: ${location}`)
    lines.push(`- Tag: ${TAG_LABELS[card.tag]}`)
    if (arrows.length) lines.push(`- Arrows: ${arrows.join(", ")}`)
    if (card.author === "socrates") lines.push("- By: Socrates")
    if (board.tension?.cardId === card.id) lines.push(`- Asks: ${board.tension.question}`)
  }
  return `${lines.join("\n")}\n`
}

const bookUrn = (text: BookText) => `urn:marginalia:book:${encodeURIComponent(text.book.id)}`
const cardUrn = (text: BookText, id: string) => `${bookUrn(text)}:card:${encodeURIComponent(id)}`

export function toWebAnnotation(text: BookText, board: Board) {
  const items = readingOrder(text, board).map((card) => {
    const block = card.span && text.block(card.span.blockId)
    const exact = card.span ? text.quoteOf(card.span) || card.quote : card.quote
    const selector: Record<string, string>[] = [
      { type: "TextQuoteSelector", exact, ...(card.span ? { prefix: card.span.prefix, suffix: card.span.suffix } : {}) },
    ]
    if (block?.cfi) selector.push({ type: "FragmentSelector", conformsTo: "http://www.idpf.org/epub/linking/cfi/epub-cfi.html", value: block.cfi })
    const body = [
      { type: "TextualBody", purpose: "tagging", value: card.tag },
      ...arrowsFrom(board, card).map((value) => ({ type: "TextualBody", purpose: "linking", value })),
      ...(board.tension?.cardId === card.id ? [{ type: "TextualBody", purpose: "questioning", value: board.tension.question }] : []),
    ]
    return {
      id: cardUrn(text, card.id),
      type: "Annotation",
      motivation: "highlighting",
      creator: card.author === "socrates" ? { type: "Software", name: "Socrates" } : { type: "Person", name: "Reader" },
      label: card.id,
      body,
      target: { source: bookUrn(text), selector },
    }
  })
  return {
    "@context": "http://www.w3.org/ns/anno.jsonld",
    id: `${bookUrn(text)}:cards`,
    type: "AnnotationCollection",
    label: `${text.book.title} by ${text.book.author}`,
    generator: { type: "Software", name: "Marginalia" },
    total: items.length,
    first: { type: "AnnotationPage", startIndex: 0, items },
  }
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "book"

export function exportFile(format: ExportFormat, text: BookText, board: Board): ExportFile {
  const name = `${slug(text.book.title)}-cards`
  if (format === "markdown") return { name: `${name}.md`, type: "text/markdown;charset=utf-8", body: toMarkdown(text, board) }
  return {
    name: `${name}.jsonld`,
    type: 'application/ld+json;profile="http://www.w3.org/ns/anno.jsonld"',
    body: `${JSON.stringify(toWebAnnotation(text, board), null, 2)}\n`,
  }
}

export function download(file: ExportFile) {
  const url = URL.createObjectURL(new Blob([file.body], { type: file.type }))
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

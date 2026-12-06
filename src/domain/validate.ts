import type { BlockId, BookText, Locator } from "./book"
import { RELATIONS, TAGS, type Board, type Card, type Tension } from "./model"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const isAuthor = (value: unknown) => value === "reader" || value === "socrates"
const offset = (value: unknown) => (Number.isInteger(value) ? (value as number) : 0)
const context = (value: unknown) => (typeof value === "string" ? value : undefined)

// A stored span is either a Locator or the legacy shape { passageId, start, end } from before books.
// Either way it is re-anchored in the current text, so a card survives a book whose block ids moved.
function reanchor(span: unknown, quote: string, text: BookText): Locator | null {
  if (!isRecord(span)) return null
  const blockId = typeof span.blockId === "string" ? span.blockId : typeof span.passageId === "string" ? span.passageId : ""
  return text.anchor(
    { blockId: blockId as BlockId, start: offset(span.start), end: offset(span.end), prefix: context(span.prefix), suffix: context(span.suffix) },
    quote,
  )
}

export function parseBoard(value: unknown, text: BookText): Board | null {
  if (!isRecord(value)) return null
  const { cards, order, edges, groups, tension, seq } = value
  if (!isRecord(cards) || !Array.isArray(order) || !isRecord(edges) || !isRecord(groups) || !Number.isInteger(seq)) return null
  if (new Set(order).size !== order.length || order.length !== Object.keys(cards).length) return null

  const members = new Map<string, number>()
  const parsed: Record<string, Card> = {}
  for (const id of order) {
    const card = Object.hasOwn(cards, id) ? cards[id] : undefined
    if (!isRecord(card) || card.id !== id || !isText(card.quote) || !isNumber(card.x) || !isNumber(card.y)) return null
    if (!(TAGS as readonly unknown[]).includes(card.tag) || !isAuthor(card.author)) return null
    if (card.groupId !== null) {
      if (typeof card.groupId !== "string" || !Object.hasOwn(groups, card.groupId)) return null
      members.set(card.groupId, (members.get(card.groupId) ?? 0) + 1)
    }
    const span = reanchor(card.span, card.quote, text)
    parsed[id] = { ...(card as unknown as Card), quote: span ? text.quoteOf(span) : card.quote, span }
  }
  for (const [id, group] of Object.entries(groups)) {
    if (!isRecord(group) || group.id !== id || typeof group.label !== "string" || (members.get(id) ?? 0) < 2) return null
  }
  const isCard = (id: unknown) => typeof id === "string" && order.includes(id)
  for (const [id, edge] of Object.entries(edges)) {
    if (!isRecord(edge) || edge.id !== id || !isCard(edge.from) || !isCard(edge.to) || edge.from === edge.to) return null
    if (!(RELATIONS as readonly unknown[]).includes(edge.relation) || !isAuthor(edge.author)) return null
  }

  let marked: Tension | null = null
  if (tension !== null) {
    if (!isRecord(tension) || !isText(tension.question)) return null
    const edge = typeof tension.edgeId === "string" && Object.hasOwn(edges, tension.edgeId) ? (edges[tension.edgeId] as Record<string, unknown>) : null
    if (!edge || edge.from !== tension.cardId || edge.to !== tension.targetId) return null
    const stored = typeof tension.blockId === "string" ? tension.blockId : tension.passageId
    // A tension whose block is gone follows its card's re-anchored source, or is dropped with it.
    const blockId = typeof stored === "string" && text.block(stored) ? (stored as BlockId) : parsed[tension.cardId as string].span?.blockId
    if (blockId) marked = { cardId: edge.from as Tension["cardId"], targetId: edge.to as Tension["targetId"], edgeId: edge.id as Tension["edgeId"], blockId, question: tension.question }
  }
  return { ...(value as unknown as Board), cards: parsed, tension: marked }
}

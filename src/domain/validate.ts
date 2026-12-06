import { RELATIONS, TAGS, type Board } from "./model"
import { passages, quoteOf } from "./text"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const isAuthor = (value: unknown) => value === "reader" || value === "socrates"
const knownPassage = (id: unknown) => passages.some((p) => p.id === id)

function spanHolds(span: unknown, quote: string) {
  if (span === null) return true
  if (!isRecord(span) || !knownPassage(span.passageId)) return false
  const { start, end } = span
  if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) <= (start as number)) return false
  return quoteOf(span as never) === quote
}

export function parseBoard(value: unknown): Board | null {
  if (!isRecord(value)) return null
  const { cards, order, edges, groups, tension, seq } = value
  if (!isRecord(cards) || !Array.isArray(order) || !isRecord(edges) || !isRecord(groups) || !Number.isInteger(seq)) return null
  if (new Set(order).size !== order.length || order.length !== Object.keys(cards).length) return null

  const members = new Map<string, number>()
  for (const id of order) {
    const card = Object.hasOwn(cards, id) ? cards[id] : undefined
    if (!isRecord(card) || card.id !== id || !isText(card.quote) || !isNumber(card.x) || !isNumber(card.y)) return null
    if (!(TAGS as readonly unknown[]).includes(card.tag) || !isAuthor(card.author) || !spanHolds(card.span, card.quote)) return null
    if (card.groupId !== null) {
      if (typeof card.groupId !== "string" || !Object.hasOwn(groups, card.groupId)) return null
      members.set(card.groupId, (members.get(card.groupId) ?? 0) + 1)
    }
  }
  for (const [id, group] of Object.entries(groups)) {
    if (!isRecord(group) || group.id !== id || typeof group.label !== "string" || (members.get(id) ?? 0) < 2) return null
  }
  const isCard = (id: unknown) => typeof id === "string" && order.includes(id)
  for (const [id, edge] of Object.entries(edges)) {
    if (!isRecord(edge) || edge.id !== id || !isCard(edge.from) || !isCard(edge.to) || edge.from === edge.to) return null
    if (!(RELATIONS as readonly unknown[]).includes(edge.relation) || !isAuthor(edge.author)) return null
  }
  if (tension !== null) {
    if (!isRecord(tension) || !isText(tension.question) || !knownPassage(tension.passageId)) return null
    const edge = typeof tension.edgeId === "string" && Object.hasOwn(edges, tension.edgeId) ? (edges[tension.edgeId] as Record<string, unknown>) : null
    if (!edge || edge.from !== tension.cardId || edge.to !== tension.targetId) return null
  }
  return value as unknown as Board
}

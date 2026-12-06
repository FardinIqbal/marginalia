import type { Board, Card } from "../domain/model"
import { passage } from "../domain/text"

export const TAG_LABELS = { claim: "Claim", assumption: "Assumption", counterexample: "Counterexample", refuted: "Refuted" } as const

export function sourceLine(card: Card) {
  if (!card.span) return "Unsourced"
  const p = passage(card.span.passageId)
  return `${p.speaker === "Narrator" ? "Narration" : p.speaker}, ${p.stephanus}`
}

export function cardLabel(board: Board, id: string) {
  const card = board.cards[id]
  if (!card) return id
  const by = card.author === "socrates" ? ", by Socrates" : ""
  const folder = card.groupId && board.groups[card.groupId] ? `, in ${board.groups[card.groupId].label}` : ""
  return `${cardName(board, id)}${by}${folder} (${sourceLine(card)})`
}

export function cardName(board: Board, id: string) {
  const card = board.cards[id]
  if (!card) return id
  const words = card.quote.split(/\s+/).slice(0, 8).join(" ")
  return `${TAG_LABELS[card.tag]} ${id}: ${words}${card.quote.split(/\s+/).length > 8 ? "…" : ""}`
}

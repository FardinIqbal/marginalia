import type { BookText } from "../domain/book"
import type { Board, Card } from "../domain/model"

export const TAG_LABELS = { claim: "Claim", assumption: "Assumption", counterexample: "Counterexample", refuted: "Refuted" } as const

const dialogue = new WeakMap<BookText, boolean>()
const hasDialogue = (text: BookText) => {
  if (!dialogue.has(text)) dialogue.set(text, text.book.sections.some((section) => section.blocks.some((block) => "speaker" in block && block.speaker)))
  return dialogue.get(text)!
}

export function sourceLine(card: Card, text: BookText) {
  const block = card.span && text.block(card.span.blockId)
  if (!block) return "Unsourced"
  const place = block.margin ?? text.sectionOf(block.id)?.title
  if (block.speaker) return place ? `${block.speaker}, ${place}` : block.speaker
  if (hasDialogue(text)) return place ? `Narration, ${place}` : "Narration"
  return place ?? "Unsourced"
}

export function cardLabel(board: Board, id: string, text: BookText) {
  const card = board.cards[id]
  if (!card) return id
  const by = card.author === "socrates" ? ", by Socrates" : ""
  const folder = card.groupId && board.groups[card.groupId] ? `, in ${board.groups[card.groupId].label}` : ""
  return `${cardName(board, id)}${by}${folder} (${sourceLine(card, text)})`
}

export function cardName(board: Board, id: string) {
  const card = board.cards[id]
  if (!card) return id
  const words = card.quote.split(/\s+/).slice(0, 8).join(" ")
  return `${TAG_LABELS[card.tag]} ${id}: ${words}${card.quote.split(/\s+/).length > 8 ? "…" : ""}`
}

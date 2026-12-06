import { freeSpot } from "../board/geometry"
import { CARD_HEIGHT, CARD_WIDTH, type Board, type Card, type Tension } from "../domain/model"
import { REPUBLIC_ID } from "../books/republic"
import type { BookText } from "../domain/book"
import type { Agent } from "./bridge"
import { counterQuotes, THESIS, type CounterQuote, type CuratedQuote } from "./counterQuotes"
import { lexicalCounter } from "./lexical"
import type { ChallengeReport, SocraticRunner } from "./runner"

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]+/g) ?? [])

export async function locateBoard(agent: Agent) {
  const found = await agent.query({ text: "Argument board" })
  if ("error" in found) throw new Error(found.error)
  const entry = found.find((c) => c.component === "argument-board")
  if (!entry) throw new Error("There is no argument board on the page.")
  return entry.ref
}

export function readBoard(agent: Agent, ref: string): Board {
  const entry = agent.snapshot().find((c) => "ref" in c && c.ref === ref)
  if (!entry || !("value" in entry)) throw new Error("The board did not report its value.")
  return entry.value as Board
}

export function weakestClaim(board: Board): Card | null {
  const cards = board.order.map((id) => board.cards[id])
  const claims = cards.filter((c) => c.tag === "claim")
  const pool = claims.length ? claims : cards.filter((c) => c.tag !== "refuted" && !(c.author === "socrates" && c.tag === "counterexample"))
  if (!pool.length) return null
  const edges = Object.values(board.edges)
  const score = (card: Card) => {
    const incoming = edges.filter((e) => e.to === card.id)
    const contradicted = incoming.filter((e) => e.relation === "contradicts").length
    const supported = incoming.filter((e) => e.relation === "supports" || e.relation === "implies").length
    const backedByAssumption = incoming.filter((e) => e.relation === "supports" && board.cards[e.from]?.tag === "assumption").length
    return contradicted * 2 - supported - backedByAssumption
  }
  const degree = (card: Card) => edges.filter((e) => e.from === card.id || e.to === card.id).length
  return [...pool].sort((a, b) => score(b) - score(a) || degree(a) - degree(b) || board.order.indexOf(a.id) - board.order.indexOf(b.id))[0]
}

function curatedCounter(board: Board, target: Card): CounterQuote | null {
  const used = board.order.flatMap((id) => board.cards[id].span ?? [])
  const fresh = counterQuotes.filter((q) => !used.some((s) => s.blockId === q.span.blockId && s.start < q.span.end && q.span.start < s.end))
  if (!fresh.length) return null
  const vocabulary = words(target.quote)
  const overlap = (q: CuratedQuote) => q.keywords.filter((k) => vocabulary.has(k)).length
  return [...fresh].sort((a, b) => overlap(b) - overlap(a))[0]
}

export const isRepublic = (text: BookText) => text.book.id === REPUBLIC_ID

// The Republic's hand-picked quotes come first; once they run out it falls back to the same lexical pick as any book.
export function pickCounter(text: BookText, board: Board, target: Card): CounterQuote | null {
  return (isRepublic(text) ? curatedCounter(board, target) : null) ?? lexicalCounter(text, board, target)
}

export const EMPTY_DESK = "Make a card from the book first, and Socrates will answer it."

const freeId = (board: Board, prefix: string) => {
  let n = 1
  while (board.cards[`${prefix}${n}`] || board.edges[`${prefix}${n}`]) n += 1
  return `${prefix}${n}`
}

export function createScriptedRunner(agent: Agent, text: BookText): SocraticRunner {
  return {
    name: "scripted",
    async challenge(): Promise<ChallengeReport> {
      const ref = await locateBoard(agent)
      let board = readBoard(agent, ref)

      if (!weakestClaim(board)) {
        if (!isRepublic(text)) throw new Error(board.order.length ? "There is no claim to challenge." : EMPTY_DESK)
        const planted = await agent.act({
          steps: [
            {
              ref,
              action: "addCard",
              args: [{ id: freeId(board, "t"), quote: text.quoteOf(THESIS), span: THESIS, x: 120, y: 160, tag: "claim", author: "socrates" }],
            },
          ],
        })
        if (!planted.ok) throw new Error(planted.error?.message ?? "Could not plant the thesis.")
        board = readBoard(agent, ref)
      }

      const target = weakestClaim(board)
      if (!target) throw new Error("There is no claim to challenge.")
      const counter = pickCounter(text, board, target)
      if (!counter) throw new Error("Socrates has no unused counter-quote left for this board.")

      const cardId = freeId(board, "s")
      const edgeId = freeId(board, "x")
      const spot = freeSpot(board, { x: target.x + CARD_WIDTH + 80, y: target.y + CARD_HEIGHT / 2 })
      const tension: Tension = {
        cardId: cardId as Tension["cardId"],
        targetId: target.id,
        edgeId: edgeId as Tension["edgeId"],
        blockId: counter.span.blockId,
        question: counter.question,
      }
      const result = await agent.act({
        steps: [
          {
            ref,
            action: "addCard",
            args: [{ id: cardId, quote: text.quoteOf(counter.span), span: counter.span, x: spot.x, y: spot.y, tag: "counterexample", author: "socrates" }],
          },
          { ref, action: "connect", args: [cardId, target.id, "contradicts", "socrates", edgeId] },
          { ref, action: "markTension", args: [tension] },
        ],
      })
      if (!result.ok) throw new Error(result.error?.message ?? "The challenge could not be placed.")
      return { runner: "scripted", question: counter.question, targetId: target.id, cardId }
    },
  }
}

import { describe, expect, test } from "vitest"
import { apply } from "./apply"
import { emptyBoard, type Board } from "./model"
import { locateQuote } from "./text"
import { parseBoard } from "./validate"

const phrase = "justice is nothing else than the interest of the stronger"
const premise = "the different forms of government make laws democratical, aristocratical, tyrannical"

const valid = (): Board => {
  let board = apply(emptyBoard, { type: "addCard", card: { quote: phrase, span: locateQuote(phrase), x: 0, y: 0 } })
  board = apply(board, { type: "addCard", card: { quote: premise, span: locateQuote(premise), x: 300, y: 0 } })
  board = apply(board, { type: "connect", from: "c2", to: "c1", relation: "contradicts", author: "socrates" })
  board = apply(board, { type: "group", ids: ["c1", "c2"], label: "Thesis" })
  const edgeId = Object.keys(board.edges)[0]
  return apply(board, { type: "markTension", tension: { cardId: "c2", targetId: "c1", edgeId, passageId: board.cards.c2.span!.passageId, question: "Why?" } as never })
}

const roundTrip = (board: unknown) => parseBoard(JSON.parse(JSON.stringify(board)))

describe("parseBoard", () => {
  test("accepts a board the reducer built", () => {
    const board = valid()
    expect(roundTrip(board)).toEqual(board)
    expect(roundTrip(emptyBoard)).toEqual(emptyBoard)
  })

  test("rejects a board missing its order", () => {
    expect(parseBoard({ cards: {}, edges: {} })).toBeNull()
    expect(parseBoard(null)).toBeNull()
    expect(parseBoard("board")).toBeNull()
  })

  test("rejects a card whose span names a passage that is gone", () => {
    const board = valid()
    const broken = { ...board, cards: { ...board.cards, c1: { ...board.cards.c1, span: { ...board.cards.c1.span!, passageId: "p999" } } } }
    expect(roundTrip(broken)).toBeNull()
  })

  test("rejects dangling references", () => {
    const board = valid()
    const edgeId = Object.keys(board.edges)[0]
    expect(roundTrip({ ...board, edges: { [edgeId]: { ...board.edges[edgeId], from: "c9" } } })).toBeNull()
    expect(roundTrip({ ...board, tension: { ...board.tension!, edgeId: "e99" } })).toBeNull()
    expect(roundTrip({ ...board, cards: { ...board.cards, c1: { ...board.cards.c1, groupId: "g99" } } })).toBeNull()
    expect(roundTrip({ ...board, order: ["c1"] })).toBeNull()
    expect(roundTrip({ ...board, cards: { ...board.cards, c1: { ...board.cards.c1, tag: "maybe" } } })).toBeNull()
  })
})

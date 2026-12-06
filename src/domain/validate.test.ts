import { describe, expect, test } from "vitest"
import { republic } from "../books/republic"
import { apply } from "./apply"
import { indexBook } from "./book"
import { emptyBoard, type Board } from "./model"
import { parseBoard } from "./validate"

const text = indexBook(republic)
const phrase = "justice is nothing else than the interest of the stronger"
const premise = "the different forms of government make laws democratical, aristocratical, tyrannical"

const valid = (): Board => {
  let board = apply(emptyBoard, { type: "addCard", card: { quote: phrase, span: text.locate(phrase), x: 0, y: 0 } })
  board = apply(board, { type: "addCard", card: { quote: premise, span: text.locate(premise), x: 300, y: 0 } })
  board = apply(board, { type: "connect", from: "c2", to: "c1", relation: "contradicts", author: "socrates" })
  board = apply(board, { type: "group", ids: ["c1", "c2"], label: "Thesis" })
  const edgeId = Object.keys(board.edges)[0]
  return apply(board, { type: "markTension", tension: { cardId: "c2", targetId: "c1", edgeId, blockId: board.cards.c2.span!.blockId, question: "Why?" } as never })
}

const roundTrip = (board: unknown) => parseBoard(JSON.parse(JSON.stringify(board)), text)

describe("parseBoard", () => {
  test("accepts a board the reducer built", () => {
    const board = valid()
    expect(roundTrip(board)).toEqual(board)
    expect(roundTrip(emptyBoard)).toEqual(emptyBoard)
  })

  test("rejects a board missing its order", () => {
    expect(parseBoard({ cards: {}, edges: {} }, text)).toBeNull()
    expect(parseBoard(null, text)).toBeNull()
    expect(parseBoard("board", text)).toBeNull()
  })

  test("migrates the legacy span shape stored before books", () => {
    const board = valid()
    const legacySpan = (id: string) => {
      const { blockId, start, end } = board.cards[id].span!
      return { passageId: blockId, start, end }
    }
    const { blockId, ...tension } = board.tension!
    const legacy = {
      ...board,
      cards: { c1: { ...board.cards.c1, span: legacySpan("c1") }, c2: { ...board.cards.c2, span: legacySpan("c2") } },
      tension: { ...tension, passageId: blockId },
    }
    expect(roundTrip(legacy)).toEqual(board)
  })

  test("re-anchors a card whose block id is gone", () => {
    const board = valid()
    const moved = { ...board, cards: { ...board.cards, c1: { ...board.cards.c1, span: { ...board.cards.c1.span!, blockId: "p999" } } } }
    expect(roundTrip(moved)).toEqual(board)
  })

  test("keeps an unanchorable card unsourced instead of dropping the board", () => {
    const board = valid()
    const quote = "might makes right in every city we know"
    const lost = { ...board, cards: { ...board.cards, c1: { ...board.cards.c1, quote, span: { passageId: "p999", start: 0, end: 39 } } } }
    const parsed = roundTrip(lost)
    expect(parsed?.cards.c1).toMatchObject({ quote, span: null })
    expect(parsed?.cards.c2).toEqual(board.cards.c2)
    expect(parsed?.tension).toEqual(board.tension)
  })

  test("a tension whose block is gone follows its card's source", () => {
    const board = valid()
    expect(roundTrip({ ...board, tension: { ...board.tension!, blockId: "p999" } })?.tension).toEqual(board.tension)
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

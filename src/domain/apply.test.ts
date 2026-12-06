import { describe, expect, test } from "vitest"
import { apply } from "./apply"
import { CARD_HEIGHT, CARD_WIDTH, emptyBoard, type Board, type Command } from "./model"
import { locateQuote, passages, quoteOf } from "./text"

const run = (...commands: Command[]) => commands.reduce(apply, emptyBoard)

const twoCards = () =>
  run(
    { type: "addCard", card: { quote: "justice is the interest of the stronger", x: 10, y: 20 } },
    { type: "addCard", card: { quote: "rulers are liable to err", x: 300, y: 20, tag: "counterexample" } },
  )

describe("apply", () => {
  test("addCard assigns sequential ids and defaults", () => {
    const board = twoCards()
    expect(board.order).toEqual(["c1", "c2"])
    expect(board.cards.c1).toMatchObject({ tag: "claim", author: "reader", groupId: null, span: null })
    expect(board.cards.c2.tag).toBe("counterexample")
    expect(board.seq).toBe(3)
  })

  test("addCard honours a caller id and refuses a taken one", () => {
    const board = apply(twoCards(), { type: "addCard", card: { id: "s1", quote: "q", x: 0, y: 0 } })
    expect(board.cards.s1.id).toBe("s1")
    expect(() => apply(board, { type: "addCard", card: { id: "s1", quote: "q", x: 0, y: 0 } })).toThrow(/already used/)
  })

  test("addCard refuses an empty quote", () => {
    expect(() => run({ type: "addCard", card: { quote: "  ", x: 0, y: 0 } })).toThrow(/needs a quote/)
  })

  test("moveCards rounds and only touches moved cards", () => {
    const before = twoCards()
    const after = apply(before, { type: "moveCards", positions: { c1: { x: 40.4, y: 51.6 } } })
    expect(after.cards.c1).toMatchObject({ x: 40, y: 52 })
    expect(after.cards.c2).toBe(before.cards.c2)
  })

  test("tagCard validates the tag and lists the options", () => {
    const board = apply(twoCards(), { type: "tagCard", id: "c1", tag: "refuted" })
    expect(board.cards.c1.tag).toBe("refuted")
    expect(() => apply(board, { type: "tagCard", id: "c1", tag: "maybe" as never })).toThrow(
      'No tag "maybe". Tags: claim, assumption, counterexample, refuted.',
    )
  })

  test("unknown ids name the valid ones", () => {
    expect(() => apply(twoCards(), { type: "removeCard", id: "c9" })).toThrow('No card "c9". Cards: c1, c2.')
  })

  test("connect makes an edge, relabels a repeat, and refuses a loop", () => {
    let board = apply(twoCards(), { type: "connect", from: "c2", to: "c1", relation: "contradicts" })
    expect(board.edges.e3).toMatchObject({ from: "c2", to: "c1", relation: "contradicts", author: "reader" })
    board = apply(board, { type: "connect", from: "c2", to: "c1", relation: "supports" })
    expect(Object.keys(board.edges)).toEqual(["e3"])
    expect(board.edges.e3.relation).toBe("supports")
    expect(() => apply(board, { type: "connect", from: "c1", to: "c1", relation: "implies" })).toThrow(/itself/)
    expect(() => apply(board, { type: "connect", from: "c1", to: "c2", relation: "refutes" as never })).toThrow(
      /Relations: supports, contradicts, implies/,
    )
  })

  test("relabelEdge and removeEdge", () => {
    let board = apply(twoCards(), { type: "connect", from: "c1", to: "c2", relation: "implies" })
    board = apply(board, { type: "relabelEdge", id: "e3", relation: "contradicts" })
    expect(board.edges.e3.relation).toBe("contradicts")
    board = apply(board, { type: "removeEdge", id: "e3" })
    expect(board.edges).toEqual({})
  })

  test("removeCard cascades to its edges, folder and tension", () => {
    let board: Board = apply(twoCards(), { type: "connect", from: "c2", to: "c1", relation: "contradicts" })
    board = apply(board, { type: "group", ids: ["c1", "c2"], label: "Thesis" })
    board = apply(board, {
      type: "markTension",
      tension: { cardId: "c2", targetId: "c1", edgeId: "e3", passageId: passages[0].id, question: "Why?" } as never,
    })
    board = apply(board, { type: "removeCard", id: "c2" })
    expect(board.order).toEqual(["c1"])
    expect(board.edges).toEqual({})
    expect(board.tension).toBeNull()
    expect(board.groups).toEqual({})
    expect(board.cards.c1.groupId).toBeNull()
  })

  test("prototype names are not cards, and ids must be plain", () => {
    const board = twoCards()
    expect(() => apply(board, { type: "tagCard", id: "toString", tag: "refuted" })).toThrow(/No card "toString"/)
    expect(() => apply(board, { type: "connect", from: "hasOwnProperty", to: "c1", relation: "supports" })).toThrow(/No card/)
    expect(() => apply(board, { type: "addCard", card: { id: "__proto__", quote: "x", x: 0, y: 0 } })).toThrow(/must be a letter/)
    expect(() => apply(board, { type: "unknown" } as never)).toThrow(/Unknown command/)
  })

  test("a span must hold its quote, and a tension must name the arrow between its cards", () => {
    const phrase = "justice is nothing else than the interest of the stronger"
    const span = locateQuote(phrase)!
    expect(() => apply(emptyBoard, { type: "addCard", card: { quote: "might makes right", span, x: 0, y: 0 } })).toThrow(/does not hold/)
    expect(() => apply(emptyBoard, { type: "addCard", card: { quote: phrase, span: { ...span, passageId: "p999" as never }, x: 0, y: 0 } })).toThrow(/does not hold/)

    let board = apply(twoCards(), { type: "addCard", card: { quote: "third", x: 0, y: 300 } })
    board = apply(board, { type: "connect", from: "c2", to: "c1", relation: "supports" })
    const edgeId = Object.keys(board.edges)[0]
    const tension = { cardId: "c3", targetId: "c1", edgeId, passageId: passages[0].id, question: "Why?" } as never
    expect(() => apply(board, { type: "markTension", tension })).toThrow(/not from c3 to c1/)
    const unknownPassage = { cardId: "c2", targetId: "c1", edgeId, passageId: "p999", question: "Why?" } as never
    expect(() => apply(board, { type: "markTension", tension: unknownPassage })).toThrow(/No passage/)
  })

  test("a change that changes nothing returns the same board", () => {
    const board = twoCards()
    expect(apply(board, { type: "tagCard", id: "c1", tag: board.cards.c1.tag })).toBe(board)
    expect(apply(board, { type: "moveCards", positions: { c1: { x: board.cards.c1.x, y: board.cards.c1.y } } })).toBe(board)
  })

  test("filing cards gathers them into a grid that starts at the first card picked", () => {
    let board = apply(twoCards(), { type: "addCard", card: { quote: "third", x: 900, y: 700 } })
    board = apply(board, { type: "group", ids: ["c3", "c1", "c2"], label: "Thesis" })
    const at = (id: string) => [board.cards[id].x, board.cards[id].y]
    expect(at("c3")).toEqual([900, 700])
    expect(at("c1")).toEqual([900 + CARD_WIDTH + 28, 700])
    expect(at("c2")).toEqual([900, 700 + CARD_HEIGHT + 28])
  })

  test("group needs two cards and moves members out of an older folder", () => {
    let board = apply(twoCards(), { type: "addCard", card: { quote: "third", x: 0, y: 300 } })
    expect(() => apply(board, { type: "group", ids: ["c1"], label: "x" })).toThrow(/two cards/)
    board = apply(board, { type: "group", ids: ["c1", "c2"], label: "A" })
    board = apply(board, { type: "group", ids: ["c1", "c2", "c3"], label: "B" })
    expect(Object.keys(board.groups)).toEqual(["g5"])
    board = apply(board, { type: "ungroup", id: "g5" })
    expect(board.groups).toEqual({})
    expect(Object.values(board.cards).every((c) => c.groupId === null)).toBe(true)
  })

  test("markTension checks its references; clearTension clears", () => {
    const base = apply(twoCards(), { type: "connect", from: "c2", to: "c1", relation: "contradicts" })
    const tension = { cardId: "c2", targetId: "c1", edgeId: "e3", passageId: passages[0].id, question: "Then?" }
    const marked = apply(base, { type: "markTension", tension: tension as never })
    expect(marked.tension?.question).toBe("Then?")
    expect(() => apply(base, { type: "markTension", tension: { ...tension, edgeId: "e9" } as never })).toThrow(/No arrow/)
    expect(apply(marked, { type: "clearTension" }).tension).toBeNull()
  })

  test("restore replaces the board", () => {
    const board = twoCards()
    expect(apply(emptyBoard, { type: "restore", board })).toBe(board)
  })
})

describe("text", () => {
  test("the thesis is verbatim Jowett", () => {
    const span = locateQuote("“justice is nothing else than the interest of the stronger”")
    expect(span && quoteOf(span)).toBe("justice is nothing else than the interest of the stronger")
    expect(locateQuote("justice is merely convention")).toBeNull()
  })
})

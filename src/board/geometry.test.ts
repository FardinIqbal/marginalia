import { describe, expect, test } from "vitest"
import { CARD_HEIGHT, CARD_WIDTH } from "../domain/model"
import { boardOf } from "../test/harness"
import { curve, edgeEnds, LABEL_HEIGHT, LABEL_WIDTH, labelSpot, link, midpoint } from "./geometry"

const at = (x: number, y: number) => ({ x, y })
const controls = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number)

describe("arrow ends", () => {
  test("an arrow to a card on the right leaves the right side and enters the left side", () => {
    const [a, b] = link(at(0, 0), at(600, 0))
    expect(a).toEqual({ x: CARD_WIDTH, y: CARD_HEIGHT / 2, side: "right" })
    expect(b).toEqual({ x: 600, y: CARD_HEIGHT / 2, side: "left" })
  })

  test("an arrow to a card on the left leaves the left side and enters the right side", () => {
    const [a, b] = link(at(600, 0), at(0, 0))
    expect(a).toEqual({ x: 600, y: CARD_HEIGHT / 2, side: "left" })
    expect(b).toEqual({ x: CARD_WIDTH, y: CARD_HEIGHT / 2, side: "right" })
  })

  test("an arrow between stacked cards bows out on one side instead of crossing both", () => {
    const [a, b] = link(at(100, 0), at(140, 400))
    expect(a.side).toBe(b.side)
  })
})

describe("curve", () => {
  test("bends away from each card, so an arrow to the left never swings out to the right first", () => {
    const [a, b] = link(at(600, 0), at(0, 0))
    const [, , c1x, , c2x] = controls(curve(a, b))
    expect(c1x).toBeLessThan(a.x)
    expect(c2x).toBeGreaterThan(b.x)
  })
})

describe("arrows both ways between two cards", () => {
  test("run on separate lines, so neither arrow or label hides the other", () => {
    const board = boardOf(
      { type: "addCard", card: { quote: "a", x: 600, y: 0 } },
      { type: "addCard", card: { quote: "b", x: 0, y: 0 } },
      { type: "connect", from: "c1", to: "c2", relation: "supports" },
      { type: "connect", from: "c2", to: "c1", relation: "contradicts" },
    )
    const [ids] = [Object.keys(board.edges)]
    const there = edgeEnds(board, null, ids[0])!
    const back = edgeEnds(board, null, ids[1])!
    expect(Math.abs(there[0].y - back[1].y)).toBeGreaterThanOrEqual(16)
  })
})

describe("arrow labels", () => {
  const covers = (card: { x: number; y: number }, label: { x: number; y: number }) =>
    label.x + LABEL_WIDTH / 2 > card.x &&
    label.x - LABEL_WIDTH / 2 < card.x + CARD_WIDTH &&
    label.y + LABEL_HEIGHT / 2 > card.y &&
    label.y - LABEL_HEIGHT / 2 < card.y + CARD_HEIGHT

  test("sit at the middle of the arrow when nothing is in the way", () => {
    const cards = [at(0, 0), at(600, 0)]
    const ends = link(cards[0], cards[1])
    expect(labelSpot(cards, ...ends)).toEqual(midpoint(...ends))
  })

  test("leave a gap narrower than the label instead of covering both cards", () => {
    const cards = [at(0, 0), at(CARD_WIDTH + 70, 0)]
    const spot = labelSpot(cards, ...link(cards[0], cards[1]))
    for (const card of cards) expect(covers(card, spot)).toBe(false)
  })

  test("stay off both cards on an arrow that bows out between stacked cards", () => {
    const cards = [at(100, 0), at(140, CARD_HEIGHT + 40)]
    const spot = labelSpot(cards, ...link(cards[0], cards[1]))
    for (const card of cards) expect(covers(card, spot)).toBe(false)
  })

  test("stay off a third card that the arrow crosses", () => {
    const cards = [at(0, 0), at(900, 0), at(450, 0)]
    const spot = labelSpot(cards, ...link(cards[0], cards[1]))
    for (const card of cards) expect(covers(card, spot)).toBe(false)
  })
})

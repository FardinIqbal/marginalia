import { act, fireEvent, screen } from "@testing-library/react"
import { describe, expect, test, vi } from "vitest"
import { agent } from "../agent/bridge"
import type { NewCard } from "../domain/model"
import { boardOf, renderBoard, text } from "../test/harness"

const seeded = boardOf(
  { type: "addCard", card: { quote: "justice is nothing else than the interest of the stronger", x: 40, y: 80 } },
  { type: "addCard", card: { quote: "the rulers of states are liable to err", x: 400, y: 80 } },
)

describe("board primitive", () => {
  test("renders a card per board card with its tag", () => {
    renderBoard(seeded)
    const cards = screen.getAllByRole("button", { name: /^Claim c\d/ })
    expect(cards).toHaveLength(2)
    expect(cards[0].dataset.tag).toBe("claim")
  })

  test("an agent's multi-step act sees its own earlier steps, and one undo reverts the run", async () => {
    const { handle } = renderBoard(seeded)
    expect(agent.snapshot().some((c) => "component" in c && c.component === "argument-board")).toBe(true)

    await act(() =>
      handle.asAgentRun(() =>
        agent.act({
          steps: [
            { ref: "Argument board", action: "addCard", args: [{ id: "s1", quote: "considers his own good in what he prescribes", x: 400, y: 320, tag: "counterexample" }] },
            { ref: "Argument board", action: "connect", args: ["s1", "c1", "contradicts", "socrates"] },
          ],
        }),
      ),
    )

    expect(handle.board.cards.s1.tag).toBe("counterexample")
    expect(Object.values(handle.board.edges)[0]).toMatchObject({ from: "s1", to: "c1", relation: "contradicts", author: "socrates" })
    expect(screen.getByRole("button", { name: /^contradicts:/ })).toBeTruthy()

    act(() => void handle.undo())
    expect(handle.board).toEqual(seeded)
    expect(screen.queryByRole("button", { name: /^contradicts:/ })).toBeNull()

    act(() => void handle.redo())
    expect(Object.keys(handle.board.edges)).toHaveLength(1)
  })

  test("Space adds the focused card to the selection, and a click on the desk clears it", () => {
    const { container } = renderBoard(seeded)
    const [first, second] = screen.getAllByRole("button", { name: /^Claim c\d/ })
    fireEvent.keyDown(first, { key: " " })
    fireEvent.keyDown(second, { key: " " })
    expect(first.getAttribute("aria-pressed")).toBe("true")
    expect(second.getAttribute("aria-pressed")).toBe("true")

    fireEvent.keyDown(first, { key: " " })
    expect(first.getAttribute("aria-pressed")).toBe("false")

    fireEvent.pointerDown(container.querySelector(".board-surface")!)
    expect(second.getAttribute("aria-pressed")).toBe("false")
  })

  test("a press on a folder tab that never drags leaves the next card move to that card alone", () => {
    const filed = boardOf(
      { type: "addCard", card: { quote: "justice is nothing else than the interest of the stronger", x: 40, y: 80 } },
      { type: "addCard", card: { quote: "the rulers of states are liable to err", x: 400, y: 80 } },
      { type: "addCard", card: { quote: "considers his own good in what he prescribes", x: 400, y: 400 } },
      { type: "group", ids: ["c1", "c2"], label: "Thesis" },
    )
    const { container, handle } = renderBoard(filed)
    const tab = container.querySelector(".folder-tab")!
    fireEvent.pointerDown(tab, { button: 0, pointerId: 1, clientX: 50, clientY: 50 })
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, clientX: 50, clientY: 50 })

    fireEvent.keyDown(screen.getByRole("button", { name: /^Claim c3/ }), { key: "ArrowRight", altKey: true })
    expect(handle.board.cards.c3.x).toBeGreaterThan(filed.cards.c3.x)
    expect(handle.board.cards.c1).toEqual(filed.cards.c1)
  })

  test("Delete on a card hands focus to the next card", () => {
    renderBoard(seeded)
    const [first] = screen.getAllByRole("button", { name: /^Claim c\d/ })
    first.focus()
    fireEvent.keyDown(first, { key: "Delete" })
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Claim c2/ }))
  })

  test("a card's name says its folder and when Socrates wrote it", () => {
    renderBoard(boardOf(
      { type: "addCard", card: { quote: "justice is nothing else than the interest of the stronger", x: 40, y: 80 } },
      { type: "addCard", card: { quote: "the rulers of states are liable to err", x: 400, y: 80, author: "socrates" } },
      { type: "group", ids: ["c1", "c2"], label: "Thesis" },
    ))
    expect(screen.getByRole("button", { name: /^Claim c2: .*, by Socrates, in Thesis \(/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Claim c1: .*, in Thesis \(/ }).getAttribute("aria-label")).not.toMatch(/Socrates/)
  })

  test("an invalid agent step fails with the reducer's message", async () => {
    renderBoard(seeded)
    const result = await act(() => agent.act({ steps: [{ ref: "Argument board", action: "tagCard", args: ["c1", "maybe"] }] }))
    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/Tags: claim, assumption, counterexample, refuted/)
  })

  test.each(["socrates", undefined])("a card by %s must quote the text verbatim", async (author) => {
    renderBoard(seeded)
    const result = await act(() =>
      agent.act({ steps: [{ ref: "Argument board", action: "addCard", args: [{ quote: "might makes right", x: 0, y: 0, author }] }] }),
    )
    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/verbatim/)
  })

  test("a span must hold its quote in the book", () => {
    const { handle } = renderBoard(seeded)
    const phrase = "justice is nothing else than the interest of the stronger"
    const span = text.locate(phrase)!
    const add = (card: NewCard) => () => handle.api()!.addCard(card)
    expect(add({ quote: "might makes right", span, x: 0, y: 0 })).toThrow(/does not hold/)
    expect(add({ quote: phrase, span: { ...span, blockId: "p999" as never }, x: 0, y: 0 })).toThrow(/does not hold/)
    expect(add({ quote: phrase, span: { ...span, end: span.end + 1 }, x: 0, y: 0 })).toThrow(/does not hold/)
    expect(handle.board).toEqual(seeded)
    act(() => void handle.api()!.addCard({ quote: phrase, span, x: 0, y: 0 }))
    expect(handle.board.cards.c3.span).toEqual(span)
  })

  test("a tension must name a block in the book", () => {
    const { handle } = renderBoard(seeded)
    act(() => void handle.api()!.connect("c2", "c1", "contradicts"))
    const mark = (blockId?: string) => () => handle.api()!.markTension({ cardId: "c2" as never, targetId: "c1" as never, blockId: blockId as never, question: "Why?" })
    expect(mark()).toThrow("Card c2 has no source passage.")
    expect(mark("p999")).toThrow('No passage "p999".')
    act(() => void mark("p020")())
    expect(handle.board.tension?.blockId).toBe("p020")
  })

  test("user handlers and agent steps share the same api", () => {
    const { handle } = renderBoard(seeded)
    act(() => void handle.api()!.tagCard("c2", "counterexample"))
    act(() => void handle.api()!.connect("c2", "c1", "contradicts"))
    expect(handle.board.cards.c2.tag).toBe("counterexample")
    act(() => void handle.undo())
    act(() => void handle.undo())
    expect(handle.board).toEqual(seeded)
  })
})

test("dragging the empty desk with a mouse pans it, and a touch leaves panning to the browser", () => {
  const { container } = renderBoard(boardOf())
  const surface = container.querySelector<HTMLElement>(".board-surface")!
  const scroller = surface.parentElement!
  const scrollBy = vi.spyOn(scroller, "scrollBy")

  fireEvent.pointerDown(surface, { pointerType: "mouse", button: 0, clientX: 300, clientY: 300 })
  expect(document.body.dataset.panning).toBe("")
  fireEvent.pointerMove(window, { clientX: 260, clientY: 280 })
  expect(scrollBy).toHaveBeenLastCalledWith({ left: 40, top: 20, behavior: "instant" })
  fireEvent.pointerUp(window, { clientX: 260, clientY: 280 })
  expect(document.body.dataset.panning).toBeUndefined()

  scrollBy.mockClear()
  fireEvent.pointerDown(surface, { pointerType: "touch", button: 0, clientX: 300, clientY: 300 })
  fireEvent.pointerMove(window, { clientX: 200, clientY: 200 })
  expect(scrollBy).not.toHaveBeenCalled()
  expect(document.body.dataset.panning).toBeUndefined()
})

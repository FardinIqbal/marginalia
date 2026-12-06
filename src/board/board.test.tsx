import { act, fireEvent, screen } from "@testing-library/react"
import { describe, expect, test } from "vitest"
import { agent } from "../agent/bridge"
import { boardOf, renderBoard } from "../test/harness"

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
            { ref: "Argument board", action: "addCard", args: [{ id: "s1", quote: "no physician considers his own good", x: 400, y: 320, tag: "counterexample" }] },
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

  test("an invalid agent step fails with the reducer's message", async () => {
    renderBoard(seeded)
    const result = await act(() => agent.act({ steps: [{ ref: "Argument board", action: "tagCard", args: ["c1", "maybe"] }] }))
    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/Tags: claim, assumption, counterexample, refuted/)
  })

  test("a Socratic card must quote the text verbatim", async () => {
    renderBoard(seeded)
    const result = await act(() =>
      agent.act({ steps: [{ ref: "Argument board", action: "addCard", args: [{ quote: "might makes right", x: 0, y: 0, author: "socrates" }] }] }),
    )
    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/verbatim/)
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

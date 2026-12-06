import { act, render, screen } from "@testing-library/react"
import { useRef } from "react"
import { describe, expect, test } from "vitest"
import { agent } from "../agent/bridge"
import { apply } from "../domain/apply"
import { emptyBoard, type Board as BoardValue } from "../domain/model"
import { Board, type BoardApi } from "./Board"
import { useHistory } from "./useHistory"

const seeded: BoardValue = [
  { type: "addCard" as const, card: { quote: "justice is nothing else than the interest of the stronger", x: 40, y: 80 } },
  { type: "addCard" as const, card: { quote: "the rulers of states are liable to err", x: 400, y: 80 } },
].reduce(apply, emptyBoard)

let harness: ReturnType<typeof useHistory> & { api: BoardApi | null }

function Harness() {
  const api = useRef<BoardApi>(null)
  const history = useHistory(seeded, api)
  harness = { ...history, api: api.current }
  return <Board aria-label="Argument board" apiRef={api} board={history.board} defaultValue={seeded} onValueChange={history.onValueChange} />
}

describe("board primitive", () => {
  test("renders a card per board card with its tag", () => {
    render(<Harness />)
    const cards = screen.getAllByRole("button", { name: /^Claim c\d/ })
    expect(cards).toHaveLength(2)
    expect(cards[0].dataset.tag).toBe("claim")
  })

  test("an agent's multi-step act sees its own earlier steps, and one undo reverts the run", async () => {
    render(<Harness />)
    const snapshot = agent.snapshot()
    const entry = snapshot.find((c) => "component" in c && c.component === "argument-board")
    expect(entry).toBeDefined()

    await act(() =>
      harness.asAgentRun(() =>
        agent.act({
          steps: [
            { ref: "Argument board", action: "addCard", args: [{ id: "s1", quote: "no physician considers his own good", x: 400, y: 320, tag: "counterexample", author: "socrates" }] },
            { ref: "Argument board", action: "connect", args: ["s1", "c1", "contradicts", "socrates"] },
          ],
        }),
      ),
    )

    expect(harness.board.cards.s1.author).toBe("socrates")
    const edge = Object.values(harness.board.edges)[0]
    expect(edge).toMatchObject({ from: "s1", to: "c1", relation: "contradicts", author: "socrates" })
    expect(screen.getByRole("button", { name: /^contradicts:/ })).toBeTruthy()

    act(() => void harness.undo())
    expect(harness.board).toEqual(seeded)
    expect(screen.queryByRole("button", { name: /^contradicts:/ })).toBeNull()

    act(() => void harness.redo())
    expect(Object.keys(harness.board.edges)).toHaveLength(1)
  })

  test("an invalid agent step fails with the reducer's message", async () => {
    render(<Harness />)
    const result = await act(() => agent.act({ steps: [{ ref: "Argument board", action: "tagCard", args: ["c1", "maybe"] }] }))
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).toMatch(/Tags: claim, assumption, counterexample, refuted/)
  })
})

import { act } from "@testing-library/react"
import { MockLanguageModelV4 } from "ai/test"
import { describe, expect, test } from "vitest"
import { boardOf, renderBoard, text } from "../test/harness"
import { agent } from "./bridge"
import { createLiveRunner } from "./live"
import { createScriptedRunner, weakestClaim } from "./scripted"

const thesis = boardOf(
  { type: "addCard", card: { quote: "justice is nothing else than the interest of the stronger", x: 80, y: 120 } },
  { type: "addCard", card: { quote: "the different forms of government make laws with a view to their several interests", x: 80, y: 420, tag: "assumption" } },
  { type: "connect", from: "c2", to: "c1", relation: "supports" },
)

describe("scripted Socrates", () => {
  test("challenges the weakest claim through the bridge, and one undo reverts it exactly", async () => {
    const { handle } = renderBoard(thesis)
    const runner = createScriptedRunner(agent, text)
    const report = await act(() => handle.asAgentRun(() => runner.challenge()))

    expect(report.targetId).toBe("c1")
    const card = handle.board.cards[report.cardId]
    expect(card).toMatchObject({ author: "socrates", tag: "counterexample" })
    expect(card.span).not.toBeNull()
    const edge = Object.values(handle.board.edges).find((e) => e.from === report.cardId)
    expect(edge).toMatchObject({ to: "c1", relation: "contradicts", author: "socrates" })
    expect(handle.board.tension).toMatchObject({ cardId: report.cardId, targetId: "c1", edgeId: edge!.id, question: report.question })

    act(() => void handle.undo())
    expect(handle.board).toEqual(thesis)
    act(() => void handle.redo())
    expect(handle.board.tension?.cardId).toBe(report.cardId)
  })

  test("plants the thesis on an empty board, then challenges it", async () => {
    const { handle } = renderBoard(boardOf())
    const report = await act(() => handle.asAgentRun(() => createScriptedRunner(agent, text).challenge()))
    expect(handle.board.order).toHaveLength(2)
    expect(handle.board.cards[report.targetId].quote).toBe("justice is nothing else than the interest of the stronger")
    act(() => void handle.undo())
    expect(handle.board.order).toHaveLength(0)
  })

  test("never reuses a counter-quote", async () => {
    const { handle } = renderBoard(thesis)
    const runner = createScriptedRunner(agent, text)
    const first = await act(() => handle.asAgentRun(() => runner.challenge()))
    const second = await act(() => handle.asAgentRun(() => runner.challenge()))
    expect(handle.board.cards[first.cardId].quote).not.toBe(handle.board.cards[second.cardId].quote)
  })

  test("never answers a card with a quote that overlaps one already on the board", async () => {
    const { handle } = renderBoard(boardOf())
    const overlapping = "is not only obedience to the interest of the stronger"
    act(() => void handle.api()!.addCard({ quote: overlapping, x: 80, y: 120 }))
    const report = await act(() => handle.asAgentRun(() => createScriptedRunner(agent, text).challenge()))
    expect(handle.board.cards[report.cardId].span?.blockId).not.toBe("p043")
  })

  test("weakestClaim prefers the most contradicted, least supported claim", () => {
    const board = boardOf(
      { type: "addCard", card: { quote: "a", x: 0, y: 0 } },
      { type: "addCard", card: { quote: "b", x: 0, y: 0 } },
      { type: "addCard", card: { quote: "c", x: 0, y: 0, tag: "counterexample" } },
      { type: "connect", from: "c3", to: "c2", relation: "contradicts" },
    )
    expect(weakestClaim(board)?.id).toBe("c2")
  })

  test("weakestClaim never turns Socrates on his own counterexample", () => {
    const board = boardOf(
      { type: "addCard", card: { quote: "a", x: 0, y: 0, tag: "assumption" } },
      { type: "addCard", card: { quote: "b", x: 0, y: 0, tag: "counterexample", author: "socrates" } },
      { type: "connect", from: "c1", to: "c2", relation: "contradicts" },
    )
    expect(weakestClaim(board)?.id).toBe("c1")
  })
})

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
}
const call = (id: string, toolName: string, input: unknown) => ({
  content: [{ type: "tool-call" as const, toolCallId: id, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
})

describe("live Socrates on the AI SDK", () => {
  test("routes the model's tool calls through the bridge, and one undo reverts the run", async () => {
    const { handle } = renderBoard(thesis)
    const quote = "no physician, in so far as he is a physician, considers his own good in what he prescribes, but the good of his patient"
    const model = new MockLanguageModelV4({
      doGenerate: [
        call("1", "snapshot", {}),
        call("2", "act", {
          steps: [
            { ref: "Argument board", action: "addCard", args: [{ id: "s1", quote, x: 420, y: 120, tag: "counterexample", author: "socrates" }] },
            { ref: "Argument board", action: "connect", args: ["s1", "c1", "contradicts", "socrates"] },
            { ref: "Argument board", action: "markTension", args: [{ cardId: "s1", targetId: "c1", question: "Whom does the art of ruling serve?" }] },
          ],
        }),
        { content: [{ type: "text", text: "Done." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] },
      ],
    })

    const report = await act(() => handle.asAgentRun(() => createLiveRunner(agent, model, text).challenge()))

    expect(model.doGenerateCalls).toHaveLength(3)
    expect(report).toMatchObject({ runner: "live", cardId: "s1", targetId: "c1", question: "Whom does the art of ruling serve?" })
    expect(handle.board.cards.s1.span?.blockId).toBe("p091")
    expect(handle.board.tension?.blockId).toBe("p091")
    act(() => void handle.undo())
    expect(handle.board).toEqual(thesis)
  })
})

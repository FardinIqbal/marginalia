import { act } from "@testing-library/react"
import { MockLanguageModelV4 } from "ai/test"
import { describe, expect, test } from "vitest"
import { indexBook, textBlock, type Book, type BookId, type SectionId } from "../domain/book"
import { boardOf, renderBoard } from "../test/harness"
import { sourceLine } from "../board/labels"
import { agent } from "./bridge"
import { createLiveRunner } from "./live"
import { createScriptedRunner } from "./scripted"

const section = (id: string, title: string, paragraphs: string[]) => ({
  id: id as SectionId,
  title,
  blocks: paragraphs.map((p, i) => textBlock(`${id}-${i}`, [{ text: p }])),
})

const book: Book = {
  id: "laches-test" as BookId,
  title: "On Courage",
  author: "A. Writer",
  language: "en",
  source: "epub",
  sections: [
    section("one", "The question", [
      "Courage is the knowledge of what is to be feared and what is to be dared. So the general said, and the young men nodded.",
      "The weather that spring was mild, and the harbour filled with ships from every coast of the sea.",
    ]),
    section("two", "The answer", [
      "They walked on through the market and spoke of horses, of wages, and of the price of bread in the city.",
      "But a man may have every knowledge of what is to be feared and still not be brave, for courage is not knowledge alone.",
      "Endurance of the soul, the old man said, is a better name for courage than any learning.",
    ]),
  ],
}
const text = indexBook(book)
const claim = "Courage is the knowledge of what is to be feared and what is to be dared"
const claimSpan = text.locate(claim)!
const counter = "But a man may have every knowledge of what is to be feared and still not be brave, for courage is not knowledge alone."

const withClaim = () => boardOf({ type: "addCard", card: { quote: claim, span: claimSpan, x: 80, y: 120 } })

describe("scripted Socrates on any book", () => {
  test("answers a card with a passage from this book that pushes against it, and the passage re-anchors here", async () => {
    const { handle } = renderBoard(withClaim(), text)
    const report = await act(() => handle.asAgentRun(() => createScriptedRunner(agent, text).challenge()))

    const card = handle.board.cards[report.cardId]
    expect(card).toMatchObject({ author: "socrates", tag: "counterexample", quote: counter })
    expect(text.quoteOf(card.span!)).toBe(counter)
    expect(text.anchor({ ...card.span!, blockId: "elsewhere" as never, start: 0, end: 0 }, card.quote)).toEqual(card.span)
    expect(handle.board.tension).toMatchObject({ cardId: report.cardId, targetId: "c1", blockId: card.span!.blockId })
    expect(report.question).toMatch(/courage|knowledge|feared/i)
  })

  test("never quotes a passage that overlaps one of the reader's own cards", async () => {
    const own = text.locate("a man may have every knowledge of what is to be feared")!
    const board = boardOf(
      { type: "addCard", card: { quote: claim, span: claimSpan, x: 80, y: 120 } },
      { type: "addCard", card: { quote: text.quoteOf(own), span: own, x: 80, y: 420, tag: "assumption" } },
    )
    const { handle } = renderBoard(board, text)
    const report = await act(() => handle.asAgentRun(() => createScriptedRunner(agent, text).challenge()))

    const span = handle.board.cards[report.cardId].span!
    for (const id of ["c1", "c2"]) {
      const mine = handle.board.cards[id].span!
      expect(mine.blockId === span.blockId && mine.start < span.end && span.start < mine.end, `overlaps ${id}`).toBe(false)
    }
  })

  test("asks for a card first on an empty desk instead of inventing a thesis", async () => {
    const { handle } = renderBoard(boardOf(), text)
    await expect(act(() => handle.asAgentRun(() => createScriptedRunner(agent, text).challenge()))).rejects.toThrow("Make a card from the book first")
    expect(handle.board.order).toHaveLength(0)
  })
})

describe("live Socrates on any book", () => {
  test("names this book, its author and its passages, not Plato", async () => {
    const { handle } = renderBoard(withClaim(), text)
    const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } }
    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [
            {
              type: "tool-call",
              toolCallId: "1",
              toolName: "act",
              input: JSON.stringify({
                steps: [
                  { ref: "Argument board", action: "addCard", args: [{ id: "s1", quote: "Endurance of the soul, the old man said, is a better name for courage", x: 420, y: 120, tag: "counterexample", author: "socrates" }] },
                  { ref: "Argument board", action: "connect", args: ["s1", "c1", "contradicts", "socrates"] },
                  { ref: "Argument board", action: "markTension", args: [{ cardId: "s1", targetId: "c1", question: "Is courage knowing, or enduring?" }] },
                ],
              }),
            },
          ],
          finishReason: { unified: "tool-calls", raw: undefined },
          usage,
          warnings: [],
        },
        { content: [{ type: "text", text: "Done." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] },
      ],
    })

    await act(() => handle.asAgentRun(() => createLiveRunner(agent, model, text).challenge()))

    const system = JSON.stringify(model.doGenerateCalls[0].prompt)
    expect(system).toContain("On Courage by A. Writer")
    expect(system).toContain("Endurance of the soul")
    expect(system).not.toMatch(/Plato|Republic|Thrasymachus/)
    expect(handle.board.cards.s1.span?.blockId).toBe("two-2")
  })
})

test("a card from a book with no dialogue names its chapter, not a speaker", () => {
  expect(sourceLine(Object.values(withClaim().cards)[0], text)).toBe("The question")
})

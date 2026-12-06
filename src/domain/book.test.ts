import { describe, expect, test } from "vitest"
import { republic } from "../books/republic"
import { indexBook, textBlock, type Book, type BookId, type SectionId } from "./book"

const bookOf = (blocks: Record<string, string>): Book => ({
  id: "test" as BookId,
  title: "Test",
  author: "Nobody",
  language: "en",
  source: "builtin",
  sections: [{ id: "s1" as SectionId, title: "One", blocks: Object.entries(blocks).map(([id, text]) => textBlock(id, [{ text }])) }],
})

describe("indexBook", () => {
  const republicText = indexBook(republic)
  const thesis = "justice is nothing else than the interest of the stronger"

  test("locate finds a verbatim quote and ignores the quote marks around it", () => {
    const found = republicText.locate(`“${thesis}”`)
    expect(found?.blockId).toBe("p020")
    expect(found && republicText.quoteOf(found)).toBe(thesis)
    expect(republicText.locate("justice is merely convention")).toBeNull()
    expect(republicText.locate("justice is")).toBeNull()
  })

  test("anchor keeps a locator that still holds its quote", () => {
    const locator = republicText.locate(thesis)!
    expect(republicText.anchor(locator, thesis)).toEqual(locator)
  })

  test("anchor re-finds a quote after its block id changed", () => {
    const quote = "the wind is cold over the river tonight"
    const before = indexBook(bookOf({ a1: "Intro.", a2: `Then he said ${quote}, and left.` }))
    const after = indexBook(bookOf({ b1: "Intro.", b9: `Then he said ${quote}, and left.` }))
    const anchored = after.anchor(before.locate(quote)!, quote)
    expect(anchored?.blockId).toBe("b9")
    expect(anchored && after.quoteOf(anchored)).toBe(quote)
  })

  test("anchor tolerates different whitespace", () => {
    const book = indexBook(bookOf({ a: "He said the wind is\n  cold over the river." }))
    const anchored = book.anchor({ blockId: "gone" as never, start: 0, end: 0 }, "the wind is cold over")
    expect(anchored && book.quoteOf(anchored)).toBe("the wind is\n  cold over")
  })

  test("prefix and suffix pick the right one of two identical quotes", () => {
    const quote = "the same words here"
    const body = `Alpha spoke first and said ${quote} to the crowd. Beta answered later and said ${quote} to the judge.`
    const before = indexBook(bookOf({ a: body }))
    const second = body.lastIndexOf(quote)
    const locator = before.locatorAt("a", second, second + quote.length)
    const after = indexBook(bookOf({ z: `Preface. ${body}` }))
    const anchored = after.anchor(locator, quote)
    expect(anchored?.start).toBe("Preface. ".length + second)
    const first = before.locatorAt("a", body.indexOf(quote), body.indexOf(quote) + quote.length)
    expect(after.anchor(first, quote)?.start).toBe("Preface. ".length + body.indexOf(quote))
  })
})

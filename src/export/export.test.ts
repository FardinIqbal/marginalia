import { describe, expect, test } from "vitest"
import { indexBook, textBlock, type Book, type BookId, type Locator, type SectionId } from "../domain/book"
import { boardOf, text } from "../test/harness"
import { exportFile, toMarkdown, toWebAnnotation } from "./export"

const thesis = text.locate("justice is nothing else than the interest of the stronger")!
const premise = text.locate("the different forms of government make laws democratical, aristocratical, tyrannical, with a view to their several interests")!
const physician = text.locate("no physician, in so far as he is a physician, considers his own good in what he prescribes, but the good of his patient")!

// Made out of reading order on purpose: the premise card is c1 but comes after the thesis in the book.
const board = boardOf(
  { type: "addCard", card: { quote: text.quoteOf(premise), span: premise, x: 0, y: 0, tag: "assumption" } },
  { type: "addCard", card: { quote: text.quoteOf(thesis), span: thesis, x: 0, y: 0 } },
  { type: "addCard", card: { id: "s1", quote: text.quoteOf(physician), span: physician, x: 0, y: 0, tag: "counterexample", author: "socrates" } },
  { type: "addCard", card: { quote: "a note with no passage", x: 0, y: 0 } },
  { type: "connect", from: "c1", to: "c2", relation: "supports" },
  { type: "connect", from: "s1", to: "c2", relation: "contradicts", author: "socrates", id: "x1" },
  { type: "markTension", tension: { cardId: "s1" as never, targetId: "c2" as never, edgeId: "x1" as never, blockId: physician.blockId, question: "Whom does the art of ruling serve?" } },
)

describe("Markdown export", () => {
  test("lists the book, then every card in reading order with its quote, place, tag and arrows", () => {
    expect(toMarkdown(text, board)).toBe(`# The Republic, Book I

Plato, translated by Benjamin Jowett

## c2

> justice is nothing else than the interest of the stronger

- Location: Book I, 338d
- Tag: Claim

## c1

> the different forms of government make laws democratical, aristocratical, tyrannical, with a view to their several interests

- Location: Book I, 338e
- Tag: Assumption
- Arrows: supports c2

## s1

> no physician, in so far as he is a physician, considers his own good in what he prescribes, but the good of his patient

- Location: Book I, 342d
- Tag: Counterexample
- Arrows: contradicts c2
- By: Socrates
- Asks: Whom does the art of ruling serve?

## c3

> a note with no passage

- Tag: Claim
`)
  })

  test("downloads as a .md file named for the book", () => {
    expect(exportFile("markdown", text, board)).toMatchObject({ name: "the-republic-book-i-cards.md", type: "text/markdown;charset=utf-8" })
  })
})

describe("Web Annotation export", () => {
  const collection = toWebAnnotation(text, board)

  test("is a W3C annotation collection with one annotation per card, in reading order", () => {
    expect(collection).toMatchObject({ "@context": "http://www.w3.org/ns/anno.jsonld", type: "AnnotationCollection", total: 4, first: { type: "AnnotationPage", startIndex: 0 } })
    expect(collection.first.items.map((a) => a.label)).toEqual(["c2", "c1", "s1", "c3"])
    const s1 = collection.first.items[2]
    expect(s1).toMatchObject({ type: "Annotation", motivation: "highlighting", creator: { type: "Software", name: "Socrates" } })
    expect(s1.body).toEqual([
      { type: "TextualBody", purpose: "tagging", value: "counterexample" },
      { type: "TextualBody", purpose: "linking", value: "contradicts c2" },
      { type: "TextualBody", purpose: "questioning", value: "Whom does the art of ruling serve?" },
    ])
    expect(s1.target.selector).toEqual([{ type: "TextQuoteSelector", exact: text.quoteOf(physician), prefix: physician.prefix, suffix: physician.suffix }])
    expect(collection.first.items[3].target.selector).toEqual([{ type: "TextQuoteSelector", exact: "a note with no passage" }])
  })

  test("each TextQuoteSelector re-anchors to the same passage through BookText.anchor", () => {
    for (const [annotation, span] of [
      [collection.first.items[0], thesis],
      [collection.first.items[1], premise],
      [collection.first.items[2], physician],
    ] as const) {
      const quote = annotation.target.selector[0]
      const found = text.anchor({ blockId: "" as Locator["blockId"], start: 0, end: 0, prefix: quote.prefix, suffix: quote.suffix }, quote.exact)
      expect(found).toEqual(span)
    }
  })

  test("adds an EPUB CFI FragmentSelector when the passage came from an EPUB", () => {
    const epub: Book = {
      id: "epub-1" as BookId,
      title: "Essays",
      author: "M. Montaigne",
      language: "en",
      source: "epub",
      sections: [{ id: "s1" as SectionId, title: "Of idleness", blocks: [textBlock("b1", [{ text: "The soul that has no fixed aim loses itself." }], { cfi: "epubcfi(/6/4[ch1]!/4/2)" })] }],
    }
    const book = indexBook(epub)
    const span = book.locate("has no fixed aim")!
    const json = JSON.parse(exportFile("annotations", book, boardOf({ type: "addCard", card: { quote: book.quoteOf(span), span, x: 0, y: 0 } })).body)
    expect(json.first.items[0].target.selector[1]).toEqual({ type: "FragmentSelector", conformsTo: "http://www.idpf.org/epub/linking/cfi/epub-cfi.html", value: "epubcfi(/6/4[ch1]!/4/2)" })
  })
})

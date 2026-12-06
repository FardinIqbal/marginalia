import { clear, createStore, keys } from "idb-keyval"
import { beforeEach, describe, expect, it } from "vitest"
import { REPUBLIC_ID } from "../books/republic"
import { indexBook, textBlock, type Book, type BookId, type SectionId } from "../domain/book"
import type { ParsedEpub } from "./epub"
import { boardKey, listBooks, loadBook, patchBook, percentAt, positionKey, removeBook, saveBook } from "./store"

const raw = createStore("marginalia", "library")

const bookOf = (id: string, title = "Meditations", extra: Partial<Book> = {}): Book => ({
  id: id as BookId,
  title,
  author: "Marcus Aurelius",
  language: "en",
  source: "epub",
  sections: [{ id: "s1" as SectionId, title: "Book One", blocks: [textBlock("s1b1", [{ text: "From my grandfather Verus I learned good morals." }])] }],
  ...extra,
})

const parsed = (book: Book, assets: Record<string, [number[], string]> = {}): ParsedEpub => ({
  book,
  assets: new Map(Object.entries(assets).map(([path, [bytes, type]]) => [path, new Blob([new Uint8Array(bytes)], { type })])),
})

const bytesOf = async (blob: Blob | undefined) => [...new Uint8Array(await blob!.arrayBuffer())]

beforeEach(async () => {
  await clear(raw)
  localStorage.clear()
})

describe("the library store", () => {
  it("lists the Republic first, even before anything is imported", async () => {
    const books = await listBooks()
    expect(books.map((b) => b.id)).toEqual([REPUBLIC_ID])
    expect(books[0]).toMatchObject({ source: "builtin", title: "The Republic, Book I" })
  })

  it("lists imported books after the Republic, newest first", async () => {
    await saveBook(parsed(bookOf("epub-a", "Meditations")))
    await new Promise((resolve) => setTimeout(resolve, 2))
    await saveBook(parsed(bookOf("epub-b", "Enchiridion")))
    expect((await listBooks()).map((b) => b.title)).toEqual(["The Republic, Book I", "Enchiridion", "Meditations"])
  })

  it("keeps a book's text and its images, and gives them back as blobs", async () => {
    const book = bookOf("epub-a", "Meditations", { cover: "OEBPS/cover.png" })
    await saveBook(parsed(book, { "OEBPS/cover.png": [[137, 80, 78, 71], "image/png"], "OEBPS/map.jpg": [[255, 216, 255], "image/jpeg"] }))

    const loaded = await loadBook(book.id)
    expect(loaded?.book).toEqual(book)
    expect([...loaded!.assets.keys()].sort()).toEqual(["OEBPS/cover.png", "OEBPS/map.jpg"])
    expect(loaded!.assets.get("OEBPS/cover.png")?.type).toBe("image/png")
    expect(await bytesOf(loaded!.assets.get("OEBPS/map.jpg"))).toEqual([255, 216, 255])
    expect((await listBooks())[1]).toMatchObject({ id: "epub-a", cover: "OEBPS/cover.png", source: "epub" })
  })

  it("marks a book from the catalog with its Gutenberg number", async () => {
    await saveBook(parsed(bookOf("epub-a")), { gutenbergId: "2680" })
    expect((await listBooks())[1]).toMatchObject({ source: "catalog", gutenbergId: "2680" })
    expect((await loadBook("epub-a" as BookId))?.book.source).toBe("catalog")
  })

  it("adding the same book again replaces its files and keeps the reader's place", async () => {
    const book = bookOf("epub-a")
    await saveBook(parsed(book, { "old.png": [[1], "image/png"] }))
    await patchBook(book.id, { openedAt: 5, progress: { blockId: "s1b1", percent: 40 } })
    await saveBook(parsed({ ...book, title: "Meditations, revised" }, { "new.png": [[2], "image/png"] }))

    const [, saved] = await listBooks()
    expect(saved).toMatchObject({ title: "Meditations, revised", openedAt: 5, progress: { blockId: "s1b1", percent: 40 } })
    expect([...(await loadBook(book.id))!.assets.keys()]).toEqual(["new.png"])
  })

  it("remembers progress, finishing and want to read, for the Republic too", async () => {
    await patchBook(REPUBLIC_ID, { progress: { blockId: "p010", percent: 12 }, wantToRead: true })
    await patchBook(REPUBLIC_ID, { finishedAt: 9 })
    expect((await listBooks())[0]).toMatchObject({ id: REPUBLIC_ID, progress: { blockId: "p010", percent: 12 }, wantToRead: true, finishedAt: 9 })
  })

  it("does not bring back a removed book when its reader saves progress late", async () => {
    await patchBook("epub-gone" as BookId, { progress: { blockId: "s1b1", percent: 3 } })
    expect((await listBooks()).map((b) => b.id)).toEqual([REPUBLIC_ID])
    expect(await keys(raw)).toEqual([])
  })

  it("removes a book with its images, its board and its reading position", async () => {
    await saveBook(parsed(bookOf("epub-a"), { "a.png": [[1], "image/png"] }))
    await saveBook(parsed(bookOf("epub-b"), { "b.png": [[2], "image/png"] }))
    localStorage.setItem(boardKey("epub-a"), "{}")
    localStorage.setItem(positionKey("epub-a"), "s1b1")

    await removeBook("epub-a" as BookId)
    expect(await loadBook("epub-a" as BookId)).toBeNull()
    expect((await keys(raw)).filter((key) => String(key).includes("epub-a"))).toEqual([])
    expect(localStorage.getItem(boardKey("epub-a"))).toBeNull()
    expect(localStorage.getItem(positionKey("epub-a"))).toBeNull()
    expect((await loadBook("epub-b" as BookId))?.assets.size).toBe(1)
  })

  it("never removes the built-in Republic, and keeps its old board key", async () => {
    localStorage.setItem("marginalia:board:v1", "{}")
    await removeBook(REPUBLIC_ID)
    expect(boardKey(REPUBLIC_ID)).toBe("marginalia:board:v1")
    expect(localStorage.getItem("marginalia:board:v1")).toBe("{}")
    expect((await loadBook(REPUBLIC_ID))?.book.id).toBe(REPUBLIC_ID)
  })
})

describe("percentAt", () => {
  const text = indexBook({
    ...bookOf("epub-a"),
    sections: [
      { id: "s1" as SectionId, title: "One", blocks: [textBlock("a", [{ text: "x".repeat(25) }]), textBlock("b", [{ text: "x".repeat(25) }])] },
      { id: "s2" as SectionId, title: "Two", blocks: [textBlock("c", [{ text: "x".repeat(50) }])] },
    ],
  })

  it("is how much of the text comes before the block", () => {
    expect(percentAt(text, "a")).toBe(0)
    expect(percentAt(text, "b")).toBe(25)
    expect(percentAt(text, "c")).toBe(50)
  })
})

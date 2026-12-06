import { clear, createStore } from "idb-keyval"
import JSZip from "jszip"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { addFromCatalog, CatalogError, coverUrl, parseOpds, searchCatalog } from "./catalog"
import fixture from "./fixtures/gutenberg-search-plato.xml?raw"
import { listBooks, loadBook } from "./store"

async function epub(title: string): Promise<ArrayBuffer> {
  const zip = new JSZip()
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" })
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  )
  zip.file(
    "content.opf",
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">http://www.gutenberg.org/1600</dc:identifier><dc:title>${title}</dc:title><dc:creator>Plato</dc:creator></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
  )
  zip.file("c1.xhtml", `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p>Apollodorus. I think that I am not ill-prepared.</p></body></html>`)
  return zip.generateAsync({ type: "arraybuffer" })
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(async () => {
  await clear(createStore("marginalia", "library"))
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe("parseOpds", () => {
  const entries = parseOpds(fixture)

  it("reads each book with its Gutenberg number, title, author and cover", () => {
    expect(entries[0]).toEqual({ gutenbergId: "1497", title: "The Republic", author: "Plato", cover: coverUrl("1497") })
    expect(entries.map((e) => e.title).slice(0, 4)).toEqual(["The Republic", "Symposium", "Apology", "Phaedrus"])
  })

  it("leaves out the feed's author and subject links", () => {
    expect(entries.map((e) => e.title)).not.toContain("Authors")
    expect(entries.map((e) => e.title)).not.toContain("Subjects")
    expect(entries.every((e) => /^\d+$/.test(e.gutenbergId))).toBe(true)
    expect(new Set(entries.map((e) => e.gutenbergId)).size).toBe(entries.length)
  })

  it("points covers at Gutenberg's cover images", () => {
    expect(coverUrl("1497")).toBe("https://www.gutenberg.org/cache/epub/1497/pg1497.cover.medium.jpg")
  })

  it("refuses a page that isn't a feed", () => {
    expect(() => parseOpds("<html><body>Service unavailable")).toThrow(CatalogError)
  })
})

describe("searchCatalog", () => {
  it("asks for the most downloaded books when there's no query", async () => {
    fetchMock.mockResolvedValue(new Response(fixture))
    await searchCatalog("  ")
    expect(fetchMock.mock.calls[0][0]).toBe("https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads")
  })

  it("searches by the words typed", async () => {
    fetchMock.mockResolvedValue(new Response(fixture))
    const entries = await searchCatalog("plato & co")
    expect(fetchMock.mock.calls[0][0]).toBe("https://www.gutenberg.org/ebooks/search.opds/?query=plato%20%26%20co")
    expect(entries.length).toBeGreaterThan(5)
  })

  it("says Gutenberg can't be reached when the network fails or the server errors", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await expect(searchCatalog("plato")).rejects.toMatchObject({ reason: "offline" })
    fetchMock.mockResolvedValueOnce(new Response("busy", { status: 503 }))
    await expect(searchCatalog("plato")).rejects.toMatchObject({ reason: "offline" })
  })
})

describe("addFromCatalog", () => {
  it("downloads through the same-origin proxy and saves the book as a catalog book", async () => {
    fetchMock.mockResolvedValue(new Response(await epub("Symposium")))
    const saved = await addFromCatalog({ gutenbergId: "1600", title: "Symposium", author: "Plato", cover: coverUrl("1600") })

    expect(fetchMock.mock.calls[0][0]).toBe("/gutenberg/ebooks/1600.epub3.images")
    expect(saved).toMatchObject({ title: "Symposium", source: "catalog", gutenbergId: "1600" })
    expect((await listBooks()).map((b) => b.title)).toContain("Symposium")
    expect((await loadBook(saved.id))?.book.sections[0].blocks).toHaveLength(1)
  })

  it("fails as offline when the download fails", async () => {
    fetchMock.mockResolvedValue(new Response("not found", { status: 404 }))
    await expect(addFromCatalog({ gutenbergId: "9", title: "x", author: "y", cover: "" })).rejects.toMatchObject({ reason: "offline" })
  })
})

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { clear, createStore } from "idb-keyval"
import { beforeEach, describe, expect, it, test } from "vitest"
import { App } from "../App"
import { textBlock, type BookId, type SectionId } from "../domain/book"
import { parseRoute, routeHref, SECTIONS, type Route } from "./route"
import { saveBook } from "./store"

describe("routes", () => {
  it("reads every library section and a book from the hash", () => {
    expect(parseRoute("")).toEqual({ view: "library", section: "home" })
    expect(parseRoute("#/")).toEqual({ view: "library", section: "home" })
    expect(parseRoute("#/catalog")).toEqual({ view: "library", section: "catalog" })
    expect(parseRoute("#/library/want-to-read/")).toEqual({ view: "library", section: "want" })
    expect(parseRoute("#/read/republic-1")).toEqual({ view: "read", bookId: "republic-1" })
  })

  it("writes each route so it reads back the same", () => {
    const routes: Route[] = [...SECTIONS.map((section): Route => ({ view: "library", section })), { view: "read", bookId: "epub-a/b c" as BookId }]
    for (const route of routes) expect(parseRoute(routeHref(route))).toEqual(route)
    expect(routeHref({ view: "read", bookId: "epub-a/b c" as BookId })).toBe("#/read/epub-a%2Fb%20c")
  })

  it("sends anything it doesn't know to Home", () => {
    expect(parseRoute("#/settings")).toEqual({ view: "library", section: "home" })
    expect(parseRoute("#/read/%E0%A4%A")).toEqual({ view: "library", section: "home" })
  })
})

describe("the app follows the hash", () => {
  beforeEach(async () => {
    await clear(createStore("marginalia", "library"))
    localStorage.clear()
    window.location.hash = "#/"
  })

  test("Home opens a book, and the Library button comes back the way Back would", async () => {
    render(<App />)
    expect(await screen.findByRole("heading", { level: 1, name: "Home" })).toBeTruthy()

    fireEvent.click(await screen.findByRole("link", { name: "Open The Republic, Book I" }))
    await waitFor(() => expect(window.location.hash).toBe("#/read/republic-1"))
    expect(await screen.findByRole("toolbar", { name: "Book tools" })).toBeTruthy()
    expect(screen.getByText("The Republic, Book I", { selector: ".bar-title" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Library" }))
    await waitFor(() => expect(window.location.hash).toBe("#/"))
    expect(await screen.findByRole("heading", { level: 1, name: "Home" })).toBeTruthy()
    expect(await screen.findByRole("link", { name: "Continue The Republic, Book I" })).toBeTruthy()
  })

  test("a book that isn't in the library says so", async () => {
    window.location.hash = "#/read/epub-missing"
    render(<App />)
    expect(await screen.findByRole("heading", { name: "This book isn’t in your library" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Go to library" }).getAttribute("href")).toBe("#/")
  })

  test("Socrates waits on books other than the Republic", async () => {
    await saveBook({
      book: {
        id: "epub-crito" as BookId,
        title: "Crito",
        author: "Plato",
        language: "en",
        source: "epub",
        sections: [{ id: "s1" as SectionId, title: "Crito", blocks: [textBlock("s1b1", [{ text: "Why have you come at this hour, Crito?" }])] }],
      },
      assets: new Map(),
    })
    window.location.hash = "#/read/epub-crito"
    render(<App />)
    const challenge = await screen.findByRole("button", { name: "Challenge my board" })
    expect(challenge.getAttribute("aria-disabled")).toBe("true")
    expect(localStorage.getItem("marginalia:board:v1")).toBeNull()
    await waitFor(() => expect(JSON.parse(localStorage.getItem("marginalia:board:epub-crito")!).order).toEqual([]))
  })
})

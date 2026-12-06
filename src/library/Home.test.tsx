import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { toast } from "@ui-sdk/react/toast"
import { clear, createStore } from "idb-keyval"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { App } from "../App"
import { textBlock, type Book, type BookId, type SectionId } from "../domain/book"
import fixture from "./fixtures/gutenberg-search-plato.xml?raw"
import { listBooks, patchBook, saveBook } from "./store"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

const meditations: Book = {
  id: "epub-meditations" as BookId,
  title: "Meditations",
  author: "Marcus Aurelius",
  language: "en",
  source: "epub",
  sections: [{ id: "s1" as SectionId, title: "Book One", blocks: [textBlock("s1b1", [{ text: "From my grandfather Verus I learned good morals." }])] }],
}

beforeEach(async () => {
  approve = false
  await clear(createStore("marginalia", "library"))
  localStorage.clear()
  window.location.hash = "#/"
  vi.stubGlobal("fetch", vi.fn(async () => new Response(fixture)))
})

afterEach(() => {
  toast.dismiss()
  vi.unstubAllGlobals()
})

const seed = async () => {
  await saveBook({ book: meditations, assets: new Map() })
  await patchBook(meditations.id, { openedAt: Date.now(), progress: { blockId: "s1b1", percent: 21 } })
}

// The bridge ends its snapshot with notes, not controls: "more" counts what didn't fit, "closed" lists what sits behind closed tabs.
const controls = () => agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")

test("an agent can find every control on Home by name, and use them", async () => {
  await seed()
  render(<App />)
  await screen.findByRole("link", { name: "Continue Meditations" })

  for (const entry of controls()) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const labels = controls().map((entry) => entry.label)
  for (const label of ["Sections", "Add book", "Continue Meditations", "Open Meditations", "Actions for Meditations", "Open The Republic, Book I", "Actions for The Republic, Book I"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const want = await agent.act({ steps: [{ ref: "Actions for Meditations", action: "press", args: ["Want to read"] }] })
  expect(want.ok, want.error?.message).toBe(true)
  await waitFor(async () => expect((await listBooks()).find((b) => b.id === meditations.id)?.wantToRead).toBe(true))

  const shelf = await agent.act({ steps: [{ ref: "Sections", action: "setValue", args: ["Want to read"] }] })
  expect(shelf.ok, shelf.error?.message).toBe(true)
  await waitFor(() => expect(window.location.hash).toBe("#/library/want-to-read"))
  expect(await screen.findByRole("heading", { level: 1, name: "Want to read" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Open Meditations" })).toBeTruthy()
  expect(screen.queryByRole("link", { name: "Open The Republic, Book I" })).toBeNull()
})

test("removing a book needs a person, and then takes it off the shelf", async () => {
  await seed()
  render(<App />)
  await screen.findByRole("link", { name: "Open Meditations" })

  const ask = await agent.act({ steps: [{ ref: "Actions for Meditations", action: "press", args: ["Remove…"] }] })
  expect(ask.ok, ask.error?.message).toBe(true)
  await screen.findByRole("alertdialog", { name: "Remove Meditations?" })
  const refused = await agent.act({ steps: [{ ref: "Remove Meditations?", action: "press", args: ["Delete book"] }] })
  expect(refused.ok).toBe(false)
  expect((await listBooks()).map((b) => b.id)).toContain(meditations.id)

  approve = true
  await agent.act({ steps: [{ ref: "Actions for Meditations", action: "press", args: ["Remove…"] }] })
  await screen.findByRole("alertdialog", { name: "Remove Meditations?" })
  const removed = await agent.act({ steps: [{ ref: "Remove Meditations?", action: "press", args: ["Delete book"] }] })
  expect(removed.ok, removed.error?.message).toBe(true)
  await waitFor(() => expect(screen.queryByRole("link", { name: "Open Meditations" })).toBeNull())
  expect((await listBooks()).map((b) => b.id)).not.toContain(meditations.id)
})

test("a Continue card and its cover in the grid give the same progress", async () => {
  await saveBook({ book: meditations, assets: new Map() })
  await patchBook(meditations.id, { openedAt: Date.now(), progress: { blockId: "s1b1", percent: 0 } })
  render(<App />)
  const card = await screen.findByRole("link", { name: "Continue Meditations" })
  expect(card.textContent).toContain("Book · Started")
  const tile = screen.getByRole("link", { name: "Open Meditations" }).closest(".tile")!
  expect(tile.textContent).toContain("Started")
})

test("the Republic has no Remove: it ships with the app", async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole("button", { name: "Actions for The Republic, Book I" }))
  const menu = await screen.findByRole("menu")
  expect(within(menu).getByRole("menuitemcheckbox", { name: "Want to read" })).toBeTruthy()
  expect(within(menu).getByRole("menuitem", { name: "Mark as finished" })).toBeTruthy()
  expect(within(menu).queryByRole("menuitem", { name: /Remove/ })).toBeNull()
})

const pick = (file: File) => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, "files", { configurable: true, value: [file] })
  fireEvent.change(input)
}

test("a file that isn't an EPUB says so in plain words", async () => {
  render(<App />)
  await screen.findByRole("link", { name: "Open The Republic, Book I" })

  pick(new File(["just some notes"], "notes.epub", { type: "application/epub+zip" }))
  expect(await screen.findByText("Couldn’t add notes.epub")).toBeTruthy()
  expect(await screen.findByText("This file isn’t an EPUB book, or it’s damaged.")).toBeTruthy()

  pick(new File(["%PDF-1.7"], "paper.pdf", { type: "application/pdf" }))
  expect(await screen.findByText("Couldn’t add paper.pdf")).toBeTruthy()
  expect(await screen.findByText("Marginalia opens EPUB books. This file isn’t one.")).toBeTruthy()
  expect((await listBooks()).map((b) => b.id)).toEqual(["republic-1"])
})

test("the Catalog opens on Gutenberg's popular books, each with an Add button", async () => {
  window.location.hash = "#/catalog"
  render(<App />)
  expect(await screen.findByRole("heading", { level: 2, name: "Popular" })).toBeTruthy()
  expect(await screen.findByRole("button", { name: "Add Symposium" })).toBeTruthy()
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads")
  expect(controls().map((entry) => entry.label)).toContain("Search Project Gutenberg")
})

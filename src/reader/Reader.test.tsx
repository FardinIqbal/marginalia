import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { expect, test, vi } from "vitest"
import { indexBook, textBlock, type Book, type BookId, type SectionId } from "../domain/book"
import { emptyBoard } from "../domain/model"
import { Reader } from "./Reader"

const sections = Array.from({ length: 12 }, (_, s) => ({
  id: `s${s}` as SectionId,
  title: `Chapter ${s + 1}`,
  blocks: Array.from({ length: 60 }, (_, b) => textBlock(`s${s}-${b}`, [{ text: `Chapter ${s + 1}, paragraph ${b + 1}. The river ran on past the mill.` }])),
}))
const book: Book = { id: "scroll-test" as BookId, title: "A Long Book", author: "A. Writer", language: "en", source: "epub", sections }
const text = indexBook(book)

const renderReader = (props: Partial<Parameters<typeof Reader>[0]> = {}) =>
  render(
    <Reader
      board={emptyBoard}
      text={text}
      activeCard={null}
      layout="scrolled"
      relayoutKey="k"
      onMakeCard={() => {}}
      onDropCard={() => false}
      onMarkPress={() => {}}
      onClick={() => {}}
      {...props}
    />,
  )

test("scroll holds the whole book in one flow, with no button to reach the next chapter", async () => {
  const { container } = renderReader()
  await waitFor(() => expect(container.querySelectorAll("[data-block]")).toHaveLength(12 * 60))
  expect(container.querySelectorAll(".reader-section")).toHaveLength(12)
  expect(container.querySelector("[data-pending]")).toBeNull()
  expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull()
  expect(screen.queryByRole("button", { name: "Next page" })).toBeNull()
  expect(container.querySelector(".reader-foot")!.textContent).toMatch(/%$/)
})

test("a book opened deep inside starts with that chapter on the page", () => {
  const { container } = renderReader({ startAt: "s9-30" })
  expect(container.querySelector('[data-block="s9-30"]')).not.toBeNull()
})

test("space and the page keys scroll the reader smoothly, and arrows scroll a few lines", () => {
  const onNavigate = vi.fn()
  const { container } = renderReader({ onNavigate })
  const viewport = container.querySelector<HTMLElement>(".reader-viewport")!
  Object.defineProperty(viewport, "clientHeight", { value: 800 })
  const scrollBy = vi.spyOn(viewport, "scrollBy")

  fireEvent.keyDown(document.body, { key: " " })
  fireEvent.keyDown(document.body, { key: "PageUp" })
  fireEvent.keyDown(document.body, { key: "ArrowDown" })
  const tops = scrollBy.mock.calls.map(([options]) => (options as ScrollToOptions).top!)
  expect(tops[0]).toBe(680)
  expect(tops[1]).toBe(-680)
  expect(tops[2]).toBeGreaterThan(0)
  expect(tops[2]).toBeLessThan(200)
  expect(onNavigate).toHaveBeenCalledTimes(3)
})

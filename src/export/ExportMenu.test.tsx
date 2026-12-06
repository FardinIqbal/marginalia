import { render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { agent } from "../agent/bridge"

const { App } = await import("../App")

let files: { name: string; text: Promise<string> }[] = []
beforeEach(() => {
  localStorage.clear()
  window.location.hash = "#/read/republic-1"
  files = []
  const blobs = new Map<string, Blob>()
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const url = `blob:${blobs.size}`
    blobs.set(url, blob as Blob)
    return url
  })
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    files.push({ name: this.download, text: blobs.get(this.href)!.text() })
  })
})
afterEach(() => vi.restoreAllMocks())

test("an agent can find Export on the desk and download the cards in both formats", async () => {
  render(<App />)
  await screen.findByRole("button", { name: "Export" })

  const named = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of named) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  expect(named.map((entry) => entry.label)).toContain("Export")

  // The trigger is also a toolbar item named Export, so the step names the menu by its ref.
  const menu = named.find((entry) => entry.component === "menu" && entry.label === "Export")!
  const markdown = await agent.act({ steps: [{ ref: menu.ref, action: "press", args: ["Markdown"] }] })
  expect(markdown.ok, markdown.error?.message).toBe(true)
  const annotations = await agent.act({ steps: [{ ref: menu.ref, action: "press", args: ["Web Annotation"] }] })
  expect(annotations.ok, annotations.error?.message).toBe(true)

  expect(files.map((f) => f.name)).toEqual(["the-republic-book-i-cards.md", "the-republic-book-i-cards.jsonld"])
  expect(await files[0].text).toMatch(/^# The Republic, Book I\n\nPlato, translated by Benjamin Jowett\n\n## c1\n\n> justice is nothing else than the interest of the stronger\n/)
  expect(JSON.parse(await files[1].text)).toMatchObject({ type: "AnnotationCollection", total: 2 })
})

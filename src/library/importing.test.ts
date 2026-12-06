import { describe, expect, it } from "vitest"
import { CatalogError } from "./catalog"
import { EpubError } from "./epub"
import { describeError, importFile } from "./importing"

describe("describeError", () => {
  it.each([
    [new EpubError("not-epub"), "This file isn’t an EPUB book, or it’s damaged."],
    [new EpubError("no-reading-order"), "This EPUB has no pages to read."],
    [new EpubError("drm"), "This book is copy-protected. Marginalia can open only DRM-free EPUBs."],
    [new CatalogError("offline"), "Project Gutenberg can’t be reached right now. Check your connection and try again."],
    [new CatalogError("unreadable"), "Project Gutenberg sent something Marginalia can’t read. Try again in a moment."],
    [new DOMException("full", "QuotaExceededError"), "There’s no room left to store this book. Remove a book and try again."],
    [new Error("boom"), "Something went wrong while adding this book."],
  ])("puts %s in plain words", (error, words) => {
    expect(describeError(error)).toBe(words)
  })
})

describe("importFile", () => {
  it("turns away a file that isn't a zip", async () => {
    await expect(importFile(new File(["hello"], "hello.epub"))).rejects.toMatchObject({ name: "EpubError", reason: "not-epub" })
  })
})

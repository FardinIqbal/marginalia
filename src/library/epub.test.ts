import JSZip from "jszip"
import { describe, expect, it } from "vitest"
import type { TextBlock } from "../domain/book"
import { EpubError, parseEpub } from "./epub"

declare const process: { env: Record<string, string | undefined> }

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6, 7])

async function zipOf(files: Record<string, string | Uint8Array>): Promise<ArrayBuffer> {
  const zip = new JSZip()
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" })
  for (const [path, content] of Object.entries(files)) zip.file(path, content)
  return zip.generateAsync({ type: "arraybuffer" })
}

const xhtml = (body: string, head = "<title>t</title>") =>
  `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head>${head}</head>${body}</html>`

const opf3 = (opts: { identifier?: string; title?: string; manifest: string; spine: string }) => `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="other">isbn:000</dc:identifier>
    <dc:identifier id="bookid">${opts.identifier ?? "urn:uuid:republic"}</dc:identifier>
    <dc:title>${opts.title ?? "The Republic"}</dc:title>
    <dc:creator>Plato</dc:creator>
    <dc:creator>Benjamin Jowett</dc:creator>
    <dc:language>en-GB</dc:language>
  </metadata>
  <manifest>${opts.manifest}</manifest>
  <spine>${opts.spine}</spine>
</package>`

const EPUB3_MANIFEST = `
  <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
  <item id="titlepage" href="text/title.xhtml" media-type="application/xhtml+xml"/>
  <item id="chap01" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
  <item id="chap02" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  <item id="chap03" href="text/ch%203.xhtml" media-type="application/xhtml+xml"/>
  <item id="cave" href="images/cave.png" media-type="image/png"/>
  <item id="cover" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>`

const EPUB3_SPINE = `
  <itemref idref="titlepage" linear="no"/>
  <itemref idref="chap01"/>
  <itemref idref="chap02"/>
  <itemref idref="chap03"/>`

const epub3Files = (opts: { identifier?: string; title?: string } = {}) => ({
  "META-INF/container.xml": CONTAINER,
  "OEBPS/content.opf": opf3({ ...opts, manifest: EPUB3_MANIFEST, spine: EPUB3_SPINE }),
  "OEBPS/nav.xhtml": xhtml(`<body>
    <nav epub:type="landmarks"><ol><li><a href="text/ch2.xhtml">Wrong list</a></li></ol></nav>
    <nav epub:type="toc"><ol>
      <li><a href="text/ch1.xhtml#c1">Book VII: The Cave</a>
        <ol><li><a href="text/ch1.xhtml#later">A later part of the same file</a></li></ol></li>
    </ol></nav></body>`),
  "OEBPS/text/title.xhtml": xhtml(`<body><h1>Title page</h1></body>`),
  "OEBPS/text/ch1.xhtml": xhtml(`<body>
  <section id="c1">
    <h1>The Cave</h1>
    <p>Imagine <em>prisoners</em>   chained
       since <strong>childhood</strong>.</p>
    <blockquote><p>And they see only shadows.</p></blockquote>
    <p><img src="../images/cave.png" alt="A cave"/></p>
  </section>
</body>`),
  "OEBPS/text/ch2.xhtml": xhtml(`<body><h4 id="top">Shadows</h4><p>The <b><i>form</i> of the good</b>.</p></body>`),
  "OEBPS/text/ch 3.xhtml": xhtml(`<body><div>Just a line, <cite>here</cite>.</div></body>`),
  "OEBPS/images/cave.png": PNG,
  "OEBPS/images/cover.jpg": JPEG,
})

const text = (blocks: readonly unknown[]) => (blocks as TextBlock[]).filter((b) => b.kind === "text").map((b) => b.text)

describe("parseEpub with an EPUB 3", () => {
  it("reads the metadata, cover and reading order", async () => {
    const { book, assets } = await parseEpub(await zipOf(epub3Files()))

    expect(book).toMatchObject({ title: "The Republic", author: "Plato, Benjamin Jowett", language: "en-GB", source: "epub" })
    expect(book.id).toMatch(/^epub-[0-9a-z]{6,12}$/)
    expect(book.cover).toBe("OEBPS/images/cover.jpg")
    expect(book.sections.map((s) => [s.id, s.title])).toEqual([
      ["s1", "Book VII: The Cave"],
      ["s2", "Shadows"],
      ["s3", "Section 3"],
    ])

    expect([...assets.keys()].sort()).toEqual(["OEBPS/images/cave.png", "OEBPS/images/cover.jpg"])
    const cover = assets.get("OEBPS/images/cover.jpg")!
    expect(cover.type).toBe("image/jpeg")
    expect(new Uint8Array(await cover.arrayBuffer())).toEqual(JPEG)
    expect(assets.get("OEBPS/images/cave.png")!.type).toBe("image/png")
  })

  it("turns a chapter into blocks with runs, roles and CFIs", async () => {
    const { book } = await parseEpub(await zipOf(epub3Files()))
    const base = "epubcfi(/6/4[chap01]!/4/2[c1]"

    expect(book.sections[0].blocks).toEqual([
      { kind: "text", id: "s1b1", role: "heading", level: 1, runs: [{ text: "The Cave" }], text: "The Cave", cfi: `${base}/2)` },
      {
        kind: "text",
        id: "s1b2",
        role: "paragraph",
        runs: [{ text: "Imagine " }, { text: "prisoners", em: true }, { text: " chained since " }, { text: "childhood", strong: true }, { text: "." }],
        text: "Imagine prisoners chained since childhood.",
        cfi: `${base}/4)`,
      },
      { kind: "text", id: "s1b3", role: "quote", runs: [{ text: "And they see only shadows." }], text: "And they see only shadows.", cfi: `${base}/6/2)` },
      { kind: "image", id: "s1b4", asset: "OEBPS/images/cave.png", alt: "A cave", cfi: `${base}/8/2)` },
    ])
  })

  it("clamps heading levels, nests inline styles and reads text held directly by a div", async () => {
    const { book } = await parseEpub(await zipOf(epub3Files()))
    const [heading, para] = book.sections[1].blocks as TextBlock[]

    expect(heading).toMatchObject({ role: "heading", level: 3, text: "Shadows", cfi: "epubcfi(/6/6[chap02]!/4/2[top])" })
    expect(para.runs).toEqual([{ text: "The " }, { text: "form", em: true, strong: true }, { text: " of the good", strong: true }, { text: "." }])
    expect(book.sections[2].blocks).toEqual([
      expect.objectContaining({ role: "paragraph", runs: [{ text: "Just a line, " }, { text: "here", em: true }, { text: "." }], cfi: "epubcfi(/6/8[chap03]!/4/2)" }),
    ])
  })

  it("keeps the same id for the same identifier and a new one for another", async () => {
    const a = await parseEpub(await zipOf(epub3Files()))
    const retitled = await parseEpub(new Blob([await zipOf(epub3Files({ title: "Politeia" }))]))
    const other = await parseEpub(await zipOf(epub3Files({ identifier: "urn:uuid:laws" })))

    expect(retitled.book.id).toBe(a.book.id)
    expect(other.book.id).not.toBe(a.book.id)
  })
})

const EPUB2_OPF = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${title}</dc:title>
    <dc:creator opf:role="aut">Mary Shelley</dc:creator>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="ch1" href="ch1.html" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.html" media-type="application/xhtml+xml"/>
    <item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine toc="ncx"><itemref idref="ch1"/><itemref idref="ch2"/></spine>
</package>`

const epub2Files = (title = "Frankenstein", chapter2 = "<p>Second.</p>") => ({
  "META-INF/container.xml": CONTAINER,
  "OEBPS/content.opf": EPUB2_OPF(title),
  "OEBPS/toc.ncx": `<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>
  <navPoint id="n1"><navLabel><text>Letter 1</text></navLabel><content src="ch1.html#top"/>
    <navPoint id="n1a"><navLabel><text>Nested</text></navLabel><content src="ch2.html"/></navPoint>
  </navPoint>
  <navPoint id="n2"><navLabel><text>Chapter 1</text></navLabel><content src="ch2.html"/></navPoint>
</navMap></ncx>`,
  // Not well-formed XML: a named entity with no DTD. It must still open the way a browser opens it.
  "OEBPS/ch1.html": `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>
<p>To&nbsp;Mrs. Saville,</p>
<p>Line one<br/>
   Line two</p>
<pre>  keep   this
  spacing</pre>
<ul><li>First item</li></ul>
<dl><dt>Term</dt><dd>Meaning</dd></dl>
<figure><img src="COVER.png" alt=" The   ship "/><figcaption>The ship</figcaption></figure>
</body></html>`,
  "OEBPS/ch2.html": xhtml(`<body>${chapter2}</body>`),
  "OEBPS/cover.png": PNG,
})

describe("parseEpub with an EPUB 2", () => {
  it("titles sections from the NCX and finds the cover from its meta", async () => {
    const { book, assets } = await parseEpub(await zipOf(epub2Files()))

    expect(book).toMatchObject({ title: "Frankenstein", author: "Mary Shelley", language: "en", cover: "OEBPS/cover.png" })
    expect(book.sections.map((s) => s.title)).toEqual(["Letter 1", "Nested"])
    expect([...assets.keys()]).toEqual(["OEBPS/cover.png"])
  })

  it("reads list, definition, preformatted and figure content, and keeps line breaks", async () => {
    const { book } = await parseEpub(await zipOf(epub2Files()))
    const blocks = book.sections[0].blocks

    expect(text(blocks)).toEqual(["To Mrs. Saville,", "Line one\nLine two", "keep   this\n  spacing", "First item", "Term", "Meaning", "The ship"])
    expect(blocks.find((b) => b.kind === "image")).toEqual({
      kind: "image",
      id: "s1b7",
      asset: "OEBPS/cover.png",
      alt: "The ship",
      cfi: "epubcfi(/6/2[ch1]!/4/12/2)",
    })
  })

  it("hashes title and author into the id when there is no identifier", async () => {
    const a = await parseEpub(await zipOf(epub2Files()))
    const sameBook = await parseEpub(await zipOf(epub2Files("Frankenstein", "<p>Different text.</p>")))
    const otherBook = await parseEpub(await zipOf(epub2Files("The Last Man")))

    expect(sameBook.book.id).toBe(a.book.id)
    expect(otherBook.book.id).not.toBe(a.book.id)
  })

  it("decodes a content document in the encoding its XML declaration names", async () => {
    const latin1 = Uint8Array.from(xhtml("<body><p>Caf\u00e9 \u00e0 la carte</p></body>").replace("UTF-8", "ISO-8859-1"), (c) => c.charCodeAt(0))
    const { book } = await parseEpub(await zipOf({ ...epub2Files(), "OEBPS/ch2.html": latin1 }))
    expect(text(book.sections[1].blocks)).toEqual(["Caf\u00e9 \u00e0 la carte"])
  })
})

describe("parseEpub with hostile content", () => {
  it("keeps only the visible text", async () => {
    const hostile = xhtml(
      `<body onload="alert('load')">
  <script>alert("body")</script>
  <p onclick="steal()">Visible <a href="javascript:alert(2)">link text</a> here.</p>
  <img src="javascript:alert(3)" alt="script image"/>
  <img src="missing.png" onerror="alert(4)" alt="broken image"/>
  <iframe src="https://evil.example/"><p>iframe fallback</p></iframe>
  <div hidden="hidden">secret hidden</div>
  <p aria-hidden="true">secret aria</p>
  <template><p>secret template</p></template>
  <nav><p>secret nav</p></nav>
  <svg xmlns="http://www.w3.org/2000/svg"><script>alert(5)</script><title>secret svg</title></svg>
  <p>Second <span onmouseover="evil()" style="background:url(javascript:alert(6))">line</span>.</p>
</body>`,
      `<title>secret title</title><script>alert("head")</script><style>p { color: red }</style>`,
    )
    const files = epub2Files("Hostile", "<p>Fine.</p>")
    const { book, assets } = await parseEpub(await zipOf({ ...files, "OEBPS/ch1.html": hostile, "OEBPS/cover.png": new Uint8Array() }))
    const blocks = book.sections[0].blocks

    expect(blocks.map((b) => b.kind)).toEqual(["text", "text"])
    expect(text(blocks)).toEqual(["Visible link text here.", "Second line."])
    expect(JSON.stringify(book)).not.toMatch(/alert|javascript|onload|onerror|onclick|iframe|secret|<|>/)
    expect([...assets.keys()]).toEqual(["OEBPS/cover.png"])
  })
})

describe("parseEpub with unreadable input", () => {
  const reasonOf = (promise: Promise<unknown>) =>
    promise.then(
      () => "parsed",
      (error: unknown) => (error instanceof EpubError ? error.reason : error),
    )

  it("rejects bytes that are not a zip", async () => {
    await expect(reasonOf(parseEpub(new TextEncoder().encode("plain text").buffer))).resolves.toBe("not-epub")
  })

  it("rejects a zip with no container", async () => {
    const files: Record<string, string | Uint8Array> = { ...epub3Files() }
    delete files["META-INF/container.xml"]
    const error = await parseEpub(await zipOf(files)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(EpubError)
    expect(error).toMatchObject({ reason: "not-epub", message: "This file is not an EPUB" })
  })

  it("rejects an EPUB whose spine has nothing to read", async () => {
    const files = { ...epub3Files(), "OEBPS/content.opf": opf3({ manifest: EPUB3_MANIFEST, spine: `<itemref idref="titlepage" linear="no"/>` }) }
    await expect(reasonOf(parseEpub(await zipOf(files)))).resolves.toBe("no-reading-order")
  })

  const encryption = (algorithm: string, uri: string) => `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData>
    <enc:EncryptionMethod Algorithm="${algorithm}"/>
    <enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData>
  </enc:EncryptedData>
</encryption>`

  it("rejects an EPUB whose content documents are encrypted", async () => {
    const files = {
      ...epub3Files(),
      "META-INF/encryption.xml": encryption("http://www.w3.org/2001/04/xmlenc#aes128-cbc", "OEBPS/text/ch2.xhtml"),
      "META-INF/rights.xml": "<adept:rights xmlns:adept='http://ns.adobe.com/adept'/>",
    }
    const error = await parseEpub(await zipOf(files)).catch((e: unknown) => e)
    expect(error).toMatchObject({ reason: "drm", message: "This EPUB is locked with DRM" })
  })

  it("opens an EPUB whose only encryption is font obfuscation", async () => {
    const files = { ...epub3Files(), "META-INF/encryption.xml": encryption("http://www.idpf.org/2008/embedding", "OEBPS/fonts/serif.otf") }
    await expect(reasonOf(parseEpub(await zipOf(files)))).resolves.toBe("parsed")
  })
})

// EPUB_FILE=/path/to/book.epub EPUB_CHAPTER="BOOK I." VALIDATE_OK=1 bunx vitest run src/library/epub.test.ts --silent=false
describe.skipIf(!process.env.EPUB_FILE)("parseEpub with a real book", () => {
  it("parses the file in EPUB_FILE", async () => {
    const fs = (await import(/* @vite-ignore */ "node:fs" as string)) as { readFileSync(path: string): Uint8Array }
    const bytes = fs.readFileSync(process.env.EPUB_FILE!)
    const { book, assets } = await parseEpub(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    const blocks = book.sections.flatMap((s) => s.blocks)
    const textBlocks = blocks.filter((b): b is TextBlock => b.kind === "text")
    const paragraphsOf = (s: (typeof book.sections)[number]) => s.blocks.filter((b): b is TextBlock => b.kind === "text" && b.role === "paragraph")
    const chapter = process.env.EPUB_CHAPTER
    const firstChapter = book.sections.find((s) => (chapter ? s.title === chapter : paragraphsOf(s).length >= 20))!

    console.log(
      [
        `title: ${book.title} | author: ${book.author} | language: ${book.language} | id: ${book.id} | cover: ${book.cover}`,
        `sections: ${book.sections.length}`,
        `first five titles: ${JSON.stringify(book.sections.slice(0, 5).map((s) => s.title))}`,
        `text blocks: ${textBlocks.length} | image blocks: ${blocks.length - textBlocks.length} | assets: ${assets.size}`,
        `first real chapter: ${firstChapter.id} "${firstChapter.title}"`,
        ...paragraphsOf(firstChapter).slice(0, 2).map((p) => `[${p.id} ${p.cfi}]\n${p.text}`),
      ].join("\n"),
    )
    expect(textBlocks.length).toBeGreaterThan(100)
    expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length)
    expect(textBlocks.filter((b) => !b.text || b.text !== b.text.trim() || b.runs.some((r) => !r.text))).toEqual([])
    expect(blocks.filter((b) => !/^epubcfi\(\/6\/\d+\[[^\]]+\]!(\/\d+(\[[^\]]+\])?)+\)$/.test(b.cfi ?? ""))).toEqual([])
    expect(blocks.filter((b) => b.kind === "image" && !assets.has(b.asset))).toEqual([])
  })
})

import JSZip from "jszip"
import { textBlock, type Block, type BlockId, type Book, type BookId, type Run, type Section, type SectionId, type TextRole } from "../domain/book"

export type EpubErrorReason = "not-epub" | "no-reading-order" | "drm"

const MESSAGES: Record<EpubErrorReason, string> = {
  "not-epub": "This file is not an EPUB",
  "no-reading-order": "This EPUB has no reading order",
  drm: "This EPUB is locked with DRM",
}

export class EpubError extends Error {
  readonly reason: EpubErrorReason
  constructor(reason: EpubErrorReason) {
    super(MESSAGES[reason])
    this.name = "EpubError"
    this.reason = reason
  }
}

export interface ParsedEpub {
  book: Book
  /** Images keyed by their path in the zip. ImageBlock.asset and Book.cover are keys of this map. */
  assets: Map<string, Blob>
}

const OPS = "http://www.idpf.org/2007/ops"
const IMAGE_TYPES: Record<string, string> = {
  avif: "image/avif",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
}

// Elements whose content a reader never sees as text.
const SKIP = new Set(["head", "script", "style", "nav", "template", "iframe", "frame", "frameset", "embed", "audio", "video", "canvas"])
// Elements that start a new block. Anything else is inline and adds its text to the block around it.
const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "body", "caption", "center", "dd", "details", "div", "dl", "dt", "figcaption", "figure",
  "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li", "main", "ol", "p", "pre", "section", "summary", "table",
  "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
])
const HEADING_LEVEL: Record<string, 1 | 2 | 3> = { h1: 1, h2: 2, h3: 3, h4: 3, h5: 3, h6: 3 }
const EM = new Set(["em", "i", "cite"])
const STRONG = new Set(["strong", "b"])

const WHITESPACE = /([\t\n\f\r ]+)/
const collapse = (text: string | null) => (text ?? "").replace(/[\t\n\f\r ]+/g, " ").trim()

const children = (el: Element, name: string) => [...el.children].filter((c) => c.localName === name)
const descendants = (root: Document | Element, name: string) => [...root.getElementsByTagNameNS("*", name)]

/** Resolves an href written in the file at `from` to a zip path, or null when it leaves the book. */
function resolveHref(from: string, href: string): string | null {
  const bare = href.trim().split("#")[0].split("?")[0]
  if (!bare || /^[a-z][a-z0-9+.-]*:/i.test(bare)) return null
  let decoded = bare
  try {
    decoded = decodeURIComponent(bare)
  } catch {
    // A stray % is a literal character in the file name.
  }
  const out: string[] = []
  const base = decoded.startsWith("/") ? "" : from.slice(0, from.lastIndexOf("/") + 1)
  for (const part of (base + decoded).split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") out.pop()
    else out.push(part)
  }
  return out.length ? out.join("/") : null
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes)
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, 1024))
  const label = /^\s*<\?xml[^>]*encoding=["']([\w.:-]+)/i.exec(head)?.[1] ?? /<meta[^>]+charset=["']?([\w.:-]+)/i.exec(head)?.[1]
  try {
    return new TextDecoder(label ?? "utf-8").decode(bytes)
  } catch {
    return new TextDecoder("utf-8").decode(bytes)
  }
}

function parseXml(text: string, type: DOMParserSupportedType = "application/xml"): Document | null {
  try {
    const doc = new DOMParser().parseFromString(text, type)
    return doc.getElementsByTagName("parsererror").length ? null : doc
  } catch {
    return null
  }
}

// DOMParser documents are inert: no script runs and nothing loads. Content documents that are not
// well-formed XML (a named entity, an unclosed tag) still open the way a browser would open them.
const parseDocument = (text: string) => parseXml(text, "application/xhtml+xml") ?? new DOMParser().parseFromString(text, "text/html")

async function openZip(data: ArrayBuffer | Blob) {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(new Uint8Array("arrayBuffer" in data ? await data.arrayBuffer() : data))
  } catch {
    throw new EpubError("not-epub")
  }
  // Zip paths are case-sensitive, but books made on case-insensitive disks often reference files in the wrong case.
  const byLowerCase = new Map<string, string>()
  zip.forEach((path, file) => {
    if (!file.dir) byLowerCase.set(path.toLowerCase(), path)
  })
  const entry = (path: string) => (zip.file(path) ? path : (byLowerCase.get(path.toLowerCase()) ?? null))
  const read = async (path: string) => {
    const found = entry(path)
    return found ? zip.file(found)!.async("uint8array") : null
  }
  return {
    entry,
    async text(path: string) {
      const bytes = await read(path)
      return bytes ? decode(bytes) : null
    },
    async blob(path: string, type: string) {
      const found = entry(path)
      return found ? new Blob([await zip.file(found)!.async("arraybuffer")], { type }) : null
    },
  }
}

type Zip = Awaited<ReturnType<typeof openZip>>

interface ManifestItem {
  id: string
  path: string
  mediaType: string
  properties: string[]
}

interface SpineEntry {
  /** Position in the full spine, linear="no" items included, as the CFI counts it. */
  index: number
  idref: string
  item: ManifestItem
  linear: boolean
}

async function readPackage(zip: Zip) {
  const container = parseXml((await zip.text("META-INF/container.xml")) ?? "")
  const opfPath = container ? descendants(container, "rootfile")[0]?.getAttribute("full-path") : null
  const opf = opfPath ? parseXml((await zip.text(opfPath)) ?? "") : null
  if (!opfPath || !opf || opf.documentElement.localName !== "package") throw new EpubError("not-epub")
  const pkg = opf.documentElement

  const metadata = children(pkg, "metadata")[0] ?? pkg
  const dc = (name: string) => descendants(metadata, name).filter((el) => collapse(el.textContent))
  const uid = pkg.getAttribute("unique-identifier")
  const identifiers = dc("identifier")
  const identifier = identifiers.find((el) => uid && el.getAttribute("id") === uid) ?? identifiers[0]

  const manifest = new Map<string, ManifestItem>()
  for (const el of descendants(pkg, "item")) {
    const id = el.getAttribute("id")
    const path = resolveHref(opfPath, el.getAttribute("href") ?? "")
    if (!id || !path) continue
    manifest.set(id, {
      id,
      path,
      mediaType: el.getAttribute("media-type") ?? "",
      properties: (el.getAttribute("properties") ?? "").split(/\s+/).filter(Boolean),
    })
  }

  const spineEl = children(pkg, "spine")[0]
  const spine: SpineEntry[] = []
  for (const [index, ref] of (spineEl ? children(spineEl, "itemref") : []).entries()) {
    const idref = ref.getAttribute("idref") ?? ""
    const item = manifest.get(idref)
    if (item) spine.push({ index, idref, item, linear: ref.getAttribute("linear") !== "no" })
  }

  const items = [...manifest.values()]
  const coverId = descendants(metadata, "meta").find((m) => m.getAttribute("name") === "cover")?.getAttribute("content")
  return {
    title: collapse(dc("title")[0]?.textContent ?? null),
    authors: dc("creator").map((el) => collapse(el.textContent)),
    language: collapse(dc("language")[0]?.textContent ?? null),
    identifier: collapse(identifier?.textContent ?? null),
    spine,
    spineStep: spineEl ? ([...pkg.children].indexOf(spineEl) + 1) * 2 : 6,
    mediaTypes: new Map(items.map((item) => [item.path, item.mediaType])),
    nav: items.find((item) => item.properties.includes("nav")),
    ncx: manifest.get(spineEl?.getAttribute("toc") ?? "") ?? items.find((item) => item.mediaType === "application/x-dtbncx+xml"),
    cover: items.find((item) => item.properties.includes("cover-image")) ?? (coverId ? manifest.get(coverId) : undefined),
  }
}

type Package = Awaited<ReturnType<typeof readPackage>>

async function assertUnlocked(zip: Zip, pkg: Package) {
  const encryption = parseXml((await zip.text("META-INF/encryption.xml")) ?? "")
  if (!encryption) return
  const content = new Set(pkg.spine.map((entry) => entry.item.path))
  // Only encrypted reading-order documents lock a book. Font obfuscation and other encrypted resources leave the text readable.
  for (const data of descendants(encryption, "EncryptedData")) {
    // encryption.xml paths are relative to the root of the zip.
    const path = resolveHref("", descendants(data, "CipherReference")[0]?.getAttribute("URI") ?? "")
    if (path && content.has(path)) throw new EpubError("drm")
  }
}

/** Maps each content document's path to the title of its first table-of-contents entry. */
async function readToc(zip: Zip, pkg: Package): Promise<Map<string, string>> {
  const titles = new Map<string, string>()
  const add = (from: string, href: string | null, title: string | null) => {
    const path = resolveHref(from, href ?? "")
    const text = collapse(title)
    if (path && text && !titles.has(path)) titles.set(path, text)
  }

  const navText = pkg.nav && (await zip.text(pkg.nav.path))
  if (pkg.nav && navText) {
    const navs = descendants(parseDocument(navText), "nav")
    const type = (nav: Element) => nav.getAttributeNS(OPS, "type") ?? nav.getAttribute("epub:type") ?? ""
    const toc = navs.find((nav) => type(nav).split(/\s+/).includes("toc")) ?? navs[0]
    for (const a of toc ? descendants(toc, "a") : []) add(pkg.nav.path, a.getAttribute("href"), a.textContent)
  }
  if (titles.size) return titles

  const ncxText = pkg.ncx && (await zip.text(pkg.ncx.path))
  const ncx = ncxText ? parseXml(ncxText) : null
  if (pkg.ncx && ncx) {
    for (const point of descendants(ncx, "navPoint")) {
      const label = children(point, "navLabel")[0]
      add(pkg.ncx.path, children(point, "content")[0]?.getAttribute("src") ?? null, label ? (descendants(label, "text")[0]?.textContent ?? null) : null)
    }
  }
  return titles
}

/** The CFI steps from the document's root element down to `el`. */
function pathOf(el: Element): string {
  let path = ""
  for (let node: Element | null = el; node?.parentElement; node = node.parentElement) {
    path = step(node, [...node.parentElement.children].indexOf(node)) + path
  }
  return path
}

const escapeCfi = (value: string) => value.replace(/[\^[\](),;=]/g, "^$&")
const step = (el: Element, index: number) => {
  const id = el.getAttribute("id")
  return `/${(index + 1) * 2}${id ? `[${escapeCfi(id)}]` : ""}`
}

interface Piece {
  text: string
  em: boolean
  strong: boolean
  pre: boolean
  /** A <br>: a line break that eats the spaces around it. */
  br?: true
}

/** Joins the text pieces of one block into runs, collapsing whitespace the way HTML renders it. */
function toRuns(pieces: Piece[]): Run[] {
  const runs: Run[] = []
  const emit = (text: string, em: boolean, strong: boolean) => {
    const last = runs.at(-1)
    if (last && !!last.em === em && !!last.strong === strong) last.text += text
    else runs.push({ text, ...(em ? { em: true } : {}), ...(strong ? { strong: true } : {}) })
  }
  let lineStart = true
  let space: Piece | null = null
  for (const piece of pieces) {
    if (piece.br) {
      space = null
      emit("\n", piece.em, piece.strong)
      lineStart = true
      continue
    }
    // <pre> flushes on both sides, so a block's pieces are all preformatted or none are.
    if (piece.pre) {
      emit(piece.text, piece.em, piece.strong)
      continue
    }
    for (const part of piece.text.split(WHITESPACE)) {
      if (!part) continue
      if (WHITESPACE.test(part)) {
        if (!lineStart) space ??= piece
      } else {
        if (space) emit(" ", space.em, space.strong)
        space = null
        emit(part, piece.em, piece.strong)
        lineStart = false
      }
    }
  }
  while (runs.length && !(runs[0].text = runs[0].text.trimStart())) runs.shift()
  while (runs.length && !(runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd())) runs.pop()
  return runs
}

interface Owner {
  path: string
  role: TextRole
  level?: 1 | 2 | 3
}

interface Style {
  em: boolean
  strong: boolean
  pre: boolean
}

/** Flattens a content document's body into blocks. Only text and zip paths leave this function. */
function documentBlocks(doc: Document, docPath: string, cfiBase: string, prefix: string, zip: Zip, assets: Set<string>): Block[] {
  const blocks: Block[] = []
  let pieces: Piece[] = []
  let images: { asset: string; alt: string; cfi: string }[] = []
  const nextId = () => `${prefix}b${blocks.length + 1}` as BlockId
  const cfi = (path: string) => `epubcfi(${cfiBase}!${path})`

  const flush = (owner: Owner) => {
    const runs = toRuns(pieces)
    pieces = []
    if (runs.length) {
      const extra = owner.level ? { role: owner.role, level: owner.level } : { role: owner.role }
      blocks.push(textBlock(nextId(), runs, { ...extra, cfi: cfi(owner.path) }))
    }
    for (const image of images) blocks.push({ kind: "image", id: nextId(), ...image })
    images = []
  }

  const image = (el: Element, path: string) => {
    const href = el.localName === "img" ? el.getAttribute("src") : (el.getAttribute("href") ?? el.getAttribute("xlink:href"))
    const resolved = resolveHref(docPath, href ?? "")
    const asset = resolved && zip.entry(resolved)
    if (!asset) return
    assets.add(asset)
    images.push({ asset, alt: collapse(el.getAttribute("alt")), cfi: cfi(path) })
  }

  const hidden = (el: Element) => el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true"

  // Inside <svg> only <image> is book content. Titles and descriptions there are tooltips.
  const svg = (el: Element, path: string) => {
    for (const [i, child] of [...el.children].entries()) {
      if (hidden(child)) continue
      if (child.localName === "image") image(child, path + step(child, i))
      else svg(child, path + step(child, i))
    }
  }

  const visit = (el: Element, path: string, owner: Owner, style: Style) => {
    const name = el.localName.toLowerCase()
    if (SKIP.has(name) || hidden(el)) return
    if (name === "img") return image(el, path)
    if (name === "svg") return svg(el, path)
    if (name === "br") return void pieces.push({ ...style, text: "\n", pre: false, br: true })
    if (!BLOCK.has(name)) {
      return walkAt(el, path, owner, { ...style, em: style.em || EM.has(name), strong: style.strong || STRONG.has(name) })
    }
    flush(owner)
    const level = HEADING_LEVEL[name]
    const block: Owner = level
      ? { path, role: "heading", level }
      : { path, role: name === "blockquote" || owner.role === "quote" ? "quote" : "paragraph" }
    walkAt(el, path, block, name === "pre" ? { ...style, pre: true } : style)
    flush(block)
  }

  // Walks an element's children with `path` as their parent's path, while text still flows into `owner`.
  const walkAt = (el: Element, path: string, owner: Owner, style: Style) => {
    let index = 0
    for (let node = el.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        pieces.push({ ...style, text: (node as CharacterData).data })
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        visit(node as Element, path + step(node as Element, index), owner, style)
        index += 1
      }
    }
  }

  const body = descendants(doc, "body")[0] ?? doc.documentElement
  const top: Owner = { path: pathOf(body), role: "paragraph" }
  const plain: Style = { em: false, strong: false, pre: false }
  if (body.localName === "body") visit(body, top.path, top, plain)
  else walkAt(body, top.path, top, plain)
  flush(top)
  return blocks
}

function hash(value: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

export async function parseEpub(data: ArrayBuffer | Blob): Promise<ParsedEpub> {
  const zip = await openZip(data)
  const pkg = await readPackage(zip)
  await assertUnlocked(zip, pkg)
  const toc = await readToc(zip, pkg)

  const sections: Section[] = []
  const assetPaths = new Set<string>()
  for (const entry of pkg.spine) {
    if (!entry.linear) continue
    const text = await zip.text(entry.item.path)
    if (text === null) continue
    const n = sections.length + 1
    const cfiBase = `/${pkg.spineStep}/${(entry.index + 1) * 2}[${escapeCfi(entry.idref)}]`
    const blocks = documentBlocks(parseDocument(text), entry.item.path, cfiBase, `s${n}`, zip, assetPaths)
    const heading = blocks.find((b) => b.kind === "text" && b.role === "heading")
    const title = toc.get(entry.item.path) ?? (heading?.kind === "text" ? heading.text : `Section ${n}`)
    sections.push({ id: `s${n}` as SectionId, title, blocks })
  }
  if (!sections.length) throw new EpubError("no-reading-order")

  const coverPath = pkg.cover && zip.entry(pkg.cover.path)
  if (coverPath) assetPaths.add(coverPath)
  const assets = new Map<string, Blob>()
  for (const path of assetPaths) {
    const type = pkg.mediaTypes.get(path) || IMAGE_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] || ""
    const blob = await zip.blob(path, type)
    if (blob) assets.set(path, blob)
  }

  const title = pkg.title || "Untitled"
  const author = pkg.authors.join(", ") || "Unknown author"
  const book: Book = {
    id: `epub-${hash(pkg.identifier || `${title}\n${author}`)}` as BookId,
    title,
    author,
    language: pkg.language || "en",
    source: "epub",
    ...(coverPath ? { cover: coverPath } : {}),
    sections,
  }
  return { book, assets }
}

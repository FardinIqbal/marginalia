import { createStore, delMany, get, getMany, keys, setMany, update } from "idb-keyval"
import { republic, REPUBLIC_ID } from "../books/republic"
import type { Book, BookId, BookSource, BookText } from "../domain/book"
import type { ParsedEpub } from "./epub"

export interface Progress {
  blockId: string
  percent: number
}

export interface LibraryBook {
  id: BookId
  title: string
  author: string
  source: BookSource
  gutenbergId?: string
  cover?: string
  addedAt: number
  openedAt?: number
  progress?: Progress
  finishedAt?: number
  wantToRead?: boolean
}

export type LibraryPatch = Partial<Pick<LibraryBook, "openedAt" | "progress" | "finishedAt" | "wantToRead">>

// jsdom and older Safari can't store a Blob in IndexedDB, so assets are kept as bytes and a type.
interface StoredAsset {
  type: string
  data: ArrayBuffer
}

const db = createStore("marginalia", "library")
const metaKey = (id: string) => `meta:${id}`
const bookKey = (id: string) => `book:${id}`
const assetPrefix = (id: string) => `asset:${id}:`

export const boardKey = (id: string) => (id === REPUBLIC_ID ? "marginalia:board:v1" : `marginalia:board:${id}`)
export const positionKey = (id: string) => `marginalia:position:${id}`

const builtin = (): LibraryBook => ({ id: REPUBLIC_ID, title: republic.title, author: republic.author, source: "builtin", addedAt: 0 })

const isBook = (value: unknown): value is LibraryBook => typeof value === "object" && value !== null && "id" in value

export async function listBooks(): Promise<LibraryBook[]> {
  const metaKeys = (await keys(db)).filter((key): key is string => typeof key === "string" && key.startsWith("meta:"))
  const stored = (await getMany(metaKeys, db)).filter(isBook)
  const saved = stored.find((b) => b.id === REPUBLIC_ID)
  const imported = stored.filter((b) => b.id !== REPUBLIC_ID).sort((a, b) => b.addedAt - a.addedAt)
  return [{ ...builtin(), ...saved }, ...imported]
}

// Adding the same book again replaces its text and keeps where the reader was.
export async function saveBook({ book, assets }: ParsedEpub, origin: { gutenbergId?: string } = {}): Promise<LibraryBook> {
  const source: BookSource = origin.gutenbergId ? "catalog" : book.source
  const stored: Book = { ...book, source }
  const entries: [string, StoredAsset][] = await Promise.all(
    [...assets].map(async ([path, blob]): Promise<[string, StoredAsset]> => [assetPrefix(book.id) + path, { type: blob.type, data: await blob.arrayBuffer() }]),
  )
  const stale = (await keys(db)).filter((key) => typeof key === "string" && key.startsWith(assetPrefix(book.id)))
  await delMany(stale, db)
  await setMany([[bookKey(book.id), stored], ...entries], db)
  let saved: LibraryBook | undefined
  await update<LibraryBook>(
    metaKey(book.id),
    (old) =>
      (saved = {
        ...old,
        id: book.id,
        title: book.title,
        author: book.author,
        source,
        ...(origin.gutenbergId ? { gutenbergId: origin.gutenbergId } : {}),
        ...(book.cover ? { cover: book.cover } : {}),
        addedAt: old?.addedAt ?? Date.now(),
      }),
    db,
  )
  return saved!
}

export async function loadBook(id: BookId): Promise<{ book: Book; assets: Map<string, Blob> } | null> {
  if (id === REPUBLIC_ID) return { book: republic, assets: new Map() }
  const book = await get<Book>(bookKey(id), db)
  if (!book) return null
  const prefix = assetPrefix(id)
  const assetKeys = (await keys(db)).filter((key): key is string => typeof key === "string" && key.startsWith(prefix))
  const stored = await getMany<StoredAsset | undefined>(assetKeys, db)
  const assets = new Map<string, Blob>()
  assetKeys.forEach((key, i) => {
    const asset = stored[i]
    if (asset) assets.set(key.slice(prefix.length), new Blob([asset.data], { type: asset.type }))
  })
  return { book, assets }
}

export async function coverOf(book: LibraryBook): Promise<Blob | undefined> {
  if (!book.cover) return undefined
  const asset = await get<StoredAsset>(assetPrefix(book.id) + book.cover, db)
  return asset ? new Blob([asset.data], { type: asset.type }) : undefined
}

// A reader saving progress late must not bring back a book that was removed.
export async function patchBook(id: BookId, patch: LibraryPatch): Promise<void> {
  if (id !== REPUBLIC_ID && !(await get(metaKey(id), db))) return
  await update<LibraryBook>(metaKey(id), (old) => ({ ...(old ?? builtin()), ...patch }), db)
}

export async function removeBook(id: BookId): Promise<void> {
  if (id === REPUBLIC_ID) return
  const prefix = assetPrefix(id)
  const assetKeys = (await keys(db)).filter((key) => typeof key === "string" && key.startsWith(prefix))
  await delMany([metaKey(id), bookKey(id), ...assetKeys], db)
  try {
    localStorage.removeItem(boardKey(id))
    localStorage.removeItem(positionKey(id))
  } catch {
    // Storage that can't be read holds nothing to remove.
  }
}

export function percentAt(text: BookText, blockId: string): number {
  let before = 0
  let total = 0
  for (const block of text.textBlocks) {
    if (block.id === blockId) before = total
    total += block.text.length
  }
  return total ? Math.round((before / total) * 100) : 0
}

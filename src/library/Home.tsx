import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, createConfirm } from "@ui-sdk/react/alert-dialog"
import { Button } from "@ui-sdk/react/button"
import { createFileInputController, FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuItemIndicator, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu"
import { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon } from "@ui-sdk/react/tabs"
import { toast } from "@ui-sdk/react/toast"
import { BookMarked, Check, CircleCheck, Compass, Ellipsis, House, LibraryBig, Plus, Upload } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useMediaQuery } from "../motion"
import { applyTheme, useReadingSettings } from "../reader/settings"
import { Catalog } from "./Catalog"
import { Cover } from "./Cover"
import { describeError, importFile } from "./importing"
import { navigate, routeHref, SECTIONS, type Section } from "./route"
import { coverOf, listBooks, patchBook, removeBook, type LibraryBook } from "./store"
import { useObjectUrls } from "./useObjectUrls"
import "./home.css"

const TITLES: Record<Section, string> = { home: "Home", catalog: "Catalog", all: "All", want: "Want to read", finished: "Finished" }
const NO_FILES: File[] = []

const readHref = (book: LibraryBook) => routeHref({ view: "read", bookId: book.id })
const readAction = (book: LibraryBook) => ({ label: "Read", onAction: () => navigate({ view: "read", bookId: book.id }) })

function statusOf(book: LibraryBook) {
  if (book.finishedAt) return "Finished"
  if (book.progress?.percent) return `${book.progress.percent}%`
  return book.openedAt ? "Started" : "New"
}

export type Library = {
  books: LibraryBook[] | null
  coverUrl: (book: LibraryBook) => string | undefined
  refresh: () => Promise<void>
}

type Snapshot = { books: LibraryBook[]; covers?: Map<string, Blob>; coverSet: string }

async function snapshot(coverSet: string): Promise<Snapshot> {
  const books = await listBooks()
  const next = books.map((b) => `${b.id}:${b.cover ?? ""}`).join("\n")
  if (next === coverSet) return { books, coverSet }
  const covers = new Map<string, Blob>()
  for (const book of books) {
    const blob = await coverOf(book)
    if (blob) covers.set(book.id, blob)
  }
  return { books, covers, coverSet: next }
}

function useLibrary(): Library {
  const [books, setBooks] = useState<LibraryBook[] | null>(null)
  const [covers, setCovers] = useState<ReadonlyMap<string, Blob>>(() => new Map())
  const coverSet = useRef("")
  const take = useCallback((next: Snapshot) => {
    coverSet.current = next.coverSet
    if (next.covers) setCovers(next.covers)
    setBooks(next.books)
  }, [])
  const refresh = useCallback(() => snapshot(coverSet.current).then(take), [take])
  useEffect(() => {
    snapshot("").then(take, () => setBooks([]))
  }, [take])
  const urls = useObjectUrls(covers)
  return { books, coverUrl: (book) => urls.get(book.id), refresh }
}

export function Home({ section }: { section: Section }) {
  const [reading] = useReadingSettings()
  useEffect(() => applyTheme(reading.theme), [reading.theme])
  const wide = useMediaQuery("(min-width: 821px)")
  const library = useLibrary()
  const [files] = useState(createFileInputController)
  const [confirm] = useState(() => createConfirm<{ title: string }>())

  const addFiles = (added: File[]) => {
    for (const file of added) {
      const work = importFile(file)
      toast.promise(work, {
        loading: `Adding ${file.name}…`,
        success: (book) => ({ title: `Added ${book.title}`, action: readAction(book) }),
        error: (error) => ({ title: `Couldn’t add ${file.name}`, description: describeError(error) }),
      })
      work.then(library.refresh, () => {})
    }
  }

  const change = async (book: LibraryBook, patch: Parameters<typeof patchBook>[1]) => {
    await patchBook(book.id, patch)
    await library.refresh()
  }

  const remove = async (book: LibraryBook) => {
    if (!(await confirm({ title: book.title }))) return
    await removeBook(book.id)
    await library.refresh()
    toast(`Removed ${book.title}`)
  }

  const actions: BookActions = {
    coverUrl: library.coverUrl,
    setWantToRead: (book, on) => void change(book, { wantToRead: on }),
    setFinished: (book, on) => void change(book, { finishedAt: on ? Date.now() : undefined }),
    remove: (book) => void remove(book),
  }

  return (
    <div className="home">
      <Tabs
        className="home-tabs"
        value={section}
        activation="manual"
        orientation={wide ? "vertical" : "horizontal"}
        onValueChange={(value) => {
          const next = SECTIONS.find((s) => s === value)
          if (next) navigate({ view: "library", section: next })
        }}
      >
        <nav className="side" aria-label="Library">
          <p className="side-brand">Marginalia</p>
          <TabsList className="side-list" aria-label="Sections">
            <SideTab value="home" icon={<House />} />
            <SideTab value="catalog" icon={<Compass />} />
            <span className="side-group" aria-hidden="true">
              Library
            </span>
            <SideTab value="all" icon={<LibraryBig />} />
            <SideTab value="want" icon={<BookMarked />} />
            <SideTab value="finished" icon={<CircleCheck />} />
          </TabsList>
        </nav>

        {SECTIONS.map((value) => (
          <TabsPanel key={value} value={value} className="home-main">
            {value === section && (
              <>
                <header className="home-head">
                  <h1 className="home-title">{TITLES[value]}</h1>
                  <FileInputTrigger controller={files} className="add-book">
                    <Plus aria-hidden="true" />
                    Add book
                  </FileInputTrigger>
                </header>
                {value === "catalog" ? <Catalog library={library} /> : <Shelf section={value} books={library.books} actions={actions} />}
              </>
            )}
          </TabsPanel>
        ))}
      </Tabs>

      <FileInput
        controller={files}
        multiple
        accept={[".epub", "application/epub+zip"]}
        value={NO_FILES}
        onValueChange={(_, details) => {
          addFiles(details.added)
          details.cancel()
        }}
        onReject={(rejected) => {
          for (const { file } of rejected) toast.error(`Couldn’t add ${file.name}`, { description: "Marginalia opens EPUB books. This file isn’t one." })
        }}
      >
        <FileInputDropzone target="document" className="drop">
          <span className="drop-card">
            <Upload aria-hidden="true" />
            Drop EPUB books to add them
          </span>
        </FileInputDropzone>
      </FileInput>

      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop className="dialog-backdrop" />
        <AlertDialogContent<{ title: string }> className="dialog" keepMounted>
          {(state) => (
            <>
              <AlertDialogTitle className="dialog-title">Remove {state.payload?.title ?? "this book"}?</AlertDialogTitle>
              <AlertDialogDescription className="dialog-text">The book, its board and your place in it are deleted from this device.</AlertDialogDescription>
              <div className="dialog-buttons">
                <AlertDialogClose className="key">Cancel</AlertDialogClose>
                <AlertDialogClose className="key key-danger" value="confirm" data-agent-confirm="Deletes the book, its board and its reading position from this device">
                  Delete book
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function SideTab({ value, icon }: { value: Section; icon: ReactNode }) {
  return (
    <TabsTab value={value} className="side-tab">
      <TabsTabIcon className="side-icon">{icon}</TabsTabIcon>
      {TITLES[value]}
    </TabsTab>
  )
}

type BookActions = {
  coverUrl: (book: LibraryBook) => string | undefined
  setWantToRead: (book: LibraryBook, on: boolean) => void
  setFinished: (book: LibraryBook, on: boolean) => void
  remove: (book: LibraryBook) => void
}

const EMPTY: Record<Exclude<Section, "catalog" | "home">, string> = {
  all: "Add an EPUB, or find a book in the Catalog.",
  want: "Choose Want to read from a book’s menu to keep it here.",
  finished: "Books you mark as finished show up here.",
}

function Shelf({ section, books, actions }: { section: Exclude<Section, "catalog">; books: LibraryBook[] | null; actions: BookActions }) {
  if (!books) return null
  if (section === "home") {
    const continuing = books.filter((b) => b.openedAt && !b.finishedAt).sort((a, b) => b.openedAt! - a.openedAt!)
    return (
      <>
        {continuing.length > 0 && (
          <section className="home-section" aria-labelledby="continue-heading">
            <h2 className="home-heading" id="continue-heading">
              Continue
            </h2>
            <ul className="continue-row">
              {continuing.map((book) => (
                <li key={book.id}>
                  <Button className="continue-card" render={<a href={readHref(book)} />} aria-label={`Continue ${book.title}`}>
                    <Cover title={book.title} author={book.author} src={actions.coverUrl(book)} size="thumb" />
                    <span className="continue-text">
                      <span className="continue-title">{book.title}</span>
                      <span className="continue-author">{book.author}</span>
                      <span className="continue-meta">Book · {statusOf(book)}</span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="home-section" aria-labelledby="library-heading">
          <h2 className="home-heading" id="library-heading">
            Library
          </h2>
          <Grid books={books} actions={actions} />
        </section>
      </>
    )
  }
  const shown =
    section === "want"
      ? books.filter((b) => b.wantToRead && !b.finishedAt)
      : section === "finished"
        ? books.filter((b) => b.finishedAt).sort((a, b) => b.finishedAt! - a.finishedAt!)
        : books
  return shown.length ? <Grid books={shown} actions={actions} /> : <p className="home-empty">{EMPTY[section]}</p>
}

function Grid({ books, actions }: { books: LibraryBook[]; actions: BookActions }) {
  return (
    <ul className="grid">
      {books.map((book) => (
        <li key={book.id} className="tile">
          <Button className="tile-open" render={<a href={readHref(book)} />} aria-label={`Open ${book.title}`}>
            <Cover title={book.title} author={book.author} src={actions.coverUrl(book)} />
          </Button>
          <div className="tile-row">
            <span className="tile-status" data-finished={book.finishedAt ? "" : undefined}>
              {statusOf(book)}
            </span>
            <BookMenu book={book} actions={actions} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function BookMenu({ book, actions }: { book: LibraryBook; actions: BookActions }) {
  return (
    <Menu
      onAction={(value) => {
        if (value === "finished") actions.setFinished(book, !book.finishedAt)
        if (value === "remove") actions.remove(book)
      }}
    >
      <MenuTrigger className="tile-more" aria-label={`Actions for ${book.title}`}>
        <Ellipsis aria-hidden="true" />
      </MenuTrigger>
      <MenuContent className="menu" align="end" sideOffset={6}>
        <MenuCheckboxItem value="want" className="menu-item" checked={Boolean(book.wantToRead)} onCheckedChange={(on) => actions.setWantToRead(book, on)}>
          Want to read
          <MenuItemIndicator className="menu-check" keepMounted>
            <Check aria-hidden="true" />
          </MenuItemIndicator>
        </MenuCheckboxItem>
        <MenuItem value="finished" className="menu-item">
          {book.finishedAt ? "Mark as unfinished" : "Mark as finished"}
        </MenuItem>
        {book.source !== "builtin" && (
          <>
            <MenuSeparator className="menu-rule" />
            <MenuItem value="remove" className="menu-item" data-danger="">
              Remove…
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

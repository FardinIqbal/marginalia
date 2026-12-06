import { Button } from "@ui-sdk/react/button"
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input"
import { toast } from "@ui-sdk/react/toast"
import { Search, X } from "lucide-react"
import { useEffect, useState } from "react"
import { addFromCatalog, searchCatalog, type CatalogEntry } from "./catalog"
import { Cover } from "./Cover"
import type { Library } from "./Home"
import { describeError } from "./importing"
import { navigate, routeHref } from "./route"

type Results = { query: string; entries: CatalogEntry[] } | { query: string; error: string }

export function Catalog({ library }: { library: Library }) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Results | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    const controller = new AbortController()
    const asked = query.trim()
    const timer = setTimeout(
      () =>
        searchCatalog(asked, controller.signal).then(
          (entries) => setResults({ query: asked, entries }),
          (error: unknown) => controller.signal.aborted || setResults({ query: asked, error: describeError(error) }),
        ),
      asked ? 350 : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, attempt])

  const owned = new Map((library.books ?? []).filter((b) => b.gutenbergId).map((b) => [b.gutenbergId!, b]))
  const settled = results?.query === query.trim()

  const add = async (entry: CatalogEntry) => {
    setAdding((set) => new Set(set).add(entry.gutenbergId))
    const work = addFromCatalog(entry)
    toast.promise(work, {
      loading: `Adding ${entry.title}…`,
      success: (book) => ({ title: `Added ${book.title}`, action: { label: "Read", onAction: () => navigate({ view: "read", bookId: book.id }) } }),
      error: (error) => ({ title: `Couldn’t add ${entry.title}`, description: describeError(error) }),
    })
    try {
      await work
      await library.refresh()
    } catch {
      // The toast already says why.
    } finally {
      setAdding((set) => {
        const next = new Set(set)
        next.delete(entry.gutenbergId)
        return next
      })
    }
  }

  return (
    <>
      <InputGroup className="search">
        <Search className="search-icon" aria-hidden="true" />
        <Input className="search-input" type="search" aria-label="Search Project Gutenberg" placeholder="Search Project Gutenberg" value={query} onValueChange={setQuery} />
        <InputClear className="search-clear" aria-label="Clear search">
          <X aria-hidden="true" />
        </InputClear>
      </InputGroup>

      <section className="home-section" aria-labelledby="catalog-heading" aria-busy={!settled || undefined}>
        <h2 className="home-heading" id="catalog-heading">
          {query.trim() ? `Results for “${query.trim()}”` : "Popular"}
        </h2>
        <p className="sr-only" role="status">
          {!settled ? "Searching" : results && "entries" in results ? `${results.entries.length} books` : ""}
        </p>
        {results && "error" in results ? (
          <div className="home-empty">
            <p>{results.error}</p>
            <Button className="key" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : results && !results.entries.length ? (
          <p className="home-empty">No books match “{results.query}”. Try a title or an author’s last name.</p>
        ) : (
          <ul className="grid" data-stale={!settled || undefined}>
            {results?.entries.map((entry) => {
              const book = owned.get(entry.gutenbergId)
              return (
                <li key={entry.gutenbergId} className="tile">
                  <span className="tile-cover">
                    <Cover title={entry.title} author={entry.author} src={entry.cover} />
                  </span>
                  <p className="tile-title">{entry.title}</p>
                  <div className="tile-row">
                    <span className="tile-status">{entry.author}</span>
                    {book ? (
                      <Button className="tile-add" data-owned="" render={<a href={routeHref({ view: "read", bookId: book.id })} />} aria-label={`Read ${entry.title}`}>
                        Read
                      </Button>
                    ) : (
                      <Button className="tile-add" aria-label={`Add ${entry.title}`} onClick={() => add(entry)} pendingAnnouncement="Adding">
                        {adding.has(entry.gutenbergId) ? "Adding…" : "Add"}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}

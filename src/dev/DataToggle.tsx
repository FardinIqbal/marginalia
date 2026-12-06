import { DATASETS, type Dataset } from "./fixtures"

const LABELS: Record<Dataset, string> = { demo: "Demo data", worst: "Worst case", empty: "Empty", one: "One", many: "150 cards" }

export function DataToggle({ current }: { current: Dataset }) {
  return (
    <nav className="dev-data-toggle" aria-label="Dev data set">
      {DATASETS.map((dataset) => (
        <a key={dataset} href={`${dataset === "demo" ? "?" : `?data=${dataset}`}${window.location.hash}`} aria-current={dataset === current ? "page" : undefined}>
          {LABELS[dataset]}
        </a>
      ))}
    </nav>
  )
}

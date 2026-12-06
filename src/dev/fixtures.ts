import { apply } from "../domain/apply"
import type { BlockId, BookText, Locator } from "../domain/book"
import { emptyBoard, type Board, type CardId, type Command, type EdgeId } from "../domain/model"

export const DATASETS = ["demo", "worst", "empty", "one", "many"] as const
export type Dataset = (typeof DATASETS)[number]

const whole = (text: BookText, id: string): Locator => text.locatorAt(id, 0, text.block(id)!.text.length)
const card = (text: BookText, span: Locator, x: number, y: number, extra: Partial<Extract<Command, { type: "addCard" }>["card"]> = {}): Command => ({
  type: "addCard",
  card: { quote: text.quoteOf(span), span, x, y, ...extra },
})

const worst = (text: BookText): Command[] => [
  card(text, whole(text, "p102"), 40, 40),
  card(text, whole(text, "p053"), 360, 40, { tag: "counterexample", author: "socrates" }),
  card(text, whole(text, "p042"), 680, 40),
  { type: "addCard", card: { quote: "Rulers can err, so obeying them can work against their interest; the two claims cannot both stand.", span: null, x: 40, y: 300, tag: "assumption" } },
  card(text, whole(text, "p048"), 360, 300, { tag: "refuted" }),
  { type: "connect", from: "c2", to: "c1", relation: "contradicts", author: "socrates", id: "e1" },
  { type: "connect", from: "c3", to: "c1", relation: "implies" },
  { type: "connect", from: "c4", to: "c5", relation: "supports" },
  { type: "group", ids: ["c4", "c5"], label: "Folder 128" },
  {
    type: "markTension",
    tension: {
      cardId: "c2" as CardId,
      targetId: "c1" as CardId,
      edgeId: "e1" as EdgeId,
      blockId: "p053" as BlockId,
      question:
        "If, as you say, justice is the interest of the stronger, and the rulers who are stronger sometimes mistake their own interest and command what harms them, while the subjects are bound by justice to obey every command, is it not then just for the subjects to do what is against the interest of the stronger, which is the very opposite of what you claim?",
    },
  },
]

const many = (text: BookText): Command[] =>
  Array.from({ length: 150 }, (_, i) =>
    card(text, whole(text, `p${String((i % 300) + 1).padStart(3, "0")}`), 40 + (i % 10) * 280, 40 + Math.floor(i / 10) * 200, {
      tag: (["claim", "assumption", "counterexample", "refuted"] as const)[i % 4],
    }),
  )

export function fixture(dataset: Exclude<Dataset, "demo">, text: BookText): Board {
  if (dataset === "empty") return emptyBoard
  if (dataset === "one") return [card(text, whole(text, "p020"), 120, 120)].reduce(apply, emptyBoard)
  return (dataset === "worst" ? worst : many)(text).reduce(apply, emptyBoard)
}

export function datasetFromUrl(): Dataset {
  if (!import.meta.env.DEV) return "demo"
  const wanted = new URLSearchParams(window.location.search).get("data")
  return (DATASETS as readonly string[]).includes(wanted ?? "") ? (wanted as Dataset) : "demo"
}

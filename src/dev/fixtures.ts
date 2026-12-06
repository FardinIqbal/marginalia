import { apply } from "../domain/apply"
import { emptyBoard, type Board, type CardId, type Command, type EdgeId, type PassageId, type Span } from "../domain/model"
import { passage, quoteOf } from "../domain/text"

export const DATASETS = ["demo", "worst", "empty", "one", "many"] as const
export type Dataset = (typeof DATASETS)[number]

const whole = (id: string): Span => ({ passageId: id as PassageId, start: 0, end: passage(id).text.length })
const card = (span: Span, x: number, y: number, extra: Partial<Extract<Command, { type: "addCard" }>["card"]> = {}): Command => ({
  type: "addCard",
  card: { quote: quoteOf(span), span, x, y, ...extra },
})

const worst: Command[] = [
  card(whole("p102"), 40, 40),
  card(whole("p053"), 360, 40, { tag: "counterexample", author: "socrates" }),
  card(whole("p042"), 680, 40),
  { type: "addCard", card: { quote: "Rulers can err, so obeying them can work against their interest; the two claims cannot both stand.", span: null, x: 40, y: 300, tag: "assumption" } },
  card(whole("p048"), 360, 300, { tag: "refuted" }),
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
      passageId: "p053" as PassageId,
      question:
        "If, as you say, justice is the interest of the stronger, and the rulers who are stronger sometimes mistake their own interest and command what harms them, while the subjects are bound by justice to obey every command, is it not then just for the subjects to do what is against the interest of the stronger, which is the very opposite of what you claim?",
    },
  },
]

const many: Command[] = Array.from({ length: 150 }, (_, i) =>
  card(whole(`p${String((i % 300) + 1).padStart(3, "0")}`), 40 + (i % 10) * 280, 40 + Math.floor(i / 10) * 200, {
    tag: (["claim", "assumption", "counterexample", "refuted"] as const)[i % 4],
  }),
)

export function fixture(dataset: Exclude<Dataset, "demo">): Board {
  if (dataset === "empty") return emptyBoard
  if (dataset === "one") return [card(whole("p020"), 120, 120)].reduce(apply, emptyBoard)
  return (dataset === "worst" ? worst : many).reduce(apply, emptyBoard)
}

export function datasetFromUrl(): Dataset {
  if (!import.meta.env.DEV) return "demo"
  const wanted = new URLSearchParams(window.location.search).get("data")
  return (DATASETS as readonly string[]).includes(wanted ?? "") ? (wanted as Dataset) : "demo"
}

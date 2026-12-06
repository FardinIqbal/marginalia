import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { useImperativeHandle, type Ref } from "react"
import type { Board as BoardValue, Card } from "../domain/model"
import { passage } from "../domain/text"
import { SURFACE_HEIGHT, SURFACE_WIDTH } from "./geometry"
import { argumentBoard, type BoardOptions } from "./primitive"

const parts = createParts(argumentBoard, {
  surface: "div",
  card: "div",
  port: "span",
  edge: "path",
  edgeLabel: "button",
  draftLine: "path",
  folder: "div",
  folderTab: "div",
})

export type BoardApi = ReturnType<typeof usePrimitive<typeof argumentBoard>>["api"]

export const TAG_LABELS = { claim: "Claim", assumption: "Assumption", counterexample: "Counterexample", refuted: "Refuted" } as const

export function sourceLine(card: Card) {
  if (!card.span) return "Unsourced"
  const p = passage(card.span.passageId)
  return `${p.speaker === "Narrator" ? "Narration" : p.speaker}, ${p.stephanus}`
}

export function cardName(board: BoardValue, id: string) {
  const card = board.cards[id]
  if (!card) return id
  const words = card.quote.split(/\s+/).slice(0, 8).join(" ")
  return `${TAG_LABELS[card.tag]} ${id}: ${words}${card.quote.split(/\s+/).length > 8 ? "…" : ""}`
}

type Props = Omit<BoardOptions, "value"> & {
  board: BoardValue
  apiRef: Ref<BoardApi>
} & Omit<PartProps<"div">, "defaultValue">

export function Board({ board, apiRef, defaultValue, onValueChange, relation, onCardMenu, onEdgeMenu, onCardFocus, ...props }: Props) {
  const handle = usePrimitive(argumentBoard, {
    defaultValue,
    onValueChange,
    relation,
    onCardMenu,
    onEdgeMenu,
    onCardFocus,
    describe: (id: string) => cardName(board, id),
  })
  useImperativeHandle(apiRef, () => handle.api, [handle])

  const edges = Object.values(board.edges)
  const children = (
    <div className="board-scroll">
      <parts.Surface className="board-surface">
        <svg className="ink" width={SURFACE_WIDTH} height={SURFACE_HEIGHT} aria-hidden="true">
          <defs>
            {(["supports", "contradicts", "implies"] as const).map((kind) => (
              <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" className={`arrowhead arrowhead-${kind}`} />
              </marker>
            ))}
          </defs>
          {edges.map((edge) => (
            <parts.Edge key={edge.id} value={edge.id} className="edge" />
          ))}
          <parts.DraftLine className="edge-draft" />
        </svg>

        {Object.values(board.groups).map((group) => (
          <parts.Folder key={group.id} value={group.id} className="folder">
            <parts.FolderTab value={group.id} className="folder-tab">
              {group.label}
            </parts.FolderTab>
          </parts.Folder>
        ))}

        {board.order.map((id) => {
          const card = board.cards[id]
          return (
            <parts.Card key={id} value={id} className="card" aria-label={`${cardName(board, id)} (${sourceLine(card)})`}>
              <span className="card-tab" data-tag={card.tag}>
                {TAG_LABELS[card.tag]}
              </span>
              <span className="card-id">{id}</span>
              <blockquote className="card-quote">{card.quote}</blockquote>
              <span className="card-meta">
                {sourceLine(card)}
                {card.author === "socrates" ? " · Socrates" : ""}
              </span>
              <parts.Port value={`${id}:in`} className="port port-in" />
              <parts.Port value={`${id}:out`} className="port port-out" />
            </parts.Card>
          )
        })}

        <div role="group" aria-label="Arrows" className="edge-labels">
          {edges.map((edge) => (
            <parts.EdgeLabel
              key={edge.id}
              value={edge.id}
              className="edge-label"
              aria-label={`${edge.relation}: ${cardName(board, edge.from)} to ${cardName(board, edge.to)}`}
            >
              {edge.relation}
            </parts.EdgeLabel>
          ))}
        </div>
      </parts.Surface>
    </div>
  )

  return usePart(handle, "root", {}, { ...props, children }, "div")
}

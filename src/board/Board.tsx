import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { useImperativeHandle, type Ref } from "react"
import type { Board as BoardValue } from "../domain/model"
import { SURFACE_HEIGHT, SURFACE_WIDTH } from "./geometry"
import { cardLabel, cardName, sourceLine, TAG_LABELS } from "./labels"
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

type Props = Omit<BoardOptions, "value"> & {
  board: BoardValue
  apiRef: Ref<BoardApi>
} & Omit<PartProps<"div">, "defaultValue">

export function Board({ board, text, apiRef, defaultValue, onValueChange, relation, onCardMenu, onEdgeMenu, onCardFocus, ...props }: Props) {
  const handle = usePrimitive(argumentBoard, {
    text,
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
              <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="13" markerHeight="13" orient="auto-start-reverse">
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
            <parts.Card key={id} value={id} className="card" data-card={id} aria-label={cardLabel(board, id, text)}>
              <span className="card-tab" data-tag={card.tag}>
                {TAG_LABELS[card.tag]}
              </span>
              <span className="card-id">{id}</span>
              <blockquote className="card-quote">{card.quote}</blockquote>
              <span className="card-meta">
                {sourceLine(card, text)}
                {card.author === "socrates" ? " · Socrates" : ""}
              </span>
              <parts.Port value={`${id}:left`} className="port port-left" />
              <parts.Port value={`${id}:right`} className="port port-right" />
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

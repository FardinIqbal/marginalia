type Brand<T, B extends string> = T & { readonly __brand: B }

export type CardId = Brand<string, "CardId">
export type EdgeId = Brand<string, "EdgeId">
export type GroupId = Brand<string, "GroupId">
export type PassageId = Brand<string, "PassageId">

export const TAGS = ["claim", "assumption", "counterexample", "refuted"] as const
export type Tag = (typeof TAGS)[number]

export const RELATIONS = ["supports", "contradicts", "implies"] as const
export type Relation = (typeof RELATIONS)[number]

export type Author = "reader" | "socrates"

export interface Span {
  passageId: PassageId
  start: number
  end: number
}

export interface Point {
  x: number
  y: number
}

export interface Card extends Point {
  id: CardId
  quote: string
  span: Span | null
  tag: Tag
  author: Author
  groupId: GroupId | null
}

export interface Edge {
  id: EdgeId
  from: CardId
  to: CardId
  relation: Relation
  author: Author
}

export interface Group {
  id: GroupId
  label: string
}

export interface Tension {
  cardId: CardId
  targetId: CardId
  edgeId: EdgeId
  passageId: PassageId
  question: string
}

export interface Board {
  cards: Record<string, Card>
  order: CardId[]
  edges: Record<string, Edge>
  groups: Record<string, Group>
  tension: Tension | null
  seq: number
}

export interface NewCard extends Point {
  id?: string
  quote: string
  span?: Span | null
  tag?: Tag
  author?: Author
}

export type Command =
  | { type: "addCard"; card: NewCard }
  | { type: "moveCards"; positions: Record<string, Point> }
  | { type: "tagCard"; id: string; tag: Tag }
  | { type: "removeCard"; id: string }
  | { type: "connect"; from: string; to: string; relation: Relation; author?: Author; id?: string }
  | { type: "relabelEdge"; id: string; relation: Relation }
  | { type: "removeEdge"; id: string }
  | { type: "group"; ids: string[]; label: string; id?: string }
  | { type: "ungroup"; id: string }
  | { type: "markTension"; tension: Tension }
  | { type: "clearTension" }
  | { type: "restore"; board: Board }

export const CARD_WIDTH = 240
export const CARD_HEIGHT = 160

export const emptyBoard: Board = {
  cards: {},
  order: [],
  edges: {},
  groups: {},
  tension: null,
  seq: 1,
}

export const nextTag = (tag: Tag): Tag => TAGS[(TAGS.indexOf(tag) + 1) % TAGS.length]

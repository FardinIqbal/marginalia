import {
  CARD_HEIGHT,
  CARD_WIDTH,
  RELATIONS,
  TAGS,
  type Board,
  type Card,
  type CardId,
  type Command,
  type Edge,
  type EdgeId,
  type GroupId,
  type Relation,
  type Tag,
} from "./model"

type Handlers = { [K in Command["type"]]: (board: Board, command: Extract<Command, { type: K }>) => Board }

const FILED_GAP = 28

const list = (ids: readonly string[]) => (ids.length ? ids.join(", ") : "none")

const card = (board: Board, id: string): Card => {
  const found = board.cards[id]
  if (!found) throw new Error(`No card "${id}". Cards: ${list(board.order)}.`)
  return found
}

const edge = (board: Board, id: string): Edge => {
  const found = board.edges[id]
  if (!found) throw new Error(`No arrow "${id}". Arrows: ${list(Object.keys(board.edges))}.`)
  return found
}

const tag = (value: string): Tag => {
  if (!(TAGS as readonly string[]).includes(value)) throw new Error(`No tag "${value}". Tags: ${TAGS.join(", ")}.`)
  return value as Tag
}

const relation = (value: string): Relation => {
  if (!(RELATIONS as readonly string[]).includes(value))
    throw new Error(`No relation "${value}". Relations: ${RELATIONS.join(", ")}.`)
  return value as Relation
}

const finite = (value: unknown, name: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number.`)
  return Math.round(value)
}

const freshId = (board: Board, prefix: string, wanted: string | undefined, taken: Record<string, unknown>) => {
  if (wanted !== undefined) {
    if (taken[wanted]) throw new Error(`The id "${wanted}" is already used.`)
    return { id: wanted, seq: board.seq }
  }
  let seq = board.seq
  while (taken[`${prefix}${seq}`]) seq += 1
  return { id: `${prefix}${seq}`, seq: seq + 1 }
}

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  const { [key]: _removed, ...rest } = record
  return rest
}

const dropEmptyGroups = (board: Board): Board => {
  const used = new Set(Object.values(board.cards).map((c) => c.groupId))
  const groups = Object.fromEntries(Object.entries(board.groups).filter(([id]) => used.has(id as GroupId)))
  return { ...board, groups }
}

const handlers: Handlers = {
  addCard(board, { card: input }) {
    if (typeof input?.quote !== "string" || !input.quote.trim()) throw new Error("A card needs a quote.")
    const { id, seq } = freshId(board, "c", input.id, board.cards)
    const next: Card = {
      id: id as CardId,
      quote: input.quote.trim(),
      span: input.span ?? null,
      x: finite(input.x, "x"),
      y: finite(input.y, "y"),
      tag: tag(input.tag ?? "claim"),
      author: input.author ?? "reader",
      groupId: null,
    }
    return { ...board, seq, cards: { ...board.cards, [id]: next }, order: [...board.order, next.id] }
  },

  moveCards(board, { positions }) {
    const cards = { ...board.cards }
    for (const [id, point] of Object.entries(positions)) {
      const current = card(board, id)
      const x = finite(point.x, "x")
      const y = finite(point.y, "y")
      if (current.x !== x || current.y !== y) cards[id] = { ...current, x, y }
    }
    return { ...board, cards }
  },

  tagCard(board, command) {
    const current = card(board, command.id)
    return { ...board, cards: { ...board.cards, [current.id]: { ...current, tag: tag(command.tag) } } }
  },

  removeCard(board, { id }) {
    card(board, id)
    const edges = Object.fromEntries(Object.entries(board.edges).filter(([, e]) => e.from !== id && e.to !== id))
    const tension = board.tension && (board.tension.cardId === id || board.tension.targetId === id) ? null : board.tension
    return dropEmptyGroups({
      ...board,
      cards: withoutKey(board.cards, id),
      order: board.order.filter((other) => other !== id),
      edges,
      tension,
    })
  },

  connect(board, command) {
    const from = card(board, command.from)
    const to = card(board, command.to)
    if (from.id === to.id) throw new Error("A card can't point at itself.")
    const kind = relation(command.relation)
    const existing = Object.values(board.edges).find((e) => e.from === from.id && e.to === to.id)
    if (existing) {
      if (existing.relation === kind) return board
      return { ...board, edges: { ...board.edges, [existing.id]: { ...existing, relation: kind } } }
    }
    const { id, seq } = freshId(board, "e", command.id, board.edges)
    const next: Edge = { id: id as EdgeId, from: from.id, to: to.id, relation: kind, author: command.author ?? "reader" }
    return { ...board, seq, edges: { ...board.edges, [id]: next } }
  },

  relabelEdge(board, command) {
    const current = edge(board, command.id)
    return { ...board, edges: { ...board.edges, [current.id]: { ...current, relation: relation(command.relation) } } }
  },

  removeEdge(board, { id }) {
    edge(board, id)
    const tension = board.tension?.edgeId === id ? null : board.tension
    return { ...board, edges: withoutKey(board.edges, id), tension }
  },

  group(board, command) {
    const members = [...new Set(command.ids)].map((id) => card(board, id))
    if (members.length < 2) throw new Error("A folder needs at least two cards.")
    const label = command.label?.trim() || "Folder"
    const { id, seq } = freshId(board, "g", command.id, board.groups)
    const cards = { ...board.cards }
    const columns = Math.ceil(Math.sqrt(members.length))
    const [anchor] = members
    members.forEach((member, index) => {
      cards[member.id] = {
        ...member,
        groupId: id as GroupId,
        x: anchor.x + (index % columns) * (CARD_WIDTH + FILED_GAP),
        y: anchor.y + Math.floor(index / columns) * (CARD_HEIGHT + FILED_GAP),
      }
    })
    return dropEmptyGroups({ ...board, seq, cards, groups: { ...board.groups, [id]: { id: id as GroupId, label } } })
  },

  ungroup(board, { id }) {
    if (!board.groups[id])
      throw new Error(`No folder "${id}". Folders: ${list(Object.keys(board.groups))}.`)
    const cards = Object.fromEntries(
      Object.entries(board.cards).map(([key, c]) => [key, c.groupId === id ? { ...c, groupId: null } : c]),
    )
    return { ...board, cards, groups: withoutKey(board.groups, id) }
  },

  markTension(board, { tension }) {
    card(board, tension.cardId)
    card(board, tension.targetId)
    edge(board, tension.edgeId)
    if (typeof tension.question !== "string" || !tension.question.trim()) throw new Error("A tension needs a question.")
    return { ...board, tension: { ...tension, question: tension.question.trim() } }
  },

  clearTension(board) {
    return board.tension ? { ...board, tension: null } : board
  },

  restore(_board, { board }) {
    return board
  },
}

export function apply(board: Board, command: Command): Board {
  const handler = handlers[command.type] as ((board: Board, command: Command) => Board) | undefined
  if (!handler) throw new Error(`Unknown command "${command.type}".`)
  return handler(board, command)
}

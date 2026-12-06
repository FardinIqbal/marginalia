import type { MoveDraft } from "@ui-sdk/core"
import { CARD_HEIGHT, CARD_WIDTH, type Board, type Point } from "../domain/model"

export const SURFACE_WIDTH = 2400
export const SURFACE_HEIGHT = 1600
export const FOLDER_PAD = 18
export const FOLDER_TAB = 26
export const TWIN_GAP = 16

export function placed(board: Board, moving: MoveDraft | null, id: string): Point {
  const card = board.cards[id]
  if (!card) return { x: 0, y: 0 }
  if (moving && moving.keys.includes(id)) return { x: card.x + moving.dx, y: card.y + moving.dy }
  return { x: card.x, y: card.y }
}

export type Side = "left" | "right"
export interface End extends Point {
  side: Side
}

const end = (p: Point, side: Side): End => ({ x: side === "right" ? p.x + CARD_WIDTH : p.x, y: p.y + CARD_HEIGHT / 2, side })
const flip = (side: Side): Side => (side === "right" ? "left" : "right")

export function link(from: Point, to: Point): [End, End] {
  if (to.x >= from.x + CARD_WIDTH) return [end(from, "right"), end(to, "left")]
  if (to.x + CARD_WIDTH <= from.x) return [end(from, "left"), end(to, "right")]
  return [end(from, "right"), end(to, "right")]
}

export function linkToPoint(from: Point, x: number, y: number): [End, End] {
  const side: Side = x >= from.x + CARD_WIDTH / 2 ? "right" : "left"
  return [end(from, side), { x, y, side: flip(side) }]
}

function controls(a: End, b: End): [Point, Point] {
  const reach = Math.max(60, Math.abs(b.x - a.x) / 2)
  const out = (e: End) => (e.side === "right" ? reach : -reach)
  return [
    { x: a.x + out(a), y: a.y },
    { x: b.x + out(b), y: b.y },
  ]
}

export function curve(a: End, b: End): string {
  const [c1, c2] = controls(a, b)
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`
}

export function midpoint(a: End, b: End): Point {
  const [c1, c2] = controls(a, b)
  return { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
}

export function edgeEnds(board: Board, moving: MoveDraft | null, edgeId: string): [End, End] | null {
  const edge = board.edges[edgeId]
  if (!edge || !board.cards[edge.from] || !board.cards[edge.to]) return null
  const ends = link(placed(board, moving, edge.from), placed(board, moving, edge.to))
  const twin = Object.values(board.edges).find((e) => e.from === edge.to && e.to === edge.from)
  if (!twin) return ends
  const shift = edge.id < twin.id ? -TWIN_GAP : TWIN_GAP
  return [{ ...ends[0], y: ends[0].y + shift }, { ...ends[1], y: ends[1].y + shift }]
}

export function folderBox(board: Board, moving: MoveDraft | null, groupId: string) {
  const members = board.order.filter((id) => board.cards[id].groupId === groupId)
  if (!members.length) return null
  const points = members.map((id) => placed(board, moving, id))
  const left = Math.min(...points.map((p) => p.x)) - FOLDER_PAD
  const top = Math.min(...points.map((p) => p.y)) - FOLDER_PAD - FOLDER_TAB
  const right = Math.max(...points.map((p) => p.x)) + CARD_WIDTH + FOLDER_PAD
  const bottom = Math.max(...points.map((p) => p.y)) + CARD_HEIGHT + FOLDER_PAD
  return { left, top, width: right - left, height: bottom - top, members }
}

export function freeSpot(board: Board, near: Point): Point {
  const taken = (p: Point) =>
    board.order.some((id) => {
      const c = board.cards[id]
      return Math.abs(c.x - p.x) < CARD_WIDTH + 16 && Math.abs(c.y - p.y) < CARD_HEIGHT + 16
    })
  const clamp = (p: Point): Point => ({
    x: Math.min(Math.max(24, p.x), SURFACE_WIDTH - CARD_WIDTH - 24),
    y: Math.min(Math.max(48, p.y), SURFACE_HEIGHT - CARD_HEIGHT - 24),
  })
  const steps = [
    [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, 1], [1, -1], [2, 0], [0, 2], [2, 1], [1, 2], [2, 2],
  ]
  if (!taken(clamp(near))) return clamp(near)
  for (let ring = 1; ring < 6; ring += 1) {
    for (const [dx, dy] of steps) {
      const candidate = clamp({ x: near.x + dx * ring * (CARD_WIDTH + 40), y: near.y + dy * ring * (CARD_HEIGHT + 40) })
      if (!taken(candidate)) return candidate
    }
  }
  return clamp(near)
}

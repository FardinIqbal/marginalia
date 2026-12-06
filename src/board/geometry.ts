import type { MoveDraft } from "@ui-sdk/core"
import { CARD_HEIGHT, CARD_WIDTH, type Board, type Point } from "../domain/model"

export const SURFACE_WIDTH = 2400
export const SURFACE_HEIGHT = 1600
export const FOLDER_PAD = 18
export const FOLDER_TAB = 26

export function placed(board: Board, moving: MoveDraft | null, id: string): Point {
  const card = board.cards[id]
  if (!card) return { x: 0, y: 0 }
  if (moving && moving.keys.includes(id)) return { x: card.x + moving.dx, y: card.y + moving.dy }
  return { x: card.x, y: card.y }
}

export const outPort = (p: Point): Point => ({ x: p.x + CARD_WIDTH, y: p.y + CARD_HEIGHT / 2 })
export const inPort = (p: Point): Point => ({ x: p.x, y: p.y + CARD_HEIGHT / 2 })

export function curve(a: Point, b: Point): string {
  const reach = Math.max(60, Math.abs(b.x - a.x) / 2)
  return `M ${a.x} ${a.y} C ${a.x + reach} ${a.y}, ${b.x - reach} ${b.y}, ${b.x} ${b.y}`
}

export function midpoint(a: Point, b: Point): Point {
  const reach = Math.max(60, Math.abs(b.x - a.x) / 2)
  const c1 = { x: a.x + reach, y: a.y }
  const c2 = { x: b.x - reach, y: b.y }
  return { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
}

export function edgeEnds(board: Board, moving: MoveDraft | null, edgeId: string): [Point, Point] | null {
  const edge = board.edges[edgeId]
  if (!edge || !board.cards[edge.from] || !board.cards[edge.to]) return null
  return [outPort(placed(board, moving, edge.from)), inPort(placed(board, moving, edge.to))]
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

import { createUndoStack } from "@ui-sdk/core"
import { useCallback, useReducer, useRef, useState, type RefObject } from "react"
import type { Board } from "../domain/model"
import type { BoardApi } from "./Board"
import type { BoardChangeDetails as Details } from "./primitive"

export function useHistory(initial: Board, api: RefObject<BoardApi | null>) {
  const [board, setBoard] = useState(initial)
  const [stack] = useState(() => createUndoStack(initial, { groupDelay: 10 * 60_000 }))
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const agentGroup = useRef<string | null>(null)
  const runs = useRef(0)

  const onValueChange = useCallback(
    (next: Board, details: Details) => {
      setBoard(next)
      if (details.reason === "undo" || details.reason === "redo") return
      const group = agentGroup.current && details.source === "agent" ? agentGroup.current : undefined
      stack.record(next, group ? { group } : undefined)
      bump()
    },
    [stack],
  )

  const asAgentRun = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      runs.current += 1
      agentGroup.current = `agent-run-${runs.current}`
      stack.seal()
      try {
        return await work()
      } finally {
        agentGroup.current = null
        stack.seal()
        bump()
      }
    },
    [stack],
  )

  const step = useCallback(
    (direction: "undo" | "redo") => {
      const snapshot = direction === "undo" ? stack.undo() : stack.redo()
      if (snapshot === undefined) return false
      api.current?.restore(snapshot as Board, direction)
      bump()
      return true
    },
    [api, stack],
  )

  return {
    board,
    onValueChange,
    asAgentRun,
    undo: () => step("undo"),
    redo: () => step("redo"),
    canUndo: stack.canUndo(),
    canRedo: stack.canRedo(),
  }
}

import { render } from "@testing-library/react"
import { useRef } from "react"
import { Board, type BoardApi } from "../board/Board"
import { useHistory } from "../board/useHistory"
import { apply } from "../domain/apply"
import { emptyBoard, type Board as BoardValue, type Command } from "../domain/model"

export const boardOf = (...commands: Command[]): BoardValue => commands.reduce(apply, emptyBoard)

type Handle = ReturnType<typeof useHistory> & { api: () => BoardApi | null }

export function renderBoard(initial: BoardValue) {
  const handle = {} as Handle
  function Harness() {
    const api = useRef<BoardApi>(null)
    const history = useHistory(initial, api)
    Object.assign(handle, history, { api: () => api.current })
    return <Board aria-label="Argument board" apiRef={api} board={history.board} defaultValue={initial} onValueChange={history.onValueChange} />
  }
  const view = render(<Harness />)
  return { ...view, handle }
}

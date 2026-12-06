import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip"
import type { ReactElement } from "react"

type Props = { label: string; shortcut?: string; children: ReactElement }

export function Hint({ label, shortcut, children }: Props) {
  return (
    <Tooltip delay={500} shortcut={shortcut}>
      <TooltipTrigger render={children} />
      <TooltipContent className="hint" sideOffset={8}>
        {label}
        {shortcut && <TooltipShortcut className="hint-keys" />}
      </TooltipContent>
    </Tooltip>
  )
}

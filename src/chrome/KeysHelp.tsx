import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import { ToolbarButton } from "@ui-sdk/react/toolbar"
import { Keyboard } from "lucide-react"
import { Hint } from "./Hint"

const KEYS = [
  ["Arrows", "Next card on the desk"],
  ["Alt + Arrows", "Slide the card"],
  ["] / [", "Follow an arrow forward or back"],
  ["C", "Draw an arrow, then Arrows and Enter"],
  ["T", "Change the tag"],
  ["Space", "Add to the selection"],
  ["Enter", "Card menu"],
  ["Delete", "Remove"],
] as const

export function KeysHelp() {
  return (
    <Popover>
      <Hint label="Keys on a card">
        <PopoverTrigger render={<ToolbarButton className="pill-btn" aria-label="Keys on a card" />}>
          <Keyboard aria-hidden="true" />
        </PopoverTrigger>
      </Hint>
      <PopoverContent className="keys" side="bottom" align="end" sideOffset={10} collisionPadding={16}>
        <PopoverTitle className="contents-title">Keys on a card</PopoverTitle>
        <dl className="keys-list">
          {KEYS.map(([key, action]) => (
            <div key={key} className="keys-row">
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  )
}

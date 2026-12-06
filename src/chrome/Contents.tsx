import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import { ToolbarButton } from "@ui-sdk/react/toolbar"
import { List } from "lucide-react"
import { useState } from "react"
import type { Section } from "../domain/book"
import { Hint } from "./Hint"

type Props = { sections: Section[]; current?: string; onPick: (index: number) => void }

export function Contents({ sections, current, onPick }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label="Contents">
        <PopoverTrigger render={<ToolbarButton className="pill-btn" aria-label="Contents" />}>
          <List aria-hidden="true" />
        </PopoverTrigger>
      </Hint>
      <PopoverContent className="contents" side="bottom" align="start" sideOffset={10} collisionPadding={16}>
        <PopoverTitle className="contents-title">Contents</PopoverTitle>
        <ol className="contents-list">
          {sections.map((section, index) => (
            <li key={section.id}>
              <button
                type="button"
                className="contents-item"
                aria-current={section.id === current ? "location" : undefined}
                onClick={() => {
                  onPick(index)
                  setOpen(false)
                }}
              >
                {section.title}
              </button>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  )
}

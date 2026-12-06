import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuTrigger } from "@ui-sdk/react/menu"
import { ToolbarButton } from "@ui-sdk/react/toolbar"
import { Download } from "lucide-react"
import { Hint } from "../chrome/Hint"
import type { BookText } from "../domain/book"
import type { Board } from "../domain/model"
import { download, exportFile, type ExportFormat } from "./export"

type Props = { text: BookText; board: Board }

export function ExportMenu({ text, board }: Props) {
  const empty = board.order.length === 0
  return (
    <Menu onAction={(format) => download(exportFile(format as ExportFormat, text, board))}>
      <Hint label={empty ? "Make a card to export" : "Export cards"}>
        <MenuTrigger render={<ToolbarButton className="pill-btn" aria-label="Export" />} disabled={empty} focusableWhenDisabled>
          <Download aria-hidden="true" />
        </MenuTrigger>
      </Hint>
      <MenuContent className="export-menu" align="start" sideOffset={8} collisionPadding={16}>
        <MenuGroup>
          <MenuGroupLabel className="export-label">Export cards</MenuGroupLabel>
          <MenuItem value="markdown" label="Markdown" className="export-item">
            Markdown
            <span className="export-ext" aria-hidden="true">.md</span>
          </MenuItem>
          <MenuItem value="annotations" label="Web Annotation" className="export-item">
            Web Annotation
            <span className="export-ext" aria-hidden="true">.jsonld</span>
          </MenuItem>
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

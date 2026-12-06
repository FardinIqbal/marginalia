import { Field, FieldLabel } from "@ui-sdk/react/field"
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "@ui-sdk/react/number-input"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { FONTS, LAYOUTS, LEADINGS, MEASURES, SIZE, THEMES, type ReadingSettings } from "./settings"

type Props = {
  settings: ReadingSettings
  onChange: (patch: Partial<ReadingSettings>) => void
}

export function SettingsPanel({ settings, onChange }: Props) {
  return (
    <Popover>
      <PopoverTrigger className="pill-btn read-trigger" aria-label="Reading settings">
        <span aria-hidden="true" className="read-aa">
          <small>A</small>A
        </span>
      </PopoverTrigger>
      <PopoverContent className="read-panel" side="bottom" align="end" sideOffset={8} collisionPadding={16}>
        <PopoverTitle className="read-title">Reading settings</PopoverTitle>
        <Choice label="Font" options={FONTS} value={settings.font} onChange={(font) => onChange({ font })} faces />
        <Field className="read-row">
          <FieldLabel className="read-label">Size</FieldLabel>
          <NumberInput
            className="read-size"
            value={settings.size}
            min={SIZE.min}
            max={SIZE.max}
            step={1}
            smallStep={1}
            onValueChange={(size) => size !== null && Number.isInteger(size) && onChange({ size })}
          >
            <NumberInputGroup className="read-size-group">
              <NumberInputDecrement className="key read-step read-step-down" aria-label="Smaller text">
                <span aria-hidden="true">A−</span>
              </NumberInputDecrement>
              <span className="read-size-value">
                <NumberInputControl className="read-size-input" />
                <span aria-hidden="true">px</span>
              </span>
              <NumberInputIncrement className="key read-step read-step-up" aria-label="Larger text">
                <span aria-hidden="true">A+</span>
              </NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
        </Field>
        <Choice label="Line spacing" options={LEADINGS} value={settings.leading} onChange={(leading) => onChange({ leading })} />
        <Choice label="Line length" options={MEASURES} value={settings.measure} onChange={(measure) => onChange({ measure })} />
        <Field className="read-row read-row-inline">
          <FieldLabel className="read-label">Justify</FieldLabel>
          <Switch className="read-switch" checked={settings.justify} onCheckedChange={(justify) => onChange({ justify })}>
            <SwitchThumb className="read-thumb" />
          </Switch>
        </Field>
        <Choice label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => onChange({ theme })} />
        <Choice label="Layout" options={LAYOUTS} value={settings.layout} onChange={(layout) => onChange({ layout })} />
      </PopoverContent>
    </Popover>
  )
}

type ChoiceProps<K extends string> = {
  label: string
  options: Record<K, { label: string; css?: string }>
  value: K
  onChange: (value: K) => void
  faces?: boolean
}

function Choice<K extends string>({ label, options, value, onChange, faces = false }: ChoiceProps<K>) {
  const keys = Object.keys(options) as K[]
  return (
    <Field className="read-row">
      <FieldLabel className="read-label">{label}</FieldLabel>
      <SegmentedControl className="read-choice" data-faces={faces || undefined} value={value} onValueChange={(next) => next !== null && onChange(next as K)}>
        <SegmentedControlIndicator className="read-indicator" />
        {keys.map((key) => (
          <SegmentedControlItem key={key} value={key} className="read-option" style={faces ? { fontFamily: options[key].css } : undefined}>
            {options[key].label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </Field>
  )
}

import { modeLabels } from './sessionDisplay'

export default function ModePicker({ modes, selected, onChange }) {
  return (
    <fieldset className="session-modes">
      <legend>Communication modes</legend>
      <div>
        {modes.map((mode) => (
          <label key={mode}>
            <input
              type="checkbox"
              checked={selected.includes(mode)}
              onChange={(event) => onChange(event.target.checked
                ? [...selected, mode]
                : selected.filter((value) => value !== mode))}
            />
            {modeLabels[mode]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

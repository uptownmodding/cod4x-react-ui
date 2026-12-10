# Compose HUDs and menu controls

Use the small layout components to place elements and the widgets to avoid wiring common HUD patterns by hand. Each visible primitive still consumes a native slot. The default HUD budget is four, and you can increase it to eight when there is room alongside the rest of your mod's HUD.

## Build a four-slot status card

```jsx
import {Panel, ProgressBar, Stat, useGameData} from '@uptown/cod4-react';

export default function StatusCard() {
  const {alive, total} = useGameData('round_info', {alive: 0, total: 1});
  return (
    <Panel slot={0} width={188} height={48} anchor="top-right" x={-24} y={24}>
      <Stat slot={1} label="Jumpers" value={alive + ' / ' + total} />
      <ProgressBar
        trackSlot={2}
        fillSlot={3}
        y={24}
        width={168}
        value={alive}
        max={Math.max(1, total)}
        animate={{resizeMs: 180}}
      />
    </Panel>
  );
}
```

The panel, stat, progress track, and progress fill each take one slot. Set `accentSlot` if you want a colored strip and have a spare slot. Layout is calculated from fixed offsets, so choose the spacing with the native screen coordinates in mind.

## Layout and HUD components

| Component | Slot cost | How to use it |
| --- | --- | --- |
| `Group` | 0 | Share an offset, screen anchor, or opacity among children. |
| `Row` | 0 | Space children horizontally using `step`. |
| `Column` | 0 | Space children vertically using `step`. |
| `Grid` | 0 | Lay out children in a fixed grid using `columns`, `stepX`, and `stepY`. |
| `Text` | 1 | Draw a string or number. |
| `Image` | 1 on the HUD | Draw a built material or import a local image/GIF with JSX `src`. |
| `Rect` | 1 | Draw a tinted rectangle. |
| `Panel` | 1–2 plus children | Draw a background and inset its contents. Add `accentSlot` for a left strip. |
| `Badge` | 2 | Draw a short label over a colored rectangle with `slot` and `textSlot`. |
| `Divider` | 1 | Draw a horizontal or vertical line using `length` and `thickness`. |
| `Stat` | 1 | Format a label and value in one text element. |
| `ProgressBar` | 2 | Display a clamped value using `trackSlot`, `fillSlot`, and `max`. |
| `Timer` | 1 | Format supplied `seconds` as minutes and seconds. |
| `Countdown` | 1 | Update a timer from `endsAt`, a Unix timestamp in milliseconds. |
| `HudList` | 1 per item | Draw text rows in consecutive slots starting at `startSlot`. |
| `Toast` | 1 while visible | Fade in a message, then hide it after `durationMs`. Change `id` to show a repeated message again. |

For a real round clock, send the deadline from the server. A countdown based on wall-clock time continues independently of the in-game pause state, so update the deadline when your game rules pause or resume.

## Native menu controls

Each control writes to an existing native menu slot. For generated menus, declare rows in `cod4-react.json` and pass the supplied `menu.<id>` slots to the controls. Use a `button` row for every clickable slot and a `text` row for display-only values. A disabled control shows its label and leaves its action inactive.

| Component | Rows | What it does |
| --- | --- | --- |
| `MenuValue` | 1 | Bind a label and an optional action directly to a slot. |
| `MenuText` | 1 | Display a string or numeric value. |
| `MenuButton` | 1 | Display a label and call `onPress` with the player's action. |
| `MenuToggle` | 1 | Display On/Off and pass the next boolean to `onChange`. |
| `MenuSelect` | 1 | Cycle through its `options` when clicked. |
| `MenuStepper` | 3 | Adjust a number between `min` and `max`. Uses decrease, value, and increase slots. |
| `MenuTabs` | 1 per tab | Mark the active tab and dispatch an ID when another tab is clicked. |
| `MenuPager` | 3 | Show Previous, page status, and Next. Disables actions at the ends. |
| `MenuList` | 1 per item | Show a list of choices in consecutive button slots. |

```jsx
import {MenuText, MenuToggle, useStore} from '@uptown/cod4-react';

export const initialState = {ready: false};

export default function ReadyMenu({store, menu}) {
  const ready = useStore(store, state => state.ready);
  return (
    <>
      <MenuText slot={menu.status} value={ready ? 'Ready' : 'Waiting'} />
      <MenuToggle slot={menu.ready} label="Ready" checked={ready}
        onChange={value => store.set({ready: value})} />
    </>
  );
}
```

The menu config for this example has a text row named `status` and a button row named `ready`. The controls are controlled components. They report the next value to your handler, and your state or game event determines the new display.

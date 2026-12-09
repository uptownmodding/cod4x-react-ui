# Build a Round Desk

This walkthrough gives you a small HUD, a clickable popup, and a round indicator driven by your mod. The three pieces share the same React store. You can start with the HUD, link the popup when you're ready, then connect a real gameplay event.

Start with the [working starter project](getting-started.md). Keep its `gamePath` and `welcome` scene. Replace the `menu` block in `cod4-react.json` with this one.

```json
{
  "title": "Round Desk",
  "items": [
    {"id": "status", "type": "text", "label": "Round 1 / 0 signals"},
    {"id": "signal", "type": "button", "label": "Send signal"},
    {"id": "clear", "type": "button", "label": "Clear signals"}
  ]
}
```

The row IDs become `menu.status`, `menu.signal`, and `menu.clear` in the React component. The labels keep the shell readable while the first frame arrives. `MenuValue` supplies the live label and the button handler.

## Draw the HUD and connect the menu

Save this as `Scene.jsx`.

```jsx
import {Group, MenuValue, Rect, Text, useStore} from '@uptown/cod4-react';

export const initialState = {round: 1, signals: 0};

export function onGameEvent(event, store) {
  if (event.name !== 'round') return;
  const round = Number(event.value);
  if (!Number.isInteger(round) || round < 1) return;
  store.set({round, signals: 0});
}

export default function RoundDesk({store, menu}) {
  const {round, signals} = useStore(store);
  const status = 'Round ' + round + ' / ' + signals + ' signals';

  return (
    <>
      <Group x={24} y={24}>
        <Rect slot={0} width={208} height={34} color={[0.035, 0.06, 0.09]} alpha={0.9} />
        <Rect slot={1} width={3} height={34} color={[0.22, 0.68, 0.94]} sort={1} />
        <Text
          slot={2}
          x={12}
          y={8}
          sort={2}
          scale={1.6}
          from={{x: 4, alpha: 0}}
          animate={{moveMs: 220, fadeMs: 180}}
        >
          {status}
        </Text>
      </Group>
      <MenuValue slot={menu.status} value={status} />
      <MenuValue
        slot={menu.signal}
        value="Send signal"
        onAction={() => store.set(state => ({...state, signals: state.signals + 1}))}
      />
      <MenuValue
        slot={menu.clear}
        value="Clear signals"
        onAction={() => store.set(state => ({...state, signals: 0}))}
      />
    </>
  );
}
```

The HUD consumes three slots and the menu consumes three. The HUD and menu have separate slot budgets, so the same numeric index can exist in both. The `Group` adds an offset to every HUD element inside it. Higher `sort` values draw the blue accent and text over the panel. The text slides and fades in on entry.

If the watcher was already running while you changed the JSON, restart it so it reads the new row lookup.

## Link and open the popup

```sh
npx cod4-react build-menu
```

Stage the generated `ui_mp` and `hype` paths in your mod sources. Include `generated/react_ui_welcome.csv` in your fastfile inputs. The [staging guide](menus-and-assets.md#put-the-output-into-your-mod) maps each generated file to its destination.

In the existing map initialization hook, precache the menu.

```c
hype\ui\react_ui_welcome::init();
```

In a player action that should open the popup, call the generated function with that player as `self`.

```c
self hype\ui\react_ui_welcome::open();
```

Run your mod build, launch a map with `+set react_ui_scene welcome`, and open the popup. Click **Send signal** twice. You should see **Round 1 / 2 signals** in the popup and again in the HUD after closing it. **Clear signals** resets the counter. The popup uses native menu input, so it closes on Escape.

Now edit `value="Send signal"` in JSX and save. Reopen the popup to see the updated label. The count stays where it was across a successful code reload. Changing the popup's layout or fallback labels in JSON requires a menu build and fastfile link.

## Connect the real round number

Call the following from your mod's round-start hook after the round number is available. Here `roundNumber` is the integer from your game mode.

```c
uptownReactEmit( "welcome", "round", "" + roundNumber );
```

The event reaches `onGameEvent` in `Scene.jsx`. Every player attached to the scene sees the new round and reset signal count. To try it before wiring the real hook, emit `"3"` from an existing development action while the watcher and map are running. A later map keeps the Node store alive while the watcher stays up, so use a round or map event to reset state when your game rules call for it.

For a permissioned popup, check access before opening the shell and before applying any gameplay action requested by its buttons. The React callback receives the originating player slot. The game server should resolve and authorize that player at action time.

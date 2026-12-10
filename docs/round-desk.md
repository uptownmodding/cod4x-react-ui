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

Save this as `Scene.tsx`, or `Scene.jsx` for the JavaScript starter.

```jsx
import {defineScene, MenuButton, MenuText, Panel, Text, useGameEvent, useStore} from '@uptown/cod4-react';

export default defineScene({
  initialState: {round: 1, signals: 0},
  menu: ['status', 'signal', 'clear'],
}, function RoundDesk({store, menu}) {
  const {round, signals} = useStore(store);
  const status = 'Round ' + round + ' / ' + signals + ' signals';

  useGameEvent('round', event => {
    const next = event.data?.number;
    if (typeof next === 'number' && Number.isInteger(next) && next > 0) store.set({round: next, signals: 0});
  });

  return (
    <>
      <Panel slot={0} accentSlot={1} width={208} height={34} x={24} y={24}>
        <Text
          slot={2}
          x={4}
          sort={2}
          scale={1.6}
          from={{x: 4, alpha: 0}}
          animate={{moveMs: 220, fadeMs: 180}}
        >
          {status}
        </Text>
      </Panel>
      <MenuText slot={menu.status} value={status} />
      <MenuButton
        slot={menu.signal}
        label="Send signal"
        onPress={() => store.set(state => ({...state, signals: state.signals + 1}))}
      />
      <MenuButton
        slot={menu.clear}
        label="Clear signals"
        onPress={() => store.set(state => ({...state, signals: 0}))}
      />
    </>
  );
});
```

The HUD consumes three slots and the menu consumes three. The HUD and menu have separate slot budgets, so the same numeric index can exist in both. `Panel` draws a background and accent strip, then insets the text. The text slides and fades in on entry.

If the watcher was already running while you changed the JSON, restart it so it reads the new row lookup.

## Link and open the popup

Choose an existing player action that should open the popup. In this example it is `OpenRoundDesk` in `maps/mp/gametypes/ui_actions.gsc`. Use your mod's actual source paths.

```sh
npx cod4-react build-menu --mod-source ../my-mod/src --manifest ../my-mod/zone_source/mod.csv --open-hook "maps/mp/gametypes/ui_actions.gsc#OpenRoundDesk"
```

The installer adds the GSC calls and fastfile inputs. You can use the [manual staging guide](menus-and-assets.md#put-the-output-into-your-mod) when your build has a different layout.

Run your mod build, launch a map with `+set react_ui_scene welcome`, and open the popup. Click **Send signal** twice. You should see **Round 1 / 2 signals** in the popup and again in the HUD after closing it. **Clear signals** resets the counter. The popup uses native menu input, so it closes on Escape.

Now edit `label="Send signal"` in JSX and save. Reopen the popup to see the updated label. The count stays where it was across a successful code reload. Changing the popup's layout or fallback labels in JSON requires a menu build and fastfile link.

## Connect the real round number

Add this inside the config's `gsc` block, using the function and variable that your mod uses at round start.

```json
{
  "events": [
    {
      "name": "round",
      "hook": "maps/mp/gametypes/my_mode.gsc#StartRound",
      "fields": {"number": "level.roundNumber"}
    }
  ]
}
```

Run the same menu install command and rebuild the mod. The installer writes the typed emitter after the round function's normal work. The event reaches `useGameEvent` in the scene, and every attached player sees the new round and reset signal count. A later map keeps the Node store alive while the watcher stays up. Use a round or map event to reset state when your game rules call for it. [Game event guide](game-events.md)

For a permissioned popup, check access before opening the shell and before applying any gameplay action requested by its buttons. The React callback receives the originating player slot. The game server should resolve and authorize that player at action time.

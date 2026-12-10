# Drive React from game events

React can read game events directly in the component that needs them. Start with the built-in lifecycle events, then add an event at an existing game hook when you need mode-specific data such as a round number or timer.

## Read an event in a component

```jsx
import {Stat, Text, useGameData, useGameValue} from '@uptown/cod4-react';

export default function LiveHud() {
  const map = useGameValue('map_start', 'Loading map');
  const round = useGameData('round_info', {round: 1, players: 0});

  return (
    <>
      <Text slot={0} x={24} y={24}>{map}</Text>
      <Stat slot={1} x={24} y={48} label={'Round ' + round.round} value={round.players + ' active'} />
    </>
  );
}
```

The hooks read the latest event already received by this watcher. A JSX reload can rebuild the screen without waiting for the game to resend its current round. The fallback appears until that event arrives. Scene data is shared with every attached player, so include a player filter when a component tracks a specific player's events.

| Hook | What it gives you |
| --- | --- |
| `useGameValue(name, fallback?, filter?)` | The latest string from a simple event. |
| `useGameData(name, fallback?, filter?)` | The latest named fields from a typed event. |
| `useLatestGameEvent(name, filter?)` | The complete event, including its scene and originating player slot. |
| `useGameEvent(name, handler, filter?)` | Runs a callback for each new matching event. Use `"*"` to observe all names. |

`{playerSlot: 7}` matches slot 7 exactly. `{playerSlot: -1}` matches scene-wide events. Leaving the filter out includes both scopes. A slot is a transient connection index, so resolve the actual player in the game before applying an action that needs authorization.

Use `useGameEvent` for one-time behavior such as clearing a panel or triggering a toast. The watcher caches recent event values independently of the hook. A new subscription receives future events. For a value from earlier in the match, use a read hook or a game event that sends the current state again.

## Events supplied by the native overlay

| Event | Player scope | When it arrives |
| --- | --- | --- |
| `map_start` | `-1` | The native scene accepts its first frame for a map. Its string value is the map name. |
| `player_attach` | The player's slot | The player first receives a complete scene frame. |
| `player_detach` | The player's slot | A previously attached scene is cleared for that player, including explicit detach and disconnect. |

Use `map_start` to reset state that should be per map. The React store can outlive the map when the watcher stays running. A watcher starts at the end of the event file, so it receives the new events written after startup.

## Generate a mode-specific event

If your GSC already has a function that updates the round and alive count, add an event declaration to the `gsc` block of `cod4-react.json`.

```json
{
  "events": [
    {
      "name": "round_info",
      "hook": "maps/mp/gametypes/my_mode.gsc#StartRound",
      "phase": "exit",
      "scope": "scene",
      "fields": {
        "round": "level.round",
        "players": "level.alivePlayers"
      }
    }
  ]
}
```

Run `build-menu --mod-source` to have the installer write the emitter into the named function. Pick field expressions that already exist in your mod. They can be local variables or dotted GSC variable paths. The default `exit` hook runs at the closing brace after the function's ordinary work. Choose `entry` for data available at the start, such as arguments. An explicit early return bypasses an exit hook. Use `"scope": "player"` in a player hook where `self` is the originating player. [Menu installation walkthrough](menus-and-assets.md#install-the-generated-gsc-automatically)

## Send events directly from GSC

For existing integration code, use the simple emitter for a string and the typed emitter for named fields.

```c
uptownReactEmit( "welcome", "phase", "warmup" );
uptownReactEmitData( "welcome", "round_info", -1,
    "round", level.round,
    "players", level.alivePlayers,
    "origin", ( 1, 2.5, 3 ) );
```

A typed event has up to eight unique field names. A string arrives as a JavaScript string, an integer or float as a number, a vector as a three-element array, and undefined as `null`. Boolean values from GSC arrive as integers. Field strings can include punctuation, up to 96 bytes. HUD and native menu text still follow the [display limits](api.md#native-script-api).

Legacy `onGameEvent(event, store)` exports still receive events. For typed events, read `event.data`. Simple events continue to use `event.value`. One scene's event file is processed in order, including asynchronous handlers. Keep handlers short so later game events and clicks can be processed promptly.

For a custom Node host, `createGameEvents()` provides subscriptions and latest-value lookup. Pass it to `watchHud({events, ...})` or supply it to a programmatic tree with `GameEventsProvider`.

Use `defineEvents` to validate each incoming field and infer the event's data type in JSX and TSX. [Typed events example](typescript.md#infer-the-store-menu-ids-and-events)

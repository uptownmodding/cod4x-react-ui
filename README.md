# CoD4 React

Write reusable React HUDs and menu logic for CoD4x dedicated servers. The native C renderer allocates HUD elements, applies animation and updates menu dvars. Players use the stock client. React runs in a Node process on the server host.

## Install the native server overlay

The overlay targets the [CoD4x source revision used for testing](https://github.com/callofduty4x/CoD4x_Server/tree/ddd65fce1a1093017bad2dbb6840d75d11c0d56f). The Git checkout and npm tarball both include the native source and patch.

```sh
git clone https://github.com/uptownmodding/cod4x-react-ui.git
python cod4x-react-ui/install-react-ui.py /path/to/cod4x-server
```

Build the patched dedicated server with its usual toolchain. The overlay registers its script API, runs before server snapshots, and clears its state through the engine's map and disconnect hooks.

## Use it in a mod

Install the React runtime in your server-side UI project using Node 22.12 or newer.

```sh
npm install react@~19.2 github:uptownmodding/cod4x-react-ui#v0.1.0
```

During map initialization, define each scene and attach it to players through the server’s script API.

```c
// From map initialization. Extra shader names must be shipped in the fastfile.
uptownReactScene( "staff", 4, 8, "" );

// From the mod's player lifecycle. Detach when they no longer need the scene.
player uptownReactAttach( "staff" );
```

Create each named scene once per map. The fourth argument is an optional comma-separated list of shader names. A player can attach to one scene at a time and use `self uptownReactDetach()` to release its HUD slots. The mod controls which players can attach.

## Author and hot-reload

A development scene exports a default React component and optionally `initialState`. Save JSX or a local dependency to reload it. Build errors and invalid scenes leave the last valid scene visible. Shared store state survives successful reloads. Component-local hooks work normally during play and start fresh when their component code reloads.

```jsx
import {Group, MenuValue, Rect, Text, useStore} from '@uptown/cod4-react';

export const initialState = {players: 0};

export default function StaffHud({store}) {
  const players = useStore(store, state => state.players);
  return (
    <Group x={20} y={24}>
      <Rect slot={0} width={148} height={30} color={[0.08, 0.09, 0.12]} alpha={0.8} />
      <Text
        slot={1}
        x={8}
        y={5}
        from={{y: 0, alpha: 0}}
        animate={{moveMs: 180, fadeMs: 140, exitMs: 120}}
      >
        {'Players ' + players}
      </Text>
      <MenuValue
        slot={0}
        value={'Players ' + players}
        onAction={() => store.set(state => ({players: state.players + 1}))}
      />
    </Group>
  );
}
```

```powershell
npx cod4-react watch ./StaffHud.jsx --scene staff --game-path "D:/Games/CoD4/Mods/my_mod"
```

Set `--game-path` to the server’s active mod directory under `fs_homepath`. If the server uses the same home and base path, use the mod directory under `fs_basepath`. The watcher writes to `uptown-react-hud` beneath it. Use a single publisher per scene. On shutdown it clears its scene. During development, restarting the game keeps the scene file available for the next map.

## Menu binding

In a native menu, display `dvarString("rh_staff_0")` for slot 0 of scene `staff`. A control can send `scriptMenuResponse "rh_0"`. In the GSC response handler, forward the response with `self uptownReactAction( response )` after checking the actual menu and player state. React receives the player slot and scene name. Revalidate the current player and permission before performing gameplay actions.

Control layout, assets and input bindings are authored in the native menu. JSX updates data and handlers inside its existing slots. At runtime, React can move and animate standalone HUD elements with the engine’s native transitions.

### Feed game events into React

From an existing GSC event handler, call `uptownReactEmit( "staff", "round", "3" )`. Supply a player slot as the optional fourth argument for a player-specific event. Export `onGameEvent(event, store)` from the JSX scene to update its state. The event contains its name, string value, scene name, and player slot. Scene-wide events use slot `-1`. Call this for relevant gameplay events and state changes.

## Runtime API and limits

- `createHudRoot(onFrame, limits)` provides a React root for programmatic rendering, ordinary React hooks, and external game state.
- `createStore(initialState)` and `useStore(store, selector)` support shared state and functional updates. The mod chooses which gameplay events and values to publish.
- `createFileTransport({gamePath, scene})` applies snapshots and forwards menu actions. Ignore snapshots’ internal wire format when integrating directly.
- `watchHud({entry, gamePath, scene, store})` exposes the watcher as a programmatic API. Supply a store to update the scene from game events.
- The default allocation is four HUD slots and eight menu slots per attached player. The library allows up to eight and sixteen, respectively. These are library budgets. Leave room for the mod’s other HUD and menu elements.
- HUD slots support text, rectangles, and precached shader images. A previously occupied slot is reused. Position, opacity and image size transition using native animation methods.
- UI values allow up to 96 printable ASCII characters. Quotes, backslashes, pipes and semicolons are reserved by the wire format.
- Menu input is read from an append-only local event file. The watcher ignores events from obsolete frame revisions. Clear the event file while development is stopped to reclaim space.
- Each named scene publishes a shared layout to its attached players. Events include the originating player slot.

## Tests

Run `npm ci` and `npm test` for React state, snapshot validation, menu actions and hot reload. With an Uptown Deathrun development checkout and a built CoD4x server, the optional engine probe starts an isolated server and exercises native slot allocation, menu actions, scene reload and cleanup.

```sh
python tests/engine_probe.py --deathrun /path/to/uptown_deathrun --binary /path/to/cod4x-dedicated-server
```

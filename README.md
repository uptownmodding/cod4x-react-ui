# CoD4 React

Write reusable React HUDs and menu logic for CoD4x dedicated servers. The native C renderer allocates HUD elements, applies animation and updates menu dvars. Players use the stock client. React runs in a Node process on the server host.

## Get a HUD on screen

From a new UI folder, with Node 22.12 or newer, Python 3, and Git installed:

```sh
npm install react@~19.2 github:uptownmodding/cod4x-react-ui#v0.3.0
npx cod4-react install-server /path/to/cod4x-server
npx cod4-react init --game-path /path/to/active/server/mod
npx cod4-react watch
```

Build the patched dedicated server with its usual toolchain, then add `+set react_ui_scene welcome` before the map on the server command line. Clients get the starter HUD automatically. Edit `Scene.jsx` to see changes in the next frame. `npx cod4-react doctor` checks the configured paths and whether the server accepted the latest published frame.

For `--game-path`, use the active mod under the dedicated server's `fs_homepath` and `fs_game`. The installer targets the [tested CoD4x source revision](https://github.com/callofduty4x/CoD4x_Server/commit/ddd65fce1a1093017bad2dbb6840d75d11c0d56f) and can be rerun safely against the same version.

## Make a clickable menu

Edit the `menu` block in `cod4-react.json`. Give each row a unique ID and choose `text`, `button`, or `image`. The watcher passes a `menu` lookup to the React component, so names like `menu.status` and `menu.increment` wire up the right `MenuValue` automatically.

```sh
npx cod4-react build-menu
```

Add the generated `ui_mp` and `hype` folders to your mod sources, and include the generated CSV rows in your fastfile manifest. The command prints the two GSC calls. For the default scene:

```c
hype\ui\react_ui_welcome::init(); // Once during map initialization.
self hype\ui\react_ui_welcome::open(); // In the event that opens the menu.
```

Build the mod fastfile once for a layout change. Text and button handlers hot-reload through React. The generated GSC module precaches the native menu and forwards clicks from that menu to the native renderer.

## Add GIFs and still images in JSX

```jsx
import {Image} from '@uptown/cod4-react';

export default function Scene() {
  return (
    <>
      <Image src="./pulse.gif" x={24} y={70} />
      <Image src="./pulse.gif" surface="menu" />
    </>
  );
}
```

`src` is relative to the component file. The HUD image picks a free slot and fits within 128×128 by default. Supply `slot`, `width`, or `height` as needed. `surface="menu"` adds a static image row to the native menu built by `build-menu`. The two placements above share one material and one texture atlas. GIFs keep their total loop duration, and `fps={15}` overrides the timing. PNG and other stills use the same `src` prop.

Run `npx cod4-react build-menu --sdk /path/to/CoD4` to discover the assets and generate the menu. For a HUD-only build, use `npx cod4-react build-assets --sdk /path/to/CoD4`. Use the generated CSV for linking and the printed server flags for HUD materials. Existing menus can also declare image rows in JSON.

To prepare an asset independently:

```sh
python -m pip install Pillow
npx cod4-react asset ./logo.png --name my_logo
npx cod4-react asset ./pulse.gif --name my_pulse --fps 15 --sdk /path/to/CoD4
```

The asset command takes a still, animated image, or folder of same-sized frames. It writes a texture and Asset Manager definition. Flipbooks pack the frames into one padded atlas and generate shader sources for SM2 and SM3. On Windows, `--sdk` compiles the shaders, builds the SDK shader table, and converts the material and IWI into the generated `raw` folder. It uses an isolated copy of the SDK converter. Use one output folder per mod so the generated shaders share a table.

Install Pillow for both asset workflows. Stage the generated `raw` files with your mod assets, include the generated CSV rows when linking, and ship the generated images with the mod. With source-only output, compile the shaders and convert the GDT through your mod toolchain first. To use an existing material in a menu, replace `src` with `"shader": "my_pulse"`. To use one in the HUD, add `"shaders": ["my_pulse"]` to `cod4-react.json`, use the launch flags printed by `doctor`, and render `<Image slot={1} shader="my_pulse" width={144} height={72}/>`. New textures and shader code require an asset build. [CoD4 Mod Tools reference](https://wiki.zeroy.com/index.php/Call_of_Duty_4%3A_ModTools_Content)

## Author and hot-reload

A development scene exports a default React component and optionally `initialState`. Save JSX or a local dependency to reload it. Build errors and invalid scenes leave the last valid scene visible. Shared store state survives successful reloads. Component-local hooks work normally during play and start fresh when their component code reloads.

`watch` finds `Scene.jsx`, `Scene.tsx`, or `Scene.js` in the project root or `src`. It watches the whole source tree, including files that are added or renamed, and skips dependencies and generated files. Compose the screen through normal React imports. Changes to source art still go through the asset build and fastfile link. Set `entry` in the project configuration only when using a different entry point.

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

## Manual integration

To control attachments by role or game state, define a scene in GSC and attach players when appropriate. The fourth argument lists extra HUD shaders already shipped in the fastfile.

```c
uptownReactScene( "staff", 4, 8, "" );
player uptownReactAttach( "staff" );
```

An explicit attach or detach overrides automatic attachment for that player for the rest of the map. A player can attach to one scene at a time.

### Bind an existing menu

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

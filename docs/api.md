# React and GSC reference

## Scene exports

The scene module exports the screen. The watcher calls the component with `{store, menu}`. `store` contains the scene's shared state, and `menu` maps the configured row IDs to native menu slots.

```jsx
export const initialState = {round: 1};

export function onGameEvent(event, store) {
  if (event.name !== 'round') return;
  const round = Number(event.value);
  if (Number.isInteger(round) && round > 0) {
    store.set(state => ({...state, round}));
  }
}
```

`initialState` initializes the store when the watcher loads its first valid scene. The shared store survives successful JSX reloads. React's local hook state is scoped to the loaded tree and starts fresh when the watcher replaces that tree. Use the shared store for counters, menu state, and gameplay values you want to keep while editing.

## HUD elements

| Component | What it renders | Useful props |
| --- | --- | --- |
| `Group` | An inherited offset and opacity for its children. Uses no HUD slot. | `x`, `y`, `alpha` |
| `Text` | A native HUD label. | `slot`, `value` or string/number children, `font`, `scale` |
| `Rect` | A tinted rectangle using the built-in white material. | `slot`, `width`, `height`, `color`, `alpha` |
| `Image` | A native HUD material or a static row in the generated menu. | `shader` for a shipped asset, or a literal `src` with optional `fps`. Use `surface="menu"` for the generated popup. |
| `MenuValue` | A value and optional click handler for an existing menu slot. | `slot`, string `value`, `onAction` |

HUD elements use the native screen coordinate system. Pick a screen position with `anchor`, then offset it with `x` and `y`. With `top-left`, positive offsets move right and down. With `bottom-right`, use negative offsets to inset the element from the corner. Nested `Group` offsets add together and their opacity multiplies. Higher `sort` values draw over lower values.

The anchors combine `top`, `middle`, or `bottom` with `left`, `center`, or `right`. Fonts are `default`, `bigfixed`, `smallfixed`, and `objective`. Colors are a three-channel array with values from 0 to 1. `alpha` also runs from 0 to 1. Coordinates range from -1920 to 1920, image and rect dimensions from 1 to 1024, and text scale from 1.4 to 4.6.

Use an explicit stable slot for a regular HUD element. JSX `Image src` can allocate a free slot when you omit it. An image with a named `shader` uses an explicit slot and dimensions. Menu values and HUD elements use independent slots, so `Text slot={0}` and `MenuValue slot={0}` can coexist.

## Motion

```jsx
<Text
  slot={0}
  anchor="middle-right"
  x={-32}
  from={{x: 8, alpha: 0}}
  animate={{moveMs: 180, fadeMs: 160, exitMs: 120}}
>
  Round ready
</Text>
```

`from` supplies the start position and alpha when the element enters. Images and rectangles also accept `from.width` and `from.height`. `moveMs` transitions a position change, `fadeMs` transitions color or alpha, and `resizeMs` transitions image and rectangle dimensions. `exitMs` fades an element out when it leaves the tree. Durations are integer milliseconds from 0 to 10000. CoD4x sends the transition to the client, so the watcher does not need timers to draw each animation frame.

Keep the element in the same slot while adjusting its position or opacity. Changing anchors repositions an existing element immediately. Fields or UI controls that live inside a linked native popup follow that popup's own layout and rendering rules.

## Store and Node APIs

| Export | Use it to |
| --- | --- |
| `createStore(initialState)` | Create a store with `get()`, `set(valueOrUpdater)`, and `subscribe(listener)`. |
| `useStore(store, selector?)` | Read a store or selected value from React. |
| `watchHud(options)` | Embed the watcher in a Node process. Provide `entry`, `gamePath`, and `scene`. A `store`, slot caps, `slots` lookup, `assetOutput`, `onGameEvent`, `onReload`, and `onError` are optional. Call `close()` at shutdown. |
| `createHudRoot(onFrame, options?)` | Render a programmatic React tree into a frame. Call `render(element)` and `close()` on the root. |
| `createFileTransport(options)` | Publish snapshots yourself or observe gameplay events. Provide `gamePath` and `scene`, then call `publish(frame)` and `close()`. |
| `limits` | Read the maximum HUD slots, menu slots, and text length. |

A click callback receives `{scene, playerSlot}`. A gameplay event receives `{scene, name, value, playerSlot}`. `value` is a string. A player slot of `-1` marks a scene-wide event. A scoped event still reaches the shared scene, so handle its scope explicitly if you track per-player information.

The [game event guide](game-events.md) covers React subscriptions, typed payloads, and the events sent automatically by CoD4x. The [component cookbook](components.md) covers layout, composite HUD widgets, and controlled menu components.

## Native script API

Use the automatic startup flag for a single scene shared by active players. GSC can take over attachment when you need to show a scene to selected players, such as a staff group or a game mode.

| GSC call | Result |
| --- | --- |
| `uptownReactScene(name, hudSlots, menuSlots, shaders)` | Define a scene once per map. Returns success. `shaders` is a comma-separated string of HUD material names. Use an empty string for built-in white only. |
| `player uptownReactAttach(name)` | Attach the player to a defined scene. Returns success and releases any previous scene. |
| `player uptownReactDetach()` | Clear the player's scene. Automatic attachment then stays disabled for that player until disconnect or map change. |
| `player uptownReactAction(response)` | Forward an `rh_<slot>` response from a validated menu. Returns success when the action was queued. |
| `uptownReactEmit(scene, name, value, playerSlot?)` | Emit a gameplay event to the watcher. Returns success when the event was written. |
| `uptownReactEmitData(scene, name, playerSlot, key, value, ...)` | Emit a gameplay event with up to eight typed fields. Returns success when the event was written. |
| `player uptownReactRevision()` | Get the frame currently applied to that player, or an empty string. Useful for testing attachment. |
| `player uptownReactElementId(slot)` | Inspect the native HUD handle for a slot, or `-1` when unallocated. Useful for debugging reuse. |

Scene and event names use 1–16 lowercase letters, digits, or underscores, starting with a letter. A live scene shares its layout with all attached players. Each player has one active scene. The library supports eight scene definitions per map, up to eight HUD slots and sixteen menu slots per scene, and up to fifteen custom HUD materials per scene plus built-in white. The default React budgets are four HUD slots and eight menu slots.

Text, menu values, and simple event values are limited to 96 printable ASCII characters. Quotes, backslashes, pipes, and semicolons are reserved on those paths. A typed string field can carry punctuation and up to 96 bytes. Use gameplay events to publish relevant changes and keep your game mode authoritative for gameplay decisions.

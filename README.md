# CoD4 React

**Build HUDs and interactive menus for CoD4x with React.** Change the screen while a match is running, bind a native button to a React handler, or drop a GIF into JSX. CoD4x runs the native renderer and players join with the stock client.

```jsx
import {Image, Text} from '@uptown/cod4-react';

export default function Scene() {
  return (
    <>
      <Image src="./pulse.gif" x={24} y={24} width={40} />
      <Text slot={0} x={76} y={30}>Round ready</Text>
    </>
  );
}
```

## Get the starter HUD running

From a new Node.js project, install the package and apply the overlay to a compatible CoD4x source checkout.

```sh
npm install react@~19.2 github:uptownmodding/cod4x-react-ui#v0.4.0
npx cod4-react install-server /path/to/cod4x-server-source
```

Build the patched server, then start it with `+set react_ui_scene welcome` before the map loads. In the React project, point the watcher at the server's active mod directory.

```sh
npx cod4-react init --game-path /path/to/server-data/mods/ui_demo
npx cod4-react watch
```

Join with an active player and edit `Scene.tsx`. The watcher checks types and hot-reloads the screen. Run `npx cod4-react doctor` in a second terminal to check whether the server accepted the latest frame. The starter uses built-in HUD assets. The [full setup guide](docs/getting-started.md) covers the supported CoD4x revision, toolchain, and server paths.

## Learn by building

| Guide | What you'll be able to do |
| --- | --- |
| [First HUD](docs/getting-started.md) | Install, build, attach, and verify a live screen. |
| [Round Desk walkthrough](docs/round-desk.md) | Build an animated HUD and popup that share state, then drive them from a game event. |
| [Menus, images, and GIFs](docs/menus-and-assets.md) | Generate a native popup, build image assets, and stage the fastfile inputs. |
| [Game events](docs/game-events.md) | Read lifecycle events in React and generate hooks for typed round or player updates. |
| [Component cookbook](docs/components.md) | Compose panels, progress bars, timers, toasts, tabs, and paged menus. |
| [TypeScript and checked JavaScript](docs/typescript.md) | Infer scene state, menu row IDs, and game payloads, and get editor checks in either language. |
| [React and GSC reference](docs/api.md) | Look up props, motion, slots, store APIs, and native functions. |
| [Commands and troubleshooting](docs/operations.md) | Find the correct runtime path, diagnose a blank HUD, and verify a build. |

## How the pieces fit

```mermaid
flowchart LR
  JSX["JSX, hooks and state"] --> Watch["Node watcher"]
  Watch -->|UI frames| Server["Patched CoD4x server"]
  Server -->|Game events and clicks| Watch
  Server -->|Native HUD and menu values| Client["Stock CoD4 client"]
  Assets["Menu layout and art"] -->|Fastfile and images| Client
```

Text, HUD motion, and React handlers can change live. Menu layout and image pixels are shipped as native mod assets. Build them with `build-menu` or `build-assets`, then link them into the mod. Game code stays in control of player permissions and game rules.

The server overlay and Node package are distributed under the [AGPL-3.0-or-later license](LICENSE).

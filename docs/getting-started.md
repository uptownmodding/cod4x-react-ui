# From checkout to your first HUD

Start with the HUD from `init`. It uses the game's built-in text and white material, so you can verify the server integration before touching your mod's menu or asset build.

## Find your four directories

| Directory | Example | Why it matters |
| --- | --- | --- |
| CoD4x source checkout | `D:/work/cod4x-server` | The installer patches the native server source here. |
| React project | `D:/work/round-ui` | Run `npm` and `cod4-react` here. Edit `Scene.tsx` here too. |
| Active server mod | `D:/CoD4/data/mods/ui_demo` | Node writes frames here, and the dedicated server reads them. |
| CoD4 Mod Tools root | `D:/Games/Call of Duty 4` | The Windows asset build uses this install's converter and shader table. |

The React project needs Node.js 22.12 or later and React 19.2. The native installer uses Git and Python. The Windows asset workflow uses Python 3.9 or later, Pillow, and an installed CoD4 SDK. You can run the dedicated server and the watcher on Linux and build the client assets on a Windows workstation.

## 1. Install the package and patch CoD4x

Use a CoD4x source checkout at the supported revision. If you need a fresh checkout, clone the CoD4x repository and pin it before applying the overlay.

```sh
git clone https://github.com/callofduty4x/CoD4x_Server.git cod4x-server
git -C cod4x-server checkout --detach ddd65fce1a1093017bad2dbb6840d75d11c0d56f
mkdir round-ui
cd round-ui
npm init -y
npm install react@~19.2 github:uptownmodding/cod4x-react-ui#v0.4.0
npx cod4-react install-server ../cod4x-server
```

Build the patched checkout and run the resulting dedicated-server binary from its `bin` directory using your usual server configuration. The pinned upstream build uses `mingw32-make` with 32-bit MinGW and NASM on Windows, or `make` with the i386 toolchain on Linux. The upstream workflow lists the full build prerequisites. [Pinned CoD4x build workflow](https://github.com/callofduty4x/CoD4x_Server/blob/ddd65fce1a1093017bad2dbb6840d75d11c0d56f/.github/workflows/build.yml)

Re-run `install-server` to update an existing overlay, then rebuild the dedicated server. Version 0.4 adds the native typed event emitter and lifecycle events, so install the overlay from that version to use them. The installer can upgrade the original 0.1–0.3 overlays and preserves locally edited overlay files by reporting a conflict.

## 2. Point the project at the running mod

Use the directory the server actually opens under its effective `fs_homepath` and `fs_game`. For a server launched with `+set fs_homepath "D:/CoD4/data" +set fs_game mods/ui_demo`, the UI project should use `D:/CoD4/data/mods/ui_demo`. If the server uses a shared home and base path, the mod lives under that shared root. The directory must already exist.

```sh
npx cod4-react init --game-path "D:/CoD4/data/mods/ui_demo"
npx cod4-react watch
```

`init` creates `cod4-react.json`, a starter `Scene.tsx`, and the compiler configuration. The compiler and React types come with the package. Use `init --javascript` for a checked JSX starter. The configuration uses paths relative to its own location where possible, so you can open a second terminal from the project directory and run the same commands there. Keep the watcher running while you work.

## 3. Launch a map with the scene enabled

Add this setting to your server's existing startup command, before the map loads.

```text
+set react_ui_scene welcome
```

CoD4x reads that setting when the map starts. It attaches the `welcome` scene to active players. With the default starter, a player should see **CoD4 React / 0 clicks** near the upper left. Change that text in the scene file and save it to verify hot reload.

Run `npx cod4-react doctor` in the second terminal. Compare the printed **Server mod** and **Server launch** against your actual server settings. A successful receipt includes the following line.

```text
CoD4x accepted the latest frame (3 HUD and menu slots).
```

The receipt confirms the native server read that revision. To confirm the look and placement, also check the client with an active player and gameplay visible. The starter publishes one HUD element and two values for the optional menu.

## 4. Choose what to build next

| Goal | Next step |
| --- | --- |
| Change HUD text, colors, positions, or motion | Edit the scene while `watch` runs. |
| Open a popup and make its buttons update the HUD | Follow the [Round Desk walkthrough](round-desk.md). |
| Add a GIF beside the HUD or inside a menu | Follow the [menu and asset workflow](menus-and-assets.md). |
| See why the client is blank | Follow the [diagnostic checks](operations.md#troubleshoot-by-stage). |

When you stop the watcher normally, it publishes an empty frame. The server can continue running gameplay. Start the watcher again to bring the UI back.

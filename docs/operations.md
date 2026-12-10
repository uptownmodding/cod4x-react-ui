# Run, build, and troubleshoot

Run the React watcher on the same host as the dedicated server, with access to the same active mod directory. Use one watcher per scene and runtime directory. Keep the build tools on a workstation if that is where you build your mod fastfile.

## Commands at a glance

| Command after `npx cod4-react` | Purpose and useful options |
| --- | --- |
| `install-server <source>` | Apply the native overlay to a compatible CoD4x source checkout. Build that checkout afterwards. |
| `init --game-path <directory>` | Create the project config and TSX starter. `--scene` defaults to `welcome`. Use `--javascript` for a checked JSX starter. |
| `watch` | Start the React watcher. `--config` selects the config, and `--out` selects the local asset build output. |
| `doctor` | Show the entry, runtime directory, launch flags, and receipt for the latest published frame. Accepts `--config`. |
| `build-menu` | Generate a native popup, GSC integration, and fastfile CSV. Accepts `--config`, `--out`, `--sdk`, and the [optional mod installation flags](menus-and-assets.md#install-the-generated-gsc-automatically). |
| `build-assets` | Generate assets and a material CSV from JSX images. Accepts `--config`, `--out`, and `--sdk`. |
| `asset <file-or-folder> --name <material>` | Import an independent image or flipbook. Accepts `--fps`, `--out`, and `--sdk`. |

For project commands, `--config` defaults to `cod4-react.json` in the current working directory. `--out` defaults to `generated` beside that config. The standalone `asset` command defaults to `generated/assets` in the current working directory. Use `--help` for the CLI's current syntax.

For an existing project that does not use the config file, you can also pass an entry, scene, and game path directly.

```sh
npx cod4-react watch ./StaffHud.jsx --scene staff --game-path "/srv/cod4/data/mods/ui_demo"
```

## Project settings

```json
{
  "scene": "welcome",
  "gamePath": "../server-data/mods/ui_demo",
  "hudSlots": 4,
  "menuSlots": 8,
  "shaders": ["my_existing_material"],
  "menu": {
    "title": "Welcome",
    "items": [
      {"id": "status", "type": "text", "label": "Waiting for the server"},
      {"id": "ready", "type": "button", "label": "Ready"}
    ]
  }
}
```

- `scene` identifies the server scene and its files. Use 1–16 lowercase letters, digits, or underscores, starting with a letter.
- `gamePath` is the runtime mod directory. Relative paths resolve beside the config file.
- The watcher looks for `Scene.jsx`, `Scene.tsx`, or `Scene.js` in the project root, then in `src`. Set `entry` only for a different entry point.
- `hudSlots` and `menuSlots` cap the React scene. Keep them within the bounds of any manually defined native scene.
- `shaders` lists existing HUD materials referenced by name. JSX HUD images add their generated names to the flags printed by the build and by `doctor`.
- `menu` describes the generated popup and the row names passed to React. Its image rows can use a local `src` or an existing `shader`.
- `gsc` can define `modSource`, `manifest`, `mapHook`, `openHook`, and an `events` array for the mod installer. Hooks use a relative `path.gsc#Function`.

Restart the watcher after changing project settings. During normal editing it watches files and directories under the project, including newly added files. Import a component from the scene to use it. The watcher skips dependency, cache, runtime-output, and generated folders so its own writes do not trigger rebuild loops.

## Troubleshoot by stage

| Symptom | Check next |
| --- | --- |
| The installer reports a patch conflict | Compare the source revision with the one in [setup](getting-started.md#1-install-the-package-and-patch-cod4x). If you use your own fork, locate the reported conflict in a separate checkout before merging the hooks. |
| GSC reports an unknown `uptownReact…` function | Verify that the running binary came from the patched CoD4x checkout. Then start a new map on that binary. |
| `doctor` says the mod directory is missing | Compare `gamePath` with the server's effective `fs_homepath/fs_game`. The correct path is the runtime mod folder the native server opens. |
| `doctor` says no frame was published | Check the watcher output for syntax or type errors, slot errors, or missing image metadata. Fix the first error and save. |
| The watcher publishes, but the server has not confirmed the frame | Check the launch scene, shader flags, and map state. The native server must be able to read the same runtime directory as the watcher. |
| The server accepted a frame, but the HUD is blank | Confirm that the player is active, attached to the scene, and viewing gameplay. HUD elements are hidden by menus. In a manual integration, inspect `uptownReactRevision()` for that player. |
| The menu does not open | Check that the fastfile contains the generated shell, the map called its `init()`, and a player event calls its `open()`. |
| The menu opens with fallback labels or silent buttons | Verify the watcher is running, the player has the matching scene, and the JSX slots match the linked menu. For a custom shell, confirm the `menuresponse` handler forwards the action. |
| The GIF is missing or still shows old art | Rebuild the asset, include its material row when linking, deploy the new fastfile, and ship the generated IWI. For HUD art, also apply the printed shader flags. |
| A visual update is rejected | Check duplicate slots, position and size bounds, and the printable ASCII text limit in the [API reference](api.md). The prior valid UI stays visible. |

## Understand the runtime files

The local exchange lives in `<gamePath>/uptown-react-hud/`.

| File | What it tells you |
| --- | --- |
| `<scene>.frame` | Latest complete snapshot from the watcher. Publishing replaces the previous file atomically. |
| `<scene>.accepted` | The most recent revision accepted by the native server. It is a receipt for that frame. |
| `<scene>.events` | Append-only stream of game events and menu actions. A new watcher starts at the end of the file. |

Treat a matching receipt as proof that the server parsed the frame. It does not confirm player attachment or current server uptime. For a reliable visual check, connect an active player to the map.

Stop the watcher and server before clearing the event file for a scene. Start both again with the same runtime path. While the watcher stays running, React's shared store can outlive a map change. Initialize state from game events when a new map or round starts.

## Verify a development checkout

Run `npm ci` and `npm test` to check React, menu routing, image discovery, and hot reload. The optional Windows engine probe runs a local isolated server using an Uptown Deathrun development checkout and your built CoD4x binary.

```sh
python tests/engine_probe.py --deathrun /path/to/uptown_deathrun --binary /path/to/cod4x-dedicated-server --automatic
```

The probe checks native scene attachment, HUD slot reuse, event forwarding, frame acknowledgement, and detach cleanup. An ordinary menu or artwork change can also be checked by building and linking it with the stock Mod Tools.

# Native menus, images, and GIFs

Think of a native menu in two layers. The shell defines the controls and where they go. React provides the labels, values, and handlers that change while a map is running.

| You want to change | Where you edit | What you run |
| --- | --- | --- |
| A HUD label, position, color, or animation | JSX | Save while `watch` runs. |
| A popup's live label or click handler | `MenuValue` in JSX | Save while `watch` runs. |
| A popup's rows, fallback labels, or image placement | `menu.items` or JSX `surface="menu"` | Run `build-menu`, then relink. |
| The pixels or playback speed in a GIF | The image file or JSX `fps` | Run the asset build, relink, and ship the image. |

## Build a menu from rows

`menu.items` in `cod4-react.json` can contain `text`, `button`, and `image` rows. Each row has a unique lowercase ID. A text or button row takes a `label` and receives a live slot in `menu.<id>`. That `label` appears whenever the live slot has an empty value. An image row takes an existing `shader` name or a local `src`, and uses no live text slot.

Reserve `MenuValue` for menu data. An on-screen button is a native shell row of type `button`. Pair it with `<MenuValue slot={menu.my_button} onAction={handler} />` to make it do something. The native shell has a built-in Close control. Its total is limited to 10 authored rows, and images also take more of the available height.

Build the shell whenever you change its layout. Restart `watch` after changing the row IDs or the project configuration so React gets the new `menu` lookup.

```sh
npx cod4-react build-menu
```

## Install the generated GSC automatically

Pass your mod's source root and fastfile CSV to the menu build. If your mod has an existing player action meant to open the popup, point `--open-hook` to its function.

```sh
npx cod4-react build-menu --mod-source ../my-mod/src --manifest ../my-mod/zone_source/mod.csv --open-hook "maps/mp/gametypes/ui_actions.gsc#OpenRoundDesk"
```

The command copies the generated menu and GSC module into the source tree, adds the fastfile rows, and writes the fully qualified GSC calls into marked blocks. It defaults to `maps/mp/gametypes/_callbacksetup.gsc#CodeCallback_StartGameType` for precaching. Use `--map-hook "relative/path.gsc#Function"` if your mod initializes in a different place.

Open hooks run at the closing brace of the selected player function, after its normal checks. Choose an action whose successful path reaches that brace. Without an open hook, the installer still precaches the menu and prints the call for your chosen player action.

Save `gsc.modSource`, `gsc.manifest`, and any hook paths in your config to make subsequent builds a plain `npx cod4-react build-menu`. Paths resolve beside the config file.

```json
{
  "modSource": "../my-mod/src",
  "manifest": "../my-mod/zone_source/mod.csv",
  "openHook": "maps/mp/gametypes/ui_actions.gsc#OpenRoundDesk"
}
```

The same installation reads `gsc.events` to generate your [gameplay event calls](game-events.md#generate-a-mode-specific-event). The generator records the edited script paths in the output directory, so repeated builds replace its own blocks and remove hooks you dropped from the config. Review the mod's diff before linking. Stage generated art through the mod's normal asset pipeline.

## Embed a GIF in JSX

Put the GIF next to the component that uses it and pass its literal relative path to `Image`.

```jsx
import {Image} from '@uptown/cod4-react';

export default function RoundArt() {
  return (
    <>
      <Image src="./pulse.gif" x={24} y={72} width={96} />
      <Image src="./pulse.gif" surface="menu" />
    </>
  );
}
```

Import and render `RoundArt` from your scene. The HUD placement can change through React state. The `surface="menu"` placement is a static row generated from the declaration, so it follows the shell's build cycle. By default the menu image fits inside its row. Supply literal `width` and `height` to size that row explicitly. The two placements above share the same converted asset.

GIFs retain their total loop duration. The builder samples variable frame delays into the atlas. Pass `fps={15}` to use fixed-rate playback. Each flipbook is packed into one texture instead of a texture per frame. The importer supports up to 64 input frames on equal-sized canvases, bounded by one padded 2048×2048 atlas. Crop the canvas or reduce the frame count if the atlas is full.

The same `src` supports still PNG, JPEG, TGA, and WebP, along with animated GIF, APNG, and WebP. The standalone `asset` command accepts a folder of same-sized frames in natural filename order too.

## Build art with the Windows SDK

Use the CoD4 installation containing the Mod Tools for `--sdk`. The builder runs the SDK converter in a temporary workspace and writes converted outputs to your chosen output folder. [CoD4 Mod Tools reference](https://wiki.zeroy.com/index.php/Call_of_Duty_4%3A_ModTools_Content)

```powershell
py -3 -m pip install Pillow
npx cod4-react build-menu --sdk "D:/Games/Call of Duty 4"
```

For HUD art only, run `npx cod4-react build-assets --sdk "D:/Games/Call of Duty 4"`. To import art independently and give it a material name of your choice, run `npx cod4-react asset ./pulse.gif --name my_pulse --sdk "D:/Games/Call of Duty 4"`.

With `--sdk`, the output includes the IWI, material definitions, and for flipbooks the SM2 and SM3 shaders and a shader name table. Use a shared output folder for the UI art in a mod so the compiler builds its generated shaders into one table. With an existing custom shader pipeline, integrate that table with the mod's registry so unrelated custom shaders stay available.

On a machine without the Windows SDK, omit `--sdk` to export TGA, GDT, and shader source for your asset toolchain. The material still needs conversion and the flipbook shaders need compilation before linking.

## Put the output into your mod

This example uses a scene named `welcome` and the default `generated` folder.

| Generated path | Use it here |
| --- | --- |
| `generated/ui_mp/scriptmenus/react_ui_welcome.menu` | Stage under the same relative path in the mod's raw source input. |
| `generated/hype/ui/react_ui_welcome.gsc` | Stage with the mod's GSC scripts under `hype/ui`. |
| `generated/react_ui_welcome.csv` | Include its rows in the mod's fastfile manifest for the shell, script, and image materials. |
| `generated/react_ui_welcome_assets.csv` | The `build-assets` manifest for a build without the generated popup. Use material rows once if your other manifests already include them. |
| Contents of `generated/raw/` | Stage with the SDK's raw assets. Ship its `images/*.iwi` through the mod's existing image packaging or download workflow. |
| `generated/*.asset.json` | Keep these in the build output. `watch` reads the dimensions for JSX HUD images. |

Use your normal CoD4 fastfile build to link and deploy the mod. If you use a custom output path, pass the same `--out` to `watch` so it finds the local asset metadata.

For a HUD image, copy the server launch flags printed by the build or `doctor`. A generated HUD material is added to `react_ui_shaders` so the native scene can precache it. A menu image ships in the fastfile and is referenced by the menu shell.

## Use your own shell

If your mod already has a handcrafted menu, use its layout and wire React into its values and actions. For slot 0 of scene `welcome`, display `dvarString("rh_welcome_0")` and send `scriptMenuResponse "rh_0"` from the control.

```c
// Inside the existing menuresponse handler for this player.
if ( menu == "my_existing_menu" )
    self uptownReactAction( response );
```

Precache and open the shell through your usual GSC hooks. Render `<MenuValue slot={0} value="Ready" onAction={handler} />` in the scene. CoD4x checks that a handler was advertised for the player's visible revision before forwarding the action.

To display a material you already ship in the HUD, use `<Image slot={1} shader="my_pulse" width={96} height={48} />`. Add its name to the project's `shaders` array or the GSC scene's shader list, then apply the launch flags or GSC setup for that scene.

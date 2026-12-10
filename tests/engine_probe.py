"""Exercise the native renderer in an isolated CoD4x process."""

import argparse
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import zipfile

LIBRARY = Path(__file__).resolve().parents[1]


GAME_DRIVER = br"""
reactHudProbe()
{
    automatic = getDvar( "react_ui_scene" ) == "probe";
    if ( !automatic && !uptownReactScene( "probe", 2, 1, "" ) )
    {
        uptown_record_round( 0, "react-hud-create-failed" );
        return;
    }
    wait 2;
    player = addTestClient();
    wait 1;
    if ( !automatic && !player uptownReactAttach( "probe" ) )
    {
        uptown_record_round( 0, "react-hud-attach-failed" );
        return;
    }
    for ( i = 0; i < 30 && player uptownReactRevision() == ""; i++ )
        wait .1;
    oldRevision = player uptownReactRevision();
    first = player uptownReactElementId( 0 );
    image = player uptownReactElementId( 1 );
    if ( oldRevision == "" || first < 0 || image < 0 || first == image )
    {
        uptown_record_round( 0, "react-hud-first-failed" );
        return;
    }
    if ( !player uptownReactAction( "rh_0" ) || !uptownReactEmit( "probe", "round", "4" ) )
    {
        uptown_record_round( 0, "react-hud-event-failed" );
        return;
    }
    if ( !uptownReactEmitData( "probe", "round_info", player getEntityNumber(), "round", 4,
                              "origin", ( 1, 2.5, 3 ), "mode", "free run" ) )
    {
        uptown_record_round( 0, "react-hud-data-failed" );
        return;
    }
    uptown_record_round( 1, "react-hud-first" );
    for ( i = 0; i < 100 && player uptownReactRevision() == oldRevision; i++ )
        wait .1;
    if ( player uptownReactRevision() == oldRevision )
    {
        uptown_record_round( 0, "react-hud-reload-failed" );
        return;
    }
    if ( player uptownReactElementId( 0 ) != first || player uptownReactElementId( 1 ) != image )
    {
        uptown_record_round( 0, "react-hud-reuse-failed" );
        return;
    }
    if ( player uptownReactAction( "rh_0" ) )
    {
        uptown_record_round( 0, "react-hud-action-stale" );
        return;
    }
    player uptownReactDetach();
    wait .3;
    if ( player uptownReactElementId( 0 ) != -1 || player uptownReactRevision() != "" )
    {
        uptown_record_round( 0, "react-hud-detach-failed" );
        return;
    }
    uptown_record_round( 1, "react-hud-ok" );
}
"""

NODE_DRIVER = """
import {createElement as h, Fragment} from 'react';
import {createFileTransport, createHudRoot, MenuValue, Rect, Text} from './src/index.js';
const [gamePath, page] = process.argv.slice(1);
const transport = await createFileTransport({gamePath, scene:'probe'});
const root = createHudRoot(() => {});
const first = page === 'First';
const tree = h(Fragment, null,
  h(Text, {slot:0, x:first ? 20 : 35, animate:{moveMs:120}}, page),
  first && h(Rect, {slot:1, width:80, height:25, from:{alpha:0}, animate:{fadeMs:90, exitMs:100}}),
  first && h(MenuValue, {slot:0, value:page, onAction() {}}),
);
await transport.publish(root.render(tree));
root.close();
"""


class Probe:
    duration = 20

    def __init__(self, mod, automatic):
        self.mod = mod
        self.startup = ("+set", "react_ui_scene", "probe") if automatic else ()

    def prepare(self, output, settings):
        self.home = output.parent / "home" / output.relative_to(self.mod.parents[1])
        source = (self.mod / "src/braxi/_mod.gsc").read_bytes()
        anchor = br"thread braxi\_bots::init();"
        if source.count(anchor) != 1:
            raise ValueError("Could not locate the isolated game fixture entry point")
        with zipfile.ZipFile(output / "zz_react_hud.iwd", "w") as archive:
            archive.writestr("braxi/_mod.gsx", source.replace(anchor, b"level thread reactHudProbe();") + GAME_DRIVER)
        self.publish("First")

    def publish(self, page):
        subprocess.run(
            ["node", "--input-type=module", "-e", NODE_DRIVER, str(self.home), page],
            cwd=LIBRARY, check=True, timeout=10,
        )

    def received(self, event):
        phase = event.get("phase", "")
        if phase.startswith("react-hud-") and phase not in {"react-hud-first", "react-hud-ok"}:
            raise AssertionError(phase)
        if phase == "react-hud-first":
            accepted = (self.home / "uptown-react-hud/probe.accepted").read_text(encoding="ascii").strip()
            message = (self.home / "uptown-react-hud/probe.events").read_text(encoding="ascii")
            assert re.fullmatch(r"[0-9a-f]{16}", accepted)
            assert re.fullmatch(
                r"E\|map_start\|-1\|=mp_dr_quick\nE\|player_attach\|(\d{1,2})\|=\n"
                + accepted + r"\|0\|\1\nE\|round\|-1\|=4\n"
                + r"D\|round_info\|\1\|round=n4\|origin=v1,2.5,3\|mode=s667265652072756e\n", message)
            self.publish("Second")
        if phase == "react-hud-ok":
            message = (self.home / "uptown-react-hud/probe.events").read_text(encoding="ascii")
            assert re.search(r"\nE\|player_detach\|\d{1,2}\|=\n$", message)
        return phase == "react-hud-ok"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--deathrun", required=True, type=Path, help="Uptown Deathrun development checkout")
    parser.add_argument("--binary", required=True, type=Path, help="Native CoD4x server with the overlay installed")
    parser.add_argument("--automatic", action="store_true", help="Attach the scene using only the native launch setting")
    args = parser.parse_args()
    mod = args.deathrun.resolve()
    sys.path.insert(0, str(mod / "server/tests"))
    from test_recorder_engine import exercise

    with tempfile.TemporaryDirectory(prefix="rh-", dir=mod / "build") as directory:
        options = SimpleNamespace(binary=args.binary.resolve(), fastfile=mod / "mod.ff")
        exercise(Path(directory), options, "mp_dr_quick", Probe(mod, args.automatic))
    print("PASS native React UI reloaded the live scene, reused HUD slots and routed events")

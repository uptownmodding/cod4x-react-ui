"""Install the native React UI overlay into a CoD4x server source checkout."""

from argparse import ArgumentParser
from os import environ
from pathlib import Path
from subprocess import run


OVERLAY = Path(__file__).resolve().parent
PATCH = OVERLAY / "patches/native-react-ui.patch"
SOURCES = ("uptown_react_ui.c", "uptown_react_ui.h", "uptown_react_ui_protocol.h")


def patch_for(source):
    lines = []
    ending = b"\n"
    in_hunk = False
    for line in PATCH.read_bytes().replace(b"\r\n", b"\n").splitlines(keepends=True):
        if line.startswith(b"diff --git a/"):
            name = line.split(b" ", 3)[2][2:].decode("ascii")
            content = (source / name).read_bytes()
            ending = b"\r\n" if content.count(b"\r\n") * 2 > content.count(b"\n") else b"\n"
            in_hunk = False
        elif line.startswith(b"@@ "):
            in_hunk = True
        elif in_hunk and line[:1] in (b" ", b"+", b"-") and line.endswith(b"\n"):
            line = line[:-1] + ending
        lines.append(line)
    return b"".join(lines)


def apply_patch(source, patch, *args):
    return run(
        ["git", "apply", *args, "-"],
        cwd=source,
        env={**environ, "GIT_CEILING_DIRECTORIES": str(source.parent)},
        input=patch,
        capture_output=True,
        check=False,
    )


def install(source):
    if not (source / "src/g_hud.c").is_file() or not (source / "makefile").is_file():
        raise ValueError("Select the root of a compatible CoD4x server source checkout.")

    pending = {}
    for name in SOURCES:
        destination = source / "src" / name
        content = (OVERLAY / "native" / name).read_bytes()
        if not destination.exists():
            pending[destination] = content
        elif destination.read_bytes() != content:
            raise ValueError(f"Existing file differs from the overlay: {destination}")

    patch = patch_for(source)
    if apply_patch(source, patch, "--reverse", "--check").returncode:
        forward = apply_patch(source, patch, "--check")
        if forward.returncode:
            raise ValueError(forward.stderr.decode(errors="replace").strip() or "The engine patch does not match this source checkout.")
        applied = apply_patch(source, patch)
        if applied.returncode:
            raise ValueError(applied.stderr.decode(errors="replace").strip() or "Could not apply the engine patch.")

    for destination, content in pending.items():
        with destination.open("xb") as file:
            file.write(content)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    try:
        install(args.source.resolve(strict=True))
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print("Native React UI source installed. Build the dedicated server as usual.")

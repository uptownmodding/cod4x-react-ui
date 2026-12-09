"""Prepare static or animated UI art for the CoD4 Mod Tools."""

from argparse import ArgumentParser
from bisect import bisect_right
from itertools import accumulate
import json
from math import gcd
from pathlib import Path
import re

try:
    from PIL import Image, ImageSequence
except ImportError:
    raise SystemExit("Install Pillow with python -m pip install Pillow, then run cod4-react asset again.")


TEXTURE_LIMIT = 2048
FRAME_LIMIT = 64
GUTTER = 4
IMAGE_TYPES = {".apng", ".gif", ".jpg", ".jpeg", ".png", ".tga", ".webp"}


def read_frames(source):
    files = sorted(
        (path for path in source.iterdir() if path.suffix.lower() in IMAGE_TYPES),
        key=lambda path: [(int(s) if s.isdigit() else s.lower()) for s in re.split(r"(\d+)", path.name)],
    ) if source.is_dir() else [source]
    if not files:
        raise ValueError("No image frames found.")
    frames, durations = [], []
    for path in files:
        with Image.open(path) as image:
            if max(image.size) > TEXTURE_LIMIT:
                raise ValueError(f"{path.name} exceeds {TEXTURE_LIMIT}px. Resize it before importing.")
            for frame in ImageSequence.Iterator(image):
                if len(frames) == FRAME_LIMIT:
                    raise ValueError(f"Import up to {FRAME_LIMIT} frames per flipbook.")
                if frames and frame.size != frames[0].size:
                    raise ValueError("Use one canvas size for every frame.")
                if (len(frames) + 1) * frame.width * frame.height > TEXTURE_LIMIT ** 2:
                    raise ValueError("Frames exceed one 2048px atlas. Resize the frames or use fewer frames.")
                frames.append(frame.convert("RGBA"))
                durations.append(round(frame.info.get("duration") or 0) if len(files) == 1 else 0)
    return frames, durations


def power_of_two(value):
    return 1 << (value - 1).bit_length()


def pack(frames):
    width, height = frames[0].size
    cell_width, cell_height = width + 2 * GUTTER, height + 2 * GUTTER
    choices = []
    for columns in range(1, len(frames) + 1):
        rows = (len(frames) + columns - 1) // columns
        w, h = power_of_two(columns * cell_width), power_of_two(rows * cell_height)
        if max(w, h) <= TEXTURE_LIMIT:
            choices.append((w * h, max(w, h), columns, w, h))
    if not choices:
        raise ValueError("Frames exceed one 2048px atlas. Resize the frames or use fewer frames.")
    _, _, columns, w, h = min(choices)
    atlas = Image.new("RGBA", (w, h))
    for index, frame in enumerate(frames):
        premultiplied = Image.frombytes("RGBA", frame.size, frame.convert("RGBa").tobytes())
        atlas.paste(premultiplied, (index % columns * cell_width + GUTTER, index // columns * cell_height + GUTTER))
    return atlas, columns


VERTEX = """float4x4 worldViewProjectionMatrix : register(c0);
float4 gameTime : register(c22);
struct Input { float4 position : POSITION; float4 color : COLOR0; float2 uv : TEXCOORD0; };
struct Output { float4 position : POSITION; float4 color : COLOR0; float2 uv : TEXCOORD0; float time : TEXCOORD1; };
Output vs_main(Input input)
{
    Output output;
    output.position = mul(float4(input.position.xyz, 1.0), worldViewProjectionMatrix);
    output.color = input.color;
    output.uv = input.uv;
    output.time = gameTime.w;
    return output;
}
"""


def pixel_shader(frame_size, atlas_size, columns, frames, seconds):
    width, height = frame_size
    return f"""sampler2D colorMapSampler : register(s0);
struct Input {{ float4 color : COLOR0; float2 uv : TEXCOORD0; float time : TEXCOORD1; }};
float4 ps_main(Input input) : COLOR0
{{
    float frame = floor(frac(input.time / {seconds:.9f}) * {frames}.0);
    float row = floor(frame / {columns}.0);
    float column = frame - row * {columns}.0;
    float2 center = float2(column, row) * float2({width + 2 * GUTTER}.0, {height + 2 * GUTTER}.0);
    float2 uv = (center + {GUTTER + .5} + saturate(input.uv) * float2({width - 1}.0, {height - 1}.0))
        / float2({atlas_size[0]}.0, {atlas_size[1]}.0);
    float4 color = tex2Dbias(colorMapSampler, float4(uv, 0, -16));
    color.rgb /= max(color.a, 0.003921569);
    return color * input.color;
}}
"""


def write(output, path, source):
    target = output / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(source, encoding="ascii", newline="\n")


def prepare_flipbook(frames, durations, fps):
    if fps is not None or not all(durations):
        atlas, columns = pack(frames)
        return atlas, columns, len(frames), len(frames) / (fps or 12)

    ends = list(accumulate(durations))
    if len(set(durations)) == 1:
        atlas, columns = pack(frames)
        return atlas, columns, len(frames), ends[-1] / 1000
    # Convert variable delays to fixed atlas ticks while retaining the loop duration.
    ticks = min(FRAME_LIMIT, max(len(frames), round(ends[-1] / max(1000 / 60, gcd(*durations)))))
    for count in range(ticks, len(frames) - 1, -1):
        timing = [frames[bisect_right(ends, (i + .5) * ends[-1] / count)] for i in range(count)]
        try:
            atlas, columns = pack(timing)
        except ValueError:
            continue
        return atlas, columns, count, ends[-1] / 1000
    raise ValueError("Frames exceed one 2048px atlas. Resize the frames or use fewer frames.")


def build(source, output, name, fps):
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,23}", name):
        raise ValueError("Use a lowercase material name up to 24 characters, beginning with a letter.")
    if fps is not None and not 1 <= fps <= 60:
        raise ValueError("FPS must be between 1 and 60.")
    frames, durations = read_frames(source)
    animated = len(frames) > 1
    shader = "rh_" + name
    if animated:
        texture, columns, cells, seconds = prepare_flipbook(frames, durations, fps)
        pixel = pixel_shader(frames[0].size, texture.size, columns, cells, seconds)
        for profile, tech_folder in (("2_0", "techsets/sm2"), ("3_0", "techsets")):
            technique = shader + ("_sm2" if profile == "2_0" else "")
            model = profile.replace("_", ".")
            write(output, f"shaders/ps_{profile}_{shader}.hlsl", pixel)
            write(output, f"shaders/vs_{profile}_rh_ui_2d.hlsl", VERTEX)
            write(output, f"raw/techniques/{technique}.tech",
                  f'{{ stateMap "default2d"; vertexShader {model} "rh_ui_2d" {{ }} '
                  f'pixelShader {model} "{shader}" {{ colorMapSampler = material.colorMap; }} '
                  'vertex.position = code.position; vertex.color[0] = code.color; vertex.texcoord[0] = code.texcoord[0]; }\n')
            write(output, f"raw/{tech_folder}/{shader}.techset", f'"unlit": {technique};\n')
        write(output, f"deffiles/materials/{shader}.template",
              f'#include "commonsetup.template"\ntechniqueSet( "{shader}" );\n'
              'textureTable { "colorMap" = map( "@tileColor@", "@filterColor@", "$colorMap$", @nopicmipColor@ ) "@formatColor@" : "2d"; }\n'
              'refImage( "$colorMap$" );\n')
    else:
        texture = frames[0].resize(tuple(power_of_two(value) for value in frames[0].size), Image.Resampling.LANCZOS)

    image = output / "texture_assets" / f"{name}.tga"
    image.parent.mkdir(parents=True, exist_ok=True)
    texture.save(image)
    gdt = [
        "{", f'  "{name}" ( "material.gdf" )', "  {",
        f'    "materialType" "{ "custom" if animated else "2d" }"',
        f'    "colorMap" "texture_assets/{name}.tga"',
        '    "tileColor" "no tile"', '    "nopicmipColor" "1"', '    "formatColor" "DXT5"', '    "blendFunc" "Blend"',
        '    "surfaceType" "<none>"', '    "usage" "<not in editor>"',
    ]
    if animated:
        gdt.append(f'    "customTemplate" "{shader}"')
    write(output, f"source_data/{name}.gdt", "\n".join([*gdt, "  }", "}", ""]))
    write(output, f"{name}.csv", f"material,{name}\n")
    write(output, f"{name}.asset.json", json.dumps({"width": frames[0].width, "height": frames[0].height}) + "\n")
    print(f"{name}: {len(frames)} frame(s) in one {texture.width}x{texture.height} texture.")
    print("Use material " + name + " in a menu image or the Image component.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--name", required=True)
    parser.add_argument("--fps", type=int)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    try:
        build(args.source, args.out, args.name, args.fps)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")

"""Compile and convert generated UI materials with the Windows CoD4 SDK."""

import ctypes as c
from pathlib import Path
import re
from shutil import copy2, copytree
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic, sleep


def name_hash(name):
    value = 0
    for byte in name.encode("ascii"):
        value = ((value * 33) ^ byte) & 0xFFFFFFFF
    binary = int.from_bytes(value.to_bytes(4, "big"), "little") ^ 0xFFFFFFFF
    return value, binary


def load_registry(path):
    data = path.read_bytes()
    offset = 0
    stages = {}
    for stage in ("vs", "ps"):
        if offset + 4 > len(data):
            raise ValueError("Unexpected shader registry header.")
        count, = struct.unpack_from("<I", data, offset)
        offset += 4
        if offset + 8 * count > len(data):
            raise ValueError("Invalid shader registry size.")
        stages[stage] = dict(struct.iter_unpack("<II", data[offset:offset + 8 * count]))
        offset += 8 * count
    if offset != len(data):
        raise ValueError("Unexpected data at end of shader registry.")
    return stages


def compile_shader(path, stage, profile):
    compile_hlsl = c.WinDLL("d3dcompiler_47").D3DCompile
    compile_hlsl.argtypes = [
        c.c_char_p, c.c_size_t, c.c_char_p, c.c_void_p, c.c_void_p, c.c_char_p, c.c_char_p,
        c.c_uint, c.c_uint, c.POINTER(c.c_void_p), c.POINTER(c.c_void_p),
    ]
    compile_hlsl.restype = c.c_long
    bytecode, diagnostics = c.c_void_p(), c.c_void_p()
    source = path.read_bytes()
    result = compile_hlsl(source, len(source), path.name.encode("ascii"), None, None,
                          (stage + "_main").encode(), (stage + "_" + profile).encode(),
                          1 << 15, 0, c.byref(bytecode), c.byref(diagnostics))

    def call(blob, index, return_type):
        vtable = c.cast(blob, c.POINTER(c.POINTER(c.c_void_p))).contents
        return c.WINFUNCTYPE(return_type, c.c_void_p)(vtable[index])(blob)

    def blob_data(blob):
        return c.string_at(call(blob, 3, c.c_void_p), call(blob, 4, c.c_size_t))

    try:
        if result < 0:
            message = blob_data(diagnostics).decode(errors="replace").rstrip("\0") if diagnostics else str(result)
            raise ValueError(f"Could not compile {path.name}: {message}")
        output = blob_data(bytecode)
        return struct.pack("<I", len(output)) + output
    finally:
        for blob in (bytecode, diagnostics):
            if blob:
                call(blob, 2, c.c_ulong)


def build_shaders(sdk, output):
    shaders = sorted((output / "shaders").glob("*.hlsl"))
    if not shaders:
        return
    registry = load_registry(sdk / "raw/shader_bin/shader_names")
    compiled = {}
    for shader in shaders:
        match = re.fullmatch(r"(ps|vs)_([23]_0)_([a-z0-9_]+)\.hlsl", shader.name)
        if not match:
            continue
        stage, profile, name = match.groups()
        key, value = name_hash(name)
        if key in registry[stage] and registry[stage][key] != value:
            raise ValueError(f"Shader name conflicts with the SDK registry: {name}")
        registry[stage][key] = value
        filename = f"{stage}_{profile}_{value:08x}"
        if filename in compiled:
            raise ValueError(f"Two generated shaders share a linker name: {name}")
        compiled[filename] = compile_shader(shader, stage, profile)
    destination = output / "raw/shader_bin"
    destination.mkdir(parents=True, exist_ok=True)
    for filename, bytecode in compiled.items():
        (destination / filename).write_bytes(bytecode)
    with (destination / "shader_names").open("wb") as table:
        for entries in registry.values():
            table.write(struct.pack("<I", len(entries)))
            for key, value in sorted(entries.items()):
                table.write(struct.pack("<II", key, value))
    print(f"Compiled {len(compiled)} shaders and generated raw/shader_bin/shader_names.")


def convert_material(directory, name):
    log = directory / "conversion.log"
    binary = directory / "bin/converter.exe"
    args = [str(binary), "-nocachedownload", "-n", "-single", "material", name]
    with log.open("wb") as output, subprocess.Popen(
        args, cwd=binary.parent, stdout=output, stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW,
    ) as converter:
        deadline = monotonic() + 30
        while converter.poll() is None and monotonic() < deadline:
            # The stock converter waits for a console keystroke after reporting its result.
            report = log.read_bytes()
            if b"Conversion done." in report or b"Conversion failed" in report:
                break
            sleep(.1)
        if converter.poll() is None:
            converter.terminate()
        converter.wait(timeout=5)
    report = log.read_bytes().decode(errors="replace")
    if "Conversion done." not in report:
        raise ValueError(f"Could not convert {name}:\n{report.strip() or 'The converter produced no output.'}")


def build_materials(sdk, output):
    names = [path.name.removesuffix(".asset.json") for path in sorted(output.glob("*.asset.json"))]
    if not names:
        return
    with TemporaryDirectory(prefix="cod4-react-sdk-") as folder:
        work = Path(folder)
        (work / "bin").mkdir()
        for path in (sdk / "bin").iterdir():
            if path.is_file() and (path.suffix.lower() == ".dll" or path.name.startswith("converter")):
                copy2(path, work / "bin" / path.name)
        copytree(sdk / "deffiles", work / "deffiles")
        for path in ("deffiles", "source_data", "texture_assets"):
            if (output / path).is_dir():
                copytree(output / path, work / path, dirs_exist_ok=True)
        (work / "raw").mkdir()
        (work / "main").mkdir()
        files = []
        for name in names:
            convert_material(work, name)
            for path in (f"materials/{name}", f"material_properties/{name}", f"images/{name}.iwi"):
                source = work / "raw" / path
                if not source.is_file():
                    raise ValueError(f"Converter output missing: {path}")
                files.append((source, output / "raw" / path))
        for source, destination in files:
            destination.parent.mkdir(parents=True, exist_ok=True)
            copy2(source, destination)
    print(f"Converted {len(names)} UI material(s) and textures for fastfile linking.")


def build(sdk, output):
    if sys.platform != "win32":
        raise ValueError("Automatic asset compilation uses the Windows CoD4 Mod Tools. Use the exported source files with your asset toolchain.")
    build_shaders(sdk, output)
    build_materials(sdk, output)


if __name__ == "__main__":
    try:
        build(Path(sys.argv[1]), Path(sys.argv[2]))
    except (OSError, ValueError) as error:
        raise SystemExit(str(error))

"""Make every app icon in src-tauri/icons from logo.svg.

Up to 24 px, and for the tray (tray.png), the bolder logo-small.svg is used, so
that the V stays readable when small. Needs Pillow and `npm ci`. Run: python scripts/icons.py
"""
import io
import pathlib
import shutil
import struct
import subprocess
import tempfile

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICONS = ROOT / "src-tauri" / "icons"
# Tauri takes the first layer for the window: 32 px stays in front.
LAYERS = [32, 16, 20, 24, 40, 48, 64, 256]
SMALL = 24
TRAY = 32  # Windows shrinks it to 16 px on a screen at 100%


def tauri_icon(*args: str) -> subprocess.Popen:
    return subprocess.Popen(["npx", "tauri", "icon", *args], cwd=ROOT, shell=True, stdout=subprocess.DEVNULL)


def layer(image: Image.Image) -> bytes:
    """One layer: PNG for 256 px, else a bitmap, which every Windows tool can read."""
    size = image.width
    if size == 256:
        out = io.BytesIO()
        image.save(out, "PNG", optimize=True)
        return out.getvalue()
    pixels = image.transpose(Image.Transpose.FLIP_TOP_BOTTOM).tobytes("raw", "BGRA")
    mask = bytes((size + 31) // 32 * 4 * size)  # the alpha channel does the work
    return struct.pack("<IiiHHIIiiII", 40, size, 2 * size, 1, 32, 0, len(pixels), 0, 0, 0, 0) + pixels + mask


def main() -> None:
    with tempfile.TemporaryDirectory() as temp:
        def sizes(small: bool) -> str:
            return ",".join(str(size) for size in LAYERS if (size <= SMALL) == small)

        runs = [
            tauri_icon("logo.svg", "--ios-color", "#615fff"),
            tauri_icon("logo.svg", "-p", sizes(False), "-o", temp),
            tauri_icon("logo-small.svg", "-p", sizes(True), "-o", temp),
            tauri_icon("logo-small.svg", "-p", str(TRAY), "-o", f"{temp}/tray"),
        ]
        if any([run.wait() for run in runs]):
            raise SystemExit("tauri icon failed")
        layers = []
        for size in LAYERS:
            with Image.open(pathlib.Path(temp) / f"{size}x{size}.png") as image:
                layers.append(layer(image.convert("RGBA")))
        shutil.copy(pathlib.Path(temp) / "tray" / f"{TRAY}x{TRAY}.png", ICONS / "tray.png")
    offset, directory = 6 + 16 * len(layers), b""
    for size, data in zip(LAYERS, layers):
        directory += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    (ICONS / "icon.ico").write_bytes(struct.pack("<HHH", 0, 1, len(layers)) + directory + b"".join(layers))


if __name__ == "__main__":
    main()

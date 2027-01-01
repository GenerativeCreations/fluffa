"""Cuts heads out of the paired exposures made by capture.cjs. Needs numpy, scipy and Pillow.

Usage: python3 scripts/portraits/cut.py CAPTURES OUTPUT [SIZE]
The game uses 128 pixel heads; the website's squads use client/public/portraits/large at 256.
"""
import glob
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from itertools import repeat

import numpy as np
from PIL import Image
from scipy import ndimage

SCALE = 3  # device pixels per page pixel in the captures
SIZE = 128


def load(path):
    return np.asarray(Image.open(path).convert("RGB")).astype(np.int16)


def cut_sheet(sheet, output, size=SIZE):
    base = sheet[:-5]
    white, black = load(f"{base}-ffffff.png"), load(f"{base}-000000.png")
    with open(sheet, encoding="utf-8") as handle:
        heads = json.load(handle)
    for head in heads:
        unit = head["unit"] * SCALE
        reach = int(unit * 1.75)
        top, left = int(head["y"] * SCALE), int(head["x"] * SCALE)

        def window(image):
            rows = np.clip(np.arange(top - reach, top + reach), 0, image.shape[0] - 1)
            columns = np.clip(np.arange(left - reach, left + reach), 0, image.shape[1] - 1)
            return image[np.ix_(rows, columns)]

        on_white, on_black = window(white), window(black)
        # Shirt and backdrop change between exposures; the animal does not.
        alpha = 1 - np.clip((on_white - on_black).mean(2) / 200, 0, 1)
        # Nothing below the chin belongs in the picture; cutting there first also frees hands and tails.
        alpha[reach + int(unit * 1.05):] = 0
        solid = alpha > .45
        # On small bodies a hand can touch the cheek by a few strands of fur: thin bridges below the mouth are cut.
        low = reach + int(unit * .38)
        opened = ndimage.binary_opening(solid, iterations=max(3, int(unit * .07)))
        solid[low:] = opened[low:]
        labels, _ = ndimage.label(solid)
        core = labels[reach - int(unit * .2):reach + int(unit * .3), reach - int(unit * .2):reach + int(unit * .2)]
        core = core[core > 0]
        if not len(core):
            raise SystemExit(f"No head found for {head['key']}")
        alpha = np.where(ndimage.binary_dilation(labels == np.bincount(core).argmax(), iterations=2), alpha, 0)
        color = np.where(alpha[..., None] > .02, on_black / np.maximum(alpha[..., None], .02), 0)
        image = Image.fromarray(np.dstack([np.clip(color, 0, 255), alpha * 255]).astype(np.uint8), "RGBA")
        x0, y0, x1, y1 = image.getchannel("A").point(lambda value: 255 * (value > 20)).getbbox()
        # Square crop: the whole width with ears and horns, chin on the bottom edge.
        y1 = min(y1, reach + int(unit * 1.05))
        side, middle = max(x1 - x0, y1 - y0), (x0 + x1) // 2
        image = image.crop((middle - side // 2, y1 - side, middle - side // 2 + side, y1)).resize((size, size), Image.LANCZOS)
        image.save(f"{output}/{head['key']}.webp", quality=76, method=6)


def main(captures, output, size=SIZE):
    os.makedirs(output, exist_ok=True)
    with ProcessPoolExecutor() as pool:
        list(pool.map(cut_sheet, sorted(glob.glob(f"{captures}/*.json")), repeat(output), repeat(int(size))))


if __name__ == "__main__":
    main(*sys.argv[1:4])

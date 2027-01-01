"""Assemble Blender-rendered capybara QA views. Requires Pillow; creates no art."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
directory = ROOT / "docs/art/renders"
views = [Image.open(directory / f"capybara-hero-{view}.png").convert("RGB") for view in ("front", "side", "back")]
width, height = views[0].size
assert all(view.size == (width, height) for view in views)
sheet = Image.new("RGB", (width * 3, height + 54), "#e7ecdf")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default(size=23)
for i, (view, label) in enumerate(zip(views, ("FRONT / THREE QUARTER", "SIDE", "BACK / THREE QUARTER"))):
    sheet.paste(view, (i * width, 0))
    draw.text((i * width + width / 2, height + 27), label, font=font, fill="#294536", anchor="mm")
sheet.save(directory / "capybara-hero-contact-sheet.png")
print(directory / "capybara-hero-contact-sheet.png")

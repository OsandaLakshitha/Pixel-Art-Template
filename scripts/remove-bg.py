"""Create a transparent cutout of the subject.
Usage: pip install "rembg[cpu]" pillow && python3 scripts/remove-bg.py [input] [output]
"""
import sys
from PIL import Image
from rembg import remove, new_session

src = sys.argv[1] if len(sys.argv) > 1 else "public/portrait-original.jpg"
dst = sys.argv[2] if len(sys.argv) > 2 else "public/portrait.png"
img = Image.open(src).convert("RGB")
img.thumbnail((1600, 1600))
session = new_session("isnet-general-use")
out = remove(img, session=session, alpha_matting=True,
             alpha_matting_foreground_threshold=240,
             alpha_matting_background_threshold=15,
             alpha_matting_erode_size=8)
out.save(dst)
print("saved", dst)

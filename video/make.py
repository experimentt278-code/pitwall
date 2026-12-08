#!/usr/bin/env python3
"""Render the Pitwall race-update video frames.

Two lessons are baked into the template, both from the hook research in
docs/marketing.md:

1. The first three seconds decide the rest. So the video opens on three fast
   frames (0.9s each) instead of one long title card: the claim, the proof,
   and the cost of not watching.
2. The claim has to land for a stranger with no context. The opener names the
   outcome, not the competition.

Usage: python3 make.py scenes.json out_dir
scenes.json: [{"kind": "terminal"|"bullets"|"card", "dur": 4.2, "caption": "spoken line", ...}]
  "caption" is burned in as the subtitle; on a card, "sub" is the small line under the big text.
"""
import json, sys, os, textwrap
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
BG = (14, 17, 22); PANEL = (22, 26, 33); FG = (230, 235, 240); DIM = (150, 160, 172)
GREEN = (61, 220, 151); AMBER = (240, 190, 90); RED = (240, 110, 110)
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"

def font(p, s): return ImageFont.truetype(p, s)

def base():
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    for x in range(0, W, 60): d.line([(x, 0), (x, H)], fill=(20, 24, 30))
    for y in range(0, H, 60): d.line([(0, y), (W, y)], fill=(20, 24, 30))
    return im, d

def subtitle(d, text, y=H - 190):
    f = font(SANS, 44); lines = []
    for para in text.split("\n"): lines += textwrap.wrap(para, 78)
    total = len(lines) * 56; top = y - (total // 2) + 20
    d.rectangle([80, top - 24, W - 80, top + total + 14], fill=(6, 8, 11))
    for i, l in enumerate(lines):
        tw = d.textlength(l, font=f)
        d.text(((W - tw) / 2, top + i * 56), l, font=f, fill=FG)

def header(d, tag, title):
    d.text((90, 70), tag, font=font(MONOB, 26), fill=GREEN)
    d.text((90, 112), title, font=font(BOLD, 58), fill=FG)

def terminal(d, lines, top=250, left=90):
    # 44px title bar + one line of top padding + the text + a real bottom pad,
    # so the last line never sits on the border (a two-line panel looked clipped).
    lh = 38; width = W - 180
    height = 64 + lh * len(lines) + 34
    d.rounded_rectangle([left, top, left + width, top + height], 18, fill=PANEL)
    d.rounded_rectangle([left, top, left + width, top + 44], 18, fill=(30, 35, 44))
    for i, c in enumerate([(240, 110, 110), (240, 190, 90), (61, 220, 151)]):
        d.ellipse([left + 24 + i * 30, top + 16, left + 38 + i * 30, top + 30], fill=c)
    y = top + 64
    for txt, col in lines:
        d.text((left + 34, y), txt, font=font(MONO, 28), fill=col); y += lh

def bullets(d, items, top=300):
    y = top
    for head, body in items:
        d.ellipse([110, y + 16, 134, y + 40], fill=GREEN)
        d.text((160, y), head, font=font(BOLD, 46), fill=FG); y += 62
        for l in textwrap.wrap(body, 72):
            d.text((160, y), l, font=font(SANS, 40), fill=DIM); y += 52
        y += 26

def card(d, big, sub=None, col=FG):
    f = font(BOLD, 86); f2 = font(SANS, 42)
    tw = d.textlength(big, font=f)
    d.text(((W - tw) / 2, 420), big, font=f, fill=col)
    if sub:
        for i, l in enumerate(textwrap.wrap(sub, 60)):
            w2 = d.textlength(l, font=f2)
            d.text(((W - w2) / 2, 560 + i * 58), l, font=f2, fill=DIM)

def render(spec, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    scenes = []
    for i, s in enumerate(spec, start=1):
        im, d = base()
        if s["kind"] == "terminal": header(d, s["tag"], s["title"]); terminal(d, [(t, tuple(c)) for t, c in s["lines"]])
        elif s["kind"] == "bullets": header(d, s["tag"], s["title"]); bullets(d, s["items"])
        elif s["kind"] == "card": card(d, s["big"], s.get("sub"), GREEN if s.get("green", True) else FG)
        if s.get("caption"): subtitle(d, s["caption"])
        p = os.path.join(out_dir, f"s{i:02d}.png"); im.save(p)
        scenes.append((p, s["dur"]))
    return scenes

def write_concat(scenes, path):
    with open(path, "w") as f:
        for p, dur in scenes:
            f.write(f"file '{p}'\nduration {dur}\n")
        f.write(f"file '{scenes[-1][0]}'\n")

if __name__ == "__main__":
    spec = json.load(open(sys.argv[1])); out = sys.argv[2]
    scenes = render(spec, out)
    write_concat(scenes, os.path.join(out, "concat.txt"))
    print(f"{len(scenes)} frames, {sum(d for _, d in scenes):.2f}s total")

# Cante launch video: 20 s, 1920x1080, 30 fps. Frames are drawn with Pillow and piped to ffmpeg.
import math, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

W, H, FPS, LEN = 1920, 1080, 30, 20.0
S = 2  # draw at 2x, then shrink, so shapes get smooth edges
OUT = sys.argv[1]

INTER = "/usr/share/fonts/opentype/inter/Inter-{}.otf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONO_B = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
_fonts = {}
def font(size, weight="Regular", mono=False):
    key = (size, weight, mono)
    if key not in _fonts:
        path = (MONO_B if weight == "Bold" else MONO) if mono else INTER.format(weight)
        _fonts[key] = ImageFont.truetype(path, size * S)
    return _fonts[key]

INK, MUTED, LINE, SOFT, BG = (17, 17, 17), (95, 95, 95), (229, 229, 229), (245, 245, 244), (255, 255, 255)
TERM, TERM_DIM, GREEN = (24, 24, 24), (140, 140, 140), (46, 160, 67)

def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ease(x): x = clamp(x); return 1 - (1 - x) ** 3
def ease_io(x): x = clamp(x); return 3 * x * x - 2 * x * x * x
def prog(t, start, dur): return clamp((t - start) / dur)
def mix(c1, c2, k): return tuple(int(a + (b - a) * k) for a, b in zip(c1, c2))

def text(d, xy, s, f, fill, anchor="la", alpha=1.0, bg=BG):
    if alpha <= 0: return
    d.text((xy[0] * S, xy[1] * S), s, font=f, fill=mix(bg, fill, alpha), anchor=anchor)

def rrect(d, box, r, fill=None, outline=None, width=1):
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 * S, y0 * S, x1 * S, y1 * S), r * S, fill=fill, outline=outline, width=width * S)

def width_of(s, f): return f.getlength(s) / S

def cursor(d, x, y, pressed=False):
    k = 0.85 if pressed else 1.0
    pts = [(0, 0), (0, 30), (8, 23), (14, 36), (19, 34), (13, 21), (24, 21)]
    pts = [((x + px * k) * S, (y + py * k) * S) for px, py in pts]
    d.polygon(pts, fill=INK, outline=BG)
    d.line(pts + [pts[0]], fill=BG, width=2 * S)

# ---------- scenes ----------

def scene_title(d, t):
    headline = "Let AI agents sign up for your app."
    words = headline.split(" ")
    f = font(84, "Bold")
    total = width_of(headline, f)
    x = (W - total) / 2
    for i, w in enumerate(words):
        k = ease(prog(t, 0.25 + i * 0.12, 0.5))
        text(d, (x, 470 + (1 - k) * 24), w, f, INK, alpha=k)
        x += width_of(w + " ", f)
    k = ease(prog(t, 1.5, 0.6))
    text(d, (W / 2, 600 + (1 - k) * 12), "No signup form. No human login.", font(40), MUTED, "ma", k)
    k = ease(prog(t, 0.0, 0.5))
    text(d, (W / 2, 360), "Cante", font(36, "Bold"), INK, "ma", k)

PROMPT = ("Visit http://localhost:3000/auth.md. As a guest agent, discover the service, register and "
          "authenticate using the documented flow, then read the product info and create and retrieve "
          "a harmless sandbox preview.")

def wrap(s, f, maxw):
    lines, line = [], ""
    for w in s.split(" "):
        test = (line + " " + w).strip()
        if width_of(test, f) > maxw and line: lines.append(line); line = w
        else: line = test
    return lines + [line]

def browser_frame(d, box, url):
    x0, y0, x1, y1 = box
    rrect(d, box, 18, fill=BG, outline=LINE, width=2)
    d.line((x0 * S, (y0 + 64) * S, x1 * S, (y0 + 64) * S), fill=LINE, width=2 * S)
    for i, c in enumerate([(236, 106, 94), (244, 191, 79), (97, 197, 84)]):
        cx, cy = x0 + 32 + i * 26, y0 + 32
        d.ellipse(((cx - 8) * S, (cy - 8) * S, (cx + 8) * S, (cy + 8) * S), fill=c)
    rrect(d, (x0 + 140, y0 + 14, x1 - 140, y0 + 50), 10, fill=SOFT)
    text(d, ((x0 + x1) / 2, y0 + 22), url, font(20), MUTED, "ma")

def caption(d, t, start, end, s):
    k = ease(prog(t, start, 0.4)) * (1 - ease(prog(t, end - 0.3, 0.3)))
    text(d, (W / 2, 1000), s, font(30, "Medium"), INK, "ma", k)

def scene_browser(d, t):
    # t runs 0..3.8 within this scene
    slide = ease(prog(t, 0, 0.6))
    oy = (1 - slide) * 80
    box = (360, 110 + oy, 1560, 930 + oy)
    browser_frame(d, box, "localhost:3000/login")
    cx = 960
    text(d, (cx, 230 + oy), "Cante", font(30, "Bold"), INK, "ma")
    text(d, (cx, 310 + oy), "Try it with your agent", font(56, "Bold"), INK, "ma")
    text(d, (cx, 395 + oy), "Your agent makes its own limited account and does a small test task.",
         font(24), MUTED, "ma")
    # Log in button
    click1 = 1.5
    pressed = 1.45 < t < 1.62
    bw, bh = 360, 72
    bx0, by0 = cx - bw / 2, 460 + oy
    rrect(d, (bx0 + (4 if pressed else 0), by0 + (3 if pressed else 0), bx0 + bw - (4 if pressed else 0),
              by0 + bh - (3 if pressed else 0)), 12, fill=INK)
    text(d, (cx, by0 + 22), "Log in with AI agent", font(26, "Medium"), BG, "ma", bg=INK)
    # prompt panel
    k = ease(prog(t, click1 + 0.1, 0.5))
    if k > 0:
        py0 = 570 + oy
        ph = 230 * k
        rrect(d, (440, py0, 1480, py0 + ph), 14, fill=SOFT)
        if k > 0.6:
            a = clamp((k - 0.6) / 0.4)
            text(d, (472, py0 + 26), "Copy this and paste it into your agent. It does the rest.",
                 font(22, "Medium"), INK, alpha=a, bg=SOFT)
            for i, line in enumerate(wrap(PROMPT, font(20, mono=True), 820)):
                text(d, (472, py0 + 76 + i * 34), line, font(20, mono=True), MUTED, alpha=a, bg=SOFT)
            copied = t > 3.0
            lab = "Copied" if copied else "Copy"
            rrect(d, (1340, py0 + 18, 1456, py0 + 62), 10, fill=INK if copied else BG, outline=INK, width=2)
            text(d, (1398, py0 + 28), lab, font(20, "Medium"), BG if copied else INK, "ma",
                 alpha=a, bg=INK if copied else BG)
    # cursor path: start low right, go to button, then to Copy
    p1 = ease_io(prog(t, 0.5, 0.9))
    p2 = ease_io(prog(t, 2.2, 0.7))
    sx, sy = 1300, 880
    tx1, ty1 = cx + 40, by0 + 40
    tx2, ty2 = 1405, 570 + oy + 45
    x = sx + (tx1 - sx) * p1 + (tx2 - tx1) * p2
    y = sy + (ty1 - sy) * p1 + (ty2 - ty1) * p2
    cursor(d, x, y, pressed or 2.92 < t < 3.08)
    caption(d, t, 0.3, 3.8, "1. Copy the prompt")

STEPS = [
    ("GET", "/auth.md", "200", "How an AI agent gets its own restricted account"),
    ("POST", "/agent/identity  {\"type\":\"anonymous\"}", "200", "registration_id: agent_1213b3…   identity_assertion: (hidden)"),
    ("POST", "/oauth2/token", "200", "access_token: (hidden)   scope: product:read sandbox:preview"),
    ("GET", "/api/product", "200", "{\"name\":\"Cante demo\", \"pricing\":[{\"usd\":0 …}]}"),
    ("POST", "/api/previews  {\"prompt\":\"Test agent onboarding\"}", "201", "status: complete   output: Fixture preview for: Test agent onboarding"),
]

def scene_terminal(d, t):
    # t runs 0..9 within this scene
    slide = ease(prog(t, 0, 0.5))
    oy = (1 - slide) * 80
    x0, y0, x1, y1 = 260, 90 + oy, 1660, 950 + oy
    rrect(d, (x0, y0, x1, y1), 18, fill=TERM)
    for i, c in enumerate([(236, 106, 94), (244, 191, 79), (97, 197, 84)]):
        cx, cy = x0 + 32 + i * 26, y0 + 32
        d.ellipse(((cx - 8) * S, (cy - 8) * S, (cx + 8) * S, (cy + 8) * S), fill=c)
    text(d, ((x0 + x1) / 2, y0 + 20), "your agent", font(20), TERM_DIM, "ma", bg=TERM)
    if t > 1.0:
        rrect(d, (x1 - 210, y0 + 14, x1 - 24, y0 + 50), 10, fill=(50, 50, 50))
        text(d, (x1 - 117, y0 + 21), "real responses", font(19, "Medium"), (220, 220, 220), "ma", bg=(50, 50, 50))
    fm, fmb = font(23, mono=True), font(23, "Bold", mono=True)
    lx, ly = x0 + 48, y0 + 92
    # pasted prompt
    a = ease(prog(t, 0.4, 0.3))
    text(d, (lx, ly), ">", fmb, (230, 230, 230), alpha=a, bg=TERM)
    shown = PROMPT[: int(len(PROMPT) * ease(prog(t, 0.45, 0.35)))]
    for i, line in enumerate(wrap(shown, fm, 1240)[:2]):
        text(d, (lx + 30, ly + i * 34), line + ("…" if i == 1 and len(shown) > 140 else ""), fm, (230, 230, 230), bg=TERM)
    ly += 100
    for i, (verb, path, code, note) in enumerate(STEPS):
        start = 1.2 + i * 1.25
        if t < start: break
        req = f"{verb} {path}"
        n = int(len(req) * ease(prog(t, start, 0.45)))
        text(d, (lx, ly), req[:n], fm, (230, 230, 230), bg=TERM)
        k = ease(prog(t, start + 0.55, 0.3))
        if k > 0:
            text(d, (lx, ly + 36), code, fmb, GREEN, alpha=k, bg=TERM)
            text(d, (lx + 70, ly + 36), note, fm, TERM_DIM, alpha=k, bg=TERM)
        ly += 100
    k = ease(prog(t, 7.7, 0.4))
    if k > 0:
        text(d, (lx, ly + 6), "Done. Signed up and made a preview with no human login.", fmb,
             (240, 240, 240), alpha=k, bg=TERM)
    caption(d, t, 0.3, 9.0, "2. Paste it into your agent")

def scene_result(d, t):
    # t runs 0..2.4
    cx, cy, r = 960, 380, 70
    k = ease(prog(t, 0, 0.4))
    rr = r * k
    d.ellipse(((cx - rr) * S, (cy - rr) * S, (cx + rr) * S, (cy + rr) * S), fill=GREEN)
    ck = ease(prog(t, 0.3, 0.45))
    if ck > 0:
        p = [(cx - 32, cy + 2), (cx - 8, cy + 26), (cx + 34, cy - 22)]
        seg1 = min(1, ck * 2); seg2 = clamp(ck * 2 - 1)
        pts = [p[0], (p[0][0] + (p[1][0] - p[0][0]) * seg1, p[0][1] + (p[1][1] - p[0][1]) * seg1)]
        if seg2 > 0:
            pts.append((p[1][0] + (p[2][0] - p[1][0]) * seg2, p[1][1] + (p[2][1] - p[1][1]) * seg2))
        d.line([(x * S, y * S) for x, y in pts], fill=BG, width=12 * S, joint="curve")
    k = ease(prog(t, 0.5, 0.5))
    text(d, (W / 2, 500 + (1 - k) * 16), "Your agent has its own account.", font(68, "Bold"), INK, "ma", k)
    for i, s in enumerate(["Only the scopes you allow, like product:read",
                           "A person can approve more later with a 6-digit code"]):
        k = ease(prog(t, 0.9 + i * 0.25, 0.45))
        text(d, (W / 2, 620 + i * 56 + (1 - k) * 10), s, font(32), MUTED, "ma", k)

def scene_end(d, t):
    k = ease(prog(t, 0, 0.5))
    text(d, (W / 2, 390 + (1 - k) * 20), "Cante", font(120, "Bold"), INK, "ma", k)
    k = ease(prog(t, 0.25, 0.5))
    text(d, (W / 2, 560), "Free and open source. Runs inside your app.", font(40), MUTED, "ma", k)
    k = ease(prog(t, 0.5, 0.5))
    if k > 0:
        s = "github.com/canteio/cante"
        f = font(34, "Medium", mono=False)
        w = width_of(s, f)
        rrect(d, (W / 2 - w / 2 - 28, 650, W / 2 + w / 2 + 28, 720), 14, fill=mix(BG, SOFT, k))
        text(d, (W / 2, 665), s, f, INK, "ma", k, bg=SOFT)

SCENES = [(0.0, 3.2, scene_title), (3.2, 7.0, scene_browser), (7.0, 16.0, scene_terminal),
          (16.0, 18.4, scene_result), (18.4, 20.0, scene_end)]
FADE = 0.25

def frame(t):
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)
    for start, end, fn in SCENES:
        if start <= t < end:
            fn(d, t - start)
            # fade out at the end of each scene (not the last)
            if fn is not scene_end:
                out = prog(t, end - FADE, FADE)
                if out > 0:
                    veil = Image.new("RGB", img.size, BG)
                    img = Image.blend(img, veil, ease_io(out))
            break
    return img.resize((W, H), Image.LANCZOS)

ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                       "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow",
                       "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT],
                      stdin=subprocess.PIPE)
only = [float(a) for a in sys.argv[2:]]
if only:
    for t in only: frame(t).save(f"still_{t:05.2f}.png")
    ff.stdin.close(); ff.kill(); sys.exit()
for i in range(int(LEN * FPS)):
    ff.stdin.write(frame(i / FPS).tobytes())
ff.stdin.close(); ff.wait()

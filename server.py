"""iPolutWise web app server.

Serves the app in ./public and two endpoints that call Claude:
  POST /api/scan  {image: <base64 JPEG>, tier: "default"|"complex"} -> {regions: [...]}
  POST /api/chat  {messages: [{role, content}, ...]}                 -> {text}
  GET  /api/health                                                  -> {ok, claude}

Credentials: set ANTHROPIC_API_KEY (or run `ant auth login` on your own machine).
Run: python3 server.py   (PORT defaults to 8765)
"""
import base64
import json
import mimetypes
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import anthropic

HERE = Path(__file__).resolve().parent
PUBLIC = HERE / "public"
MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")
MAX_BODY = 10 * 1024 * 1024
RATE = int(os.environ.get("RATE_LIMIT_PER_10_MIN", "40"))  # requests per IP per 10 minutes
MATERIALS = {"wood", "metal", "plastic", "glass", "fabric", "paper", "wall", "ceiling", "stone", "plant", "food", "other"}

SCAN_PROMPT = """You are a material segmentation model. Look at the photo and outline every visible surface, then name the material it is made of, judging from how it looks (texture, sheen, edges), not just what the object usually is. A metal desk is metal even though most desks are wood.

Materials (use exactly these ids): wood, metal, plastic, glass, fabric, paper, wall (painted wall or drywall), ceiling (ceiling tiles and light fixtures), stone (stone, tile, ceramic, concrete), plant (living plants), food, other (people, pets, screens' displayed image, unclear). Carpet, rugs, upholstery, curtains and clothes are fabric. Laminate flooring is plastic unless it clearly looks like real wood. Foam and synthetic rubber count as plastic.

Return JSON only, no prose:
{"regions":[{"label":"short name, e.g. desk top","material":"wood","polymer":"","conf":0.8,"points":[[x,y],...]}]}

Rules:
- Coordinates are integers from 0 to 1000: x across the image width, y down the image height. (0,0) is the top-left corner.
- Cover the whole image. List large background surfaces first (walls, floor, ceiling, windows), then furniture, then small objects. Later regions are drawn on top of earlier ones.
- Each polygon has 4 to 24 points that trace the outline tightly. Use more points for curved or irregular shapes.
- Give 12 to 40 regions. Give separate regions for things made of different materials, e.g. a chair's fabric seat and its metal legs.
- label names the actual item, e.g. "food container", "kettle", "sofa cushion", "carpet".
- For plastic and fabric regions, polymer is your best guess of the plastic: PP, PE, PET, PS, PVC, Nylon, Polyester, Acrylic, Polyester-cotton, or "" if you can't tell. Leave it "" for other materials.
- conf is how sure you are of the material, 0 to 1."""

LIVE_NOTE = "\n- This is a frame from a live camera view, so answer fast: give 8 to 20 regions with 4 to 12 points each."

CHAT_SYSTEM = (
    "You are the helper inside iPolutWise, a household pollution app with four screens: material detection, "
    "usage variables, a microplastic release estimate, and a home dashboard with radon and microplastic readings. "
    "Answer in 2 to 5 short sentences of plain language. Be careful with health claims: say when evidence is limited, "
    "and suggest a professional for radon above action levels. The user's first message includes the dashboard's "
    "current values as data."
)

try:
    client = anthropic.Anthropic()
    client_error = None
except Exception as e:  # no credentials found
    client, client_error = None, str(e)

_hits, _lock = {}, threading.Lock()


def allowed(ip):
    now = time.time()
    with _lock:
        q = [t for t in _hits.get(ip, []) if now - t < 600]
        if len(q) >= RATE:
            _hits[ip] = q
            return False
        q.append(now)
        _hits[ip] = q
        return True


def ask(messages, effort, system=None):
    kwargs = dict(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": effort},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=messages,
    )
    if system:
        kwargs["system"] = system
    r = client.beta.messages.create(**kwargs)
    if r.stop_reason == "refusal":
        raise ValueError("refused")
    return "".join(b.text for b in r.content if b.type == "text")


def parse_regions(text):
    m = re.search(r"\{.*\}", text, re.S)
    data = json.loads(m.group(0)) if m else {}
    out = []
    for r in data.get("regions", []):
        pts = r.get("points")
        if r.get("material") in MATERIALS and isinstance(pts, list) and len(pts) >= 3:
            out.append({
                "label": str(r.get("label", ""))[:60],
                "material": r["material"],
                "polymer": str(r.get("polymer", ""))[:20],
                "conf": float(r.get("conf", 0.5)) if isinstance(r.get("conf"), (int, float)) else 0.5,
                "points": [[float(p[0]), float(p[1])] for p in pts if isinstance(p, list) and len(p) == 2],
            })
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "iPolutWise"

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        try:
            self._send_json(code, body)
        except (BrokenPipeError, ConnectionResetError):
            print("client disconnected before the answer was sent", flush=True)

    def _send_json(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        if path == "/api/health":
            return self.send_json(200, {"ok": True, "claude": client is not None, "model": MODEL})
        if path == "/":
            path = "/index.html"
        f = (PUBLIC / path.lstrip("/")).resolve()
        if PUBLIC not in f.parents or not f.is_file():
            self.send_error(404)
            return
        data = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(f.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_HEAD(self):  # health checks and link previews
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()

    def do_POST(self):
        if self.path not in ("/api/scan", "/api/chat"):
            return self.send_json(404, {"error": "not_found"})
        if client is None:
            return self.send_json(503, {"error": "no_key", "message": "The server has no Claude credentials. Set ANTHROPIC_API_KEY."})
        ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
        if not allowed(ip):
            return self.send_json(429, {"error": "rate_limited"})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            return self.send_json(413, {"error": "too_large"})
        try:
            body = json.loads(self.rfile.read(n))
        except Exception:
            return self.send_json(400, {"error": "bad_json"})
        try:
            if self.path == "/api/scan":
                t0 = time.time()
                img = body.get("image", "")
                base64.b64decode(img[:100] + "=" * (-len(img[:100]) % 4))  # sanity check
                effort = "high" if body.get("tier") == "complex" else "low"
                prompt = SCAN_PROMPT + (LIVE_NOTE if body.get("live") else "")
                text = ask([{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": img}},
                    {"type": "text", "text": prompt},
                ]}], effort)
                regions = parse_regions(text)
                print(f"scan: {len(regions)} regions in {time.time() - t0:.1f}s (effort {effort}, live {bool(body.get('live'))})", flush=True)
                if not regions:
                    return self.send_json(502, {"error": "empty"})
                return self.send_json(200, {"regions": regions})
            msgs = [m for m in body.get("messages", []) if m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)][-12:]
            if not msgs or msgs[-1]["role"] != "user":
                return self.send_json(400, {"error": "bad_messages"})
            while msgs and msgs[0]["role"] != "user":
                msgs.pop(0)
            msgs = [{"role": m["role"], "content": m["content"][:6000]} for m in msgs]
            return self.send_json(200, {"text": ask(msgs, "low", CHAT_SYSTEM)})
        except anthropic.RateLimitError:
            return self.send_json(429, {"error": "rate_limited"})
        except anthropic.AuthenticationError:
            return self.send_json(503, {"error": "no_key", "message": "The Claude API key was rejected."})
        except anthropic.APIStatusError as e:
            return self.send_json(502, {"error": "api_error", "message": f"Claude API error {e.status_code}"})
        except anthropic.APIConnectionError:
            return self.send_json(502, {"error": "api_error", "message": "Could not reach the Claude API."})
        except ValueError as e:
            return self.send_json(502, {"error": "invalid_json" if str(e) != "refused" else "refused"})
        except Exception as e:  # e.g. no credentials could be resolved
            print("Claude call failed:", type(e).__name__, e)
            return self.send_json(503, {"error": "no_key", "message": "The server could not call Claude. Check its credentials."})

    def log_message(self, fmt, *args):
        if any("/api/" in str(a) for a in args) or fmt.startswith("code"):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8765"))
    if client_error:
        print("Warning: no Claude credentials (" + client_error + "). The app loads, but scanning and chat won't work.")
    print(f"iPolutWise running on http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()

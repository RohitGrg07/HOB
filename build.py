import argparse
import base64
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--standalone", action="store_true", help="Build for your own Cloudflare account.")
args = parser.parse_args()

here = Path(__file__).resolve().parent
app = here / "web"
assets = {
    "/": ["text/html; charset=utf-8","index.html"],
    "/staff": ["text/html; charset=utf-8","staff.html"],
    "/staff-bill.js": ["text/javascript; charset=utf-8","staff-bill.js"],
    "/dining-floor.mjs": ["text/javascript; charset=utf-8","dining-floor.mjs"],
    "/three.module.min.js": ["text/javascript; charset=utf-8","three.module.min.js"],
    "/staff.js": ["text/javascript; charset=utf-8","staff.js"],
    "/qr.js": ["text/javascript; charset=utf-8","qr.js"],
    "/app.js": ["text/javascript; charset=utf-8","app.js"],
    "/style.css": ["text/css; charset=utf-8","style.css"],
}
for route, (kind, name) in assets.items():
    assets[route] = [kind,(app / name).read_text(encoding="utf-8-sig")]
image_files = ("hob-logo.jpg",)
for filename in image_files:
    assets["/"+filename] = ["image/webp" if filename.endswith(".webp") else "image/jpeg", base64.b64encode((app / filename).read_bytes()).decode("ascii")]
menu = json.loads((app / "menu.json").read_text(encoding="utf8"))
worker = (here / "worker.mjs").read_text(encoding="utf-8-sig")
out = here / ("dist/standalone/index.mjs" if args.standalone else "dist/server/index.js")
runtime_env = (
    "{...env, TRUST_SITE_OWNER:false}" if args.standalone else
    "{...env, TRUST_SITE_OWNER:true, PUBLIC_ORIGIN:'https://tablefire-restaurant-611.astuterobin32.chatgpt.site'}"
)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(
    f"const menu={json.dumps(menu)};\nconst assets={json.dumps(assets)};\n{worker}\n"
    "for (const entry of Object.values(assets)) if (entry[0].startsWith('image/')) entry[1] = Uint8Array.from(atob(entry[1]), char => char.charCodeAt(0));\n"
    "export default {fetch(request, env) {"
    f"  return route(request, {runtime_env}, assets, menu);"
    "}};\n",
    encoding="utf8")

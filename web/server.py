"""Launch Tablefire with Node.js 22 or later."""
from pathlib import Path
import subprocess

if __name__ == "__main__":
    script = Path(__file__).with_name("local.mjs")
    raise SystemExit(subprocess.call(["node","--experimental-sqlite",str(script)]))

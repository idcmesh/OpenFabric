"""Run the built local CLI with Python 3 and its standard library."""
import json
from pathlib import Path
import subprocess

cli = Path(__file__).resolve().parents[1] / "dist" / "cli.js"
for platform in ("H100", "H200", "B200", "B300"):
    output = subprocess.check_output(
        ["node", str(cli), "--gpu", platform, "--count", "1024", "--json"], text=True
    )
    report = json.loads(output)
    print(platform, report["status"], report["stats"]["modules"], report["power"]["typical"])

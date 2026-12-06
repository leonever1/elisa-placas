"""Build the Chrome extension and a QR code for this installation."""
import base64
import io
import json
import sys
import zipfile
from pathlib import Path

from PIL import Image
from reportlab.graphics.barcode.qr import QrCodeWidget

root = Path(__file__).resolve().parents[1]
origin = sys.argv[1]
extension = root / "extension"
manifest = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))
manifest["host_permissions"] = [origin + "/*"]
service_worker = manifest["background"]["service_worker"]
script = (extension / service_worker).read_text(encoding="utf-8")
out = root / "dist"
out.mkdir(exist_ok=True)
with zipfile.ZipFile(out / "extension-elisa.zip", "w", zipfile.ZIP_DEFLATED) as archive:
    archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    archive.writestr(service_worker, script.replace("http://localhost:8787", origin))
    for name in set(manifest["icons"].values()):
        archive.write(extension / name, name)

qr = QrCodeWidget(origin + "/celular").qr
qr.make()
modules = qr.getModuleCount()
quiet = 4
size = modules + 2 * quiet
img = Image.new("1", (size, size), 1)
for y in range(modules):
    for x in range(modules):
        if qr.isDark(y, x):
            img.putpixel((quiet + x, quiet + y), 0)
buf = io.BytesIO()
img.resize((size * 6, size * 6), Image.Resampling.NEAREST).save(buf, format="PNG")
print(base64.b64encode(buf.getvalue()).decode("ascii"))

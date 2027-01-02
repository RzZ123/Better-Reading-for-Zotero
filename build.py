"""Reproducible XPI build, using only the Python standard library."""
from pathlib import Path
import json, zipfile, hashlib
base = Path(__file__).resolve().parent
source = base / "src"
out = base / "build"
out.mkdir(exist_ok=True)
read = lambda file: (source / file).read_text(encoding="utf-8")
manifest = json.loads(read("manifest.json"))
script = '"use strict";\n'
for key, file in [("TEMPLATE","panel.html"),("SHEET","panel.css"),("MARK","icon.svg")]:
    script += "const " + key + " = " + json.dumps(read(file), ensure_ascii=False) + ";\n"
vendor = base / "vendor"
versions = json.loads((vendor / "versions.json").read_text())
notices = []
for name, code_name in [("katex", "Typesetter"), ("markdown-it", "Markdown")]:
    meta = versions[name]
    payload = (vendor / (name+".min.js")).read_bytes()
    if hashlib.sha256(payload).hexdigest() != meta["sha256"]:
        raise ValueError("Unexpected vendor file: "+name)
    data = payload.decode().split("//# sourceMappingURL=")[0]
    notices.append(name+" "+meta["version"]+" · "+meta["url"]+"\n"+(vendor/(name+"-LICENSE.txt")).read_text())
    script += "\nconst "+code_name+" = (()=>{const module={exports:{}};const exports=module.exports;\n"+data+"\n;return module.exports;})();\n"
for file in ["core.js","services.js","translate-math.js","translate.js","chatgpt.js","zotero.js","search.js","continuity.js","archive.js","live.js","pdf.js","reading.js","rich.js","chat-copy.js","panel.js","settings.js","workspace.js","library.js","topics.js","library-sets.js","launcher.js","bootstrap.js"]:
    script += "\n// " + file + "\n" + read(file) + "\n"
dest = out / ("Paperleaf-" + manifest["version"] + ".xpi")
with zipfile.ZipFile(dest, "w") as z:
    for path, data in [("manifest.json",read("manifest.json")), ("icon.svg", read("icon.svg")), ("bootstrap.js", script), ("THIRD-PARTY-NOTICES.txt", "\n\n".join(notices))]:
        entry = zipfile.ZipInfo(path, date_time=(2026, 1, 1, 0, 0, 0))
        entry.external_attr = 0o100644 << 16
        z.writestr(entry, data.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)
print(dest)

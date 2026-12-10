#!/bin/sh
# Pone la fecha y hora actual como version en cada enlace a css y js.
# Córrelo ANTES de subir a GitHub cada vez que cambies algo.
# Con esto nadie tiene que hacer Ctrl+Shift+R: el navegador ve una
# direccion distinta y se baja el archivo nuevo solo.
python3 - <<'PY'
import re, pathlib, datetime
V = datetime.datetime.now().strftime("%Y%m%d%H%M")
def versionar(t):
    t = re.sub(r'(from\s+")(\./(?:js/)?[\w.-]+\.js)(\?v=\d+)?(")', lambda m: m.group(1)+m.group(2)+"?v="+V+m.group(4), t)
    t = re.sub(r'(archivo:\s*")(\./js/[\w.-]+\.js)(\?v=\d+)?(")', lambda m: m.group(1)+m.group(2)+"?v="+V+m.group(4), t)
    t = re.sub(r'(href="(?:css/)[\w.-]+\.css)(\?v=\d+)?(")', lambda m: m.group(1)+"?v="+V+m.group(3), t)
    t = re.sub(r'(src="js/config\.js)(\?v=\d+)?(")', lambda m: m.group(1)+"?v="+V+m.group(3), t)
    return t
for f in ["app.html","index.html"] + [str(p) for p in pathlib.Path("js").glob("*.js")]:
    p = pathlib.Path(f); t = p.read_text(encoding="utf8"); n = versionar(t)
    if n != t: p.write_text(n, encoding="utf8"); print("versionado:", f)
print("VERSION =", V)
PY

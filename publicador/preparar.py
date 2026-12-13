#!/usr/bin/env python3
"""Pasa un plan de redes (el que arma Claude cada quincena) a la agenda del publicador.

Uso (desde la raíz del repo):
    python3 publicador/preparar.py RUTA_DEL_PLAN

El plan tiene que tener:
    posts/<carpeta>/lamina-1.png ... lamina-N.png   (carruseles; 1 sola lámina = foto)
    historias/AAAA-MM-DD_N_HHMM.png                  (historias; la hora sale del nombre)
    plan.json                                        textos y horarios de las publicaciones:
        {"publicaciones": [{"carpeta": "pub30-...", "fecha": "2027-01-05 19:30",
                            "texto": "...", "alt": ["lámina 1", "lámina 2", ...]}]}

Convierte todo a JPEG (Instagram no acepta PNG) en ig/AAAA-MM/ y agrega las piezas a
publicador/agenda.json sin duplicar. Después: revisar, commit, push y merge a main para que
Vercel publique las imágenes antes de su hora.
"""
import json, re, sys
from pathlib import Path
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
AGENDA = RAIZ / "publicador" / "agenda.json"
HISTORIA = re.compile(r"^(\d{4}-\d{2}-\d{2})_(\d+)_(\d{2})(\d{2})\.(png|jpe?g)$", re.I)


def a_jpeg(origen: Path, destino: Path):
    destino.parent.mkdir(parents=True, exist_ok=True)
    im = Image.open(origen)
    if im.mode != "RGB":
        fondo = Image.new("RGB", im.size, (255, 255, 255))
        fondo.paste(im, mask=im.convert("RGBA").split()[-1])
        im = fondo
    im.save(destino, "JPEG", quality=90, progressive=True)
    return destino.relative_to(RAIZ).as_posix()


def main(plan: Path):
    agenda = json.loads(AGENDA.read_text(encoding="utf-8"))
    ids = {p["id"] for p in agenda["piezas"]}
    nuevas = []

    datos = json.loads((plan / "plan.json").read_text(encoding="utf-8"))
    for pub in datos.get("publicaciones", []):
        carpeta = plan / "posts" / pub["carpeta"]
        laminas = sorted(carpeta.glob("lamina-*.*"), key=lambda f: int(re.findall(r"\d+", f.stem)[0]))
        if not laminas:
            sys.exit(f"No hay láminas en {carpeta}")
        mes = pub["fecha"][:7]
        pid = re.sub(r"[^a-z0-9._-]", "-", pub["carpeta"].lower())
        if pid in ids:
            continue
        imgs = [a_jpeg(f, RAIZ / "ig" / mes / pid / f"{f.stem}.jpg") for f in laminas]
        pieza = {"id": pid, "tipo": "carrusel" if len(imgs) > 1 else "foto", "fecha": pub["fecha"], "texto": pub["texto"]}
        if len(imgs) > 1:
            pieza["imagenes"] = imgs
        else:
            pieza["imagen"] = imgs[0]
        if pub.get("alt"):
            pieza["alt"] = pub["alt"]
        nuevas.append(pieza)

    for f in sorted((plan / "historias").glob("*")):
        m = HISTORIA.match(f.name)
        if not m:
            continue
        dia, n, hh, mm = m.group(1), m.group(2), m.group(3), m.group(4)
        pid = f"historia-{dia}-{n}"
        if pid in ids:
            continue
        img = a_jpeg(f, RAIZ / "ig" / dia[:7] / "historias" / f"{dia}_{n}_{hh}{mm}.jpg")
        nuevas.append({"id": pid, "tipo": "historia", "fecha": f"{dia} {hh}:{mm}", "imagen": img})

    agenda["piezas"].extend(nuevas)
    agenda["piezas"].sort(key=lambda p: p["fecha"])
    AGENDA.write_text(json.dumps(agenda, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Agregadas {len(nuevas)} piezas. Validá con: node publicador/publicar.mjs simular")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())

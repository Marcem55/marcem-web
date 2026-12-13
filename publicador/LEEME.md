# Publicador de Instagram de MARCEM

Publica solo en @marcem.digital las historias, carruseles y fotos de `agenda.json` cuando llega su hora,
con la API oficial de Instagram. Los reels con voz se siguen publicando a mano.

## Cómo funciona

1. Las imágenes van en `ig/AAAA-MM/` (JPEG: Instagram no acepta PNG). Vercel las sirve en `https://marcem.com.ar/ig/...`,
   que es de donde Instagram las descarga. Llevan `noindex` para que Google no las indexe.
2. `agenda.json` lista cada pieza con su fecha en hora de Argentina (`"2027-01-05 19:30"`).
3. La tarea `.github/workflows/instagram-publicar.yml` corre cada 15 minutos en GitHub Actions (gratis en repo público),
   publica lo que ya llegó a su hora y anota el resultado en la rama `ig-estado` (`estado.json`).
   Una pieza puede salir hasta unos 20 minutos después de su hora por las demoras de GitHub.
4. `.github/workflows/instagram-token.yml` renueva el token cada lunes (dura 60 días).

Reglas de seguridad:
- El token de Instagram está solo en los secretos de GitHub (`IG_TOKEN`). Nunca en el repo, en el navegador ni en el chat.
- Si algo falla (3 intentos) o una pieza queda más de 12 horas atrasada, no se publica sola y GitHub manda un mail.
- Máximo 6 piezas por corrida, para que un error en la agenda no llene el perfil.
- `publicador/` y `.github/` no se suben a marcem.com.ar (`.vercelignore`).

## Cargar un plan nuevo (lo hace Claude en cada quincena)

```bash
python3 publicador/preparar.py /mnt/project-files/redes/plan-XXXX/   # convierte a JPEG y suma a la agenda
node publicador/publicar.mjs simular                                  # valida la agenda
IG_AHORA="2027-01-05 19:40" node publicador/publicar.mjs simular      # qué saldría a esa hora
node --test publicador/test/*.test.mjs
```

El plan necesita `posts/<carpeta>/lamina-N.png`, `historias/AAAA-MM-DD_N_HHMM.png` y un `plan.json` con el texto,
la fecha y el texto alternativo de cada publicación (ver el encabezado de `preparar.py`).
Después: PR, merge a `main` y esperar que Vercel publique las imágenes **antes** de la primera hora programada.

## Cambiar o sacar algo ya programado

- Mover de hora: editar `fecha` en `agenda.json` y hacer merge a `main`.
- Sacar: borrar la pieza de `agenda.json`.
- Pausar todo: en GitHub, Actions → "Instagram · publicar" → ⋯ → Disable workflow.

## Probar sin publicar

GitHub → Actions → "Instagram · publicar" → Run workflow → modo `verificar`: revisa token, tipo de cuenta, cupo
(100 publicaciones por día) y que todas las imágenes pendientes estén online.

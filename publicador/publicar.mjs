#!/usr/bin/env node
// Publicador de Instagram de MARCEM.
// Lee publicador/agenda.json y publica en @marcem.digital lo que ya llegó a su hora.
//
// Modos (primer argumento):
//   publicar   publica lo que toca (lo usa la tarea programada de GitHub)
//   verificar  revisa token, cuenta, cupo y que todas las imágenes pendientes estén online. No publica nada.
//   simular    muestra qué publicaría ahora, sin tocar Instagram. Acepta IG_AHORA="2027-01-05 19:40".
//   renovar    renueva el token de 60 días y lo deja en el archivo IG_TOKEN_NUEVO (solo en GitHub Actions).
//
// Variables de entorno: IG_TOKEN (secreto), IG_ESTADO (ruta del estado), IG_ESTADO_GIT=1 (guarda cada
// publicación con un commit en esa carpeta), IG_BASE_URL (por defecto https://marcem.com.ar/).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { crearCliente } from './ig.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const VENTANA_HORAS = 12;      // pasado este tiempo, una pieza atrasada ya no se publica sola
const MAX_INTENTOS = 3;
const MAX_POR_CORRIDA = 6;     // freno de seguridad

export function aFecha(texto, zona = '-03:00') {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec(String(texto || '').trim());
  if (!m) throw new Error(`Fecha inválida "${texto}". Usá "AAAA-MM-DD HH:MM" (hora de Argentina).`);
  const d = new Date(`${m[1]}T${m[2]}:00${zona}`);
  if (Number.isNaN(d.getTime())) throw new Error(`Fecha inválida "${texto}".`);
  return d;
}

export function validarAgenda(agenda) {
  const errores = [];
  const ids = new Set();
  if (!agenda || !Array.isArray(agenda.piezas)) return ['agenda.json tiene que tener una lista "piezas".'];
  for (const [i, p] of agenda.piezas.entries()) {
    const donde = `pieza ${i + 1} (${p.id || 'sin id'})`;
    if (!p.id || !/^[a-z0-9][a-z0-9._-]*$/i.test(p.id)) errores.push(`${donde}: id inválido.`);
    if (ids.has(p.id)) errores.push(`${donde}: id repetido.`);
    ids.add(p.id);
    try { aFecha(p.fecha, agenda.zona); } catch (e) { errores.push(`${donde}: ${e.message}`); }
    const imgs = p.tipo === 'carrusel' ? p.imagenes : [p.imagen];
    if (!['historia', 'foto', 'carrusel'].includes(p.tipo)) errores.push(`${donde}: tipo tiene que ser historia, foto o carrusel.`);
    else if (!Array.isArray(imgs) || imgs.some((x) => typeof x !== 'string' || !/^ig\/[a-z0-9/._-]+\.jpe?g$/i.test(x))) {
      errores.push(`${donde}: las imágenes tienen que ser .jpg dentro de ig/ (Instagram solo acepta JPEG).`);
    }
    if (p.tipo === 'carrusel' && (imgs?.length < 2 || imgs?.length > 10)) errores.push(`${donde}: un carrusel lleva de 2 a 10 imágenes.`);
    if (p.texto && p.texto.length > 2200) errores.push(`${donde}: el texto pasa los 2200 caracteres.`);
    if (p.texto && (p.texto.match(/#\w/g) || []).length > 30) errores.push(`${donde}: más de 30 hashtags.`);
  }
  return errores;
}

export function leerEstado(ruta) {
  return existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : {};
}

export function pendientes(agenda, estado, ahora) {
  const listas = [];
  const vencidas = [];
  for (const p of agenda.piezas) {
    const e = estado[p.id] || {};
    if (e.publicado || e.vencida || (e.intentos || 0) >= MAX_INTENTOS) continue;
    const t = aFecha(p.fecha, agenda.zona);
    if (t > ahora) continue;
    if (ahora - t > VENTANA_HORAS * 3600e3) vencidas.push(p);
    else listas.push(p);
  }
  listas.sort((a, b) => aFecha(a.fecha, agenda.zona) - aFecha(b.fecha, agenda.zona));
  return { listas: listas.slice(0, MAX_POR_CORRIDA), vencidas };
}

function urlDe(base, archivo) {
  return new URL(archivo, base.endsWith('/') ? base : base + '/').toString();
}

function guardarEstado(ruta, estado, mensaje) {
  writeFileSync(ruta, JSON.stringify(estado, null, 2) + '\n');
  if (process.env.IG_ESTADO_GIT === '1') {
    const dir = path.dirname(ruta);
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'inherit' });
    git('add', path.basename(ruta));
    git('commit', '-m', mensaje);
    let ok = false;
    for (let i = 0; i < 4 && !ok; i++) {
      try { git('push', 'origin', 'HEAD:ig-estado'); ok = true; } catch { execFileSync('sleep', [String(2 ** (i + 1))]); }
    }
    if (!ok) throw new Error('No se pudo guardar el estado en la rama ig-estado.');
  }
}

export async function publicarPendientes({ agenda, estado, ahora, cliente, base, alGuardar }) {
  const { listas, vencidas } = pendientes(agenda, estado, ahora);
  const informe = { publicadas: [], fallidas: [], vencidas: vencidas.map((p) => p.id) };
  for (const p of vencidas) {
    estado[p.id] = { ...(estado[p.id] || {}), vencida: true, marcada: ahora.toISOString() };
    alGuardar(`Vencida sin publicar: ${p.id}`);
  }
  if (!listas.length) return informe;
  const { user_id: igId } = await cliente.cuenta();
  for (const p of listas) {
    const e = (estado[p.id] = { ...(estado[p.id] || {}) });
    try {
      let mediaId;
      if (p.tipo === 'historia') mediaId = await cliente.publicarHistoria(igId, urlDe(base, p.imagen));
      else if (p.tipo === 'foto') mediaId = await cliente.publicarFoto(igId, urlDe(base, p.imagen), p.texto, p.alt?.[0]);
      else mediaId = await cliente.publicarCarrusel(igId, p.imagenes.map((x) => urlDe(base, x)), p.texto, p.alt || []);
      Object.assign(e, { publicado: new Date().toISOString(), media_id: mediaId });
      delete e.error;
      informe.publicadas.push(p.id);
      console.log(`Publicada ${p.id} (${p.tipo}, programada ${p.fecha}).`);
      alGuardar(`Publicada: ${p.id}`);
    } catch (err) {
      e.intentos = (e.intentos || 0) + 1;
      e.error = err.message.slice(0, 300);
      informe.fallidas.push(p.id);
      console.error(`Falló ${p.id} (intento ${e.intentos} de ${MAX_INTENTOS}): ${err.message}`);
      alGuardar(`Falló: ${p.id} (intento ${e.intentos})`);
    }
  }
  return informe;
}

async function verificar({ agenda, estado, cliente, base, ahora, fetchImpl = fetch }) {
  const c = await cliente.cuenta();
  console.log(`Cuenta: @${c.username} · tipo ${c.account_type}`);
  if (!/business|creator/i.test(c.account_type || '')) throw new Error('La cuenta tiene que ser de empresa o de creador.');
  const lim = await cliente.limite(c.user_id);
  console.log(`Cupo usado en las últimas 24 h: ${lim.quota_usage ?? '?'} de ${lim.config?.quota_total ?? '?'}`);
  let mal = 0;
  const futuras = agenda.piezas.filter((p) => !estado[p.id]?.publicado && aFecha(p.fecha, agenda.zona) > new Date(ahora - VENTANA_HORAS * 3600e3));
  for (const p of futuras) {
    for (const img of p.tipo === 'carrusel' ? p.imagenes : [p.imagen]) {
      const u = urlDe(base, img);
      const r = await fetchImpl(u, { method: 'HEAD' }).catch(() => null);
      const tipo = r?.headers?.get('content-type') || '';
      if (!r?.ok || !/jpeg/.test(tipo)) { mal++; console.error(`No está online o no es JPEG: ${u} (${r?.status || 'sin respuesta'} ${tipo})`); }
    }
  }
  console.log(`${futuras.length} piezas por publicar; imágenes con problemas: ${mal}.`);
  if (mal) throw new Error('Hay imágenes que Instagram no va a poder descargar.');
}

async function main() {
  const modo = process.argv[2] || 'simular';
  const agenda = JSON.parse(readFileSync(path.join(AQUI, 'agenda.json'), 'utf8'));
  const errores = validarAgenda(agenda);
  if (errores.length) { errores.forEach((e) => console.error(e)); process.exit(1); }
  const rutaEstado = process.env.IG_ESTADO || path.join(AQUI, 'estado-local.json');
  const estado = leerEstado(rutaEstado);
  const ahora = process.env.IG_AHORA ? aFecha(process.env.IG_AHORA, agenda.zona) : new Date();
  const base = process.env.IG_BASE_URL || 'https://marcem.com.ar/';

  if (modo === 'simular') {
    const { listas, vencidas } = pendientes(agenda, estado, ahora);
    console.log(`Agenda válida: ${agenda.piezas.length} piezas. Ahora: ${ahora.toISOString()}`);
    listas.forEach((p) => console.log(`Publicaría ${p.id} (${p.tipo}) · ${p.fecha}`));
    vencidas.forEach((p) => console.log(`Vencida (más de ${VENTANA_HORAS} h tarde): ${p.id}`));
    if (!listas.length && !vencidas.length) console.log('Nada para publicar en este momento.');
    return;
  }

  const cliente = crearCliente({ token: process.env.IG_TOKEN });

  if (modo === 'renovar') {
    const r = await cliente.renovarToken();
    const destino = process.env.IG_TOKEN_NUEVO;
    if (!destino) throw new Error('Falta IG_TOKEN_NUEVO (archivo temporal donde dejar el token renovado).');
    console.log(`::add-mask::${r.access_token}`);
    writeFileSync(destino, r.access_token, { mode: 0o600 });
    console.log(`Token renovado. Vence en ${Math.round(r.expires_in / 86400)} días.`);
    return;
  }
  if (modo === 'verificar') return verificar({ agenda, estado, cliente, base, ahora });

  if (modo === 'publicar') {
    const informe = await publicarPendientes({
      agenda, estado, ahora, cliente, base,
      alGuardar: (msg) => guardarEstado(rutaEstado, estado, msg),
    });
    console.log(`Publicadas: ${informe.publicadas.length} · fallidas: ${informe.fallidas.length} · vencidas: ${informe.vencidas.length}`);
    if (informe.fallidas.length || informe.vencidas.length) process.exit(1); // GitHub avisa por mail
    return;
  }
  throw new Error(`Modo desconocido: ${modo}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}

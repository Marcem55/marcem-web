import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aFecha, validarAgenda, pendientes, publicarPendientes } from '../publicar.mjs';
import { crearCliente } from '../ig.mjs';

const agenda = {
  zona: '-03:00',
  piezas: [
    { id: 'h1', tipo: 'historia', fecha: '2027-01-05 09:30', imagen: 'ig/2027-01/h1.jpg' },
    { id: 'pub30', tipo: 'carrusel', fecha: '2027-01-05 19:30', imagenes: ['ig/2027-01/a.jpg', 'ig/2027-01/b.jpg'], texto: 'Hola', alt: ['uno', 'dos'] },
    { id: 'h2', tipo: 'historia', fecha: '2027-01-06 13:00', imagen: 'ig/2027-01/h2.jpg' },
  ],
};

function fetchFalso(registro, { fallarEn } = {}) {
  let n = 0;
  return async (url, op = {}) => {
    const u = new URL(url);
    const body = op.body ? Object.fromEntries(new URLSearchParams(op.body)) : {};
    registro.push({ metodo: op.method || 'GET', ruta: u.pathname, body, auth: op.headers?.Authorization, query: u.search });
    const json = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });
    if (fallarEn && u.pathname.endsWith(fallarEn)) return json({ error: { message: 'falla de prueba', code: 9 } }, 400);
    if (u.pathname.endsWith('/me')) return json({ user_id: '1789', username: 'marcem.digital', account_type: 'Business' });
    if (u.pathname.endsWith('/media')) return json({ id: `c${++n}` });
    if (u.pathname.endsWith('/media_publish')) return json({ id: `m${++n}` });
    return json({ status_code: 'FINISHED' });
  };
}

test('las fechas se leen en hora de Argentina', () => {
  assert.equal(aFecha('2027-01-05 19:30').toISOString(), '2027-01-05T22:30:00.000Z');
  assert.throws(() => aFecha('5/1 19:30'));
});

test('la agenda de ejemplo es válida y detecta errores comunes', () => {
  assert.deepEqual(validarAgenda(agenda), []);
  const mala = { piezas: [{ id: 'x', tipo: 'historia', fecha: '2027-01-05 10:00', imagen: 'ig/x.png' }, { id: 'x', tipo: 'reel', fecha: 'mañana' }] };
  const e = validarAgenda(mala);
  assert.ok(e.some((m) => m.includes('JPEG')));
  assert.ok(e.some((m) => m.includes('repetido')));
  assert.ok(e.some((m) => m.includes('tipo')));
});

test('solo toma lo que ya llegó a su hora y no lo ya publicado', () => {
  const ahora = aFecha('2027-01-05 19:40');
  const { listas } = pendientes(agenda, { h1: { publicado: 'x' } }, ahora);
  assert.deepEqual(listas.map((p) => p.id), ['pub30']);
});

test('lo atrasado más de 12 horas no se publica solo', () => {
  const { listas, vencidas } = pendientes(agenda, {}, aFecha('2027-01-06 07:00'));
  assert.deepEqual(listas.map((p) => p.id), ['pub30']);
  assert.deepEqual(vencidas.map((p) => p.id), ['h1']);
});

test('publica historia y carrusel con las llamadas correctas y sin token en la URL', async () => {
  const reg = [];
  const cliente = crearCliente({ token: 'SECRETO', fetchImpl: fetchFalso(reg), esperarMs: async () => {} });
  const estado = {};
  const guardados = [];
  const informe = await publicarPendientes({
    agenda, estado, ahora: aFecha('2027-01-05 19:45'), cliente, base: 'https://marcem.com.ar/', alGuardar: (m) => guardados.push(m),
  });
  assert.deepEqual(informe.publicadas, ['h1', 'pub30']);
  assert.ok(estado.h1.publicado && estado.pub30.media_id);
  assert.equal(guardados.length, 2);
  const historia = reg.find((r) => r.body.media_type === 'STORIES');
  assert.equal(historia.body.image_url, 'https://marcem.com.ar/ig/2027-01/h1.jpg');
  const hijos = reg.filter((r) => r.body.is_carousel_item === 'true');
  assert.deepEqual(hijos.map((h) => h.body.alt_text), ['uno', 'dos']);
  const carrusel = reg.find((r) => r.body.media_type === 'CAROUSEL');
  assert.equal(carrusel.body.caption, 'Hola');
  assert.ok(reg.every((r) => !r.query.includes('SECRETO')), 'el token no va en la URL');
  assert.ok(reg.every((r) => r.auth === 'Bearer SECRETO'));
});

test('si Instagram falla, cuenta el intento y no marca como publicada', async () => {
  const cliente = crearCliente({ token: 't', fetchImpl: fetchFalso([], { fallarEn: '/media_publish' }), esperarMs: async () => {} });
  const estado = {};
  const informe = await publicarPendientes({
    agenda, estado, ahora: aFecha('2027-01-05 10:00'), cliente, base: 'https://marcem.com.ar/', alGuardar: () => {},
  });
  assert.deepEqual(informe.fallidas, ['h1']);
  assert.equal(estado.h1.intentos, 1);
  assert.equal(estado.h1.publicado, undefined);
  for (let i = 0; i < 2; i++) {
    await publicarPendientes({ agenda, estado, ahora: aFecha('2027-01-05 10:00'), cliente, base: 'https://marcem.com.ar/', alGuardar: () => {} });
  }
  assert.equal(estado.h1.intentos, 3);
  assert.deepEqual(pendientes(agenda, estado, aFecha('2027-01-05 10:00')).listas, [], 'después de 3 intentos se deja de reintentar');
});

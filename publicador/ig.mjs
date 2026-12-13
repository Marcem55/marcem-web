// Cliente mínimo de la API de Instagram (Instagram API con inicio de sesión de Instagram).
// Documentación: https://developers.facebook.com/docs/instagram-platform/content-publishing/
// El token nunca se escribe en el log: viaja en el cuerpo del POST o en la cabecera Authorization.

const VERSION = process.env.IG_API_VERSION || 'v25.0';
const BASE = `https://graph.instagram.com/${VERSION}`;

export class ErrorIG extends Error {
  constructor(mensaje, detalle = {}) {
    super(mensaje);
    this.detalle = detalle;
  }
}

export function crearCliente({ token, fetchImpl = fetch, esperarMs = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!token) throw new ErrorIG('Falta IG_TOKEN (se carga como secreto en GitHub, nunca en el repo).');

  async function pedir(metodo, ruta, params = {}) {
    const url = new URL(BASE + ruta);
    const opciones = { method: metodo, headers: { Authorization: `Bearer ${token}` } };
    if (metodo === 'GET') {
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    } else {
      opciones.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      opciones.body = new URLSearchParams(params).toString();
    }
    const res = await fetchImpl(url, opciones);
    let datos;
    try { datos = await res.json(); } catch { datos = {}; }
    if (!res.ok || datos.error) {
      const e = datos.error || {};
      throw new ErrorIG(`Instagram respondió ${res.status} en ${metodo} ${ruta}: ${e.message || 'sin detalle'}`, {
        status: res.status, codigo: e.code, subcodigo: e.error_subcode,
      });
    }
    return datos;
  }

  async function cuenta() {
    return pedir('GET', '/me', { fields: 'user_id,username,account_type' });
  }

  async function limite(igId) {
    const r = await pedir('GET', `/${igId}/content_publishing_limit`, { fields: 'quota_usage,config' });
    return r.data?.[0] || {};
  }

  async function esperarContenedor(id, { intentos = 10, cadaMs = 30000 } = {}) {
    for (let i = 0; i < intentos; i++) {
      const r = await pedir('GET', `/${id}`, { fields: 'status_code,status' });
      if (r.status_code === 'FINISHED') return;
      if (r.status_code === 'ERROR' || r.status_code === 'EXPIRED') {
        throw new ErrorIG(`El contenedor ${id} quedó en ${r.status_code}: ${r.status || ''}`);
      }
      await esperarMs(cadaMs);
    }
    throw new ErrorIG(`El contenedor ${id} no terminó de procesarse a tiempo.`);
  }

  async function crearImagen(igId, params) {
    try {
      return (await pedir('POST', `/${igId}/media`, params)).id;
    } catch (err) {
      // Si Meta rechaza el texto alternativo en algún tipo de pieza, se publica igual sin él.
      if (params.alt_text && /alt_text/i.test(err.message)) {
        const { alt_text, ...sinAlt } = params;
        console.warn('Aviso: Instagram rechazó el texto alternativo; se sube sin él.');
        return (await pedir('POST', `/${igId}/media`, sinAlt)).id;
      }
      throw err;
    }
  }

  async function publicarContenedor(igId, id) {
    await esperarContenedor(id);
    return (await pedir('POST', `/${igId}/media_publish`, { creation_id: id })).id;
  }

  async function publicarHistoria(igId, imageUrl) {
    const id = await crearImagen(igId, { image_url: imageUrl, media_type: 'STORIES' });
    return publicarContenedor(igId, id);
  }

  async function publicarFoto(igId, imageUrl, texto, alt) {
    const p = { image_url: imageUrl, caption: texto || '' };
    if (alt) p.alt_text = alt;
    const id = await crearImagen(igId, p);
    return publicarContenedor(igId, id);
  }

  async function publicarCarrusel(igId, urls, texto, alts = []) {
    if (urls.length < 2 || urls.length > 10) throw new ErrorIG(`Un carrusel lleva de 2 a 10 imágenes (tiene ${urls.length}).`);
    const hijos = [];
    for (let i = 0; i < urls.length; i++) {
      const p = { image_url: urls[i], is_carousel_item: 'true' };
      if (alts[i]) p.alt_text = alts[i];
      hijos.push(await crearImagen(igId, p));
    }
    for (const h of hijos) await esperarContenedor(h);
    const id = (await pedir('POST', `/${igId}/media`, {
      media_type: 'CAROUSEL', children: hijos.join(','), caption: texto || '',
    })).id;
    return publicarContenedor(igId, id);
  }

  async function renovarToken() {
    const url = new URL('https://graph.instagram.com/refresh_access_token');
    url.searchParams.set('grant_type', 'ig_refresh_token');
    url.searchParams.set('access_token', token);
    const res = await fetchImpl(url);
    const datos = await res.json().catch(() => ({}));
    if (!res.ok || !datos.access_token) {
      throw new ErrorIG(`No se pudo renovar el token (${res.status}): ${datos.error?.message || 'sin detalle'}`);
    }
    return datos;
  }

  return { cuenta, limite, publicarHistoria, publicarFoto, publicarCarrusel, renovarToken };
}

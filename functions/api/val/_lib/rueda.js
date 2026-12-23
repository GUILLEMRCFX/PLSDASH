/**
 * PLSDASH — Validator Dashboard: la combinación de la rueda de caja fuerte.
 *
 * La elige el propietario desde el panel y puede cambiarla cuando quiera. En la
 * base no se guarda la combinación sino su HMAC con VAL_SESSION_SECRET: son
 * pocos millones, y un hash sin clave se sacaría probando.
 *
 * ⚠ Cambiar VAL_SESSION_SECRET deja inservible la combinación guardada: la
 *   rueda no abrirá hasta elegir otra desde el panel. No bloquea nada más.
 */

export const LARGO = 6;
export const POSICIONES = 12;

export const valida = ns => Array.isArray(ns) && ns.length === LARGO
  && ns.every(n => Number.isInteger(n) && n >= 0 && n < POSICIONES);

/** El HMAC de seis números, en hexadecimal: siempre 64 letras. */
export async function sellar(secret, ns) {
  const enc = new TextEncoder();
  const clave = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  // «rueda|» delante, para que nunca valga por la firma de una cookie.
  const firma = await crypto.subtle.sign('HMAC', clave, enc.encode(`rueda|${ns.join('-')}`));
  return [...new Uint8Array(firma)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const sinTabla = e => /no such table/i.test(String(e?.message || e));

/** El sello guardado, o `null` si aún no se ha elegido combinación. */
export async function leerSello(db) {
  try {
    return (await db.prepare('SELECT sello FROM rueda_pin WHERE id = 1').first())?.sello ?? null;
  } catch (e) {
    if (sinTabla(e)) return null;
    throw e;
  }
}

export async function guardarSello(db, sello, ahoraS = Math.floor(Date.now() / 1000)) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS rueda_pin (
      id          INTEGER PRIMARY KEY CHECK (id = 1),
      sello       TEXT NOT NULL,
      actualizado INTEGER NOT NULL
    )`).run();
  await db.prepare(`
    INSERT INTO rueda_pin (id, sello, actualizado) VALUES (1, ?1, ?2)
    ON CONFLICT(id) DO UPDATE SET sello = ?1, actualizado = ?2`).bind(sello, ahoraS).run();
}

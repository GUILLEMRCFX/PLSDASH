/**
 * PLSDASH — Validator Dashboard: /api/val/auth
 *
 * POST { pin } → compara contra VAL_PIN (secret de Cloudflare).
 *
 *   200  bueno: cookie de sesión (30 días) y marca de aparato conocido.
 *   401  malo: `{ quedan }`, los intentos que faltan para la espera.
 *   429  toca esperar: `{ espera_s }`. No se ha mirado el PIN — acertarlo
 *        durante la espera contesta lo mismo que fallarlo.
 *
 * Los topes y por qué hay dos cuentas, en `_lib/bloqueo.js`. Hasta el
 * 23-dic-2026 no había ninguno.
 */

import { createSessionCookie, crearCookieAparato, leerAparato } from './_lib/session.js';
import { cobrarIntento, perdonar } from './_lib/bloqueo.js';

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.VAL_PIN || !env.VAL_SESSION_SECRET) {
    return json({ error: 'Servidor no configurado' }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }

  const aparato = await leerAparato(request, env.VAL_SESSION_SECRET);
  const cuenta = aparato ? `aparato:${aparato}` : 'global';

  let intento = null;
  try {
    intento = await cobrarIntento(env.VALIDATOR_DB, cuenta);
  } catch (e) {
    /* ⚠ SIN BASE NO SE ENTRA, salvo desde un aparato conocido. D1 se puede
       quedar sin cupo —pasó el 17-oct-2026—, y dejar pasar «por si acaso»
       convertiría agotarla en la forma de quitar el tope. */
    console.error('no se pudo contar el intento:', e);
    if (!aparato) return json({ error: 'Ahora mismo no se puede comprobar el PIN' }, 503);
  }

  const esperar = s => json({ error: 'Demasiados intentos', espera_s: s }, 429, { 'retry-after': String(s) });
  if (intento && !intento.pasa) return esperar(intento.espera_s);

  const pin = String(body?.pin ?? '');
  if (!timingSafeEqual(pin, String(env.VAL_PIN))) {
    if (intento?.espera_s) return esperar(intento.espera_s);
    return json({ error: 'PIN incorrecto', quedan: intento?.quedan ?? null }, 401);
  }

  // Si no se puede borrar la cuenta se entra igual: el PIN era bueno.
  if (intento) {
    try { await perdonar(env.VALIDATOR_DB, cuenta); } catch (e) { console.error('no se pudo perdonar:', e); }
  }

  const res = json({ ok: true });
  // Dos cookies son dos cabeceras: juntarlas en una con una coma las rompe.
  res.headers.append('set-cookie', await createSessionCookie(env.VAL_SESSION_SECRET));
  res.headers.append('set-cookie', await crearCookieAparato(env.VAL_SESSION_SECRET, aparato ?? undefined));
  return res;
}

/**
 * PLSDASH — Validator Dashboard: /api/val/rueda
 *
 * POST { rueda: [seis números de 0 a 11] } → guarda la combinación de la rueda.
 *
 * Requiere sesión (ver `_middleware.js`): solo la elige quien ya ha entrado con
 * el PIN. No hay forma de leerla de vuelta, ni desde aquí ni desde la base.
 * Usarla es otra dirección, `/api/val/auth`, que no pide sesión.
 */

import { valida, sellar, guardarSello } from './_lib/rueda.js';

const json = (cuerpo, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

export async function onRequestPost({ request, env }) {
  const cuerpo = await request.json().catch(() => null);
  const ns = cuerpo?.rueda;
  if (!valida(ns)) return json({ error: 'Combinación inválida' }, 400);
  // 3-3-3-3-3-3 es lo primero que probaría cualquiera.
  if (new Set(ns).size < 3) return json({ error: 'Demasiado fácil' }, 422);
  try {
    await guardarSello(env.VALIDATOR_DB, await sellar(env.VAL_SESSION_SECRET, ns));
    return json({ ok: true });
  } catch (e) {
    console.error('no se pudo guardar la combinación:', e);
    return json({ error: 'No se ha podido guardar' }, 503);
  }
}

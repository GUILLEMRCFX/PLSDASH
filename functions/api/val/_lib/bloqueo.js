/**
 * PLSDASH — Validator Dashboard: el tope de intentos del PIN.
 *
 * Cinco intentos y espera: 15 min, 1 h, 6 h y de ahí en adelante 24 h.
 *
 * ## Dos cuentas separadas
 *
 *   · `global` — todo el que llega sin ser un aparato conocido, venga de la IP
 *     que venga. Contar por IP no serviría: cambiar de IP es gratis.
 *   · `aparato:<id>` — uno por cada navegador que ya entró bien alguna vez
 *     (ver la cookie de aparato en `session.js`). Así, que alguien falle desde
 *     fuera no deja en la calle al propietario.
 *
 * ## ⚠ EL INTENTO SE COBRA ANTES DE MIRAR EL PIN
 *
 *   Comprobar primero y apuntar el fallo después es una carrera: mil
 *   peticiones a la vez leerían las mil «0 fallos» y compararían las mil. Aquí
 *   una sola sentencia mira si hay bloqueo, suma y bloquea; D1 las ejecuta de
 *   una en una, así que por ronda pasan cinco y ni una más. Si el PIN era
 *   bueno, `perdonar()` borra la cuenta después.
 *
 *   La quinta deja el bloqueo puesto antes de saber si acierta. Si acierta, se
 *   quita; nadie llega a verlo.
 */

export const INTENTOS = 5;
export const ESPERAS_S = [15 * 60, 60 * 60, 6 * 60 * 60, 24 * 60 * 60];

// Un par de dedazos de ayer no se suman a los de hoy, y una semana tranquila
// devuelve la primera espera a 15 min. Esperar a que caduquen no le sale a
// cuenta a nadie: es más lento que agotar las rondas de 24 h.
const OLVIDO_FALLOS_S = 24 * 60 * 60;
const OLVIDO_NIVEL_S = 7 * 24 * 60 * 60;

const CREAR = `
  CREATE TABLE IF NOT EXISTS intentos_pin (
    clave       TEXT PRIMARY KEY,
    fallos      INTEGER NOT NULL,
    nivel       INTEGER NOT NULL,
    hasta       INTEGER NOT NULL,
    actualizado INTEGER NOT NULL
  )`;

/* En el `DO UPDATE`, los nombres sin prefijo son los de la fila QUE HABÍA.
   `fallos` cuenta los de la ronda en curso y vuelve a 0 al bloquear; `nivel`
   dice qué espera toca la próxima vez. */
const FALLOS = `(CASE WHEN ?2 - actualizado > ${OLVIDO_FALLOS_S} THEN 0 ELSE fallos END)`;
const NIVEL = `(CASE WHEN ?2 - actualizado > ${OLVIDO_NIVEL_S} THEN 0 ELSE nivel END)`;
const TOCA = `${FALLOS} + 1 >= ${INTENTOS}`;
const ESPERA = `CASE ${NIVEL} ${ESPERAS_S.slice(0, -1).map((s, i) => `WHEN ${i} THEN ${s}`).join(' ')}`
  + ` ELSE ${ESPERAS_S.at(-1)} END`;

const COBRAR = `
  INSERT INTO intentos_pin (clave, fallos, nivel, hasta, actualizado)
  VALUES (?1, 1, 0, 0, ?2)
  ON CONFLICT(clave) DO UPDATE SET
    fallos = CASE WHEN ${TOCA} THEN 0 ELSE ${FALLOS} + 1 END,
    hasta = CASE WHEN ${TOCA} THEN ?2 + ${ESPERA} ELSE 0 END,
    nivel = CASE WHEN ${TOCA} THEN MIN(${NIVEL} + 1, ${ESPERAS_S.length - 1}) ELSE ${NIVEL} END,
    actualizado = ?2
  WHERE hasta <= ?2
  RETURNING fallos, hasta`;

/**
 * Cobra un intento.
 *
 * @returns {Promise<{pasa:boolean, quedan:number, espera_s:number}>}
 *   `pasa: false` → bloqueado, NO hay que mirar el PIN siquiera.
 *   `espera_s` con `pasa: true` → era el último de la ronda: si falla, eso es
 *   lo que hay que esperar.
 */
export async function cobrarIntento(db, clave, ahoraS = Math.floor(Date.now() / 1000)) {
  const cobrar = () => db.prepare(COBRAR).bind(clave, ahoraS).first();
  let fila;
  try {
    fila = await cobrar();
  } catch (e) {
    // La tabla se crea la primera vez que hace falta y no en cada intento.
    if (!/no such table/i.test(String(e?.message || e))) throw e;
    await db.prepare(CREAR).run();
    fila = await cobrar();
  }

  if (fila) {
    const espera = Math.max(0, Number(fila.hasta) - ahoraS);
    return { pasa: true, quedan: espera ? 0 : INTENTOS - Number(fila.fallos), espera_s: espera };
  }

  // Sin fila devuelta, el `WHERE` no dejó pasar: hay un bloqueo en marcha.
  const b = await db.prepare('SELECT hasta FROM intentos_pin WHERE clave = ?').bind(clave).first();
  return { pasa: false, quedan: 0, espera_s: Math.max(1, Number(b?.hasta ?? 0) - ahoraS) };
}

/** El PIN era bueno: cuenta nueva. */
export async function perdonar(db, clave) {
  await db.prepare('DELETE FROM intentos_pin WHERE clave = ?').bind(clave).run();
}

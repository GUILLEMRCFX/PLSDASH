/**
 * El panel se sirve en el dominio propio y en ningún otro sitio.
 *
 * Pages publica el proyecto también en direcciones suyas. Una sola entrada es
 * una sola cosa que vigilar.
 *
 * ⚠ Lista de los que SÍ y no de los que no: un nombre nuevo que nadie previó
 *   se queda fuera por omisión. Si algún día el panel cambia de dominio, hay
 *   que añadirlo aquí.
 */
const DOMINIOS = new Set(['plsdash.com', 'www.plsdash.com', 'localhost', '127.0.0.1']);

export const dominioPropio = url => DOMINIOS.has(new URL(url).hostname);

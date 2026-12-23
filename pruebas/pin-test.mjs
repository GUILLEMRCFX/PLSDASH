/**
 * El tope de intentos del PIN, la marca de aparato y el dominio.
 *
 * Con un SQLite de verdad (`node:sqlite`) y no con la D1 falsa: lo que se
 * prueba aquí ES la sentencia —que cobre y bloquee de una vez— y una imitación
 * escrita a mano solo probaría la imitación.
 *
 *   node --import ./pruebas/resolver.mjs pruebas/pin-test.mjs
 */
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../functions/api/val/auth.js';
import { onRequest as guardia } from '../functions/api/val/_middleware.js';
import { onRequestPost as guardarRueda } from '../functions/api/val/rueda.js';
import { leerSello } from '../functions/api/val/_lib/rueda.js';
import { cobrarIntento, INTENTOS, ESPERAS_S } from '../functions/api/val/_lib/bloqueo.js';
import { verifySession, leerAparato } from '../functions/api/val/_lib/session.js';

let fallos = 0, pruebas = 0;
const ok = (que, real, esperado) => {
  pruebas++;
  const bien = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bien) fallos++;
  console.log(`  ${bien ? 'OK  ' : 'FALLA'} ${que}`
    + (bien ? '' : `\n        esperado ${JSON.stringify(esperado)}\n        real     ${JSON.stringify(real)}`));
};

/** La forma de D1 encima de SQLite. Asíncrona, para que las carreras existan. */
function base() {
  const db = new DatabaseSync(':memory:');
  return {
    prepare(sql) {
      let args = [];
      const s = {
        bind(...a) { args = a; return s; },
        async first() { await null; return db.prepare(sql).get(...args) ?? null; },
        async run() { await null; const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
      };
      return s;
    },
  };
}

const PIN = '4821';
const entorno = (extra = {}) => ({ VAL_PIN: PIN, VAL_SESSION_SECRET: 'secreto-de-prueba', VALIDATOR_DB: base(), ...extra });
const peticion = (pin, cookie, host = 'plsdash.com') => new Request(`https://${host}/api/val/auth`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify({ pin }),
});
const probar = async (env, pin, cookie) => {
  const r = await onRequestPost({ request: peticion(pin, cookie), env });
  return { status: r.status, cuerpo: await r.json(), cookies: r.headers.getSetCookie(), retry: r.headers.get('retry-after') };
};
const valor = (cookies, nombre) => cookies.map(c => c.split(';')[0]).find(c => c.startsWith(nombre + '='));

console.log('── cinco intentos y espera');
{
  const env = entorno();
  const vistos = [];
  for (let i = 0; i < 4; i++) { const r = await probar(env, '0000'); vistos.push([r.status, r.cuerpo.quedan]); }
  ok('los cuatro primeros dicen cuántos quedan', vistos, [[401, 4], [401, 3], [401, 2], [401, 1]]);
  const quinto = await probar(env, '0000');
  ok('el quinto ya pone la espera', [quinto.status, quinto.cuerpo.espera_s, quinto.retry], [429, 900, '900']);
  const bueno = await probar(env, PIN);
  ok('durante la espera, el PIN BUENO tampoco entra', [bueno.status, bueno.cookies.length], [429, 0]);
  ok('y contesta igual que uno malo', Object.keys(bueno.cuerpo), Object.keys((await probar(env, '1111')).cuerpo));
}

console.log('── acertar limpia la cuenta');
{
  const env = entorno();
  for (let i = 0; i < 4; i++) await probar(env, '0000');
  const r = await probar(env, PIN);
  ok('acertar en el quinto entra', r.status, 200);
  ok('y después vuelve a haber cinco', (await probar(env, '0000')).cuerpo.quedan, 4);
}

console.log('── mil a la vez');
{
  const env = entorno();
  const rs = await Promise.all(Array.from({ length: 1000 }, (_, i) => probar(env, String(5000 + i))));
  // Los que llegan a compararse son los 401 más el quinto, que ya sale 429.
  ok('solo cuatro 401', rs.filter(r => r.status === 401).length, 4);
  const env2 = entorno();
  const r2 = await Promise.all(Array.from({ length: 1000 }, (_, i) => probar(env2, i === 700 ? PIN : '0000')));
  ok('el bueno colado en el puesto 700 no entra', r2.filter(r => r.status === 200).length, 0);
}

console.log('── la espera crece');
{
  const db = base(); let t = 1_800_000_000; const esperas = [];
  for (let ronda = 0; ronda < 6; ronda++) {
    let r; for (let i = 0; i < INTENTOS; i++) r = await cobrarIntento(db, 'global', t);
    esperas.push(r.espera_s);
    ok(`ronda ${ronda + 1}: un segundo antes sigue cerrado`, (await cobrarIntento(db, 'global', t + r.espera_s - 1)).pasa, false);
    t += r.espera_s;
  }
  ok('15 min, 1 h, 6 h y luego siempre 24 h', esperas, [...ESPERAS_S, 86400, 86400]);
  ok('una semana tranquila vuelve a 15 min', await (async () => {
    t += 8 * 86400; let r; for (let i = 0; i < INTENTOS; i++) r = await cobrarIntento(db, 'global', t); return r.espera_s;
  })(), 900);
}

console.log('── cuánto se tarda en probar los 10.000');
{
  const db = base(); let t = 1_800_000_000, n = 0; const ini = t;
  while (n < 10_000) { const r = await cobrarIntento(db, 'global', t); if (r.pasa) n++; if (r.espera_s) t += r.espera_s; }
  const agotando = (t - ini) / 86400 / 365;
  // La otra táctica: esperar una semana a que la espera vuelva a ser corta.
  const db2 = base(); t = ini; n = 0;
  while (n < 10_000) {
    for (let k = 0; k < 4; k++) { let r; for (let i = 0; i < INTENTOS; i++) { r = await cobrarIntento(db2, 'global', t); if (r.pasa) n++; } t += r.espera_s; }
    t += 7 * 86400 + 1;
  }
  const esperando = (t - ini) / 86400 / 365;
  // Y cuatro al día sin llegar nunca a la espera.
  const db3 = base(); t = ini; n = 0; let topo = false;
  while (n < 10_000) { for (let i = 0; i < 4; i++) { const r = await cobrarIntento(db3, 'global', t); if (r.pasa) n++; if (r.espera_s) topo = true; } t += 86401; }
  const goteando = (t - ini) / 86400 / 365;
  console.log(`       a tope ${agotando.toFixed(1)} años · esperando ${esperando.toFixed(1)} · goteando ${goteando.toFixed(1)} (topó: ${topo})`);
  ok('años por cualquiera de los tres caminos', Math.min(agotando, esperando, goteando) > 4, true);
}

console.log('── el aparato conocido');
{
  const env = entorno();
  const dentro = await probar(env, PIN);
  const aparato = valor(dentro.cookies, 'val_aparato'), sesion = valor(dentro.cookies, 'val_session');
  ok('al entrar da dos cookies, en dos cabeceras', [dentro.cookies.length, !!aparato, !!sesion], [2, true, true]);
  ok('las dos, HttpOnly, Secure y Strict', dentro.cookies.every(c => /HttpOnly; Secure; SameSite=Strict/.test(c)), true);
  for (let i = 0; i < 9; i++) await probar(env, '0000');
  ok('con la puerta cerrada para los de fuera…', (await probar(env, PIN)).status, 429);
  ok('…el aparato conocido entra', (await probar(env, PIN, aparato)).status, 200);
  ok('y no les abre a los de fuera', (await probar(env, PIN)).status, 429);
  let u; for (let i = 0; i < 5; i++) u = await probar(env, '0000', aparato);
  ok('pero el aparato también tiene sus cinco', u.status, 429);
  ok('la marca NO vale como sesión', await verifySession(new Request('https://plsdash.com/', {
    headers: { cookie: aparato.replace('val_aparato', 'val_session') } }), env.VAL_SESSION_SECRET), false);
  ok('ni la sesión como marca', await leerAparato(new Request('https://plsdash.com/', {
    headers: { cookie: sesion.replace('val_session', 'val_aparato') } }), env.VAL_SESSION_SECRET), null);
  const falsa = aparato.replace(/=[0-9a-f]/, m => (m === '=0' ? '=1' : '=0'));
  ok('una marca retocada cuenta como de fuera', (await probar(env, PIN, falsa)).status, 429);
  ok('con otro secreto deja de valer', await leerAparato(new Request('https://plsdash.com/', { headers: { cookie: aparato } }), 'otro'), null);
}

console.log('── la rueda de caja fuerte');
{
  const BUENA = [3, 11, 0, 7, 4, 10], MALA = [3, 11, 0, 7, 4, 9];
  const elegir = async (env, rueda) => (await guardarRueda({ env, request: new Request('https://plsdash.com/api/val/rueda', {
    method: 'POST', body: JSON.stringify({ rueda }) }) })).status;
  const conRueda = async (ns = BUENA) => { const env = entorno(); await elegir(env, ns); return env; };
  const girar = async (env, rueda, cookie) => {
    const r = await onRequestPost({ env, request: new Request('https://plsdash.com/api/val/auth', {
      method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ rueda }) }) });
    return { status: r.status, cuerpo: await r.json(), cookies: r.headers.getSetCookie() };
  };
  const cerrar = async (env, cookie) => { let r; for (let i = 0; i < 5; i++) r = await probar(env, '0000', cookie); return r.status; };

  let env = await conRueda();
  ok('con la puerta cerrada', await cerrar(env), 429);
  ok('una combinación mala no la abre', [(await girar(env, MALA)).status, (await probar(env, PIN)).status], [401, 429]);
  const r = await girar(env, BUENA);
  ok('la buena quita la espera', r.status, 200);
  ok('pero NO da sesión ni marca de aparato', r.cookies, []);
  ok('y vuelve a haber cinco intentos', (await probar(env, '0000')).cuerpo.quedan, 4);
  ok('con el PIN bueno se entra', (await probar(env, PIN)).status, 200);

  env = await conRueda(); await cerrar(env);
  const malas = []; for (let i = 0; i < 5; i++) malas.push((await girar(env, MALA)).status);
  ok('la rueda también tiene cinco', malas, [401, 401, 401, 401, 429]);
  const tarde = await girar(env, BUENA);
  ok('y con la suya puesta, ni la buena', [tarde.status, tarde.cuerpo.espera_s > 890], [429, true]);
  ok('la puerta sigue cerrada', (await probar(env, PIN)).status, 429);

  env = await conRueda();
  const muchas = await Promise.all(Array.from({ length: 500 }, (_, i) => girar(env, i === 300 ? BUENA : MALA)));
  ok('quinientas a la vez: la buena en el puesto 300 no cuela', muchas.filter(x => x.status === 200).length, 0);
  ok('girar no gasta intentos del PIN', (await probar(env, '0000')).cuerpo.quedan, 4);

  env = await conRueda();
  const aparato = valor((await probar(env, PIN)).cookies, 'val_aparato');
  await cerrar(env); await cerrar(env, aparato);
  for (let i = 0; i < 5; i++) await girar(env, MALA);
  ok('que otro agote la rueda no se la cierra al aparato', (await girar(env, BUENA, aparato)).status, 200);
  ok('y solo le abre a él', [(await probar(env, '0000', aparato)).status, (await probar(env, PIN)).status], [401, 429]);

  env = entorno();
  ok('sin combinación elegida no abre', [(await girar(env, BUENA)).status, (await girar(env, [0, 0, 0, 0, 0, 0])).status], [503, 503]);
  ok('elegirla la guarda', [await elegir(env, BUENA), (await girar(env, BUENA)).status], [200, 200]);
  const sello = await leerSello(env.VALIDATOR_DB);
  ok('en la base solo queda su sello', [/^[0-9a-f]{64}$/.test(sello), sello.includes('-')], [true, false]);
  ok('cambiarla deja fuera la vieja', [await elegir(env, MALA), (await girar(env, BUENA)).status, (await girar(env, MALA)).status], [200, 401, 200]);
  ok('una demasiado fácil no se acepta, y no toca la que había',
    [await elegir(env, [3, 3, 3, 3, 3, 3]), await elegir(env, [1, 2, 1, 2, 1, 2]), (await girar(env, MALA)).status], [422, 422, 200]);
  ok('ni una mal formada', [await elegir(env, [1, 2, 3]), await elegir(env, [1, 2, 3, 4, 5, 12]), await elegir(env, 'x')], [400, 400, 400]);
  ok('con otro VAL_SESSION_SECRET deja de valer', (await girar({ ...env, VAL_SESSION_SECRET: 'otro' }, MALA)).status, 401);
  ok('elegirla pide sesión', (await guardia({ env, next: () => new Response('dentro'),
    request: new Request('https://plsdash.com/api/val/rueda', { method: 'POST' }) })).status, 401);
  env = await conRueda();
  ok('lo que no son seis números de 0 a 11 se rechaza', await Promise.all(
    [[], null, 'x', [3, 11, 0, 7, 4], [3, 11, 0, 7, 4, 12], [3, 11, 0, 7, 4, -1], ['3', 11, 0, 7, 4, 10], [3, 11, 0, 7, 4, 10, 1], { length: 6 }]
      .map(async v => (await girar(env, v)).status)), Array(9).fill(400));
  // Con cifras sueltas pegadas, 1-11 y 11-1 serían la misma combinación.
  ok('1-11 no es 11-1', (await girar(await conRueda([1, 11, 0, 0, 0, 0]), [11, 1, 0, 0, 0, 0])).status, 401);
  const calla = console.error; console.error = () => {};
  ok('sin base tampoco abre', (await girar({ ...env, VALIDATOR_DB: { prepare() { throw new Error('cupo'); } } }, BUENA)).status, 503);
  console.error = calla;
}

console.log('── sin base de datos');
{
  const rota = { prepare() { throw new Error('D1_ERROR: cupo agotado'); } };
  const calla = console.error; console.error = () => {};
  const dentro = await probar(entorno(), PIN);
  ok('uno de fuera no entra ni con el PIN bueno', (await probar(entorno({ VALIDATOR_DB: rota }), PIN)).status, 503);
  ok('ni si falta el binding', (await probar(entorno({ VALIDATOR_DB: undefined }), PIN)).status, 503);
  ok('el aparato conocido sí', (await probar(entorno({ VALIDATOR_DB: rota }), PIN, valor(dentro.cookies, 'val_aparato'))).status, 200);
  console.error = calla;
}

console.log('── solo en el dominio propio');
{
  const env = entorno();
  const pasa = async (host, ruta = '/api/val/auth') => {
    const r = await guardia({ request: new Request(`https://${host}${ruta}`), env, next: () => new Response('dentro') });
    return r.status;
  };
  ok('plsdash.com y www pasan', [await pasa('plsdash.com'), await pasa('www.plsdash.com')], [200, 200]);
  ok('las direcciones de Pages no', [await pasa('plsdash.pages.dev'), await pasa('rama.plsdash.pages.dev'),
    await pasa('plsdash.pages.dev.')], [403, 403, 403]);
  ok('ni un nombre parecido', [await pasa('plsdash.com.otro.net'), await pasa('xplsdash.com')], [403, 403]);
  ok('en el dominio, lo demás sigue pidiendo sesión', await pasa('plsdash.com', '/api/val/estado'), 401);
}

console.log('\n' + '='.repeat(52));
console.log(fallos ? `FALLAN ${fallos} de ${pruebas}` : `TODO CORRECTO (${pruebas})`);
process.exit(fallos ? 1 : 0);

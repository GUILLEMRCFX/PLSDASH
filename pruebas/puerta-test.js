/**
 * La puerta del PIN del v2.
 *
 * Lo que se comprueba, en orden de importancia:
 *
 *   1. Sin sesión sale la puerta y NO se pinta el panel. Con sesión, no sale.
 *   2. El PIN correcto entra; el incorrecto lo dice y deja reintentar.
 *   3. El cierre de sesión NO navega si el servidor no confirma. Ése era el
 *      fallo del v1: `try { fetch } catch {}` y navegaba pasase lo que pasase,
 *      así que veías que salías y la cookie seguía puesta.
 *   4. Con la puerta puesta, el panel de detrás no se puede recorrer con el
 *      tabulador.
 */
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const { BASE, marcador, hasta, navegador } = require('./ayuda');

const { ok, okQue, terminar } = marcador();

/* Un estado mínimo pero completo: lo justo para que el panel pinte sin que
   ningún panel se caiga por un campo que falta. */
const AHORA = Math.floor(Date.now() / 1000);
const ESTADO = {
  generado_ts: AHORA, salud: 'ok',
  validadores: { total: 10, activos: 10, stake_total: 320e6, pls_dia: 8000, detalle: [] },
  nodo: { sincronizado: true, optimistic: false, uptime_horas: 100 },
};

(async () => {
  const b = await navegador(chromium, { gl: true });

  /**
   * `sesion:false` hace que todo `/api/val/*` conteste 401, que es exactamente
   * lo que hace `_middleware.js` sin cookie válida. Así la prueba ejercita el
   * mismo camino que producción sin tocar cookies de verdad.
   */
  const abrir = async ({ sesion = true, viewport = { width: 1440, height: 900 },
                         authOk = true, logoutOk = true } = {}) => {
    const p = await b.newPage({ viewport, isMobile: viewport.width < 800, hasTouch: viewport.width < 800 });
    const err = [], visto = [];
    p.on('pageerror', e => err.push('pageerror: ' + e.message));
    const estado = { sesion };

    await p.route('**/api/**', r => {
      const u = new URL(r.request().url());
      visto.push(u.pathname);
      const j = (cuerpo, status = 200) =>
        r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

      if (u.pathname === '/api/val/auth') {
        if (!authOk) return j({ error: 'PIN incorrecto' }, 401);
        estado.sesion = true;                 // como la cookie que emite el servidor
        return j({ ok: true });
      }
      if (u.pathname === '/api/val/logout') {
        if (!logoutOk) return j({ error: 'vaya' }, 500);
        estado.sesion = false;
        return j({ ok: true });
      }
      if (!estado.sesion) return j({ error: 'Sesión no válida' }, 401);

      if (u.pathname === '/api/val/estado') return j(ESTADO);
      if (u.pathname === '/api/val/ganancia') return j({ saldo_wallet: 0, ciclos: [] });
      if (u.pathname === '/api/precio') return j({ disponible: true, precio: 0.00001426, cambio24: 0 });
      if (u.pathname === '/api/val/eventos') return j({ eventos: [] });
      if (u.pathname === '/api/val/aportaciones') return j({ aportaciones: [], total_pls: 0 });
      return j({ datos: [] });
    });
    await p.route('https://**', r => r.abort());

    await p.goto(BASE + '/val/v2/', { waitUntil: 'load' });
    return { p, err, visto, estado };
  };

  const teclear = async (p, pin) => {
    for (const d of pin) await p.click(`.pu-tecla[data-k="${d}"]`);
  };

  console.log('\n=== 1. SIN SESIÓN SALE LA PUERTA ===');
  {
    const { p, err } = await abrir({ sesion: false });
    okQue('aparece la puerta', await hasta(() => p.$('.pu'), 20000));
    ok('con sus cuatro puntos', (await p.$$('.pu-punto')).length, 4);
    ok('y las doce teclas', (await p.$$('.pu-tecla')).length, 12);
    /* ⚠ Y el panel NO se pinta. Enseñar el panel vacío detrás del PIN sería
       peor que el «SIN SESIÓN» de antes: parecería que hay datos. */
    const panel = await p.$eval('.marco', e => e.textContent.replace(/\s+/g, ' ').trim());
    okQue('sin paneles pintados detrás', !/Vale el stake|Ganado/.test(panel), panel.slice(0, 90));
    // La pantalla de carga se ha retirado: dos capas a pantalla completa no.
    ok('sin pantalla de carga encima', (await p.$$('.cg')).length, 0);
    okQue('sin errores de página', err.length === 0, err.join(' | '));
    await p.close();
  }

  console.log('\n=== 2. CON SESIÓN NO SALE ===');
  {
    const { p, err } = await abrir({ sesion: true });
    okQue('el panel arranca', await hasta(() => p.$('.panel'), 25000));
    ok('y no hay puerta', (await p.$$('.pu')).length, 0);
    okQue('sin errores de página', err.length === 0, err.join(' | '));
    await p.close();
  }

  console.log('\n=== 3. EL PIN CORRECTO ENTRA ===');
  {
    const { p, err } = await abrir({ sesion: false });
    await hasta(() => p.$('.pu'), 20000);
    await teclear(p, '1234');
    okQue('la puerta se va', await hasta(async () => (await p.$$('.pu')).length === 0, 15000));
    okQue('y el panel se pinta', await hasta(() => p.$('.panel'), 25000));
    okQue('sin errores de página', err.length === 0, err.join(' | '));
    await p.close();
  }

  console.log('\n=== 4. EL PIN INCORRECTO LO DICE Y DEJA REINTENTAR ===');
  {
    const { p } = await abrir({ sesion: false, authOk: false });
    await hasta(() => p.$('.pu'), 20000);
    await teclear(p, '9999');
    await hasta(async () => (await p.$eval('#puError', e => e.textContent)).length > 0, 8000);
    const msg = await p.$eval('#puError', e => e.textContent);
    okQue('lo dice', /PIN incorrecto/.test(msg), msg);
    okQue('la puerta sigue ahí', (await p.$$('.pu')).length === 1);
    ok('y los puntos se vacían', await p.$$eval('.pu-punto.lleno', e => e.length), 0);
    // Y las teclas vuelven a estar vivas: si se quedaran apagadas, un fallo de
    // PIN dejaría la puerta muerta y habría que recargar.
    ok('las teclas se reactivan', await p.$$eval('.pu-tecla:disabled', e => e.length), 0);
    await p.close();
  }

  console.log('\n=== 4b. TRAS CINCO FALLOS, LA CUENTA ATRÁS ===');
  {
    const { p } = await abrir({ sesion: false });
    let respuesta = { status: 401, body: '{"error":"PIN incorrecto","quedan":1}' };
    await p.route('**/api/val/auth', r => r.fulfill({ contentType: 'application/json', ...respuesta }));
    const mensaje = () => p.$eval('#puError', e => e.textContent);
    await hasta(() => p.$('.pu'), 20000);
    await teclear(p, '9999');
    okQue('avisa del último intento', await hasta(async () => /Te queda 1 intento/.test(await mensaje()), 8000), await mensaje());
    respuesta = { status: 429, body: '{"error":"Demasiados intentos","espera_s":3}' };
    await teclear(p, '9999');
    okQue('enseña la espera', await hasta(async () => /Espera 0:0[1-3]/.test(await mensaje()), 8000), await mensaje());
    ok('solo queda viva «Salir»', await p.$$eval('#puPad .pu-tecla:not(:disabled)', e => e.map(x => x.dataset.k)), ['salir']);
    await p.keyboard.type('12');
    ok('el teclado físico tampoco escribe', await p.$$eval('.pu-punto.lleno', e => e.length), 0);
    okQue('al acabar lo dice', await hasta(async () => /volver a probar/.test(await mensaje()), 8000), await mensaje());
    ok('y las teclas vuelven', await p.$$eval('.pu-tecla:disabled', e => e.length), 0);
    // El 429 de la regla de Cloudflare viene en HTML, sin `espera_s`.
    respuesta = { status: 429, contentType: 'text/html', body: '<html>error 1015</html>' };
    await teclear(p, '9999');
    okQue('el corte de Cloudflare también se entiende', await hasta(async () => /Espera 0:/.test(await mensaje()), 8000), await mensaje());
    await p.close();
  }

  console.log('\n=== 4b bis. LA RUEDA DE CAJA FUERTE ===');
  {
    const { p, err } = await abrir({ sesion: false, viewport: { width: 390, height: 844 } });
    let pinRes = { status: 429, body: '{"error":"x","espera_s":900}' }, ruedaRes = { status: 401, body: '{}' };
    const giros = [];
    await p.route('**/api/val/auth', r => {
      const c = JSON.parse(r.request().postData());
      if (c.rueda) giros.push(c.rueda);
      return r.fulfill({ contentType: 'application/json', ...(c.rueda ? ruedaRes : pinRes) });
    });
    const mensaje = () => p.$eval('#puError', e => e.textContent);
    await hasta(() => p.$('.pu'), 20000);
    ok('sin bloqueo no hay rueda', (await p.$$('.ru')).length, 0);
    await teclear(p, '9999');
    okQue('con el bloqueo aparece', await hasta(() => p.$('.ru'), 10000));
    ok('y el teclado se esconde', await p.$eval('#puPad', e => getComputedStyle(e).display), 'none');
    okQue('la cuenta atrás sigue a la vista', /Espera 1[45]:/.test(await mensaje()), await mensaje());
    ok('el metal se dibuja', await p.$eval('.ru-puerta', e => e.classList.contains('sin-gl')), false);
    ok('nada se sale a 390', await p.evaluate(() => [...document.querySelectorAll('.ru *')].filter(e => {
      const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight); }).length), 0);

    const g = await p.$eval('.ru-puerta', e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2 * .7]; });
    let en = 0;
    const punto = a => [g[0] + Math.cos(a) * g[2], g[1] + Math.sin(a) * g[2]];
    const girar = async n => {                   // por el lado corto y sin atinar del todo
      const d = ((en - n + 18) % 12) - 6 || 12;
      await p.mouse.move(...punto(1)); await p.mouse.down();
      const N = Math.abs(d) * 4;
      for (let i = 1; i <= N; i++) await p.mouse.move(...punto(1 + d * Math.PI / 6 * i / N + .12 * i / N));
      await p.mouse.up(); en = n;
      await p.waitForTimeout(450);
    };
    const marcar = async ns => { en = 0; for (const n of ns) await girar(n); };

    await p.mouse.click(...punto(1));
    ok('un toque sin girar no pone número', await p.$eval('[data-r=cero]', e => e.hidden), true);
    await girar(5);
    ok('soltar sí', await p.$eval('[data-r=cero]', e => e.hidden), false);
    await p.click('[data-r=cero]');
    ok('«De cero» los borra', await p.$eval('[data-r=cero]', e => e.hidden), true);
    en = 5;
    for (const n of [3, 3, 11, 0, 7, 10]) await girar(n);   // con uno repetido: vuelta entera
    okQue('a los seis pregunta al servidor', await hasta(async () => giros.length === 1, 5000));
    ok('con los números que tocaban', giros[0], [3, 3, 11, 0, 7, 10]);
    await p.waitForTimeout(2600);
    ok('si no es, la rueda sigue puesta y a cero', [(await p.$$('.ru')).length, await p.$eval('.ru-puerta', e => e.getAttribute('aria-valuenow'))], [1, '0']);
    okQue('y no lo escribe', /Espera/.test(await mensaje()), await mensaje());

    ruedaRes = { status: 429, body: '{"espera_s":600}' };
    await marcar([1, 2, 3, 4, 5, 6]);
    okQue('si la rueda está agotada, lo dice', await hasta(async () => /La rueda también tiene que esperar: 10:00/.test(await mensaje()), 5000), await mensaje());
    okQue('y luego vuelve la cuenta atrás', await hasta(async () => /Demasiados/.test(await mensaje()), 8000));

    ruedaRes = { status: 200, body: '{"ok":true}' }; pinRes = { status: 200, body: '{"ok":true}' };
    await marcar([1, 2, 3, 4, 5, 6]);
    okQue('si acierta, vuelve el teclado', await hasta(async () => (await p.$$('.ru')).length === 0, 8000));
    okQue('y dice que ya se puede', /volver a probar/.test(await mensaje()), await mensaje());
    ok('con las teclas vivas y las casillas a la vista', await p.evaluate(() => [document.querySelectorAll('.pu-tecla:disabled').length,
      getComputedStyle(document.querySelector('#puZona')).display !== 'none', document.querySelectorAll('.pu-punto.lleno').length]), [0, true, 0]);
    ok('acertar la rueda no entra en el panel', (await p.$$('.pu')).length, 1);
    okQue('sin errores de página', err.length === 0, err.join(' | '));
    await p.close();
  }
  {
    const { p } = await abrir({ sesion: false });
    await p.route('**/api/val/auth', r => r.fulfill({ status: 429, contentType: 'application/json', body: '{"espera_s":3}' }));
    await p.route('**/rueda.js', r => r.abort());
    await hasta(() => p.$('.pu'), 20000);
    await teclear(p, '9999');
    okQue('si la rueda no se descarga, queda la cuenta atrás de siempre',
      await hasta(async () => /Espera/.test(await p.$eval('#puError', e => e.textContent)), 8000));
    ok('con su teclado apagado', [await p.$eval('#puPad', e => e.hidden), await p.$$eval('.pu-tecla:not(:disabled)', e => e.length)], [false, 1]);
    await p.close();
  }
  {
    const { p } = await abrir({ sesion: false });
    await p.route('**/api/val/auth', r => r.fulfill({ status: 429, contentType: 'application/json', body: '{"espera_s":4}' }));
    await hasta(() => p.$('.pu'), 20000);
    await teclear(p, '9999');
    await hasta(() => p.$('.ru'), 8000);
    okQue('si la espera se acaba sola, la rueda se quita', await hasta(async () => (await p.$$('.ru')).length === 0, 9000));
    ok('y vuelve el teclado', await p.$$eval('.pu-tecla:disabled', e => e.length), 0);
    await p.close();
  }

  console.log('\n=== 4b ter. ELEGIR LA COMBINACIÓN ===');
  {
    const { p, err } = await abrir({ sesion: true, viewport: { width: 390, height: 844 } });
    const guardadas = []; let status = 200;
    await p.route('**/api/val/rueda', r => { guardadas.push(JSON.parse(r.request().postData()).rueda);
      return r.fulfill({ status, contentType: 'application/json', body: '{}' }); });
    const texto = () => p.$eval('.pu-error', e => e.textContent);
    await hasta(() => p.$('.panel'), 25000);
    await p.goto(BASE + '/val/v2/?rueda', { waitUntil: 'load' });
    okQue('con ?rueda se abre sola', await hasta(() => p.$('.ru'), 30000));
    ok('y la dirección se limpia', await p.evaluate(() => location.search), '');
    ok('el panel de detrás no se tabula', await p.$eval('.marco', e => e.inert), true);
    ok('nada se sale', await p.evaluate(() => [...document.querySelectorAll('.pu *')].filter(e => {
      const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight || r.top < 0); }).length), 0);
    let en = 0;
    const girar = async n => {
      const g = await p.$eval('.ru-puerta', e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2 * .7]; });
      const q = a => [g[0] + Math.cos(a) * g[2], g[1] + Math.sin(a) * g[2]], d = ((en - n + 18) % 12) - 6 || 12;
      await p.mouse.move(...q(1)); await p.mouse.down();
      for (let i = 1; i <= Math.abs(d) * 4; i++) await p.mouse.move(...q(1 + d * Math.PI / 6 * i / (Math.abs(d) * 4)));
      await p.mouse.up(); en = n; await p.waitForTimeout(450);
    };
    const marcar = async ns => { en = 0; for (const n of ns) await girar(n); await p.waitForTimeout(2500); };
    const huecos = () => p.$$eval('.ru-elegidos span', e => e.map(x => x.textContent));
    for (const n of [4, 9]) await girar(n);
    ok('al elegir se ven los números', await huecos(), ['4', '9', '', '', '', '']);
    await p.click('[data-r=cero]');
    ok('«De cero» los quita', await huecos(), ['', '', '', '', '', '']);
    en = 9; for (const n of [1, 5, 8, 2, 11, 0]) await girar(n); await p.waitForTimeout(2500);
    okQue('pide repetirla', /repítela/.test(await texto()), await texto());
    await girar(3);
    ok('y ahí ya no se ven', (await huecos())[0], '•');
    await p.click('[data-r=cero]'); en = 3;
    for (const n of [1, 5, 8, 2, 11, 1]) await girar(n); await p.waitForTimeout(2500);
    okQue('si no coincide, lo dice', /No coinciden/.test(await texto()), await texto());
    ok('y no ha guardado nada', guardadas, []);
    await marcar([7, 7, 7, 7, 7, 7]);
    okQue('una fácil no vale', /Demasiado fácil/.test(await texto()), await texto());
    status = 503;
    await marcar([1, 5, 8, 2, 11, 0]); await marcar([1, 5, 8, 2, 11, 0]);
    okQue('si el servidor falla, no dice que está', /No se ha podido guardar/.test(await texto()), await texto());
    status = 200;
    await marcar([1, 5, 8, 2, 11, 0]); await marcar([1, 5, 8, 2, 11, 0]);
    okQue('a la segunda igual, guardada', await hasta(async () => /guardada/.test(await p.$eval('.pu-sub', e => e.textContent)), 5000));
    ok('con sus seis números', guardadas.at(-1), [1, 5, 8, 2, 11, 0]);
    await p.click('.ru-hecho');
    ok('«Listo» devuelve el panel', [(await p.$$('.pu')).length, await p.$eval('.marco', e => e.inert)], [0, false]);
    await p.click('#tmAbrir'); await p.click('#tmRueda');
    okQue('también se abre desde el engranaje', await hasta(() => p.$('.ru'), 8000));
    await p.click('[data-r=salir]');
    ok('y se cancela', [(await p.$$('.pu')).length, await p.$eval('.marco', e => e.inert)], [0, false]);
    okQue('sin errores de página', err.length === 0, err.join(' | '));
    await p.close();
  }

  console.log('\n=== 4c. LLEGANDO DESDE EL VAULT ===');
  {
    const { p } = await abrir({ sesion: false });
    const entrada = () => p.evaluate(() => document.querySelector('.pu-punto')?.getAnimations().length ?? -1);
    await hasta(() => p.$('.pu'), 20000);
    ok('entrando directo, las casillas ya están en su sitio', await entrada(), 0);
    await p.evaluate(() => sessionStorage.setItem('plsdash:vault', String(Date.now())));
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => document.querySelector('.pu'), null, { timeout: 20000, polling: 'raf' });
    okQue('desde el Vault, vienen volando', (await entrada()) > 0);
    ok('y la marca se gasta', await p.evaluate(() => sessionStorage.getItem('plsdash:vault')), null);
    okQue('acaban en la fila', await hasta(async () => (await entrada()) === 0, 5000));
    await teclear(p, '1234');
    okQue('y el PIN funciona igual', await hasta(async () => (await p.$$('.pu')).length === 0, 15000));
    await p.close();
  }

  console.log('\n=== 5. EL CIERRE DE SESIÓN, QUE EN EL V1 MENTÍA ===');
  {
    /* ⚠ ÉSTA ES LA PRUEBA QUE JUSTIFICA TODO EL CAMBIO. Con el logout roto, el
       v1 navegaba a «/» igual y la cookie se quedaba: parecía que salías. */
    const { p } = await abrir({ sesion: true, logoutOk: false });
    await hasta(() => p.$('.panel'), 25000);
    await p.click('#tmAbrir');
    await hasta(() => p.$('#tmSalir'), 5000);
    await p.click('#tmSalir');
    await hasta(async () => /No se pudo/.test(await p.$eval('#tmSalir', e => e.textContent)), 8000);
    const t = await p.$eval('#tmSalir', e => e.textContent);
    okQue('lo dice en el propio botón', /No se pudo cerrar/.test(t), t);
    okQue('y NO ha navegado', new URL(p.url()).pathname.startsWith('/val/v2'), p.url());
  }
  {
    const { p } = await abrir({ sesion: true, logoutOk: true });
    await hasta(() => p.$('.panel'), 25000);
    await p.click('#tmAbrir');
    await hasta(() => p.$('#tmSalir'), 5000);
    await p.click('#tmSalir');
    okQue('cuando sí se cierra, navega a la portada',
      await hasta(() => p.evaluate(() => location.pathname === '/'), 10000), p.url());
    await p.close();
  }

  console.log('\n=== 6. LA SESIÓN QUE CADUCA CON EL PANEL ABIERTO ===');
  {
    /* Antes esto dejaba el panel puesto con «SIN SESIÓN» en una esquina y los
       números congelados: parece que va y no va. */
    const { p, estado } = await abrir({ sesion: true });
    await hasta(() => p.$('.panel'), 25000);
    estado.sesion = false;
    await p.evaluate(() => window.__pintar && null);   // no toca nada: solo espera
    okQue('al refrescar vuelve la puerta',
      await hasta(() => p.$('.pu'), 30000), 'no volvió en 30 s');
    await p.close();
  }

  console.log('\n=== 7. EL PANEL DE DETRÁS NO SE PUEDE TABULAR ===');
  {
    const { p } = await abrir({ sesion: false });
    await hasta(() => p.$('.pu'), 20000);
    ok('el marco queda inerte', await p.$eval('.marco', e => e.inert === true), true);
    await p.close();
  }

  console.log('\n=== 8. A 390 NADA SE SALE ===');
  {
    const { p } = await abrir({ sesion: false, viewport: { width: 390, height: 844 } });
    await hasta(() => p.$('.pu'), 20000);
    const m = await p.evaluate(() => {
      const ancho = document.documentElement.clientWidth;
      const problemas = [];
      if (document.documentElement.scrollWidth > ancho)
        problemas.push('desborda ' + (document.documentElement.scrollWidth - ancho));
      for (const e of document.querySelectorAll('.pu *')) {
        const r = e.getBoundingClientRect();
        if (r.width && (r.right > ancho + 1 || r.left < -1)) problemas.push(e.className + ' se sale');
      }
      const t = document.querySelector('.pu-tecla').getBoundingClientRect();
      return { problemas: [...new Set(problemas)], tecla: [Math.round(t.width), Math.round(t.height)] };
    });
    ok('nada que señalar', m.problemas, []);
    okQue('y las teclas llegan a 44px', m.tecla[1] >= 44, JSON.stringify(m.tecla));
    await p.close();
  }

  console.log('\n=== 9. `/val/` SIGUE LLEVANDO AL PANEL ===');
  {
    /* ⚠ El v1 vivía aquí. Ahora es una redirección, y tiene que seguir
       funcionando: es a donde lleva el Vault de la portada y lo que hay en los
       marcadores. Dejarlo en 404 rompería el único camino hasta el panel. */
    const { p } = await abrir({ sesion: true });
    /* Se llega desde la portada, que es como se llega de verdad: el Vault
       navega a `/val/`. Y así el «atrás» de abajo comprueba lo que importa. */
    await p.goto(BASE + '/', { waitUntil: 'load' });
    await p.goto(BASE + '/val/', { waitUntil: 'load' });
    okQue('acaba en /val/v2/',
      await hasta(() => p.evaluate(() => location.pathname === '/val/v2/'), 15000), p.url());
    okQue('y el panel arranca', await hasta(() => p.$('.panel'), 25000));
    /* ⚠ La redirección NO deja entrada en el historial. Con `location.href` en
       vez de `replace`, atrás volvería a `/val/`, que redirige otra vez: te
       quedas encerrado en el panel sin poder salir con el botón de atrás. */
    await p.goBack().catch(() => {});
    okQue('atrás vuelve a la portada, no rebota',
      await hasta(() => p.evaluate(() => location.pathname === '/'), 10000), p.url());
    await p.close();
  }
  {
    const { p } = await abrir({ sesion: false });
    await p.goto(BASE + '/val/', { waitUntil: 'load' });
    okQue('y sin sesión lleva a la puerta, no a un 404',
      await hasta(() => p.$('.pu'), 20000), p.url());
    await p.close();
  }

  await b.close();
  terminar();
})();

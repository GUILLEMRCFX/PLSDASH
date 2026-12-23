/**
 * Elegir la combinación de la rueda de caja fuerte, desde dentro del panel.
 *
 * Se gira dos veces, como al cambiar una contraseña: la primera la enseña —la
 * estás eligiendo, hay que poder leerla— y la segunda no, para comprobar que te
 * la sabes. Solo la segunda llega al servidor, a `/api/val/rueda`, que exige
 * sesión. La combinación no se guarda en este aparato.
 *
 * Se abre desde el engranaje o entrando a `/val/v2/?rueda`.
 */

import { t } from './paneles/i18n.js';

const API = '/api/val';
let abierta = false;

export async function elegirCombinacion() {
  if (abierta) return;
  abierta = true;
  let m;
  try {
    m = await import('./rueda.js');
    await m.prepararRueda();
  } catch (e) {
    console.error('[combinacion] no se pudo cargar la rueda:', e);
    abierta = false;
    return;
  }

  const capa = document.createElement('div');
  capa.className = 'pu';
  capa.setAttribute('role', 'dialog');
  capa.setAttribute('aria-modal', 'true');
  capa.setAttribute('aria-label', t('Combinación de la rueda'));
  capa.innerHTML = `
    <div class="pu-caja" tabindex="-1">
      <h1 class="pu-tit">${t('Combinación de la rueda')}</h1>
      <p class="pu-sub">${t('Gira hasta cada número y suelta.')}</p>
      <p class="pu-error" role="status" aria-live="polite"></p>
      <div class="ru-elegidos">${'<span></span>'.repeat(6)}</div>
    </div>`;
  document.body.appendChild(capa);
  const caja = capa.querySelector('.pu-caja');
  const aviso = capa.querySelector('.pu-error');
  const huecos = [...capa.querySelectorAll('.ru-elegidos span')];
  // El panel de detrás no se puede recorrer con el tabulador.
  const marco = document.querySelector('.marco');
  if (marco) marco.inert = true;

  let primera = null;
  const pintar = ns => huecos.forEach((h, i) => {
    h.textContent = i >= ns.length ? '' : primera ? '•' : ns[i];
    h.classList.toggle('en', i === ns.length);
  });
  const empezar = texto => { primera = null; aviso.textContent = texto; return false; };

  async function comprobar(ns) {
    if (!primera) {
      if (new Set(ns).size < 3) return empezar(t('Demasiado fácil: usa al menos tres números distintos.'));
      primera = ns;
      aviso.textContent = t('Ahora repítela para confirmar.');
      return 'sigue';
    }
    if (primera.join() !== ns.join()) return empezar(t('No coinciden. Elígela otra vez.'));
    try {
      const res = await fetch(API + '/rueda', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rueda: ns }),
      });
      if (res.ok) return true;
      return empezar(t(res.status === 401 ? 'La sesión ha caducado. Entra otra vez con el PIN.' : 'No se ha podido guardar. Prueba otra vez.'));
    } catch {
      return empezar(t('No se pudo conectar. Revisa tu conexión.'));
    }
  }

  const rueda = m.montarRueda(caja, {
    comprobar,
    alPoner: pintar,
    salir: 'Cancelar',
    alSalir: cerrar,
    alAbrir() {
      rueda.destruir();
      capa.querySelector('.ru-elegidos').remove();
      capa.querySelector('.pu-sub').textContent = t('Combinación guardada.');
      aviso.textContent = t('Apúntala: no se puede volver a ver, solo cambiarla.');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pu-tecla ru-hecho';
      b.textContent = t('Listo');
      b.addEventListener('click', cerrar);
      caja.appendChild(b);
      b.focus({ preventScroll: true });
    },
  });

  function alTeclear(ev) { if (ev.key === 'Escape') cerrar(); }
  function cerrar() {
    document.removeEventListener('keydown', alTeclear);
    rueda.destruir();
    capa.remove();
    if (marco) marco.inert = false;
    abierta = false;
  }
  document.addEventListener('keydown', alTeclear);
  aviso.textContent = t('Elige seis números.');
  pintar([]);
  caja.focus({ preventScroll: true });
}

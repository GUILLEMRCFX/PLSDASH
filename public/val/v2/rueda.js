/**
 * La rueda de caja fuerte: la puerta acorazada del Vault, cerrada, en la
 * pantalla de espera del PIN. Quien se queda bloqueado ve una puerta y una
 * cuenta atrás; quien sabe que gira y conoce los seis números, se la salta.
 *
 * ## Quién decide
 *
 * El servidor. De aquí salen seis números hacia `/api/val/auth` y vuelve un sí
 * o un no; la combinación la elige el propietario en el panel
 * (`combinacion.js`) y no está en ningún fichero. Leer este código dice que la rueda existe, no cuál es la combinación. Y
 * acertarla no abre sesión: quita la espera, y luego hay que poner el PIN.
 *
 * ## El gesto
 *
 * Girar el aro hasta que el número quede bajo la flecha y SOLTAR: soltar es lo
 * que lo pone. El sentido da igual. Un toque sin girar no cuenta, para que
 * apoyar el dedo no estropee la combinación.
 *
 * ## El dibujo
 *
 * El mismo metal que `/vault.js`, sin la pared y con seis pilotos. El
 * sombreador está copiado y no compartido: aquel es un script suelto de la
 * portada pública, que se puede quitar borrando su etiqueta, y este módulo solo
 * se descarga cuando hay un bloqueo. Sin WebGL queda un disco oscuro con sus
 * números, que gira igual. En reposo no hay ningún `requestAnimationFrame`.
 */

import { t } from './paneles/i18n.js';

const PASO = Math.PI / 6;          // doce posiciones
const LARGO = 6;
const mod = (a, b) => ((a % b) + b) % b;
const pausa = ms => new Promise(r => setTimeout(r, ms));

// Coordenadas en px CSS desde la esquina de arriba a la izquierda.
const FRAGMENTO = `
precision highp float;
uniform vec2 S;uniform vec2 C;uniform float D,R,p,ab,cx,gir;uniform float L[6];uniform float ton;
#define PI 3.14159265
float h1(float n){return fract(sin(n*127.1)*43758.5);}
float h2(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5);}
float ns(float x){float i=floor(x);return mix(h1(i),h1(i+1.),smoothstep(0.,1.,x-i));}
vec3 CI=vec3(.165,.83,.94),NA=vec3(1.,.5,.2);
// metal torneado: los brillos salen en abanico, como en un disco de aluminio
vec3 torno(float a,float r,float g){
  float s=pow(abs(cos(a+.62)),22.)*.85+pow(abs(cos(a-.95)),46.)*.5+pow(abs(cos(a+1.9)),9.)*.16;
  float gr=.8+.4*ns(r*230.)+.15*ns(r*61.);
  return vec3(.085,.1,.115)*gr+vec3(.62,.75,.82)*s*gr*g;
}
float bis(float r,float a,float b,float w){return smoothstep(a,a+w,r)*smoothstep(b,b-w,r);}
void main(){
  vec2 P=vec2(gl_FragCoord.x,S.y*D-gl_FragCoord.y)/D;
  vec2 q=(P-C)/R;float r=length(q),a=atan(q.y,q.x),e=1.6/R;
  vec3 c;
  c=vec3(0.);
  // marco fijo
  float m=smoothstep(1.06,1.06-e,r);
  vec3 f=torno(a,r,.62)*1.05;
  f+=vec3(.5,.6,.66)*(smoothstep(.02,.0,abs(r-1.045))*(.25+.75*max(0.,dot(normalize(q),normalize(vec2(-.6,-.8))))));
  f*=.45+.55*smoothstep(.86,.895,r);
  c=mix(c,f,m);
  // seis pilotos en el arco de abajo
  vec3 cp=ton>0.?mix(NA,vec3(.25,.95,.55),ton):mix(NA,vec3(1.,.10,.10),-ton);
  for(int i=0;i<6;i++){float an=1.5708+(2.5-float(i))*.245;vec2 b=vec2(cos(an),sin(an))*.965;float d=length(q-b);
    float on=L[i];
    c=mix(c,vec3(.012),smoothstep(.060,.053,d));
    vec3 z=mix(vec3(.10,.055,.03),mix(cp,vec3(1.,.95,.85),smoothstep(.040,.0,d))*1.25,min(on,1.));
    c=mix(c,z,smoothstep(.044,.036,d));c+=vec3(.5)*smoothstep(.016,.0,length(q-b+vec2(.014,.016)))*.5;
    c+=cp*on*(.5*exp(-d*13.)+.12*exp(-d*4.));}
  // anillo que gira
  float ra=a-gir,ar=bis(r,.655,.875,e);
  vec3 g=torno(a+gir*.12,r,.95);
  float k=fract(ra/(2.*PI)*72.)-.5;float mo=smoothstep(.845,.85,r);
  g*=mix(1.,.35+.9*smoothstep(.1,.34,abs(k)),mo);
  float u=ra/(2.*PI)*60.,ui=floor(u+.5),ud=abs(u-ui)/60.*2.*PI*r;
  float larga=mod(ui,5.)<.5?1.:0.;
  float mk=smoothstep(.007+larga*.005,.002+larga*.004,ud)*bis(r,mix(.806,.79,larga),.832,.005);
  g=mix(g,mix(vec3(.75,.85,.9),NA*1.2,larga*p),mk*.9);
  g+=vec3(.55,.66,.72)*smoothstep(.014,.0,abs(r-.838))*.35;
  g*=.4+.6*smoothstep(.655,.70,r);
  c=mix(c,g,ar);
  // laminas
  float ap=p*p*.30+ab*.45,ir=smoothstep(.665,.665-e,r);
  float rot=.35+ap*2.3;vec3 l=vec3(0.);float dentro=1.,dmin=-9.;
  for(int i=0;i<8;i++){
    float x0=rot+float(i)*PI/4.,x1=x0+PI/4.;
    float d0=dot(q,vec2(cos(x0),sin(x0)))-ap,d1=dot(q,vec2(cos(x1),sin(x1)))-ap;
    dmin=max(dmin,d0);
    if(d0>0.&&d1<=0.){dentro=0.;
      vec2 n=vec2(cos(x0+.5),sin(x0+.5)),tg=vec2(-n.y,n.x);
      float br=.82+.36*ns(dot(q,n)*150.+float(i)*17.);
      float li=pow(max(0.,dot(n,normalize(vec2(-.55,-.83)))),2.)*.42+pow(max(0.,dot(n,normalize(vec2(.8,.6)))),4.)*.13+.075;
      li*=.7+.5*pow(abs(cos(dot(q,tg)*2.6+float(i))),3.);
      l=vec3(.78,.9,.97)*li*br;
      l*=.18+.82*smoothstep(0.,.13,-d1);
      l+=vec3(.7,.9,1.)*smoothstep(.011,.003,d0)*(.12+.5*p);
      l+=mix(CI,vec3(1.),.15)*exp(-d0*9.)*(p*p*.5+ab*.6);
    }}
  l*=.35+.65*smoothstep(.665,.56,r);
  // lo que hay dentro
  float di=length(q);
  vec3 lu=CI*(.10+1.1*exp(-di*(7.-4.*ab)))+vec3(1.)*exp(-di*di*(70.-55.*ab))*(.35+p)+CI*.25*pow(max(0.,1.-di),3.);
  lu*=(.15+1.1*p+ab*.7);
  vec2 ce=floor(q*24.),fr=fract(q*24.)-.5-(vec2(h2(ce+3.),h2(ce+9.))-.5)*.6;lu+=vec3(.8,1.,1.)*step(.90,h2(ce))*smoothstep(.13,.02,length(fr))*.55*p;
  c=mix(c,mix(l,lu,dentro),ir);
  c+=CI*exp(-r*2.6)*(p*p*.16+ab*.5);
  c=c/(1.+max(vec3(0.),c-.75)*.7);c=pow(max(c,0.),vec3(.86));c+=(h2(gl_FragCoord.xy)-.5)/255.;
  float al=smoothstep(1.06,1.06-e,r);gl_FragColor=vec4(c*al,al);
}
`;

/** La hoja de estilo. Hay que esperarla antes de montar la rueda. */
let hoja = null;
export function prepararRueda() {
  hoja ??= new Promise(listo => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL('./rueda.css', import.meta.url);
    l.onload = l.onerror = listo;
    document.head.appendChild(l);
  });
  return hoja;
}

/** Un tic por muesca y un golpe al encajar. En silencio si el audio no va. */
function crearSonido() {
  let ac = null;
  return {
    // Los navegadores solo dejan sonar si se arranca dentro de un toque.
    despertar() {
      try {
        // «ambient» respeta el interruptor de silencio y no corta la música.
        if (navigator.audioSession) navigator.audioSession.type = 'ambient';
        ac = ac || new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state === 'suspended') ac.resume().catch(() => {});
      } catch { ac = null; }
    },
    golpe(de, a, dura, volumen, onda) {
      if (!ac) return;
      const o = ac.createOscillator(), g = ac.createGain(), ya = ac.currentTime;
      o.type = onda;
      o.frequency.setValueAtTime(de, ya);
      o.frequency.exponentialRampToValueAtTime(a, ya + dura);
      g.gain.setValueAtTime(volumen, ya);
      g.gain.exponentialRampToValueAtTime(0.0001, ya + dura);
      o.connect(g).connect(ac.destination);
      o.start(ya); o.stop(ya + dura);
    },
    cerrar() { ac?.close().catch(() => {}); ac = null; },
  };
}

/**
 * @param {HTMLElement} donde
 * @param {(numeros:number[]) => Promise<boolean|'sigue'>} o.comprobar  qué
 *   pasa con los seis: `true` abre, `false` es que no, y `'sigue'` los da por
 *   buenos y deja la rueda lista para otros seis. Lo que haya que decir, lo
 *   dice quien llama.
 * @param {(numeros:number[]) => void} [o.alPoner]  cada vez que cambian.
 * @param {() => void} o.alAbrir  con la puerta ya abierta y fundida.
 * @param {() => void} o.alSalir
 * @returns {{destruir: Function}}
 */
export function montarRueda(donde, { comprobar, alAbrir, alSalir, alPoner = () => {}, salir = 'Salir' }) {
  const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const caja = document.createElement('div');
  caja.className = 'ru';
  caja.innerHTML = `
    <div class="ru-puerta" role="slider" tabindex="0" aria-label="${t('Rueda de la puerta')}"
         aria-valuemin="0" aria-valuemax="11" aria-valuenow="0">
      <canvas></canvas>
      <div class="ru-nums" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<i>${i}</i>`).join('')}</div>
      <svg class="ru-flecha" viewBox="0 0 15 13" aria-hidden="true"><path d="M1 1h13L7.5 12z"/></svg>
      <div class="ru-cifra" aria-hidden="true">0</div>
    </div>
    <div class="ru-pie">
      <button class="pu-tecla pu-tecla-sec" type="button" data-r="salir"><span data-i18n="${salir}">${t(salir)}</span></button>
      <button class="pu-tecla pu-tecla-sec" type="button" data-r="cero" hidden><span data-i18n="De cero">${t('De cero')}</span></button>
    </div>`;
  donde.appendChild(caja);

  const puerta = caja.querySelector('.ru-puerta');
  const lienzo = caja.querySelector('canvas');
  const nums = caja.querySelector('.ru-nums');
  const cifra = caja.querySelector('.ru-cifra');
  const cero = caja.querySelector('[data-r="cero"]');
  const sonido = crearSonido();

  // ─────────────────────────────────────────────── WebGL
  let gl = lienzo.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true });
  const U = {};
  const sinGl = () => { gl = null; puerta.classList.add('sin-gl'); };
  if (gl) {
    const prog = gl.createProgram();
    const pieza = (tipo, src) => {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    };
    pieza(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}');
    pieza(gl.FRAGMENT_SHADER, FRAGMENTO);
    gl.bindAttribLocation(prog, 0, 'a');
    gl.linkProgram(prog);
    if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      for (const n of ['S', 'C', 'D', 'R', 'p', 'ab', 'gir', 'ton', 'L']) U[n] = gl.getUniformLocation(prog, n);
    } else {
      console.error('[rueda] el sombreador no compila:', gl.getProgramInfoLog(prog));
      sinGl();
    }
  } else sinGl();
  // iOS tira contextos cuando le falta memoria: sigue girando, sin metal.
  lienzo.addEventListener('webglcontextlost', sinGl);

  // ─────────────────────────────────────────────── estado
  let bruto = 0, visto = 0;          // el giro del dedo y el que se ve
  let meta = null;                   // adónde se va sola al soltar
  let fase = 'lista';                // lista · mira · mal · abre · fuera
  let puestos = [];
  const luces = [0, 0, 0, 0, 0, 0];
  let tono = 0, tonoMeta = 0;        // −1 rojo · 0 naranja · 1 verde
  let luz = 0, luzMeta = 0, abre = 0, abreMeta = 0;
  let raf = 0, antes = 0, lado = 0, densidad = 1;
  let dedo = null, angulo = 0, ultimo = 0, movido = false, apaga = 0;

  // Con el aro a la derecha llega a la flecha el número de antes, no el siguiente.
  const numero = g => mod(-Math.round(g / PASO), 12);

  function talla() {
    lado = puerta.clientWidth;
    if (!lado) return;
    densidad = Math.min(2.5, window.devicePixelRatio || 1);
    lienzo.width = lienzo.height = Math.round(lado * densidad);
    const r = lado / 2 / 1.08 * 0.722;
    [...nums.children].forEach((e, i) => {
      const a = i * PASO - Math.PI / 2;
      e.style.transform = `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r}px) rotate(${i * 30}deg)`;
    });
    pintar();
  }

  function pintar() {
    nums.style.transform = `rotate(${visto}rad)`;
    if (!gl) return;
    gl.viewport(0, 0, lienzo.width, lienzo.height);
    gl.uniform2f(U.S, lado, lado); gl.uniform2f(U.C, lado / 2, lado / 2);
    gl.uniform1f(U.D, densidad); gl.uniform1f(U.R, lado / 2 / 1.08);
    gl.uniform1f(U.p, luz); gl.uniform1f(U.ab, abre);
    gl.uniform1f(U.gir, visto); gl.uniform1f(U.ton, tono); gl.uniform1fv(U.L, luces);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Cerca de cada número la rueda se pega; a medio camino, se suelta.
  function iman(g) {
    const c = Math.round(g / PASO) * PASO, d = (g - c) / (PASO / 2);
    return c + Math.sign(d) * Math.pow(Math.abs(d), 1.9) * PASO / 2;
  }

  function bucle(ahora) {
    const dt = Math.min(0.034, Math.max(0.001, (ahora - antes) / 1000));
    antes = ahora;
    let vivo = false;
    const hacia = (v, m, k) => {
      const n = v + (m - v) * Math.min(1, dt * (quieto ? 60 : k));
      if (Math.abs(m - n) > 0.0008) { vivo = true; return n; }
      return m;
    };
    visto = meta === null ? hacia(visto, iman(bruto), 34) : hacia(visto, meta, fase === 'lista' ? 16 : 7);
    if (meta !== null && visto === meta) { bruto = meta; meta = null; }
    const mira = fase === 'mira';
    for (let i = 0; i < LARGO; i++)
      luces[i] = hacia(luces[i], mira ? 1 + (quieto ? 0 : 0.5 * Math.sin(ahora / 90 + i)) : i < puestos.length ? 1 : 0, mira ? 30 : 14);
    tono = hacia(tono, tonoMeta, 12);
    luz = hacia(luz, luzMeta, 6);
    abre = hacia(abre, abreMeta, 5);
    pintar();
    raf = vivo || dedo !== null || mira ? requestAnimationFrame(bucle) : 0;
  }
  function andar() {
    if (raf) return;
    antes = performance.now();
    raf = requestAnimationFrame(bucle);
  }

  // ─────────────────────────────────────────────── el gesto
  /** Ángulo del dedo y distancia al centro, en radios. */
  function sitio(ev) {
    const r = puerta.getBoundingClientRect();
    const x = ev.clientX - r.left - r.width / 2, y = ev.clientY - r.top - r.height / 2;
    return [Math.atan2(y, x), Math.hypot(x, y) / (r.width / 2)];
  }

  function marcar(n) {
    cifra.textContent = n;
    puerta.setAttribute('aria-valuenow', n);
    [...nums.children].forEach((e, i) => e.classList.toggle('en', i === n));
  }

  function muesca() {
    const n = numero(bruto);
    if (n === ultimo) return;
    ultimo = n; movido = true;
    marcar(n);
    sonido.golpe(2400, 900, 0.022, 0.07, 'square');
  }

  puerta.addEventListener('pointerdown', ev => {
    if (fase !== 'lista' || dedo !== null) return;
    const [a, r] = sitio(ev);
    if (r < 0.2 || r > 1) return;
    sonido.despertar();
    dedo = ev.pointerId; angulo = a; movido = false;
    // Si la rueda aún iba de camino al número anterior, se queda donde está.
    bruto = visto; meta = null;
    ultimo = numero(bruto); marcar(ultimo);
    clearTimeout(apaga); cifra.style.opacity = 1;
    try { puerta.setPointerCapture(dedo); } catch {}
    andar();
  });

  puerta.addEventListener('pointermove', ev => {
    if (ev.pointerId !== dedo) return;
    const [a, r] = sitio(ev);
    let d = a - angulo;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    angulo = a;
    // Pasando por el centro, un milímetro son noventa grados.
    if (r < 0.14) return;
    bruto += d;
    muesca();
  });

  const soltar = cuenta => ev => {
    if (ev.pointerId !== dedo) return;
    dedo = null;
    if (!cuenta) movido = false;
    encajar();
  };
  puerta.addEventListener('pointerup', soltar(true));
  puerta.addEventListener('pointercancel', soltar(false));   // una llamada, un gesto del sistema

  // Con teclado: flechas para girar, Intro para poner el número.
  puerta.addEventListener('keydown', ev => {
    if (fase !== 'lista') return;
    const s = { ArrowLeft: 1, ArrowDown: 1, ArrowRight: -1, ArrowUp: -1 }[ev.key];
    if (s) {
      ev.preventDefault();
      sonido.despertar();
      bruto = Math.round((meta ?? bruto) / PASO) * PASO + s * PASO; meta = null;
      clearTimeout(apaga); cifra.style.opacity = 1;
      muesca(); andar();
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      movido = true; encajar();
    }
  });

  function encajar() {
    meta = Math.round(bruto / PASO) * PASO;
    clearTimeout(apaga);
    apaga = setTimeout(() => { cifra.style.opacity = 0; }, 420);
    andar();
    if (!movido) return;
    movido = false;
    puestos.push(numero(meta));
    alPoner(puestos.slice());
    sonido.golpe(210, 70, 0.13, 0.4, 'triangle');
    sonido.golpe(1500, 500, 0.03, 0.08, 'square');
    cero.hidden = false;
    if (puestos.length === LARGO) mirar();
  }

  async function mirar() {
    fase = 'mira'; cero.hidden = true; andar();
    // Un mínimo de suspense: contestar en 40 ms parecería que no ha mirado.
    const [bien] = await Promise.all([comprobar(puestos.slice()).catch(() => false), pausa(quieto ? 0 : 850)]);
    if (fase === 'fuera') return;
    if (bien === true) return abrir();

    fase = 'mal'; tonoMeta = bien ? 1 : -1; andar();
    if (bien) sonido.golpe(420, 880, 0.3, 0.06, 'sine');
    else sonido.golpe(130, 60, 0.3, 0.45, 'sawtooth');
    if (!quieto && !bien) puerta.animate([0, -9, 8, -6, 4, 0].map(x => ({ transform: `translateX(calc(-50% + ${x}px))` })), { duration: 420 });
    await pausa(650);
    if (fase === 'fuera') return;
    puestos = []; alPoner([]); meta = Math.round(visto / (2 * Math.PI)) * 2 * Math.PI; andar();
    await pausa(600);
    if (fase === 'fuera') return;
    tonoMeta = 0; fase = 'lista'; ultimo = 0; marcar(0); andar();
  }

  async function abrir() {
    fase = 'abre'; tonoMeta = 1; luzMeta = 1; abreMeta = 1;
    meta = visto + Math.PI * 1.1;
    andar();
    sonido.golpe(90, 45, 0.7, 0.5, 'triangle');
    sonido.golpe(420, 880, 0.5, 0.06, 'sine');
    await pausa(quieto ? 200 : 900);
    if (fase === 'fuera') return;
    if (!quieto) await puerta.animate(
      [{ opacity: 1, transform: 'translateX(-50%) scale(1)' }, { opacity: 0, transform: 'translateX(-50%) scale(1.9)' }],
      { duration: 420, easing: 'cubic-bezier(.6,0,.9,.6)', fill: 'forwards' }).finished.catch(() => {});
    if (fase !== 'fuera') alAbrir();
  }

  cero.addEventListener('click', () => {
    if (fase !== 'lista') return;
    puestos = []; cero.hidden = true; alPoner([]); andar();
  });
  caja.querySelector('[data-r="salir"]').addEventListener('click', () => alSalir());

  const ojo = window.ResizeObserver ? new ResizeObserver(talla) : null;
  ojo?.observe(puerta);
  marcar(0);
  talla();

  return {
    destruir() {
      fase = 'fuera';
      ojo?.disconnect();
      clearTimeout(apaga);
      cancelAnimationFrame(raf); raf = 0;
      puerta.getAnimations().forEach(a => a.cancel());
      sonido.cerrar();
      lienzo.removeEventListener('webglcontextlost', sinGl);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      gl = null;
      caja.remove();
    },
  };
}

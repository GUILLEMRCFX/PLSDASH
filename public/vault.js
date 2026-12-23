/**
 * PLSDASH — VaultEasterEgg
 *
 * La tarjeta del valor total es una puerta. Se arrastra hacia la derecha y
 * debajo hay una PUERTA ACORAZADA, quieta en su sitio: el dedo gira el anillo,
 * enciende cuatro pilotos —tantos como cifras tiene el PIN— y va abriendo las
 * láminas. Al llegar al final se abre del todo, la cruzas, y las cuatro luces
 * se sueltan y se juntan en un punto. En ese punto nace la esfera del panel o,
 * si no hay sesión, salen las cuatro casillas del PIN (`val/v2/puerta.js`).
 *
 * Elegida por el propietario el 23-dic-2026 en el taller de prototipos. Antes
 * fue una nube de partículas (ago-2026) y un dial dibujado a línea (oct-2026).
 *
 * ## No autentica
 *
 * Este módulo no pide ni comprueba el PIN, y no habla con `/api/val/auth`.
 * Solo navega. Quien pide el PIN es la puerta del panel.
 *
 * ## Quitarlo
 *
 * Borrar la etiqueta <script src="/vault.js"> de index.html. Este módulo no
 * toca nada del resto de la página: envuelve el hero al arrancar.
 *
 * ## Arrastre horizontal
 *
 * Hacia la derecha y no hacia abajo: la tarjeta está arriba del todo y el
 * gesto vertical es el de recargar en móvil. `touch-action: pan-y pinch-zoom`
 * le deja el eje vertical al navegador, así que los dos gestos no se disputan.
 *
 * ## WebGL a pelo, y solo si se arrastra
 *
 * El metal es un sombreador: los brillos en abanico y el relieve no salen con
 * trazos 2D. Son 5 KB y ninguna librería. El contexto NO se crea al cargar la
 * página —la portada es pública y casi nadie conoce el gesto— sino cuando el
 * dedo ya va en horizontal, dentro de la zona muerta. Sin WebGL queda la caja
 * oscura y la puerta sigue llevando al mismo sitio.
 */
(function () {
  'use strict';

  const CONFIG = {
    // Directo al panel y no a `/val/`: aquella es una redirección con un texto,
    // y se colaba un destello suyo entre el negro de aquí y el de allí.
    destino: '/val/v2/',

    // Zona muerta antes de responder. Se descuenta del recorrido, así que la
    // tarjeta arranca desde cero y no da un salto al engancharse.
    zonaMuerta: 30,

    // Recorrido completo. Soltando antes, la tarjeta vuelve y no pasa nada.
    recorrido: 244,

    // De completar el recorrido a navegar: abrir, cruzar y juntar las luces.
    msFinal: 980,
  };

  const hero = document.querySelector('.hero');
  if (!hero || !window.PointerEvent) return;

  const reduccion = window.matchMedia('(prefers-reduced-motion:reduce)');
  const acotar = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const suave = t => t * t * (3 - 2 * t);

  // ─────────────────────────────────────────────── estructura y estilos
  const css = document.createElement('style');
  css.textContent = `
.vault-caja{position:relative;margin-bottom:16px}
.vault-caja > .hero{
  margin-bottom:0;position:relative;z-index:2;will-change:transform;
  /* El navegador se queda el desplazamiento vertical y nosotros solo el
     horizontal, así que el scroll de la página nunca llega a disputarse.
     pinch-zoom va explícito para no perder el zoom con dos dedos. */
  touch-action:pan-y pinch-zoom;
}
/* La tarjeta es translúcida y tiene desenfoque: quieta, se vería la puerta
   detrás. Solo mientras se mueve se vuelve opaca. */
.vault-caja.abierta > .hero{background-color:#080c0f;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.18),-12px 0 30px rgba(0,0,0,.75),
    inset 1.5px 0 0 rgba(150,235,250,var(--vault-canto,.15))}
.vault-cripta{
  position:absolute;inset:0;z-index:1;border-radius:24px;overflow:hidden;
  background:#050709;pointer-events:none;visibility:hidden;
}
@media (max-width:760px){.vault-cripta{border-radius:20px}}
.vault-caja.abierta > .vault-cripta{visibility:visible}
.vault-lienzo{position:absolute;left:0;top:0;display:block;pointer-events:none}
.vault-lienzo.fuera{position:fixed;z-index:9997}
.vault-negro{position:fixed;inset:0;z-index:9998;background:#000;opacity:0}
.vault-negro.fondo{z-index:9996}
.vault-caja.agarrada > .hero{-webkit-user-select:none;user-select:none}
.vault-luz{position:fixed;left:0;top:0;width:14px;height:14px;margin:-7px;z-index:9999;
  border-radius:50%;pointer-events:none;opacity:0}`;
  document.head.appendChild(css);

  // Envolver el hero sin tocar el HTML de la página.
  const caja = document.createElement('div');
  caja.className = 'vault-caja';
  hero.parentNode.insertBefore(caja, hero);
  const cripta = document.createElement('div');
  cripta.className = 'vault-cripta';
  caja.appendChild(cripta);
  caja.appendChild(hero);

  // ─────────────────────────────────────────────────── el sombreador
  // Coordenadas en px CSS desde la esquina de arriba a la izquierda.
  const FRAGMENTO = `
precision highp float;
uniform vec2 S;uniform vec2 C;uniform float D,R,p,ab,cx,gir;uniform vec4 L;uniform vec4 caja;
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
  // la pared
  float gw=.75+.5*ns(P.y*2.7+ns(P.x*.02)*3.);
  c=vec3(.03,.037,.043)*gw*(1.2-.5*length((P-caja.xy)/caja.zw-vec2(.2,.1)));
  float junta=abs(P.y-C.y)-R*1.36;c*=.35+.65*smoothstep(0.,1.6,abs(junta));c+=vec3(.05,.06,.07)*smoothstep(1.4,0.,abs(junta-1.6));
  for(int i=0;i<4;i++){vec2 b=C+vec2(i<2?-1.:1.,mod(float(i),2.)<.5?-1.:1.)*vec2(R*.93,R*1.6);float d=length(P-b);
    vec3 t=torno(atan(P.y-b.y,P.x-b.x),d*.02,.5);c=mix(c,t,smoothstep(7.,6.,d));c*=1.-.7*smoothstep(3.6,3.,d);c*=.4+.6*smoothstep(6.,9.5,abs(d-1.)+ (d<7.?9.:0.));}
  // hueco donde encaja la puerta
  c*=mix(.12,1.,smoothstep(1.0,1.2,r));
  // marco fijo
  float m=smoothstep(1.06,1.06-e,r);
  vec3 f=torno(a,r,.62)*1.05;
  f+=vec3(.5,.6,.66)*(smoothstep(.02,.0,abs(r-1.045))*(.25+.75*max(0.,dot(normalize(q),normalize(vec2(-.6,-.8))))));
  f*=.45+.55*smoothstep(.86,.895,r);
  c=mix(c,f,m);
  // pilotos
  for(int i=0;i<4;i++){float an=-2.356+float(i)*1.5708;vec2 b=vec2(cos(an),sin(an))*.965;float d=length(q-b);
    float on=i==0?L.x:i==1?L.y:i==2?L.z:L.w;
    c=mix(c,vec3(.012),smoothstep(.062,.055,d));
    vec3 z=mix(vec3(.10,.055,.03),mix(NA,vec3(1.,.9,.78),smoothstep(.045,.0,d))*1.25,on);
    c=mix(c,z,smoothstep(.046,.038,d));c+=vec3(.5)*smoothstep(.016,.0,length(q-b+vec2(.014,.016)))*.5;
    c+=NA*on*(.5*exp(-d*13.)+.12*exp(-d*4.));}
  // anillo que gira
  float ra=a-gir,ar=bis(r,.655,.875,e);
  vec3 g=torno(a+gir*.12,r,.95);
  float k=fract(ra/(2.*PI)*72.)-.5;float mo=smoothstep(.845,.85,r);
  g*=mix(1.,.35+.9*smoothstep(.1,.34,abs(k)),mo);
  float u=ra/(2.*PI)*60.,ui=floor(u+.5),ud=abs(u-ui)/60.*2.*PI*r;
  float larga=mod(ui,5.)<.5?1.:0.;
  float mk=smoothstep(.008+larga*.005,.002+larga*.004,ud)*bis(r,mix(.765,.715,larga),.825,.006);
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
  // sombra que echa la tarjeta encima
  float so=smoothstep(0.,34.,cx-P.x);c*=mix(.16+.84*so,1.,ab);
  c*=1.-.55*smoothstep(26.,0.,min(P.y-caja.y,caja.y+caja.w-P.y))*(1.-ab);
  c=c/(1.+max(vec3(0.),c-.75)*.7);c=pow(max(c,0.),vec3(.86));c+=(h2(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(c,1.);
}`;

  let gl = null, U = null, lienzo = null, probado = false;

  function crearLienzo() {
    if (probado || reduccion.matches) return;
    probado = true;
    const cv = document.createElement('canvas');
    cv.className = 'vault-lienzo';
    const g = cv.getContext('webgl', { antialias: false, alpha: false });
    if (!g) return;
    const prog = g.createProgram();
    const pieza = (tipo, src) => {
      const s = g.createShader(tipo);
      g.shaderSource(s, src); g.compileShader(s); g.attachShader(prog, s);
    };
    pieza(g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}');
    pieza(g.FRAGMENT_SHADER, FRAGMENTO);
    g.bindAttribLocation(prog, 0, 'a');
    g.linkProgram(prog);
    if (!g.getProgramParameter(prog, g.LINK_STATUS)) {
      console.error('[vault] el sombreador no compila:', g.getProgramInfoLog(prog));
      return;
    }
    g.useProgram(prog);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    U = {};
    for (const n of ['S', 'C', 'D', 'R', 'p', 'ab', 'cx', 'gir', 'L', 'caja']) U[n] = g.getUniformLocation(prog, n);
    // iOS tira contextos cuando le falta memoria. Se vuelve a crear en el
    // siguiente gesto; en este queda la caja oscura.
    cv.addEventListener('webglcontextlost', () => { gl = null; probado = false; cv.remove(); });
    cripta.appendChild(cv);
    lienzo = cv; gl = g;
  }

  // ─────────────────────────────────────────────── estado y medidas
  let x = 0, vx = 0;                 // desplazamiento, px CSS, y su velocidad
  let arrastrando = false, armado = false, descartado = false, hecho = false;
  let inicioX = 0, inicioY = 0, baseX = 0;
  let raf = null, volviendo = false, antes = 0, turno = 0;
  let giro = 0, abre = 0, fuera = 0, sueltas = false;
  const pilotos = [0, 0, 0, 0];
  let ancho = 0, alto = 0;           // de la tarjeta
  let origen = null;                 // dónde estaba la tarjeta al salirse el lienzo
  let W = 0, H = 0, D = 1;           // del lienzo
  /* ⚠ La pantalla se mide AL TOCAR y no en el final. Con la tarjeta 244 px a la
     derecha la página se ensancha, `innerWidth` crece con ella en el móvil y el
     centro de la pantalla salía corrido hacia la derecha. */
  let pantW = 0, pantH = 0;

  function medir() {
    const r = hero.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    ancho = r.width; alto = r.height;
    return true;
  }

  function talla(w, h) {
    // En el final el lienzo es toda la pantalla: se baja la densidad para no
    // pintar más de ~2 millones de píxeles por fotograma.
    const d = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(2.2e6 / (w * h)));
    if (w === W && h === H && d === D) return;
    W = w; H = h; D = d;
    lienzo.width = Math.round(w * d); lienzo.height = Math.round(h * d);
    lienzo.style.width = w + 'px'; lienzo.style.height = h + 'px';
  }

  /* ⚠ LA TARJETA CAMBIA DE ALTO EN MITAD DEL GESTO. El gráfico del total llega
     unos segundos después que las cifras, y si pillaba arrastrando, el lienzo
     medido con la tarjeta corta se estiraba y el dial salía aplastado. */
  if (window.ResizeObserver) new ResizeObserver(() => { if (raf !== null && !hecho) medir(); }).observe(hero);

  const radioBase = () => Math.min(106, alto * 0.44);
  const radio = () => {
    const r = radioBase();
    return r + (Math.max(W, H) * 0.68 - r) * (hecho ? Math.pow(abre, 2.6) : 0);
  };
  function centro() {
    const p = acotar(x / CONFIG.recorrido), k = suave(fuera);
    // Quieta en su sitio: solo cede 22 px, lo justo para acabar centrada.
    const cx = radioBase() * 0.94 + 22 * p, cy = alto / 2;
    if (!origen) return [cx, cy];
    return [(origen.x + cx) * (1 - k) + W / 2 * k, (origen.y + cy) * (1 - k) + H / 2 * k];
  }

  // Los cuatro pilotos, en diagonal y en el sentido del reloj.
  function sitioPiloto(i) {
    const [cx, cy] = centro(), a = -2.356 + i * Math.PI / 2, r = radio() * 0.965;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  }

  function pintar() {
    const p = acotar(x / CONFIG.recorrido);
    if (gl && (x > 0 || hecho)) {
      if (origen) talla(pantW, pantH);
      else talla(Math.min(ancho, CONFIG.recorrido + 40), alto);
      const [cx, cy] = centro(), o = origen || { x: 0, y: 0 }, k = suave(fuera);
      gl.viewport(0, 0, lienzo.width, lienzo.height);
      gl.uniform2f(U.S, W, H); gl.uniform2f(U.C, cx, cy);
      gl.uniform1f(U.D, D); gl.uniform1f(U.R, radio());
      gl.uniform1f(U.p, p); gl.uniform1f(U.ab, abre); gl.uniform1f(U.gir, giro);
      gl.uniform1f(U.cx, o.x + x + fuera * 4000);
      gl.uniform4f(U.L, pilotos[0], pilotos[1], pilotos[2], pilotos[3]);
      gl.uniform4f(U.caja, o.x, o.y, ancho, alto);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (origen) {
        const q = 1 - k, r = 20 * q;
        lienzo.style.clipPath = `inset(${o.y * q}px ${(W - o.x - x) * q}px ${(H - o.y - alto) * q}px ${o.x * q}px round ${r}px)`;
      }
    }
    // La tarjeta se atasca un pelo en cada cuarto, como un cierre.
    const tope = hecho ? 0 : 4.5 * Math.sin(p * Math.PI * 8) * acotar(x / 20);
    const vis = reduccion.matches ? x : Math.max(0, x - tope);
    hero.style.transform = x ? `translateX(${vis}px)` : '';
    caja.classList.toggle('abierta', x > 0);
    caja.style.setProperty('--vault-canto', (0.15 + 0.65 * p * p).toFixed(3));
  }

  // El bucle solo existe mientras hay gesto. En reposo, cero trabajo: ni un
  // requestAnimationFrame pendiente. La vuelta a cero y el final van aquí
  // dentro y no en su propio rAF, para que no haya dos bucles pisándose.
  function bucle(ahora) {
    const dt = Math.min(0.034, Math.max(0.001, (ahora - antes) / 1000));
    antes = ahora;
    if (volviendo) {
      vx += (-x * 170 - vx * 24) * dt;       // un muelle que no rebota
      x = Math.max(0, x + vx * dt);
      if (x < 0.5) { x = 0; vx = 0; volviendo = false; }
    }
    const p = acotar(x / CONFIG.recorrido), n = Math.floor(p * 4 + 1e-3);
    for (let i = 0; i < 4; i++)
      pilotos[i] += ((i < n && !sueltas ? 1 : 0) - pilotos[i]) * Math.min(1, dt * (sueltas ? 60 : 16));
    giro += (p * 2.9 + abre * 1.6 - giro) * Math.min(1, dt * 18);
    pintar();
    if (arrastrando || volviendo || hecho) raf = requestAnimationFrame(bucle);
    else raf = null;
  }
  function arrancarBucle() {
    if (raf !== null) return;
    antes = performance.now();
    raf = requestAnimationFrame(bucle);
  }

  // ─────────────────────────────────────────────── el final
  let capas = [];

  function completar() {
    if (hecho) return;
    hecho = true;
    arrastrando = false;
    x = CONFIG.recorrido;

    // Con movimiento reducido no hay nada que cruzar: se navega y ya está.
    if (reduccion.matches) { window.location.href = CONFIG.destino; return; }

    // El lienzo sale de la tarjeta y pasa a ser toda la pantalla, en el mismo
    // sitio exacto: moverlo por el documento no le cuesta el contexto.
    const r = caja.getBoundingClientRect();
    origen = { x: r.left, y: r.top };
    if (gl) { document.body.appendChild(lienzo); lienzo.classList.add('fuera'); }
    const negro = document.createElement('div');
    negro.className = 'vault-negro';
    // La portada se apaga detrás mientras la puerta crece.
    const fondo = document.createElement('div');
    fondo.className = 'vault-negro fondo';
    const luces = [0, 1, 2, 3].map(() => {
      const l = document.createElement('div');
      l.className = 'vault-luz';
      return l;
    });
    capas = [fondo, negro, ...luces];
    document.body.append(...capas);
    arrancarBucle();

    const yo = ++turno, t0 = performance.now();
    let salida = null, sueltaEn = 0;
    const paso = ahora => {
      if (yo !== turno) return;
      const u = acotar((ahora - t0) / CONFIG.msFinal), a = acotar(u / 0.7);
      fuera = acotar(a * 1.35);
      abre = a * a * (1.6 - 0.6 * a);
      fondo.style.opacity = suave(acotar(u / 0.22));
      negro.style.opacity = suave(acotar((u - 0.4) / 0.25));
      // A mitad de la apertura los pilotos se apagan y sale volando su luz.
      if (u > 0.32 && !salida) { salida = [0, 1, 2, 3].map(sitioPiloto); sueltas = true; sueltaEn = u; }
      if (salida) luces.forEach((l, i) => {
        const v = acotar((u - sueltaEn) / (0.94 - sueltaEn) * 1.15 - i * 0.05);
        const k = v < 0.5 ? 4 * v ** 3 : 1 - 4 * (1 - v) ** 3, s = suave(acotar((k - 0.5) / 0.5));
        // En espiral hacia el centro, no en línea recta.
        const dx = (salida[i][0] - pantW / 2) * (1 - k), dy = (salida[i][1] - pantH / 2) * (1 - k);
        const g = k * 1.5, c = Math.cos(g), z = Math.sin(g);
        const color = `rgb(${255 - 75 * s | 0},${138 + 107 * s | 0},${61 + 194 * s | 0})`;
        l.style.opacity = 1;
        l.style.transform = `translate(${pantW / 2 + dx * c - dy * z}px,${pantH / 2 + dx * z + dy * c}px) scale(${1 - 0.35 * s})`;
        l.style.background = color;
        l.style.boxShadow = `0 0 ${22 + 14 * s}px ${color}`;
      });
      if (u < 1) { requestAnimationFrame(paso); return; }
      // La puerta del PIN lee esto para sacar sus casillas de este punto.
      try { sessionStorage.setItem('plsdash:vault', String(Date.now())); } catch {}
      window.location.href = CONFIG.destino;
    };
    requestAnimationFrame(paso);
  }

  // ───────────────────────────────────────────── arrastre de la tapa
  hero.addEventListener('pointerdown', ev => {
    if (hecho) return;
    // El gráfico del total vive dentro de la tarjeta y se recorre con el mismo
    // gesto. Lo que empieza en él es del gráfico, no de la puerta.
    if (ev.target.closest && ev.target.closest('[data-no-vault]')) return;
    // En ratón se exige el botón principal. En táctil y lápiz no se filtra
    // aquí: un `buttons` raro de un dispositivo concreto dejaría el gesto
    // inservible, y el filtro que de verdad importa está en pointermove.
    if (ev.pointerType === 'mouse' && ev.buttons !== 1) return;
    if (!medir()) return;
    if (!x) { pantW = window.innerWidth; pantH = window.innerHeight; }
    caja.classList.add('agarrada');
    arrastrando = true;
    armado = false;
    descartado = false;
    volviendo = false;
    vx = 0;
    inicioX = ev.clientX;
    inicioY = ev.clientY;
    baseX = x;
    try { hero.setPointerCapture(ev.pointerId); } catch {}
    arrancarBucle();
  });

  hero.addEventListener('pointermove', ev => {
    if (!arrastrando || hecho) return;

    // ESTO es lo que arreglaba el fallo de escritorio: en producción bastaba
    // pasar el ratón por encima para que la tarjeta se moviera y se quedara
    // enganchada. Sin botón pulsado, el gesto termina aquí.
    if (!ev.buttons) { terminar(ev); return; }

    let d = ev.clientX - inicioX;

    if (!armado) {
      if (descartado) return;
      const dy = ev.clientY - inicioY;
      // Si el gesto se declara vertical antes de recorrer lo suficiente en
      // horizontal, es un scroll y no se vuelve a mirar hasta soltar.
      if (Math.abs(dy) > Math.abs(d) && Math.abs(dy) > 10) { descartado = true; return; }
      // Ya va en horizontal: se prepara el metal mientras acaba la zona muerta.
      if (d > 8) crearLienzo();
      if (Math.abs(d) < CONFIG.zonaMuerta) return;
      // La zona muerta se descuenta: el recorrido empieza en cero.
      armado = true;
      inicioX = ev.clientX;
      d = 0;
    }

    x = acotar(baseX + d, 0, CONFIG.recorrido);
    if (x >= CONFIG.recorrido) completar();
  });

  function terminar(ev) {
    if (!arrastrando) return;
    arrastrando = false;
    descartado = false;
    caja.classList.remove('agarrada');
    if (ev) { try { hero.releasePointerCapture(ev.pointerId); } catch {} }
    // Soltando antes del final, la tarjeta vuelve a su sitio y no pasa nada.
    if (!hecho && x > 0) volviendo = true;
  }
  hero.addEventListener('pointerup', terminar);
  hero.addEventListener('pointercancel', terminar);

  // Al volver a la portada desde el panel (incluida la vuelta atrás del
  // navegador, que puede servir la página de la caché) la tarjeta debe
  // aparecer cerrada: no se recuerda ningún estado.
  window.addEventListener('pageshow', () => {
    turno++;
    hecho = arrastrando = volviendo = sueltas = false;
    x = vx = giro = abre = fuera = 0;
    pilotos.fill(0);
    origen = null;
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
    capas.forEach(c => c.remove());
    capas = [];
    caja.classList.remove('agarrada');
    if (lienzo) { lienzo.classList.remove('fuera'); lienzo.style.clipPath = ''; if (gl) cripta.appendChild(lienzo); }
    pintar();
  });
})();

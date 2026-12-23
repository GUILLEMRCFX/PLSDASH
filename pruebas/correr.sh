#!/bin/bash
# Toda la suite. Levanta el servidor, corre lo que hay y lo apaga.
#
#   ./pruebas/correr.sh              todo
#   ./pruebas/correr.sh wallets      solo lo que case con «wallets»
#
# Sale con 0 solo si TODO pasa: sirve tal cual para un gancho de pre-push.
set -uo pipefail
# Sin .pyc: dos veces ha salido una prueba del NUC con el módulo de antes,
# porque el .pyc se valida por fecha y tamaño y una edición del mismo tamaño
# en el mismo segundo pasa por buena.
export PYTHONDONTWRITEBYTECODE=1
cd "$(dirname "$0")/.."

FILTRO="${1:-}"
PUERTO="${PUERTO:-8899}"

# Las que no necesitan navegador van primero: si algo está roto de raíz, se sabe
# en dos segundos en vez de en tres minutos.
SIN_NAVEGADOR=(
  "pruebas/sintaxis-test.mjs"
  "pruebas/nuc-test.py"
  "pruebas/precio-panel-test.mjs"
  "pruebas/inversiones-test.mjs"
  "pruebas/rutas-test.mjs"
  "pruebas/doce-test.mjs"
  "pruebas/esfera-calibracion-test.mjs"
  "pruebas/precio-barridos-test.mjs"
  "pruebas/cadena-test.mjs"
  "pruebas/resumen-test.mjs"
  "pruebas/d1-cupo-test.mjs"
  "pruebas/historico-test.mjs"
  "pruebas/panel-revision-test.mjs"
  "pruebas/idioma-test.mjs"
  "pruebas/pin-test.mjs"
)
CON_NAVEGADOR=(
  "pruebas/puerta-test.js"
  "pruebas/wallets-test.js"
  "pruebas/portada-test.js"
  "pruebas/invest-vista-test.js"
  "pruebas/vault-test.js"
  "pruebas/zoom-test.js"
  "pruebas/repintado-test.js"
  "pruebas/esfera-taller-test.js"
  "pruebas/lente-test.js"
)

# El servidor solo hace falta para las de navegador, pero levantarlo siempre
# sale más barato que decidirlo.
node pruebas/servidor.js > /tmp/plsdash-servidor.log 2>&1 &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null' EXIT

for _ in $(seq 1 40); do
  curl -sf -o /dev/null "http://127.0.0.1:$PUERTO/" && break
  sleep 0.25
done

FALLAN=()
correr() {
  local t="$1"
  [ -n "$FILTRO" ] && [[ "$t" != *"$FILTRO"* ]] && return 0
  [ -f "$t" ] || { echo "  (no está: $t)"; return 0; }
  printf '%-34s ' "$t"
  local log="/tmp/plsdash-$(basename "$t").log"
  if [[ "$t" == *.py ]]; then
    timeout 600 python3 "$t" > "$log" 2>&1
  elif [[ "$t" == *.mjs ]]; then
    timeout 600 node --import ./pruebas/resolver.mjs "$t" > "$log" 2>&1
  else
    timeout 600 node "$t" > "$log" 2>&1
  fi
  local codigo=$?
  local ultima
  ultima=$(tail -1 "$log")
  if [ $codigo -eq 0 ]; then echo "✔ $ultima"
  else echo "✘ $ultima   → $log"; FALLAN+=("$t"); fi
}

echo "── sin navegador ──"
for t in "${SIN_NAVEGADOR[@]}"; do correr "$t"; done
echo "── con navegador ──"
for t in "${CON_NAVEGADOR[@]}"; do correr "$t"; done

echo
if [ ${#FALLAN[@]} -eq 0 ]; then
  echo "TODO EN VERDE"
else
  echo "FALLAN: ${FALLAN[*]}"
  exit 1
fi

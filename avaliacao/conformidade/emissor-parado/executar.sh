#!/usr/bin/env bash
# Emissor parado (design D7): verifica a amostra em 4 estados e gera a matriz. Adaptado da POC Sunbird.
# Uso: bash executar.sh [--parar-em N]   (--parar-em N: simula Ctrl+C ao entrar no estado N, para testar o trap)
# Só para e religa certify e gateway do projeto poc-inji; bancos, Verify e api ficam no ar.
PARAR_EM=""; [ "$1" = "--parar-em" ] && PARAR_EM="$2"
AQUI="$(cd "$(dirname "$0")" && pwd)"
INFRA="$(cd "$AQUI/../../../poc/infra" && pwd)"
dc() { (cd "$INFRA" && docker compose -p poc-inji "$@"); }

# DID pelo gateway (o Certify demora a subir) e api da POC
espera_saude() {
  for _ in $(seq 1 60); do
    curl -fs -m3 --cacert "$INFRA/certs/cert.pem" --resolve emissor.poc.test:8443:127.0.0.1 https://emissor.poc.test:8443/.well-known/did.json >/dev/null \
      && curl -fs -m3 http://127.0.0.1:4000/saude >/dev/null && return 0
    sleep 5
  done
  echo "AVISO: certify/gateway ou api não responderam a tempo" >&2; return 1
}

LIMPO=0
limpar() {
  [ "$LIMPO" = 1 ] && return; LIMPO=1
  echo ">> limpeza: religando certify e gateway"
  dc start certify gateway
  espera_saude && echo ">> DID e /saude respondendo"
  echo ">> estado final:"; dc ps -a certify gateway
}
trap limpar EXIT
trap 'limpar; exit 130' INT TERM

estado() {
  echo "=== estado $1 ==="
  [ "$PARAR_EM" = "$1" ] && { echo ">> simulando Ctrl+C no estado $1"; kill -INT $$; sleep 5; }
  (cd "$AQUI" && node verificar-estado.mjs "$1") || echo "ERRO no estado $1"
}

espera_saude || exit 1
(cd "$AQUI" && node verificar-estado.mjs snapshot) || exit 1
estado 1
dc stop certify; estado 2
dc stop gateway; estado 3
estado 4            # mesmos serviços parados; verificador externo usa o cache
(cd "$AQUI" && node matriz.mjs)

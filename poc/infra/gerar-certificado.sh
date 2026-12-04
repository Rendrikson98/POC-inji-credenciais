#!/usr/bin/env bash
# Gera os certificados de teste em infra/certs/ usando alpine/openssl em container (nao exige
# openssl no host): emissor.poc.test (cert.pem/key.pem) e a copia local de www.w3.org que so o
# Verify enxerga (w3-local.pem/w3-local-key.pem). Certificado que ja existe nao e gerado de novo.
set -eu

DIR_SCRIPT="$(cd "$(dirname "$0")" && pwd)"
DIR_CERTS="$DIR_SCRIPT/certs"

mkdir -p "$DIR_CERTS"

# No Git Bash o caminho do volume precisa ser o caminho Windows, e o MSYS nao pode reescrever argumentos.
if command -v cygpath >/dev/null 2>&1; then
  DIR_MONTAGEM="$(cygpath -w "$DIR_CERTS")"
else
  DIR_MONTAGEM="$DIR_CERTS"
fi
export MSYS_NO_PATHCONV=1

# gerar <dominio> <arquivo do certificado> <arquivo da chave>
gerar() {
  if [ -f "$DIR_CERTS/$2" ] && [ -f "$DIR_CERTS/$3" ]; then
    echo "Certificado de $1 ja existe em $DIR_CERTS ($2 e $3). Nada a fazer."
    return
  fi
  docker run --rm -v "$DIR_MONTAGEM:/certs" alpine/openssl \
    req -x509 -newkey rsa:2048 -nodes -days 825 \
    -subj "/CN=$1" \
    -addext "subjectAltName=DNS:$1" \
    -keyout "/certs/$3" -out "/certs/$2"
  echo "Certificado de $1 gerado em $DIR_CERTS ($2 e $3)."
}

gerar emissor.poc.test cert.pem key.pem
gerar www.w3.org w3-local.pem w3-local-key.pem

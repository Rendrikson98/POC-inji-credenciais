#!/usr/bin/env bash
# Mede SLOC (cloc), complexidade (lizard), configuração do Inji e histórico do repositório.
# Adaptado de poc-sunbird-rc/avaliacao/repositorio/medir.sh. Uso: bash medir.sh  (gera tudo em resultados/)
set -euo pipefail
cd "$(dirname "$0")"
RAIZ=$(git rev-parse --show-toplevel)
R=$PWD/resultados; mkdir -p "$R"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

CLOC=$(command -v cloc || true)
[ -n "$CLOC" ] || CLOC=/c/Users/rendr_eetxetv/AppData/Local/Microsoft/WinGet/Packages/AlDanial.Cloc_Microsoft.Winget.Source_8wekyb3d8bbwe/cloc.exe

# --- listas de arquivos (caminhos relativos a cada raiz) ---
# POC: código de produção da api, da web e dos contratos (o mapeamento em componentes.csv é a lista)
tail -n +2 componentes.csv | cut -d, -f1 > "$T/poc.txt"
# Inji: código Java de produção dos módulos do Certify e do Verify usados pela POC, sem testes
for m in certify-core certify-integration-api certify-service; do
  git -C "$RAIZ/inji-certify" ls-files "$m/src/main" | sed 's#^#inji-certify/#'
done > "$T/inji.txt"
for m in verify-core verify-service; do
  git -C "$RAIZ/inji-verify" ls-files "$m/src/main" | sed 's#^#inji-verify/#'
done >> "$T/inji.txt"
grep -E '\.java$' "$T/inji.txt" > "$T/inji-java.txt"

# --- SLOC: --skip-uniqueness para não descartar arquivos de conteúdo idêntico ---
(cd "$RAIZ/poc" && "$CLOC" --by-file --csv --skip-uniqueness --list-file="$T/poc.txt" --report-file="$T/cloc-poc.csv" >/dev/null)
(cd "$RAIZ" && "$CLOC" --by-file --csv --skip-uniqueness --list-file="$T/inji-java.txt" --report-file="$T/cloc-inji.csv" >/dev/null)
node consolidar.mjs sloc "$T/cloc-poc.csv" "$T/cloc-inji.csv"

# --- complexidade ---
imperativos() { awk -F, -v c="$1" 'NR>1 && $1==c && $NF=="imperativo"{print $3}' "$R/sloc-por-arquivo.csv"; }
imperativos POC  | (cd "$RAIZ/poc" && xargs python -m lizard --csv > "$T/liz-poc.csv")
imperativos INJI | (cd "$RAIZ"     && xargs python -m lizard --csv > "$T/liz-inji.csv")
node consolidar.mjs complexidade "$T/liz-poc.csv" "$T/liz-inji.csv"
node estatisticas.mjs --autoteste
node estatisticas.mjs > /dev/null

# --- configuração do Inji e histórico ---
node consolidar.mjs infra "$RAIZ"
node consolidar.mjs historico
{ echo "cloc=$("$CLOC" --version)"; echo "lizard=$(python -m lizard --version)"; echo "node=$(node --version)"; } > "$R/ferramentas.txt"
echo "Resultados em $R"

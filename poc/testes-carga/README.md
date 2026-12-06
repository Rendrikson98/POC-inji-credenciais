# Testes de carga (k6) da POC Inji

Repetem os testes da gestão escolar da POC Sunbird RC, com os mesmos cenários, perfis, taxas e limites, para comparar as duas plataformas. As decisões e as diferenças estão em [DECISOES.md](DECISOES.md); os números, em [RESULTADOS.md](RESULTADOS.md).

Rode tudo a partir desta pasta (`poc/testes-carga/`).

## Pré-requisitos

- k6 (v2.4 testado). No Windows: `C:\Program Files\k6\k6.exe`. O `executar.sh` também procura o k6 no `PATH`.
- Node 22, com `npm install` já feito em `poc/` (o seed das carteiras usa `tsx` e o `jsonld` da api).
- POC no ar:
  - containers `poc-inji`: Certify, Verify, gateway e banco;
  - api em `127.0.0.1:4000` (`npm run dev -w @poc/api` em `poc/`).

  A tela não é necessária.
- Bash (Git Bash no Windows) para `executar.sh` e `plano.sh`.

O seed **zera a base da POC** e desliga a emissão automática.

## Preparar os dados (seed)

```bash
node seed/seed.mjs --alunos 5000 --concluintes 5000   # base de carga (20000/20000 no pico)
npx tsx seed/carteiras-g3.ts                           # 50 carteiras do G3 (resgata as primeiras ofertas)
```

- **`seed.mjs`:**
  - gera as planilhas sintéticas (CPFs válidos com prefixo `9`) e envia pela api;
  - emite as ofertas da Credencial Escolar em lote;
  - grava `.dados/seed.json`.

  Use `--sem-escolar` para pular as ofertas (G2 e G5 não precisam delas).
- **`carteiras-g3.ts`:** grava `.dados/carteiras-g3.json`, já com o digest da VP e o modelo da prova conferidos contra o `jsonld` (DECISOES.md, I02).
- **Ofertas de uso único:** cada execução do G1 consome ofertas, então semeie de novo antes de repetir. G2 e G5 consomem os concluintes.

## Rodar um cenário

```bash
bash executar.sh g1 carga                 # monitor + k6 + log; devolve o código do k6 (99 = limite violado)
bash executar.sh g5 carga DURACAO=10m     # variáveis extras no formato VAR=valor
k6 run cenarios/g3.js                     # direto, perfil smoke
```

| Cenário | O que mede | Antes de rodar |
|---|---|---|
| `g1` | resgate da Credencial Escolar pela carteira, pelo gateway | seed + carteiras |
| `g2` | lote de Certificados de Conclusão até concluir | seed (concluintes) |
| `g3` | pedido do portal de serviços (Transporte escolar), apresentação e conclusão na api | seed + carteiras |
| `g4` | validação por id, validação pelo arquivo e PDF do certificado | depois do `g2` |
| `g5` | leituras das telas do módulo de credenciais durante um lote | seed (concluintes) |
| `m1` | G3 `pico` com um lote de 5.000 ao mesmo tempo | seed + carteiras |
| `m2` | G1 + G3 juntos por 30 min (`soak`) | seed + carteiras |

**Variáveis:**
- `PERFIL`: `smoke` (padrão), `carga`, `pico`, `estresse` ou `soak`;
- `TAXA` ou `TAXA_<FLUXO>`, `DURACAO`, `SUBIDA` e `VUS_MAX`: ver `lib/perfis.js`;
- `G3_CARTEIRAS` (50) e `G4_CERTS` (50);
- `API_URL`, `VERIFY_URL`, `CAMINHO=gateway|direto` e `GATEWAY_HOST` (127.0.0.1:8443): ver `lib/http.js`.

## Plano completo

```bash
PLANO_ENSAIO=1 bash plano.sh    # mostra os passos sem executar
bash plano.sh                   # blocos A, B, D e E (horas); bash plano.sh A só o bloco A
```

- **Blocos:**
  - A: base de 5.000; G1, G3, G2 e G4 em `carga`; G4 em `pico` e `estresse`; G3 em `estresse`;
  - B: G5 `carga`;
  - D: base de 20.000; G1, G3 e G2 em `pico`, G1 em `estresse` e G5 em `pico`;
  - E: M1 e M2.
- **Falhas:** uma execução que falha fica registrada em `resultados/plano-<data>.log` e o plano segue. Se um seed falha, as execuções que dependem dele são puladas.

## Resultados

Cada execução deixa em `resultados/` (fora do git) o log, o resumo `.txt` e `.json` e o CSV do monitor (`monitor-<cenario>-<perfil>-*.csv`). Os números consolidados vão para `RESULTADOS.md`, ao lado dos da POC Sunbird.

## Estrutura

- `lib/`: copiada da POC Sunbird, com estes arquivos:
  - `perfis.js`, `fluxo.js`, `resumo.js`, `jwt.js`, `fase.js` e `duracao-padrao.js`: copiados;
  - `http.js`: bases da api, do Verify e do gateway;
  - `carteira.js`: OID4VCI e OID4VP;
  - `prova.js`: modelo da prova Data Integrity;
  - `verificador.js`: sessão do Verify;
  - `poc.js`: rotas da api.
- `cenarios/`: um arquivo por cenário.
- `seed/`: `seed.mjs` (com `seed.test.mjs`, rode com `node --test seed/seed.test.mjs`) e `carteiras-g3.ts`.
- `monitor/coletar.mjs`, `executar.sh` e `plano.sh`.

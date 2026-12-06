# POC Inji: como usar

Guia rápido para subir a POC de gestão escolar sobre o Inji (Certify, Verify e Inji Mobile) e usar as telas. A referência completa (regras, rotas da api, decisões) está em [poc/README.md](poc/README.md). O roteiro de testes manuais está em [poc/docs/roteiro-testes-manuais.md](poc/docs/roteiro-testes-manuais.md).

## O que sobe

| Peça | Onde roda | Porta |
|---|---|---|
| Postgres do domínio (`postgres-poc`) | container | 5435 |
| Banco do Inji (`poc-inji-db`) | container | 5436 |
| Inji Certify, o emissor (`poc-certify`) | container | 8190 |
| Inji Verify, o verificador (`poc-verify`) | container | 8192 |
| Gateway HTTPS de `emissor.poc.test` (`poc-gateway`) | container | 8443 |
| api (Node + Fastify) | `npm run dev`, terminal 1 | 4000 |
| tela (React + Vite) | `npm run dev`, terminal 2 | 5173 |

Os containers ficam no projeto Docker Compose `poc-inji` e só escutam em `127.0.0.1`.

## Arquitetura

```mermaid
flowchart LR
  subgraph usuarios[Quem usa]
    nav[Navegador<br/>secretaria, escola,<br/>serviço, público]
    cart[Carteira<br/>Inji Mobile ou<br/>carteira de teste]
  end

  subgraph host[Na máquina, npm run dev]
    web[tela<br/>React + Vite :5173]
    api[api<br/>Node + Fastify :4000]
  end

  subgraph docker[Docker Compose poc-inji]
    pg[(postgres-poc :5435<br/>gestao_escolar)]
    gw["gateway nginx :8443<br/>https://emissor.poc.test"]
    certify[Inji Certify :8190<br/>emissor]
    verify[Inji Verify :8192<br/>verificador]
    injidb[(poc-inji-db :5436)]
  end

  nav --> web
  web -- "/api (proxy do Vite)" --> api
  web -- "/v1/verify (proxy do Vite)<br/>SDK: QR do pedido" --> verify
  api --> pg
  api -- "pre-authorized-data, ledger-search,<br/>credentials/status, status-list" --> certify
  api -- "vp-results, vc-verification" --> verify
  cart -- "OID4VCI: oferta, token, credencial" --> gw
  cart -- "OID4VP: pedido e resposta" --> gw
  gw --> certify
  gw --> verify
  verify -. "did:web, contextos, status list,<br/>contexto VCDM 2.0 (www.w3.org local)" .-> gw
  certify --> injidb
  verify --> injidb
```

- **Código da POC:** a tela e a api. A tela só fala com a api, exceto o SDK do Inji Verify, que monta o QR dos pedidos de apresentação. A api é dividida nas camadas `dominio`, `aplicacao`, `portas` e `adaptadores` (detalhes em [arquitetura-poc-inji.md](arquitetura-poc-inji.md)).
- **Inji, só configurado:** Certify e Verify rodam sem alteração de código. A configuração fica em `poc/infra/`.
- **Duas portas de entrada para o Inji:**
  - a **api** usa as portas locais (8190 e 8192), inclusive para os endpoints administrativos: criar oferta, consultar o ledger, revogar e ler resultados;
  - a **carteira** usa o **gateway HTTPS** (`emissor.poc.test`), que publica o `did:web`, os contextos JSON-LD e os endpoints de emissão e apresentação, e bloqueia (403) os administrativos. Na atividade 14, é o gateway que vai para a internet.
- **Fluxos principais:**
  - **Emissão:** a api envia os dados do aluno ao Certify (`pre-authorized-data`) e recebe a oferta; a carteira resgata pelo gateway; a api descobre o resgate pelo ledger.
  - **Revogação:** a api marca a posição na status list (`credentials/status`); o Certify publica a lista a cada 10 segundos.
  - **Apresentação:** a tela cria o pedido no Verify pelo SDK; a carteira responde pelo gateway; a api lê o resultado (`vp-results`) e aplica as regras do serviço.
  - **Validação pública:** pelo id, a api confere o próprio registro e a status list do Certify; pelo arquivo, a api manda a credencial ao Verify (`vc-verification`).

## Pré-requisitos

- **Node 22** (`poc/.nvmrc`).
- **Docker Desktop** ligado.
- **Git for Windows**: o script dos certificados roda no Git Bash.
- Cerca de 4 GB de memória livre para o Docker (o Certify é o mais pesado).

## Primeira vez

Todos os comandos rodam na pasta `poc/`, no PowerShell.

1. Instale as dependências:

```powershell
npm install
```

2. Crie o `.env` a partir do exemplo (os valores padrão servem para rodar local):

```powershell
Copy-Item .env.exemplo .env
```

3. Gere os certificados de teste em `infra/certs/` (só na primeira vez; certificado que já existe não é refeito):

```powershell
& "C:\Program Files\Git\bin\bash.exe" infra/gerar-certificado.sh
```

4. Suba os containers:

```powershell
docker compose -f infra/docker-compose.yml up -d
```

5. Crie as tabelas do domínio:

```powershell
npm run migrar -w @poc/api
```

6. Suba a api (deixe este terminal aberto):

```powershell
npm run dev -w @poc/api
```

7. Em outro terminal, também em `poc/`, suba a tela:

```powershell
npm run dev -w @poc/web
```

8. Abra http://localhost:5173.

O Certify leva de 1 a 3 minutos para ficar pronto. Até lá, o portal mostra o emissor como indisponível; é esperado.

## No dia a dia

Com tudo já instalado, para subir:

```powershell
docker compose -f infra/docker-compose.yml up -d
```

```powershell
npm run dev -w @poc/api
```

```powershell
npm run dev -w @poc/web
```

Depois de atualizar o código, rode também `npm install` e `npm run migrar -w @poc/api` (migração já aplicada não roda de novo).

Para parar: `Ctrl+C` nos dois terminais e, para os containers:

```powershell
docker compose -f infra/docker-compose.yml stop
```

> **Nunca use `docker compose down -v`.** O `-v` apaga os volumes: os dados do domínio e a chave do emissor. Com a chave nova, as credenciais já emitidas deixam de verificar.

## Conferir se está tudo no ar

- **Portal** (http://localhost:5173): o indicador de saúde mostra banco, Certify e Verify.
- **api:**

```powershell
Invoke-RestMethod http://localhost:4000/saude
```

- **Containers:**

```powershell
docker compose -f infra/docker-compose.yml ps
```

## Telas

| Endereço | Para quê |
|---|---|
| http://localhost:5173 | Portal, com as áreas abaixo |
| http://localhost:5173/hub-dados | Envio das planilhas (matrícula, frequência, notas, concluintes), catálogo e "Zerar dados" |
| http://localhost:5173/modulo-credenciais | Alunos, emissão, revogação, reemissão e lotes; PDF do certificado |
| http://localhost:5173/escola | Nova matrícula, transferência e matrícula com certificado |
| http://localhost:5173/servicos | Portal de serviços: pede e confere a Credencial Escolar |
| http://localhost:5173/validar | Validação pública do Certificado de Conclusão |
| http://localhost:5173/carteira-teste | Carteira de teste: resgata, apresenta, mostra e baixa credenciais sem celular |

## Carregar os dados de exemplo

O banco começa vazio. No Hub de dados, envie os arquivos de `poc/exemplos/` nesta ordem, escolhendo o tipo de cada um:

| Arquivo | Tipo |
|---|---|
| `01-matriculas.csv` | Matrícula |
| `02-frequencia.csv` | Frequência |
| `03-notas-parcial.csv` | Notas |
| `04-concluintes-2025.csv` | Concluintes |
| `05-notas-atualizacao.csv` | Notas |
| `06-concluintes-2026.csv` | Concluintes |

## Carteira de teste (sem celular)

A Inji Mobile no celular precisa de um endereço HTTPS público (atividade 14). Até lá, a **página Carteira de teste** (http://localhost:5173/carteira-teste) faz o papel da carteira:

- **Receber:** cole o link da oferta (botão "Copiar link" da emissão) e clique em "Resgatar".
- **Apresentar:** gere o QR na tela do pedido (portal de serviços ou escola); abaixo dele aparecem o link e o botão "Copiar link". Na carteira, o campo já vem com o último pedido; clique em "Apresentar" e veja o resultado na tela do pedido.
- **Minhas credenciais:** lista, detalhe com o histórico em tabela, JSON completo e "Baixar credencial" (o arquivo para a validação pública).

A página só funciona com `CARTEIRA_TESTE=1` no `poc/.env` (já vem no `.env.exemplo`). As rotas guardam e usam chaves privadas em `poc/.carteira-teste/`: são só para o ambiente local, e a api escuta só em `127.0.0.1`.

Os comandos abaixo, em `poc/`, continuam como alternativa:

| Comando | O que faz |
|---|---|
| `npm run resgatar -w @poc/api -- "<link da oferta>"` | Resgata a oferta (`openid-credential-offer://…`) copiada da tela e guarda a credencial em `poc/.carteira-teste/` |
| `npm run apresentar -w @poc/api -- "<link openid4vp://…>"` | Apresenta a credencial guardada a um pedido do Verify |
| `npm run exportar -w @poc/api [arquivo]` | Grava `<arquivo>.credencial.json` só com a credencial (sem a chave), para a validação pelo arquivo |

O passo a passo está no [roteiro de testes](poc/docs/roteiro-testes-manuais.md#como-apresentar-com-a-carteira-de-teste).

## Testes automatizados

Lint, tipos, testes de unidade e build:

```powershell
npm run verificar
```

Testes de integração da api, contra o Postgres, o Certify e o Verify reais. **Eles zeram o banco da POC**; depois, reenvie as planilhas.

```powershell
$env:POC_TESTE_INTEGRACAO = '1'; npm run test -w @poc/api
```

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| Emissor indisponível logo após subir | O Certify ainda está iniciando; espere até 3 minutos. |
| Oferta não resgata depois de reiniciar o Certify | As ofertas pendentes ficam só na memória do Certify. Emita de novo. |
| Revogação não aparece na apresentação | O Certify publica a lista de status a cada 10 segundos. Espere e tente de novo. |
| Validação mostra "Não foi possível confirmar a situação do certificado." | Certify ou Verify fora do ar. Confira `docker compose ... ps`. |
| Erro de porta em uso | Outro processo usa uma das portas da tabela acima. Pare-o ou pare a stack de testes do Inji (`inji-certify/docker-compose/docker-compose-injistack`). |
| `infra/certs/...` aparece como pasta, e o gateway não sobe | O compose subiu antes dos certificados. Pare `gateway` e `verify`, apague as pastas criadas em `infra/certs/`, rode `gerar-certificado.sh` e recrie: `docker compose -f infra/docker-compose.yml up -d --force-recreate --no-deps certify gateway verify`. |

Para recriar só o ambiente Inji do zero (gera uma chave nova do emissor), veja "Zerar o ambiente Inji" em [poc/README.md](poc/README.md#zerar-o-ambiente-inji).

## Onde está cada coisa

- `poc/`: o código da POC (api, tela, contratos, infra). Detalhes em [poc/README.md](poc/README.md).
- `openspec/`: especificações e o andamento das atividades ([atividades.md](openspec/atividades.md)).
- `arquitetura-poc-inji.md`, `comparativo-inji-sunbird-rc.md`, `funcionalidades-poc-sunbird-rc.md`: arquitetura, comparativo com o Sunbird RC e requisitos de origem.
- `inji-certify/`, `inji-verify/`, `teste-*`, `config-inji-certify/`: código do Inji e os testes de avaliação feitos antes da POC.

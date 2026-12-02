# POC Inji: gestão escolar

Monorepo da POC que reproduz o cenário de gestão escolar da POC Sunbird RC sobre o Inji (Certify, Verify e Inji Mobile). A visão geral e as decisões estão em [../arquitetura-poc-inji.md](../arquitetura-poc-inji.md); a ordem de entrega e o andamento estão em [../openspec/atividades.md](../openspec/atividades.md).

O código próprio fica em `apps/api` (Node/TypeScript) e `apps/web` (React/Vite). O Inji não é alterado, só configurado em `infra/`.

## Pré-requisitos

- Node 22 (versão em `.nvmrc`; `engines` exige `>=22`)
- Docker, para o Postgres de `infra/`

Portas usadas: api `4000`, tela `5173`, Postgres `5435` (escutando só em `127.0.0.1`).

## Como subir

Na pasta `poc/`, nesta ordem:

```bash
npm install
cp .env.exemplo .env
docker compose -f infra/docker-compose.yml up -d
npm run migrar -w @poc/api
npm run dev -w @poc/api     # terminal 1
npm run dev -w @poc/web     # terminal 2
```

No PowerShell, o `cp` vira `Copy-Item .env.exemplo .env`.

Depois abra http://localhost:5173.

> Hoje o `infra/docker-compose.yml` sobe só o Postgres. Certify e Verify ainda não estão no compose.

## Como verificar

Lint, testes e build de todos os workspaces:

```bash
npm run verificar
```

Testes de integração da api. Eles exigem o Postgres no ar:

```bash
POC_TESTE_INTEGRACAO=1 npm run test -w @poc/api
```

No PowerShell: `$env:POC_TESTE_INTEGRACAO = '1'; npm run test -w @poc/api`.

O único teste de integração (`apps/api/src/adaptadores/postgres/sonda-postgres.integracao.test.ts`) lê a variável `DATABASE_URL`. Se ela não estiver definida, usa `postgres://poc:poc@localhost:5435/gestao_escolar`, que é o mesmo valor do `.env.exemplo`. O Vitest não carrega o `.env` sozinho, então, para outra URL, exporte `DATABASE_URL` no shell. Sem `POC_TESTE_INTEGRACAO=1`, o teste é pulado.

## Estrutura

```
poc/
├── apps/
│   ├── api/src/
│   │   ├── dominio/       entidades e regras puras, sem I/O
│   │   ├── aplicacao/     casos de uso
│   │   ├── portas/        interfaces (contratos)
│   │   ├── adaptadores/   postgres/ e http/ (Fastify); inji-certify/ e inji-verify/ estão previstos
│   │   └── main.ts        composição: liga portas a adaptadores
│   └── web/src/
│       ├── features/      uma pasta por tela (hoje: portal/)
│       ├── componentes/   componentes visuais reutilizáveis
│       └── api/           cliente HTTP da api (único lugar com fetch)
├── packages/contratos/    esquemas zod e tipos compartilhados por api e web
├── infra/                 docker-compose.yml e configuração do Inji
└── docs/adr/              decisões de arquitetura
```

### Regras de camada

O ESLint (`eslint.config.js`, rodado por `npm run lint`) impede estas dependências com `no-restricted-imports`:

| Onde | Pode depender de | Não pode depender de |
|---|---|---|
| `api/src/dominio/` | nada fora dele | aplicacao, portas, adaptadores, fastify, kysely, pg |
| `api/src/aplicacao/` | dominio, portas | adaptadores, fastify, kysely, pg |
| `api/src/portas/` | só contratos | aplicacao, adaptadores |
| `web/src/features/x/` | api/, componentes/ | outra feature (`features/y`, `../y`) |

Na web, `fetch` também é proibido fora de `src/api/` (e dos testes).

## Decisões

Cada decisão está em um ADR, em `docs/adr/`:

- [0001: Cenário de gestão escolar](docs/adr/0001-cenario-gestao-escolar.md)
- [0002: Backend em Node + TypeScript](docs/adr/0002-backend-node-typescript.md)
- [0003: Telas em React com TypeScript (Vite)](docs/adr/0003-telas-react-typescript.md)
- [0004: Carteira Inji Mobile com credenciais ldp_vc VCDM 2.0](docs/adr/0004-carteira-inji-mobile-ldp-vc.md)

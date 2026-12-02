# 0002. Backend em Node + TypeScript

- Status: aceita
- Data: 01/12/2026

## Contexto

O backend da POC precisa emitir e revogar credenciais no Inji Certify, pedir e concluir apresentações no Inji Verify e gravar os dados em Postgres (`gestao_escolar`).

A POC anterior (Sunbird RC) e os testes de comparação já estão em Node, e a equipe já os conhece. Os tipos do TypeScript tornam as camadas verificáveis.

## Decisão

Backend em Node com TypeScript, na pasta `poc/apps/api`, com rotas Fastify. A API tem quatro camadas:

- `dominio/`: entidades e regras puras, sem I/O.
- `aplicacao/`: casos de uso, que dependem só do domínio e das portas.
- `portas/`: interfaces como `EmissorCredenciais`, `Verificador` e os repositórios.
- `adaptadores/`: `inji-certify`, `inji-verify`, `postgres` e `http`.

O `main.ts` faz a composição, ligando portas a adaptadores.

As regras de dependência são verificadas no lint com `no-restricted-imports`: `dominio/` não importa nada de fora dele, e `aplicacao/` nunca importa `adaptadores/`.

## Consequências

- Os casos de uso são testados com Vitest, sem Docker, usando portas falsas.
- Os adaptadores são testados contra o Inji Certify e o Inji Verify reais, com a stack de `infra/` no ar.
- Só a `api` fala com o Inji. A exceção é o SDK de QR do Inji Verify, usado nas telas do verificador (ver 0003).
- O Inji Certify não guarda dados de aluno. A `api` envia os dados no `pre-authorized-data`, por isso o plugin CSV e o `auth-stub` deixam de existir.
- Há mais arquivos que numa API simples, porque cada chamada ao Inji fica isolada em um adaptador.

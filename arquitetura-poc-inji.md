# Arquitetura da POC Inji (gestão escolar)

Proposta de 01/12/2026. Reproduz o cenário `gestao-escolar` da POC Sunbird RC ([funcionalidades](funcionalidades-poc-sunbird-rc.md)) sobre o Inji, com base nos [testes](comparativo-inji-sunbird-rc.md).

## Decisões

| Tema | Decisão | Motivo |
|---|---|---|
| Cenário | Gestão escolar | Tem lote, revogação automática e transferência, que mais exercitam o Inji |
| Backend | Node + TypeScript | Continuidade com a POC anterior e os testes; tipos tornam as camadas verificáveis |
| Telas | React + TypeScript (Vite) | O SDK do Inji Verify (QR e OID4VP) só existe em React 18 |
| Carteira | Inji Mobile, credenciais `ldp_vc` VCDM 2.0 | Único caminho com apresentação e revogação; não escrevemos carteira |

**Consequências da carteira:**

- **Sem revelação seletiva.** A Credencial Escolar, que era SD-JWT na POC Sunbird RC, passa a `ldp_vc`, porque SD-JWT não revoga no Certify. O aluno não escolhe campos (W6). O verificador também não pede campos: pede pelo tipo, por causa do conflito de `path` (ver [sim-mobile](teste-apresentacao/sim-mobile/README.md)).
- **Sem jornada própria.** A página `jornada/` (carteira web) não existe nesta POC.

## Visão geral

```mermaid
flowchart LR
  subgraph nosso[Código da POC]
    web[web: React<br/>hub · módulo de credenciais · escola · portal de serviços · validação]
    api[api: Node/TS<br/>domínio + casos de uso]
    db[(Postgres<br/>gestao_escolar)]
  end
  subgraph inji[Inji, sem alterar código]
    certify[Inji Certify<br/>emissão, status list]
    verify[Inji Verify service<br/>pedido OID4VP, verificação]
    mobile[Inji Mobile<br/>carteira do aluno]
  end
  web --> api --> db
  api -- pre-authorized-data, ledger-search, credentials/status --> certify
  api -- vp-request, vp-result, vc-verification --> verify
  web -- SDK React: QR do pedido --> verify
  mobile -- OID4VCI --> certify
  mobile -- OID4VP direct_post --> verify
```

**Regras:**

- **O Inji não é alterado.** Ajustes só por configuração (`infra/`). Se algo exigir mudar o Inji, isso vira achado do comparativo.
- **Só a `api` fala com o Inji.** A exceção é o SDK de QR do Inji Verify, nas telas do verificador.
- **O Certify não guarda dados de aluno.** A `api` envia os dados da credencial no `pre-authorized-data`. Assim, o plugin CSV e o login simulado (`auth-stub`) deixam de existir.

## Estrutura de pastas

Monorepo com npm workspaces, na pasta `poc/`:

```
poc/
├── package.json                 workspaces, scripts (dev, test, lint)
├── apps/
│   ├── api/
│   │   └── src/
│   │       ├── dominio/         entidades e regras puras, sem I/O
│   │       ├── aplicacao/       casos de uso; dependem só do domínio e das portas
│   │       ├── portas/          interfaces: EmissorCredenciais, Verificador, repositórios
│   │       ├── adaptadores/
│   │       │   ├── inji-certify/
│   │       │   ├── inji-verify/
│   │       │   ├── postgres/
│   │       │   └── http/        rotas Fastify: entrada → caso de uso → resposta
│   │       └── main.ts          composição: liga portas a adaptadores
│   └── web/
│       └── src/
│           ├── features/        uma pasta por tela
│           │   ├── hub-dados/
│           │   ├── modulo-credenciais/
│           │   ├── escola/
│           │   ├── portal-servicos/
│           │   └── validacao/
│           ├── componentes/     componentes visuais reutilizáveis
│           └── api/             cliente HTTP da api (único lugar com fetch)
├── packages/
│   └── contratos/               esquemas zod e tipos dos DTOs, usados por api e web
├── infra/
│   ├── docker-compose.yml       postgres, certify, verify, did-host, api, web
│   ├── certify/                 configuração das credenciais, @context, modelos SVG
│   └── verify/
└── docs/adr/                    uma decisão por arquivo (as da tabela acima são as primeiras)
```

**Regras de dependência**, verificadas no lint com `no-restricted-imports`:

- **`dominio/`:** não importa nada de fora dele.
- **`aplicacao/`:** importa `dominio/` e `portas/`, nunca `adaptadores/`.
- **`web/features/x`:** não importa `web/features/y`. O que for comum vai para `componentes/` ou `api/`.
- **Bibliotecas:** vêm pelo npm, nada copiado para dentro do código (ex.: `jsQR.js` na POC anterior).

## Domínio

| Conceito | Regras que moram nele |
|---|---|
| Aluno | Identificado por CPF, com validação de dígito |
| Matrícula | Aluno + escola + turma + ano; situações: ativa, concluída, transferida |
| Histórico | Frequência e notas por matrícula; notas parciais atualizam as anteriores |
| Credencial emitida | Tipo, matrícula, situação (ofertada, recebida, revogada, desatualizada) e a referência no Certify |
| Regras de revogação | Emitir o certificado revoga a Credencial Escolar da matrícula; transferir revoga a da origem; notas novas marcam como desatualizada |

## Fluxos sobre o Inji

| Fluxo | Caso de uso | Chamada ao Inji |
|---|---|---|
| Importar planilha (E13) | `importarPlanilha` | — |
| Emitir oferta (E3, E10, E11) | `emitirCredencial`, `emitirLote` | `POST /pre-authorized-data` → oferta (QR/link) para a Inji Mobile |
| Revogar (E8, E9, E12) | `revogarCredencial` | `POST /ledger-search` pelo id da matrícula (atributo indexado) → `POST /credentials/status` |
| Pedir apresentação (V1, V7, V8) | `criarPedido` | `POST /v2/vp-request` (DCQL por tipo) |
| Receber resultado (V3, V7) | `concluirPedido` | `POST /v2/vp-results/{txn}` + regras de negócio (emissor, validade, situação) |
| Validação pública (D5) | `validarCredencial` | `vc-verification` |

## Testes

| Nível | O que cobre | Como |
|---|---|---|
| Unidade | `dominio/` e `aplicacao/` com portas falsas | Vitest, sem Docker |
| Integração | Adaptadores contra Certify e Verify reais | Vitest com a stack de `infra/` no ar |
| Ponta a ponta | Emitir → apresentar → revogar → apresentar | Harness `sim-mobile` no lugar do celular |

As métricas e avaliações da POC Sunbird RC (SLOC, complexidade, carga k6, emissor parado) rodam sobre `poc/` para o comparativo valer.

## Riscos em aberto

1. **APK da Inji Mobile 1.0.0-rc.1 não publicado.** O build sai do código-fonte, ou o desenvolvimento segue com o harness `sim-mobile`.
2. **A Inji Mobile ler oferta com pre-authorized code ainda não foi testado.** Se não ler, volta o servidor de autorização (`auth-stub`).
3. **Celular exige HTTPS público.** Emissor, `did:web`, `@context` e `response_uri` precisam ser públicos; um túnel (cloudflared) resolve na POC.
4. **PDF do Certificado de Conclusão (D1–D6).** O Inji usa modelo SVG na carteira; o PDF com QR de validação fica com a `api`.

## Ordem de entrega

1. Esqueleto do monorepo, `infra/` com Certify e Verify, lint e testes rodando.
2. Domínio e importação de planilhas (hub e módulo de credenciais, só leitura).
3. Emissão e revogação da Credencial Escolar, individual e em lote, com regras automáticas.
4. Portal de serviços e matrícula por transferência (verificador).
5. Certificado de Conclusão, PDF e validação pública.
6. Teste em celular real com a Inji Mobile.

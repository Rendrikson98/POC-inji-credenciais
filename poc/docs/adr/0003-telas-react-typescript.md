# 0003. Telas em React com TypeScript (Vite)

- Status: aceita
- Data: 01/12/2026

## Contexto

As telas da POC incluem o verificador, que usa o SDK do Inji Verify para o QR de pedido de apresentação (cross-device e same-device, OID4VP). Esse SDK, `@injistack/react-inji-verify-sdk`, só funciona com React 18.

Na POC Sunbird RC, as páginas eram JavaScript puro. Aqui elas precisam ser React para usar o SDK.

## Decisão

Telas em React com TypeScript, com build pelo Vite, na pasta `poc/apps/web`, usando React 18 para ser compatível com o SDK do Inji Verify.

As telas ficam em `src/features/`, uma pasta por tela: `hub-dados`, `modulo-credenciais`, `escola`, `portal-servicos` e `validacao`. Componentes visuais reutilizáveis ficam em `src/componentes/`, e o cliente HTTP da `api` fica em `src/api/`, que é o único lugar com `fetch`.

## Consequências

- O SDK do Inji Verify só funciona com React 18, então a versão do React fica presa a 18 enquanto o SDK depender dela.
- Uma tela não importa outra. O que for comum vai para `componentes/` ou `api/`, verificado no lint.
- Os contratos de dados (esquemas zod e tipos dos DTOs) ficam em `packages/contratos`, usados por `api` e `web`, para evitar divergência entre o backend e as telas.
- A regra de dados passa pela `api`: as telas não chamam o Inji diretamente, com exceção do SDK de QR.

# 0001. Cenário de gestão escolar

- Status: aceita
- Data: 01/12/2026

## Contexto

A POC Sunbird RC já reproduz o cenário `gestao-escolar`. Precisamos de um cenário para testar o Inji que exercite as partes mais difíceis do Inji, e que permita comparar com a POC Sunbird RC.

O cenário de gestão escolar tem lote, revogação automática e transferência de matrícula, que são os pontos que mais exercitam o Inji.

## Decisão

Reproduzir o cenário `gestao-escolar` da POC Sunbird RC sobre o Inji, sem alterar o código do Inji. Ajustes são feitos só por configuração, em `infra/`.

## Consequências

- Os testes de lote, revogação automática e transferência cobrem os pontos em que o Inji é mais exigido.
- A comparação com a POC Sunbird RC é direta, porque as métricas e avaliações da POC Sunbird RC rodam sobre `poc/`.
- A Credencial Escolar deixa de ser SD-JWT e passa a `ldp_vc` (ver 0004), porque SD-JWT não revoga no Inji Certify.
- Herdamos as lacunas do comparativo: o Inji não lista credenciais emitidas por aluno (E7) e não cria registro sem carteira (E4). A aplicação precisa guardar o que emitiu.
- Se algo exigir mudar o Inji, o caso vira achado do comparativo, e não alteração de código.

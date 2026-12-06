# 0010. Contexto versionado do histórico (v2)

- Status: aceita
- Data: 06/12/2026

## Contexto

O `@context` próprio da credencial (ADR 0006) definia `historico` e `disciplinas` como listas ordenadas do JSON-LD (`@container: @list`), e nota e frequência eram números.

Na apresentação, a carteira (biblioteca JS: `jsonld` + `rdf-canonize`) assina a apresentação e o Inji Verify (Java: titanium + rdfc) confere a prova do titular, e os dois canonizam o mesmo documento de formas diferentes:

1. **Listas:** cada item de `@list` vira um nó RDF anônimo. Com 4 ou mais itens, a canonização dos nós em branco diverge entre as duas bibliotecas. O Verify recusa com "A apresentação não foi feita pelo titular da credencial."
2. **Decimais:** número com fração vira `xsd:double`. O JS escreve `8.300000000000001E0` e o Java escreve `8.3E0`, então a prova também não confere.

A assinatura do emissor (feita e conferida em Java) não é afetada; só a prova do titular. A Inji Mobile usa a mesma pilha JS, então o defeito também apareceria no celular.

## Decisão

1. **Contexto v2** (`contexts/credencial-escolar-v2.json`), sem `@list` em `historico` e `disciplinas`. A ordem continua no JSON, mas no RDF os itens viram um conjunto.
2. **Nota e frequência como `xsd:decimal` em texto**, com uma casa (`"8.3"`, `"95.0"`). A conversão é feita em `claimsParaCertify`, só no envio ao Certify: banco, telas e PDF continuam com números.
3. **O v1 continua publicado sem alteração**, para que as credenciais já emitidas mantenham a assinatura válida na verificação e na validação pública.
4. **Mudança de contexto = arquivo novo.** O Certify lê os contextos do disco na partida (`certify-poc.properties`), então todo contexto novo exige recriar o Certify.

## Consequências

- **Credenciais emitidas antes desta mudança não são apresentáveis** (a maioria dos alunos tem 4 ou mais disciplinas). Elas continuam válidas para verificação por arquivo; para apresentar, é preciso emitir de novo.
- **A ordem do histórico não é assinada.** Reordenar anos ou disciplinas não invalida a credencial; o conteúdo de cada item, sim.
- **O verificador lê nota e frequência como texto.** Quem consome a credencial converte para número.
- A carteira de teste passa `maxWorkFactor: 3` ao `rdf-canonize`, porque o padrão (1) recusa o histórico com muitos nós.

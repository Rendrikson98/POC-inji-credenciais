# Relatório de avaliação: métricas do repositório e conformidade (POC Inji)

Segunda bateria de avaliação, com o mesmo método e o mesmo formato da POC Sunbird RC (`poc-sunbird-rc/avaliacao/RELATORIO.md`). Os números da POC Sunbird aparecem ao lado, para comparar. Change OpenSpec: `avaliacao-metricas-conformidade`. Decisões: `avaliacao/DECISOES.md`, citadas como `Bxx` (as `Axx` são da POC Sunbird).

Diferença de partida (B02): a POC Sunbird corrigiu o backend durante a avaliação (H1, H2). Aqui o código do Inji não foi alterado. Cada desvio do Inji é resultado, e os ajustes foram só de configuração em `poc/infra/`, com o aval do usuário.

## 1. Ambiente e versões

| Item | POC Inji | POC Sunbird |
|---|---|---|
| SO | Windows 11 Pro 10.0.26300 | Windows 11 Pro 10.0.26200 |
| Docker | 29.9.3 | 29.9.3 |
| Node.js | v22.23.5 | v22.23.5 |
| Git | 2.40.0.windows.1 | 2.40.0.windows.1 |
| cloc | 2.12 | 2.12 |
| lizard | 1.26.1 (`python -m lizard`, Python 3.10.0) | 1.26.1 |
| k6 | v2.4.0 (smoke G1 e G3 de `poc/testes-carga/`) | regressão de `load-tests/` |
| Backend | `inji-certify` `v1.0.0-rc.1` (`f82cf825`), `inji-verify` `v1.0.0-rc.1` (`9ae20515`); imagens `injistack/*:1.0.0-rc.1` | `sunbird-rc-core` H0/H1/H2 |
| walt.id | `waltid/wallet-api2:1.2.0`, `waltid/wallet-api:1.2.0` | as mesmas |

## 2. Métricas do repositório

Gerado por `avaliacao/repositorio/medir.sh` (cloc + lizard + git). Dados em `avaliacao/repositorio/resultados/`. Duas execuções deram CSVs iguais; três contagens do cloc foram conferidas à mão (`cpf.ts` = 10, `zerar-dados.ts` = 2, `saude.ts` = 12).

**Conjuntos (B06).** *POC*: `poc/apps/api/src`, `poc/apps/web/src` e `poc/packages/contratos/src`, 143 arquivos, sem testes. A classificação está em `componentes.csv`. *Inji reutilizado*: o `src/main` Java dos 5 módulos que a POC usa, 326 arquivos, sem testes, plugins e interfaces web.

### 2.1 SLOC por componente

Declarativo: JSON, CSS, SQL, properties, YAML, HTML. Imperativo: TypeScript, TSX, Java, JavaScript.

| Conjunto | Componente | Declarativo | Imperativo | Total | % declarativo |
|---|---|---:|---:|---:|---:|
| POC | Emissão | 82 | 2.416 | 2.498 | 3,3% |
| POC | Carteira (de teste) | 120 | 596 | 716 | 16,8% |
| POC | Verificador | 72 | 876 | 948 | 7,6% |
| POC | Suporte do cenário¹ | 160 | 3.226 | 3.386 | 4,7% |
| **POC** | **Total** | **434** | **7.114** | **7.548** | **5,7%** |
| Inji | certify-core | 0 | 1.729 | 1.729 | 0,0% |
| Inji | certify-integration-api | 0 | 139 | 139 | 0,0% |
| Inji | certify-service | 0 | 9.484 | 9.484 | 0,0% |
| Inji | verify-core | 0 | 4.731 | 4.731 | 0,0% |
| Inji | verify-service | 0 | 749 | 749 | 0,0% |
| **Inji** | **Total** | **0** | **16.832** | **16.832** | **0,0%** |

¹ Alunos, planilha, portal de serviços, autenticação, saúde e telas comuns.

**Ao lado, POC Sunbird:** POC 11.033 SLOC (29,4% declarativo); Sunbird reutilizado 9.754 SLOC (1,0% declarativo).

Leitura:
- A POC Inji tem 32% menos código próprio (7.548 contra 11.033). Ela não escreve a carteira de verdade (só a carteira de teste) nem o verificador criptográfico, que são do Inji.
- A proporção declarativa é bem menor (5,7% contra 29,4%), porque a interface é React/TSX, que conta como imperativo, e não HTML com CSS inline.
- O backend reutilizado é 1,7 vez o do Sunbird (16.832 contra 9.754 SLOC) e é todo Java.

### 2.2 Complexidade ciclomática (por função)

| Conjunto | Componente | Funções | Mediana | p90 | Máximo | % CCN > 10 | % CCN > 20 |
|---|---|---:|---:|---:|---:|---:|---:|
| POC | Emissão | 233 | 1 | 6 | 16 | 3,86% | 0,00% |
| POC | Carteira | 78 | 1 | 6 | 12 | 2,56% | 0,00% |
| POC | Verificador | 79 | 2 | 6 | 17 | 2,53% | 0,00% |
| POC | Suporte do cenário | 302 | 1 | 6 | 16 | 2,65% | 0,00% |
| **POC** | **Total** | **692** | **1** | **6** | **17** | **3,03%** | **0,00%** |
| Inji | certify-core | 51 | 1 | 4 | 9 | 0,00% | 0,00% |
| Inji | certify-integration-api | 12 | 1 | 1 | 1 | 0,00% | 0,00% |
| Inji | certify-service | 423 | 2 | 9 | 39 | 7,33% | 0,71% |
| Inji | verify-core | 212 | 3 | 10 | 21 | 8,02% | 0,47% |
| Inji | verify-service | 47 | 1 | 4 | 7 | 0,00% | 0,00% |
| **Inji** | **Total** | **745** | **2** | **9** | **39** | **6,44%** | **0,54%** |

**Ao lado, POC Sunbird:** POC 1.072 funções, mediana 2, p90 7, máximo 81, 4,94% > 10, 0,84% > 20; Sunbird 393 funções, mediana 2, p90 7, máximo 66, 4,07% > 10, 1,02% > 20.

p90 pelo posto mais próximo (nearest-rank). Os máximos são `avaliarApresentacao` (`apps/api/src/dominio/apresentacao.ts`, CCN 17), na POC, e `SDJsonUtils::isPathInTemplate` (CCN 39), no Inji. A POC Inji não tem função acima de 20, e o pico dela é menos de um quarto do da POC Sunbird (17 contra 81).

### 2.3 Arquivos do Inji modificados

**Código Java do Inji alterado: 0 arquivos** (B02). A POC usa as imagens oficiais `1.0.0-rc.1` sem mudança.

A integração é toda de configuração. `poc/infra/` comparado com os originais do Inji (`git diff --no-index --numstat`, `resultados/inji-configuracao.csv`):

| Arquivo | Origem | Situação | + | − | Motivo |
|---|---|---|---:|---:|---|
| `certify/certify-default.properties` | `docker-compose-injistack/config/` | idêntico | 0 | 0 | base do perfil `poc` |
| `inji-db/01-certify.sql` | `certify_init.sql` | modificado | 6 | 1 | coluna `capacity_in_kb` exigida pela imagem rc.1 |
| `inji-db/02-verify.sql` | `inji-verify/.../init.sql` | modificado | 17 | 3 | cria o banco `inji_verify` antes do esquema |
| `certify/certify-poc.properties` | — | novo | 54 | 0 | perfil `poc`: banco, plugin pre-authorized, `did:web`, contextos, job da status list, validade e caches |
| `docker-compose.yml` | — | novo | 146 | 0 | stack da POC |
| `gateway/nginx.conf` | — | novo | 60 | 0 | gateway HTTPS `emissor.poc.test` (inclui a correção B13) |
| `gerar-certificado.sh` | — | novo | 30 | 0 | certificado TLS do gateway |
| contextos JSON-LD (4 arquivos) | — | novo | 382 | 0 | cópia do W3C v2 e contextos da POC |

**Ao lado, POC Sunbird:** 9 arquivos, +196/−10, com 3 arquivos de código de produção (+73/−10). Com as correções da avaliação, chega a 17 arquivos e +476/−20, sendo 8 arquivos `.ts` de produção (+117/−20).

### 2.4 Histórico de commits

| Métrica | POC Inji | POC Sunbird |
|---|---|---|
| Primeiro commit | 2026-12-01 | 2026-11-25 |
| Último commit | 2026-12-06 | 2026-11-26 |
| Dias corridos | 5 | 1 |
| Dias com commit | 4 | 2 |
| Commits | 20 | 4 |
| Desenvolvedores distintos | 1 | 2 |

**Ressalva:** esses números **não medem o esforço de desenvolvimento**. Os commits agrupam changes OpenSpec inteiras e não registram horas. Na POC Sunbird, o código entrou num único commit.

## 3. Verificação por biblioteca externa

**Verificador.** `avaliacao/conformidade/verificador-externo/verificar.mjs`, em JavaScript (Node 22). O Inji é Java e não compartilha código com ele. A auditoria `auditar-dependencias.mjs` passa, com a mesma lista proibida da POC Sunbird (B05).

| Biblioteca | Versão | Uso |
|---|---|---|
| jsonld-streaming-parser | 5.0.2 | JSON-LD → RDF, com contextos locais |
| rdfjs-c14n | 3.1.4 | canonicalização RDFC-1.0 (com o patch do `n3`, A29) |
| n3 | 1.26.0 | serialização N-Quads |
| @noble/curves | 2.4.0 | Ed25519 |
| @noble/hashes | 2.4.0 | SHA-256 |
| @scure/base | 2.4.0 | base58btc e base64url |

Suítes verificadas: `DataIntegrityProof` `eddsa-rdfc-2022` (credenciais) e `Ed25519Signature2020` (status list). Revogação: `BitstringStatusListEntry`, com o bit lido do `encodedList` (multibase base64url de GZIP, MSB primeiro). O bit só vale se a assinatura da lista conferir. Os 7 testes de `verificar.test.mjs` passam: íntegra, revogada, as duas adulteradas, lista forjada (`lista_invalida`), DID ausente (`indisponivel`) e nenhum contexto buscado na rede.

**Amostra (`conformidade/emitir.ts`, B09):**
- seed de 200 + 200 alunos e lote de certificados;
- resgate **sequencial** pela carteira de teste de 25 Credenciais Escolares e 25 Certificados de Conclusão, conferindo o tipo e o CPF de cada uma (por causa do achado 7 dos testes de carga);
- 10 revogadas (5 de cada tipo) pela api da POC, conferindo o bit na lista publicada e o bit desligado nas outras 40;
- 2 adulteradas: `proofValue` alterado e `nomeCompleto` alterado.

DID e status list ficaram em snapshot, e os contextos são locais. Dados por item: `verificador-externo/amostra/resultado.csv`.

| Grupo | Total | Assinaturas aceitas (externo) | Revogadas | Revogadas detectadas (externo) | Inji Verify concorda |
|---|---:|---:|---:|---:|---:|
| ldp_vc íntegras (eddsa-rdfc-2022) | 50 | 50 | 10 | 10 | 50 |
| ldp_vc adulteradas | 2 | 0 | — | — | 2 |
| recebida pela walt.id (cruzamento) | 0 | — | — | — | — |

**Ao lado, POC Sunbird:** 100 íntegras e 2 adulteradas aceitas e rejeitadas corretamente. A revogação **não era verificável** por terceiros na configuração A (0 de 20 detectadas) e só passou a ser na B, depois das correções do H2.

**Resultados:**
- O verificador externo bate com a verdade nos 52 itens, e o Inji Verify (`POST /v1/verify/v2/vc-verification`) também: 0 divergências.
- **A revogação é verificável por terceiros sem mudar nada.** O Certify publica a Bitstring Status List desde o início, e as 10 revogadas aparecem pelo bit da lista.
- **Adulteração de claim detectada.** O nome alterado é recusado pelos dois verificadores. Em 01/12 o Verify aceitava a troca de um campo sem `@context` próprio; o contexto versionado da POC (ADR 0010) resolveu isso (B11).

**Achado: a lista só verifica com um contexto que ela não declara (B07).** O Certify assina a status list com o contexto da suíte `ed25519-2020` na configuração da prova, mas publica a lista só com `credentials/v2`. Com o contexto do documento, a configuração da prova expande para zero quads e a assinatura não confere: um verificador estrito recusa a lista. O verificador externo aceita a lista só nesse caso e só com esse contexto acrescentado, e registra a ressalva em cada resultado. Uma lista forjada continua recusada. É o mesmo tipo de defeito do A46/C7 da POC Sunbird.

**Limitações:**
- **Uma só lista.** As 50 credenciais caem na mesma status list.
- **Snapshot.** O DID e a lista foram obtidos com o emissor no ar. A Seção 5 mostra o que acontece sem ele.

## 4. Interoperabilidade com a carteira walt.id

**Carteiras.** As mesmas da POC Sunbird, ambas na tag `1.2.0`: `wallet-api2` (v2, OID4VCI/OID4VP 1.0 final, porta 7006) e `wallet-api` (v1, legada, porta 7001). Elas rodaram em `conformidade/walt-id/docker-compose.yml`, no projeto `avaliacao-waltid`, na rede `poc-inji`, alcançando `emissor.poc.test` pelo alias do gateway. O certificado da POC entrou no truststore da JVM por `preparar.sh` (B12), sem mudar nada da POC.

O fluxo é o pré-autorizado da Credencial Escolar (`ldp_vc`) com ofertas do seed (índices 100 e 101), conduzido pela API REST das carteiras (`walt-id/fluxo.mjs receber|apresentar`). O OID4VP usa uma sessão no Inji Verify com o DCQL do modelo `transporte`, criada como a tela da POC cria. Resultados em `walt-id/resultados/`.

**Matriz:**

| Linha | OID4VCI completou? | OID4VP completou? | Erro |
|---|---|---|---|
| v2 | Não | Não | `credential_signing_alg_values_supported must contain LD suite identifiers for ldp_vc`: a v2 recusa o metadata do Certify (defeito da walt.id, B14). No OID4VP: `406 Not Acceptable` ao buscar o `request_uri` |
| v1 sem correção | Não | n/a | `Unable to resolve token_endpoint ... from the issuer's metadata`: o gateway não publicava `/.well-known/oauth-authorization-server` na raiz |
| v1 com correção (B13) | Não | Não | O token sai, e o pedido de credencial é recusado pelo Certify: `invalid_request: Unrecognized field 'format' in request` (a v1 fala o draft 13; o OID4VCI 1.0 tirou o `format` do pedido). No OID4VP, o mesmo 406 da v2 |

**Ajuste feito (com o aval do usuário):**

| # | Problema exposto pela carteira | Regra | Ajuste |
|---|---|---|---|
| 1 | O metadata diz `authorization_servers: ["https://emissor.poc.test"]`, mas o metadata do AS só existia em `/v1/certify/.well-known/oauth-authorization-server` | RFC 8414, §3 | Uma `location` no `nginx.conf` do gateway, com proxy para o Certify. O smoke do G1 e do G3 continuou passando (100% dos checks) |

**Sem ajuste:**
- **v2 e `ldp_vc`.** O `SigningAlgIdSerializer` da walt.id lê toda string como algoritmo JOSE e depois exige uma suíte LD em `ldp_vc`, então recusa qualquer valor. A POC Sunbird contornou o problema omitindo o campo (A32). No Certify, o campo só sai do metadata com valor nulo no banco, e a coluna é `NOT NULL` no schema do Inji (B14).
- **v1 e o pedido de credencial.** O Certify segue o OID4VCI 1.0 e recusa campos desconhecidos com 400. Não há configuração de compatibilidade com o draft 13. A v1 está deprecated.
- **`request_uri` do Verify.** O Verify só serve o pedido assinado (`application/oauth-authz-req+jwt`, RFC 9101) e responde 406 a `Accept: application/json`, que é o que as carteiras mandam. Com `*/*` ou o tipo JWT, responde 200 (B15). Mesmo resolvido, as carteiras não tinham credencial para apresentar.

**Cruzamento.** Nenhuma credencial chegou às carteiras, então não houve cruzamento com o verificador externo.

**Ao lado, POC Sunbird:** sem correção, as duas carteiras também falharam. Com 6 ajustes no backend (H1), a v2 recebeu o SD-JWT e o apresentou (`verified`), e a v1 continuou falhando por um defeito dela (PoP com `kid` + `jwk`). Aqui, sem mexer no código do Inji (B02), nenhuma das duas completou. A diferença está no formato: a POC Sunbird usou `vc+sd-jwt` na walt.id, e a POC Inji usa `ldp_vc`, que a v2 1.2.0 não consegue receber de nenhum emissor que anuncie algoritmos.

## 5. Verificação com o emissor parado

**Procedimento.** `avaliacao/conformidade/emissor-parado/executar.sh` verifica os 52 itens da amostra em 4 estados:
1. tudo no ar;
2. `certify` parado;
3. `certify` e `gateway` parados;
4. os dois parados, com o DID e a status list em cache (snapshot tirado antes do estado 1).

Os bancos, o Verify e a api ficam no ar, porque o estado mede a falta do emissor (D7). Cada estado registra o `docker compose ps` real. Um `trap` religa o Certify e o gateway em qualquer saída e espera o DID e o `/saude` da api responderem. Isso foi testado interrompendo o script com SIGINT no estado 3: saída 130, os dois containers de volta e o `/saude` ok.

**Fontes:** o verificador externo busca o DID e a lista pelo gateway ao vivo nos estados 1 a 3, e usa o cache no 4. O Inji Verify é chamado direto na porta 8192 (B17). Configuração única: o Certify sempre publica a status list.

`ok` quer dizer que o resultado bate com a verdade da amostra. A revogação das 2 adulteradas não conta (`n/a`).

| Estado | Containers | Assinatura (externa) | Revogação (externa) | Inji Verify: assinatura | Inji Verify: revogação |
|---|---|---|---|---|---|
| 1 tudo no ar | certify, gateway e verify `running` | ok 52 | ok 50 | ok 52 | ok 50 |
| 2 certify parado | certify `exited` | indisponível 52 (DID: timeout) | indisponível | recusou 50 íntegras; 2 adulteradas recusadas | sem `statusCheck` |
| 3 certify + gateway parados | certify, gateway `exited` | indisponível 52 (DID: `ECONNREFUSED`) | indisponível | recusou 50; 2 adulteradas recusadas | sem `statusCheck` |
| 4 parados + cache | certify, gateway `exited` | **ok 52** | **ok 50** | recusou 50; 2 adulteradas recusadas | sem `statusCheck` |

A matriz completa, com contagens e motivos, está em `emissor-parado/resultados/matriz.md`, e os resultados por item em `estado-{1..4}.json`.

**Leitura dos resultados:**
- **O DID depende do Certify.** O `did:web:emissor.poc.test` é servido pelo próprio Certify, através do gateway. Basta parar o Certify (estado 2) para nenhum verificador conseguir checar a assinatura. Na POC Sunbird, a assinatura sobrevivia ao `credential` parado e só caía quando o identity-service também parava. Servir o `did.json` como arquivo estático no gateway, ou em outro host, removeria essa dependência, sem mudar o Inji.
- **O Inji Verify falha fechado.** Sem o DID, ele recusa as 50 íntegras (`ERR_SIGNATURE_VERIFICATION_FAILED`, "Connection timeout"). Ele não tem cache de DID, nem no estado 4. As 2 adulteradas "acertam" só porque tudo é recusado. Como o `statusCheck` só é preenchido quando a assinatura confere (`VCVerificationServiceImpl`), a resposta não diz nada sobre revogação.
- **Com cache, a verificação independe do emissor.** No estado 4, o verificador externo acerta os 52 itens, revogação inclusive. O frescor da revogação fica limitado à data do cache.

**Ao lado, POC Sunbird (configuração B):** estado 2: assinatura ok, revogação indisponível, `/verify` indisponível; estado 3: tudo indisponível; estado 4: assinatura e revogação ok pelo cache.

## 6. Achados de conformidade

**Corrigidos na configuração da POC (sem mudar o Inji):**

| # | Achado | Efeito | Correção |
|---|---|---|---|
| K1 | O metadata do authorization server não estava na raiz do issuer | Uma carteira que segue o RFC 8414 não acha o `token_endpoint` | `location` no gateway (B13) |

**Documentados e não corrigidos (B02):**

| # | Achado | Efeito |
|---|---|---|
| N1 | A status list é assinada com o contexto da suíte `ed25519-2020`, mas publicada sem ele (B07) | Um verificador estrito recusa a lista e, com ela, a resposta de revogação |
| N2 | O `did:web` do emissor é servido pelo Certify | Com o Certify parado, nenhuma assinatura é verificável sem cache (Seção 5) |
| N3 | O Inji Verify não tem cache de DID e omite o `statusCheck` quando a assinatura falha | Com o emissor fora, recusa credenciais íntegras e não informa a revogação |
| N4 | O Certify recusa campos fora do OID4VCI 1.0 (`format` no pedido de credencial) | Carteiras do draft 13, como a walt.id v1, não recebem |
| N5 | O `request_uri` do Inji Verify só responde com `application/oauth-authz-req+jwt` e dá 406 a `application/json` | Conforme o RFC 9101, mas a walt.id 1.2.0 (v1 e v2) não obtém o pedido |
| N6 | O Certify anuncia `credential_signing_alg_values_supported` em `ldp_vc`, e a coluna é `NOT NULL` | Válido pelo OID4VCI, mas impede o contorno do defeito da walt.id v2 |

**Defeitos de terceiros:**
- walt.id v2 (1.2.0): o `SigningAlgIdSerializer` impede qualquer algoritmo declarado em `ldp_vc` (o mesmo da POC Sunbird).
- walt.id v1 e v2 (1.2.0): buscam o `request_uri` com `Accept: application/json`, e o tipo do RFC 9101 é `application/oauth-authz-req+jwt`.

**Achados dos testes de carga, confirmados aqui:** o lote de emissão travado bloqueia o "zerar" até a api reiniciar (achado 8, B10). A troca de credencial sob concorrência (achado 7) foi evitada na amostra com resgate sequencial e conferência do CPF.

**Ao lado, POC Sunbird:** 8 achados corrigidos no backend (C1–C8), 7 documentados (N1–N7) e 2 defeitos da walt.id. A POC Inji não precisou corrigir a revogação, que já funciona por padrão (nem o C6–C8 da Sunbird), mas tem o mesmo tipo de defeito na assinatura da lista (N1 aqui, C7 lá).

## 7. Limitações

- **Esforço real.** Não é mensurável pelo histórico (Seção 2.4).
- **Formato.** Só `ldp_vc` VCDM 2.0 (B03). SD-JWT, que o Certify emite sem revogação, e `mso_mdoc` ficaram fora.
- **walt.id.** Nenhuma credencial chegou às carteiras, então a apresentação por carteira de terceiros ficou sem teste ponta a ponta. A v1 está deprecated.
- **Amostra.** É pequena (50 + 2) e usa uma só status list. Foi resgatada em sequência por causa do achado 7, então não diz nada sobre a concorrência.
- **Smoke do G3.** Rodou com as carteiras do G3 já preparadas antes da amostra (B16).
- **Snapshot.** O verificador externo depende do snapshot do DID e da lista, obtidos com o emissor no ar.
- **Ambiente.** Tudo rodou numa única máquina local (Docker Desktop no Windows). O desempenho está em `poc/testes-carga/RESULTADOS.md`.

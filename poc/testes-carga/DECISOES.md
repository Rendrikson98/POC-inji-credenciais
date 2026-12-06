# Decisões dos testes de carga da POC Inji

Estes testes repetem os da POC Sunbird RC (`poc-sunbird-rc/load-tests/`): mesmos cenários da gestão escolar, perfis, taxas, limites, nomes de métricas e formato de resultado. As decisões D01 a D12 daquela POC valem aqui sem mudança, salvo o que está abaixo. O design completo está em `openspec/changes/testes-carga/design.md` (arquivado com a change).

## O que vem igual da POC Sunbird

| Decisão | Onde está aqui |
|---|---|
| D04 perfis (`smoke`, `carga`, `pico`, `estresse`, `soak`) e chegada por taxa | `lib/perfis.js` (copiado) |
| D05 taxas: G1 4,3/s; G3 5/s; G4 2 validações/s + 1 PDF/s; G5 10/s; G2 lote de 5.000 e 20.000 | `lib/perfis.js` |
| D08 limites: erros < 1%; interativo p95 < 2 s (`carga`) e < 5 s (`pico`); validação < 1 s; PDF < 5 s; `estresse` sem limite | `lib/perfis.js` |
| D09 monitor de CPU e memória em CSV | `monitor/coletar.mjs` (copiado; filtra os containers do projeto `poc-inji` e a porta 4000) |
| D10 resultados em `resultados/` (`.txt`, `.json`, `.log`, CSV) | `lib/resumo.js` (copiado), `executar.sh` (copiado) |
| D12 tudo numa máquina; os números comparam, não dimensionam | igual |
| Métricas `fluxo_<id>_ms` e `fluxo_<id>_ok`; DM03/DM04 (fases do M1 e terços do M2) | `lib/fluxo.js`, `lib/fase.js` (copiados) |

## I01. Quem chama o quê (equivale a D02)

- **Carteira:** chama o gateway HTTPS `emissor.poc.test`, como o celular. O k6 aponta o nome para `127.0.0.1:8443` (`options.hosts`) e aceita o certificado próprio (`insecureSkipTLSVerify`). O nginx entra na medida. Com `CAMINHO=direto`, a carteira chama as portas 8190 e 8192 sem o gateway.
- **Verificador:** o papel do SDK do Inji Verify na tela (`PedidoVerify.tsx`). Cria a sessão em `127.0.0.1:8192/v1/verify/v2/vp-session-request` e lê o status, como o SDK. Na tela, esses pedidos passam pelo proxy do Vite, que é só ferramenta de desenvolvimento.
- **api da POC:** chamada em `127.0.0.1:4000`, sem o proxy `/api` do Vite.

## I02. A apresentação ldp_vc é assinada no k6, com a parte do JSON-LD preparada no seed

O Inji Verify só aceita a VP com `DataIntegrityProof` `ecdsa-rdfc-2019`, que assina `sha256(canon(configProva)) ‖ sha256(canon(vp))` (URDNA2015). O k6 não tem JSON-LD, e canonizar em JS dentro do k6 distorceria a medida.

- **`sha256(canon(vp))`** depende só da credencial e do titular. O `seed/carteiras-g3.ts` calcula uma vez por carteira, com o adaptador da carteira de teste da api.
- **`canon(configProva)`** tem um só nó anônimo e predicados fixos; só mudam `created`, `challenge` e `domain`. O seed grava o N-Quads canônico com sentinelas, e o k6 troca os valores, reordena as linhas e assina (`lib/prova.js`, `lib/carteira.js`).
- **Prova:**
  - o seed confere o modelo preenchido contra o `jsonld` antes de gravar, inclusive com aspas e barra invertida no desafio;
  - o smoke do G3 exige a decisão "aceita" sem motivos, e a api recusa quando a prova do titular não confere.
- **Mudança na api:** o adaptador passou a exportar `canonizar` (só o `export`), para o seed usar o mesmo carregador de contextos.

## I03. Ofertas de uso único (diferença de DG04)

Na POC Sunbird o mesmo aluno resgatava várias vezes. No Inji, cada código pre-authorized vale um resgate.

- **Uso das ofertas:** o seed emite uma oferta por aluno. O G1 usa a oferta de índice `G3_CARTEIRAS + iterationInTest`, sem repetir. As 50 primeiras ficam para as carteiras do G3.
- **Quando as ofertas acabam:** o G1 falha com "sem oferta disponível: semeie mais alunos" e conta `g1_sem_oferta`.
- **Consumo aproximado:** G1 `carga` ~1.400 ofertas; `pico` ~4.300; `estresse` ~16.000; M2 ~4.000. O `plano.sh` semeia de novo antes de cada uso grande.

## I04. O G1 mede só o resgate (diferença de DG04)

O G1 da POC Sunbird incluía a consulta por CPF e nascimento no APP e a confirmação do resgate. O Inji não tem esse fluxo (E15), e a api descobre o recebimento pela varredura do ledger do Certify a cada 30 s.

- **O que é medido:** oferta → token → nonce → metadados → credencial com prova ES256. Sucesso só se a credencial for `CredencialEscolar` do CPF da oferta.
- **Recebimento:** fica fora do fluxo. O `teardown` conta, numa amostra de 20, quantos a api já vê como recebidos. A varredura aparece no monitor como carga de fundo.

## I05. G2, G4 e G5 pela api da POC

- **G2:** `POST /lotes-emissao` (certificado) e polling de `GET /lotes-emissao/:id` a cada 1 s até `concluido`. A api processa o lote com 4 trabalhadores (`CONCORRENCIA = 4`); a POC Sunbird tinha 1.
- **G4:** o `setup()` resgata 50 certificados com a carteira do k6. Os fluxos são:
  - `g4_validacao`: `GET /validacao/:id`, a página do QR;
  - `g4_arquivo`: `POST /validacao/arquivo`, que passa pelo Inji Verify. É fluxo novo, com a taxa da validação, e é o mais próximo do `/verify` da POC Sunbird;
  - `g4_pdf`: `GET /credenciais/:id/pdf`.
- **G5:** metade das iterações imita a aba Alunos (lista e detalhe do aluno com as credenciais); a outra metade, a aba Emissões (lotes, chaves e elegíveis).

## I06. M1 e M2 sem a Universidade DPI

- **M1:** a POC Sunbird usava o U1 (catraca do RU) em `pico` com o lote. Aqui é o G3 em `pico` com o lote de 5.000. A fase "lote" vale 3 min (`LOTE_MIN`), porque o lote do Inji é bem mais rápido.
- **M2:** G1 + G3 no perfil `soak`, sem o U1.

## I07. Correção no Certify: validade do código pre-authorized (achado)

**Achado no primeiro smoke do G1:** o Certify recusava ("Pre-authorized code has already been used or invalid") qualquer código com mais de ~60 s. Isso valia mesmo para códigos nunca usados, embora a api peça `expires_in` de 86.400 s e mostre a oferta como válida por 24 h.

- **Medição:** ofertas criadas às 18:52:17 trocaram o código por token até 18:53:04 e foram recusadas a partir de 18:53:25.
- **Causa:** o código fica no cache `preAuthCodeCache`, que não está no mapa `mosip.certify.cache.expire-in-seconds`. Sem entrada no mapa, o Certify usa 60 s.
- **Correção:** com o aval do usuário, `infra/certify/certify-poc.properties` repete o mapa com `preAuthCodeCache` igual à validade da oferta (86.400 s). É só configuração, sem mudança no código do Inji.
- **Efeito antes da correção:** a POC mostrava ofertas válidas por 24 h que só funcionavam no primeiro minuto.

**Segunda correção, no bloco D do plano:** os caches `credentialOfferCache` e `preAuthCodeCache` tinham limite de 20.000 entradas. Um seed de 20.000 sobre as ofertas que restavam dos seeds anteriores fez o Certify descartar ofertas novas sem aviso (RESULTADOS.md, achado 5). Com o aval do usuário, o limite subiu para 100.000 no mesmo arquivo, também só por configuração.

**Pendente:** `nonce` e `preAuthCacheTxn` também estão fora do mapa de tamanhos e ficam com o limite padrão do cache. Isso pode pesar no `estresse`, quando há muitos resgates ao mesmo tempo. Fica como ponto a observar nos resultados, sem mudança.

## I08. Ambiente

- **api:** `npm run dev` (tsx watch), como na demonstração; a POC não tem build de produção da api.
- **Emissão automática:** desligada pelo seed.
- **Carteira de teste:** pode ficar ligada; os cenários não a usam.
- **Seed e execução no mesmo dia:** as ofertas vivem na memória do Certify e somem se ele reiniciar.

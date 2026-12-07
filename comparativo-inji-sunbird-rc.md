# Inji × Sunbird RC: o que o Inji fornece para a nossa POC

Objetivo: saber, antes de desenvolver, se as ferramentas do [Inji](https://www.inji.io/) (pilha do MOSIP) atendem às funcionalidades da POC Sunbird RC, listadas em [funcionalidades-poc-sunbird-rc.md](funcionalidades-poc-sunbird-rc.md) (os códigos E1, W3, V2... remetem a ela).

Pesquisa feita em 01/12/2026 na documentação oficial e nos repositórios. Versão mais recente com data confirmada: Inji Wallet 0.22.0 (06/03/2026). A documentação e os READMEs às vezes se contradizem; esses pontos estão marcados **a confirmar** e devem ser testados na POC.

## 1. Componentes do Inji

| Componente | Papel | Equivalente na POC Sunbird RC | Tecnologia / licença |
|---|---|---|---|
| **Inji Certify** (0.14 / 1.0.0-rc.1) | Emissor OID4VCI | identity + credential-schema + credentials-service + oid4vc-service (emissão) | Java/Spring, PostgreSQL, Apache-2.0 |
| **Inji Verify** (0.14–0.17, branch 1.0.x) | Portal e serviço de verificação (QR, upload, OID4VP) + SDK React | verificadores escritos à mão + oid4vc-service (verificação) | React + Spring (Java 21), Apache-2.0 |
| **Inji Mobile Wallet** (0.22.0) | Carteira Android/iOS | carteira web própria (`wallet.html`, `jornada/`) | React Native, MIT |
| **Inji Web Wallet** (0.15/0.16) | Carteira no navegador | carteira web própria | React + Mimoto, MIT |
| **Mimoto** (0.21.0) | Backend (BFF) das carteiras | — | Java/Spring, PostgreSQL, Redis |
| **eSignet** (1.6.2; 1.8+ para DPoP) | Servidor de autorização (login do titular, fluxo authorization code) | — (POC sem autenticação) | — |
| **Bibliotecas** | PixelPass (QR compactado CBOR), inji-openid4vp e inji-vci-client (Kotlin/Swift), `@injistack/react-inji-verify-sdk` | `qrcode-generator.js`, `jsQR.js`, código próprio | — |

Diferença de modelo mais importante: o Sunbird RC é um **registro de credenciais** (emite, guarda, lista, revoga e renderiza cada credencial por id). O Inji Certify é um **emissor OID4VCI** que busca os dados do titular numa fonte (plugin de dados) na hora do resgate; ele não guarda a credencial, a não ser no *ledger* opcional usado para revogação. Em troca, o Inji traz carteira e verificador prontos, que na POC Sunbird RC foram escritos do zero.

## 2. Comparativo por funcionalidade

Legenda: ✅ atende pronto · 🟡 atende com configuração, plugin ou código nosso · ❌ não atende / não encontrado · ❓ a confirmar na POC

### Emissor

| # | Funcionalidade | Sunbird RC (POC) | Inji | Observação |
|---|---|---|---|---|
| E1 | Identidade do emissor (DID) | ✅ `did:issuer` (não resolvível fora) | ✅ `did:web` | Melhor para interoperar; exige publicar o `did.json` num domínio HTTPS |
| E2 | Schema da credencial | ✅ JSON Schema + AJV | 🟡 *credential configurations* no Certify (metadados validados a partir da 1.0.0-rc.1) | Não há serviço de schema separado; validação do conteúdo vem do plugin de dados ❓ |
| E3 | Oferta OID4VCI pre-authorized code com QR | ✅ | ✅ **testado** (1.0.0-rc.1): `POST /pre-authorized-data` com os dados do aluno → oferta → token → credencial, sem eSignet | Endpoint de credencial no formato OID4VCI 1.0 (`proofs`); draft 13 recusado. Um plugin de dados por instalação |
| — | Fluxo authorization code (login do aluno) | ❌ | ✅ com eSignet/Keycloak | Ganho do Inji |
| E4 | Emitir registro assinado sem carteira (diploma existe antes do resgate) | ✅ `POST /credentials/issue` | ❌ só via OID4VCI | Contorno: o "registro" vira o dado na base + Claim 169 QR/PDF gerado pela carteira |
| E5 | `vc+sd-jwt` e `ldp_vc` | ✅ | ✅ JSON-LD (VC 1.1 e 2.0), `dc+sd-jwt`; mDoc/mDL e JWT assinado (docs dizem suportado, README diz *mock*/futuro ❓) | Inji tem mais formatos no papel |
| E6 | Validade (`exp` / `validUntil`) | 🟡 campo próprio | 🟡 **testado**: `ldp_vc` sai com `validUntil` (padrão 2 anos); SD-JWT sai **sem `exp`** | Igual ao Sunbird para SD-JWT: validade em campo próprio |
| E7 | Listar credenciais emitidas por aluno | ✅ `POST /credentials/search` | ❌ (só o *ledger*, para revogação) ❓ | Se precisarmos dessa tela, nossa aplicação registra as ofertas |
| E8 | Revogação | ✅ (status list só após correção no backend) | 🟡 **testado** (1.0.0-rc.1): `ldp_vc` VCDM 2.0 revoga via `BitstringStatusList`; **SD-JWT não recebe status e não é revogável** ([teste](teste-revogacao/README.md)) | **Lacuna crítica confirmada**: nossa Credencial Acadêmica/Escolar é SD-JWT e precisa ser revogável |
| E9 | Revogação automática por regra de negócio | 🟡 código nosso | 🟡 código nosso chamando a API de revogação | Igual nos dois |
| E10–E12 | Lote, emissão automática, reemissão | 🟡 código nosso sobre a API | 🟡 código nosso gerando ofertas em lote; reemitir = revogar + nova oferta | "Batch issuance" do Certify não encontrado ❓ |
| E13 | Ingestão de CSV | 🟡 código nosso | 🟡 plugin de dados CSV/PostgreSQL/API do Certify | O Certify **lê** os dados no resgate; o hub de dados alimenta a base e não precisa "empurrar" credenciais |
| E14 | Regras antes de emitir | 🟡 código nosso | 🟡 código nosso (ou plugin de dados customizado em Java) | — |
| E15 | Resgate com CPF + nascimento | 🟡 código nosso | 🟡 eSignet / OTP, ou plugin de autenticação | Mais robusto no Inji, mas exige subir eSignet |

### Documento visual e validação

| # | Funcionalidade | Sunbird RC (POC) | Inji | Observação |
|---|---|---|---|---|
| D1–D2 | Modelo e PDF gerados no emissor | ✅ Handlebars + wkhtmltopdf (com alterações no backend) | 🟡 modelo **SVG** (`renderMethod`); a carteira renderiza e baixa/imprime | Muda o modelo do diploma de HTML para SVG |
| D3 | Pré-visualização | 🟡 código nosso | ✅ na carteira | — |
| D4 | QR de validação impresso | 🟡 alteração no backend (link para página) | ✅ QR com a própria credencial (PixelPass / Claim 169 CWT, Certify 0.14) | Verificação **offline**, sem depender do emissor no ar |
| D5 | Página pública de validação | 🟡 código nosso + proxy aberto | ✅ Inji Verify (escanear QR ou enviar PDF/imagem) | Ganho do Inji; fim do proxy que expunha a API |
| D6 | Ver/baixar PDF | ✅ | ✅ na carteira (Web: imprimir/compartilhar) | — |

### Carteira

| # | Funcionalidade | Sunbird RC (POC) | Inji | Observação |
|---|---|---|---|---|
| W1 | Receber oferta por QR/link | 🟡 código nosso | 🟡 Mobile ❓; **Web: só authorization code** (sem pre-authorized code e sem oferta), com servidor de autorização externo; testado ✅ com servidor local | Inji Web exige login OAuth (Google ou outro provedor) |
| W2 | Chave do titular e prova de posse | 🟡 Web Crypto, chave no `localStorage` | ✅ (Mobile em keystore do aparelho; `did:jwk`) | — |
| W3 | Conferir credencial ao receber | 🟡 código nosso | ✅ | — |
| W4 | Cartão com visual próprio (carteirinha, diploma) | 🟡 código nosso | 🟡 visual pelo modelo SVG; layout do app só com *fork* | Personalização do app exige mexer em React Native |
| W5 | Situação (revogada/vencida) | 🟡 código nosso | ✅ Mobile 0.22 ("Credential Status"); Web: no roadmap | — |
| W6 | Consentimento com escolha de campos | 🟡 código nosso | ✅ SD-JWT na Web 1.0.0-rc.1: só os campos pedidos são revelados (testado). **❌ ldp_vc VCDM 2.0 não é apresentável na Web** (erro no Mimoto); no caminho da Mobile (mesma biblioteca) ✅ | Ver conclusão item 7 |
| W7 | Prova amarrada ao pedido | ✅ | ✅ | — |
| W8 | Remover do aparelho | ✅ | ✅ | — |
| W9 | Identidade do verificador | ❌ pedido não assinado | ✅ verificadores confiáveis (Mimoto) e `client_id` por DID | Ganho do Inji |
| — | Backup, biometria, compartilhamento offline | ❌ | ✅ Mobile (backup Google, Face ID, QR offline) | Ganho do Inji |
| — | Instalar sem build | ✅ PWA | ❌ Mobile exige build React Native (ou APK de demonstração); Web roda em Docker | Custo maior de setup |

### Verificadores

| # | Funcionalidade | Sunbird RC (POC) | Inji | Observação |
|---|---|---|---|---|
| V1 | Pedido OID4VP com QR e escolha de campos | 🟡 oid4vc-service + código nosso | ✅ Inji Verify / SDK React: cross-device e same-device, DCQL, `request_uri`. Testado com Inji Web (SD-JWT + KB-JWT) ✅ | `type_values` do DCQL em IRI expandido; `response_uri` precisa ser HTTPS com domínio; para ldp_vc, pedir sem `claims` (carteira e Inji Verify leem o `path` de formas diferentes) |
| V2–V9 | Totem, regras de negócio, formulário preenchido, matrícula por transferência, modelos de pedido, registro sem dados pessoais | 🟡 código nosso | 🟡 código nosso usando o SDK/serviço do Inji Verify | O Inji Verify valida; regra de negócio continua nossa. O SDK é **só React 18** (nossas páginas são JS puro) |
| — | Verificação de assinatura, validade e revogação | 🟡 oid4vc-service + consulta direta ao emissor | 🟡 **testado** (verify-service 1.0.0-rc.1, [teste](teste-verificacao/README.md)): `ldp_vc` válida/revogada/adulterada e SD-JWT válida/adulterada conferidas corretamente; **mas** campos `ldp_vc` sem definição no `@context` ficam fora da assinatura (nome e situação adulterados passaram; com `@context` próprio, detectado ✅) e SD-JWT não tem checagem de revogação | Exige `@context` próprio em toda credencial JSON-LD |
| — | Verificação offline por BLE | ❌ | ❌ (roadmap do Verify) | — |

### Transversais

| # | Funcionalidade | Sunbird RC (POC) | Inji |
|---|---|---|---|
| T1 | Idiomas | 🟡 i18n nosso PT/EN | ✅ credenciais multilíngues; apps com i18n (português ❓) |
| T2 | Celular | 🟡 túnel + proxy | 🟡 Mobile nativo; Certify/Verify/Mimoto precisam de URL HTTPS alcançável |
| T3 | Autenticação | ❌ desligada | ✅ OAuth 2.0 / eSignet, DPoP |
| — | Subir localmente | 4 imagens + Postgres + Vault | docker-compose do Certify (`docker-compose-injistack`), do Verify e do Web (Mimoto, Redis, Postgres); eSignet se usar authorization code |

## 3. Conclusão preliminar

**O Inji atende ao núcleo da POC** (emitir via OID4VCI, guardar na carteira, apresentar via OID4VP com revelação seletiva, verificar) e **cobre de fábrica partes que no Sunbird RC foram escritas do zero**: carteira (mobile e web), portal de verificação, validação por QR impresso sem depender do emissor, identidade do verificador e autenticação do titular.

**Pontos que podem não atender e precisam ser provados primeiro na POC:**

1. **Revogação de SD-JWT — confirmada como ausente** no teste de 01/12/2026 com o Certify 1.0.0-rc.1 ([teste-revogacao](teste-revogacao/README.md)): a configuração SD-JWT aceita `revocation`, mas a credencial sai sem status e sem `exp`, e não há o que revogar. `ldp_vc` VCDM 2.0 revogou corretamente pela status list. Opções: Credencial Acadêmica/Escolar em `ldp_vc` (perde a revelação seletiva), SD-JWT de validade curta com reemissão, ou implementar Token Status List num fork/plugin.
2. **Registro do diploma/certificado sem carteira (E4) e listagem por aluno (E7)**: o Certify não é um registro. A aplicação precisa guardar o que emitiu.
3. **PDF gerado no emissor (D2)**: muda para modelo SVG renderizado na carteira.
4. **Personalização das telas da carteira**: exige *fork* do app.
5. **Versões desencontradas**: Wallet 0.22 precisa do Certify 0.14 para alguns recursos; documentação e READMEs divergem sobre formatos e versão do OID4VCI.
6. **Assinatura JSON-LD não cobre campos sem `@context` próprio** (teste de 01/12/2026, [teste-verificacao](teste-verificacao/README.md)): com só o contexto VCDM 2.0, Certify e Inji Verify ignoram em silêncio os campos próprios; trocar nome ou situação da matrícula não invalida a credencial. **Correção testada e confirmada**: com um `@context` próprio definindo cada campo, toda adulteração de nome, curso, situação ou tipo é detectada. Custos: publicar o contexto num domínio HTTPS e registrá-lo no Certify; e campos extras não definidos continuam ignorados, então o verificador deve ler só os campos definidos. A API antiga `POST /vc-verification` do Inji Verify recusa até credenciais válidas; usar a v2.
7. **Inji Web não apresenta ldp_vc VCDM 2.0** (teste de 01/12/2026, [teste-apresentacao](teste-apresentacao/README.md)): a biblioteca OID4VP gera prova `DataIntegrityProof`, mas o Mimoto só sabe assinar JWS e falha. Não corrigido em nenhuma branch do Mimoto. Com o item 1, **nenhum formato tem as duas coisas na Inji Web**: ldp_vc VCDM 2.0 revoga mas não é apresentável; SD-JWT é apresentável com revelação seletiva mas não revoga. **Na Inji Mobile o problema não existe**: com a mesma biblioteca OID4VP da Mobile 1.0.0-rc.1, assinando como o app, a ldp_vc VCDM 2.0 foi apresentada ao Inji Verify (`SUCCESS`) e, depois de revogada, recusada (`REVOKED`) ([sim-mobile](teste-apresentacao/sim-mobile/README.md)). Teste por simulação: sem aparelho e sem APK rc.1 publicado. Logo, **ldp_vc VCDM 2.0 + Inji Mobile tem revogação e apresentação**, sem revelação seletiva. A Inji Web também exige login OAuth, emissor e verificador em HTTPS (regra fixa no código) e um servidor de autorização (sem pre-authorized code).
8. **Prova do titular recusada com listas e decimais no JSON-LD** (encontrado na POC em 06/12/2026, [ADR 0010](poc/docs/adr/0010-contexto-versionado-do-historico.md)): carteira (JS) e Inji Verify (Java) canonizam o RDF de formas diferentes quando a credencial tem `@container: @list` com 4 ou mais itens, ou número com fração (`8.300000000000001E0` × `8.3E0`). A assinatura do emissor continua válida; só a apresentação é recusada. **Corrigido sem mexer no Inji**: contexto v2 sem `@list` e nota/frequência como `xsd:decimal` em texto. Credenciais emitidas com o contexto antigo precisam ser emitidas de novo para serem apresentadas.
9. **Código pre-authorized do Certify expira em 60 s** (encontrado nos testes de carga em 06/12/2026, [DECISOES.md](poc/testes-carga/DECISOES.md), I07): a api pede `expires_in` de 24 h e a oferta continua listada, mas o código guardado no cache `preAuthCodeCache` some em ~60 s porque esse cache não está no mapa `mosip.certify.cache.expire-in-seconds` (o padrão é 60 s). O aluno só conseguia resgatar no primeiro minuto. **Corrigido só com configuração**: o `certify-poc.properties` repete o mapa com `preAuthCodeCache` igual à validade da oferta. Quem usar o Certify com ofertas de validade longa precisa desse ajuste.
10. **Certify descarta ofertas acima do limite do cache** (encontrado nos testes de carga em 06/12/2026, [RESULTADOS.md](poc/testes-carga/RESULTADOS.md), achado 5): as ofertas e os códigos pre-authorized ficam só na memória do Certify (`credentialOfferCache` e `preAuthCodeCache`), com limite de entradas em `mosip.certify.cache.size`. Acima do limite, o cache descarta ofertas sem aviso, inclusive as recém-criadas, e a api continua mostrando essas ofertas como válidas. Também somem se o Certify reiniciar. Na POC o limite subiu de 20.000 para 100.000, só com configuração. Para 730 mil alunos, é preciso dimensionar esse limite e a memória do Certify, ou emitir as ofertas por partes.
11. **Certify entrega a credencial de outro titular sob concorrência** (encontrado nos testes de carga em 06/12/2026, [RESULTADOS.md](poc/testes-carga/RESULTADOS.md), achado 7; `inji-certify-with-plugins:1.0.0-rc.1` com `PreAuthDataProviderPlugin`): com resgates simultâneos, `/issuance/credential` às vezes devolve a credencial de outra oferta resgatada no mesmo instante, assinada e vinculada à chave de quem pediu. Medido sem o gateway: nenhuma troca a 5 resgates/s, 14 em ~1.200 a 20/s e cerca de metade a 40/s. É vazamento de dados pessoais. Precisa ser reportado ao projeto Inji e conferido numa versão estável antes de qualquer uso com mais de um aluno resgatando ao mesmo tempo.
12. **A status list do Certify só verifica fora do Inji com um contexto que ela não declara** (avaliação de conformidade em 06/12/2026, [RELATORIO.md](avaliacao/RELATORIO.md), Seção 3; B07): a lista é assinada com `Ed25519Signature2020`, e a configuração da prova inclui o contexto da suíte, mas o documento publicado traz só `credentials/v2`. Um verificador estrito recusa a lista e, com ela, a resposta de revogação. O verificador externo aceita a lista só com esse contexto acrescentado e registra uma ressalva. É o mesmo tipo de defeito que a POC Sunbird corrigiu no backend (C7). Fora isso, o verificador externo e o Inji Verify concordam nos 52 itens da amostra (assinatura e revogação), e o Inji Verify agora recusa a adulteração de nome (a correção do item 6 se confirma).
13. **Carteira de terceiros (walt.id 1.2.0) não recebe nem apresenta** (avaliação em 06/12/2026, Seção 4): faltava publicar o metadata do authorization server na raiz do emissor (RFC 8414); a POC corrigiu isso no gateway. Depois disso, a v1 (draft 13) para porque o Certify recusa o campo `format` no pedido de credencial, que o OID4VCI 1.0 removeu. A v2 recusa o metadata por um defeito dela com `ldp_vc`, o mesmo visto na POC Sunbird. No OID4VP, o `request_uri` do Inji Verify só entrega o pedido assinado (`application/oauth-authz-req+jwt`) e responde 406 às duas carteiras. Nenhuma credencial chegou à walt.id, então não houve cruzamento.
14. **Com o Certify parado, ninguém verifica nada** (avaliação em 06/12/2026, Seção 5): o `did:web` do emissor e a status list são servidos pelo próprio Certify. Parado o Certify, o DID não resolve: o verificador externo dá "indisponível" e o Inji Verify recusa as 50 credenciais íntegras (falha fechada, sem cache), além de omitir o resultado de revogação. Com DID e lista em cache, o verificador externo acerta os 52 itens. Servir o `did.json` como arquivo estático no gateway, fora do Certify, tiraria a assinatura dessa dependência. Na POC Sunbird, o equivalente só caía com o identity-service parado.

**Testes feitos em 01/12/2026:** (a) oferta pre-authorized em SD-JWT e JSON-LD ✅; (b) revogação: JSON-LD ✅, SD-JWT ❌ ([teste-revogacao](teste-revogacao/README.md)); (c) verificação no Inji Verify (serviço), com os resultados acima ([teste-verificacao](teste-verificacao/README.md)); (d) apresentação OID4VP Inji Web → Inji Verify: SD-JWT com revelação seletiva ✅, ldp_vc VCDM 2.0 ❌ ([teste-apresentacao](teste-apresentacao/README.md)); (e) apresentação ldp_vc VCDM 2.0 pela biblioteca da Inji Mobile → Inji Verify: válida ✅, titular adulterado recusado ✅, revogada recusada ✅ ([sim-mobile](teste-apresentacao/sim-mobile/README.md)).

**Próximos passos sugeridos:** decidir o formato da Credencial Acadêmica/Escolar diante dos itens 1 e 7 (hoje, ldp_vc VCDM 2.0 com carteira Mobile é o único caminho com revogação); confirmar em aparelho real quando houver APK 1.0.0-rc.1, o que exige emissor e verificador num domínio HTTPS público.

## Fontes

- [Inji Certify – features](https://docs.inji.io/inji-certify/overview/features)
- [Inji Certify – README](https://github.com/inji/inji-certify)
- [Inji Verify – overview](https://docs.inji.io/inji-verify/overview) · [README](https://github.com/inji/inji-verify) · [release 0.14.0](https://community.mosip.io/t/release-announcement-inji-verify-v0-14-0-is-here/2326)
- [Inji Mobile Wallet 0.22.0](https://docs.inji.io/inji-wallet/inji-mobile/versions/version-0.22.0) · [anúncio](https://community.mosip.io/t/release-announcement-inji-mobile-wallet-v0-22-0/2602) · [README](https://github.com/inji/inji-wallet) · [Presentation During Issuance](https://docs.inji.io/inji-wallet/inji-mobile/overview/features/presentation-during-issuance-pdi)
- [Inji Web Wallet – OID4VP](https://docs.inji.io/inji-wallet/inji-web/overview/features/verifiable-credential-presentation-openid4vp) · [release 0.15.0](https://community.mosip.io/t/release-announcement-inji-web-wallet-v0-15-0/2429) · [README](https://github.com/inji/inji-web)
- [Mimoto – README](https://github.com/inji/mimoto)
- [react-inji-verify-sdk (npm)](https://app.unpkg.com/@mosip/react-inji-verify-sdk@0.16.0/files/README.md)

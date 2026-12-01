# Teste: apresentação OID4VP com a Inji Web Wallet

Executado em 01/12/2026, todos os componentes na versão 1.0.0-rc.1:

- Inji Web e Mimoto
- Inji Certify
- inji-verify-service
- biblioteca `inji-openid4vp`

A carteira foi usada pela tela, no navegador. O papel do verificador foi feito por `pedido.mjs`, que chama a API do verify-service. A tela do Inji Verify (inji-verify-ui) não foi testada.

## Resultado

| Etapa | ldp_vc VCDM 2.0 (contexto próprio) | dc+sd-jwt |
|---|---|---|
| Login na carteira, PIN e carteira criada | ✅ | ✅ |
| Baixar a credencial na carteira (authorization code + PKCE + DPoP) | ✅ | ✅ |
| Carteira acha a credencial pedida (DCQL) | ✅, com ressalvas (abaixo) | ✅ |
| Tela de consentimento mostra só os campos pedidos | ✅ | ✅ nome e situação; curso não aparece |
| Carteira assina e envia a apresentação | **❌ erro na carteira** | ✅ |
| Inji Verify valida a apresentação | — | ✅ `SUCCESS` |

O que chegou ao verificador na SD-JWT:

- **Campos revelados:** só os dois pedidos, `nomeCompleto` e `situacaoMatricula`. O `curso` ficou oculto: a credencial tem 3 valores `_sd` e foram revelados 2.
- **KB-JWT:** presente, com `aud` igual ao `client_id` do verificador e o `nonce` do pedido. A apresentação fica amarrada ao pedido.
- **Validade e situação:** a credencial continua sem `exp` e sem `status`, como já visto no [teste de revogação](../teste-revogacao/README.md).

### Achado 1: a Inji Web não consegue apresentar ldp_vc VCDM 2.0

O erro aparece no Mimoto: `Invalid LDP dataToSign: missing '.' separator`.

- Para credenciais VCDM 2.0, a biblioteca `inji-openid4vp` monta a prova `DataIntegrityProof` (`eddsa-rdfc-2022`). O que ela entrega para assinar são bytes canonizados.
- O Mimoto (`WalletPresentationServiceImpl`) trata todo `ldp_vc` como JWS destacado, procura o `.` e falha.
- O código é o mesmo nas branches `develop`, `master` e `release-1.0.x` do Mimoto em 01/12/2026.

Isso esbarra no achado de revogação:

- **ldp_vc VCDM 2.0:** é o único formato que o Certify revoga, mas a Inji Web não consegue apresentá-lo.
- **SD-JWT:** a Inji Web apresenta com revelação seletiva, mas a credencial não tem revogação.

**No caminho da Inji Mobile funciona.** Com a mesma biblioteca e assinando como o app assina, a ldp_vc VCDM 2.0 foi apresentada, e a revogação foi conferida na apresentação ([sim-mobile](sim-mobile/README.md)). O defeito é só do Mimoto, ou seja, da Inji Web.

### Achado 2: o DCQL do ldp_vc usa IRIs expandidos

Carteira e verificador seguem a especificação OpenID4VP 1.0 para o pedido de uma ldp_vc:

- **`type_values`:** compara os tipos depois de expandir o JSON-LD. O pedido precisa ter `https://www.w3.org/2018/credentials#VerifiableCredential` e `https://emissor.poc.test/contexts/aluno#CredencialAcademicaCtxPOC`, não `CredencialAcademicaCtxPOC`. Com o nome curto, a carteira responde "Required card(s) not found".
- **`path` dos campos:** a carteira lê a partir da raiz da credencial, por exemplo `["credentialSubject", "nomeCompleto"]`. O Inji Verify, porém, lê a partir do `credentialSubject` e recusa esse caminho. Nenhum `path` agrada os dois; a saída é pedir a ldp_vc só pelo tipo, sem `claims` (`CAMPOS=sem`). Detalhes em [sim-mobile](sim-mobile/README.md#achado-o-path-dos-campos-pedidos-é-lido-de-formas-diferentes).

### Exigências e problemas de montagem

1. **Login só por OAuth.** A Inji Web só entra com conta Google (ou outro provedor OAuth configurado no Mimoto), mesmo no modo de teste. Usei o `auth-stub/`, um servidor OAuth mínimo que aprova tudo, registrado no lugar do "google".
2. **Mimoto não tem pre-authorized code.** O download na carteira usa authorization code com PKCE e DPoP, o que exige um servidor de autorização externo; o Certify sozinho não basta. O `auth-stub` fez também esse papel.
   - **Certify passou a aceitar os tokens do stub.** Propriedade `mosip.certify.authn.*` apontada para ele.
   - **Os dados do aluno passaram a vir de CSV.** Plugin `MockCSVDataProviderPlugin`, arquivo `aluno_identity_data.csv`, com `sub` = `aluno-001`.
   - **Consequência:** enquanto estiver assim, o pre-authorized code dos testes anteriores (`teste.mjs`) não funciona, porque o Certify aceita um plugin de dados por vez.
3. **HTTPS obrigatório, fixo no código.** Não há configuração para liberar HTTP.
   - **Mimoto:** exige `https` no endpoint de credencial do emissor.
   - **Biblioteca OID4VP:** exige `https://` com domínio no `response_uri` do verificador.
   - **Solução usada:** emissor e verificador servidos por `https://emissor.poc.test`, o nginx `did-host` do teste anterior, com o certificado autoassinado no truststore de Certify, Mimoto e verify-service.
4. **Configuração do Mimoto desatualizada.** O `mimoto-default.properties` do compose do Certify está atrás do Mimoto 1.0.0-rc.1: faltava `/issuers/**` na lista de exceções de CSRF, e o download dava 403. Copiei as chaves que faltavam do arquivo oficial do Mimoto.
5. **Banco do verify-service.** O `init.sql` do branch `master` não bate com a imagem rc.1 (falta a coluna `response_code`). Recriei as tabelas com os scripts da tag `v1.0.0-rc.1`.
6. **Locale do nome da credencial.** A Inji Web só lista tipos de credencial cujo nome de exibição tenha o idioma da tela. Com locale `pt`, as credenciais do aluno não aparecem; mudei para `en`.
7. **Verificador fora da lista de confiáveis.** Mesmo constando em `mimoto-trusted-verifiers.json`, a carteira perguntou se o titular confia em `poc-verificador` na primeira vez.

## Como repetir

Os comandos estão no histórico do teste. Resumo:

1. **Subir os serviços:** `auth-stub` (container `node:22-alpine` na rede `mosip_network`, porta 8095); Certify, Mimoto e Inji Web pelo compose em `inji-certify/docker-compose/docker-compose-injistack`; `did-host` e verify-service como no [teste de verificação](../teste-verificacao/README.md), agora com `INJI_VP_SUBMISSION_BASE_URL=https://emissor.poc.test/v1/verify`.
2. **Entrar na carteira:** abrir `http://localhost:3004`, clicar em "Continue With Google" (vai para o stub) e criar um PIN de teste.
3. **Baixar a credencial:** em "Universidade POC", baixar a credencial.
4. **Criar o pedido:** `FORMATO=sdjwt node pedido.mjs` (ou só `node pedido.mjs` para a ldp_vc). O script imprime o link da carteira, espera a apresentação e grava `resultado-<formato>.json`.
5. **Apresentar:** abrir o link no mesmo navegador da carteira e confirmar o compartilhamento.

**Voltar o Certify ao pre-authorized code:** em `certify-csvdp-farmer.properties`, recolocar `PreAuthDataProviderPlugin` e `mosip.certify.authorization.url=${mosip.certify.domain.url}` (com `authn.*` igual ao bloco do teste de revogação).

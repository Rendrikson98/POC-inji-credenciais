# Teste: verificação no Inji Verify

Executado em 01/12/2026 com `injistack/inji-verify-service:1.0.0-rc.1` contra credenciais emitidas pelo Inji Certify 1.0.0-rc.1 (ver [teste-revogacao](../teste-revogacao/README.md)). Testado o serviço de verificação (`POST /v1/verify/v2/vc-verification`), que é o backend da tela do Inji Verify. A tela (upload/QR) e o fluxo OID4VP com carteira não foram testados.

## Montagem

- **DID do emissor resolvível**: o Inji Verify resolve `did:web` por HTTPS. Um nginx (`did-host/`) atende `https://emissor.poc.test/.well-known/did.json` dentro da rede Docker `mosip_network`, com certificado autoassinado incluído no truststore do verify-service (`USE_SYSTEM_CA_CERTS=1` + `/certificates`). O Certify passou a usar `did:web:emissor.poc.test` (propriedade `did-url` e `didUrl` das configurações).
- **verify-service** na porta 8092, banco `inji_verify` criado no Postgres do Certify com o `init.sql` do repositório (`inji-verify-files/`).
- Status list buscada pelo próprio verify-service em `http://certify-nginx:80/...` (mesma rede Docker).

```bash
docker run -d --name did-host --network mosip_network --network-alias emissor.poc.test \
  -v "$(pwd -W)/did-host/nginx.conf:/etc/nginx/conf.d/default.conf:ro" -v "$(pwd -W)/did-host:/etc/nginx/certs:ro" nginx:stable
# verify-service: ver o comando completo no histórico do teste (variáveis DATABASE_* e INJI_* do docker-compose do inji-verify)
SEM_REVOGAR=1 node ../teste-revogacao/teste.mjs   # emite ldp_vc e SD-JWT novas
node verificar.mjs                                  # verifica, revoga a ldp_vc e verifica de novo
```

## Resultado

| Caso | Assinatura | Validade | Revogação | Resultado |
|---|---|---|---|---|
| ldp_vc válida | ✅ | ✅ | ✅ não revogada | **válida** |
| ldp_vc revogada (após o job da status list) | ✅ | ✅ | ❌ revogada | **inválida** (correto) |
| ldp_vc com `validUntil` alterado | ❌ | — | — | inválida (correto) |
| ldp_vc com titular (`credentialSubject.id`) alterado | ❌ | — | — | inválida (correto) |
| ldp_vc com `proofValue` alterado / sem `proof` | ❌ | — | — | inválida (correto) |
| **ldp_vc com `nomeCompleto` ou `situacaoMatricula` alterados** | ✅ | ✅ | ✅ | **válida (falha grave)** |
| **ldp_vc com `type` alterado** | ✅ | ✅ | ✅ | **válida (falha grave)** |
| sd-jwt válida | ✅ | ✅ (sem `exp`) | — nenhuma checagem | **válida** |
| sd-jwt com revelação adulterada | ❌ | — | — | inválida (correto) |
| sd-jwt sem nenhuma revelação | ✅ | ✅ | — | válida (esperado: o titular escolhe o que revela) |

### Achado 1: campos sem definição no `@context` ficam fora da assinatura (ldp_vc)

A configuração usou só o contexto `https://www.w3.org/ns/credentials/v2`. Os campos próprios (`nomeCompleto`, `curso`, `situacaoMatricula`) e o tipo `CredencialAcademicaPOC` não têm definição em nenhum contexto. O Certify assinou sem eles e o Inji Verify verificou da mesma forma, sem aviso nos dois lados. Resultado: dá para trocar o nome do aluno ou a situação da matrícula e a credencial continua "válida". Campos definidos no contexto (`validUntil`, `credentialSubject.id`) são protegidos.

Isso **não é uma limitação de JSON-LD**: o contexto VCDM 2.0 embutido no Certify não tem `@vocab`, e processadores JSON-LD descartam termos sem definição. Nem o Certify nem o Inji Verify usam o "modo seguro" (que recusaria termos desconhecidos), então o descarte é silencioso.

#### Correção testada: `@context` próprio (`verificar-contexto.mjs`)

Contexto `https://emissor.poc.test/contexts/aluno.json` (`did-host/contexts/aluno.json`, `@protected`) definindo `CredencialAcademicaCtxPOC`, `nomeCompleto`, `curso` e `situacaoMatricula`. No Certify, registrado como arquivo local (`mosip.certify.jsonld.contexts[https\://...].resource=file:...`, com `\:` escapando os dois-pontos da chave); no Inji Verify, servido por HTTPS no `did-host`. Configuração `AlunoCtxPOC`:

| Adulteração | Sem contexto próprio (`AlunoLdpPOC`) | Com contexto próprio (`AlunoCtxPOC`) |
|---|---|---|
| nenhuma | válida | válida |
| nome trocado | **válida** ❌ | inválida ✅ |
| situação da matrícula trocada | **válida** ❌ | inválida ✅ |
| curso trocado | **válida** ❌ | inválida ✅ |
| tipo trocado | **válida** ❌ | inválida ✅ |
| campo extra não definido (`bolsista`) | inválida | **válida** ⚠️ |

Com contexto próprio, todos os campos definidos ficam protegidos. Continua valendo: **um campo acrescentado que não exista no contexto é ignorado pela assinatura**, então a aplicação verificadora deve ler só os campos definidos (ou o resultado `claims` do Inji Verify), nunca o JSON bruto.

**API antiga do Inji Verify**: `POST /vc-verification` respondeu `INVALID` para **todas** as credenciais, inclusive as originais válidas. A divergência vista antes era isso: a API antiga não serve para estas credenciais (VCDM 2.0 / `eddsa-rdfc-2022`). Use `POST /v2/vc-verification`.

### Achado 2: SD-JWT não tem checagem de revogação

Coerente com o teste de revogação: a SD-JWT sai sem status, e o Inji Verify devolve `statusChecks: []` (nada a conferir). A integridade das revelações é verificada corretamente.

### Outros pontos

- A status list é uma credencial assinada pelo DID do emissor. Se o DID muda, as listas antigas continuam assinadas com o DID anterior até o próximo job reassiná-las. Enquanto isso, verificar qualquer `ldp_vc` com status dá **erro 500** no Inji Verify, em vez de responder "inválida".
- `mosip.kernel.keymanager.signature.kid.prepend=PAYLOAD_ISSUER` (sugerido na documentação de SD-JWT) quebra os tokens de acesso do próprio Certify quando ele é o servidor de autorização: a emissão passa a responder 401.
- O Inji Verify só resolve `did:web` por HTTPS com certificado confiável. Em produção é preciso um domínio público; localmente, o truststore precisa ser ajustado.

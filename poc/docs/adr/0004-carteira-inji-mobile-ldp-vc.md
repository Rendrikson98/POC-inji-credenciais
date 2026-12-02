# 0004. Carteira Inji Mobile com credenciais ldp_vc VCDM 2.0

- Status: aceita
- Data: 01/12/2026

## Contexto

Nenhum formato tem revogação e revelação seletiva juntos na Inji Web. SD-JWT é apresentável com revelação seletiva, mas não recebe status e não é revogável no Inji Certify. `ldp_vc` VCDM 2.0 revoga pela status list, mas o Mimoto não consegue apresentá-lo na Inji Web (teste de apresentação, item 7 do comparativo).

Na Inji Mobile 1.0.0-rc.1, a biblioteca `inji-openid4vp` apresentou `ldp_vc` VCDM 2.0 ao Inji Verify com resultado `SUCCESS`, e depois de revogada a credencial foi recusada com `REVOKED`. Esse teste foi feito por simulação, sem aparelho e sem APK publicado.

## Decisão

Usar a Inji Mobile como carteira, com credenciais `ldp_vc` VCDM 2.0. Não escrevemos carteira própria.

## Consequências

- **Sem revelação seletiva.** A Credencial Escolar, que era SD-JWT na POC Sunbird RC, passa a `ldp_vc`, porque SD-JWT não revoga no Inji Certify. O aluno não escolhe campos (W6).
- **Pedidos DCQL por tipo, sem `claims`.** A carteira lê o `path` a partir da raiz da credencial, e o Inji Verify a partir do `credentialSubject`. Nenhum `path` atende aos dois, então o verificador pede a credencial pelo tipo (`meta.type_values`). Como `ldp_vc` não tem revelação seletiva, nada se perde.
- **Exige `@context` próprio** em cada credencial JSON-LD. Sem ele, o Inji ignora em silêncio os campos que não define.
- **Sem carteira web própria.** A página `jornada/` não existe nesta POC.
- **Dependência do APK 1.0.0-rc.1,** que ainda não foi publicado ("Coming Soon"). Até lá, o desenvolvimento segue com o harness `sim-mobile`.
- **HTTPS público para teste em celular.** Emissor, verificador, `did:web`, `@context` e `response_uri` precisam ser públicos. Na POC, um túnel (cloudflared) resolve.

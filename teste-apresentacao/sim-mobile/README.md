# Teste: apresentação de ldp_vc VCDM 2.0 no caminho da Inji Mobile

Executado em 01/12/2026. Não havia celular nem emulador Android nesta máquina, e não há APK da Inji Mobile 1.0.0-rc.1 publicado; a página da versão na documentação diz "Coming Soon". Um teste com aparelho de verdade também exigiria um domínio HTTPS público para o emissor e o verificador.

Por isso testei a parte que decide a questão: a biblioteca de apresentação que o app usa, assinando como o app assina.

- **Biblioteca:** `inji-openid4vp` 1.0.0-rc.1, a mesma versão do `android/app/build.gradle` da Inji Mobile v1.0.0-rc.1.
- **Assinatura:** igual a `shared/openID4VP/OpenID4VPHelper.ts` do app, que assina os bytes de `dataToSign` como vieram, com a chave do titular (ES256 aqui). Ao contrário do Mimoto, o app não supõe que seja um JWS.
- **Harness:** `Apresentar.java`, rodado num container Maven na rede Docker.
- **Credencial:** `AlunoCtxPOC` (VCDM 2.0, contexto próprio, `eddsa-rdfc-2022`), emitida por `emitir.mjs` com uma chave do titular sob nosso controle.
- **Verificador:** inji-verify-service 1.0.0-rc.1. O pedido é criado com `CAMPOS=sem FORMATO=<nome> node ../pedido.mjs`.

## Resultado

| Caso | Resultado no Inji Verify |
|---|---|
| Biblioteca monta a prova VCDM 2.0 | ✅ `DataIntegrityProof` / `ecdsa-rdfc-2019`, 64 bytes para assinar (dois hashes), sem `.` |
| Apresentação válida | ✅ `SUCCESS`: assinatura da credencial, validade, revogação e prova do titular válidas; campos devolvidos |
| Assinatura do titular adulterada | ✅ `FAILED` (correto) |
| Credencial revogada e apresentada de novo | ✅ `FAILED` / `REVOKED`: assinatura e prova do titular válidas, `statusCheck` de revogação `valid:false` |
| Pedido com lista de campos (`claims`) | ❌ recusado pelo verificador (achado abaixo) |

**Conclusão:** o defeito da Inji Web é do Mimoto, não da biblioteca. No caminho da Inji Mobile, ldp_vc VCDM 2.0 é apresentável e o Inji Verify confere a revogação na hora da apresentação.

## Achado: o `path` dos campos pedidos é lido de formas diferentes

Para ldp_vc, o pedido DCQL pode listar campos (`claims`):

| Componente | Como lê o `path` | Exemplo que funciona |
|---|---|---|
| Carteira: biblioteca `inji-openid4vp` (Mimoto e app) | a partir da raiz da credencial, como na especificação | `["credentialSubject", "nomeCompleto"]` |
| Inji Verify (`DcqlValidator`) | a partir do `credentialSubject` | `["nomeCompleto"]` |

Nenhum `path` satisfaz os dois:

- **Caminho a partir da raiz:** a carteira acha a credencial, mas o verificador recusa a apresentação ("does not contain a required claim path").
- **Caminho a partir do `credentialSubject`:** a carteira responde "Required card(s) not found".

**Saída:** pedir a ldp_vc só pelo tipo (`meta.type_values`), sem `claims`. Não se perde nada, porque ldp_vc não tem divulgação seletiva e a credencial vai inteira de qualquer forma.

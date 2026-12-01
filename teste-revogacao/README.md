# Teste: revogação no Inji Certify (ldp_vc × SD-JWT)

Executado em 01/12/2026 com `injistack/inji-certify-with-plugins:1.0.0-rc.1` (repositório `inji-certify`, commit `f82cf82`, 18/11/2026).

## Como rodar

1. No `inji-certify/docker-compose/docker-compose-injistack`, com os ajustes de [config-inji-certify](../config-inji-certify/README.md) aplicados:
   ```bash
   docker network create mosip_network   # só na primeira vez
   docker compose up -d database certify certify-nginx
   ```
2. Só na primeira vez, corrija a coluna da status list (ver bug 1 abaixo):
   ```bash
   docker exec docker-compose-injistack-database-1 psql -U postgres -d inji_certify -c "ALTER TABLE certify.status_list_credential RENAME COLUMN capacity TO capacity_in_kb;"
   ```
3. `node teste.mjs` (Node 18+). O resultado fica em `resultado.json`.

O script faz o papel da carteira: cadastra duas configurações (`AlunoLdpPOC` em `ldp_vc` VCDM 2.0 e `AlunoSdJwtPOC` em `dc+sd-jwt`, ambas com `credentialStatusPurposes: ["revocation"]`), cria a oferta pre-authorized (`POST /pre-authorized-data` com os dados do aluno), troca o código por token, gera chave ES256/`did:jwk`, assina a prova e resgata a credencial. Depois revoga a `ldp_vc` (`POST /credentials/status`) e confere o bit na status list.

## Ajustes feitos no docker-compose

- Porta do Postgres `5433` → `5434` (a 5433 já estava em uso na máquina).
- Só `database`, `certify` e `certify-nginx` (sem Mimoto/Inji Web, que exigem o `oidckeystore.p12` do eSignet).
- `config/certify-csvdp-farmer.properties`: Certify como servidor de autorização (sem eSignet), plugin `PreAuthDataProviderPlugin` (dados vêm na própria oferta) e campo indexado `curso` no ledger.

## Resultado

| Verificação | ldp_vc (VCDM 2.0) | dc+sd-jwt |
|---|---|---|
| Cadastro da configuração com `credentialStatusPurposes: ["revocation"]` | aceito | **aceito sem aviso** |
| Emissão via pre-authorized code | ok (`DataIntegrityProof` / `eddsa-rdfc-2022`) | ok (ES256, `cnf` com `did:jwk`) |
| Status na credencial | `BitstringStatusListEntry` | **nenhum** (sem `status`/`status_list`) |
| Status no ledger | índice e lista registrados | **lista vazia** |
| Revogar (`POST /credentials/status`) | ok; bit = 1 na status list depois do job (até 1 min) | **impossível**: não há índice para revogar |
| Validade | `validUntil` (padrão 2 anos) | **sem `exp`** |
| Revelação seletiva | não se aplica | só com `sdClaim` (ex.: `$.nomeCompleto,$.curso`); sem ele todos os campos vão abertos |

**Conclusão:** na versão 1.0.0-rc.1, o Inji Certify revoga apenas `ldp_vc` com contexto VCDM 2.0 (o código só adiciona `credentialStatus` nesse caso: `CertifyIssuanceServiceImpl.getVerifiableCredential`). SD-JWT não é revogável. Para a Credencial Acadêmica/Escolar, as opções são: (a) usar `ldp_vc` e perder a revelação seletiva; (b) usar SD-JWT de validade curta e reemitir, sem revogação; (c) implementar status em SD-JWT (Token Status List) num plugin/fork.

## Bugs e pegadinhas encontrados

1. `certify_init.sql` do docker-compose cria `status_list_credential.capacity`, mas a imagem 1.0.0-rc.1 espera `capacity_in_kb` (migração 0.12.2→0.13.0 não aplicada no script). Sem a correção, toda emissão com revogação falha com erro 500.
2. Só existe um plugin de dados por instalação (`mosip.certify.integration.data-provider-plugin`): com o CSV ativo, a oferta pre-authorized não funciona, e vice-versa.
3. `POST /credentials/status` espera o **id** da status list em `statusListCredential` (não a URL que vai na credencial) e recusa o campo `id` da credencial (`status_id_mismatch`).
4. `ledger-search` exige `issuerId`, `credentialType` e um atributo indexado; o `issuerId` é o `did-url` global da propriedade, não o `didUrl` da configuração.
5. As URLs anunciadas usam `mosip.certify.domain.url` (`http://certify-nginx:80`), que não resolve fora do Docker; para carteira/celular é preciso um domínio público.
6. O endpoint de credencial só aceita o formato OID4VCI 1.0 (`credential_configuration_id` + `proofs`); o formato draft 13 (`format` + `proof`) é recusado.

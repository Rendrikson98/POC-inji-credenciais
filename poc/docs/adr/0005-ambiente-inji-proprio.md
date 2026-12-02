# 0005. Ambiente Inji próprio da POC

- Status: aceita
- Data: 02/12/2026

## Contexto

A POC precisa de um emissor e um verificador Inji que sirvam ao fluxo completo: credencial pre-authorized, `did:web` estável e status list para revogação. A configuração do Inji vive fora de `poc/`, no clone `inji-certify/`, e na stack de testes de avaliação (`inji-certify/docker-compose/docker-compose-injistack`). Essa stack está no modo CSV, com login simulado, e precisa continuar intacta para a avaliação.

Os testes de revogação e de verificação mostraram que a configuração padrão da tag `v1.0.0-rc.1` não serve à POC sem ajustes:
- o `certify_init.sql` cria `status_list_credential.capacity`, mas a imagem rc.1 espera `capacity_in_kb`; sem corrigir, toda emissão com revogação dá 500;
- só há um plugin de dados por instalação, e a oferta pre-authorized exige `PreAuthDataProviderPlugin`;
- as URLs publicadas precisam ser HTTPS em `emissor.poc.test`, porque o Verify e a carteira só aceitam `did:web` e `response_uri` por HTTPS com certificado confiável;
- se o DID do emissor muda, o Verify responde 500 até as status lists serem reassinadas, então a chave precisa persistir.

## Decisão

1. **Compose próprio, isolado da stack de testes.** `poc/infra/docker-compose.yml` tem `name: poc-inji`, a rede `poc-inji` e portas próprias em `127.0.0.1`: Certify 8190, Verify 8192, gateway HTTPS 8443 e banco do Inji 5436. Os serviços são `certify`, `verify`, `gateway` e `inji-db`, além do `postgres-poc` do domínio. A stack de testes não é reaproveitada, porque está presa a arquivos fora de `poc/` e a avaliação precisa dela sem alterações.

2. **Banco do Inji separado do banco do domínio.** O `inji-db` (postgres:15) é um serviço próprio, com os bancos `inji_certify` e `inji_verify`. Os scripts de `poc/infra/inji-db/` rodam só na criação do volume: `01-certify.sql` é o `certify_init.sql` da tag, com `capacity` trocado por `capacity_in_kb` e comentário no ponto da troca; `02-verify.sql` cria o banco e o esquema do Verify. Não usamos o `postgres-poc`, porque zerar os dados do domínio não pode apagar chaves e status lists do emissor.

3. **Configuração do Certify: o padrão da tag mais um perfil `poc`.** `certify-default.properties` é cópia sem alteração da tag `v1.0.0-rc.1`. `certify-poc.properties` tem só as diferenças: `PreAuthDataProviderPlugin` como plugin de dados, `did:web:emissor.poc.test`, URLs do emissor em `https://emissor.poc.test`, grant pre-authorized e Ed25519 nas status lists. O container roda com `active_profile_env=default,poc`, e o PKCS12 fica no volume `poc-certify-chaves`.

## Consequências

- **Duas stacks Java na mesma máquina.** A POC e a stack de testes podem rodar juntas, mas consomem memória. O README recomenda parar a stack de testes quando ela não estiver em uso.
- **Configuração copiada da tag.** `01-certify.sql` e `certify-default.properties` são cópias de `v1.0.0-rc.1`, e a imagem fica fixada nessa versão. Trocar a versão exige rever esses arquivos. O comentário em `01-certify.sql` registra isso.
- **A chave no `did.json` depende de configuração de credencial.** O Certify monta o `verificationMethod` a partir das configurações cadastradas. Por isso a sonda de saúde confere só o `id` do DID, e a chave passa a ser exigida no fluxo de emissão, na atividade 6.
- **Volumes de chave e de banco andam juntos.** `poc-certify-chaves` guarda o PKCS12, e `poc-inji-db` guarda os registros de chave. Zerar o ambiente exige remover os dois, e nunca `docker compose down -v`, que também apagaria o domínio.
- **Imagem do Verify.** A imagem é `injistack/inji-verify-service:1.0.0-rc.1`. A `injistackqa/` não tem essa tag.
- **Configuração de exemplo.** O `certify_init.sql` cadastra a configuração `FarmerCredential`. A atividade 6 decide removê-la ao cadastrar a Credencial Escolar.

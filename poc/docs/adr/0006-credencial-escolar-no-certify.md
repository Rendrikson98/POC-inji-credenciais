# 0006. Credencial Escolar no Certify

- Status: aceita
- Data: 02/12/2026

## Contexto

A primeira credencial do cenário é a Credencial Escolar, emitida por oferta pre-authorized no Certify da POC (ADR 0005). Os testes de avaliação mostraram quatro pontos que precisam de decisão antes da emissão:
- a configuração `CredencialEscolar` não existe no Certify depois de recriar o ambiente, e um cadastro manual é um passo que se esquece;
- campos sem definição no `@context` ficam fora da assinatura, e o Certify e o Verify os ignoram em silêncio (`teste-verificacao`, achado 1);
- o Certify 1.0.0-rc.1 não avisa quando a carteira resgata a oferta; a única marca do resgate é a entrada que ele grava no ledger;
- os endpoints administrativos do Certify (cadastro de configuração, `pre-authorized-data`, `ledger-search` e `POST credentials/status`) ficariam expostos pelo gateway, que vai para a internet na atividade 14.

## Decisão

1. **Configuração sincronizada pela api.** A definição `CredencialEscolar` fica no código da api (`adaptadores/inji-certify/configuracao-credencial-escolar.ts`). Antes da primeira oferta de cada processo, a api consulta `GET /credential-configurations/CredencialEscolar`: com 404 faz `POST`, com 200 faz `PUT`. Se a sincronização falhar, a tentativa é descartada e a próxima emissão tenta de novo.

2. **`@context` próprio, servido pelo gateway e lido do disco.** O arquivo `poc/infra/gateway/contexts/credencial-escolar.json` define o tipo `CredencialEscolar` e cada campo, inclusive os do histórico. O gateway o publica em `https://emissor.poc.test/contexts/credencial-escolar.json` para a carteira e o Verify. O Certify lê o mesmo arquivo do disco, montado como volume somente leitura, sem busca remota. Assim o que o Certify assina é o que o Verify lê.

3. **Recebimento pelo ledger, consultado sob demanda.** A api indexa o atributo `idEmissao` (e `numeroMatricula`) e chama `POST /ledger-search` quando lê uma emissão ainda ofertada. Uma entrada no ledger indica que a carteira resgatou a credencial. Não há varredura em segundo plano nesta atividade.

4. **Endpoints administrativos fechados no gateway.** O `nginx.conf` responde 403 para `credential-configurations`, `pre-authorized-data`, `ledger-search` e `POST credentials/status`. Oferta, token, nonce, credencial e status list continuam liberados para a carteira. A api usa a porta local do Certify (`CERTIFY_URL`), que não passa pelo gateway.

## Consequências

- **Recriar após atualizar.** Ao mudar o `@context`, o `certify-poc.properties` ou o `nginx.conf`, recrie só `certify` e `gateway` (`docker compose -f infra/docker-compose.yml up -d --force-recreate --no-deps certify gateway`); sem `--force-recreate` o gateway mantém o `nginx.conf` antigo. Os volumes ficam.
- **Certify confia no certificado do gateway.** Ao emitir, o Certify busca o próprio `jwks.json` por `https://emissor.poc.test`. O `entrypoint` do compose importa `infra/certs/cert.pem` no `cacerts` do Java antes de iniciar; trocar o certificado exige recriar o Certify.
- **Sincronização a cada processo.** O `PUT` roda a cada início da api e altera a configuração também para as ofertas pendentes. Aceito na POC, porque a definição só muda em desenvolvimento.
- **Recebimento só na leitura.** A situação muda quando a tela ou a api lê a emissão. A varredura periódica, para ofertas que ninguém está olhando, foi implementada na ADR 0007.
- **Oferta de 24 horas sem código.** A oferta vale 24 h e não tem `tx_code`: quem tiver o link resgata a credencial enquanto ela vale. Aceito na POC, que não tem autenticação do usuário.
- **Oferta só na memória do Certify.** O cache do Certify (`spring.cache.type=simple`) guarda oferta e código pre-authorized na memória; o padrão é 600 s e 1000 ofertas. A POC sobe para 24 h e 20000 em `certify-poc.properties`. Reiniciar o Certify perde as ofertas pendentes; o Redis do Certify (`spring.cache.type=redis`) resolveria, mas não vale outro serviço na POC.
- **Porta local aberta só para a api.** A api e os testes dependem de `CERTIFY_URL` (porta 8190). Expor esses endpoints de novo pelo gateway exige rever esta decisão.
- **Segunda credencial no mesmo molde (atividade 12).** O Certificado de Conclusão tem a configuração `CertificadoConclusao`, também sincronizada pela api (`configuracao-certificado-conclusao.ts`). O `@context` dele lista o da Credencial Escolar e um segundo arquivo, `certificado-conclusao.json`, só com os termos novos (`CertificadoConclusao`, `dataConclusao`), porque redefinir termos `@protected` em outro arquivo é erro de JSON-LD. O ledger é consultado com o tipo de cada credencial. O template não traz `validUntil`, e o Certify 1.0.0-rc.1 não põe um padrão: o certificado resgatado sai sem validade.

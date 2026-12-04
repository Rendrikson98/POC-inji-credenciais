# 0008. Verificação de apresentações da Credencial Escolar

- Status: aceita
- Data: 02/12/2026

## Contexto

O portal de serviços (`/servicos`) confere a Credencial Escolar que o aluno apresenta pela carteira, antes de liberar a biblioteca ou o transporte escolar. Até aqui a POC só emitia e revogava; sem um verificador, não dá para mostrar a outra metade do ciclo.

O Inji Verify (`poc-verify`) faz a verificação do protocolo OpenID4VP. O SDK `@injistack/react-inji-verify-sdk` (1.0.0-rc.1, a mesma versão do Verify) cria o pedido, mostra o QR e avisa quando a carteira envia a apresentação. O próprio SDK recomenda buscar o resultado no backend, em vez de confiar no navegador.

O resultado do Verify traz `allChecksSuccessful`, mas essa flag não conhece o emissor confiável, a situação da matrícula nem os campos que cada serviço pede.

## Decisão

1. **SDK na tela, decisão na api.** A tela usa `OpenID4VPVerification` com `isSameDeviceFlowEnabled={false}` (fluxo entre aparelhos) e a consulta DCQL do modelo escolhido, vinda da api. Ao receber o `transactionId` em `onVPReceived`, a tela chama `POST /servicos/apresentacoes` com `{ modelo, transactionId }`. A api busca `POST /v2/vp-results/{transactionId}` no Verify e aplica as regras do modelo, em `dominio/apresentacao.ts`.

2. **Falha fechada.** Qualquer verificação que não pôde ser feita recusa o acesso. Só sai `aceita` a apresentação sem nenhum motivo de recusa.

3. **A regra é a do modelo, não a do pedido.** A api confere o resultado contra o modelo que ela mesma define, inclusive tipo e campos. A tela não é confiável: se ela mandasse ao Verify uma consulta mais fraca, a apresentação ainda seria recusada.

4. **Proxy de mesma origem.** O Vite encaminha `/v1/verify` para `VERIFY_URL`, com `changeOrigin`. A tela e o Verify ficam na mesma origem, o cookie `transaction_id` do SDK funciona e não há CORS.

5. **Bloqueios no gateway.** No endereço público `https://emissor.poc.test/v1/verify`, o gateway responde 403 para a criação de pedidos (`/v2/vp-session-request` e `/v2/vp-request` sem id) e para a leitura de resultados (`/v2/vp-results`, `/vp-result` e `/vp-session-results`). A carteira continua lendo o pedido (`GET /v2/vp-request/{id}`) e enviando a apresentação (`direct-post`).

6. **Carteira de teste com prova `ecdsa-rdfc-2019`.** O script `npm run apresentar` monta a apresentação e a assina com a chave do titular guardada no resgate, usando `DataIntegrityProof` `ecdsa-rdfc-2019` (P-256), que o verificador do Verify aceita. Depois envia `vp_token` e `state` por `direct_post`, como a Inji Mobile faria.

Alternativas descartadas:
- **A api criar o pedido (`/v2/vp-request`) e a tela desenhar o QR com `qrcode-generator`.** Teria menos dependências, mas a atividade pede o SDK, que é a peça de verificador que o Inji oferece.
- **Confiar em `allChecksSuccessful`.** O Verify não conhece o emissor confiável, a situação da matrícula nem os campos do serviço, e não distingue "revogada" de "não foi possível consultar".

## Consequências

- **Exceção a "só a api fala com o Inji".** A tela fala com o Verify pelo SDK, através do proxy de mesma origem. A api continua sendo a única que decide. A exceção já estava prevista em `arquitetura-poc-inji.md`.
- **Tamanho do bundle.** O SDK traz MUI, pdfjs e zxing-wasm, e o bundle fica em torno de 1,8 MB. Ele é carregado com `React.lazy` só na rota `/servicos`, então não pesa nas outras telas.
- **Contexto do w3.org servido localmente.** O Verify baixa o contexto JSON-LD `https://www.w3.org/ns/credentials/v2` a cada verificação, sem cache, e a busca passou a falhar por minutos seguidos (502 "Verificador indisponível."). Desde a atividade 12, só o Verify enxerga `www.w3.org` como o gateway: os dois ficam numa rede própria (`poc-inji-w3-local`) em que o gateway tem esse alias e serve a cópia `infra/gateway/w3/credentials-v2.json` com um certificado de teste (`infra/certs/w3-local.pem`, gerado por `gerar-certificado.sh`), no qual o Verify confia. O Certify e os outros serviços continuam indo ao w3.org real. A cópia é a mesma que a carteira de teste usa; se o W3C publicar outra versão do contexto, ela precisa ser atualizada à mão.
- **Sem pedido assinado.** O `client_id` é o DID do Verify, e a carteira não consegue identificar o verificador. Aceitável na POC; o celular real fica para a atividade 14.
- **Nada é gravado.** A apresentação não gera registro de acesso nem contador.

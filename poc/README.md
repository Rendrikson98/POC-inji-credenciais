# POC Inji: gestão escolar

Monorepo da POC que reproduz o cenário de gestão escolar da POC Sunbird RC sobre o Inji (Certify, Verify e Inji Mobile). A visão geral e as decisões estão em [../arquitetura-poc-inji.md](../arquitetura-poc-inji.md); a ordem de entrega e o andamento estão em [../openspec/atividades.md](../openspec/atividades.md).

O código próprio fica em `apps/api` (Node/TypeScript) e `apps/web` (React/Vite). O Inji não é alterado, só configurado em `infra/`.

## Pré-requisitos

- Node 22 (versão em `.nvmrc`; `engines` exige `>=22`)
- Docker, para a stack de `infra/` (Postgres do domínio, banco do Inji, Certify, Verify e gateway)
- No Windows, o Git Bash, para rodar `infra/gerar-certificado.sh`

Portas usadas, todas em `127.0.0.1`:

| Porta | Serviço |
|---|---|
| 4000 | api |
| 5173 | tela |
| 5435 | Postgres do domínio (`postgres-poc`) |
| 5436 | banco do Inji (`inji-db`) |
| 8190 | Inji Certify (emissor) |
| 8192 | Inji Verify (verificador) |
| 8443 | gateway HTTPS de `emissor.poc.test` |

## Como subir

Na pasta `poc/`, nesta ordem:

```bash
npm install
cp .env.exemplo .env
bash infra/gerar-certificado.sh
docker compose -f infra/docker-compose.yml up -d
npm run migrar -w @poc/api
npm run dev -w @poc/api     # terminal 1
npm run dev -w @poc/web     # terminal 2
```

No PowerShell, o `cp` vira `Copy-Item .env.exemplo .env`.

- `gerar-certificado.sh` cria `infra/certs/` (ignorado pelo git) com dois certificados de teste: `cert.pem`/`key.pem`, de `emissor.poc.test`, e `w3-local.pem`/`w3-local-key.pem`, de `www.w3.org`, que só o Verify usa para ler a cópia local do contexto VCDM 2.0 ([ADR 0008](docs/adr/0008-verificacao-de-apresentacoes.md)). Certificado que já existe não é gerado de novo. Usa a imagem `alpine/openssl` pelo Docker, então não precisa de `openssl` no host. Rode antes do compose, porque o compose monta esses arquivos.
- `docker compose -f infra/docker-compose.yml up -d` sobe tudo: `postgres-poc`, `inji-db`, `certify`, `verify` e `gateway`.
- O Certify leva 1–3 minutos para subir. Até terminar, aparece como "indisponível" no portal, e isso é esperado.
- `CERTIFY_URL` (padrão `http://localhost:8190/v1/certify`) e `VERIFY_URL` (padrão `http://localhost:8192/v1/verify`) vêm do `.env.exemplo`. A api usa as duas nas sondas de saúde.
- `VARREDURA_RECEBIMENTO_MS` (padrão 30000; 0 desliga): de quanto em quanto tempo a api consulta o ledger do Certify para as ofertas pendentes e atualiza as que foram recebidas ou expiraram. Cada rodada começa depois da anterior terminar.
- Depois de atualizar a configuração do Inji (por exemplo, o `@context` ou o `nginx.conf`), recrie só o Certify e o gateway, sem apagar volumes: `docker compose -f infra/docker-compose.yml up -d --force-recreate --no-deps certify gateway` (o `--force-recreate` faz o gateway reler o `nginx.conf`). O Certify importa o certificado de `infra/certs/` ao iniciar, então ele também precisa ser recriado depois de gerar um certificado novo.

Depois abra http://localhost:5173.

> Memória: a stack de testes de avaliação (`inji-certify/docker-compose/docker-compose-injistack`, a partir de `poc/`: `../inji-certify/docker-compose/docker-compose-injistack`) ocupa bastante memória. Quando não estiver em uso, pare-a com `docker compose -f ../inji-certify/docker-compose/docker-compose-injistack/docker-compose.yaml stop`. As duas podem rodar juntas, mas é melhor parar a de testes quando não for usada.

## Hub de dados

Com a api e a tela no ar, abra http://localhost:5173/hub-dados (ou entre pelo portal, pela área Hub).

- **Aba Planilhas:** escolha o **Tipo da planilha** (Matrícula, Frequência, Notas ou Concluintes). A tela mostra as colunas esperadas do tipo escolhido.
- **Reenviar não duplica:** enviando o mesmo arquivo de novo, as 550 linhas aparecem como **atualizadas**, e o número de alunos e matrículas não muda.
- **Zerar dados:** apaga alunos, matrículas, frequências, notas, conclusões, envios, o registro local das credenciais emitidas e os lotes de emissão, e mantém o catálogo e as chaves de emissão automática. Pede confirmação e é recusado enquanto houver lote de emissão na fila ou em andamento. Zerar não apaga o que está no Certify nem na carteira: as credenciais já emitidas continuam lá.
- **Aba Catálogo:** lista UFs, municípios, escolas e turmas. Dá para filtrar por UF (por exemplo, PE).

### Roteiro das seis planilhas

Num banco zerado, envie os arquivos de `poc/exemplos/` nesta ordem, escolhendo o tipo de cada um. Nenhuma linha é rejeitada.

| Arquivo | Tipo | Aceitas | Novos | Atualizados |
|---|---|---|---|---|
| `01-matriculas.csv` | Matrícula | 550 | 550 | 0 |
| `02-frequencia.csv` | Frequência | 534 | 534 | 0 |
| `03-notas-parcial.csv` | Notas | 1225 | 1225 | 0 |
| `04-concluintes-2025.csv` | Concluintes | 19 | 19 | 0 |
| `05-notas-atualizacao.csv` | Notas | 190 | 142 | 48 |
| `06-concluintes-2026.csv` | Concluintes | 124 | 124 | 0 |

Ao final, ficam **143 matrículas concluídas** (19 de 2025 e 124 de 2026).

### Regras de envio

- Frequência, notas e concluintes exigem a matrícula enviada antes (mesmo CPF, escola e turma).
- O percentual de frequência precisa bater com (aulas − faltas) / aulas, com tolerância de 0,1.
- A nota vai de 0 a 10, e a disciplina precisa existir na etapa da turma.
- Nota reenviada substitui a anterior.
- Matrícula transferida ou cancelada não pode ser concluída.
- Reenviar a planilha de matrícula não desfaz conclusões.

API correspondente (a tela só consome estas rotas):

| Método e rota | Uso |
|---|---|
| `GET /catalogo` | UFs, municípios, escolas e turmas |
| `POST /planilhas` | envia uma planilha; corpo JSON `{ tipo, arquivo, conteudo }`, em que `tipo` aceita `matricula`, `frequencia`, `notas` ou `concluintes` |
| `GET /planilhas` | histórico de envios, do mais recente para o mais antigo |
| `POST /dados/zerar` | zera alunos, matrículas, frequências, notas, conclusões, envios, credenciais registradas e lotes de emissão, sem mexer no catálogo, nas chaves de emissão nem no Certify; o resumo traz `lotesEmissao`; 409 com "Há um lote de emissão em andamento." enquanto houver lote na fila ou em andamento |
| `GET /alunos` | lista paginada de alunos, em ordem de nome; parâmetros `pagina` (a partir de 1), `tamanho` (padrão 50, máximo 100), `busca` (nome sem acento ou CPF), `escola` e `situacao` (escola e situação valem para a matrícula mais recente); cada item traz `credencialEscolar`, com a situação registrada da Credencial Escolar da matrícula atual, e `credencialEscolarDesatualizada`, que diz se ela está desatualizada |
| `GET /alunos/:cpf` | detalhe do aluno, com todas as matrículas (da mais recente para a mais antiga), frequência, notas e conclusão; 400 com "CPF inválido." e 404 com "Aluno não encontrado." |
| `POST /credenciais` | emite a Credencial Escolar de uma matrícula; corpo JSON `{ "tipo": "escolar", "matricula": "<número>" }`; 201 com a emissão e a oferta (`openid-credential-offer://…`), 404 se a matrícula não existe, 409 se ela não está ativa ou já tem credencial vigente, 502 se o Certify falhar |
| `GET /credenciais/:id` | uma emissão, com a situação atualizada pelo ledger do Certify, `revogadaEm` e `motivoRevogacao`; 404 com "Emissão não encontrada." |
| `GET /alunos/:cpf/credenciais` | as emissões do aluno, com `revogadaEm` e `motivoRevogacao`; 400 com "CPF inválido." e 404 com "Aluno não encontrado." |
| `POST /credenciais/:id/revogacao` | revoga uma Credencial Escolar recebida; corpo JSON `{ "motivo": "..." }`, com até 200 caracteres; 200 com a emissão revogada, 400 se o motivo estiver vazio ou longo, 404 se a emissão não existe, 409 se ela não foi recebida ou já foi revogada, 502 se o emissor estiver indisponível (nada é gravado, e pode repetir) |
| `POST /credenciais/:id/reemissao` | reemite uma Credencial Escolar desatualizada de matrícula ativa: revoga a recebida ou substitui a oferta não resgatada, e cria nova emissão; 201 com a nova emissão, 404 com "Emissão não encontrada.", 409 com a mensagem da regra, 502 com "Emissor indisponível." |
| `GET /emissoes/elegiveis?tipo=escolar` | quantas matrículas o próximo lote incluiria; 200 com `{ tipo, total }` |
| `GET /emissoes/desatualizadas?tipo=escolar` | quantas matrículas ativas têm Credencial Escolar desatualizada; 200 com `{ total }` |
| `POST /lotes-emissao` | cria um lote com as matrículas elegíveis e o põe na fila; corpo JSON `{ "tipo": "escolar" }`; com `"reemissao": true`, o lote tem origem "Atualização" e leva as matrículas com credencial desatualizada; 202 com o lote, 409 com "Nenhuma matrícula elegível." (ou "Nenhuma credencial desatualizada." na reemissão) |
| `GET /lotes-emissao` | os 20 lotes mais recentes, com origem, situação e contagens |
| `GET /lotes-emissao/:id` | um lote com os itens não emitidos (aluno, matrícula, situação e mensagem); 404 com "Lote não encontrado." |
| `POST /lotes-emissao/:id/reprocessamento` | devolve à fila só os itens com falha; 202 com o lote, 404 se o lote não existe, 409 se ele ainda não terminou ou não tem falhas |
| `GET /chaves-emissao` | as chaves de emissão automática, por tipo |
| `PUT /chaves-emissao/:tipo` | liga ou desliga a emissão automática do tipo; corpo JSON `{ "ligada": true }` |
| `GET /servicos/modelos` | modelos do portal de serviços, cada um com os campos pedidos e a consulta DCQL; 200 com a lista |
| `POST /servicos/apresentacoes` | confere uma apresentação pelo `transactionId` do Verify, com as regras do modelo; corpo JSON `{ "modelo": "biblioteca", "transactionId": "<id>" }`; 200 com `aceita` ou `recusada`, os motivos e os campos; 404 com "Modelo não encontrado." ou "Apresentação não encontrada."; 502 com "Verificador indisponível." |

## Portal de serviços

Com a api e a tela no ar, abra http://localhost:5173/servicos (ou entre pelo portal, pela área Portal de serviços). A tela confere a Credencial Escolar que o aluno apresenta pela carteira.

- **Modelos:**
  - **Biblioteca:** nome, escola, ano letivo e situação da matrícula;
  - **Transporte escolar:** nome, data de nascimento, escola, município, turma e turno.
- **Pedido:** escolha o modelo e clique em "Gerar QR". O QR é do SDK do Inji Verify, e a carteira o lê pelo fluxo entre aparelhos.
- **Resultado:**
  - "Acesso liberado", com os campos conferidos;
  - "Acesso negado", com os motivos, por exemplo "Credencial revogada pelo emissor.", "Credencial fora da validade." ou "Matrícula não está ativa.".
- A regra fica na api, em `apps/api/src/dominio/apresentacao.ts`. Qualquer verificação que não pôde ser feita recusa o acesso. Nada é gravado.
- Os dois modelos de transferência e de comprovante de conclusão entram com as atividades 11 e 12.
- **Credenciais emitidas antes de 06/12/2026** (contexto v1) são recusadas na apresentação com "A apresentação não foi feita pelo titular da credencial.". Emita de novo para apresentar ([ADR 0010](docs/adr/0010-contexto-versionado-do-historico.md)).

### Testar sem celular

1. Emita a Credencial Escolar de uma matrícula de 2026 pela página do aluno e copie o link da oferta.
2. Em `/carteira-teste`, cole o link em "Link da oferta" e clique em "Resgatar". O resgate grava a chave e a credencial em `poc/.carteira-teste/`, fora do git.
3. Na tela `/servicos`, escolha o modelo e clique em "Gerar QR". Abaixo do QR aparecem o link `openid4vp://...` e o botão "Copiar link".
4. Na carteira de teste (em outra aba), o campo "Link do pedido" já vem preenchido; clique em "Apresentar". A tela do pedido mostra o resultado.

Pela linha de comando, `npm run resgatar -w @poc/api -- "<link da oferta>"` e `npm run apresentar -w @poc/api -- "<openid4vp://...>"` fazem o mesmo.

> **Atenção:** a oferta vale 24 horas, mas fica só na memória do Certify. Se o container do Certify reiniciar, as ofertas pendentes se perdem: emita de novo.

## Escola

Com a api e a tela no ar, abra http://localhost:5173/escola (ou entre pelo portal, pela área Escola) e escolha a escola que está operando. A tela lista as matrículas ativas dela e matricula de três formas:
- **Nova matrícula:** CPF, nome, data de nascimento, turma da escola e ano letivo. A api recusa aluno que já tem matrícula ativa no mesmo ano e indica a transferência.
- **Matrícula por transferência:** a escola pede a Credencial Escolar pela carteira e a api a confere com as regras do portal de serviços. Também exige que a matrícula de origem esteja ativa, seja de outra escola e que a escola ofereça a mesma série. A tela sugere a turma do mesmo turno.
  - Ao confirmar, a api cria a matrícula no destino e muda a origem para "transferida", e revoga no Certify a credencial da origem com o motivo "Transferência para <escola>".
  - Se o Certify falhar, a transferência fica gravada e a tela avisa que a revogação ficou pendente: revogue pelo módulo de credenciais.
  - Com a chave de emissão automática ligada, a nova matrícula entra num lote automático.
- **Matrícula com certificado:** a escola pede o Certificado de Conclusão pela carteira. A api confere a assinatura, o emissor e a revogação, e exige que a matrícula do certificado esteja concluída, que haja série seguinte (o 9º ano do Ensino Fundamental vai para a 1ª série do Ensino Médio; a 3ª série do Ensino Médio não tem seguinte), que a escola a ofereça e que o aluno não tenha matrícula ativa no ano seguinte.
  - A tela mostra a série concluída, o ano letivo da nova matrícula (o do certificado + 1) e sugere a turma do mesmo turno.
  - Ao confirmar, a api cria a matrícula ativa. A matrícula concluída e o certificado não mudam.
  - O roteiro sem celular é o de [Transferir sem celular](#transferir-sem-celular), com o certificado resgatado e o botão "Matrícula com certificado".

### Transferir sem celular

1. Emita e resgate a Credencial Escolar de um aluno, como em [Testar sem celular](#testar-sem-celular).
2. Na tela `/escola`, escolha outra escola que ofereça a série do aluno, clique em "Matrícula por transferência" e em "Gerar QR".
3. Nas requisições de rede do navegador, abra a resposta de `POST /v1/verify/v2/vp-session-request` e copie o `requestId`. Monte o link:

   ```
   openid4vp://?client_id=did%3Aweb%3Aemissor.poc.test%3Av1%3Averify&request_uri=https%3A%2F%2Femissor.poc.test%2Fv1%2Fverify%2Fv2%2Fvp-request%2F<requestId>
   ```

4. Apresente com `npm run apresentar -w @poc/api -- "<link>"`. A tela mostra a conferência; confirme a turma.
5. Apresentar a mesma credencial de novo mostra "Transferência recusada": a credencial foi revogada e a origem não está mais ativa.

## Módulo de credenciais

Com a api e a tela no ar, abra http://localhost:5173/modulo-credenciais (ou entre pelo portal, pela área Módulo de credenciais). A tela tem duas abas: Alunos e Emissões.

- **Lista vazia até o envio das planilhas:** com o banco zerado, a aba mostra "Nenhum aluno encontrado." e indica o Hub de dados. Envie as planilhas pelo Hub antes de usar a aba.
- **Busca:** por nome, sem acento e sem diferença entre maiúsculas e minúsculas, ou por CPF, com ou sem pontuação.
- **Filtros:** escola (do catálogo) e situação. Os dois valem para a matrícula mais recente de cada aluno.
- **Paginação:** 50 alunos por página, com o total de alunos encontrados. Mudar a busca ou um filtro volta à página 1.
- **Endereço:** página, busca e filtros ficam na URL. Recarregar a tela ou voltar do detalhe mantém a mesma lista.
- **Detalhe:** clique no nome do aluno para abrir `/modulo-credenciais/alunos/:cpf`. Ele mostra os dados do aluno e uma seção por matrícula, com frequência, notas por disciplina e data de conclusão, quando houver. Dados ainda não recebidos aparecem como "Ainda não recebida(s)".

### Emitir a Credencial Escolar

- Na página do aluno, cada matrícula ativa sem credencial vigente mostra o botão "Emitir Credencial Escolar".
- Ao emitir, abre o painel de compartilhar, com o QR da oferta, o link (botão "Copiar link") e a validade da oferta, que é de 24 horas.
- A situação é atualizada a cada 5 segundos até aparecer "Recebida pela carteira", com a data.
- A seção "Credenciais" da página do aluno lista as emissões, com tipo, matrícula, situação, emitida em e recebida em.

### Emitir o Certificado de Conclusão

- Na página do aluno, a matrícula concluída, com data de conclusão (planilha de concluintes) e sem certificado vigente, mostra o botão "Emitir Certificado de Conclusão". A oferta abre no mesmo painel da Credencial Escolar.
- O certificado não tem validade (`validUntil`): registra o que foi concluído.
- **Revogação automática:** ao emitir o certificado, a api revoga a Credencial Escolar recebida da mesma matrícula com o motivo "Certificado de Conclusão emitido". Ofertas escolares dela ainda não resgatadas ficam "Substituída". Credenciais de outras matrículas não mudam.
- Se o Certify falhar nessa revogação, o certificado continua emitido e a tela avisa: revogue a Credencial Escolar pelo botão "Revogar".
- O Certify só assina quando a carteira resgata. Até lá, o registro do certificado é a emissão gravada na api, com os dados certificados.

### PDF e validação pública do certificado

- **PDF:** na seção "Credenciais", certificado "Aguardando a carteira" ou "Recebida" mostra "Ver PDF" e "Baixar PDF" (`GET /api/credenciais/:id/pdf`, `?download=1` baixa como `certificado-<matrícula>.pdf`). É um A4 paisagem com os dados, o histórico e um QR para a página de validação. Certificado revogado ou substituído não tem PDF.
- **Página de validação:** http://localhost:5173/validar, pública, sem login.
  - **Pelo QR (`/validar/<id>`):** confere o registro da api e a lista de status do Certify. Não confere assinatura (a api não guarda a credencial assinada).
  - **Pelo arquivo:** envie o JSON da credencial; a api manda ao Inji Verify, que confere assinatura, emissor e revogação.
  - Resultados: "Certificado válido", "Certificado revogado", "Certificado não encontrado" (id que não existe), "Certificado não reconhecido" (arquivo adulterado ou de outro emissor), ambos sem dados, e "Não foi possível confirmar a situação do certificado." (Certify ou Verify fora do ar). Os dados mostrados são só os públicos, com o CPF mascarado (`***.001.553-**`).
- **`URL_VALIDACAO`** (`.env`, padrão `http://localhost:5173/validar`) é o endereço impresso no QR.
- **Exportar a credencial da carteira de teste:** `npm run exportar -w @poc/api [arquivo]` grava `<arquivo>.credencial.json` só com a credencial, sem a chave privada (sem argumento, usa o arquivo mais recente de `.carteira-teste/`). Esse é o arquivo a enviar na página.

A decisão está no [ADR 0009](docs/adr/0009-pdf-e-validacao-publica.md).

### Revogar a Credencial Escolar

- Na página do aluno, uma credencial com situação "Recebida" mostra o botão "Revogar".
- Ao clicar, informe o motivo (até 200 caracteres) e confirme.
- A situação passa para "Revogada", com a data e o motivo. A matrícula ativa pode receber uma nova Credencial Escolar.
- Não é possível desfazer a revogação pela tela.
- Só credencial recebida pela carteira pode ser revogada. Oferta não resgatada não tem o que revogar.

O Certify grava as revogações na lista de status publicada só em um job agendado. Na POC, `infra/certify/certify-poc.properties` roda esse job a cada 10 segundos (o padrão é 1 minuto). Assim, a carteira e o Verify veem a revogação em até cerca de 10 segundos.

Depois de mudar esse arquivo, recrie só o Certify, nunca com `down -v`:

```bash
docker compose -f infra/docker-compose.yml up -d --force-recreate --no-deps certify
```

### Reemitir a Credencial Escolar desatualizada

- **Marcação:** ao aceitar uma planilha de frequência ou de notas, a api marca como **Desatualizada** as Credenciais Escolares vigentes cujo histórico (notas e frequência) mudou. O selo aparece na página do aluno e na coluna Credencial da aba Alunos. Com os exemplos, `05-notas-atualizacao.csv` marca as credenciais de 68 alunos.
- **Reemitir:** na página do aluno, o botão "Reemitir" (com confirmação) faz a nova emissão com os dados atuais:
  - credencial **recebida** pela carteira: é revogada no Certify com o motivo "Reemitida com dados atualizados.", e uma nova oferta é criada;
  - oferta **ainda não resgatada**: a antiga fica "Substituída", e uma nova oferta é criada.
- **Oferta substituída resgatada:** se a carteira ainda resgatar a oferta antiga, a varredura do recebimento a revoga sozinha, com o motivo "Substituída por emissão com dados atualizados.".
- A reemissão é decisão da secretaria: a emissão automática não reemite quando chegam notas.

### Emissões em lote

Na aba Emissões do módulo de credenciais:

- **Emissão automática da Credencial Escolar:** a chave fica na própria aba. Quando ligada, cada planilha de matrícula aceita cria um lote "Automática" com as matrículas elegíveis. Só a planilha de matrícula dispara o lote. Zerar os dados não mexe na chave.
- **Emitir em lote (N):** cria um lote com as matrículas ativas sem Credencial Escolar vigente. N é a quantidade delas. Com N igual a 0, o botão fica desabilitado.
- **Andamento:** cada lote mostra a situação (na fila, em andamento ou concluído), a barra de progresso e as contagens de emitidas, ignoradas e falhas. Enquanto houver lote na fila ou em andamento, a lista se atualiza sozinha.
- **Falhas e ignoradas:** em um lote com itens não emitidos, "Ver detalhes" mostra cada aluno, com a matrícula, a situação e a mensagem. Ignorada quer dizer que a regra recusou a emissão, por exemplo porque a matrícula deixou de ser ativa. Falha quer dizer que o emissor não respondeu ou houve erro inesperado.
- **Reprocessar falhas:** com o lote concluído e com falhas, o botão devolve só essas falhas à fila.
- **Emitir certificados em lote (N):** cria um lote com as matrículas concluídas sem certificado vigente, com a mesma revogação automática por aluno. Uma revogação pendente não vira falha do item. Com `06-concluintes-2026.csv`, N é 124. A chave automática e a reemissão valem só para a Credencial Escolar.
- **Atualizar em lote (N):** aparece quando há credenciais desatualizadas. Cria um lote de origem "Atualização" com as matrículas delas, e as falhas são reprocessadas como nos outros lotes.
- O lote não envia nada aos alunos. Cada oferta continua sendo compartilhada pela página do aluno, como na emissão individual.

### Simular a carteira

Sem celular, a carteira de teste resgata a oferta como a Inji Mobile faria, pela porta local do Certify (8190): pela página `/carteira-teste` ou por `npm run resgatar -w @poc/api -- "<link da oferta>"`. O celular real fica para a atividade 14, que exige domínio HTTPS público.

**Carteira de teste na api:** com `CARTEIRA_TESTE=1`, a api registra `GET /carteira-teste/credenciais`, `GET /carteira-teste/credenciais/:id` (só a credencial, sem a chave), `POST /carteira-teste/resgates` (`{ oferta }`) e `POST /carteira-teste/apresentacoes` (`{ pedido, credencial? }`; sem credencial, usa a mais recente do tipo pedido). Erros: 400 para link inválido, 409 com "A credencial escolhida não atende ao pedido." ou "Nenhuma credencial guardada atende ao pedido.", 502 com a mensagem do Certify ou do Verify. Desligada, as rotas não existem (404). São só para o ambiente local: guardam e usam chaves privadas.

Depois do resgate, a situação na tela passa para "Recebida pela carteira".

## CPFs do roteiro

Os 14 alunos do roteiro da POC Sunbird RC tinham CPFs sem dígitos verificadores válidos. Na planilha de exemplo, cada um foi trocado por um CPF válido. Os nomes não mudaram.

| Antigo | Novo | Aluno |
|---|---|---|
| 11122233301 | 11122230109 | Ana Clara Ribeiro |
| 11122233302 | 11122230290 | Bruno Henrique Santos |
| 11122233303 | 11122230370 | Carla Beatriz Lima |
| 11122233304 | 11122230451 | Diego Alves Pereira |
| 11122233305 | 11122230532 | Elisa Moura Cardoso |
| 11122233306 | 11122230613 | Felipe Augusto Rocha |
| 11122233307 | 11122230702 | Gabriela Nunes Teixeira |
| 11122233308 | 11122230885 | Heitor Martins Costa |
| 11122233309 | 11122230966 | Isabela Ferreira Gomes |
| 11122233310 | 11122231008 | João Pedro Barbosa |
| 11122233311 | 11122231180 | Karina Silveira Duarte |
| 11122233312 | 11122231261 | Lucas Araújo Freitas |
| 11122233313 | 11122231342 | Mateus Oliveira Prado |
| 11122233314 | 11122231423 | Natália Cristina Vieira |

Se a planilha de exemplo for usada no roteiro antigo, os CPFs antigos não existem mais no CSV.

## Como verificar

Lint, testes e build de todos os workspaces:

```bash
npm run verificar
```

Testes de integração da api. Eles exigem o Postgres no ar:

```bash
POC_TESTE_INTEGRACAO=1 npm run test -w @poc/api
```

No PowerShell: `$env:POC_TESTE_INTEGRACAO = '1'; npm run test -w @poc/api`.

O único teste de integração (`apps/api/src/adaptadores/postgres/sonda-postgres.integracao.test.ts`) lê a variável `DATABASE_URL`. Se ela não estiver definida, usa `postgres://poc:poc@localhost:5435/gestao_escolar`, que é o mesmo valor do `.env.exemplo`. O Vitest não carrega o `.env` sozinho, então, para outra URL, exporte `DATABASE_URL` no shell. Sem `POC_TESTE_INTEGRACAO=1`, o teste é pulado.

> **Aviso:** os testes de integração zeram o banco da POC (alunos, matrículas, frequências, notas, conclusões e envios). Depois de rodá-los, reenvie as planilhas de `poc/exemplos/` pelo Hub de dados, na ordem do roteiro.

Verificação manual do emissor, pelo gateway HTTPS:

```bash
curl -sk --resolve emissor.poc.test:8443:127.0.0.1 https://emissor.poc.test:8443/.well-known/did.json
```

`-k` aceita o certificado de teste, e `--resolve` faz o nome apontar para `127.0.0.1` sem editar o arquivo `hosts`. A resposta deve ter `id` igual a `did:web:emissor.poc.test`. A chave (`verificationMethod`) só aparece depois que houver configuração de credencial cadastrada (atividade 6).

## Testes de carga

Os testes de carga ficam em [testes-carga/](testes-carga/README.md). Eles usam o k6 e repetem os cenários, as taxas e os limites da POC Sunbird RC, para comparar as duas plataformas:
- resgate;
- lote de certificados;
- verificação no portal de serviços;
- validação pública e PDF;
- leituras durante um lote;
- dois cenários mistos.

Exigem a POC no ar e o k6 instalado.

```bash
cd testes-carga
node seed/seed.mjs --alunos 5000 --concluintes 5000 && npx tsx seed/carteiras-g3.ts
bash executar.sh g1 carga
```

> **Aviso:** o seed zera o banco da POC e desliga a emissão automática.

As decisões estão em `testes-carga/DECISOES.md` e os números, ao lado dos da POC Sunbird, em `testes-carga/RESULTADOS.md`.

## Zerar o ambiente Inji

Use estes comandos para recriar só os serviços do Inji e seus dados. **Não use `docker compose down -v`:** ele apagaria também o volume `postgres-poc-dados`, que é o domínio da POC.

```bash
docker compose -f infra/docker-compose.yml rm -sf certify verify gateway inji-db
docker volume rm poc-inji-db poc-certify-chaves
docker compose -f infra/docker-compose.yml up -d
```

Atenção:
- Isso gera uma **nova chave do emissor**. O `did:web` continua o mesmo, mas credenciais emitidas antes deixam de verificar.
- Os dois volumes, `poc-certify-chaves` (chave do Certify) e `poc-inji-db` (registros de chave e banco do Verify), só devem ser removidos **juntos**. Remover um só deixa o emissor inconsistente.

## Estrutura

```
poc/
├── apps/
│   ├── api/src/
│   │   ├── dominio/       entidades e regras puras, sem I/O
│   │   ├── aplicacao/     casos de uso
│   │   ├── portas/        interfaces (contratos)
│   │   ├── adaptadores/   postgres/ e http/ (Fastify); inji-certify/ e inji-verify/ estão previstos
│   │   └── main.ts        composição: liga portas a adaptadores
│   └── web/src/
│       ├── features/      uma pasta por tela (hoje: portal/)
│       ├── componentes/   componentes visuais reutilizáveis
│       └── api/           cliente HTTP da api (único lugar com fetch)
├── packages/contratos/    esquemas zod e tipos compartilhados por api e web
├── infra/                 docker-compose.yml e configuração do Inji
├── testes-carga/          testes de carga k6 (fora dos workspaces npm)
└── docs/adr/              decisões de arquitetura
```

### Regras de camada

O ESLint (`eslint.config.js`, rodado por `npm run lint`) impede estas dependências com `no-restricted-imports`:

| Onde | Pode depender de | Não pode depender de |
|---|---|---|
| `api/src/dominio/` | nada fora dele | aplicacao, portas, adaptadores, fastify, kysely, pg |
| `api/src/aplicacao/` | dominio, portas | adaptadores, fastify, kysely, pg |
| `api/src/portas/` | só contratos | aplicacao, adaptadores |
| `web/src/features/x/` | api/, componentes/ | outra feature (`features/y`, `../y`) |

Na web, `fetch` também é proibido fora de `src/api/` (e dos testes).

## Decisões

Cada decisão está em um ADR, em `docs/adr/`:

- [0001: Cenário de gestão escolar](docs/adr/0001-cenario-gestao-escolar.md)
- [0002: Backend em Node + TypeScript](docs/adr/0002-backend-node-typescript.md)
- [0003: Telas em React com TypeScript (Vite)](docs/adr/0003-telas-react-typescript.md)
- [0004: Carteira Inji Mobile com credenciais ldp_vc VCDM 2.0](docs/adr/0004-carteira-inji-mobile-ldp-vc.md)
- [0005: Ambiente Inji próprio da POC](docs/adr/0005-ambiente-inji-proprio.md)
- [0008: Verificação de apresentações](docs/adr/0008-verificacao-de-apresentacoes.md)
- [0009: PDF e validação pública do Certificado de Conclusão](docs/adr/0009-pdf-e-validacao-publica.md)
- [0010: Contexto versionado do histórico](docs/adr/0010-contexto-versionado-do-historico.md)

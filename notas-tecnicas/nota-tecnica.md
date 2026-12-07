# Nota técnica: resultados dos testes de carga e da avaliação de métricas e conformidade da POC Inji

**Data:** 06/12/2026
**Objeto:** POC de credenciais verificáveis escolares (Credencial Escolar e Certificado de Conclusão) construída sobre o Inji Certify e o Inji Verify `1.0.0-rc.1`
**Referência de comparação:** POC Sunbird RC, avaliada com os mesmos métodos, scripts adaptados e a mesma máquina
**Resumo:** [nota técnica resumida](nota-tecnica-resumida.md)

## 1. Objetivo

Medir o comportamento da POC Inji sob carga e avaliar a qualidade do código e a conformidade das credenciais com os padrões abertos. Os mesmos testes já tinham sido feitos na POC Sunbird RC. Duas baterias foram executadas:

1. **Testes de carga** com k6 (`poc/testes-carga/`, change OpenSpec `testes-carga`).
2. **Avaliação de métricas e conformidade** (`avaliacao/`, change `avaliacao-metricas-conformidade`):
   - métricas do repositório (SLOC e complexidade ciclomática);
   - verificador externo independente;
   - carteira de terceiros (walt.id);
   - verificação com o emissor parado.

**Premissa da segunda bateria:** o código do Inji não foi alterado. Na POC Sunbird, a avaliação corrigiu o backend. Aqui, cada desvio do Inji é registrado como resultado, e os ajustes foram só de configuração, com aval.

## 2. Ambiente

| Item | Valor |
|---|---|
| Máquina | notebook Windows 11 Pro, 8 núcleos lógicos, 16 GB (a mesma da POC Sunbird) |
| Contêineres | Certify, Verify, gateway nginx (`emissor.poc.test`, HTTPS), Postgres do Inji e Postgres da POC, em Docker 29.9.3 |
| api da POC | Node v22.23.5, porta 4000 |
| Ferramentas | k6 v2.4.0, cloc 2.12, lizard 1.26.1 |
| Versões do Inji | `inji-certify` `v1.0.0-rc.1` (`f82cf825`), `inji-verify` `v1.0.0-rc.1` (`9ae20515`) |
| Formato das credenciais | `ldp_vc` VCDM 2.0, prova `DataIntegrityProof` `eddsa-rdfc-2022`, emissor `did:web:emissor.poc.test`, revogação por Bitstring Status List |

Nenhum componente teve ajuste de desempenho. Os números servem para comparar as POCs e achar gargalos, não para dimensionar produção.

## 3. Testes de carga

### 3.1 Método

O k6 usou chegada por taxa (requisições por segundo fixas), com os perfis `carga`, `pico`, `estresse` e `soak`. Cenários:

| Cenário | Fluxo |
|---|---|
| G1 | resgate da Credencial Escolar pela carteira (OID4VCI pre-authorized, pelo gateway) |
| G2 | lote de emissão de certificados |
| G3 | pedido do portal de serviços, apresentação OID4VP e conclusão na api |
| G4 | validação por id, validação pelo arquivo (passa pelo Verify) e PDF |
| G5 | operadores navegando durante o lote |
| M1, M2 | cargas mistas, incluindo um soak de 30 min |

Bases: 5.000 + 5.000 alunos (bloco A) e 20.000 + 20.000 (bloco D). Detalhes em `poc/testes-carga/RESULTADOS.md` e `DECISOES.md`.

### 3.2 Resultados principais

| Cenário / perfil | Inji p95 | Inji sucesso | Sunbird p95 | Sunbird sucesso |
|---|---:|---:|---:|---:|
| G1 resgate / carga (4,3/s) | 148 ms | 100% | 328 ms | 100% |
| G3 verificação / carga (5/s) | 315 ms | 100% | 31 ms | 100% |
| G2 lote de 5.000 | 38,0 s | 100% | 689,3 s | 100% |
| G4 validação por id / carga | 35 ms | 100% | 156 ms | 100% |
| G4 PDF / carga | 33 ms | 100% | 479 ms | 100% |
| G4 / estresse (20 val/s + 10 PDF/s) | val 70; arquivo 584; PDF 60 ms | 100% | val 22.691; PDF 19.915 ms | 95% / 97% |
| G3 / estresse (até 50/s) | 38.313 ms | 94,89% | 32 ms | 100% |
| G5 leituras durante lote de 5.000 | 177 ms | 100% | 60.000 ms | 0,24% |
| G1 / pico, base de 20.000 (13/s) | 254 ms | 99,95% | 3.595 ms | 100% |
| G3 / pico, base de 20.000 (15/s) | 5.953 ms ✗ | 100% | 28 ms | 100% |
| G2 lote de 20.000 | 168,6 s | 100% | não terminou em 60 min | — |
| G5 / pico, base de 20.000 (30/s) | 6.278 ms ✗ | 11,86% | — | 0% |
| M2 soak, 30 min | sem deriva (1,07x e 1,06x) | 100% | sem deriva | 100% |

**Uso de recursos.** Certify de ~800 MB a 1,4 GB; Verify de 1,4 GB a 3,3 GB, sem liberar a memória depois dos picos. O gateway não passou de 63% de CPU. Na POC Sunbird, nenhum container passou de ~390 MB.

### 3.3 Leitura

- **Emissão em massa** é o ponto forte: 7.887 certificados/min, contra 435 na POC Sunbird. Os 730 mil alunos seriam emitidos em ~1,5 h, contra ~28 h.
- **A verificação é o gargalo.** A canonicalização JSON-LD do `ldp_vc` no Verify (Java) custa ~10x a verificação do SD-JWT da POC Sunbird. O Verify satura perto de 14 apresentações/s.
- **O resgate escala**, mas expôs o defeito de concorrência da Seção 5 (A1).
- **O pool de conexões da api** com o banco se esgota com leituras a 30/s sobre 40.000 alunos, e o lote em andamento para sem aviso (A6).

## 4. Avaliação de métricas e conformidade

### 4.0 Em resumo

Esta bateria responde a quatro perguntas. A tabela dá a resposta de cada uma, e as subseções explicam como se chegou a ela.

| Pergunta | Como foi testado | Resposta | Veredito |
|---|---|---|---|
| 1. Quanto código a POC precisou escrever, e quão complexo ele é? | contagem de linhas e da complexidade de cada função | 7.548 linhas, um terço a menos que na POC Sunbird; nenhuma função muito complexa; nenhuma linha do Inji alterada | **Favorável** |
| 2. Qualquer pessoa consegue conferir as credenciais sem usar o software do Inji? | um verificador próprio, escrito com outras bibliotecas, conferiu 52 credenciais | **sim**: acertou as 52, inclusive quais estavam revogadas | **Favorável, com 1 ressalva** |
| 3. Uma carteira de outro fornecedor consegue receber e apresentar as credenciais? | carteira walt.id 1.2.0, em duas versões | **não**: nenhuma das duas recebeu credencial | **Desfavorável** |
| 4. As credenciais continuam verificáveis com o emissor fora do ar? | o Certify foi desligado, e as 52 credenciais foram verificadas de novo | **só com cópia guardada** dos dados públicos do emissor; o Inji Verify recusa todas | **Parcial** |

### 4.1 Pergunta 1: tamanho e complexidade do código

**O que se mede.**
- **Linhas de código (SLOC):** linhas efetivas, sem comentários nem linhas em branco. Indica quanto código a equipe teria de manter.
- **Complexidade ciclomática (CCN):** quantos caminhos diferentes uma função pode seguir (cada `if`, laço ou condição soma um). Até 10 é considerado simples; acima de 10, difícil de testar; acima de 20, arriscado.

**Resultado.**

| Métrica | POC Inji | POC Sunbird |
|---|---:|---:|
| Linhas de código próprio da POC | 7.548 | 11.033 |
| Funções da POC com complexidade acima de 10 | 3,03% | 4,94% |
| Funções da POC com complexidade acima de 20 | **nenhuma** | 0,84% |
| Função mais complexa da POC | 17 | 81 |
| Linhas do backend reaproveitado (Inji / Sunbird) | 16.832 (Java) | 9.754 (TypeScript) |
| Funções do backend com complexidade acima de 10 | 6,44% | 4,07% |
| Arquivos de código do backend que a POC precisou alterar | **0** | 8 (+117/−20 linhas) |

**O que significa.**
- A POC Inji precisou de menos código próprio, porque a carteira e a verificação criptográfica já vêm prontas no Inji.
- O código próprio é mais simples que o da POC Sunbird: nenhuma função passa do limite de risco (20).
- O código do Inji não foi alterado. A integração foi feita só com configuração: dois scripts de banco levemente ajustados, um arquivo de propriedades e o gateway HTTPS. Isso facilita atualizar o Inji no futuro.
- O backend do Inji é maior e um pouco mais complexo que o do Sunbird, mas é mantido pelo projeto Inji, não pela equipe da POC.

### 4.2 Pergunta 2: as credenciais podem ser conferidas por terceiros?

**O que se quer saber.** Uma credencial verificável só tem valor se qualquer órgão conseguir conferi-la com ferramentas próprias, sem depender do software de quem emitiu. Foram conferidas duas coisas:
- a **assinatura**, que prova que o conteúdo não foi alterado e que foi o emissor quem emitiu;
- a **revogação**, isto é, se a credencial foi cancelada depois de emitida.

**Como.** Foi escrito um verificador independente, com bibliotecas diferentes das do Inji, e ele recebeu 52 credenciais cuja situação real era conhecida:
- 40 válidas;
- 10 revogadas;
- 2 adulteradas de propósito (uma com a assinatura alterada e outra com o nome do aluno trocado).

O resultado foi comparado com o do próprio Inji Verify.

**Resultado.**

| Situação real | Quantas | Verificador independente | Inji Verify |
|---|---:|---|---|
| Válida | 40 | aceitou as 40 | aceitou as 40 |
| Revogada | 10 | identificou as 10 | identificou as 10 |
| Adulterada | 2 | recusou as 2 | recusou as 2 |
| **Acertos** | **52** | **52 de 52** | **52 de 52** |

**O que significa.**
- A conferência por terceiros funciona, e a revogação também, sem nenhuma correção no Inji. Na POC Sunbird, a revogação só passou a ser conferível depois de três correções no backend.
- A troca do nome do aluno é detectada. Em 01/12 ela não era; a correção feita no vocabulário das credenciais da POC (o contexto JSON-LD) resolveu.
- **Ressalva:** a lista de revogação publicada pelo Certify omite uma referência técnica (o contexto da assinatura) que foi usada para assiná-la. Um verificador rigoroso recusaria essa lista. O verificador independente a aceitou nesse caso específico e registrou a ressalva. O defeito deve ser reportado ao projeto Inji.

### 4.3 Pergunta 3: funciona com carteira de outro fornecedor?

**O que se quer saber.** Se o aluno pode usar uma carteira digital que não seja a do Inji. Isso mostra se o Inji segue os protocolos abertos de forma compatível com o mercado.

**Como.** Foi usada a carteira walt.id 1.2.0 em duas versões: a atual (v2, protocolos na versão 1.0) e a antiga (v1). Cada uma tentou receber uma Credencial Escolar e depois apresentá-la ao Inji Verify.

**Resultado.**

| Carteira | Receber a credencial | Apresentar a credencial |
|---|---|---|
| walt.id v2 (atual) | **Não.** A carteira rejeita a descrição do emissor por um defeito dela mesma com o formato usado (o mesmo defeito apareceu na POC Sunbird). | **Não.** O Inji Verify entrega o pedido só em formato assinado, e a carteira pede outro formato. |
| walt.id v1 (antiga) | **Não.** Primeiro faltava um endereço que o gateway da POC não publicava; isso foi corrigido. Depois, o Certify recusou o pedido porque a carteira usa uma versão antiga do protocolo. | **Não.** Mesmo motivo da v2. |

**O que significa.**
- O Inji segue a versão 1.0 dos protocolos à risca e não aceita versões antigas.
- A carteira walt.id 1.2.0 tem defeitos próprios com esse formato de credencial.
- Na prática, hoje **a carteira validada continua sendo a do Inji**. Na POC Sunbird, a walt.id funcionou, mas só depois de seis correções no backend e com outro formato de credencial (SD-JWT).

### 4.4 Pergunta 4: a verificação funciona com o emissor fora do ar?

**O que se quer saber.** Se um diploma emitido continua verificável quando o sistema emissor está parado, por manutenção ou falha.

**Como.** As 52 credenciais foram verificadas em quatro situações: tudo no ar; Certify desligado; Certify e gateway desligados; e os dois desligados, mas com uma cópia guardada antes dos dados públicos do emissor (a chave pública, chamada documento DID, e a lista de revogação).

**Resultado** (acertos em 52):

| Situação | Verificador independente | Inji Verify |
|---|---|---|
| 1. Tudo no ar | 52 | 52 |
| 2. Certify desligado | nenhuma: não consegue obter a chave pública | recusa as 50 válidas |
| 3. Certify e gateway desligados | nenhuma | recusa as 50 válidas |
| 4. Desligados, com cópia guardada | **52** | recusa as 50 válidas (não guarda cópia) |

**O que significa.**
- A chave pública do emissor é publicada pelo próprio Certify. Basta ele parar para ninguém conseguir verificar.
- O Inji Verify age de forma segura (recusa o que não consegue conferir, nunca aceita indevidamente), mas não guarda cópia e, por isso, recusa até credenciais válidas.
- Com a cópia guardada, a verificação independe do emissor.
- **Correção simples:** publicar a chave pública como arquivo fixo, fora do Certify. Na POC Sunbird, a verificação resistia ao desligamento do serviço de credenciais.

## 5. Achados consolidados

| # | Achado | Origem | Gravidade | Situação |
|---|---|---|---|---|
| A1 | O Certify entrega a credencial de outro aluno em resgates simultâneos (0 a 5/s; 14 em ~1.200 a 20/s; 1.123 em 2.400 a 40/s) | carga | **crítica** (dados pessoais) | a reportar ao Inji; mitigar com taxa < 5/s ou conferência do CPF na carteira |
| A2 | Ofertas e códigos pre-authorized só na memória do Certify: descartados acima do limite do cache e perdidos ao reiniciar | carga | alta | limite subido para 100.000 por configuração; dimensionar para 730 mil |
| A3 | Código pre-authorized expirava em 60 s | carga | alta | corrigido por configuração |
| A4 | O Verify satura em ~14 verificações `ldp_vc`/s e usa até 3,3 GB | carga | média | escalar horizontalmente |
| A5 | Sem o Certify, nenhum verificador valida a assinatura (`did:web` servido por ele) | conformidade | média | servir o `did.json` estático, fora do Certify |
| A6 | O lote de emissão para quando o pool de conexões da api se esgota e fica "em andamento" | carga | média | ajuste na POC (pool e retomada do lote) |
| A7 | Status list publicada sem o contexto usado na assinatura | conformidade | média | a reportar ao Inji |
| A8 | O Verify não guarda DID em cache e omite a revogação quando a assinatura falha | conformidade | baixa | documentado |
| A9 | Sem interoperabilidade com a walt.id 1.2.0 em `ldp_vc` (defeitos nas duas pontas) | conformidade | baixa | documentado; o metadata do AS foi corrigido no gateway |

## 6. Recomendações

1. **Antes de qualquer piloto com alunos reais:**
   - resolver ou contornar o A1 (limitar a taxa de resgate e conferir o CPF na carteira);
   - conferir o A1 numa versão estável do Certify.
2. **Persistência das ofertas.** Planejar a emissão em partes ou um armazenamento persistente para as ofertas (A2).
3. **Verify.** Dimensionar com várias réplicas e limite de memória (A4).
4. **DID.** Publicar o documento DID fora do Certify (A5).
5. **Defeitos para o projeto Inji.** Reportar o A1 e o A7, com os passos de reprodução registrados.
6. **Carteira.** Manter a carteira Inji como caminho validado; interoperar com carteiras de terceiros exige versões delas compatíveis com `ldp_vc` em OID4VCI 1.0.

## 7. Limitações

- Tudo rodou numa única máquina local, sem ajuste de desempenho.
- Só o formato `ldp_vc` foi avaliado, com uma amostra de 50 + 2 credenciais e uma única status list.
- O A1 foi medido com a imagem `1.0.0-rc.1` e o plugin `PreAuthDataProviderPlugin`.
- O fluxo com carteira de terceiros não foi testado ponta a ponta.
- O histórico de commits não mede esforço de desenvolvimento.

## 8. Fontes

- Testes de carga: `poc/testes-carga/RESULTADOS.md`, `DECISOES.md` e `resultados/`
- Avaliação: `avaliacao/RELATORIO.md`, `DECISOES.md` (B01–B17), `repositorio/resultados/`, `conformidade/*/resultados/`
- Comparativo: `comparativo-inji-sunbird-rc.md`, itens 9 a 14
- POC Sunbird: `poc-sunbird-rc/load-tests/RESULTADOS.md` e `poc-sunbird-rc/avaliacao/RELATORIO.md`

# Nota técnica resumida: testes da POC Inji

**Data:** 06/12/2026 · **Objeto:** POC de credenciais escolares sobre o Inji (Certify e Verify `1.0.0-rc.1`) · **Comparação:** POC Sunbird RC, mesmos métodos e mesma máquina

## O que foi testado

1. **Testes de carga (k6):** resgate (G1), verificação OID4VP (G3), lote de certificados (G2), validação e PDF (G4), operadores durante o lote (G5) e cargas mistas, com bases de 5.000 e 20.000 alunos.
2. **Avaliação de métricas e conformidade:** tamanho e complexidade ciclomática do código, um verificador externo independente, interoperabilidade com a carteira walt.id e verificação com o emissor parado.

## Resultados dos testes de carga

O tempo é o p95: 95% das operações terminaram dentro dele.

| Tema | POC Inji | POC Sunbird |
|---|---|---|
| Lote de certificados | **7.887/min** (730 mil em ~1,5 h) | 435/min (~28 h) |
| Resgate da credencial, carga normal | 148 ms, 100% de sucesso | 328 ms, 100% |
| Verificação da apresentação, carga normal | 315 ms, 100% de sucesso | 31 ms, 100% |
| Limite da verificação | satura em ~14 por segundo | passou de 50 por segundo |
| Memória | Certify até 1,4 GB; Verify até 3,3 GB | até ~390 MB por container |

## Resultados da avaliação de métricas e conformidade

| Pergunta | Resposta | Veredito |
|---|---|---|
| 1. Quanto código a POC precisou escrever, e quão complexo ele é? | 7.548 linhas, contra 11.033 na POC Sunbird. Nenhuma função muito complexa (a maior tem complexidade 17, contra 81). Nenhuma linha do Inji alterada: a integração é só configuração. | **Favorável** |
| 2. Qualquer pessoa consegue conferir as credenciais sem o software do Inji? | Sim. Um verificador independente acertou as 52 credenciais de teste: 40 válidas, 10 revogadas e 2 adulteradas. Na POC Sunbird, a revogação só funcionou depois de 3 correções. Ressalva: a lista de revogação omite uma referência técnica, e um verificador rigoroso a recusaria. | **Favorável, com ressalva** |
| 3. Uma carteira de outro fornecedor (walt.id) recebe e apresenta as credenciais? | Não. Há defeitos dos dois lados: a carteira não aceita o formato usado, e o Inji não aceita a versão antiga do protocolo. Na POC Sunbird, funcionou depois de 6 correções no backend. | **Desfavorável** |
| 4. As credenciais continuam verificáveis com o emissor fora do ar? | Só com uma cópia guardada da chave pública do emissor, porque ela é publicada pelo próprio Certify. Sem a cópia, ninguém verifica, e o Inji Verify recusa até as válidas. Publicar a chave como arquivo fixo resolve. | **Parcial** |

## Achados que pedem decisão

1. **Crítico: credencial de outro aluno sob concorrência.** A 20 resgates/s, o Certify trocou 14 em ~1.200; a 40/s, 1.123 em 2.400. É vazamento de dados pessoais. Até haver correção do projeto Inji, o resgate precisa ficar abaixo de ~5/s, ou a carteira precisa conferir o CPF.
2. **Ofertas só em memória.** O Certify descarta ofertas acima do limite do cache e as perde ao reiniciar. Para 730 mil alunos, é preciso dimensionar o cache e a memória, ou emitir por partes.
3. **Capacidade do Verify.** A verificação `ldp_vc` custa ~10x a do SD-JWT e satura perto de 14/s. É preciso escalar o Verify horizontalmente para picos.
4. **Dependência do emissor.** O `did:web` é servido pelo Certify. Servir o `did.json` como arquivo estático, fora do Certify, mantém a verificação disponível com o emissor fora do ar.
5. **Status list.** A lista é publicada sem o contexto com que foi assinada, e um verificador estrito a recusaria. Isso deve ser reportado ao projeto Inji.
6. **Interoperabilidade.** Nenhuma carteira de terceiros testada completou o fluxo com `ldp_vc`. Os defeitos estão nas duas pontas, Inji e walt.id. A carteira Inji continua sendo o caminho validado.

## Conclusão

O Inji entrega emissão em massa rápida, revogação verificável por terceiros e integração sem alterar o código. Em troca, exige mais memória, tem verificação mais cara e mostrou um defeito grave de concorrência no resgate, que precisa ser resolvido antes de uso com alunos reais.

Detalhes: [nota técnica completa](nota-tecnica.md).

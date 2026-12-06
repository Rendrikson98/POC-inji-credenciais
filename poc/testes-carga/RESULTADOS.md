# Resultados dos testes de carga (k6): POC Inji × POC Sunbird RC

Consolidação das execuções válidas, com a coluna da POC Sunbird ao lado.
- **Fontes:**
  - Inji: resumos `resultados/*.txt` desta pasta;
  - Sunbird: `poc-sunbird-rc/load-tests/RESULTADOS.md`, de 26/11/2026.

  Nada foi recalculado.
- **Método:** decisões e diferenças entre as POCs em [DECISOES.md](DECISOES.md); como rodar em [README.md](README.md).

## Ambiente

- **Máquina:** a mesma das execuções da POC Sunbird, um notebook Windows 11 com 8 núcleos lógicos e 16 GB de RAM.
- **O que roda junto:**
  - o k6;
  - a api da POC Inji (Node, `tsx watch`, porta 4000);
  - os containers `poc-inji`: Certify, Verify, gateway nginx, `poc-inji-db` (Postgres do Inji) e `postgres-poc` (domínio da POC).

  Nenhum tem ajuste de desempenho. Os números servem para comparar e achar gargalos, não para dimensionar produção (D12).
- **Versões e modelo:** k6 v2.4.0; chegada por taxa (D04); limites de D08.
- **Certify:** com a correção da validade do código pre-authorized (DECISOES.md, I07). Sem ela, G1, G4 e M2 não rodam.
- **Legenda:**
  - **p95** em ms do fluxo inteiro (`fluxo_*_ms`);
  - **sucesso** = `fluxo_*_ok`; **falha HTTP** = `http_req_failed`;
  - ✓ aprovado, ✗ reprovado, "n/a" = estresse sem limite, "—" = ainda não rodado.
- **Comparação entre os fluxos das POCs:**
  - o G1 do Inji não tem a consulta por CPF nem a confirmação (I04);
  - o G3 do Inji usa ldp_vc com prova Data Integrity, e o da POC Sunbird, SD-JWT;
  - o G4 do Inji tem a validação pelo arquivo, que não existia na POC Sunbird.

## Bloco A: base com 5.000 alunos e 5.000 concluintes

Execuções de 06/12/2026: `carga` de G1, G3, G2 e G4 na rodada manual; `pico` e `estresse` no `plano.sh` (16:38–18:37). O `carga` repetido no plano deu números próximos (G1 p95 128 ms; G3 339 ms; G2 lote em 42,4 s; G4 val 44, arquivo 242, PDF 42 ms).

| Cenário / perfil | Taxa alvo | Inji: req. | Inji: p95 (ms) | Inji: sucesso / falha HTTP | Inji | Sunbird: p95 (ms) | Sunbird: sucesso | Sunbird |
|---|---|---:|---:|---|:--:|---:|---:|:--:|
| G1 resgate / carga | 4,3/s | 7.110 | 148 | 100,00% / 0,00% | ✓ | 328 | 100,00% | ✓ |
| G3 verificação / carga | 5/s | 8.246 | 315 | 100,00% / 0,00% | ✓ | 31 | 100,00% | ✓ |
| G2 lote de certificados / carga | lote de 5.000 | 38 | lote: 38,0 s | 100,00% / 0,00% | ✓ | lote: 689,3 s | 100,00% | ✓ |
| G4 validação por id / carga | 2/s | 1.950 (os 3 fluxos) | 35 | 100,00% / 0,00% | ✓ | 156 | 100% | ✓ |
| G4 validação pelo arquivo / carga | 2/s | (acima) | 228 | 100,00% | ✓ | sem par | — | — |
| G4 PDF / carga | 1/s | (acima) | 33 | 100,00% | ✓ | 479 | 100% | ✓ |
| G4 / pico | 5 val/s + 3 PDF/s | 4.446 | val 38; arquivo 254; PDF 39 | 100,00% / 0,00% | ✓ | val 149; PDF 508 | 100% | ✓ |
| G4 / estresse | até 20 val/s + 10 PDF/s | 15.400 | val 70; arquivo 584; PDF 60 | 100,00% / 0,00% | n/a | val 22.691; PDF 19.915 | 95% / 97% | n/a |
| G1 resgate / estresse | até 45/s | no bloco D (base de 20.000) | — | — | — | 40.704 | 49,93% | n/a |
| G3 verificação / estresse | até 50/s | 42.846 | 38.313 | 94,89% / 1,02% | n/a | 32 | 100,00% | n/a |

Detalhes do Inji:

- **G1 carga:**
  - 1.418 resgates (3,94/s, contando a subida);
  - fluxo com média de 101 ms, p99 de 275 ms e máximo de 532 ms;
  - os 20 resgates da amostra já constavam como recebidos na api ao fim do teste (varredura de 30 s).
- **G3 carga:**
  - 1.649 apresentações, média de 259 ms e p99 de 365 ms;
  - nenhuma recusa da prova do titular.

  O tempo é ~10x o da POC Sunbird. A diferença esperada é a verificação ldp_vc (canonização JSON-LD no Verify, em Java), contra SD-JWT na POC Sunbird.
- **G2 carga:**
  - 5.000 certificados em 38,0 s, **7.887 certificados/min** (131/s), 0 falhas;
  - extrapolação linear para 730 mil: 1,5 h com os 4 trabalhadores da api;
  - na POC Sunbird: 435 cert/min e 28 h, com 1 trabalhador e o `db.json`.
- **G4 carga:** validação pelo arquivo com média de 206 ms (passa pelo Verify); validação por id com média de 19 ms; PDF com média de 25 ms.
- **G4 estresse:** nada falhou a 20 validações/s + 10 PDF/s. A validação pelo arquivo foi a que mais cresceu (p95 de 242 para 584 ms), com o Verify em 404% de CPU e 3,1 GB.
- **G3 estresse:** o Verify saturou.
  - Vazão máxima de ~14 apresentações/s (8.569 em 10 min), com 6.430 iterações descartadas pelo k6 por falta de VU.
  - Os 435 erros são HTTP 502 "Verificador indisponível" da api, quando a chamada ao Verify passou do tempo limite.
  - Verify em 405% de CPU e 3,3 GB. Na POC Sunbird, o G3 (SD-JWT) passou os 50/s com p95 de 32 ms.
- **Seed de 5.000 + 5.000:** 56 s, incluindo a emissão das 5.000 ofertas (lote escolar em ~40 s). Mais 50 resgates para as carteiras do G3.

## Bloco B: G5 (operadores navegando durante o lote)

| Cenário / perfil | Taxa alvo | Inji | Sunbird: p95 (ms) | Sunbird: sucesso | Sunbird |
|---|---|:--:|---:|---:|:--:|
| G5 leituras / carga (`DURACAO=10m`) | 10/s durante lote de 5.000 | ✓ p95 177 ms, 100,00%; lote terminou em 52 s | 60.000 | 0,24% | ✗ |

## Bloco D: base com 20.000 alunos e 20.000 concluintes

Execuções de 06/12/2026, 19:00–20:19, depois de subir o limite de cache do Certify (achado 5). Na primeira tentativa, os três seeds de 20.000 falharam porque o Certify perdeu ofertas.

| Cenário / perfil | Taxa alvo | Inji | Sunbird: p95 (ms) | Sunbird: sucesso | Sunbird |
|---|---|:--:|---:|---:|:--:|
| G1 resgate / pico | 13/s | ✓ p95 254 ms; 99,95% (2 credenciais de outro aluno, achado 7) | 3.595 | 100,00% | ✓ |
| G3 verificação / pico | 15/s | ✗ p95 5.953 ms (limite 5 s); 100,00% de sucesso | 28 | 100,00% | ✓ |
| G2 lote de certificados / pico | lote de 20.000 | ✓ 20.000 em 168,6 s (7.119/min), 0 falhas | lote não terminou em 60 min (9.814 emitidos) | 0,00% | ✗ |
| G1 resgate / estresse (base 20.000) | até 45/s | n/a: p95 3.088 ms; só 39,40% de sucesso (achado 7) | (Sunbird rodou no bloco A) | — | — |
| G5 leituras / pico (`DURACAO=40m`) | 30/s durante lote de 20.000 | ✗ p95 6.278 ms; 11,86% de sucesso; lote parou em 715 (achado 8) | 1 (só erros instantâneos) | 0,00% | ✗ |

Detalhes do Inji:

- **G1 estresse:**
  - 13.463 resgates.
  - 346 falharam porque a carteira recebeu a credencial de outro aluno (achado 7).
  - 32 deram `invalid_nonce` ou "Cached transaction is missing" no Certify.
  - As demais falhas vieram em cascata do esgotamento do Certify (333% de CPU), com o `poc-inji-db` em 591%.
- **G3 pico:** o mesmo limite do Verify visto no G3 `estresse` do bloco A, que satura perto de 14 apresentações/s. A 15/s, o p95 passou de 5 s, mas nada falhou.
- **G2 pico:** mesma vazão do lote de 5.000 (~7.100/min), sem queda com a base maior.
- **G5 pico:**
  - Leituras a 30/s com 40.000 alunos esgotaram o pool de conexões da api com o `postgres-poc`, que chegou a 1.014% de CPU.
  - Resultado: HTTP 500 "timeout exceeded when trying to connect" em 60,7% das requisições.
  - O lote de certificados parou em 715 emitidos (8 falhas) e ficou como `em_andamento` mesmo depois do fim do teste.

## Bloco E: carga mista

| Cenário | Inji | Sunbird |
|---|:--:|---|
| M1 (Inji: G3 pico + lote de 5.000; Sunbird: U1 pico + lote) | ✓ G3 p95 1.485 ms (durante o lote 2.361; depois 814); lote em 82,0 s | ✓ U1 p95 78 ms; lote em 775,3 s |
| M2 soak (Inji: G1 + G3; Sunbird: G1 + G3 + U1), 30 min | ✓ sem deriva (G1 1,07x; G3 1,06x); 100,00% | ✓ sem deriva (G1 1,04x; G3 1,02x) |

## Recursos (pico de CPU e memória por execução)

Do `monitor-*.csv` de cada execução. CPU em % de um núcleo (100 = 1 núcleo); memória é o máximo observado.

| Execução | Certify | Verify | Postgres Inji | Postgres POC | api (Node 4000) |
|---|---|---|---|---|---|
| G1 carga | 119% / 790 MB | 0% / 566 MB | 55% / 158 MB | 15% / 73 MB | 44% / 283 MB |
| G3 carga | 98% / 796 MB | 150% / 1.414 MB | 28% / 162 MB | 12% / 71 MB | 43% / 169 MB |
| G2 carga | 135% / 804 MB | 4% / 1.421 MB | 38% / 159 MB | 118% / 97 MB | 91% / 289 MB |
| G4 carga | 102% / 807 MB | 54% / 1.392 MB | 51% / 164 MB | 20% / 83 MB | 41% / 330 MB |
| G4 pico | 150% / 858 MB | 110% / 1.579 MB | 71% / 139 MB | 40% / 84 MB | 52% / 357 MB |
| G4 estresse | 315% / 918 MB | 404% / 3.111 MB | 64% / 147 MB | 58% / 84 MB | 82% / 357 MB |
| G3 estresse | 209% / 919 MB | 405% / 3.280 MB | 186% / 198 MB | 31% / 78 MB | 39% / 325 MB |
| G5 carga | 179% / 920 MB | 21% / 3.139 MB | 38% / 199 MB | 218% / 102 MB | 74% / 380 MB |
| M1 pico | 226% / 952 MB | 379% / 3.244 MB | 207% / 217 MB | 109% / 164 MB | 62% / 495 MB |
| M2 soak | 122% / 1.000 MB | 84% / 3.238 MB | 157% / 259 MB | 32% / 150 MB | 38% / 197 MB |
| G1 pico (D) | 303% / 935 MB | 1% / 1.647 MB | 256% / 247 MB | 42% / 159 MB | 38% / 228 MB |
| G3 pico (D) | 205% / 1.029 MB | 342% / 3.069 MB | 286% / 283 MB | 20% / 139 MB | 37% / 225 MB |
| G2 pico (D) | 178% / 1.066 MB | 217% / 3.089 MB | 33% / 251 MB | 140% / 188 MB | 88% / 387 MB |
| G1 estresse (D) | 333% / 1.358 MB | 0% / 2.138 MB | 591% / 285 MB | 52% / 169 MB | 47% / 570 MB |
| G5 pico (D) | 200% / 1.441 MB | 3% / 2.139 MB | 36% / 267 MB | 1.014% / 395 MB | 68% / 214 MB |

O gateway nginx não passou de 10% de CPU nem de 47 MB em `carga`; no `estresse` chegou a 63% e 131 MB.

Na POC Sunbird, a maior memória de container foi ~390 MB. Aqui o Certify e o Verify, ambos Java, ficam em ~800 MB e ~1,4 GB já em `carga`. O Verify cresceu de 566 MB para 1,4 GB depois da primeira rodada de verificações, chegou a 3,3 GB no `estresse` e não voltou mais.

## Achados

1. **Código pre-authorized do Certify expirava em 60 s** (DECISOES.md, I07): corrigido por configuração antes das medições. Sem a correção, nenhum resgate funciona depois do primeiro minuto da emissão.
2. **Verificação ldp_vc custa ~10x a da POC Sunbird** no G3: p95 de 315 ms contra 31 ms. Está dentro do limite de 2 s em `carga`, mas o Verify satura em ~14 apresentações/s no `estresse` (p95 de 38 s e 5% de falhas), enquanto a POC Sunbird passou os 50/s. No M1, o lote de certificados ao mesmo tempo leva o p95 do G3 de 814 ms para 2,4 s.
3. **Emissão em lote ~18x mais rápida** que a da POC Sunbird: 7.887 contra 435 cert/min. Os 4 trabalhadores e o Postgres explicam parte disso, contra 1 trabalhador e o `db.json` na POC Sunbird.
4. **Memória das JVMs:** Certify de ~800 MB a 1,4 GB e Verify de 1,4 GB a 3,3 GB, contra no máximo ~390 MB por container na POC Sunbird.
5. **Certify perde ofertas acima de 20.000 no cache:**
   - As ofertas e os códigos pre-authorized ficam só na memória do Certify, nos caches `credentialOfferCache` e `preAuthCodeCache`, com limite de 20.000 entradas (`mosip.certify.cache.size` em `certify-poc.properties`).
   - Acima disso, o cache descarta entradas sem aviso, inclusive as recém-criadas. Num seed de 20.000 feito sobre as ofertas que sobraram dos seeds anteriores, 15 das 50 primeiras ofertas já devolviam `credential_offer_not_found`.
   - A api continua mostrando essas ofertas como válidas.
   - Para 730 mil alunos, o limite e a memória do Certify precisam ser revistos, ou as ofertas precisam ser emitidas por partes.
6. **Sem deriva no soak:** em 30 min de G1 + G3, o p95 do último terço ficou em 1,07x (G1) e 1,06x (G3) do primeiro.
7. **Certify entrega a credencial de outro aluno sob concorrência** (`inji-certify-with-plugins:1.0.0-rc.1`, `PreAuthDataProviderPlugin`):
   - Em resgates simultâneos, a resposta de `/issuance/credential` às vezes traz a credencial de outra oferta resgatada no mesmo instante. Vem assinada e já vinculada à chave de quem pediu.
   - Reproduzido fora do plano, sem o gateway, contando as credenciais trocadas:

     | Resgates/s | Credenciais trocadas |
     |---:|---|
     | 5 | 0 |
     | 20 | 14 em ~1.200 |
     | 40 | 1.123 em 2.400 |

     Os tokens de acesso saem certos (cada um com o `idEmissao` da sua oferta), então a troca acontece na emissão.
   - É vazamento de dados pessoais entre alunos. Sem correção no Inji, a emissão precisa ficar abaixo de ~5 resgates/s ou a carteira precisa conferir o CPF.
   - É o achado mais grave dos testes.
8. **Lote para quando o banco da api se esgota:**
   - No G5 pico, as leituras a 30/s sobre 40.000 alunos esgotaram o pool de conexões da api.
   - Os trabalhadores do lote falharam e não retomaram. O lote ficou `em_andamento` com 715 de 20.000 emitidos, sem nenhum erro visível na tela.
   - Na POC Sunbird, o G5 pico também reprovou, por outro motivo.

## A rodar

Nada. Todos os blocos (A, B, D e E) rodaram.

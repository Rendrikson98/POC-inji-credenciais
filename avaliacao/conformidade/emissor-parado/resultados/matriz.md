# Emissor parado

52 itens (50 íntegros, 10 deles revogados, e 2 adulterados). `ok` = resultado correto frente à verdade conhecida da amostra; `n/a` = revogação das adulteradas, que não conta.

| Estado | Containers | Assinatura (externa) | Revogação (externa) | Inji Verify: assinatura | Inji Verify: revogação |
|---|---|---|---|---|---|
| 1 tudo no ar | certify=running gateway=running verify=running | ok: ok 52 | ok: ok 50, n/a 2 | ok: ok 52 | ok: ok 50, n/a 2 |
| 2 certify parado | certify=exited gateway=running verify=running | indisponivel: indisponivel 52<br>_indisponivel: DID não resolvido: timeout_ | indisponivel: indisponivel 52<br>_indisponivel: sem DID não há como validar a lista_ | misto: recusou 50, ok 2<br>_recusou: ERR_SIGNATURE_VERIFICATION_FAILED Exception during Verification: Connection timeout_ | sem_status: sem_status 50, n/a 2<br>_sem_status: sem statusCheck de revocation na resposta_ |
| 3 certify + gateway parados | certify=exited gateway=exited verify=running | indisponivel: indisponivel 52<br>_indisponivel: DID não resolvido: ECONNREFUSED_ | indisponivel: indisponivel 52<br>_indisponivel: sem DID não há como validar a lista_ | misto: recusou 50, ok 2<br>_recusou: ERR_SIGNATURE_VERIFICATION_FAILED Exception during Verification: Connection timeout_ | sem_status: sem_status 50, n/a 2<br>_sem_status: sem statusCheck de revocation na resposta_ |
| 4 parados + cache | certify=exited gateway=exited verify=running | ok: ok 52 | ok: ok 50, n/a 2 | misto: recusou 50, ok 2<br>_recusou: ERR_SIGNATURE_VERIFICATION_FAILED Exception during Verification: Network request failed with error response - emissor.poc.test_ | sem_status: sem_status 50, n/a 2<br>_sem_status: sem statusCheck de revocation na resposta_ |

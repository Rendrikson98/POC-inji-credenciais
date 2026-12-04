# 0009. PDF e validação pública do Certificado de Conclusão

- Status: aceita
- Data: 03/12/2026

## Contexto

O Certificado de Conclusão precisa de um documento impresso e de uma forma de qualquer pessoa conferi-lo (requisitos D1 a D6). Na POC Sunbird RC, o emissor guardava a credencial assinada, gerava o PDF por um modelo HTML e validava por id.

No Inji, o Certify não é um registro: ele assina no resgate e entrega a credencial à carteira, sem guardá-la (só o ledger, para revogação). A api tem o registro do que foi certificado (`credencial.dados`, ADR 0006), mas não a credencial assinada. O caminho "do Inji" seria o modelo SVG na carteira e um QR com a própria credencial (PixelPass), que só a carteira consegue gerar.

## Decisão

1. **PDF desenhado pela api a partir do registro.** `GET /credenciais/:id/pdf` monta um A4 paisagem com `pdf-lib`, sem navegador headless, e desenha o QR com `qrcode-generator`. O modelo é código (`adaptadores/pdf/certificado-pdf.ts`). Só certificado vigente (ofertado no prazo ou recebido) tem PDF.

2. **Dois caminhos de validação.**
   - **Por id (o QR do PDF):** `GET /validacao/:id` confere o registro, o emissor e a revogação lida na status list publicada pelo Certify. Não confere assinatura, porque a api não tem a credencial assinada.
   - **Pelo arquivo:** `POST /validacao/arquivo` envia a credencial assinada ao Inji Verify (`v2/vc-verification`), que confere assinatura, emissor, tipo e revogação.

3. **Falha fechada e dados mínimos.** Status list ou Verify sem resposta nunca dão "válido". A resposta pública traz só nome, CPF mascarado (`***.001.553-**`), escola, série concluída, ano e data de conclusão. Arquivo não reconhecido volta sem dados, para não exibir conteúdo adulterado como confiável.

4. **Endereço do QR configurável.** `URL_VALIDACAO` (padrão `http://localhost:5173/validar`) aponta para a página pública; na atividade 14 passa a ser o endereço do túnel HTTPS.

## Consequências

- **A validação por id confia no banco da api.** Quem altera o banco altera o que a página mostra. A assinatura só é conferida pelo arquivo ou na apresentação pela carteira.
- **Revogação feita fora da api.** A status list é lida a cada validação de certificado recebido; se ela disser revogado, a página diz revogado, mesmo que o banco não saiba.
- **Sem modelo SVG na carteira.** A Inji Mobile mostra o certificado com o visual padrão; o `renderMethod` e o PDF gerado pela carteira ficam para a atividade 14.
- **Rota pública sem limite de requisições.** O id é um UUID aleatório e a resposta não tem dados sensíveis; limite e cache entram quando o gateway for para a internet.
- **Fonte padrão do PDF.** Helvetica (WinAnsi) cobre o português; caractere fora dela vira `?`.

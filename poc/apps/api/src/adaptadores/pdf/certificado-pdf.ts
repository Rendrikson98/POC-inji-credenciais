import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import qrcode from 'qrcode-generator';
import type { DadosCertificadoConclusao } from '../../dominio/certificado-conclusao.js';
import type { GeradorPdf } from '../../portas/gerador-pdf.js';

const LARGURA = 841.89; // A4 paisagem, em pontos
const ALTURA = 595.28;
const MARGEM = 40;
const AVISO_CORTE = '… (histórico completo na credencial)';

const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const cpfBr = (cpf: string) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
// A data de emissão é um instante; no documento vale o dia em Brasília, não em UTC.
const diaEmBrasilia = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const notaBr = (n: number) => n.toFixed(1).replace('.', ',');

export class GeradorPdfCertificado implements GeradorPdf {
  async gerarCertificado(
    d: DadosCertificadoConclusao,
    { urlValidacao, emitidoEm, emissor }: { urlValidacao: string; emitidoEm: Date; emissor: string },
  ): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    const pagina = pdf.addPage([LARGURA, ALTURA]);
    const normal = await pdf.embedFont(StandardFonts.Helvetica);
    const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
    // Helvetica só desenha WinAnsi: o que ficar fora vira "?" em vez de quebrar o PDF.
    const aceitos = new Set(normal.getCharacterSet());
    const limpar = (t: string) => [...t].map((c) => (aceitos.has(c.codePointAt(0)!) ? c : '?')).join('');
    const cinza = rgb(0.35, 0.35, 0.35);

    const texto = (t: string, x: number, y: number, tamanho: number, fonte: PDFFont = normal, cor = rgb(0, 0, 0)) =>
      pagina.drawText(limpar(t), { x, y, size: tamanho, font: fonte, color: cor });
    const centro = (t: string, y: number, tamanho: number, fonte: PDFFont = normal) =>
      texto(t, (LARGURA - fonte.widthOfTextAtSize(limpar(t), tamanho)) / 2, y, tamanho, fonte);
    const quebrar = (t: string, largura: number, tamanho: number): string[] => {
      const linhas: string[] = [];
      let atual = '';
      for (const palavra of limpar(t).split(' ')) {
        const tentativa = atual ? `${atual} ${palavra}` : palavra;
        if (atual && normal.widthOfTextAtSize(tentativa, tamanho) > largura) {
          linhas.push(atual);
          atual = palavra;
        } else atual = tentativa;
      }
      return atual ? [...linhas, atual] : linhas;
    };

    pagina.drawRectangle({ x: 20, y: 20, width: LARGURA - 40, height: ALTURA - 40, borderColor: rgb(0.08, 0.5, 0.25), borderWidth: 2 });
    centro('Certificado de Conclusão', ALTURA - 80, 28, negrito);
    centro('Certificamos que', ALTURA - 110, 12);
    centro(d.nomeCompleto, ALTURA - 140, 22, negrito);
    centro(`CPF ${cpfBr(d.cpf)}  ·  Nascimento ${dataBr(d.dataNascimento)}`, ALTURA - 160, 11);
    const conclusao = `concluiu o ${d.serie} do ${d.etapa}, na ${d.escola}, ${d.municipio}/${d.estado}, no ano letivo de ${d.anoLetivo}, em ${dataBr(d.dataConclusao)}.`;
    quebrar(conclusao, LARGURA - 2 * MARGEM - 40, 12).forEach((l, i) => centro(l, ALTURA - 190 - i * 16, 12));

    // Histórico: uma linha de cabeçalho por ano e as disciplinas em texto corrido.
    const largura = LARGURA - 2 * MARGEM;
    const rodape = 150; // altura reservada ao QR e aos dados do emissor
    let y = ALTURA - 250;
    texto('Histórico escolar', MARGEM, y, 12, negrito);
    y -= 18;
    let cortado = false;
    for (const h of d.historico) {
      const cab = `${h.anoLetivo} · ${h.serie} · ${h.escola}${h.frequencia === undefined ? '' : ` · Frequência ${h.frequencia}%`}`;
      const notas = quebrar(h.disciplinas.map((x) => `${x.disciplina} ${notaBr(x.nota)}`).join('; '), largura, 9);
      if (y - 12 * (1 + notas.length) < rodape) {
        cortado = true;
        break;
      }
      texto(cab, MARGEM, y, 10, negrito);
      y -= 12;
      for (const l of notas) {
        texto(l, MARGEM, y, 9, normal, cinza);
        y -= 12;
      }
      y -= 4;
    }
    if (cortado) texto(AVISO_CORTE, MARGEM, y, 9, normal, cinza);
    if (d.historico.length === 0) texto('Nenhuma nota registrada.', MARGEM, y, 9, normal, cinza);

    texto(`Emitido por ${emissor}`, MARGEM, 90, 10);
    texto(`Data de emissão: ${diaEmBrasilia(emitidoEm)}`, MARGEM, 76, 10);
    texto(`Identificador: ${d.idEmissao}`, MARGEM, 62, 10);
    texto('Confira este certificado em:', LARGURA - MARGEM - 200, 100, 9, normal, cinza);
    texto(urlValidacao, LARGURA - MARGEM - normal.widthOfTextAtSize(limpar(urlValidacao), 7), 36, 7, normal, cinza);
    desenharQr(pagina, urlValidacao, LARGURA - MARGEM - 75, 46, 75);
    return pdf.save();
  }
}

/** Quadrados pretos, sem imagem; `lado` inclui a zona de silêncio de 2 módulos. */
function desenharQr(pagina: PDFPage, conteudo: string, x: number, y: number, lado: number): void {
  const qr = qrcode(0, 'M');
  qr.addData(conteudo);
  qr.make();
  const n = qr.getModuleCount();
  const modulo = lado / (n + 4);
  for (let l = 0; l < n; l++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(l, c)) {
        pagina.drawRectangle({ x: x + (c + 2) * modulo, y: y + lado - (l + 3) * modulo, width: modulo, height: modulo, color: rgb(0, 0, 0) });
      }
}

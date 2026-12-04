import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import type { DadosCertificadoConclusao } from '../../dominio/certificado-conclusao.js';
import { GeradorPdfCertificado } from './certificado-pdf.js';

const URL_VALIDACAO = 'http://localhost:5173/validar/11111111-1111-4111-8111-111111111111';
const opcoes = { urlValidacao: URL_VALIDACAO, emitidoEm: new Date('2026-12-02T12:00:00Z'), emissor: 'did:web:emissor.poc.test' };
const dados: DadosCertificadoConclusao = {
  idEmissao: '11111111-1111-4111-8111-111111111111',
  numeroMatricula: '2026-000093',
  nomeCompleto: 'Ana Conceição Souza',
  cpf: '70000155357',
  dataNascimento: '2010-03-12',
  escola: 'Escola Municipal Alagoas',
  municipio: 'Maceió',
  estado: 'AL',
  etapa: 'Ensino Fundamental',
  serie: '9º ano',
  turma: 'EF9A-M',
  turno: 'Matutino',
  anoLetivo: 2025,
  dataConclusao: '2025-12-12',
  historico: [
    { anoLetivo: 2024, etapa: 'EF', serie: '8º ano', escola: 'Escola Municipal Alagoas', frequencia: 91, disciplinas: [{ disciplina: 'Português', nota: 8.5 }] },
    { anoLetivo: 2025, etapa: 'EF', serie: '9º ano', escola: 'Escola Municipal Alagoas', frequencia: 95, disciplinas: [{ disciplina: 'Matemática', nota: 7 }] },
  ],
};

async function textoDe(pdf: Uint8Array): Promise<string> {
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise;
  const partes: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const conteudo = await (await doc.getPage(n)).getTextContent();
    partes.push(conteudo.items.map((i) => ('str' in i ? i.str : '')).join(' '));
  }
  return partes.join(' ').replace(/\s+/g, ' ');
}

describe('GeradorPdfCertificado', () => {
  it('gera uma página A4 paisagem com nome, data de conclusão, histórico e endereço de validação', async () => {
    const bytes = await new GeradorPdfCertificado().gerarCertificado(dados, opcoes);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const { width, height } = pdf.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);

    const texto = await textoDe(bytes);
    for (const esperado of ['Certificado de Conclusão', 'Ana Conceição Souza', '12/12/2025', '2024', '2025', 'Português 8,5', 'Matemática 7,0', URL_VALIDACAO]) {
      expect(texto).toContain(esperado);
    }
  });

  it('caractere fora do WinAnsi não quebra o PDF', async () => {
    const bytes = await new GeradorPdfCertificado().gerarCertificado({ ...dados, nomeCompleto: 'Zoë 王 Souza' }, opcoes);
    expect(await textoDe(bytes)).toContain('Zoë ? Souza');
  });

  it('histórico longo é cortado com aviso e continua em uma página', async () => {
    const longo = Array.from({ length: 12 }, (_, i) => ({ ...dados.historico[0]!, anoLetivo: 2000 + i }));
    const bytes = await new GeradorPdfCertificado().gerarCertificado({ ...dados, historico: longo }, opcoes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect(await textoDe(bytes)).toContain('histórico completo na credencial');
  });
});

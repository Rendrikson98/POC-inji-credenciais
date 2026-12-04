import type { DadosCertificadoConclusao } from '../dominio/certificado-conclusao.js';
import { situacaoAtual } from '../dominio/credencial-escolar.js';
import type { GeradorPdf } from '../portas/gerador-pdf.js';
import type { RepositorioCredenciais } from '../portas/repositorio-credenciais.js';

export interface DepsPdf {
  repo: RepositorioCredenciais;
  gerador: GeradorPdf;
  /** Endereço da página pública, sem barra no fim; o QR leva a `<urlValidacao>/<id>`. */
  urlValidacao: string;
  emissor: string;
  agora: () => Date;
}

export type ResultadoPdf =
  | { tipo: 'ok'; pdf: Uint8Array; numeroMatricula: string }
  | { tipo: 'inexistente' }
  | { tipo: 'recusada'; mensagem: string };

export const gerarPdfCertificado =
  (deps: DepsPdf) =>
  async (id: string): Promise<ResultadoPdf> => {
    const e = await deps.repo.obter(id);
    if (!e || e.tipo !== 'certificado') return { tipo: 'inexistente' };
    const situacao = situacaoAtual(e, deps.agora());
    if (situacao !== 'ofertada' && situacao !== 'recebida') return { tipo: 'recusada', mensagem: 'Só certificado vigente tem PDF.' };
    const pdf = await deps.gerador.gerarCertificado(e.dados as DadosCertificadoConclusao, {
      urlValidacao: `${deps.urlValidacao}/${e.id}`,
      emitidoEm: e.emitidaEm,
      emissor: deps.emissor,
    });
    return { tipo: 'ok', pdf, numeroMatricula: e.numeroMatricula };
  };

import type { SituacaoEmissao } from './credencial-escolar.js';

export const TIPO_CERTIFICADO = 'CertificadoConclusao';

export interface DadosPublicos {
  nomeCompleto: string;
  cpf: string;
  escola: string;
  municipio: string;
  estado: string;
  etapa: string;
  serie: string;
  anoLetivo: number;
  dataConclusao: string;
}

/** Só os seis dígitos do meio: `700.001.553-57` vira `***.001.553-**`. */
export function mascararCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : '***.***.***-**';
}

const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Lê de `DadosCertificadoConclusao` ou de um `credentialSubject`; nada além dos campos públicos sai daqui. */
export function dadosPublicos(fonte: unknown): DadosPublicos {
  const f = (typeof fonte === 'object' && fonte !== null ? fonte : {}) as Record<string, unknown>;
  return {
    nomeCompleto: texto(f['nomeCompleto']),
    cpf: mascararCpf(texto(f['cpf'])),
    escola: texto(f['escola']),
    municipio: texto(f['municipio']),
    estado: texto(f['estado']),
    etapa: texto(f['etapa']),
    serie: texto(f['serie']),
    anoLetivo: Number(f['anoLetivo']) || 0,
    dataConclusao: texto(f['dataConclusao']),
  };
}

export type SituacaoPorRegistro = 'valido' | 'revogado' | 'nao_encontrado';

/** `expirada`, `substituida` e tipo errado são `nao_encontrado`; `revogadaNaLista` só pesa para `recebida`. */
export function situacaoPorRegistro(p: { situacao: SituacaoEmissao; revogadaNaLista: boolean }): SituacaoPorRegistro {
  if (p.situacao === 'ofertada') return 'valido';
  if (p.situacao === 'recebida') return p.revogadaNaLista ? 'revogado' : 'valido';
  if (p.situacao === 'revogada') return 'revogado';
  return 'nao_encontrado';
}

export interface ResultadoVerificacaoCredencial {
  assinaturaValida: boolean;
  validadeOk: boolean;
  revogacao: { valida: boolean; erro: boolean } | null;
}

export type SituacaoPorVerificacao = 'valido' | 'revogado' | 'nao_reconhecido' | 'indeterminado';

const idDoEmissor = (issuer: unknown): unknown =>
  typeof issuer === 'object' && issuer !== null ? (issuer as { id?: unknown }).id : issuer;

/** Falha fechada: só `valido` quando assinatura, emissor, tipo, validade e revogação conferem. */
export function situacaoPorVerificacao(p: {
  resultado: ResultadoVerificacaoCredencial;
  credencial: Record<string, unknown>;
  emissorConfiavel: string;
}): SituacaoPorVerificacao {
  const { resultado, credencial, emissorConfiavel } = p;
  const tipos = credencial['type'];
  const ehCertificado = Array.isArray(tipos) ? tipos.includes(TIPO_CERTIFICADO) : tipos === TIPO_CERTIFICADO;
  if (!resultado.assinaturaValida || idDoEmissor(credencial['issuer']) !== emissorConfiavel || !ehCertificado) {
    return 'nao_reconhecido';
  }
  if (!resultado.validadeOk) return 'nao_reconhecido';
  const r = resultado.revogacao;
  if (!r || r.erro) return 'indeterminado';
  return r.valida ? 'valido' : 'revogado';
}

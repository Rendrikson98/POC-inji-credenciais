import { gunzipSync } from 'node:zlib';
import { EmissorIndisponivel, type DadosEmissao, type EmissorCredenciais } from '../../portas/emissor-credenciais.js';
import type { Recebimento, TipoCredencial } from '../../portas/repositorio-credenciais.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';
import * as certificado from './configuracao-certificado-conclusao.js';
import * as escolar from './configuracao-credencial-escolar.js';
import { DID_EMISSOR } from './sonda-certify.js';

// O ledger guarda os tipos em ordem alfabética, separados por vírgula, e a busca compara a string exata.
const tiposNoLedger = (tipo: string) => ['VerifiableCredential', tipo].sort().join(',');
const POR_TIPO: Record<TipoCredencial, { id: string; tiposNoLedger: string; configuracao: () => object }> = {
  escolar: { id: escolar.ID_CONFIGURACAO, tiposNoLedger: tiposNoLedger(escolar.TIPO_CREDENCIAL), configuracao: escolar.configuracaoCredencialEscolar },
  certificado: {
    id: certificado.ID_CONFIGURACAO,
    tiposNoLedger: tiposNoLedger(certificado.TIPO_CREDENCIAL),
    configuracao: certificado.configuracaoCertificadoConclusao,
  },
};
// O ledger devolve só o id da status list; a URL pública é a mesma que vai no credentialStatus.
const STATUS_LIST = 'https://emissor.poc.test/v1/certify/credentials/status-list/';

// Número decimal vira xsd:double no RDF, e JS e Java escrevem formas canônicas diferentes (8.300000000000001E0 vs 8.3E0):
// a prova do titular deixa de conferir no Verify. Em texto tipado xsd:decimal (contexto v2), a forma é uma só.
type Historico = { frequencia?: number; disciplinas: { nota: number }[] }[];
export function claimsParaCertify(dados: DadosEmissao): object {
  const historico = (dados.historico as Historico).map(({ frequencia, disciplinas, ...ano }) => ({
    ...ano,
    ...(frequencia === undefined ? {} : { frequencia: frequencia.toFixed(1) }),
    disciplinas: disciplinas.map((d) => ({ ...d, nota: d.nota.toFixed(1) })),
  }));
  return { ...dados, historico };
}

interface Resposta {
  status: number;
  corpo: unknown;
}

export class EmissorCertify implements EmissorCredenciais {
  private configuracoes = new Map<TipoCredencial, Promise<void>>();

  constructor(
    private readonly urlBase: string,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  async criarOferta(tipo: TipoCredencial, dados: DadosEmissao, validadeSegundos: number): Promise<{ ofertaUri: string }> {
    await this.garantirConfiguracao(tipo);
    const { corpo } = await this.chamar('POST', '/pre-authorized-data', {
      credential_configuration_id: POR_TIPO[tipo].id,
      claims: claimsParaCertify(dados),
      expires_in: validadeSegundos,
    });
    const c = corpo as { credential_offer_uri?: unknown; response?: { credential_offer_uri?: unknown } } | null;
    const ofertaUri = c?.credential_offer_uri ?? c?.response?.credential_offer_uri;
    if (typeof ofertaUri !== 'string') throw new EmissorIndisponivel('resposta sem oferta');
    return { ofertaUri };
  }

  async buscarRecebimento(tipo: TipoCredencial, idEmissao: string): Promise<Recebimento | null> {
    const { status, corpo } = await this.chamar('POST', '/ledger-search', {
      issuerId: DID_EMISSOR,
      credentialType: POR_TIPO[tipo].tiposNoLedger,
      indexedAttributesEquals: { idEmissao },
    });
    // O Certify responde 204 (ou 404) quando não há entrada.
    if (status === 404 || corpo === null) return null;
    if (!Array.isArray(corpo)) throw new EmissorIndisponivel('resposta inesperada do ledger');
    const e = corpo[0] as Record<string, unknown> | undefined;
    if (!e) return null;
    if (typeof e.credentialId !== 'string' || typeof e.issuanceDate !== 'string') {
      throw new EmissorIndisponivel('entrada do ledger inválida');
    }
    const recebidaEm = new Date(`${e.issuanceDate}Z`);
    if (Number.isNaN(recebidaEm.getTime())) throw new EmissorIndisponivel('data do ledger inválida');
    return {
      credentialId: e.credentialId,
      recebidaEm,
      statusListUrl: typeof e.statusListCredentialUrl === 'string' ? STATUS_LIST + e.statusListCredentialUrl : null,
      statusListIndex: typeof e.statusListIndex === 'number' ? e.statusListIndex : null,
      statusPurpose: typeof e.statusPurpose === 'string' ? e.statusPurpose : null,
    };
  }

  async revogar(ref: { statusListUrl: string; statusListIndex: number; statusPurpose: string }): Promise<void> {
    // O Certify espera o id da lista, não a URL.
    await this.chamar('POST', '/credentials/status', {
      credentialStatus: {
        statusPurpose: ref.statusPurpose,
        statusListIndex: ref.statusListIndex,
        statusListCredential: ref.statusListUrl.split('/').pop(),
      },
      status: true,
    });
  }

  async estaRevogada(ref: { statusListUrl: string; statusListIndex: number }): Promise<boolean> {
    const { corpo } = await this.chamar('GET', `/credentials/status-list/${ref.statusListUrl.split('/').pop()}`);
    const lista = (corpo as { credentialSubject?: { encodedList?: unknown } } | null)?.credentialSubject?.encodedList;
    // multibase 'u' + base64url de um bitstring gzip, bit mais significativo primeiro
    if (typeof lista !== 'string' || !lista.startsWith('u')) throw new EmissorIndisponivel('status list ilegível');
    let bytes: Buffer;
    try {
      bytes = gunzipSync(Buffer.from(lista.slice(1), 'base64url'));
    } catch {
      throw new EmissorIndisponivel('status list ilegível');
    }
    const { statusListIndex: i } = ref;
    if (!Number.isInteger(i) || i < 0 || i >= bytes.length * 8) throw new EmissorIndisponivel('posição fora da status list');
    return ((bytes[i >> 3]! >> (7 - (i & 7))) & 1) === 1;
  }

  private garantirConfiguracao(tipo: TipoCredencial): Promise<void> {
    let p = this.configuracoes.get(tipo);
    if (!p) {
      p = this.sincronizar(tipo).catch((erro: unknown) => {
        this.configuracoes.delete(tipo);
        throw erro;
      });
      this.configuracoes.set(tipo, p);
    }
    return p;
  }

  private async sincronizar(tipo: TipoCredencial): Promise<void> {
    const { id, configuracao } = POR_TIPO[tipo];
    const caminho = '/credential-configurations';
    const existe = (await this.chamar('GET', `${caminho}/${id}`, undefined, [404])).status !== 404;
    await this.chamar(existe ? 'PUT' : 'POST', existe ? `${caminho}/${id}` : caminho, configuracao());
  }

  /** Só 2xx (e os `aceitos`) voltam; erro de rede, HTTP de falha e corpo com `errors` viram EmissorIndisponivel sem URL. */
  private async chamar(method: string, caminho: string, corpo?: unknown, aceitos: number[] = []): Promise<Resposta> {
    let resposta: Response;
    let texto: string;
    try {
      resposta = await this.buscar(`${this.urlBase}${caminho}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(10_000),
      });
      texto = await resposta.text();
    } catch (erro) {
      throw new EmissorIndisponivel(descreverErroRede(erro));
    }
    let json: unknown = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (aceitos.includes(resposta.status)) return { status: resposta.status, corpo: json };
    if (resposta.status === 404 && caminho === '/ledger-search') return { status: 404, corpo: null };
    if (resposta.status >= 300) throw new EmissorIndisponivel(`HTTP ${resposta.status}`);
    // O Certify devolve erros de validação com HTTP 200 e `errors` no corpo.
    const erros = (json as { errors?: unknown } | null)?.errors;
    if (Array.isArray(erros) && erros.length > 0) {
      const codigos = erros.map((e: { errorCode?: unknown }) => String(e?.errorCode ?? '?')).join(', ');
      throw new EmissorIndisponivel(`recusado pelo emissor: ${codigos}`);
    }
    return { status: resposta.status, corpo: json };
  }
}

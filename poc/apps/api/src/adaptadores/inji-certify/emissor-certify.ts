import type { DadosCredencialEscolar } from '../../dominio/credencial-escolar.js';
import { EmissorIndisponivel, type EmissorCredenciais } from '../../portas/emissor-credenciais.js';
import type { Recebimento } from '../../portas/repositorio-credenciais.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';
import {
  configuracaoCredencialEscolar,
  ID_CONFIGURACAO,
  TIPO_CREDENCIAL,
} from './configuracao-credencial-escolar.js';
import { DID_EMISSOR } from './sonda-certify.js';

// O ledger guarda os tipos em ordem alfabética, separados por vírgula, e a busca compara a string exata.
const TIPOS_NO_LEDGER = ['VerifiableCredential', TIPO_CREDENCIAL].sort().join(',');
// O ledger devolve só o id da status list; a URL pública é a mesma que vai no credentialStatus.
const STATUS_LIST = 'https://emissor.poc.test/v1/certify/credentials/status-list/';

interface Resposta {
  status: number;
  corpo: unknown;
}

export class EmissorCertify implements EmissorCredenciais {
  private configuracao: Promise<void> | null = null;

  constructor(
    private readonly urlBase: string,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  async criarOferta(dados: DadosCredencialEscolar, validadeSegundos: number): Promise<{ ofertaUri: string }> {
    await this.garantirConfiguracao();
    const { corpo } = await this.chamar('POST', '/pre-authorized-data', {
      credential_configuration_id: ID_CONFIGURACAO,
      claims: dados,
      expires_in: validadeSegundos,
    });
    const c = corpo as { credential_offer_uri?: unknown; response?: { credential_offer_uri?: unknown } } | null;
    const ofertaUri = c?.credential_offer_uri ?? c?.response?.credential_offer_uri;
    if (typeof ofertaUri !== 'string') throw new EmissorIndisponivel('resposta sem oferta');
    return { ofertaUri };
  }

  async buscarRecebimento(idEmissao: string): Promise<Recebimento | null> {
    const { status, corpo } = await this.chamar('POST', '/ledger-search', {
      issuerId: DID_EMISSOR,
      credentialType: TIPOS_NO_LEDGER,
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

  private garantirConfiguracao(): Promise<void> {
    this.configuracao ??= this.sincronizar().catch((erro: unknown) => {
      this.configuracao = null;
      throw erro;
    });
    return this.configuracao;
  }

  private async sincronizar(): Promise<void> {
    const caminho = '/credential-configurations';
    const existe = (await this.chamar('GET', `${caminho}/${ID_CONFIGURACAO}`, undefined, [404])).status !== 404;
    await this.chamar(existe ? 'PUT' : 'POST', existe ? `${caminho}/${ID_CONFIGURACAO}` : caminho, configuracaoCredencialEscolar());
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

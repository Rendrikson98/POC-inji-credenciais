import type { SondaSaude } from '../../portas/sonda-saude.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';

export const DID_EMISSOR = 'did:web:emissor.poc.test';

// A chave só aparece no did.json quando há configuração de credencial (atividade 6);
// por isso a saúde confere o DID publicado, não a presença de chave.
export class SondaCertify implements SondaSaude {
  readonly nome = 'certify';

  constructor(
    private readonly urlBase: string,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  async verificar(): Promise<void> {
    let resposta: Response;
    try {
      resposta = await this.buscar(`${this.urlBase}/.well-known/did.json`, {
        signal: AbortSignal.timeout(3000),
      });
    } catch (erro) {
      throw new Error(descreverErroRede(erro));
    }
    if (resposta.status !== 200) throw new Error(`HTTP ${resposta.status}`);
    let doc: { id?: unknown } | null;
    try {
      doc = (await resposta.json()) as typeof doc;
    } catch {
      throw new Error('DID ilegível');
    }
    if (doc?.id !== DID_EMISSOR) throw new Error('DID diferente do emissor da POC');
  }
}

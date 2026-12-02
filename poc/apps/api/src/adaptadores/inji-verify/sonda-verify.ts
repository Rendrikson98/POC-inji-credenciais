import type { SondaSaude } from '../../portas/sonda-saude.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';

export class SondaVerify implements SondaSaude {
  readonly nome = 'verify';

  constructor(
    private readonly urlBase: string,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  async verificar(): Promise<void> {
    let resposta: Response;
    try {
      resposta = await this.buscar(`${this.urlBase}/actuator/health`, {
        signal: AbortSignal.timeout(3000),
      });
    } catch (erro) {
      throw new Error(descreverErroRede(erro));
    }
    if (resposta.status !== 200) throw new Error(`HTTP ${resposta.status}`);
    let status: unknown;
    try {
      status = ((await resposta.json()) as { status?: unknown } | null)?.status;
    } catch {
      status = undefined;
    }
    if (status !== 'UP') {
      throw new Error(`status ${typeof status === 'string' ? status : 'desconhecido'}`);
    }
  }
}

import { SaudeResposta } from '@poc/contratos';

export class ApiForaDoAr extends Error {
  constructor(causa?: unknown) {
    super('api fora do ar', { cause: causa });
    this.name = 'ApiForaDoAr';
  }
}

export class RespostaInvalida extends Error {
  constructor(causa?: unknown) {
    super('resposta da api fora do contrato', { cause: causa });
    this.name = 'RespostaInvalida';
  }
}

export async function obterSaude(): Promise<SaudeResposta> {
  let resposta: Response;
  try {
    resposta = await fetch('/api/saude');
  } catch (erro) {
    throw new ApiForaDoAr(erro);
  }
  if (resposta.status !== 200) throw new ApiForaDoAr(resposta.status);
  try {
    return SaudeResposta.parse(await resposta.json());
  } catch (erro) {
    throw new RespostaInvalida(erro);
  }
}

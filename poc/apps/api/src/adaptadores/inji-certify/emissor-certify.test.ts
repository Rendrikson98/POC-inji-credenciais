import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { DadosCredencialEscolar } from '../../dominio/credencial-escolar.js';
import { EmissorIndisponivel } from '../../portas/emissor-credenciais.js';
import { configuracaoCertificadoConclusao, VC_TEMPLATE as VC_CERTIFICADO } from './configuracao-certificado-conclusao.js';
import { VC_TEMPLATE } from './configuracao-credencial-escolar.js';
import { claimsParaCertify, EmissorCertify } from './emissor-certify.js';

const base = 'http://user:senha@host:8190/v1/certify';
const OFERTA = 'openid-credential-offer://?credential_offer_uri=x';

const dados = {
  idEmissao: 'e1',
  nomeCompleto: 'Zé "Z" Silva',
  anoLetivo: 2026,
  historico: [],
} as unknown as DadosCredencialEscolar;

interface Chamada {
  method: string;
  caminho: string;
  corpo: unknown;
  init: RequestInit;
}
type Roteador = (c: Chamada) => Response | Promise<Response>;

function fake(rota: Roteador) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    const c = {
      method: init.method ?? 'GET',
      caminho: url.replace(base, ''),
      corpo: init.body ? JSON.parse(init.body as string) : undefined,
      init,
    };
    chamadas.push(c);
    return rota(c);
  }) as unknown as typeof fetch;
  return { chamadas, buscar };
}

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const naoEncontrada = () => json({ response: null, errors: [{ errorCode: 'invalid_request' }] }, 404);

function certifyOk(configExiste: boolean): Roteador {
  return (c) => {
    if (c.caminho.startsWith('/credential-configurations')) {
      if (c.method === 'GET') return configExiste ? json({ response: {}, errors: null }) : naoEncontrada();
      return json({ response: {}, errors: null });
    }
    if (c.caminho === '/pre-authorized-data') return json({ credential_offer_uri: OFERTA });
    return new Response(null, { status: 204 });
  };
}

async function detalhe(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(EmissorIndisponivel);
    return (e as Error).message;
  }
  throw new Error('deveria falhar');
}

describe('EmissorCertify.criarOferta', () => {
  it('configuração ausente (404) → POST, depois a oferta com expires_in e claims', async () => {
    const { chamadas, buscar } = fake(certifyOk(false));
    const r = await new EmissorCertify(base, buscar).criarOferta('escolar', dados, 3600);
    expect(r).toEqual({ ofertaUri: OFERTA });
    expect(chamadas.map((c) => `${c.method} ${c.caminho}`)).toEqual([
      'GET /credential-configurations/CredencialEscolar',
      'POST /credential-configurations',
      'POST /pre-authorized-data',
    ]);
    const cfg = chamadas[1]!.corpo as { credentialConfigKeyId: string; vcTemplate: string };
    expect(cfg.credentialConfigKeyId).toBe('CredencialEscolar');
    expect(Buffer.from(cfg.vcTemplate, 'base64').toString()).toBe(VC_TEMPLATE);
    expect(chamadas[2]!.corpo).toEqual({ credential_configuration_id: 'CredencialEscolar', claims: dados, expires_in: 3600 });
    expect(chamadas[2]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('configuração existente (200) → PUT; sincroniza uma vez por processo', async () => {
    const { chamadas, buscar } = fake(certifyOk(true));
    const emissor = new EmissorCertify(base, buscar);
    await emissor.criarOferta('escolar', dados, 60);
    await emissor.criarOferta('escolar', dados, 60);
    const rotas = chamadas.map((c) => `${c.method} ${c.caminho}`);
    expect(rotas.filter((r) => r.startsWith('PUT'))).toEqual(['PUT /credential-configurations/CredencialEscolar']);
    expect(rotas.filter((r) => r.startsWith('GET'))).toHaveLength(1);
    expect(rotas.filter((r) => r === 'POST /pre-authorized-data')).toHaveLength(2);
  });

  it('tenta de novo a sincronização depois de uma falha', async () => {
    let falhar = true;
    const ok = certifyOk(false);
    const { chamadas, buscar } = fake((c) => (falhar ? json({}, 500) : ok(c)));
    const emissor = new EmissorCertify(base, buscar);
    expect(await detalhe(emissor.criarOferta('escolar', dados, 60))).toBe('HTTP 500');
    falhar = false;
    await expect(emissor.criarOferta('escolar', dados, 60)).resolves.toEqual({ ofertaUri: OFERTA });
    expect(chamadas.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  it('erro de validação com HTTP 200 e `errors` no corpo falha', async () => {
    const ok = certifyOk(false);
    const { buscar } = fake((c) =>
      c.method === 'POST' && c.caminho === '/credential-configurations'
        ? json({ response: null, errors: [{ errorCode: 'invalid_scope' }] })
        : ok(c),
    );
    expect(await detalhe(new EmissorCertify(base, buscar).criarOferta('escolar', dados, 60))).toBe('recusado pelo emissor: invalid_scope');
  });

  it('oferta recusada ou sem credential_offer_uri falha', async () => {
    const ok = certifyOk(true);
    const recusa = fake((c) => (c.caminho === '/pre-authorized-data' ? json({ errors: [{ errorCode: 'x' }] }) : ok(c)));
    await detalhe(new EmissorCertify(base, recusa.buscar).criarOferta('escolar', dados, 60));
    const vazia = fake((c) => (c.caminho === '/pre-authorized-data' ? json({}) : ok(c)));
    expect(await detalhe(new EmissorCertify(base, vazia.buscar).criarOferta('escolar', dados, 60))).toBe('resposta sem oferta');
  });

  it('erro de rede não vaza URL nem credenciais', async () => {
    const buscar = (async () => {
      throw Object.assign(new TypeError('fetch failed http://user:senha@host:8190'), { cause: { code: 'ECONNREFUSED' } });
    }) as unknown as typeof fetch;
    const d = await detalhe(new EmissorCertify(base, buscar).criarOferta('escolar', dados, 60));
    expect(d).toBe('ECONNREFUSED conexão recusada');
    for (const s of ['host', 'senha', '8190']) expect(d).not.toContain(s);
  });
});

describe('EmissorCertify, certificado', () => {
  it('sincroniza a configuração do certificado, uma vez por tipo, e cria a oferta com o id dela', async () => {
    const { chamadas, buscar } = fake(certifyOk(false));
    const emissor = new EmissorCertify(base, buscar);
    await emissor.criarOferta('certificado', dados, 60);
    await emissor.criarOferta('certificado', dados, 60);
    await emissor.criarOferta('escolar', dados, 60);
    const rotas = chamadas.map((c) => `${c.method} ${c.caminho}`);
    expect(rotas.filter((r) => r.startsWith('GET'))).toEqual([
      'GET /credential-configurations/CertificadoConclusao',
      'GET /credential-configurations/CredencialEscolar',
    ]);
    const cfg = chamadas[1]!.corpo as { credentialConfigKeyId: string; vcTemplate: string; credentialTypes: string[] };
    expect(cfg.credentialConfigKeyId).toBe('CertificadoConclusao');
    expect(cfg.credentialTypes).toEqual(['VerifiableCredential', 'CertificadoConclusao']);
    expect(Buffer.from(cfg.vcTemplate, 'base64').toString()).toBe(VC_CERTIFICADO);
    expect(chamadas[2]!.corpo).toMatchObject({ credential_configuration_id: 'CertificadoConclusao' });
  });

  it('o ledger é consultado pelos tipos do certificado', async () => {
    const { chamadas, buscar } = fake(() => json([]));
    await new EmissorCertify(base, buscar).buscarRecebimento('certificado', 'e1');
    expect(chamadas[0]!.corpo).toMatchObject({ credentialType: 'CertificadoConclusao,VerifiableCredential' });
  });

  it('o template do certificado não tem validUntil e os claims declaram dataConclusao e idEmissao', () => {
    expect(VC_CERTIFICADO).not.toContain('validUntil');
    const { claims, displayOrder } = configuracaoCertificadoConclusao();
    expect(Object.keys(claims)).toEqual(expect.arrayContaining(['dataConclusao', 'idEmissao']));
    expect(displayOrder).not.toContain('idEmissao');
  });
});

describe('EmissorCertify.buscarRecebimento', () => {
  const entrada = {
    credentialId: 'c1',
    issuerId: 'did:web:emissor.poc.test',
    statusListCredentialUrl: 'abc',
    statusListIndex: 7,
    statusPurpose: 'revocation',
    issuanceDate: '2026-12-02T16:40:05',
    credentialType: 'CredencialEscolar,VerifiableCredential',
  };

  it('consulta o ledger pelo idEmissao', async () => {
    const { chamadas, buscar } = fake(() => json([entrada]));
    await new EmissorCertify(base, buscar).buscarRecebimento('escolar', 'e1');
    expect(chamadas[0]!.caminho).toBe('/ledger-search');
    expect(chamadas[0]!.corpo).toEqual({
      issuerId: 'did:web:emissor.poc.test',
      credentialType: 'CredencialEscolar,VerifiableCredential',
      indexedAttributesEquals: { idEmissao: 'e1' },
    });
  });

  it('devolve o recebimento, com a data em UTC', async () => {
    const { buscar } = fake(() => json([entrada]));
    expect(await new EmissorCertify(base, buscar).buscarRecebimento('escolar', 'e1')).toEqual({
      credentialId: 'c1',
      recebidaEm: new Date('2026-12-02T16:40:05Z'),
      statusListUrl: 'https://emissor.poc.test/v1/certify/credentials/status-list/abc',
      statusListIndex: 7,
      statusPurpose: 'revocation',
    });
  });

  it.each([
    ['204 vazio', () => new Response(null, { status: 204 })],
    ['404', naoEncontrada],
    ['[]', () => json([])],
  ])('ledger vazio (%s) → null', async (_nome, resposta) => {
    const { buscar } = fake(resposta);
    expect(await new EmissorCertify(base, buscar).buscarRecebimento('escolar', 'e1')).toBeNull();
  });

  it('erro no corpo com HTTP 200 e HTTP 500 viram EmissorIndisponivel', async () => {
    const erro = fake(() => json({ response: null, errors: [{ errorCode: 'invalid_search_criteria' }] }));
    expect(await detalhe(new EmissorCertify(base, erro.buscar).buscarRecebimento('escolar', 'e1'))).toBe(
      'recusado pelo emissor: invalid_search_criteria',
    );
    const cinco = fake(() => json({}, 500));
    expect(await detalhe(new EmissorCertify(base, cinco.buscar).buscarRecebimento('escolar', 'e1'))).toBe('HTTP 500');
  });
});

describe('EmissorCertify.revogar', () => {
  const ref = {
    statusListUrl: 'https://emissor.poc.test/v1/certify/credentials/status-list/abc',
    statusListIndex: 18926,
    statusPurpose: 'revocation',
  };

  it('envia o id da lista (não a URL) e status true', async () => {
    const { chamadas, buscar } = fake(() => json({ statusListCredentialUrl: 'abc', statusListIndex: 18926 }));
    await new EmissorCertify(base, buscar).revogar(ref);
    expect(chamadas).toHaveLength(1);
    expect(`${chamadas[0]!.method} ${chamadas[0]!.caminho}`).toBe('POST /credentials/status');
    expect(chamadas[0]!.corpo).toEqual({
      credentialStatus: { statusPurpose: 'revocation', statusListIndex: 18926, statusListCredential: 'abc' },
      status: true,
    });
  });

  it('errors no corpo com HTTP 200 e HTTP 500 viram EmissorIndisponivel sem URL', async () => {
    const erro = fake(() => json({ response: null, errors: [{ errorCode: 'status_list_not_found_for_the_given_id' }] }));
    expect(await detalhe(new EmissorCertify(base, erro.buscar).revogar(ref))).toBe(
      'recusado pelo emissor: status_list_not_found_for_the_given_id',
    );
    const cinco = fake(() => json({}, 500));
    expect(await detalhe(new EmissorCertify(base, cinco.buscar).revogar(ref))).toBe('HTTP 500');
  });

  it('erro de rede não vaza URL', async () => {
    const buscar = (async () => {
      throw Object.assign(new TypeError('fetch failed http://user:senha@host:8190'), { cause: { code: 'ECONNREFUSED' } });
    }) as unknown as typeof fetch;
    const d = await detalhe(new EmissorCertify(base, buscar).revogar(ref));
    for (const s of ['host', 'senha', '8190']) expect(d).not.toContain(s);
  });
});

describe('EmissorCertify.estaRevogada', () => {
  const ref = { statusListUrl: 'https://emissor.poc.test/v1/certify/credentials/status-list/abc', statusListIndex: 10 };
  // 16 bits, só o bit 10 ligado (byte 1, terceiro bit mais significativo)
  const lista = (bytes: number[]) => 'u' + gzipSync(Buffer.from(bytes)).toString('base64url');
  const comLista = (encodedList: unknown) => fake(() => json({ credentialSubject: { encodedList } }));

  it('lê a lista pelo id e devolve o bit', async () => {
    const f = comLista(lista([0, 0b00100000]));
    expect(await new EmissorCertify(base, f.buscar).estaRevogada(ref)).toBe(true);
    expect(`${f.chamadas[0]!.method} ${f.chamadas[0]!.caminho}`).toBe('GET /credentials/status-list/abc');
    expect(await new EmissorCertify(base, comLista(lista([0xff, 0b11011111])).buscar).estaRevogada(ref)).toBe(false);
  });

  it('formato inesperado vira EmissorIndisponivel', async () => {
    const e = (f: ReturnType<typeof fake>, r = ref) => new EmissorCertify(base, f.buscar).estaRevogada(r);
    await expect(e(comLista('z' + lista([0, 0]).slice(1)))).rejects.toBeInstanceOf(EmissorIndisponivel);
    await expect(e(comLista('u!!!nao-e-gzip'))).rejects.toBeInstanceOf(EmissorIndisponivel);
    await expect(e(comLista(undefined))).rejects.toBeInstanceOf(EmissorIndisponivel);
    await expect(e(comLista(lista([0, 0])), { ...ref, statusListIndex: 16 })).rejects.toBeInstanceOf(EmissorIndisponivel);
    await expect(e(fake(() => json({}, 500)))).rejects.toBeInstanceOf(EmissorIndisponivel);
  });
});

describe('claimsParaCertify', () => {
  it('nota e frequência viram decimal em texto; o resto e os dados de entrada não mudam', () => {
    const entrada = {
      ...dados,
      historico: [
        { anoLetivo: 2025, serie: '5º ano', disciplinas: [{ disciplina: 'Geografia', nota: 8.3 }] },
        { anoLetivo: 2026, serie: '6º ano', frequencia: 95, disciplinas: [{ disciplina: 'Arte', nota: 7 }] },
      ],
    } as unknown as DadosCredencialEscolar;
    const copia = structuredClone(entrada);
    expect(claimsParaCertify(entrada)).toEqual({
      ...dados,
      historico: [
        { anoLetivo: 2025, serie: '5º ano', disciplinas: [{ disciplina: 'Geografia', nota: '8.3' }] },
        { anoLetivo: 2026, serie: '6º ano', frequencia: '95.0', disciplinas: [{ disciplina: 'Arte', nota: '7.0' }] },
      ],
    });
    expect(entrada).toEqual(copia);
  });
});

describe('contexto das configurações', () => {
  it('escolar e certificado usam o contexto v2 (sem @list, nota e frequência decimais)', () => {
    for (const t of [VC_TEMPLATE, VC_CERTIFICADO]) {
      expect(t).toContain('https://emissor.poc.test/contexts/credencial-escolar-v2.json');
      expect(t).not.toContain('contexts/credencial-escolar.json');
    }
  });
});

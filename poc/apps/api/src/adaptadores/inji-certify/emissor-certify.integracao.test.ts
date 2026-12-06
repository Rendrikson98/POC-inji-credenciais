import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resgatarOferta } from '../carteira-teste/carteira-teste.js';
import type { DadosCertificadoConclusao } from '../../dominio/certificado-conclusao.js';
import type { DadosCredencialEscolar } from '../../dominio/credencial-escolar.js';
import { EmissorCertify } from './emissor-certify.js';

const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('EmissorCertify (integração)', () => {
  it('oferta, resgate pela carteira de teste e recebimento no ledger', async () => {
    const dados: DadosCredencialEscolar = {
      idEmissao: randomUUID(),
      numeroMatricula: `T-${Date.now()}`,
      nomeCompleto: 'José "Zé" D\'Ávila',
      cpf: '52998224725',
      dataNascimento: '2012-03-04',
      escola: 'Escola Municipal Teste',
      municipio: 'Maceió',
      estado: 'AL',
      etapa: 'Ensino Fundamental',
      serie: '6º ano',
      turma: '6A',
      turno: 'Manhã',
      anoLetivo: 2026,
      situacaoMatricula: 'ATIVA',
      validoAte: '2026-12-31T23:59:59Z',
      historicoConsolidadoEm: '2026-12-02T10:00:00Z',
      historico: [
        { anoLetivo: 2025, etapa: 'Ensino Fundamental', serie: '5º ano', escola: 'Escola Municipal Teste', frequencia: 91.5, disciplinas: [{ disciplina: 'Matemática', nota: 8.5 }] },
        { anoLetivo: 2026, etapa: 'Ensino Fundamental', serie: '6º ano', escola: 'Escola Municipal Teste', disciplinas: [{ disciplina: 'Português', nota: 7 }] },
      ],
    };
    const emissor = new EmissorCertify(certify);
    const { ofertaUri } = await emissor.criarOferta('escolar', dados, 600);
    expect(ofertaUri).toMatch(/^openid-credential-offer:\/\//);
    expect(await emissor.buscarRecebimento('escolar', dados.idEmissao)).toBeNull();

    const c = await resgatarOferta(ofertaUri, { certifyUrl: certify });
    expect(c.type).toContain('CredencialEscolar');
    expect(c.validUntil).toBe(dados.validoAte);
    const sujeito = c.credentialSubject as { nomeCompleto: string; anoLetivo: number; historico: unknown[] };
    expect(sujeito.nomeCompleto).toBe(dados.nomeCompleto);
    expect(sujeito.anoLetivo).toBe(2026);
    expect(sujeito.historico).toHaveLength(2);
    expect(c.credentialStatus).toBeTruthy();

    const r = await emissor.buscarRecebimento('escolar', dados.idEmissao);
    expect(r?.statusListIndex).toEqual(expect.any(Number));
    expect(r?.statusListUrl).toBe((c.credentialStatus as { statusListCredential: string }).statusListCredential);
  }, 60_000);

  it('certificado: oferta, resgate e recebimento no ledger, sem validUntil', async () => {
    const dados: DadosCertificadoConclusao = {
      idEmissao: randomUUID(),
      numeroMatricula: `C-${Date.now()}`,
      nomeCompleto: "José \"Zé\" D'Ávila",
      cpf: '52998224725',
      dataNascimento: '2010-03-04',
      escola: 'Escola Municipal Teste',
      municipio: 'Maceió',
      estado: 'Alagoas',
      etapa: 'Ensino Fundamental',
      serie: '9º ano',
      turma: '9º ano A (manhã)',
      turno: 'Manhã',
      anoLetivo: 2025,
      dataConclusao: '2025-12-12',
      historico: [
        { anoLetivo: 2025, etapa: 'Ensino Fundamental', serie: '9º ano', escola: 'Escola Municipal Teste', frequencia: 91.5, disciplinas: [{ disciplina: 'Matemática', nota: 8.5 }] },
      ],
    };
    const emissor = new EmissorCertify(certify);
    const { ofertaUri } = await emissor.criarOferta('certificado', dados, 600);
    expect(await emissor.buscarRecebimento('certificado', dados.idEmissao)).toBeNull();

    const c = await resgatarOferta(ofertaUri, { certifyUrl: certify });
    expect(c.type).toEqual(['VerifiableCredential', 'CertificadoConclusao']);
    expect(c).not.toHaveProperty('validUntil');
    const sujeito = c.credentialSubject as { nomeCompleto: string; dataConclusao: string; anoLetivo: number; historico: unknown[] };
    expect(sujeito).toMatchObject({ nomeCompleto: dados.nomeCompleto, dataConclusao: '2025-12-12', anoLetivo: 2025 });
    expect(sujeito.historico).toHaveLength(1);
    expect(c.credentialStatus).toBeTruthy();

    const r = await emissor.buscarRecebimento('certificado', dados.idEmissao);
    expect(r?.statusListIndex).toEqual(expect.any(Number));
    // O ledger do certificado não responde pela busca da Credencial Escolar.
    expect(await emissor.buscarRecebimento('escolar', dados.idEmissao)).toBeNull();
  }, 60_000);
});

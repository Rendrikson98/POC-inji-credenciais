import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import type { MatriculaParaEmissao } from '../../portas/repositorio-credenciais.js';
import { criarBanco } from './conexao.js';
import { RepositorioCredenciaisPostgres } from './repositorio-credenciais.js';
import { RepositorioMatriculasPostgres } from './repositorio-matriculas.js';

const url = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')(
  'RepositorioCredenciaisPostgres (integração)',
  () => {
    const bd = criarBanco(url);
    const matriculas = new RepositorioMatriculasPostgres(bd);
    const repo = new RepositorioCredenciaisPostgres(bd);
    let mat: MatriculaParaEmissao;
    let outra: MatriculaParaEmissao;

    const nova = (m: MatriculaParaEmissao, expiraEm: Date) => ({
      id: randomUUID(),
      tipo: 'escolar' as const,
      matriculaId: m.id,
      ofertaUri: 'openid-credential-offer://?credential_offer_uri=https%3A%2F%2Fx',
      expiraEm,
      dados: { idEmissao: 'x', historico: [{ anoLetivo: 2025 }] },
    });
    const em = (ms: number) => new Date(Date.now() + ms);

    beforeAll(async () => {
      await matriculas.zerar();
      const r = await importarPlanilha(matriculas, {
        tipo: 'matricula',
        arquivo: '01-matriculas.csv',
        conteudo: readFileSync(
          new URL('../../../../../exemplos/01-matriculas.csv', import.meta.url),
          'utf8',
        ),
      });
      if (!('lote' in r)) throw new Error(r.recusada);
      const { rows } = await sql<{ numero: string }>`
        select numero from matricula order by numero limit 2`.execute(bd);
      mat = (await repo.matriculaPorNumero(rows[0]!.numero))!;
      outra = (await repo.matriculaPorNumero(rows[1]!.numero))!;
    });
    afterAll(async () => {
      await matriculas.zerar();
      await bd.destroy();
    });

    it('matriculaPorNumero devolve a matrícula ou null', async () => {
      expect(mat).toMatchObject({
        cpf: expect.stringMatching(/^\d{11}$/),
        anoLetivo: expect.any(Number),
      });
      expect(await repo.matriculaPorNumero('9999-999999')).toBeNull();
    });

    it('registra e obtém com número, CPF e dados jsonb', async () => {
      const n = nova(mat, em(3_600_000));
      const e = await repo.registrar(n);
      expect(e).toMatchObject({
        id: n.id,
        tipo: 'escolar',
        matriculaId: mat.id,
        numeroMatricula: mat.numero,
        cpf: mat.cpf,
        situacao: 'ofertada',
        ofertaUri: n.ofertaUri,
        recebidaEm: null,
        revogadaEm: null,
        motivoRevogacao: null,
        credentialId: null,
        statusListUrl: null,
        statusListIndex: null,
        statusPurpose: null,
        dados: n.dados,
      });
      expect(e.expiraEm.getTime()).toBe(n.expiraEm.getTime());
      expect(await repo.obter(n.id)).toEqual(e);
      expect(await repo.obter(randomUUID())).toBeNull();
    });

    it('listarPorCpf: mais recente primeiro e só o CPF pedido', async () => {
      const a = await repo.registrar(nova(mat, em(3_600_000)));
      const b = await repo.registrar(nova(mat, em(3_600_000)));
      await repo.registrar(nova(outra, em(3_600_000)));
      const ids = (await repo.listarPorCpf(mat.cpf)).map((e) => e.id);
      expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
      expect(ids).not.toHaveLength(0);
      expect((await repo.listarPorCpf(mat.cpf)).every((e) => e.cpf === mat.cpf)).toBe(true);
      expect(await repo.listarPorCpf('00000000000')).toEqual([]);
    });

    it('vigente: ignora expirada e oferta vencida; aceita oferta no prazo e recebida', async () => {
      const [m] = [
        (
          await sql<{ numero: string }>`
        select numero from matricula order by numero offset 5 limit 1`.execute(bd)
        ).rows[0]!,
      ];
      const sozinha = (await repo.matriculaPorNumero(m.numero))!;
      const agora = new Date();
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', agora)).toBe(false);

      const vencida = await repo.registrar(nova(sozinha, em(-1000)));
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', agora)).toBe(false);

      const marcada = await repo.registrar(nova(sozinha, em(-1000)));
      await repo.marcarExpirada(marcada.id);
      expect((await repo.obter(marcada.id))!.situacao).toBe('expirada');
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', agora)).toBe(false);

      const no_prazo = await repo.registrar(nova(sozinha, em(3_600_000)));
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', agora)).toBe(true);
      // no limite exato (expira_em >= agora) ainda vale
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', no_prazo.expiraEm)).toBe(true);
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', em(7_200_000))).toBe(false);

      await repo.marcarExpirada(no_prazo.id);
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', agora)).toBe(false);

      const recebida = await repo.registrar(nova(sozinha, em(-1000)));
      await repo.marcarRecebida(recebida.id, {
        credentialId: 'urn:uuid:abc',
        recebidaEm: new Date('2026-03-01T12:00:00Z'),
        statusListUrl: 'https://emissor.poc.test/v1/certify/credentials/status-list/1',
        statusListIndex: 7,
        statusPurpose: 'revocation',
      });
      expect(await repo.vigenteDaMatricula(sozinha.id, 'escolar', em(86_400_000))).toBe(true);
      expect(vencida.situacao).toBe('ofertada');
    });

    it('marcarRecebida guarda o que o ledger devolveu, inclusive nulos', async () => {
      const e = await repo.registrar(nova(mat, em(3_600_000)));
      await repo.marcarRecebida(e.id, {
        credentialId: 'urn:uuid:def',
        recebidaEm: new Date('2026-03-01T12:00:00Z'),
        statusListUrl: null,
        statusListIndex: null,
        statusPurpose: null,
      });
      expect(await repo.obter(e.id)).toMatchObject({
        situacao: 'recebida',
        credentialId: 'urn:uuid:def',
        recebidaEm: new Date('2026-03-01T12:00:00Z'),
        statusListUrl: null,
        statusListIndex: null,
      });
    });

    it('marcarRevogada só altera recebida e a lista traz data e motivo', async () => {
      const e = await repo.registrar(nova(mat, em(3_600_000)));
      const r = { revogadaEm: new Date('2026-03-02T09:00:00Z'), motivo: 'Transferência' };
      expect(await repo.marcarRevogada(e.id, r)).toBe(false); // ofertada
      await repo.marcarRecebida(e.id, {
        credentialId: 'urn:uuid:rev', recebidaEm: new Date('2026-03-01T12:00:00Z'),
        statusListUrl: null, statusListIndex: null, statusPurpose: null,
      });
      expect(await repo.marcarRevogada(e.id, r)).toBe(true);
      expect(await repo.marcarRevogada(e.id, { ...r, motivo: 'outro' })).toBe(false); // já revogada
      expect(await repo.obter(e.id)).toMatchObject({
        situacao: 'revogada', revogadaEm: r.revogadaEm, motivoRevogacao: 'Transferência',
      });
      const exp = await repo.registrar(nova(mat, em(-1000)));
      await repo.marcarExpirada(exp.id);
      expect(await repo.marcarRevogada(exp.id, r)).toBe(false);
      expect((await repo.listarPorCpf(mat.cpf)).find((x) => x.id === e.id)).toMatchObject({
        revogadaEm: r.revogadaEm, motivoRevogacao: 'Transferência',
      });
    });

    it('zerar remove as credenciais e conta', async () => {
      const antes =
        (await repo.listarPorCpf(mat.cpf)).length + (await repo.listarPorCpf(outra.cpf)).length;
      expect(antes).toBeGreaterThan(0);
      const { rows } = await sql<{ n: number }>`select count(*)::int as n from credencial`.execute(
        bd,
      );
      const resumo = await matriculas.zerar();
      expect(resumo).toMatchObject({ credenciais: rows[0]!.n });
      const depois = await sql<{ n: number }>`select count(*)::int as n from credencial`.execute(
        bd,
      );
      expect(depois.rows[0]!.n).toBe(0);
    });
  },
);

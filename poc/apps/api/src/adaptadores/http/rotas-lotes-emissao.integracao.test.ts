import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { resgatarOferta } from '../../../scripts/carteira-teste.js';
import { emitirCredencialEscolar } from '../../aplicacao/emitir-credencial.js';
import { ProcessadorLotes } from '../../aplicacao/lotes-emissao.js';
import { varrerRecebimentos } from '../../aplicacao/varrer-recebimentos.js';
import type { EmissorCredenciais } from '../../portas/emissor-credenciais.js';
import { EmissorCertify } from '../inji-certify/emissor-certify.js';
import { criarBanco } from '../postgres/conexao.js';
import { ConsultaAlunosPostgres } from '../postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from '../postgres/repositorio-credenciais.js';
import { RepositorioLotesEmissaoPostgres } from '../postgres/repositorio-lotes-emissao.js';
import { RepositorioMatriculasPostgres } from '../postgres/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const urlBd = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';
const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';

// Três alunos da planilha de exemplo (cabeçalho + 3 linhas).
const CSV = readFileSync(new URL('../../../../../exemplos/01-matriculas.csv', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).slice(0, 4).join('\n');
const PLANILHA = { tipo: 'matricula', arquivo: 'tres.csv', conteudo: CSV };

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('lotes de emissão (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const consultaAlunos = new ConsultaAlunosPostgres(bd);
  const repoCredenciais = new RepositorioCredenciaisPostgres(bd);
  const repoLotes = new RepositorioLotesEmissaoPostgres(bd);
  const agora = () => new Date();
  const real = new EmissorCertify(certify);

  // Um servidor e um processador por emissor; todos no mesmo banco.
  const montar = (emissor: EmissorCredenciais) => {
    const processador = new ProcessadorLotes(
      repoLotes,
      emitirCredencialEscolar({ repo: repoCredenciais, consulta: consultaAlunos, emissor, agora }),
      agora,
    );
    const app = criarServidor({
      sondas: [], repositorioMatriculas: repoMatriculas, consultaAlunos,
      credenciais: { repo: repoCredenciais, emissor, agora },
      lotes: { repo: repoLotes, credenciais: repoCredenciais, processador, agora },
    });
    return { app, processador };
  };
  const { app, processador } = montar(real);
  const { app: appFalha, processador: processadorFalha } = montar(new EmissorCertify('http://127.0.0.1:9'));
  afterAll(async () => {
    await app.close();
    await appFalha.close();
    await bd.destroy();
  });

  const importar = async () => {
    const r = await app.inject({ method: 'POST', url: '/planilhas', payload: PLANILHA });
    expect(r.statusCode).toBe(201);
  };
  const zerar = async () => expect((await app.inject({ method: 'POST', url: '/dados/zerar' })).statusCode).toBe(200);
  const ultimoLote = async () => (await app.inject({ method: 'GET', url: '/lotes-emissao' })).json().itens[0];

  it('lote manual, automático, falha com reprocessamento e varredura do recebimento', async () => {
    await repoMatriculas.zerar();
    await repoLotes.definirChave('escolar', false);

    // 1. importa e confere as elegíveis
    await importar();
    const elegiveis = await app.inject({ method: 'GET', url: '/emissoes/elegiveis?tipo=escolar' });
    expect(elegiveis.json()).toEqual({ tipo: 'escolar', total: 3 });

    // 2. lote manual até concluir
    const inicio = Date.now();
    const criado = await app.inject({ method: 'POST', url: '/lotes-emissao', payload: { tipo: 'escolar' } });
    expect(criado.statusCode).toBe(202);
    await processador.despertar();
    const tempoMs = Date.now() - inicio;
    console.log(`Lote de 3 emissões concluído em ${tempoMs} ms`);
    expect(await ultimoLote()).toMatchObject({ situacao: 'concluido', origem: 'manual', total: 3, emitidas: 3, falhas: 0 });
    expect((await app.inject({ method: 'GET', url: '/emissoes/elegiveis?tipo=escolar' })).json().total).toBe(0);
    expect((await app.inject({ method: 'POST', url: '/lotes-emissao', payload: { tipo: 'escolar' } })).statusCode).toBe(409);

    // 3. chave ligada: zerar, reimportar e o lote automático conclui
    expect((await app.inject({ method: 'PUT', url: '/chaves-emissao/escolar', payload: { ligada: true } })).statusCode).toBe(200);
    await zerar();
    expect((await app.inject({ method: 'GET', url: '/chaves-emissao' })).json().itens).toEqual([{ tipo: 'escolar', ligada: true }]);
    await importar();
    await processador.despertar();
    expect(await ultimoLote()).toMatchObject({ situacao: 'concluido', origem: 'automatica', total: 3, emitidas: 3 });

    // 4. emissor fora do ar: 3 falhas; com o emissor real, o reprocessamento emite as 3
    await app.inject({ method: 'PUT', url: '/chaves-emissao/escolar', payload: { ligada: false } });
    await zerar();
    await importar();
    const falho = (await appFalha.inject({ method: 'POST', url: '/lotes-emissao', payload: { tipo: 'escolar' } })).json();
    await processadorFalha.despertar();
    const detalhe = (await app.inject({ method: 'GET', url: `/lotes-emissao/${falho.id}` })).json();
    expect(detalhe).toMatchObject({ situacao: 'concluido', falhas: 3, emitidas: 0 });
    expect(detalhe.itens).toHaveLength(3);
    expect(detalhe.itens[0]).toMatchObject({ situacao: 'falha', mensagem: 'Emissor indisponível.' });
    const re = await app.inject({ method: 'POST', url: `/lotes-emissao/${falho.id}/reprocessamento` });
    expect(re.statusCode).toBe(202);
    await processador.despertar();
    expect((await app.inject({ method: 'GET', url: `/lotes-emissao/${falho.id}` })).json()).toMatchObject({
      situacao: 'concluido', falhas: 0, emitidas: 3, itens: [],
    });

    // 5. a varredura marca como recebida a oferta resgatada
    const oferta = (await repoCredenciais.listarOfertadas())[0]!;
    const id = oferta.id;
    await resgatarOferta(oferta.ofertaUri, { certifyUrl: certify });
    expect((await repoCredenciais.obter(id))!.situacao).toBe('ofertada');
    await varrerRecebimentos({ repo: repoCredenciais, emissor: real, agora });
    expect((await repoCredenciais.obter(id))!.situacao).toBe('recebida');
    expect(await repoCredenciais.listarOfertadas()).toHaveLength(2);

    await repoMatriculas.zerar();
  }, 120_000);
});

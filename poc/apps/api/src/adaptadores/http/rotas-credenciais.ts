import { EmissaoCredencial, ErroResposta, ListaEmissoes, NovaEmissao } from '@poc/contratos';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { listarEmissoesDoAluno, obterEmissao, type DepsConsulta } from '../../aplicacao/consultar-credenciais.js';
import { emitirCredencialEscolar } from '../../aplicacao/emitir-credencial.js';
import type { Emissao } from '../../portas/repositorio-credenciais.js';

const paraContrato = (e: Emissao): EmissaoCredencial => ({
  id: e.id,
  tipo: e.tipo,
  numeroMatricula: e.numeroMatricula,
  situacao: e.situacao,
  emitidaEm: e.emitidaEm.toISOString(),
  expiraEm: e.expiraEm.toISOString(),
  recebidaEm: e.recebidaEm?.toISOString() ?? null,
  ofertaUri: e.situacao === 'ofertada' ? e.ofertaUri : null,
});

export async function rotasCredenciais(app: FastifyInstance, deps: DepsConsulta): Promise<void> {
  const a = app.withTypeProvider<ZodTypeProvider>();
  a.post(
    '/credenciais',
    {
      schema: {
        body: NovaEmissao,
        response: { 201: EmissaoCredencial, 404: ErroResposta, 409: ErroResposta, 502: ErroResposta },
      },
    },
    async (req, reply) => {
      const r = await emitirCredencialEscolar(deps)(req.body.matricula);
      if (r.tipo === 'matricula-inexistente') return reply.code(404).send({ erro: 'Matrícula não encontrada.' });
      if (r.tipo === 'recusada') return reply.code(409).send({ erro: r.mensagem });
      if (r.tipo === 'emissor-indisponivel') return reply.code(502).send({ erro: 'Emissor indisponível.' });
      return reply.code(201).send(paraContrato(r.emissao));
    },
  );
  a.get(
    '/credenciais/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: EmissaoCredencial, 404: ErroResposta },
      },
    },
    async (req, reply) => {
      const e = await obterEmissao(deps, req.params.id);
      return e ? paraContrato(e) : reply.code(404).send({ erro: 'Emissão não encontrada.' });
    },
  );
  a.get(
    '/alunos/:cpf/credenciais',
    {
      schema: {
        params: z.object({ cpf: z.string().max(20) }),
        response: { 200: ListaEmissoes, 400: ErroResposta, 404: ErroResposta },
      },
    },
    async (req, reply) => {
      const r = await listarEmissoesDoAluno(deps, req.params.cpf);
      if (r.tipo === 'invalido') return reply.code(400).send({ erro: 'CPF inválido.' });
      if (r.tipo === 'inexistente') return reply.code(404).send({ erro: 'Aluno não encontrado.' });
      return { itens: r.emissoes.map(paraContrato) };
    },
  );
}

import { ErroResposta, ListaModelos, NovaApresentacao, ResultadoApresentacao } from '@poc/contratos';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { concluirApresentacao, type DepsApresentacao } from '../../aplicacao/concluir-apresentacao.js';
import { consultaDcql, MODELOS } from '../../dominio/apresentacao.js';

export async function rotasServicos(app: FastifyInstance, deps: DepsApresentacao): Promise<void> {
  const a = app.withTypeProvider<ZodTypeProvider>();
  a.get('/servicos/modelos', { schema: { response: { 200: ListaModelos } } }, async () => ({
    modelos: MODELOS.map((m) => ({ ...m, dcqlQuery: consultaDcql(m) })),
  }));
  a.post(
    '/servicos/apresentacoes',
    {
      schema: {
        body: NovaApresentacao,
        response: { 200: ResultadoApresentacao, 400: ErroResposta, 404: ErroResposta, 502: ErroResposta },
      },
    },
    async (req, reply) => {
      const r = await concluirApresentacao(deps)(req.body.modelo, req.body.transactionId);
      if (r.tipo === 'modelo-inexistente') return reply.code(404).send({ erro: 'Modelo não encontrado.' });
      if (r.tipo === 'inexistente') return reply.code(404).send({ erro: 'Apresentação não encontrada.' });
      if (r.tipo === 'verificador-indisponivel') return reply.code(502).send({ erro: 'Verificador indisponível.' });
      return r.avaliacao;
    },
  );
}

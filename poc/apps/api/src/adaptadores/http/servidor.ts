import type { ErroResposta } from '@poc/contratos';
import Fastify, { type FastifyError } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { DepsConsulta } from '../../aplicacao/consultar-credenciais.js';
import type { ConsultaAlunos } from '../../portas/consulta-alunos.js';
import type { RepositorioMatriculas } from '../../portas/repositorio-matriculas.js';
import type { SondaSaude } from '../../portas/sonda-saude.js';
import { rotasAlunos } from './rotas-alunos.js';
import { rotasCredenciais } from './rotas-credenciais.js';
import { rotasCatalogo } from './rotas-catalogo.js';
import { rotasDados } from './rotas-dados.js';
import { rotasPlanilhas } from './rotas-planilhas.js';
import { rotasSaude } from './rotas-saude.js';

const LIMITE_CORPO_BYTES = 2 * 1024 * 1024; // cerca de 25 000 linhas de planilha

export function criarServidor({
  sondas,
  repositorioMatriculas,
  consultaAlunos,
  credenciais,
}: {
  sondas: SondaSaude[];
  repositorioMatriculas: RepositorioMatriculas;
  consultaAlunos: ConsultaAlunos;
  credenciais?: Omit<DepsConsulta, 'consulta'>; // ausente nos testes de rotas que não a usam
}) {
  // logger só em erro: o 500 esconde o detalhe do cliente, então ele precisa ir para o console
  const app = Fastify({ bodyLimit: LIMITE_CORPO_BYTES, logger: { level: 'error' } });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((erro: FastifyError, req, reply) => {
    let status = 500;
    let corpo: ErroResposta = { erro: 'erro interno' };
    if (erro.validation) {
      status = 400;
      corpo = { erro: `Requisição inválida: ${erro.message}` };
    } else if (erro.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      status = 413;
      corpo = { erro: 'arquivo grande demais' };
    } else if (erro.statusCode && erro.statusCode >= 400 && erro.statusCode < 500) {
      // erro do cliente detectado pelo Fastify (JSON vazio ou malformado, content-type errado)
      status = erro.statusCode;
      corpo = { erro: `Requisição inválida: ${erro.message}` };
    } else {
      req.log.error(erro);
    }
    return reply.code(status).send(corpo);
  });
  app.register(async (a) => rotasSaude(a, sondas));
  app.register(rotasCatalogo);
  app.register(async (a) => rotasPlanilhas(a, repositorioMatriculas));
  app.register(async (a) => rotasDados(a, repositorioMatriculas));
  app.register(async (a) => rotasAlunos(a, consultaAlunos));
  if (credenciais) app.register(async (a) => rotasCredenciais(a, { ...credenciais, consulta: consultaAlunos }));
  return app;
}

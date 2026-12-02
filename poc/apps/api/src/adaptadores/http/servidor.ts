import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { SondaSaude } from '../../portas/sonda-saude.js';
import { rotasSaude } from './rotas-saude.js';

export function criarServidor(sondas: SondaSaude[]) {
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.register(async (a) => rotasSaude(a, sondas));
  return app;
}

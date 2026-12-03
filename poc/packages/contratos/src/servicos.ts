import { z } from 'zod';

export const ModeloPedido = z.object({
  id: z.string(),
  nome: z.string(),
  descricao: z.string(),
  tipoCredencial: z.string(),
  campos: z.array(z.object({ rotulo: z.string(), caminho: z.array(z.string()) })),
  dcqlQuery: z.record(z.string(), z.unknown()),
});
export type ModeloPedido = z.infer<typeof ModeloPedido>;

export const ListaModelos = z.object({ modelos: z.array(ModeloPedido) });
export type ListaModelos = z.infer<typeof ListaModelos>;

export const NovaApresentacao = z.object({
  modelo: z.string().min(1),
  transactionId: z.string().min(1),
});
export type NovaApresentacao = z.infer<typeof NovaApresentacao>;

export const ResultadoApresentacao = z.object({
  decisao: z.enum(['aceita', 'recusada']),
  motivos: z.array(z.string()),
  campos: z.array(z.object({ rotulo: z.string(), valor: z.union([z.string(), z.number(), z.null()]) })),
});
export type ResultadoApresentacao = z.infer<typeof ResultadoApresentacao>;

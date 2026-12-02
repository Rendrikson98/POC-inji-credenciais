import { z } from 'zod';

export const EnvioPlanilha = z.object({
  tipo: z.enum(['matricula']),
  arquivo: z.string().min(1).max(200),
  conteudo: z.string(),
});
export type EnvioPlanilha = z.infer<typeof EnvioPlanilha>;

export const ResumoLote = z.object({
  id: z.string(),
  tipo: z.enum(['matricula']),
  arquivo: z.string(),
  recebidoEm: z.string(),
  total: z.number(),
  aceitas: z.number(),
  rejeitadas: z.number(),
  novas: z.number(),
  atualizadas: z.number(),
  rejeicoes: z.array(z.object({ linha: z.number(), motivo: z.string() })),
});
export type ResumoLote = z.infer<typeof ResumoLote>;

export const ListaLotes = z.array(ResumoLote);
export type ListaLotes = z.infer<typeof ListaLotes>;

export const ResumoZerar = z.object({ alunos: z.number(), matriculas: z.number(), lotes: z.number() });
export type ResumoZerar = z.infer<typeof ResumoZerar>;

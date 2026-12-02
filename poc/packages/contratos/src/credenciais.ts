import { z } from 'zod';

export const TipoCredencial = z.enum(['escolar']);
export type TipoCredencial = z.infer<typeof TipoCredencial>;

export const SituacaoEmissao = z.enum(['ofertada', 'recebida', 'expirada', 'revogada', 'substituida']);
export type SituacaoEmissao = z.infer<typeof SituacaoEmissao>;

export const NovaEmissao = z.object({
  tipo: TipoCredencial,
  matricula: z.string().min(1).max(20),
});
export type NovaEmissao = z.infer<typeof NovaEmissao>;

export const EmissaoCredencial = z.object({
  id: z.string().uuid(),
  tipo: TipoCredencial,
  numeroMatricula: z.string(),
  situacao: SituacaoEmissao,
  emitidaEm: z.string(),
  expiraEm: z.string(),
  recebidaEm: z.string().nullable(),
  revogadaEm: z.string().nullable(),
  motivoRevogacao: z.string().nullable(),
  ofertaUri: z.string().nullable(),
  desatualizada: z.boolean(),
});
export type EmissaoCredencial = z.infer<typeof EmissaoCredencial>;

export const ListaEmissoes = z.object({ itens: z.array(EmissaoCredencial) });
export type ListaEmissoes = z.infer<typeof ListaEmissoes>;

export const PedidoRevogacao = z.object({ motivo: z.string().min(1).max(500) });
export type PedidoRevogacao = z.infer<typeof PedidoRevogacao>;

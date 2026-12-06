import { z } from 'zod';

const Esquema = z.object({
  DATABASE_URL: z.string().min(1),
  API_PORTA: z.coerce.number().int().positive().default(4000),
  CERTIFY_URL: z.string().url().default('http://localhost:8190/v1/certify'),
  VARREDURA_RECEBIMENTO_MS: z.coerce.number().int().min(0).default(30000), // 0 desliga
  // Endereço da página pública de validação (o QR do PDF leva a <URL_VALIDACAO>/<id>), sem barra no fim.
  URL_VALIDACAO: z
    .string()
    .url()
    .transform((u) => u.replace(/\/+$/, ''))
    .default('http://localhost:5173/validar'),
  VERIFY_URL: z.string().url().default('http://localhost:8192/v1/verify'),
  // '1' liga as rotas da carteira de teste (guardam chaves privadas: só no ambiente local)
  CARTEIRA_TESTE: z.string().optional().transform((v) => v === '1'),
});

export type Config = z.infer<typeof Esquema>;

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Esquema.safeParse(env);
  if (!r.success) {
    const campos = r.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Configuração inválida ou ausente: ${campos}`);
  }
  return r.data;
}

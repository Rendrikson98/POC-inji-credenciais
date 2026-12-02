import { z } from 'zod';

const Esquema = z.object({
  DATABASE_URL: z.string().min(1),
  API_PORTA: z.coerce.number().int().positive().default(4000),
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

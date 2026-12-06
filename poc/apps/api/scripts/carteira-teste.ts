// Linha de comando da carteira de teste; a lógica está em src/adaptadores/carteira-teste/.
import { apresentar, exportarCredencial, resgatarOferta } from '../src/adaptadores/carteira-teste/carteira-teste.js';

const [modo, arg, arquivo] = process.argv.slice(2);
const certifyUrl = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verifyUrl = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';

const tarefa =
  modo === 'exportar'
    ? exportarCredencial(arg).then((d) => console.log('Credencial gravada em', d))
    : modo === 'apresentar' && arg
      ? apresentar(arg, { verifyUrl, arquivo }).then(() => console.log('Apresentação enviada.'))
      : modo === 'resgatar' && arg
        ? resgatarOferta(arg, { certifyUrl }).then((c) => {
            const sujeito = c.credentialSubject as { nomeCompleto?: string } | undefined;
            console.log('Tipo:', (c.type as string[]).join(', '));
            console.log('Nome:', sujeito?.nomeCompleto);
            console.log('Válida até:', c.validUntil ?? 'sem validade');
          })
        : null;
if (!tarefa) {
  console.error('Uso: npm run resgatar -w @poc/api -- "<link da oferta>"');
  console.error('     npm run exportar -w @poc/api -- [arquivo da carteira]');
  console.error('     npm run apresentar -w @poc/api -- "<openid4vp://...>" [arquivo da carteira]');
  process.exit(2);
}
tarefa.catch((e: Error) => {
  console.error(`Falha (${modo}):`, e.message);
  process.exit(1);
});

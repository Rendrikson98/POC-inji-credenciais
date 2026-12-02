import { criarServidor } from './adaptadores/http/servidor.js';
import { criarBanco } from './adaptadores/postgres/conexao.js';
import { EmissorCertify } from './adaptadores/inji-certify/emissor-certify.js';
import { SondaCertify } from './adaptadores/inji-certify/sonda-certify.js';
import { SondaVerify } from './adaptadores/inji-verify/sonda-verify.js';
import { ConsultaAlunosPostgres } from './adaptadores/postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from './adaptadores/postgres/repositorio-credenciais.js';
import { RepositorioMatriculasPostgres } from './adaptadores/postgres/repositorio-matriculas.js';
import { SondaPostgres } from './adaptadores/postgres/sonda-postgres.js';
import { lerConfig } from './config.js';

let config;
try {
  config = lerConfig();
} catch (erro) {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exit(1);
}

const bd = criarBanco(config.DATABASE_URL);
const app = criarServidor({
  sondas: [new SondaPostgres(bd), new SondaCertify(config.CERTIFY_URL), new SondaVerify(config.VERIFY_URL)],
  repositorioMatriculas: new RepositorioMatriculasPostgres(bd),
  consultaAlunos: new ConsultaAlunosPostgres(bd),
  credenciais: {
    repo: new RepositorioCredenciaisPostgres(bd),
    emissor: new EmissorCertify(config.CERTIFY_URL),
    agora: () => new Date(),
  }, 
});
await app.listen({ port: config.API_PORTA, host: '127.0.0.1' });

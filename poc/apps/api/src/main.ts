import { emitirCredencial } from './aplicacao/emitir-credencial.js';
import { reemitirDaMatricula } from './aplicacao/reemitir-credencial.js';
import { ProcessadorLotes, recuperarInterrompidos } from './aplicacao/lotes-emissao.js';
import { varrerRecebimentos } from './aplicacao/varrer-recebimentos.js';
import { criarServidor } from './adaptadores/http/servidor.js';
import { criarBanco } from './adaptadores/postgres/conexao.js';
import { EmissorCertify } from './adaptadores/inji-certify/emissor-certify.js';
import { DID_EMISSOR, SondaCertify } from './adaptadores/inji-certify/sonda-certify.js';
import { VerificadorVerify } from './adaptadores/inji-verify/verificador-verify.js';
import { GeradorPdfCertificado } from './adaptadores/pdf/certificado-pdf.js';
import { SondaVerify } from './adaptadores/inji-verify/sonda-verify.js';
import { ConsultaAlunosPostgres } from './adaptadores/postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from './adaptadores/postgres/repositorio-credenciais.js';
import { RepositorioLotesEmissaoPostgres } from './adaptadores/postgres/repositorio-lotes-emissao.js';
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

const verificador = new VerificadorVerify(config.VERIFY_URL);
const bd = criarBanco(config.DATABASE_URL);
const repoCredenciais = new RepositorioCredenciaisPostgres(bd);
const repoLotes = new RepositorioLotesEmissaoPostgres(bd);
const consultaAlunos = new ConsultaAlunosPostgres(bd);
const emissor = new EmissorCertify(config.CERTIFY_URL);
const agora = () => new Date();
const depsEmissao = { repo: repoCredenciais, consulta: consultaAlunos, emissor, agora };
const processador = new ProcessadorLotes(
  repoLotes,
  (tipo, numero, origem) =>
    origem === 'reemissao' ? reemitirDaMatricula(depsEmissao)(numero) : emitirCredencial(depsEmissao)(tipo, numero),
  agora,
);
// Import dinâmico: a carteira (e o jsonld, dependência de desenvolvimento) só carrega quando ligada.
const carteiraTeste = config.CARTEIRA_TESTE
  ? new (await import('./adaptadores/carteira-teste/carteira-teste.js')).CarteiraTesteArquivos({
      certifyUrl: config.CERTIFY_URL,
      verifyUrl: config.VERIFY_URL,
    })
  : undefined;
const app = criarServidor({
  sondas: [new SondaPostgres(bd), new SondaCertify(config.CERTIFY_URL), new SondaVerify(config.VERIFY_URL)],
  repositorioMatriculas: new RepositorioMatriculasPostgres(bd),
  consultaAlunos,
  credenciais: { repo: repoCredenciais, emissor, agora },
  lotes: { repo: repoLotes, credenciais: repoCredenciais, processador, agora },
  apresentacoes: { verificador, emissorConfiavel: DID_EMISSOR, agora },
  certificados: { gerador: new GeradorPdfCertificado(), verificador, emissorConfiavel: DID_EMISSOR, urlValidacao: config.URL_VALIDACAO },
  carteiraTeste,
});

await recuperarInterrompidos({ repo: repoLotes });
void processador.despertar();

// setTimeout encadeado: a próxima rodada só começa depois do fim da anterior
const varrer = async () => {
  try {
    await varrerRecebimentos({ repo: repoCredenciais, emissor, agora });
  } catch (erro) {
    console.error('Falha na varredura do recebimento.', erro);
  }
  setTimeout(varrer, config.VARREDURA_RECEBIMENTO_MS);
};
if (config.VARREDURA_RECEBIMENTO_MS > 0) setTimeout(varrer, config.VARREDURA_RECEBIMENTO_MS);

await app.listen({ port: config.API_PORTA, host: '127.0.0.1' });

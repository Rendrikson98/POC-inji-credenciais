// carteiras-g3.ts — prepara as carteiras do G3 (decisão 3 do design). Rode depois do seed.mjs, de testes-carga/:
//   npx tsx seed/carteiras-g3.ts [--carteiras 50]
// Resgata as primeiras ofertas de .dados/seed.json com o adaptador da carteira de teste (pasta .dados/carteiras/) e grava
// .dados/carteiras-g3.json com, por carteira: credencial, chave do titular, did:jwk, sha256(canon(vp)) e o modelo canônico
// da configuração da prova. Antes de gravar, confere o modelo preenchido contra o jsonld (mesmo hash).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CarteiraTesteArquivos, canonizar } from '../../apps/api/src/adaptadores/carteira-teste/carteira-teste.js';
import { montarConfigProva, montarVp, preencherModelo, SENTINELAS } from '../lib/prova.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const i = process.argv.indexOf('--carteiras');
const N = Number(i < 0 ? process.env.G3_CARTEIRAS || 50 : process.argv[i + 1]);
const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

const seed = JSON.parse(readFileSync(join(RAIZ, '.dados', 'seed.json'), 'utf8')) as { escolares: { cpf: string; ofertaUri: string }[] };
if (seed.escolares.length < N) throw new Error(`seed.json tem ${seed.escolares.length} ofertas; o G3 precisa de ${N}.`);

const pasta = join(RAIZ, '.dados', 'carteiras');
const carteira = new CarteiraTesteArquivos({
  certifyUrl: process.env.CERTIFY_URL || 'http://127.0.0.1:8190/v1/certify',
  verifyUrl: '',
  pasta,
});

const saida = [];
for (const e of seed.escolares.slice(0, N)) {
  const { id } = await carteira.resgatar(e.ofertaUri);
  const { chavePrivadaJwk, didJwk, credencial } = JSON.parse(readFileSync(join(pasta, id + '.json'), 'utf8'));
  saida.push({
    cpf: e.cpf,
    didJwk,
    chavePrivadaJwk,
    credencial,
    digestVp: sha256(await canonizar(montarVp(didJwk, credencial))),
    modeloProva: await canonizar(montarConfigProva(didJwk, SENTINELAS)),
  });
}

// Autoteste: o modelo preenchido tem de dar o mesmo hash que o jsonld, inclusive com caracteres que pedem escape.
const c = saida[0]!;
const valores = { created: new Date().toISOString(), challenge: 'abc-123_x.y~"z\\w', domain: 'did:web:emissor.poc.test:v1:verify' };
const esperado = sha256(await canonizar(montarConfigProva(c.didJwk, valores)));
const obtido = sha256(preencherModelo(c.modeloProva, valores));
if (esperado !== obtido) {
  console.error(c.modeloProva);
  throw new Error(`modelo da prova não confere com o jsonld (${obtido} != ${esperado})`);
}

writeFileSync(join(RAIZ, '.dados', 'carteiras-g3.json'), JSON.stringify(saida));
console.log(`carteiras do G3: ${saida.length} gravadas em .dados/carteiras-g3.json (modelo da prova conferido)`);

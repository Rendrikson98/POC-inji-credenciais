// prova.js — preenche o modelo canônico (N-Quads) da configuração da prova Data Integrity (decisão 3 do design).
// JS puro, sem módulos do k6: o seed (Node/tsx) usa o mesmo código para conferir o modelo contra o jsonld.
//
// A configuração da prova (ecdsa-rdfc-2019) tem um só nó anônimo e predicados fixos; só mudam o created,
// o challenge e o domain. O seed canoniza uma vez com os valores abaixo e o k6 troca pelos do pedido.

export const SENTINELAS = {
  created: '1999-01-01T00:00:00.000Z',
  challenge: 'SENTINELA-DESAFIO-0000',
  domain: 'SENTINELA-DOMINIO-0000',
};

// escape de literal em N-Quads canônico (RDF 1.1 / URDNA2015)
const escapar = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');

/** Troca os sentinelas pelos valores do pedido e reordena as linhas, como a canonização faria. */
export function preencherModelo(modelo, { created, challenge, domain }) {
  const linhas = modelo.split('\n').filter(Boolean).map((l) => l
    .replace(`"${SENTINELAS.created}"`, `"${escapar(created)}"`)
    .replace(`"${SENTINELAS.challenge}"`, `"${escapar(challenge)}"`)
    .replace(`"${SENTINELAS.domain}"`, `"${escapar(domain)}"`));
  // ordem por code point, igual ao URDNA2015
  linhas.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return linhas.join('\n') + '\n';
}

const ALFABETO = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** base58btc sem BigInt (divisão longa sobre os bytes). */
export function base58(bytes) {
  const b = Array.from(bytes);
  let zeros = 0;
  while (zeros < b.length && b[zeros] === 0) zeros++;
  const digitos = [];
  for (let i = zeros; i < b.length; i++) {
    let carry = b[i];
    for (let j = 0; j < digitos.length; j++) {
      carry += digitos[j] << 8;
      digitos[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) { digitos.push(carry % 58); carry = (carry / 58) | 0; }
  }
  return '1'.repeat(zeros) + digitos.reverse().map((d) => ALFABETO[d]).join('');
}

/** VP e configuração da prova iguais às do adaptador da carteira de teste. */
export const montarVp = (didJwk, credencial) => ({
  '@context': ['https://www.w3.org/ns/credentials/v2'],
  type: ['VerifiablePresentation'],
  holder: didJwk,
  verifiableCredential: [credencial],
});
export const montarConfigProva = (didJwk, { created, challenge, domain }) => ({
  '@context': ['https://www.w3.org/ns/credentials/v2'],
  type: 'DataIntegrityProof',
  cryptosuite: 'ecdsa-rdfc-2019',
  created,
  verificationMethod: `${didJwk}#0`,
  proofPurpose: 'authentication',
  challenge,
  domain,
});

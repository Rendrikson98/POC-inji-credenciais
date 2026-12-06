import { DID_EMISSOR } from './sonda-certify.js';

export const ID_CONFIGURACAO = 'CredencialEscolar';
export const TIPO_CREDENCIAL = 'CredencialEscolar';

const CONTEXTOS = [
  'https://www.w3.org/ns/credentials/v2',
  'https://emissor.poc.test/contexts/credencial-escolar-v2.json',
];

// Velocity: os claims chegam crus; todo texto passa por $_esc.java (velocity-tools 3.1 não tem json): escapa " \ e controle, e não-ASCII vira \uXXXX, tudo JSON válido.
// anoLetivo (número) e historico (JSONArray) saem como JSON. idEmissao não entra: só é indexado.
export const VC_TEMPLATE = `{
  "@context": ${JSON.stringify(CONTEXTOS)},
  "issuer": "\${_issuer}",
  "type": ["VerifiableCredential", "${TIPO_CREDENCIAL}"],
  "validFrom": "\${validFrom}",
  "validUntil": "$_esc.java($validoAte)",
  "credentialSubject": {
    "id": "\${_holderId}",
    "numeroMatricula": "$_esc.java($numeroMatricula)",
    "nomeCompleto": "$_esc.java($nomeCompleto)",
    "cpf": "$_esc.java($cpf)",
    "dataNascimento": "$_esc.java($dataNascimento)",
    "escola": "$_esc.java($escola)",
    "municipio": "$_esc.java($municipio)",
    "estado": "$_esc.java($estado)",
    "etapa": "$_esc.java($etapa)",
    "serie": "$_esc.java($serie)",
    "turma": "$_esc.java($turma)",
    "turno": "$_esc.java($turno)",
    "anoLetivo": \${anoLetivo},
    "situacaoMatricula": "$_esc.java($situacaoMatricula)",
    "historicoConsolidadoEm": "$_esc.java($historicoConsolidadoEm)",
    "historico": \${historico}
  }
}`;

const ROTULOS: Record<string, string> = {
  nomeCompleto: 'Nome completo',
  cpf: 'CPF',
  dataNascimento: 'Data de nascimento',
  numeroMatricula: 'Número da matrícula',
  escola: 'Escola',
  municipio: 'Município',
  estado: 'Estado',
  etapa: 'Etapa',
  serie: 'Série',
  turma: 'Turma',
  turno: 'Turno',
  anoLetivo: 'Ano letivo',
  situacaoMatricula: 'Situação da matrícula',
  historicoConsolidadoEm: 'Histórico consolidado em',
  historico: 'Histórico escolar',
};

export function configuracaoCredencialEscolar() {
  return {
    credentialConfigKeyId: ID_CONFIGURACAO,
    scope: 'credencial_escolar',
    credentialFormat: 'ldp_vc',
    contextURLs: CONTEXTOS,
    credentialTypes: ['VerifiableCredential', TIPO_CREDENCIAL],
    vcTemplate: Buffer.from(VC_TEMPLATE).toString('base64'),
    didUrl: DID_EMISSOR,
    keyManagerAppId: 'CERTIFY_VC_SIGN_ED25519',
    keyManagerRefId: 'ED25519_SIGN',
    signatureAlgo: 'EdDSA',
    signatureCryptoSuite: 'eddsa-rdfc-2022',
    credentialStatusPurposes: ['revocation'],
    cryptographicBindingMethodsSupported: ['did:jwk'],
    proofTypesSupported: { jwt: { proof_signing_alg_values_supported: ['ES256', 'EdDSA', 'RS256'] } },
    metaDataDisplay: [{ name: 'Credencial Escolar', locale: 'pt-BR', background_color: '#1d4ed8', text_color: '#FFFFFF' }],
    displayOrder: Object.keys(ROTULOS),
    // O Certify recusa claims da oferta que a configuração não declara (unknown_claims); idEmissao e validoAte ficam fora do displayOrder.
    claims: Object.fromEntries(
      Object.entries({ ...ROTULOS, idEmissao: 'Identificador da emissão', validoAte: 'Válida até' }).map(([k, nome]) => [
        k,
        { display: [{ name: nome, locale: 'pt-BR' }] },
      ]),
    ),
  };
}

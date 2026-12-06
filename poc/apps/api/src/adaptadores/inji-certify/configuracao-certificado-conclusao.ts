import { DID_EMISSOR } from './sonda-certify.js';

export const ID_CONFIGURACAO = 'CertificadoConclusao';
export const TIPO_CREDENCIAL = 'CertificadoConclusao';

// Os campos comuns (nome, CPF, histórico…) vêm do contexto da Credencial Escolar; o segundo só define o que é novo.
const CONTEXTOS = [
  'https://www.w3.org/ns/credentials/v2',
  'https://emissor.poc.test/contexts/credencial-escolar-v2.json',
  'https://emissor.poc.test/contexts/certificado-conclusao.json',
];

// Velocity, como na Credencial Escolar. Sem validUntil: o certificado não vence. idEmissao não entra: só é indexado.
export const VC_TEMPLATE = `{
  "@context": ${JSON.stringify(CONTEXTOS)},
  "issuer": "\${_issuer}",
  "type": ["VerifiableCredential", "${TIPO_CREDENCIAL}"],
  "validFrom": "\${validFrom}",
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
    "dataConclusao": "$_esc.java($dataConclusao)",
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
  dataConclusao: 'Data de conclusão',
  historico: 'Histórico escolar',
};

export function configuracaoCertificadoConclusao() {
  return {
    credentialConfigKeyId: ID_CONFIGURACAO,
    scope: 'certificado_conclusao',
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
    metaDataDisplay: [{ name: 'Certificado de Conclusão', locale: 'pt-BR', background_color: '#15803d', text_color: '#FFFFFF' }],
    displayOrder: Object.keys(ROTULOS),
    // O Certify recusa claims da oferta que a configuração não declara (unknown_claims); idEmissao fica fora do displayOrder.
    claims: Object.fromEntries(
      Object.entries({ ...ROTULOS, idEmissao: 'Identificador da emissão' }).map(([k, nome]) => [
        k,
        { display: [{ name: nome, locale: 'pt-BR' }] },
      ]),
    ),
  };
}

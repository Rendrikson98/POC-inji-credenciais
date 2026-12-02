import { describe, expect, it } from 'vitest';
import { SondaVerify } from '../inji-verify/sonda-verify.js';
import { SondaCertify } from './sonda-certify.js';

const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verify = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('sondas do Inji (integração)', () => {
  it('Certify publica o DID do emissor', async () => {
    await expect(new SondaCertify(certify).verificar()).resolves.toBeUndefined();
  });

  it('Verify está no ar', async () => {
    await expect(new SondaVerify(verify).verificar()).resolves.toBeUndefined();
  });

  it('porta sem serviço vira erro de conexão sem URL', async () => {
    const erro = await new SondaVerify('http://localhost:59999/v1/verify').verificar().catch((e: Error) => e);
    expect((erro as Error).message).toMatch(/^ECONNREFUSED/);
    expect((erro as Error).message).not.toContain('localhost');
  });
});

import { describe, expect, it } from 'vitest';
import { lerConfig } from './config.js';

describe('lerConfig', () => {
  it('falha se DATABASE_URL faltar', () => {
    expect(() => lerConfig({})).toThrow(/DATABASE_URL/);
  });

  it('usa 4000 como porta padrão', () => {
    expect(lerConfig({ DATABASE_URL: 'postgres://x' })).toEqual({
      DATABASE_URL: 'postgres://x',
      API_PORTA: 4000,
      CERTIFY_URL: 'http://localhost:8190/v1/certify',
      VERIFY_URL: 'http://localhost:8192/v1/verify',
    });
  });
});

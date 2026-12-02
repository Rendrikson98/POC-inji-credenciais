import { describe, expect, it } from 'vitest';
import { rotuloServico } from './rotulos-servicos';

describe('rotuloServico', () => {
  it('traduz banco, certify e verify', () => {
    expect(rotuloServico('banco')).toBe('Banco da POC');
    expect(rotuloServico('certify')).toBe('Inji Certify');
    expect(rotuloServico('verify')).toBe('Inji Verify');
  });

  it('nome desconhecido volta como veio', () => {
    expect(rotuloServico('novo-servico')).toBe('novo-servico');
  });
});

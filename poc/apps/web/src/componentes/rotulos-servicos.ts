const rotulos: Record<string, string> = {
  banco: 'Banco da POC',
  certify: 'Inji Certify',
  verify: 'Inji Verify',
};

// fallback: serviço novo que a api acrescentar aparece com o nome cru
export function rotuloServico(nome: string): string {
  return rotulos[nome] ?? nome;
}

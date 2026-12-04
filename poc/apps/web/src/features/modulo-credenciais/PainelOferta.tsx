import { useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';
import { obterEmissao } from '../../api/cliente';
import { Erro } from './Erro';
import { dataHoraBr } from './formatar';
import estilos from './ModuloCredenciais.module.css';

function Qr({ texto }: { texto: string }) {
  const qr = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    return q;
  }, [texto]);
  const n = qr.getModuleCount();
  const margem = 4;
  const celulas: string[] = [];
  for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) if (qr.isDark(l, c)) celulas.push(`M${c + margem} ${l + margem}h1v1h-1z`);
  return (
    <svg role="img" aria-label="QR da oferta" viewBox={`0 0 ${n + 2 * margem} ${n + 2 * margem}`} width={240} height={240} shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={celulas.join('')} fill="#000" />
    </svg>
  );
}

export function PainelOferta({ id, cpf, aoFechar }: { id: string; cpf: string; aoFechar: () => void }) {
  const cliente = useQueryClient();
  const [copiado, setCopiado] = useState(false);
  const { data, error } = useQuery({
    queryKey: ['emissao', id],
    queryFn: () => obterEmissao(id),
    retry: false,
    refetchInterval: (q) => (q.state.data?.situacao === 'ofertada' ? 5000 : false),
  });
  const situacao = data?.situacao;
  useEffect(() => {
    if (situacao && situacao !== 'ofertada') void cliente.invalidateQueries({ queryKey: ['credenciais', cpf] });
  }, [situacao, cliente, cpf]);

  const copiar = async () => {
    if (!data?.ofertaUri) return;
    await navigator.clipboard.writeText(data.ofertaUri);
    setCopiado(true);
  };

  return (
    <section className={estilos.matricula} aria-label="Oferta da credencial">
      <h3>Oferta {data?.tipo === 'certificado' ? 'do Certificado de Conclusão' : 'da Credencial Escolar'}</h3>
      {error && <Erro erro={error} />}
      {data?.situacao === 'ofertada' && data.ofertaUri && (
        <>
          <Qr texto={data.ofertaUri} />
          <p>
            <input readOnly aria-label="Link da oferta" value={data.ofertaUri} size={50} />{' '}
            <button onClick={() => void copiar()}>{copiado ? 'Link copiado' : 'Copiar link'}</button>
          </p>
          <p>Válida até {dataHoraBr(data.expiraEm)}</p>
        </>
      )}
      {data?.situacao === 'recebida' && data.recebidaEm && <p>Recebida pela carteira em {dataHoraBr(data.recebidaEm)}</p>}
      {data?.situacao === 'expirada' && <p>Oferta expirada</p>}
      <button onClick={aoFechar}>Fechar</button>
    </section>
  );
}

// Acesso ao gateway HTTPS da POC (emissor.poc.test) a partir do host, sem desligar a checagem de TLS:
// o nome é resolvido para 127.0.0.1, a porta 443 vira GATEWAY_PORTA (8443) e só o certificado da POC é aceito.
import { request } from 'node:https';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CA = readFileSync(fileURLToPath(new URL('../../../poc/infra/certs/cert.pem', import.meta.url)));
const PORTA = Number(process.env.GATEWAY_PORTA || 8443);
export const API = process.env.API_URL || 'http://127.0.0.1:4000';
export const VERIFY = process.env.VERIFY_URL || 'http://127.0.0.1:8192/v1/verify';

/** GET/POST JSON numa URL https://emissor.poc.test/... Devolve { status, corpo }; erro de rede vira { status: 0, erro }. */
export function gateway(url, { metodo = 'GET', corpo, timeoutMs = 10_000 } = {}) {
  const u = new URL(url);
  if (u.hostname !== 'emissor.poc.test') throw new Error('gateway só atende emissor.poc.test: ' + url);
  return new Promise((ok) => {
    const req = request({
      host: '127.0.0.1', port: PORTA, servername: u.hostname, ca: CA, method: metodo, path: u.pathname + u.search,
      headers: { host: u.hostname, accept: 'application/json, application/ld+json', ...(corpo ? { 'content-type': 'application/json' } : {}) },
      timeout: timeoutMs,
    }, (res) => {
      let t = '';
      res.setEncoding('utf8').on('data', (c) => (t += c)).on('end', () => {
        let j = t; try { j = JSON.parse(t); } catch { /* texto */ }
        ok({ status: res.statusCode, corpo: j });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => ok({ status: 0, erro: e.code || e.message }));
    if (corpo) req.write(JSON.stringify(corpo));
    req.end();
  });
}

/** fetch JSON simples (api da POC, Verify). Erro de rede vira { status: 0, erro }. */
export async function http(url, { metodo = 'GET', corpo, timeoutMs = 30_000 } = {}) {
  try {
    const r = await fetch(url, { method: metodo, headers: corpo ? { 'content-type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(timeoutMs) });
    const t = await r.text();
    let j = t; try { j = JSON.parse(t); } catch { /* texto */ }
    return { status: r.status, corpo: j };
  } catch (e) { return { status: 0, erro: e.cause?.code || e.name || e.message }; }
}

// Servidor de autorização mínimo para o teste local (substitui eSignet e o login Google).
// shortcut: aprova tudo sem tela de login e não confere client_assertion nem client_secret; só serve para teste local.
import http from 'node:http';
import crypto from 'node:crypto';

const ISS = process.env.ISS || 'http://auth-stub:8095';            // visto pelos containers
const PUBLIC = process.env.PUBLIC || 'http://localhost:8095';      // visto pelo navegador
const AUD = process.env.AUD || 'http://certify-nginx:80/v1/certify/issuance/credential';
const ALUNO = process.env.ALUNO || 'aluno-001';                     // linha do CSV do Certify

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'stub-' + crypto.randomUUID().slice(0, 8), use: 'sig', alg: 'ES256' };
const codes = new Map();

const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = (payload) => {
  const h = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: jwk.kid }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${h}.${p}.${b64u(s)}`;
};
// RFC 7638
const thumbprint = (k) => {
  const m = k.kty === 'EC' ? { crv: k.crv, kty: k.kty, x: k.x, y: k.y } : k.kty === 'OKP' ? { crv: k.crv, kty: k.kty, x: k.x } : { e: k.e, kty: k.kty, n: k.n };
  return b64u(crypto.createHash('sha256').update(JSON.stringify(m)).digest());
};
const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

const metadata = {
  issuer: ISS,
  authorization_endpoint: `${PUBLIC}/authorize`,
  token_endpoint: `${ISS}/token`,
  userinfo_endpoint: `${ISS}/userinfo`,
  jwks_uri: `${ISS}/jwks.json`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['private_key_jwt', 'client_secret_basic', 'client_secret_post'],
  dpop_signing_alg_values_supported: ['ES256', 'RS256'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['ES256'],
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, PUBLIC);
  let body = '';
  for await (const c of req) body += c;
  console.log(req.method, url.pathname, url.search.slice(0, 120));
  try {
    if (url.pathname === '/.well-known/oauth-authorization-server' || url.pathname === '/.well-known/openid-configuration') return send(res, 200, metadata);
    if (url.pathname === '/jwks.json') return send(res, 200, { keys: [jwk] });

    if (url.pathname === '/authorize') {
      const q = Object.fromEntries(url.searchParams);
      const code = crypto.randomUUID();
      codes.set(code, q);
      const to = new URL(q.redirect_uri);
      to.searchParams.set('code', code);
      if (q.state) to.searchParams.set('state', q.state);
      res.writeHead(302, { location: to.toString() });
      return res.end();
    }

    if (url.pathname === '/token' && req.method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams(body));
      const q = codes.get(f.code);
      if (!q) return send(res, 400, { error: 'invalid_grant' });
      codes.delete(f.code);
      if (q.code_challenge) {
        const calc = b64u(crypto.createHash('sha256').update(f.code_verifier || '').digest());
        if (calc !== q.code_challenge) return send(res, 400, { error: 'invalid_grant', error_description: 'PKCE' });
      }
      const now = Math.floor(Date.now() / 1000);
      if (!q.scope || /profile|email|openid/.test(q.scope)) {
        // login do usuário na Inji Web (papel do Google)
        return send(res, 200, { access_token: 'login-' + crypto.randomUUID(), token_type: 'Bearer', expires_in: 3600, scope: q.scope });
      }
      const claims = { iss: ISS, sub: ALUNO, aud: AUD, client_id: f.client_id || q.client_id, scope: q.scope, iat: now, exp: now + 600, jti: crypto.randomUUID() };
      const dpop = req.headers.dpop;
      if (dpop) claims.cnf = { jkt: thumbprint(JSON.parse(Buffer.from(dpop.split('.')[0], 'base64url')).jwk) };
      return send(res, 200, { access_token: sign(claims), token_type: dpop ? 'DPoP' : 'Bearer', expires_in: 600, scope: q.scope });
    }

    if (url.pathname === '/userinfo') return send(res, 200, { sub: 'usuario-teste', name: 'Aluno Teste', email: 'aluno@poc.test', picture: 'http://localhost:8095/foto.png', phone_number: '+5500000000000' });
    send(res, 404, { error: 'not_found' });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'server_error', error_description: e.message });
  }
}).listen(8095, () => console.log('auth-stub em', ISS, '/', PUBLIC));

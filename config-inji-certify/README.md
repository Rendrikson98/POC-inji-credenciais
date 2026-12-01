# Ajustes no compose do Inji Certify

Alterações feitas no clone de `inji-certify` (tag `v1.0.0-rc.1`, commit `f82cf82`) para os testes:

```bash
git clone --branch v1.0.0-rc.1 https://github.com/inji/inji-certify.git
cd inji-certify && git apply ../config-inji-certify/inji-certify.patch
cp ../config-inji-certify/aluno_identity_data.csv docker-compose/docker-compose-injistack/config/
mkdir -p docker-compose/docker-compose-injistack/context && cp ../config-inji-certify/aluno-context.json docker-compose/docker-compose-injistack/context/
```

- `inji-certify.patch`: credenciais do aluno no Certify, `did:web:emissor.poc.test`, emissor e verificador confiável no Mimoto, truststore e servidor de login simulado (`auth-stub`).
- `aluno_identity_data.csv`: dados de teste do aluno (modo CSV do Certify).
- `aluno-context.json`: `@context` JSON-LD próprio da credencial.

Certificado de teste de `https://emissor.poc.test` (não versionado), em `teste-verificacao/did-host/`:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout key.pem -out cert.pem \
  -subj "/CN=emissor.poc.test" -addext "subjectAltName=DNS:emissor.poc.test"
```

const fs = require('fs');
const path = require('path');
const express = require('express');

const ROOT = path.join(__dirname, '..');
const GAME_DIR = path.join(ROOT, 'Game');
const ROUTER_DIR = path.join(ROOT, 'router', 'game');

const HIDDEN = ['cookie', 'fingerprint'];
const ALWAYS_OPTIONAL = ['pid', 'packageId', 'server'];

function readParams(provider) {
  const match = provider.validate.toString().match(/^[^(]*\(\s*\{([^}]*)\}/);
  const names = match
    ? match[1].split(',').map((n) => n.split(/[:=]/)[0].trim()).filter(Boolean)
    : ['userId'];
  const optional = [...ALWAYS_OPTIONAL, ...(provider.optionalParams || [])];
  return names
    .filter((name) => !HIDDEN.includes(name))
    .map((name) => ({ name, required: !optional.includes(name) }));
}

function listEndpoints() {
  const providers = fs.readdirSync(GAME_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  const endpoints = [];

  for (const file of fs.readdirSync(ROUTER_DIR).filter((f) => f.endsWith('.js'))) {
    for (const { route } of require(path.join(ROUTER_DIR, file)).stack) {
      if (!route) continue;
      const [, slug, suffix] = route.path.split('/');
      const name = providers.find((p) => slug.endsWith(`-${p}`));
      if (!name) continue;

      const game = slug.slice(0, -(name.length + 1));
      const provider = require(path.join(GAME_DIR, name, `${game.replace(/-/g, '_')}.js`));
      endpoints.push({
        game,
        provider: name,
        type: suffix ? 'servers' : 'validate',
        method: 'GET',
        path: `/api/game${route.path}`,
        params: suffix ? [] : readParams(provider),
      });
    }
  }

  return endpoints.sort((a, b) => a.path.localeCompare(b.path));
}

function listProviders() {
  const map = new Map();
  for (const e of listEndpoints()) {
    if (!map.has(e.provider)) map.set(e.provider, new Set());
    map.get(e.provider).add(e.game);
  }
  return [...map.keys()].sort().map((provider) => ({
    provider,
    totalGames: map.get(provider).size,
    games: [...map.get(provider)],
    url: `/api/providers/${provider}`,
  }));
}

function buildSpec() {
  const paths = {};
  const get = (summary, tag, parameters = []) => ({
    get: {
      tags: [tag],
      summary,
      parameters,
      responses: { 200: { description: 'Sukses' }, default: { description: 'Gagal' } },
    },
  });
  const query = (p) => ({ name: p.name, in: 'query', required: p.required, schema: { type: 'string' } });

  paths['/api/providers'] = get('Daftar provider', 'info');
  paths['/api/providers/{provider}'] = get('Endpoint milik satu provider', 'info', [
    { name: 'provider', in: 'path', required: true, schema: { type: 'string', example: 'codashop' } },
  ]);
  paths['/api/endpoints'] = get('Semua endpoint', 'info', [query({ name: 'provider', required: false })]);

  for (const e of listEndpoints()) {
    const summary = e.type === 'servers' ? `Daftar server ${e.game}` : `Cek nickname ${e.game}`;
    paths[e.path] = get(summary, e.provider, e.params.map(query));
  }
  return { openapi: '3.0.3', info: { title: 'Game Nickname API', version: '1.0.0' }, paths };
}

const CDN = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';
const DOCS_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Check Nickname API</title>
  <link rel="stylesheet" href="${CDN}/swagger-ui.css">
</head>
<body>
  <div id="docs"></div>
  <script src="${CDN}/swagger-ui-bundle.js"></script>
  <script>SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#docs' });</script>
</body>
</html>`;

const notFound = (res) => res.status(404).json({ message: 'Provider tidak ditemukan', providers: listProviders().map((p) => p.provider) });

const router = express.Router();

router.get('/providers', (req, res) => {
  const providers = listProviders();
  res.json({ total: providers.length, providers });
});

router.get('/providers/:provider', (req, res) => {
  const endpoints = listEndpoints().filter((e) => e.provider === req.params.provider);
  if (!endpoints.length) return notFound(res);
  res.json({ provider: req.params.provider, total: endpoints.length, endpoints });
});

router.get('/endpoints', (req, res) => {
  const { provider } = req.query;
  const endpoints = listEndpoints().filter((e) => !provider || e.provider === provider);
  if (!endpoints.length) return notFound(res);
  res.json({ total: endpoints.length, endpoints });
});

router.get('/openapi.json', (req, res) => res.json(buildSpec()));
router.get('/docs', (req, res) => res.type('html').send(DOCS_HTML));

module.exports = router;
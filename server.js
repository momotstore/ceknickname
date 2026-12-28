const fs = require('fs');
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { statusOf } = require('./lib/response');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: '1mb' }));

app.use(
  '/api/game',
  rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ status: statusOf(429) }),
  })
);


function mountRouters(mountPath, subDir) {
  const dir = path.join(__dirname, 'router', subDir);
  if (!fs.existsSync(dir)) return;

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    app.use(mountPath, require(path.join(dir, file)));
  }
}

mountRouters('/api/game', 'game');
app.use('/api', require('./lib/openapi'));
app.get('/', (req, res) => res.redirect('/api/docs'));

app.use((req, res) =>
  res.status(404).json({
    status: { ...statusOf(404), message: 'Endpoint tidak ditemukan' },
  })
);

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      status: { ...statusOf(400), message: 'Format JSON tidak valid' },
    });
  }
  console.error(err);
  res.status(500).json({ status: statusOf(500) });
});

if (require.main === module) {
  const server = app.listen(PORT, () => console.log(`API berjalan di http://localhost:${PORT}`));

  const shutdown = (signal) => {
    console.log(`${signal} diterima, menutup server...`);
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = app;
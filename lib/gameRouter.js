const fs = require('fs');
const path = require('path');
const express = require('express');

const GAME_DIR = path.join(__dirname, '..', 'Game');

// Buat endpoint /<game>-<provider> dari setiap Game/<provider>/<file>.js
function createGameRouter(file) {
  const router = express.Router();
  const slug = file.replace(/_/g, '-');

  for (const entry of fs.readdirSync(GAME_DIR, { withFileTypes: true })) {
    const full = path.join(GAME_DIR, entry.name, `${file}.js`);
    if (!entry.isDirectory() || !fs.existsSync(full)) continue;

    const provider = require(full);
    router.get(`/${slug}-${entry.name}`, async (req, res, next) => {
      try {
        const result = await provider.validate(req.query);
        res.status(result.status.code).json(result);
      } catch (err) {
        next(err);
      }
    });
        // Hanya untuk provider yang punya daftar server
    if (provider.listServers) {
      router.get(`/${slug}-${entry.name}/servers`, async (req, res, next) => {
        try {
          const result = await provider.listServers();
          res.status(result.status.code).json(result);
        } catch (err) {
          next(err);
        }
      });
    }
  }

  return router;
}

module.exports = createGameRouter;

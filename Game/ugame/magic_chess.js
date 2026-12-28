const axios = require('axios');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Magic Chess');

const ENDPOINT = 'https://ugame.id/api/checkout/check-nickname';
const DEFAULT_PACKAGE_ID = 77;

const HEADERS = {
  host: 'ugame.id',
  'sec-ch-ua-platform': '"Android"',
  'user-agent':
    'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
  'sec-ch-ua': '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
  'content-type': 'application/json',
  'sec-ch-ua-mobile': '?1',
  accept: '*/*',
  origin: 'https://ugame.id',
  'x-requested-with': 'mark.via.gp',
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'cors',
  'sec-fetch-dest': 'empty',
  referer: 'https://ugame.id/games/magic-chess',
  'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
  cookie: 'ugame_recent=magic-chess.free-fire.mobile-legends.pubg-mobile',
  priority: 'u=1, i',
};

async function validateMagicChess(userId, options = {}) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const cleanZoneId = String(options.zoneId ?? '').trim();
  const packageId = Number(options.packageId ?? DEFAULT_PACKAGE_ID);

  const base = { userId: cleanUserId, zoneId: cleanZoneId, startedAt };

  if (!/^\d{5,20}$/.test(cleanUserId) || !/^\d{3,10}$/.test(cleanZoneId)) {
    return buildResponse({
      ...base,
      code: 400,
      error: {
        upstreamStatus: null,
        errorCode: null,
        errorMessage: 'userId dan zoneId wajib diisi dan berupa angka',
      },
    });
  }

  try {
    const res = await axios.post(
      ENDPOINT,
      {
        gameId: 'magic-chess',
        userId: cleanUserId,
        zoneId: cleanZoneId,
        packageId,
      },
      {
        headers: HEADERS,
        timeout: options.timeout || 15000,
        validateStatus: () => true,
      }
    );

    const body = res.data;
    const data = body?.data;
    const nickname = typeof data?.username === 'string' ? data.username.trim() : '';

    if (res.status === 200 && body?.ok === true && data?.success === true && nickname) {
      return buildResponse({
        ...base,
        code: 200,
        zoneId: cleanZoneId,
        region: data?.region ?? null,
        nickname,
      });
    }

    const code = res.status >= 400 ? res.status : 404;
    return buildResponse({
      ...base,
      code,
      error: {
        upstreamStatus: res.status,
        errorCode: data?.unsupported ? 'UNSUPPORTED' : body?.code ?? null,
        errorMessage: data?.message || body?.message || 'Nickname tidak ditemukan',
      },
    });
  } catch (err) {
    const isTimeout = err?.code === 'ECONNABORTED' || /timeout/i.test(err?.message || '');
    return buildResponse({
      ...base,
      code: isTimeout ? 504 : 503,
      error: {
        upstreamStatus: err?.response?.status ?? null,
        errorCode: err?.code ?? null,
        errorMessage: err?.message || 'Gagal menghubungi server ugame.id',
      },
    });
  }
}

module.exports = {
  validate: ({ userId, zoneId, packageId } = {}) =>
    validateMagicChess(userId, { zoneId, packageId }),
};

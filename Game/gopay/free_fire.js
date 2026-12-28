const axios = require('axios');
const { CookieJar } = require('tough-cookie');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Free Fire');

const BASE_URL = 'https://gopay.co.id/games/v1/order/prepare/FREEFIRE';
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

// Menyimpan cookie yang dikirim server, tidak perlu ditulis manual
const jar = new CookieJar();

async function validate({ userId }) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const base = { userId: cleanUserId, startedAt };

  if (!/^\d{1,25}$/.test(cleanUserId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'User ID wajib diisi dan hanya berupa angka' });
  }

  const url = `${BASE_URL}?userId=${cleanUserId}&zoneId=`;

  try {
    const cookie = await jar.getCookieString(url).catch(() => '');
    const response = await axios.get(url, {
      headers: {
        'user-agent': USER_AGENT,
        accept: '*/*',
        'accept-language': 'id-ID,id;q=0.9',
        'content-type': 'application/json',
        referer: 'https://gopay.co.id/games/free-fire',
        'x-client': 'web-mobile',
        'x-timestamp': String(Date.now()),
        ...(cookie && { cookie }),
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    for (const item of response.headers['set-cookie'] || []) {
      await jar.setCookie(item, url).catch(() => {});
    }

    const { status, data: body } = response;
    const nickname = typeof body?.data === 'string' ? body.data.trim() : '';

    if (status === 200 && body?.message === 'Success' && nickname) {
      return buildResponse({ ...base, code: 200, nickname });
    }

    let code = status;
    if (status === 200) code = 404;
    else if (status < 400) code = 502;

    return buildResponse({
      ...base,
      code,
      upstreamStatus: status,
      errorMessage: body?.message ?? null,
    });
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({ ...base, code, errorCode: err.code ?? null, errorMessage: err.message });
  }
}

module.exports = { validate };

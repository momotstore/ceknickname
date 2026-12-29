const axios = require('axios');
const { CookieJar } = require('tough-cookie');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Mobile Legends');

const BASE_URL = 'https://gopay.co.id/games/v1/order/user-account';
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

// Menyimpan cookie yang dikirim server, tidak perlu ditulis manual
const jar = new CookieJar();

async function validate({ userId, zoneId }) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const cleanZoneId = String(zoneId ?? '').trim();
  const base = { userId: cleanUserId, zoneId: cleanZoneId, startedAt };

  if (!/^\d{1,25}$/.test(cleanUserId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'User ID wajib diisi dan hanya berupa angka' });
  }

  if (!/^\d{1,10}$/.test(cleanZoneId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'Zone ID wajib diisi dan hanya berupa angka' });
  }

  const payload = {
    code: 'MOBILE_LEGENDS',
    data: {
      userId: cleanUserId,
      zoneId: cleanZoneId,
    },
  };

  try {
    const cookie = await jar.getCookieString(BASE_URL).catch(() => '');
    const response = await axios.post(BASE_URL, payload, {
      headers: {
        'user-agent': USER_AGENT,
        accept: '*/*',
        'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        'content-type': 'application/json',
        origin: 'https://gopay.co.id',
        referer: 'https://gopay.co.id/games/mobile-legends-bang-bang',
        'x-client': 'web-mobile',
        'x-captcha-token': '',
        'x-timestamp': String(Date.now()),
        ...(cookie && { cookie }),
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    for (const item of response.headers['set-cookie'] || []) {
      await jar.setCookie(item, BASE_URL).catch(() => {});
    }

    const { status, data: body } = response;
    const nickname = typeof body?.data?.username === 'string' ? body.data.username.trim() : '';
    const region = typeof body?.data?.countryOrigin === 'string' ? body.data.countryOrigin.trim().toUpperCase() : null;

    if ((status === 200 || status === 201) && body?.message === 'Success' && nickname) {
      return buildResponse({ ...base, code: 200, nickname, region });
    }

    let code = status;
    if (status === 200 || status === 201) code = 404;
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

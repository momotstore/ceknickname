const { createResponder } = require('../../lib/response');
const axios = require('axios');
const { CookieJar } = require('tough-cookie');

const buildResponse = createResponder('Mobile Legends: Bang Bang');

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

const DEFAULT_DEVICE_ID = '782d5224-a91e-4406-afa4-7c7c0aa3111f';

function safeDecodeURIComponent(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    return decodeURIComponent(value.replace(/\+/g, '%20'));
  } catch (_) {
    return value;
  }
}

async function validateMobileLegends(userId, zoneId, options = {}) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const cleanZoneId = String(zoneId ?? '').trim();
  const base = { userId: cleanUserId, zoneId: cleanZoneId, startedAt };

  if (!/^\d+$/.test(cleanUserId) || !/^\d+$/.test(cleanZoneId)) {
    return buildResponse({
      ...base,
      code: 400,
      errorMessage: 'User ID dan Zone ID wajib diisi dan hanya berupa angka',
    });
  }

  try {
    const jar = options.cookieJar || new CookieJar();
    const url = 'https://order-sg.codashop.com/validate';

    const payload = {
      country: options.country || 'ID',
      voucherTypeName: options.voucherTypeName || '9177-MOBILE_LEGENDS',
      whiteLabelId: String(options.whiteLabelId ?? '0'),
      deviceId: options.deviceId || DEFAULT_DEVICE_ID,
      userId: cleanUserId,
      zoneId: cleanZoneId,
    };

    const headers = {
      'sec-ch-ua-platform': '"Android"',
      'sec-ch-ua': '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
      'sec-ch-ua-mobile': '?1',
      'user-agent': options.userAgent || DEFAULT_USER_AGENT,
      accept: 'application/json, text/plain, */*',
      'content-type': 'application/json',
      origin: 'https://www.codashop.com',
      'x-requested-with': 'mark.via.gp',
      'sec-fetch-site': 'same-site',
      'sec-fetch-mode': 'cors',
      'sec-fetch-dest': 'empty',
      referer: 'https://www.codashop.com/',
      'accept-language': options.acceptLanguage ?? '',
      priority: 'u=1, i',
    };

    const existingCookies = await jar.getCookieString(url).catch(() => '');
    if (existingCookies) {
      headers.cookie = existingCookies;
    }

    const response = await axios.post(url, payload, {
      headers,
      timeout: options.timeout || 15000,
      validateStatus: () => true,
    });

    const setCookieHeaders = response.headers['set-cookie'];
    if (Array.isArray(setCookieHeaders)) {
      for (const cookieStr of setCookieHeaders) {
        await jar.setCookie(cookieStr, url).catch(() => {});
      }
    }

    const data = response.data || {};
    const rawUsername = data?.result?.username ?? null;
    const nickname = rawUsername ? safeDecodeURIComponent(rawUsername) : null;
    const upstream = {
      upstreamStatus: response.status,
      errorCode: data?.errorCode ?? data?.RESULT_CODE ?? null,
      errorMessage: data?.errorMsg ?? data?.message ?? null,
    };

    if (response.status === 200 && nickname) {
      return buildResponse({ ...base, code: 200, nickname });
    }

    // HTTP 200 tanpa nickname dianggap gagal (akun tidak ditemukan).
    // Status 2xx/3xx lain dianggap respons tidak valid.
    let code = response.status;
    if (response.status === 200) code = 404;
    else if (response.status < 400) code = 502;

    return buildResponse({ ...base, ...upstream, code });
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({
      ...base,
      code,
      errorCode: err.code ?? null,
      errorMessage: err.message,
    });
  }
}

// Kontrak provider: validate(query)
module.exports = {
  validate: ({ userId, zoneId }) => validateMobileLegends(userId, zoneId),
};

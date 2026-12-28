const { createResponder } = require('../../lib/response');

const CHECK_ID_URL = 'https://apis.vcgamers.com/api/product/check-id';
const CHECK_EMAIL_URL = 'https://apis.vcgamers.com/api/transaction/guest/check-email';
const DEFAULT_TIMEOUT_MS = 15000;

const DEFAULT_CONFIG = {
  checkProvider: 'noircheck',
  providerCode: 'zenless-zone-zero',
  categoryId: '7864c918-0ab6-4b4f-aa10-3f0781e7895d',
  brandId: '75c8c563-3441-42f0-8dd1-779140b4c8ed',
  comparedValue: 'Inter-Knot Membership',
  defaultRegion: 'Asia',
  fingerprint: 'd3126e274657e97ac22605ec73eb3977daa21c7377bc04590539c9d70bea4c8d',
};

const respond = createResponder('Zenless Zone Zero');

function normalizeServer(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return DEFAULT_CONFIG.defaultRegion;
  const map = {
    asia: 'Asia',
    america: 'America',
    europe: 'Europe',
    'tw, hk, mo': 'TW, HK, MO',
    tw_hk_mo: 'TW, HK, MO',
  };
  return map[raw.toLowerCase()] || raw;
}

function buildHeaders(cookie, fingerprint) {
  const headers = {
    host: 'apis.vcgamers.com',
    'sec-ch-ua-platform': '"Android"',
    'user-device': 'Browser',
    'user-runtime': 'browser',
    'sec-ch-ua': '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
    'x-device-fingerprint': fingerprint || process.env.VCGAMERS_FINGERPRINT || DEFAULT_CONFIG.fingerprint,
    'sec-ch-ua-mobile': '?1',
    'user-agent':
      'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
    accept: 'application/json, text/plain, */*',
    'content-type': 'application/json',
    origin: 'https://www.vcgamers.com',
    'x-requested-with': 'mark.via.gp',
    'sec-fetch-site': 'same-site',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    priority: 'u=1, i',
  };

  const resolvedCookie = cookie || process.env.VCGAMERS_COOKIE;
  if (resolvedCookie) headers.cookie = resolvedCookie;
  return headers;
}

function parseJsonBody(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function checkEmail(email, { cookie, fingerprint, recaptchaToken = '' } = {}) {
  const target = String(email ?? '').trim();
  if (!target) {
    return { ok: false, error: 'email wajib diisi' };
  }

  try {
    const response = await fetch(CHECK_EMAIL_URL, {
      method: 'POST',
      headers: buildHeaders(cookie, fingerprint),
      body: JSON.stringify({
        email: target,
        recaptcha_token: recaptchaToken,
        recaptcha_version: 'turnstile',
      }),
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    const rawText = await response.text();
    const parsed = parseJsonBody(rawText);
    return {
      ok: response.ok && Number(parsed?.code) === 200,
      status: response.status,
      data: parsed?.data ?? parsed ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      error: err?.message || 'Gagal cek email',
    };
  }
}

async function validate({ userId, zoneId, server, cookie, fingerprint } = {}) {
  const startedAt = Date.now();
  const uid = String(userId ?? '').trim();
  const region = normalizeServer(zoneId ?? server);

  if (!uid) {
    return respond({
      code: 400,
      userId: null,
      zoneId: region,
      startedAt,
      errorCode: 'MISSING_USER_ID',
      errorMessage: 'userId wajib diisi',
    });
  }

  const payload = {
    check_provider: DEFAULT_CONFIG.checkProvider,
    provider_code: DEFAULT_CONFIG.providerCode,
    category_id: DEFAULT_CONFIG.categoryId,
    brand_id: DEFAULT_CONFIG.brandId,
    values: [
      { key: 'user_id', value: uid },
      { key: 'additional_id', value: ` ${region}` },
    ],
    compared_value: DEFAULT_CONFIG.comparedValue,
  };

  let response;
  try {
    response = await fetch(CHECK_ID_URL, {
      method: 'POST',
      headers: buildHeaders(cookie, fingerprint),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return respond({
      code: isTimeout ? 504 : 503,
      userId: uid,
      zoneId: region,
      startedAt,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      errorMessage: err?.message || 'Gagal menghubungi server VCGamers',
    });
  }

  const rawText = await response.text();
  const parsed = parseJsonBody(rawText);

  if (!response.ok) {
    return respond({
      code: response.status === 403 || response.status === 429 ? response.status : 502,
      userId: uid,
      zoneId: region,
      startedAt,
      upstreamStatus: response.status,
      errorCode: 'UPSTREAM_HTTP_ERROR',
      errorMessage: parsed?.message || rawText.slice(0, 200) || `HTTP ${response.status}`,
    });
  }

  if (!parsed || typeof parsed !== 'object') {
    return respond({
      code: 502,
      userId: uid,
      zoneId: region,
      startedAt,
      upstreamStatus: response.status,
      errorCode: 'INVALID_JSON',
      errorMessage: 'Respons VCGamers bukan JSON valid',
    });
  }

  const info = parsed.data || {};
  const nickname =
    typeof info.username === 'string' && info.username.trim()
      ? info.username.trim()
      : typeof info.result === 'string' && info.result.trim()
        ? info.result.trim()
        : null;

  if (Number(parsed.code) !== 200 || info.status === false || !nickname) {
    return respond({
      code: 404,
      userId: uid,
      zoneId: info.region || region,
      startedAt,
      upstreamStatus: response.status,
      errorCode: String(parsed.code ?? 'NOT_FOUND'),
      errorMessage: parsed.message || 'Akun tidak ditemukan',
    });
  }

  return respond({
    code: 200,
    userId: String(info.account_id || uid),
    zoneId: info.region || region,
    nickname,
    startedAt,
  });
}

module.exports = {
  optionalParams: ['zoneId'],
  validate,
  checkEmail,
};

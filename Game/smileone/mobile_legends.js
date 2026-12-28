const { createResponder } = require('../../lib/response');

const CHECK_ROLE_URL = 'https://www.smile.one/merchant/mobilelegends/checkrole';
const REFERER_URL = 'https://www.smile.one/merchant/mobilelegends';
const DEFAULT_PID = '25';
const DEFAULT_TIMEOUT_MS = 15000;

const respond = createResponder('Mobile Legends');

function buildHeaders(cookie) {
  const headers = {
    host: 'www.smile.one',
    'sec-ch-ua-platform': '"Android"',
    'x-requested-with': 'XMLHttpRequest',
    'user-agent':
      'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
    accept: 'application/json, text/javascript, */*; q=0.01',
    'sec-ch-ua': '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
    'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'sec-ch-ua-mobile': '?1',
    origin: 'https://www.smile.one',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
    referer: REFERER_URL,
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    priority: 'u=1, i',
  };

  const resolvedCookie = cookie || process.env.SMILEONE_COOKIE;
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

async function validate({ userId, zoneId, pid, cookie } = {}) {
  const startedAt = Date.now();
  const uid = String(userId ?? '').trim();
  const zid = String(zoneId ?? '').trim();

  if (!uid || !zid) {
    return respond({
      code: 400,
      userId: uid || null,
      zoneId: zid || null,
      startedAt,
      errorCode: 'MISSING_PARAMS',
      errorMessage: 'userId dan zoneId wajib diisi',
    });
  }

  const body = new URLSearchParams({
    user_id: uid,
    zone_id: zid,
    pid: String(pid || process.env.SMILEONE_PID || DEFAULT_PID).trim(),
    checkrole: '1',
    pay_methond: '',
    channel_method: '',
  }).toString();

  let response;
  try {
    response = await fetch(CHECK_ROLE_URL, {
      method: 'POST',
      headers: buildHeaders(cookie),
      body,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return respond({
      code: isTimeout ? 504 : 503,
      userId: uid,
      zoneId: zid,
      startedAt,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      errorMessage: err?.message || 'Gagal menghubungi server Smile.one',
    });
  }

  const rawText = await response.text();
  const data = parseJsonBody(rawText);

  if (!response.ok) {
    return respond({
      code: response.status === 403 || response.status === 429 ? response.status : 502,
      userId: uid,
      zoneId: zid,
      startedAt,
      upstreamStatus: response.status,
      errorCode: 'UPSTREAM_HTTP_ERROR',
      errorMessage: data?.message || rawText.slice(0, 200) || `HTTP ${response.status}`,
    });
  }

  if (!data || typeof data !== 'object') {
    return respond({
      code: 502,
      userId: uid,
      zoneId: zid,
      startedAt,
      upstreamStatus: response.status,
      errorCode: 'INVALID_JSON',
      errorMessage: 'Respons Smile.one bukan JSON valid (kemungkinan tantangan Cloudflare/cookie expired)',
    });
  }

  const nickname = typeof data.username === 'string' && data.username.trim() ? data.username.trim() : null;
  if (Number(data.code) !== 200 || !nickname) {
    return respond({
      code: 404,
      userId: uid,
      zoneId: zid,
      startedAt,
      upstreamStatus: response.status,
      errorCode: String(data.code ?? 'NOT_FOUND'),
      errorMessage: data.message || 'Akun tidak ditemukan',
    });
  }

  return respond({
    code: 200,
    userId: uid,
    zoneId: zid,
    nickname,
    startedAt,
  });
}

module.exports = { validate };

const crypto = require('crypto');
const axios = require('axios');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Where Winds Meet');

const ENDPOINT_BASE = 'https://pay.neteasegames.com/gameclub/wherewindsmeet';
const DEFAULT_DEVICE_ID = '208134903109670622';
const DEFAULT_CLIENT_VERSION = '1.15.11';

function buildHeaders(traceId) {
  return {
    host: 'pay.neteasegames.com',
    'sec-ch-ua-platform': '"Android"',
    'x-task-id': `transid=${traceId},uni_transaction_id=default`,
    accept: 'application/json, text/plain, */*',
    'sec-ch-ua': '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
    'user-agent':
      'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
    'sec-ch-ua-mobile': '?1',
    'x-requested-with': 'mark.via.gp',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
    referer: 'https://pay.neteasegames.com/wherewindsmeet/topup?c=m2.72en.web',
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    priority: 'u=1, i',
    cookie:
      '__stripe_mid=909dde68-169b-4ca1-8c43-6a022d3aaea55bdb67; __stripe_sid=dd66698b-bc1f-466a-aa4c-177052fae05166b827',
  };
}

async function validateWhereWindsMeet(userId, options = {}) {
  const startedAt = Date.now();
  const cleanRoleId = String(userId ?? '').trim();
  const hostId =
    options.zoneId === undefined || options.zoneId === null || String(options.zoneId).trim() === ''
      ? '-1'
      : String(options.zoneId).trim();

  const base = { userId: cleanRoleId, startedAt };

  if (!/^\d{5,20}$/.test(cleanRoleId)) {
    return buildResponse({
      ...base,
      code: 400,
      error: {
        upstreamStatus: null,
        errorCode: null,
        errorMessage: 'Role ID / User ID wajib diisi dan hanya berupa angka',
      },
    });
  }

  const traceId = crypto.randomUUID();
  const timestamp = String(Date.now());
  const url = `${ENDPOINT_BASE}/${encodeURIComponent(hostId)}/login-role`;

  try {
    const res = await axios.get(url, {
      params: {
        deviceid: DEFAULT_DEVICE_ID,
        traceid: traceId,
        timestamp,
        gc_client_version: DEFAULT_CLIENT_VERSION,
        roleid: cleanRoleId,
        client_type: 'gameclub',
      },
      headers: buildHeaders(traceId),
      timeout: options.timeout || 15000,
      validateStatus: () => true,
    });

    const body = res.data;
    const data = body?.data;
    const nickname = typeof data?.rolename === 'string' ? data.rolename.trim() : '';
    const resolvedZoneId =
      data?.hostid !== undefined && data?.hostid !== null
        ? String(data.hostid)
        : data?.ship_hostid !== undefined && data?.ship_hostid !== null
          ? String(data.ship_hostid)
          : hostId === '-1'
            ? null
            : hostId;

    if (res.status === 200 && body?.code === '0000' && nickname) {
      return buildResponse({
        ...base,
        code: 200,
        zoneId: resolvedZoneId,
        nickname,
      });
    }

    const isNotFound = body?.code && body.code !== '0000';
    return buildResponse({
      ...base,
      code: isNotFound ? 404 : res.status >= 400 ? res.status : 502,
      error: {
        upstreamStatus: res.status,
        errorCode: body?.code ?? null,
        errorMessage: body?.msg || 'Role tidak ditemukan',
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
        errorMessage: err?.message || 'Gagal menghubungi server NetEase',
      },
    });
  }
}

module.exports = {
  optionalParams: ['zoneId'],
  validate: ({ userId, zoneId } = {}) => validateWhereWindsMeet(userId, { zoneId }),
};
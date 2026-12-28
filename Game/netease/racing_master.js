const axios = require('axios');
const crypto = require('crypto');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Racing Master');

const BASE_URL = 'https://pay.neteasegames.com/gameclub/racingmastersea';
const DEFAULT_HOST_ID = '4000'; // server SEA
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

async function validate({ userId, zoneId }) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const hostId = String(zoneId ?? '').trim() || DEFAULT_HOST_ID;
  const base = { userId: cleanUserId, zoneId: hostId, startedAt };

  if (!/^\d{1,20}$/.test(cleanUserId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'userId wajib diisi dan hanya berupa angka' });
  }
  if (!/^\d{1,10}$/.test(hostId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'zoneId hanya berupa angka' });
  }

  const traceId = crypto.randomUUID();

  try {
    const { status, data: body } = await axios.get(`${BASE_URL}/${hostId}/login-role`, {
      params: {
        deviceid: String(crypto.randomInt(1e14, 2e14)),
        traceid: traceId,
        timestamp: Date.now(),
        gc_client_version: '1.15.11',
        roleid: cleanUserId,
        client_type: 'gameclub',
      },
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/json, text/plain, */*',
        referer: 'https://pay.neteasegames.com/racingmastersea/topup',
        'x-task-id': `transid=${traceId},uni_transaction_id=default`,
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    // Hanya nickname yang diteruskan, data akun lain diabaikan
    const nickname = body?.data?.rolename;
    if (status === 200 && body?.code === '0000' && nickname) {
      return buildResponse({ ...base, code: 200, nickname });
    }

    let code = 404;
    if (status >= 400) code = status;
    else if (!body?.code) code = 502;

    return buildResponse({
      ...base,
      code,
      upstreamStatus: status,
      errorCode: body?.code ?? null,
      errorMessage: body?.msg || 'Akun tidak ditemukan',
    });
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({ ...base, code, errorCode: err.code ?? null, errorMessage: err.message });
  }
}

module.exports = { validate, optionalParams: ['zoneId'] };
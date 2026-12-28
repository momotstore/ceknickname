const axios = require('axios');
const crypto = require('crypto');
const { createResponder, statusOf } = require('../../lib/response');

const buildResponse = createResponder('LifeAfter');

const BASE_URL = 'https://pay.neteasegames.com/gameclub/lifeafter';
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

// userId = Role ID, zoneId = ID server (hostid)
async function validate({ userId, zoneId }) {
  const startedAt = Date.now();
  const roleId = String(userId ?? '').trim();
  const hostId = String(zoneId ?? '').trim();
  const base = { userId: roleId, zoneId: hostId, startedAt };

  if (!/^\d{1,20}$/.test(roleId) || !/^\d{6}$/.test(hostId)) {
    return buildResponse({
      ...base,
      code: 400,
      errorMessage: 'userId (Role ID) wajib angka dan zoneId (ID server) wajib 6 digit',
    });
  }

  const traceId = crypto.randomUUID();

  try {
    const response = await axios.get(`${BASE_URL}/${hostId}/login-role`, {
      params: {
        deviceid: String(crypto.randomInt(1e14, 2e14)),
        traceid: traceId,
        timestamp: Date.now(),
        gc_client_version: '1.15.11',
        roleid: roleId,
        client_type: 'gameclub',
      },
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/json, text/plain, */*',
        'accept-language': 'id-ID,id;q=0.9',
        referer: 'https://pay.neteasegames.com/lifeafter/id/topup',
        'x-task-id': `transid=${traceId},uni_transaction_id=default`,
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    const { status, data: body } = response;
    const nickname = body?.data?.rolename;

    if (status === 200 && body?.code === '0000' && nickname) {
      // Hanya nickname yang diteruskan, data akun lainnya diabaikan
      return buildResponse({ ...base, code: 200, nickname });
    }

    let code = status;
    if (status === 200) code = 404;
    else if (status < 400) code = 502;

    return buildResponse({
      ...base,
      code,
      upstreamStatus: status,
      errorCode: body?.code ?? null,
      errorMessage: body?.msg ?? null,
    });
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({ ...base, code, errorCode: err.code ?? null, errorMessage: err.message });
  }
}

const SERVERS_URL = 'https://pay.neteasegames.com/gameclub/servers/lifeafter';
const CACHE_TTL = 60 * 60 * 1000; // 1 jam
let cache = { expires: 0, servers: [] };

function serverResponse(code, servers = [], errorMessage = null) {
  const success = code === 200;
  return {
    Game: 'LifeAfter',
    Developer: 'Ars Digital',
    Email: 'ars.digital@gmail.com',
    status: {
      ...statusOf(code),
      ...(success && { message: 'Sukses, daftar server ditemukan' }),
    },
    total: servers.length,
    servers,
    error: success ? null : { errorMessage },
    timestamp: new Date().toISOString(),
  };
}

async function listServers() {
  if (Date.now() < cache.expires) return serverResponse(200, cache.servers);

  const traceId = crypto.randomUUID();

  try {
    const response = await axios.get(SERVERS_URL, {
      params: {
        deviceid: String(crypto.randomInt(1e14, 2e14)),
        traceid: traceId,
        timestamp: Date.now(),
        gc_client_version: '1.15.11',
        client_type: 'gameclub',
      },
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/json, text/plain, */*',
        referer: 'https://pay.neteasegames.com/lifeafter/id/topup',
        'x-task-id': `transid=${traceId},uni_transaction_id=default`,
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    const { status, data: body } = response;

    if (status !== 200 || body?.code !== '0000' || !Array.isArray(body.data)) {
      const code = status >= 400 ? status : 502;
      return serverResponse(code, [], body?.msg || `Respons tidak valid (HTTP ${status})`);
    }

    const servers = body.data.map((s) => ({ zoneId: String(s.hostid), name: s.hostname }));
    cache = { expires: Date.now() + CACHE_TTL, servers };

    return serverResponse(200, servers);
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return serverResponse(code, [], err.message);
  }
}

module.exports = { validate, listServers };
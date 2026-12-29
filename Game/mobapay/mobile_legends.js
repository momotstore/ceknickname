const axios = require('axios');
const { CookieJar } = require('tough-cookie');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Mobile Legends');

const BASE_URL = 'https://api.mobapay.com/api/app_shop';
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

const FIRST_TOPUP_TARGETS = [
  { nominal: 50, sku: 'com.moonton.diamond_mt_id_50', title: '50+50' },
  { nominal: 150, sku: 'com.moonton.diamond_mt_id_150', title: '150+150' },
  { nominal: 250, sku: 'com.moonton.diamond_mt_id_250', title: '250+250' },
  { nominal: 500, sku: 'com.moonton.diamond_mt_id_500', title: '500+500' },
];

// Menyimpan cookie yang dikirim server, tidak perlu ditulis manual
const jar = new CookieJar();

function parseFirstTopUp(body) {
  const shopInfo = body?.data?.shop_info;
  const shelves = Array.isArray(shopInfo?.shelf_location) ? shopInfo.shelf_location : [];
  const shelfGoods = shelves.flatMap((shelf) => (Array.isArray(shelf?.goods) ? shelf.goods : []));
  const mainGoods = Array.isArray(shopInfo?.good_list) ? shopInfo.good_list : [];
  const allGoods = [...shelfGoods, ...mainGoods];

  return FIRST_TOPUP_TARGETS.map(({ nominal, sku, title }) => {
    const item = allGoods.find(
      (g) => g?.sku === sku || String(g?.title ?? '').trim() === title
    );

    if (!item) {
      return { nominal, title, available: null };
    }

    return {
      nominal,
      title,
      available: !Boolean(item?.goods_limit?.reached_limit),
    };
  });
}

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

  try {
    const cookie = await jar.getCookieString(BASE_URL).catch(() => '');
    const response = await axios.get(BASE_URL, {
      params: {
        app_id: '100000',
        game_user_key: cleanUserId,
        game_server_key: cleanZoneId,
        country: 'ID',
        language: 'id',
        network: '',
        net: '',
        coupon_id: '',
        shop_id: '',
      },
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/json, text/plain, */*',
        'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        origin: 'https://www.mobapay.com',
        referer: 'https://www.mobapay.com/',
        'x-lang': 'id',
        'x-token': '',
        'x-request-start': String(Date.now()),
        ...(cookie && { cookie }),
      },
      timeout: 15000,
      validateStatus: () => true,
    });

    for (const item of response.headers['set-cookie'] || []) {
      await jar.setCookie(item, BASE_URL).catch(() => {});
    }

    const { status, data: body } = response;
    const userInfo = body?.data?.user_info;
    const nickname = typeof userInfo?.user_name === 'string' ? userInfo.user_name.trim() : '';

    if (status === 200 && body?.code === 0 && userInfo?.code === 0 && nickname) {
      const firstTopUp = parseFirstTopUp(body);
      return buildResponse({ ...base, code: 200, nickname, firstTopUp });
    }

    let code = status;
    if (status === 200) code = 404;
    else if (status < 400) code = 502;

    return buildResponse({
      ...base,
      code,
      upstreamStatus: status,
      errorMessage: userInfo?.message || body?.message || null,
    });
  } catch (err) {
    let code = 500;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({ ...base, code, errorCode: err.code ?? null, errorMessage: err.message });
  }
}

module.exports = { validate };

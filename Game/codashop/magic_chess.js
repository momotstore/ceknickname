const axios = require('axios');
const crypto = require('crypto');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Magic Chess: Go Go');

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

const SHOP_API = 'https://shopapi.codashop.com/productPage';
const ORDER_URL = 'https://order-sg.codashop.com/initPayment.action';
const PAGE_URL = 'https://www.codashop.com/id-id/magic-chess-go-go';
const PRODUCT_PATH = '/id/magic-chess-go-go';
const PAYMENT_CHANNEL_ID = 227; // GoPay

const PRODUCT = {
  gvtId: '1124',
  lvtId: '12777',
  voucherTypeId: '914',
  voucherTypeName: '106-MAGIC_CHESS',
};

class UpstreamError extends Error {
  constructor(code, message, upstreamStatus = 200, errorCode = null) {
    super(message);
    Object.assign(this, { code, upstreamStatus, errorCode });
  }
}

async function post(url, body, headers) {
  const res = await axios.post(url, body, { headers, timeout: 15000, validateStatus: () => true });
  if (res.status !== 200) {
    const code = res.status >= 400 ? res.status : 502;
    throw new UpstreamError(code, res.data?.errorMsg || res.data?.message || `HTTP ${res.status}`, res.status);
  }
  return res.data;
}

// Format "n": dd/mm/yyyy-HHMM (WIB)
function orderStamp() {
  const d = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const p = (v) => String(v).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

function extractNickname(data) {
  const direct = data?.confirmationFields?.username;
  if (direct) return direct;
  try {
    return JSON.parse(decodeURIComponent(data.result)).username || null;
  } catch (_) {
    return null;
  }
}

async function validate({ userId, zoneId }) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const cleanZoneId = String(zoneId ?? '').trim();
  const base = { userId: cleanUserId, zoneId: cleanZoneId, startedAt };

  if (!/^\d{1,10}$/.test(cleanUserId) || !/^\d{1,5}$/.test(cleanZoneId)) {
    return buildResponse({
      ...base,
      code: 400,
      errorMessage: 'userId dan zoneId wajib diisi dan hanya berupa angka',
    });
  }

  const deviceId = crypto.randomUUID();
  const checkoutId = crypto.randomUUID();
  const headers = {
    'user-agent': USER_AGENT,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'id-ID',
    origin: 'https://www.codashop.com',
    referer: 'https://www.codashop.com/',
    'x-whitelabel-id': '0',
    'x-session-country2name': 'ID',
    'x-session-key': '',
    'x-xsrf-token': '',
    'x-expt-context': JSON.stringify({
      ns: 'codashop',
      fullUrl: PAGE_URL,
      deviceId,
      checkoutId,
      country: 'ID',
      platformId: 2,
    }),
  };
  const jsonHeaders = { ...headers, 'content-type': 'application/json' };

  try {
    // 1. Daftar SKU dan pageLockToken untuk akun ini
    const info = await post(
      `${SHOP_API}/dynamicSkuInfo`,
      {
        deviceId,
        whitelabelId: 0,
        userId: cleanUserId,
        serverId: cleanZoneId,
        characterId: '',
        worldId: '',
        locale: 'id-id',
        productPath: PRODUCT_PATH,
      },
      jsonHeaders
    );

    const sku = info?.skus?.find(
      (s) => !s.IsPackage && s.pricing?.paymentChannelPrices?.[PAYMENT_CHANNEL_ID]?.isEnabled
    );
    if (!info?.pageLockToken || !sku) {
      throw new UpstreamError(502, 'Data produk tidak lengkap');
    }
    const pricePoint = sku.pricing.paymentChannelPrices[PAYMENT_CHANNEL_ID];

    // 2. Token order
    const token = await post(
      `${SHOP_API}/createOrderToken`,
      {
        pageLockToken: info.pageLockToken,
        productPath: PRODUCT_PATH,
        skuId: sku.Id,
        paymentChannelId: PAYMENT_CHANNEL_ID,
        whitelabelId: 0,
      },
      jsonHeaders
    );
    if (!token?.dynamicSkuToken || !token?.pricePointToken) {
      throw new UpstreamError(502, 'Token order tidak diterima');
    }

    // 3. Konfirmasi order (berisi nickname), tanpa pembayaran
    const form = new URLSearchParams({
      ...PRODUCT,
      n: orderStamp(),
      'order.data.profile': Buffer.from('{"name":"","dateofbirth":"","id_no":""}').toString('base64'),
      'user.userId': cleanUserId,
      'user.zoneId': cleanZoneId,
      exUserInfo: cleanZoneId,
      'voucherPricePoint.id': String(pricePoint.id),
      'voucherPricePoint.price': String(pricePoint.price),
      'voucherPricePoint.variablePrice': '0',
      absoluteUrl: PAGE_URL,
      checkoutId,
      deviceId,
      pcId: String(PAYMENT_CHANNEL_ID),
      shopLang: 'id_ID',
      isReferredUser: 'false',
      isRiskCheckingEnabled: 'false',
      userEmailConsent: 'false',
      userMarketingConsent: 'false',
      userMobileConsent: 'false',
      userSessionId: crypto.randomUUID(),
      userVariablePrice: '0',
      dynamicSkuToken: token.dynamicSkuToken,
      pricePointDynamicSkuToken: token.pricePointToken,
      pricingEngineToken: token.pricingEngineToken || '',
    });

    const data = await post(ORDER_URL, form.toString(), {
      ...headers,
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
    });

    const nickname = extractNickname(data);
    if (data?.success === true && nickname) {
      return buildResponse({ ...base, code: 200, nickname });
    }

    throw new UpstreamError(404, data?.errorMsg || 'Nickname tidak ditemukan', 200, data?.errorCode || null);
  } catch (err) {
    let code = 500;
    if (err instanceof UpstreamError) code = err.code;
    else if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') code = 504;
    else if (err.request) code = 503;

    return buildResponse({
      ...base,
      code,
      upstreamStatus: err.upstreamStatus ?? null,
      errorCode: err.errorCode ?? err.code ?? null,
      errorMessage: err.message,
    });
  }
}

module.exports = { validate };
const { createResponder } = require('../../lib/response');
const axios = require('axios');
const crypto = require('crypto');

const buildResponse = createResponder('Free Fire');

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

const SHOP_API = 'https://shopapi.codashop.com';
const ORDER_URL = 'https://order-sg.codashop.com/initPayment.action';
const PRODUCT_PATH = '/id/free-fire';
const PAGE_URL = 'https://www.codashop.com/id-id/free-fire';
const PAYMENT_CHANNEL_ID = 227; // GoPay

class UpstreamError extends Error {
  constructor(code, message, upstreamStatus = null, errorCode = null) {
    super(message);
    Object.assign(this, { code, upstreamStatus, errorCode });
  }
}

async function post(url, body, headers, timeout) {
  const res = await axios.post(url, body, { headers, timeout, validateStatus: () => true });
  if (res.status !== 200) {
    const code = res.status >= 400 ? res.status : 502;
    throw new UpstreamError(code, res.data?.errorMsg || res.data?.message || `HTTP ${res.status} dari ${url}`, res.status);
  }
  return res.data;
}

// Format "n" mengikuti rekaman: dd/mm/yyyy-HHMM (WIB)
function orderStamp() {
  const d = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const p = (v) => String(v).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

function extractNickname(data) {
  const direct = data?.confirmationFields?.roles?.[0]?.role; // sudah ter-decode
  if (direct) return direct;
  try {
    const result = JSON.parse(decodeURIComponent(String(data?.result).replace(/\+/g, '%20')));
    return result?.roles?.[0]?.role || null;
  } catch (_) {
    return null;
  }
}

async function validateFreeFire(userId, options = {}) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const base = { userId: cleanUserId, startedAt };

  if (!/^\d{1,25}$/.test(cleanUserId)) {
    return buildResponse({
      ...base,
      code: 400,
      error: { upstreamStatus: null, errorCode: null, errorMessage: 'User ID wajib diisi dan hanya berupa angka' },
    });
  }

  const timeout = options.timeout || 15000;
  const deviceId = options.deviceId || crypto.randomUUID();
  const checkoutId = crypto.randomUUID();

  const headers = {
    'user-agent': options.userAgent || USER_AGENT,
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
    // 1. Ambil data produk dan pageLockToken terbaru
    const page = await post(
      `${SHOP_API}/productPage`,
      { productPath: PRODUCT_PATH, locale: 'id-id', whitelabelId: 0 },
      jsonHeaders,
      timeout
    );

    const info = page?.productInfo;
    const sku = page?.skus?.find((s) => s.pricing?.paymentChannelPrices?.[PAYMENT_CHANNEL_ID]);
    if (!page?.pageLockToken || !info || !sku) {
      throw new UpstreamError(502, 'Data produk tidak lengkap', 200);
    }
    const pricePoint = sku.pricing.paymentChannelPrices[PAYMENT_CHANNEL_ID];

    // 2. Buat token order
    const token = await post(
      `${SHOP_API}/productPage/createOrderToken`,
      {
        pageLockToken: page.pageLockToken,
        productPath: PRODUCT_PATH,
        skuId: sku.Id,
        paymentChannelId: PAYMENT_CHANNEL_ID,
        whitelabelId: 0,
      },
      jsonHeaders,
      timeout
    );

    if (!token?.dynamicSkuToken || !token?.pricePointToken) {
      throw new UpstreamError(502, 'Token order tidak diterima', 200);
    }

    // 3. Tahap konfirmasi order (berisi nickname), pembayaran tidak dilakukan
    const form = new URLSearchParams({
      n: orderStamp(),
      'order.data.profile': Buffer.from('{"name":"","dateofbirth":"","id_no":""}').toString('base64'),
      'user.userId': cleanUserId,
      'user.zoneId': '',
      'voucherPricePoint.id': String(pricePoint.id),
      'voucherPricePoint.price': String(pricePoint.price),
      'voucherPricePoint.variablePrice': '0',
      absoluteUrl: PAGE_URL,
      checkoutId,
      deviceId,
      gvtId: String(info.gvtId),
      lvtId: String(info.id),
      pcId: String(PAYMENT_CHANNEL_ID),
      shopLang: 'id_ID',
      isReferredUser: 'false',
      isRiskCheckingEnabled: 'false',
      userEmailConsent: 'false',
      userMarketingConsent: 'false',
      userMobileConsent: 'false',
      userSessionId: crypto.randomUUID(),
      userVariablePrice: '0',
      voucherTypeId: String(info.voucherTypeId),
      voucherTypeName: info.voucherTypeName,
      dynamicSkuToken: token.dynamicSkuToken,
      pricePointDynamicSkuToken: token.pricePointToken,
      pricingEngineToken: token.pricingEngineToken || '',
    });

    const data = await post(
      ORDER_URL,
      form.toString(),
      { ...headers, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      timeout
    );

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
      error: {
        upstreamStatus: err.upstreamStatus ?? null,
        errorCode: err instanceof UpstreamError ? err.errorCode : err.code ?? null,
        errorMessage: err.message,
      },
    });
  }
}

// Kontrak provider: validate(query)
module.exports = {
  validate: ({ userId }) => validateFreeFire(userId),
};

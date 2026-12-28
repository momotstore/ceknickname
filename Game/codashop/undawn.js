const axios = require('axios');
const crypto = require('crypto');
const { createResponder } = require('../../lib/response');

const buildResponse = createResponder('Undawn');

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A235F Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';

const SHOP_API = 'https://shopapi.codashop.com/productPage';
const ORDER_URL = 'https://order-sg.codashop.com/initPayment.action';
const PAGE_URL = 'https://www.codashop.com/id-id/undawn';
const PRODUCT_PATH = '/id/undawn';
const PAYMENT_CHANNEL_ID = 227; // GoPay
const SKU_ID = '111936'; // 80 Raven Card
const FALLBACK_PRICE_POINT = { id: 866327, price: 15000 };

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
  const direct = data?.confirmationFields?.roles?.[0]?.role;
  if (direct) return direct;
  try {
    const result = JSON.parse(decodeURIComponent(String(data.result).replace(/\+/g, '%20')));
    return result?.roles?.[0]?.role || null;
  } catch (_) {
    return null;
  }
}

async function validate({ userId }) {
  const startedAt = Date.now();
  const cleanUserId = String(userId ?? '').trim();
  const base = { userId: cleanUserId, startedAt };

  if (!/^\d{1,25}$/.test(cleanUserId)) {
    return buildResponse({ ...base, code: 400, errorMessage: 'userId wajib diisi dan hanya berupa angka' });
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
    // 1. Ambil pageLockToken
    const page = await post(
      SHOP_API,
      { productPath: PRODUCT_PATH, locale: 'id-id', whitelabelId: 0 },
      jsonHeaders
    );
    if (!page?.pageLockToken) {
      throw new UpstreamError(502, 'pageLockToken tidak diterima');
    }

    const sku = page.skus?.find((s) => String(s.Id) === SKU_ID);
    const pricePoint = sku?.pricing?.paymentChannelPrices?.[PAYMENT_CHANNEL_ID] || FALLBACK_PRICE_POINT;

    // 2. Token order (Undawn hanya memakai pricingEngineToken)
    const token = await post(
      `${SHOP_API}/createOrderToken`,
      {
        pageLockToken: page.pageLockToken,
        productPath: PRODUCT_PATH,
        skuId: SKU_ID,
        paymentChannelId: PAYMENT_CHANNEL_ID,
        whitelabelId: 0,
      },
      jsonHeaders
    );
    if (!token?.pricingEngineToken) {
      throw new UpstreamError(502, 'Token order tidak diterima');
    }

    // 3. Konfirmasi order (berisi nickname), tanpa pembayaran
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
      gvtId: '478',
      lvtId: '10982',
      voucherTypeId: '336',
      voucherTypeName: 'UNDAWN',
      pcId: String(PAYMENT_CHANNEL_ID),
      shopLang: 'id_ID',
      isReferredUser: 'false',
      isRiskCheckingEnabled: 'false',
      userEmailConsent: 'false',
      userMarketingConsent: 'false',
      userMobileConsent: 'false',
      userSessionId: crypto.randomUUID(),
      userVariablePrice: '0',
      pricingEngineToken: token.pricingEngineToken,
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
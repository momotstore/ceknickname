const META = {
  Developer: 'Ars Digital',
  Email: 'ars.digital1407@gmail.com',
};

const STATUS_MESSAGES = {
  200: 'Sukses, akun ditemukan',
  400: 'Permintaan tidak valid, periksa parameter',
  401: 'Tidak terotorisasi',
  403: 'Akses ditolak oleh server',
  404: 'Data tidak ditemukan',
  408: 'Waktu permintaan habis',
  429: 'Terlalu banyak permintaan, coba lagi beberapa saat',
  500: 'Terjadi kesalahan pada server',
  502: 'Respons server tujuan tidak valid',
  503: 'Layanan tidak tersedia atau koneksi gagal',
  504: 'Server tujuan tidak merespons (timeout)',
};

const statusOf = (code, message = null) => ({
  code,
  success: code === 200,
  message: message || STATUS_MESSAGES[code] || `Gagal dengan status ${code}`,
});

function createResponder(game) {
  return ({
    code,
    userId,
    zoneId = null,
    nickname = null,
    region,
    startedAt,
    error = null,
    upstreamStatus = null,
    errorCode = null,
    errorMessage = null,
  }) => {
    const success = code === 200;
    return {
      Game: game,
      ...META,
      status: statusOf(code),
      validate: {
        success,
        userId,
        zoneId,
        nickname,
        ...(region !== undefined && { region }),
      },
      error: success ? null : error || { upstreamStatus, errorCode, errorMessage },
      responseTime: `${Date.now() - startedAt} ms`,
      timestamp: new Date().toISOString(),
    };
  };
}

function createResiResponder(service, action) {
  return ({ code, data = null, startedAt, upstreamStatus = null, errorCode = null, errorMessage = null, url = null, extra = {} }) => {
    const success = code === 200;
    return {
      Service: service,
      Action: action,
      ...META,
      status: statusOf(code, success ? 'Sukses' : null),
      data: success ? data : null,
      error: success ? null : { upstreamStatus, errorCode, errorMessage, url, ...extra },
      responseTime: `${Date.now() - startedAt} ms`,
      timestamp: new Date().toISOString(),
    };
  };
}

module.exports = {
  createResponder,
  createResiResponder,
  statusOf,
};

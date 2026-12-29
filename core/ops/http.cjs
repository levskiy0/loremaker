const replyLimit = 1024 * 1024;

// `delivery` records whether an external effect can have happened. Only a
// request that provably never reached the provider is `not_sent`.
function opsError(code, delivery = 'unknown', extra) {
  return Object.assign(new Error(code), { code, delivery }, extra);
}

function retryDelay(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

// Shared by both adapters. Never follow a redirect with a credential and
// never buffer more than the reply limit.
async function guardedFetch(input, init) {
  let response;
  try {
    response = await fetch(input, { ...init, redirect: 'manual' });
  } catch (error) {
    if (init?.signal?.aborted) throw opsError('UNAVAILABLE');
    throw opsError('UNAVAILABLE', ['ECONNREFUSED', 'ENOTFOUND'].includes(error.cause?.code) ? 'not_sent' : 'unknown');
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw opsError('REDIRECT_REFUSED');
  }
  if (!response.ok) {
    await response.body?.cancel();
    const { status } = response;
    if (status === 401 || status === 403) throw opsError('FORBIDDEN', 'not_sent');
    if ([400, 404, 405, 409, 412, 422].includes(status)) throw opsError('REJECTED', 'not_sent');
    throw opsError('UNAVAILABLE', 'unknown', { retryAfter: retryDelay(response.headers.get('retry-after')) });
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > replyLimit) throw opsError('REPLY_LIMIT');
      chunks.push(chunk);
    }
  } catch (error) {
    throw error.code === 'REPLY_LIMIT' ? error : opsError('UNAVAILABLE');
  }
  return new Response(chunks.length ? Buffer.concat(chunks) : null,
    { status: response.status, headers: response.headers });
}

// Fixed routes under the configured endpoint. Nothing in a payload or a
// project chooses where a request goes.
function httpAdapter(config, token) {
  const headers = { 'Content-Type': 'application/json', ...token && { Authorization: 'Bearer ' + token } };
  return {
    async call(operation, payload, signal) {
      const response = await guardedFetch(config.endpoint.replace(/\/$/, '') + '/' + operation,
        { method: 'POST', headers, body: JSON.stringify(payload), signal });
      try { return await response.json(); }
      catch { throw opsError('INVALID_REPLY'); }
    },
    supports: () => true,
    async close() {}
  };
}

module.exports = { httpAdapter, guardedFetch, opsError };

const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { guardedFetch, opsError } = require('./http.cjs');

// Streamable HTTP only. A stdio server would mean launching a command.
async function mcpAdapter(config, token, signal, timeout) {
  const transport = new StreamableHTTPClientTransport(new URL(config.endpoint), {
    // No server-initiated stream: observations are read by cursor.
    fetch: (input, init) => init?.method === 'GET' ? Promise.resolve(new Response(null, { status: 405 }))
      : guardedFetch(input, init),
    requestInit: token ? { headers: { Authorization: 'Bearer ' + token } } : undefined
  });
  const client = new Client({ name: 'lore-operations', version: '1.0.0' });
  let tools;
  try {
    await client.connect(transport, { signal, timeout });
    tools = new Set((await client.listTools(undefined, { signal, timeout })).tools.map(t => t.name));
  } catch (error) {
    await client.close().catch(() => {});
    throw error.delivery ? Object.assign(error, { delivery: 'not_sent' }) : opsError('UNAVAILABLE', 'not_sent');
  }
  const names = {
    read: typeof config.read === 'string' ? config.read : 'read',
    status: typeof config.status === 'string' ? config.status : 'status'
  };
  const toolFor = (operation, payload) => operation === 'dispatch'
    ? config.actions[payload.action.actionId].tool ?? payload.action.actionId : names[operation];
  return {
    supports: (operation, actionId) => tools.has(operation === 'dispatch'
      ? config.actions[actionId].tool ?? actionId : names[operation]),
    async call(operation, payload, signal) {
      let result;
      try {
        result = await client.callTool({ name: toolFor(operation, payload), arguments: payload },
          undefined, { signal, timeout });
      } catch (error) { throw error.delivery ? error : opsError('UNAVAILABLE'); }
      // A tool failure does not say whether the effect happened.
      if (result.isError) throw opsError('UNAVAILABLE');
      try { return result.structuredContent ?? JSON.parse(result.content[0].text); }
      catch { throw opsError('INVALID_REPLY'); }
    },
    close: () => client.close()
  };
}

module.exports = { mcpAdapter };

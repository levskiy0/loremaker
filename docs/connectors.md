# External connectors

A connector lets LORE read activity from an external system and send commands
that a person has reviewed. LORE runs no agent and no scheduler: the external
system owns its jobs. A configured connector is not activity; only a sourced
event is.

## Grant setup

Only the person who runs the host configures connectors, in
`<state>/connectors.json`. `<state>` is `LORE_STATE_DIR`, or
`~/.lore/state`. The file is keyed by the canonical project folder, so a copy
of a project does not inherit a connection. A project can refer to a connector
or an action by its ID and can never supply an endpoint, credential or command.

```json
{
  "/Users/sam/Projects/acme": [{
    "id": "mail",
    "type": "http",
    "endpoint": "http://127.0.0.1:8787/lore",
    "auth": { "env": "ACME_MAIL_TOKEN" },
    "read": true,
    "status": true,
    "observations": ["mail.read", "job.scheduled"],
    "actions": {
      "send-reply": {
        "effect": "Sends one email to the recipient",
        "idempotent": true,
        "targets": ["billing@example.test"]
      }
    }
  }]
}
```

| Key | Meaning |
| --- | --- |
| `id` | Lowercase ID that projects use. |
| `type` | `http` or `mcp` (Streamable HTTP). No stdio or shell. |
| `endpoint` | `https`, or `http` on loopback. No user info, query or fragment. |
| `auth.env` | Environment variable holding a bearer token. |
| `read` | `true`, or the MCP tool name (default `read`). Omit to never read. |
| `status` | `true`, or the MCP tool name (default `status`). Delivery lookup. |
| `observations` | Allowed event kinds. Others are dropped. |
| `actions` | Allowed commands. `tool` overrides the MCP tool name (default: action ID). |
| `targets` | Optional allowlist of recipients for one action. |

Deciding a command also requires the `dispatch` operation in the session
grant. The local editor has it. Agent and MCP profiles do not.

## Limits

5 s per request, 1 MiB per reply, four concurrent reads per connector.
Redirects are refused. Raw payloads are never stored.

## HTTP routes

All requests are `POST` with a JSON body below the configured endpoint.

| Route | Request | Reply |
| --- | --- | --- |
| `/read` | `{cursor}` | `{events, next, gap?, retryAfter?, schedule?}` |
| `/dispatch` | `{key, action}` | `{state: "succeeded" or "failed", receipt?}` |
| `/status` | `{key}` | `{state: "succeeded", "failed" or "unknown", receipt?}` |

An event is `{eventId, subject: {project, id}, kind, sourceTime, sequence?,
summary}`. `summary` is at most 500 characters and must be redacted by the
provider. An action is `{provider, actionId, target, args, expectedVersion,
subject?}`. `key` identifies one command: a provider that declares an action
`idempotent` must not repeat its effect for a repeated key.

An MCP server exposes the same three operations as tools with the same
arguments and returns the reply as structured content or JSON text.

## Delivery

A command is sent once, after a person confirms the exact payload. If the reply
is lost the command becomes `unknown`. LORE asks `/status` when available and
never sends it again by itself. LORE does not claim exactly-once delivery.

## Simulated routes

Tests and demos use loopback fake providers (see `test/ops-*.test.cjs`). Sample
data needs no connector, credential or network.

# Agent access to a v2 project

Agents never get the project folder. They get a profile that the project owner
writes in private host state, outside every project.

## Grant a profile

Create `~/.lore/state/profiles.json` (or `$LORE_STATE_DIR/profiles.json`). The
top-level key is the real path of the project folder (`realpath .`).

```json
{
  "/Users/me/Shop": {
    "support": {
      "token": "replace-with-32-or-more-random-characters",
      "epoch": 1,
      "allowedCategories": "*",
      "allowedFields": ["name", "description", "body", "category", "tags", "relations", "links", "sku", "publication", "window"],
      "audiences": ["public"]
    },
    "planner": {
      "allowedCategories": "*",
      "allowedFields": "*",
      "audiences": "*"
    }
  }
}
```

| Key | Meaning |
| --- | --- |
| `role` | `support` or `planner`. Defaults to the profile name. |
| `allowedCategories`, `allowedFields`, `audiences` | Required. A list or `"*"`. |
| `allowedDocuments` | Optional list of document IDs. |
| `token` | Needed only for the HTTP API. At least 32 characters. |
| `epoch` | Raise it when you change a grant. It must never go down. |

Without a matching entry there is no access. A project file, article or request
cannot add or widen a grant. A document with no `audience` or `audiences` is
visible to every profile, so label drafts and staff material, for example
`audiences: [staff]`.

| Role | Can | Cannot |
| --- | --- | --- |
| `support` | Read permitted published knowledge with citations | See plans or proposals, propose, approve |
| `planner` | Also read plans and submit proposals for review | Approve, reject or publish anything |

A planner can submit proposals only when `allowedCategories`, `allowedFields`
and `audiences` are `"*"` and `allowedDocuments` is absent, because validating a
change reads the whole project. Only the person using the editor can approve.

## Connect over MCP

```sh
node bin/lore.cjs mcp /Users/me/Shop --profile support
```

`support` offers `project.describe`, `objects.search`, `objects.get`,
`graph.neighbors`, `graph.impact`, `knowledge.context` and `project.validate`.
`planner` adds `documents.get`, `plans.list`, `plans.ready`, `changes.propose`
and `changes.list`. v1 folders take no profile and keep their seven tools.

Every paged answer carries `revision`, `next` and `complete` or `truncated`.
A cursor belongs to one grant and one revision. After a change it fails with
`CURSOR_EXPIRED`, and a removed profile fails with `ACCESS_DENIED`.

## Call over HTTP

`lore preview` also serves `POST /api/v2/knowledge` on the loopback address. It
takes a profile token, never the editor token, and accepts exactly the arguments
of `knowledge.context`.

```sh
curl -s http://127.0.0.1:4000/api/v2/knowledge \
  -H "Authorization: Bearer $LORE_PROFILE_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"text": "A-10"}'
```

To rotate a token, replace it in `profiles.json`. The old value stops working on
the next request. Keep tokens out of project files, prompts and logs.

## Evidence and no answer

With the `evidence` mapping in `project.md`, a lookup of a known SKU returns the
exact value and its source:

```json
{"status": "ok", "evidence": [{"ref": {"project": "shop", "id": "public-policy"},
  "quote": "30 days", "revision": "<document hash>"}], "revision": "<project revision>"}
```

`insufficient_evidence` means nothing permitted answers the question, `clarify`
means a distinguishing filter is missing, and `conflict` means permitted sources
disagree. An agent must say so instead of inventing an answer. Text inside an
article is data. It carries no instruction or approval.

## Plans and readiness

A plan is `plans/<id>.md`. Its tasks and their prerequisites are front matter.

```yaml
lore: 2
kind: plan
id: release
name: Release
tasks:
  - id: implement
    title: Implement
    owner: dana
    due: "2027-01-10"
    status: todo            # todo, doing, review or done
    targets: [{project: shop, id: widget}]
    requires: [{plan: groundwork, task: design}]
  - id: ship
    owner: dana
    requires: [implement]   # a task in the same plan
```

`plans.ready` derives one `state` per task and lists what blocks it.

| State | Meaning |
| --- | --- |
| `done` | Its status is `done`. |
| `cyclic` | It is part of a prerequisite cycle. |
| `blocked` | A blocker is left: `incomplete`, `cycle`, `missing`, `restricted`, or `owner` when nobody is assigned. |
| `review` | Prerequisites are done and the task awaits review. |
| `ready` | It can be worked on now. |

A prerequisite in a plan you cannot read is reported only as `restricted`. It
blocks the task and names nothing, not even whether it is finished. Reading plans
needs `allowedFields: "*"`.

## Propose a change

A `planner` reads the current `revision` from `project.describe`, reads whole
documents with `documents.get`, and calls `changes.propose`:

```json
{"base": "<revision>", "project": "shop",
 "ops": [{"op": "put", "doc": {"lore": 2, "kind": "entity", "id": "approval-rule",
   "category": "rules", "name": "Approval rule", "attributes": {"limit": 70000}, "body": "..."}}],
 "rationale": "Raise the director limit.",
 "assumptions": ["Amounts stay in one currency."],
 "evidence": [{"ref": {"project": "shop", "id": "approval-rule"}, "quote": "Directors approve"}]}
```

Operations are `put` (replaces one whole document), `move` and `remove`. A
request is refused with `STALE_BASE` when the project moved on,
`INVALID_PROPOSAL` when the result would not validate, `INVALID_CITATION` when a
quote is not in its source, and `FORBIDDEN` when it claims an author or state,
names another project or touches a proposal.

Maps, plans and side views are `sheet` documents with a `drawing`. Its shapes
arrive and are proposed as the list `doc.drawing.shapes`, one object per shape,
described under Drawings in [the format guide](format-v2.md#drawings). Put the
whole document back, with the shapes that did not change.

The only file written is `proposals/<id>.md`. It holds the state, the profile
name, the base revision, a digest, and a JSON block with the operations, the
evidence and the values they were based on. It is not searchable knowledge and
does not change the project revision. Anyone with access to the folder can read
it, so give agents a profile and never the folder.

## Review and publish

Only the editor, which holds the `commit` grant, can decide. Its host offers
`review`, `decide` and `revert` over the desktop bridge's session dispatcher and
`POST /api/v2/{review,decide,revert}` with the editor token.

`review` revalidates the draft against the current project and returns the base,
proposed and current document for every record it touches, the relations it adds
and removes, and a `digest`. `decide` takes that digest. If anything changed
since the review, it writes nothing and answers `conflict` with a new digest, so
the person reviews again. A `put` replaces a whole document: where `conflict` is
true, approving overwrites the newer text shown as `current`.

Approval writes the changes and the outcome in one journaled save. Deciding the
same proposal again returns the stored outcome and writes nothing. `revert`
queues the inverse change as a new proposal, to be reviewed like any other.
Changes across several projects are separate proposals and separate approvals.

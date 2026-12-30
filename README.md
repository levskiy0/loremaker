# LORE · Loremaker

**Local-first visual editor for complex systems.** Model a world, map a workflow, or trace dependencies with an AI agent. Open the same Markdown folder in Electron, in your browser, or through the read-only MCP server.

Explore an entity’s relationships in Graph and read its details in Wiki. Categories define attributes, subcategories inherit them, and tags connect entities across branches.

[Home and recovery](studio/home/README.md) · [Guide](prototype/README.md) · [File format](prototype/FORMAT.md) · [Architecture](architecture.md) · [MCP](#mcp)

## Quick start

Use Node.js 22.18 or later and npm.

```sh
git clone https://github.com/levskiy0/loremaker.git
cd loremaker
npm ci
npm start
```

Electron opens Home. Choose **Blank project**, enter a name and click **Create project**. Your new v2 project contains only `project.md`. By default it lives in a private folder under the LORE profile. Select **Choose an empty folder** to pick the location yourself.

**Open folder** and `npm start -- --project /path/to/project` open an existing v1 or v2 project in place. **Blank project**, **Game world**, **Database**, **Small company** and **Software project** on Home create a private copy, with sample records or only the structure. **New project** (+) → **Legacy blank (v1)** uses the original editor and asks for an empty folder. The arrow beside the logo returns Home.

## Browser

Run `npm run home` for the standalone [browser library](http://localhost:4242/home/). It stores drafts in IndexedDB in the current browser profile. **Open folder** imports a copy. Use **Save to folder** or **Download ZIP** to export it.

For a browser editor connected to one folder on disk, run one preview per project.

```sh
npm run preview -- examples/sea-of-glass
npm run preview -- examples/market --no-open --port 4000
```

The first command opens a tab. The second prints a private access URL. Keep it on your machine. The server listens on `127.0.0.1` until you press Ctrl C. Use `--json` for integrations. Without a path, preview requires a project in the current directory.

For a new v2 project run `node bin/lore.cjs init /path/to/project`, or add `--start game|database|company|software` for a ready one and `--empty` to leave its sample records out. Then run `npm run preview -- /path/to/project`. With `--no-open`, v2 writes the private link to an owner-only file and prints its location. Open the link from that file. The v2 **Commands** button (⌘ K or Ctrl K) includes **UI kit** in both hosts.

**Saving in preview writes to the selected folder.** Copy an example before experimenting. A clean window reloads disk changes automatically. If there are unsaved edits, LORE warns you so you can download a ZIP before reloading. Draft edits and playtests stay in their own window.

You can also open [prototype/index.html](prototype/index.html) directly without Node.js or a server. This standalone editor keeps a separate draft. Folder access depends on browser support.

## MCP

The local stdio server reads one folder. In Electron, open the project menu and choose **Connect MCP** to copy the JSON for your client. You can close the editor after connecting. To run from source, use absolute paths to the CLI and project.

```json
{
  "mcpServers": {
    "lore": {
      "command": "node",
      "args": [
        "/path/to/loremaker/bin/lore.cjs",
        "mcp",
        "/path/to/loremaker/examples/sea-of-glass"
      ]
    }
  }
}
```

Try asking “Find the Tide key. Which quests depend on it, and what stops Mara from taking the second one?” The answer cites `key.md`, the first quest and the level condition of the second.

| Tool | Result |
| --- | --- |
| `project.describe` | Categories, fields and project size |
| `objects.search` | Pages of matches by text, tag or branch |
| `objects.get` | Article, values, inheritance and paths to definitions |
| `graph.neighbors` | Links within 1–3 steps by direction and minimum weight |
| `graph.impact` | Direct links, mentions, steps and dependent quests |
| `quests.get` | The quest list, or steps, answers and conditions of one quest |
| `project.validate` | Structure and link checks with diagnostics |

Every answer names the saved revision it read. The agent has no direct write method: see [agent access](docs/agent-access.md) for how it suggests edits you review. Connect a folder only to clients you trust with its contents.

## Checks and packaging

```sh
npm test
npm run test:ui
npm run test:browser
npm run package
```

The build for your platform appears in `dist/local`. It is signed for local use only. [Release checks](docs/release-checks.md) lists every suite, what it protects and the measured limits.

## Examples

The [tour](docs/example-tour.md) walks through each one in a few clicks. Home creates your own copy of any of the first four.

- [Emberfall](examples/emberfall/): the lore of a small game with places, characters, two linked quests, upgrade trees and a plan.
- [Market Database](examples/market/): a shop database with tables, keys, rules, migrations and a schema board.
- [Northlight Studio](examples/northlight/): a five-person company with staffing, invoices, payroll, a ledger and a dashboard with decisions.
- [Ferry Booking](examples/ferry/): a small product with services, an API, a database, screens and a pipeline.
- [Purchase approval](examples/approval/) and [Sea of glass](examples/sea-of-glass/) are projects of the first format, in Russian. They stay here to prove that older folders still open.

## Design notes

The first design notes and sketches are in Russian and describe ideas as well as working features: [interface](interface.md), [graph, search and navigation](workspace.md), [the sample world](sea-of-glass.md), [references](references.md), [sketches](sketches/README.md). The standalone first editor is [prototype/index.html](prototype/index.html), with its own [guide](prototype/README.md).

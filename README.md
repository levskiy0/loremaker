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
npm run preview -- examples/approval --no-open --port 4000
```

The first command opens a tab. The second prints a private access URL for the v1 example. Keep it on your machine. The server listens on `127.0.0.1` until you press Ctrl C. Use `--json` for integrations. Without a path, preview requires a project in the current directory.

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

Дай агенту задачу «Найди Ключ отлива. Какие задания зависят от него и что помешает Маре взять второе?» В ответе можно проверить ссылки на `key.md`, первый квест и условие уровня второго.

| Инструмент | Результат |
| --- | --- |
| `project.describe` | Категории, поля и размеры проекта |
| `objects.search` | Поиск по тексту, тегу или ветви с разбивкой на страницы |
| `objects.get` | Статья, значения, наследование и пути к определениям |
| `graph.neighbors` | Связи на 1–3 шага по направлению и минимальному весу |
| `graph.impact` | Прямые связи, упоминания, этапы и зависимые квесты |
| `quests.get` | Список заданий или этапы, ответы и условия выбранного квеста |
| `project.validate` | Проверка структуры и ссылок с диагностикой ошибок |

Запросы читают сохранённую версию и возвращают её идентификатор. У агента нет метода записи. Подключай папку к тем клиентам, которым доверяешь её содержание.

## Проверка и сборка

```sh
npm test
node bin/lore.cjs validate examples/approval
npm run package
```

Сборка для текущей платформы появится в `dist/`. Версия 0.1.0 проверена на macOS arm64. Подпись Developer ID и нотарификация для распространения пока не настроены.

## Примеры

- [Emberfall](examples/emberfall/) — the lore of a small game: places, characters, two linked quests, upgrade trees and a plan.
- [Market Database](examples/market/) — a shop database: tables, keys, rules, migrations and a schema board.
- [Northlight Studio](examples/northlight/) — a five-person company: staffing, invoices, payroll, a ledger and a dashboard with decisions.
- [Ferry](examples/ferry/) — a small product: services, an API, a database, screens and a pipeline.
- [Согласование закупки](examples/approval/) — роли, лимиты и документы. Введи `#предложение` в поиске, чтобы найти планируемое изменение процесса.
- [Море стекла](examples/sea-of-glass/) — 72 объекта и 255 связей. Вкладка «Квесты» открывает граф заданий с текстовыми развилками. «Прокачка» позволяет проверить, как ранг умения меняет варианты ответа.

## Как устроен игровой пример

| Шаг | Что делает автор | Как проверить результат |
| --- | --- | --- |
| 1. [Мир](first-world.md) | Заводит «Море стекла», пять категорий и десять объектов | Видны четыре предмета. В мире ещё нет ни одного квеста |
| 2. [Свойства и связи](cards.md) | Задаёт массу в граммах и проводит от Мары стрелки к ключу и компасу | На обзоре между группами две связи. У ключа в панели 180 г и владелица Мара Вей |
| 3. [Квесты](quests.md) | Создаёт «Сверку клейма» и «Сигнал со шлюза», из каждого узла открывает его этапы | Взять второй квест можно после завершения первого при уровне персонажа от 3 |
| 4. [Книга](sea-of-glass.md#роман) | Помещает тот же ключ в главу и выбирает момент раскрытия тайны | У ключа один владелец на выбранную дату. Знания читателя зависят от главы |

После второго шага автор может продолжить работу с миром, выбрать одно направление или вести оба. Для [проверки применения предмета](sea-of-glass.md#игра) есть отдельный лист умений.

## Интерактивная демка

В [редакторе](prototype/index.html) доступны открытие и сохранение папок, настройка категорий и атрибутов, теги, граф, Вики, текстовые задания и дерево развития. Можно перемещать узлы, менять масштаб, открывать соседей и возвращаться по серому следу. [Разбор Miro, Quartz и KeyLines](prototype/README.md#что-изучили-в-других-интерфейсах) объясняет выбор навигации.

## Как читать ранние эскизы карты

- Большой круг собирает объекты категории. Число в нём показывает их количество.
- Между категориями виден счётчик отношений. Нажатие на «2 связи» раскрывает обе категории. Теперь видны две стрелки от Мары к конкретным предметам.
- На стрелке указаны действие и вес. «Владеет · 5» заметнее, чем «носит · 2». Вес отвечает за видимость линии.
- Кружок предмета открывает справа свойства, историю и ссылки на места использования. Отсюда можно перейти к конкретному этапу квеста или сцене книги.
- Лист сохраняет свой состав и расположение узлов. Все листы используют одни и те же объекты.

## Материалы

- [Интерфейс](interface.md) и [правила графа, поиска и навигации](workspace.md).
- [Демонстрационный мир «Море стекла»](sea-of-glass.md) и [12 иллюстраций из пяти инструментов](references.md#как-выглядят-редакторы).
- [Кликабельный PDF из 23 экранов](LORE.pdf) и [маршруты для проверки](sketches/README.md). Это ранние эскизы навигации по миру, книге и умениям. Редактор квестов показан отдельно в гибридном эскизе.
- [Логотип LORE](brand/LORE.png), [миниатюры объектов](sketches/atlas.png) и [запросы для ImageGen](sketches/prompts.md).

Эскизы и проектные сценарии показывают также будущие возможности. Текущие функции перечислены в [руководстве](prototype/README.md).

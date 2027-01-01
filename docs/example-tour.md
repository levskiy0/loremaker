# Example tour

Create a project on Home from **Game world**, **Database**, **Small company** or **Software project**. Each is your own copy, so change anything.
To see one from the command line, copy its folder first: `cp -R examples/market /tmp/market && npm run preview -- /tmp/market`.

## Emberfall: a small game

1. Open **World map**. Places, people and items are grouped by category. Drag a card and its neighbours follow.
2. Open **Quests** and press **Play** on **The dark lighthouse**. It runs as a conversation: characters speak, you answer. A closed answer says what it needs, and **One answer back** tries another way.
3. Play **The hound under the pier**. Your life, the hound’s life, the charge and the score stay in sight and change with every answer. **Values** holds where they start, and each answer holds what it costs.
4. Open **Ash’s skills** and spend points. Locked skills say what they wait for.
5. Open **Lantern constellation** and press **Builder**. Hover over a far star to see the way and its price, click to take the whole way, then save the build under a name.
6. Open **The world** and double click **Port Ember**, then **The Last Lamp**. The names above lead back out.
7. In the tavern open **Section A** and **Facade** below: both are built from the floor plans. Move the counter on the ground floor and look again.
8. Unfold **Drawings** in the panel on the left. **World** keeps the map with the towns in a folder inside it, **Gear** keeps the sword. Open **Keeper’s blade** and change its **Blade length** in the panel, then press **Fit to** on the size. The sword follows.

## Market Database: tables and keys

1. Open **Schema**. Each table lists its columns, and lines run between the exact columns of a foreign key.
2. Open **orders** in Wiki. Click a type or a default in the columns table and type: the cell does not move.
3. Open **Stock reservations** to see the plan of the next change and the tables it touches.

## Northlight Studio: a company of five

1. Open **Money**. Totals count exact decimals. Click a number to see the records behind it.
2. Approve or return an invoice from the list of decisions. The change is one undoable step.
3. Open **Pay a supplier** and press **Try it** to walk the approval with a real invoice.
4. Open **Calendar** for deadlines and **Team** for positions and pay.

## Ferry Booking: a small product

1. Open **Booking API**. Each method shows its address, parameters, request body and every response with its code.
2. Open **Bookings DB** and follow a field from the API to its column.
3. Open **Release pipeline** for the way from commit to production, with the rollback branch.

## Give it to an agent

Use **Connect MCP** in the project menu, then ask “What breaks if I rename `bookings.status`?” The agent reads the same records and answers with their names. Its edits arrive in **Suggestions** for you to accept.

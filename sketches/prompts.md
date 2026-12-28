# LORE · запросы для макетов

[К галерее](README.md) · [Исходный логотип](../brand/LORE.png)

Использован встроенный ImageGen. Сами экраны и логотип сохранены в PNG. Для отдельных страниц вики действуют [более ранние запросы](wiki/prompts.md). Подписи и навигация PDF добавлены при сборке документа.

## [LORE.png](../brand/LORE.png)

Основа — прозрачный фон.

```text
Use case: logo-brand. Create ONE gorgeous professional horizontal wordmark reading exactly "LORE", the uppercase Latin letters L O R E, for a freeform visual worldbuilding board for writers and game designers. Output an isolated print-flat logo on a fully transparent alpha background, extra-wide landscape aspect ratio, tightly fitted around the word with only minimal padding. The letters fill almost the full width. One line, just four letters, no separate emblem, no icon before the L, no tagline.
Design a bold contemporary geometric grotesk wordmark with confident very heavy strokes, crisp straight cuts, finely tuned optical kerning, almost-black solid ink #15151B for L, R, E. The R has a clean, strong diagonal leg. The O is a custom iconic bright indigo #5441FF circular ring, same optical height and bold stroke weight as the other letters, representing the outline of a node on a network map. Create ONE clever signature detail in the O: at 2 o'clock and 8 o'clock put two solid round indigo connection points ON the circumference, each just slightly wider than the ring stroke, separated from the ring ends by small, crisp, transparent gaps on both sides, so the O is a circle of two gracefully curved, thick indigo arcs and two circular nodes. The large circular middle of the O is empty. Should read very clearly as the word LORE even at a small size, a distinctive minimal mark that fits the top left of a shadcn light toolbar. Big, beautifully balanced, vector-sharp. Flat solid two colors only, true transparent background including counters, no gradients, no frame, no extraneous dots outside the logo, no shadows, no embossing, no mockup, no checkerboard, no perspective, no texture or shine, no other variants.
```

## [map.png](map.png)

Основа — по тексту.

```text
Use case: ui-mockup. Generate a visually striking pixel-perfect desktop screenshot of a modern full-bleed interactive network-map editor called LoreMaker. Wide landscape 16:10, about 1600 x 1000. The entire viewport is a calm pale cool almost white dotted infinite canvas. NO browser, no page title, NO sidebars, no panels, no tables, no cards, no rectangles behind nodes. Ultra minimal shadcn/ui floating controls, modern clean Russian Inter typography. The subject is a visually engaging organic network of circles connected by curved lines of conspicuously DIFFERENT THICKNESSES. More like a beautiful visual knowledge graph than a flowchart. Restrained, soft neutral tones punctuated by a crisp indigo focus, high-quality UI designer finish.
Place three independent slim floating white controls across the very top only, fine gray borders, tiny shadow and radius 9px. Top left a black square layers glyph then "Море стекла" chevron down. Top center a long search field with magnifier, "Поиск по миру" and "⌘ K". Top right a filter sliders icon button, and black "+ Создать". Tiny floating horizontal zoom strip bottom right with minus, "85%", plus, fit. A compact quiet legend at bottom left: "Вес связи", thin gray line "1", medium gray line "3", thick gray line "5". No other UI.
MAP composition: about TEN well spaced circular nodes. Each node is a PERFECT ROUND cropped miniature with a short clean black sans label DIRECTLY UNDER the circle on the canvas, no badges or cards. Main circles about 86px diameter, small peripheral circles 55px, not giant. Use exquisitely detailed restrained contemporary editorial art like small illustrated profile avatars, muted blue gray and amber, thin white rim, soft shadows. Different kinds of objects are all circles. Empty space for the links and labels. Let the constellation span the full screen. Central node near center at 48% x, 50% y: brass key with shell shaped head on warm ivory, one fine indigo focus ring separated by white gap, exact label "Ключ отлива". Main neighbors:
Upper left at x28% y27%: circular ship crest on midnight blue, "Дом соли". Lower left at x26% y68%: circular portrait of a female navigator with dark hair, "Мара Вей". Upper right at x69% y29%: circular stone gateway at sea, "Северный шлюз". Lower right at x67% y70%: circular wave sonar symbol on blue, "Слух глубин".
A few smaller satellite circles come off these neighbors, forming clear small groups. Far left a small harbor "Порт" and a small ferry "Паром". Far right a small island "Коса", a blue glass vial "Сосуд эха", and below a wave "Чтение волн". No extra text.
Thin restrained gently curved connections, routed behind circles, connect all nearby nodes. NO messy crossings. Four important links exactly: NAVIGATOR TO KEY is VERY thick indigo 6px with tiny arrow at key and small label "владеет · 5" halfway in a tiny white knockout; GUILD TO KEY medium slate 3px with text "создал · 3"; KEY TO GATE strong slate 5px with text "открывает · 5"; KEY TO SONAR thin slate 2px with text "требует · 2". Use a few quiet hairline light-gray outer arcs between secondary neighbors, eg between guild and sea gate, and between guild and navigator, and between each group and its satellites, to make the topology feel interconnected, not a rigid star. Weights must be strongly visible. Only important edges have text, centered, level, legible. No edge should cut through a node title. Please execute precisely, graphic-design quality. No heading, no cards, no watermark, no extra captions, no dark background, no decorative map texture.
```

## [object.png](object.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. The user clicked on the key. Show a white floating object drawer on the rightmost 30% (x 69%-99%) starting below the top bar and ending just above zoom. Thin border, subtle shadow, generous padding, small radius. No screen overlay or dimming. Shift graph to the LEFT by 14% of screen width, let outermost satellites flow out of view, preserve the four main neighbors and central key, with their names and same weighted edges. Make sure the graph still feels generously spacious and the drawer doesn't obscure the key. Add a vertical floating palette of 6 line icons at far left (purple pointer, hand, circle plus, connector, note, frame). Absolutely no additional panels.
Drawer contents ordered from top to bottom: small outline cube icon with small gray label "Предмет" at top left, expand diagonal arrows then X close on top right. Bold black title "Ключ отлива". A short description two lines "Латунный ключ с раковиной вместо кольца." Subtle separator. Two minimalist rows muted labels to left and values aligned at right: "Материал" with "Латунь" then "Масса" with "180 г". Thin separator. Section header "Связи" with a small plus icon at right. Four evenly spaced compact rows, each starting with small circular art from the reference, then bold entity name and small gray verb under the name, with subtle short stroke sample and weight figure aligned to right of each row: "Мара Вей" / "владеет" / "5" thick indigo stroke; "Северный шлюз" / "открывает" / "5" thick gray stroke; "Дом соли" / "создал" / "3" medium stroke; "Слух глубин" / "требует" / "2" thin stroke. A tidy row at bottom with small history icon "История" and chevron, followed by a simple full width black button "Открыть страницу" with northeast arrow. Modern UI with no duplicated text, no mystery icons or filler. The map is the primary workspace.
```

## [mara.png](mara.png)

Основа — object.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Change selection from brass key node to dark-haired woman "Мара Вей". Keep the graph unchanged except for moving the purple ring from the key to the woman, and keep purple arrow and names and same layout. Keep the right drawer in place and exactly the same size but show the woman instead of key. Replace all drawer contents as follows. Top row small outline person icon then "Персонаж", X close. Bold title "Мара Вей". Short intro sentence "Провела экипаж парома через донные улицы." Divider. Two rows "Профессия" with right-aligned "Лоцман", "Дом" with right-aligned "Порт". Below section titled "Связи" with plus on right. First row small circular brass key, name "Ключ отлива" with "владеет" under name and thick purple stroke then 5 on right. Second row small sonar circle, name "Слух глубин" with "изучает" under name and thin grey stroke then 2 on right. Third row guild crest, name "Дом соли", "спорит" under name and thin gray stroke then 1 on right. Then white space. Bottom two buttons "История" with history icon and next chevron then "Дерево умений" in white on black. No other changes or extra icons.
```

## [guild.png](guild.png)

Основа — object.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Change selection to the upper left sailboat crest. Keep the graph exactly unchanged except move the purple ring from key to sailboat crest, desaturate previous indigo arrow to slate, and turn medium width arrow "создал · 3" indigo. Keep the right drawer in place and same size but show the guild. Replace all drawer contents. Top row small flag icon then "Фракция", X close. Bold title "Дом соли". Short intro "Гильдия лоцманов. Берёт пошлину за проход." Divider. Two rows "Штаб" with right-aligned "Порт", "Доход" with right-aligned "Пошлины". Below section titled "Связи" with plus on right. First row small circular brass key, name "Ключ отлива" with "создал" under name and medium purple stroke then 3 on right. Second row small image of gate, name "Северный шлюз" with "управляет" under name and thin gray stroke then 2 on right. Third row navigator portrait, name "Мара Вей", "спорит" under name and thin gray stroke then 1 on right. Then white space. Bottom two buttons "Передача ключа" with history icon and next chevron then "Показать на карте" in white on black. No other changes or extra icons.
```

## [gate.png](gate.png)

Основа — object.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Change selection to the upper right gate. Keep the graph exactly unchanged except move the purple ring from key to stone gateway, desaturate previous indigo arrow to slate, and turn "открывает · 5" arrow indigo from key to gate. Keep the right drawer in place and same size but show the gate. Replace all drawer contents. Top row small location pin icon then "Место", X close. Bold title "Северный шлюз". Short intro "Во время отлива здесь открывается путь в гавань." Divider. Two rows "Тип" with right-aligned "Морские ворота", "Проход" with right-aligned "Платный". Below section titled "Связи" with plus on right. First row small circular brass key, name "Ключ отлива" with "открывает" under name and thick purple stroke then 5 on right. Second row guild crest, name "Дом соли" with "управляет" under name and thin gray stroke then 2 on right. Third row small lighthouse image, name "Коса", "рядом" under name and thin gray stroke then 1 on right. Then white space. Bottom two buttons "Условия прохода" with chevron then "Показать на карте" in white on black. No other changes or extra icons.
```

## [weight.png](weight.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. The user clicked the heavy indigo edge between Мара Вей and Ключ отлива. The DRAWER is the inspector for this connection. Show a white floating drawer on rightmost 30% of screen starting below the top bar and ending above zoom, thin border and soft shadow, generous breathing room between sections. Shift graph to the LEFT by 14% of screen width, let outermost satellites flow out of view, preserve the four main neighbors and central key, with same weighted edges. Keep graph legible, SELECTED edge and its two endpoints are in focus, everything unrelated is subtly desaturated. Selected label "владеет · 5" in indigo with white text. Add a vertical floating palette of 6 line icons at far left (purple pointer, hand, circle plus, connector, note, frame).
Exact content of drawer:
Small connector line arrow icon then bold heading "Связь", large X top right. Under it, two small circular portraits copied from the graph, navigator on left and shell-key on right, joined by a thick indigo horizontal ARROW pointing from left to right. Directly underneath each portrait put its name "Мара Вей" on left and "Ключ отлива" on right. Below them a full width simple dropdown reading "владеет" with small chevron at right. Thin divider.
Important section, clearly typeset "Вес связи" bold heading and black number "5" aligned right. A single wide segmented control with FIVE EQUAL columns. Each column contains a short horizontal stroke above its numeral. Strokes go from hairline (1) to very thick (5). Numerals 1 2 3 4 5 exactly once. Only last column "5" selected on indigo background with white text and thick white line. Tiny muted help "Чем больше вес, тем заметнее линия."
Divider. Muted gray row label "Действует" with "С 312 года" on right. Row "Событие" with "Передача ключа" on right. Large space then a black full width button "Готово" at bottom. No charts, no extra text, no overlays.
```

## [light.png](light.png)

Основа — weight.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Tiny surgical edit of this SAME interface. Change ONLY the selected connection weight from 5 to 1. In the "Вес связи" segmented control, preserve all five strokes and numbers 1 2 3 4 5, but first segment with numeral 1 becomes SELECTED with indigo background and white line and white 1. Fifth segment is now white background with dark line and dark 5. Right-aligned "5" next to "Вес связи" becomes "1". The top arrow in drawer between the two portraits becomes a very thin 1px indigo arrow. The indigo connection from Мара Вей to Ключ отлива on canvas likewise becomes a VERY THIN purple hairline with small arrowhead and a bright purple label "владеет · 1". Change the black footer button text to "Отменить изменение". Everything else must stay identical to original reference. Do not change the other nodes, controls, names, dates, weight legend or the other connections.
```

## [search.png](search.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. The search box floating top center is active, displays query "ключ" and has a small X close on its right. Directly under it ONE attached dropdown with white background, thin gray border, 12px corner radius, subtle shadow. Let the box and dropdown be about 40% of screen width. Dropdown should end just above the central key node, keeping that whole node visible. Simple concise real product interface. EXACTLY FOUR search result rows, each a single horizontal line:
Small cube icon, dark bold "Ключ отлива" and muted gray category "Предмет" aligned right. This first row is selected with light indigo tint.
Small line connector arrow icon, dark "Мара Вей → Ключ отлива" and muted category "владеет · 5" aligned right.
Small calendar icon, dark "Передача ключа" and muted "312 год" aligned right.
Small outline document icon, dark "Ключ в каюте" and gray "Глава 2" aligned right.
End of dropdown. NO filler text or other buttons. In the background graph keep key and its heavy indigo link from woman navigator highlighted, gently fade everything else but keep legible. Add a vertical floating palette of 6 line icons at far left (purple pointer, hand, circle plus, connector, note, frame). Maintain same top corners and bottom legends.
```

## [connect.png](connect.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Show the fleeting moment of CREATING the relation between Мара Вей and Ключ отлива by dragging from the woman to the key. Keep the clean dotted whiteboard and the 10 circular artworks in the exact locations. Replace thick solid purple arrow with dashed purple line from Мара Вей to Ключ отлива, NO text on this dashed line. Show a tiny circular white anchor with purple outline at the departure point, and a black pointer cursor touching the key rim at destination. Highlight the woman and key with thin purple rings. Fade other nodes very slightly. Add a vertical floating white palette at far left of canvas with six monochrome line icons: pointer, hand, circle plus, highlighted indigo connector arrow, sticky note, frame.
Directly BELOW THE KEY around x 48%, y 76%, not covering the key title or the woman, float ONE compact white contextual popup (width 28% height 27%, subtle shadow, crisp border). Popup header says "Новая связь", X at far right. Second row reads "Мара Вей → Ключ отлива". Third row a full-width neutral dropdown with text "владеет" and down chevron. Fourth row "Вес" and five small numbered buttons 1 2 3 4 5 horizontally arranged with only 5 selected in purple. Bottom of popup a neat black full-width button "Связать". No extra fields or text anywhere. This is an uncluttered local tool bubble, no long form or drawer. No extra connections.
```

## [filter.png](filter.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. The user applied a weight filter at minimum weight 4. Show a calm, focused canvas with EXACTLY THREE nodes in the SAME LOCATIONS from reference, "Мара Вей" navigator lower left (25%,69%), "Ключ отлива" brass key in center (47%,50%), "Северный шлюз" gate slightly above to right (69%,32%). IMPORTANT remove all other nodes, their labels and connections, clean dotted white canvas where they used to be. Keep only two thick edges "владеет · 5" purple arrow from Мара Вей to key, "открывает · 5" slate arrow from key to gate. Negative space is GOOD. Keep legend, zoom controls, top left world-picker, central search and + Создать button. Replace top right filter icon with a white pill button with filter icon, indigo text "Вес от 4" and close X. Open a small white floating filter popover immediately underneath, about 285px wide at extreme right edge, does NOT obscure the gate. Popover heading "Минимальный вес", one row of segmented buttons 1 2 3 4 5, only number 4 highlighted in indigo, below a quiet text link "Сбросить". Add vertical floating palette of 6 line icons at far left (purple pointer, hand, circle plus, connector, note, frame). No other controls.
```

## [board.png](board.png)

Основа — map.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Zoom out to show an OVERVIEW of THREE distinct work areas on one huge board. At bottom right zoom is "45%". This is an elegant Miro-style working board. Preserve floating search, world, create controls on top and weight legend at bottom. Add ONE slim floating vertical white tool palette on left, centered vertically, with six monochrome line icons only: purple active pointer arrow, hand, circle with plus, connector arrow, sticky note, frame. The canvas now has 3 thin pale rounded rectangular frame outlines drawn on it (no fills), each with a large legible bold short header label OUTSIDE above its top left edge. Lots of white space separating the frames.
The BIG frame on left occupies 50% of canvas width from x 9% to 59%, y 19% to 82%, named "У Северного шлюза". Inside it redraw a smaller version of the network in the reference: circular nodes for guild "Дом соли", navigator "Мара Вей", center "Ключ отлива", gate "Северный шлюз", perk "Слух глубин" and port "Порт". Key has purple ring, purple arrow from Мара Вей to key "владеет · 5". Fewer lines, other links also weighted but grey. Avoid excess text.
The UPPER RIGHT frame from x 65% to 95% y 17% to 47% named "Глава 7". Contains small circle of a ferry "Паром" linked to small circle showing the SAME brass key "Ключ отлива" and a small pale butter-yellow sticky note saying exactly "Кто видел передачу?" in neat sans type on two lines, no other words on note.
The LOWER RIGHT frame x 65-95% y 57-85% titled "Умения Мары". Contains 3 small circles, wave "Чтение волн", radiating sonar "Слух глубин", blue vial "Сосуд эха" connected by arrows, arranged naturally. DO NOT connect any frames to each other. Three spacious groups with a few nodes each, freeform and easy to read. No duplication of toolbars or icons outside the frames. Only one sticky note. Make it a clean, professional worldbuilding board in active use.
```

Уточнение к первому результату

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Tiny surgical edit. Everything is perfect EXCEPT ONE label. Remove the entire small white label "открывает · 5" from the upper grey arc between sailboat crest and gate. The arc should be an unlabelled thin light gray line instead. Leave the diagonal thick grey connection from key to gate exactly as is, unlabelled. Keep all other labels, pictures, controls and positions as they are, unchanged. No new elements.
```

## [lore.png](lore.png)

Основа — board и логотип LORE.

```text
Use case: ui-mockup. Precise tiny branding edit. The FIRST reference is the exact desktop board screenshot to keep, landscape 1585 × 992. The SECOND reference is the LORE wordmark to insert. Replace the layers icon in the small white world switcher at the TOP LEFT of the first screenshot with the entire LORE wordmark from the second reference in its original design. LORE is a small 86px wide by 27px high logo, black L R E and vivid indigo O with two nodes. Expand the top left white pill horizontally to the right to accommodate this change. It now has the wordmark LORE, then a very thin light gray vertical divider, then the same "Море стекла" chevron down. Keep this control the same height as other top controls. The brand should appear only once and very small.
Preserve absolutely everything else exactly as in the FIRST reference, same wide 16:10 viewport, node placement, group frames, all Russian names, weights, numbers, sticky note, dots and same toolbar. Make no other changes to any nodes or lines. No extra text. No floating logo elsewhere, no watermark.
```

## [add.png](add.png)

Основа — board.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LoreMaker, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, weighted connections like in the reference, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Edit only the upper right frame "Глава 7". In this scene the writer is about to add a second occurrence of the key here. Keep the rest of the board exactly unchanged. Remove the circular key and its label and connection in the UPPER RIGHT FRAME ONLY, keep the left frame including its key intact. In place of the removed key, show a small dotted indigo circle with a plus. Immediately below this plus, floating over the board towards the right edge, show ONE compact popover of width ~445 with off-white fill, 12px corners, subtle shadow, about 330px tall. The rest of the interface is still visible as is. Heading "Добавить в главу" and X at right. A focused input field in purple outline with "Ключ отлива". Muted text "Уже есть в мире" followed by a row with small round avatar of the same key, "Ключ отлива" and small muted "Предмет". Primary black button full-width "Поместить на доску". Simple gray text action below "+ Создать другой предмет". The purpose is to illustrate creating a reference to an existing entity in another frame. No other changes.
```

## [items.png](items.png)

Основа — lore.

```text
Use case: ui-mockup. A NEW screen of LORE, Russian worldbuilding graph editor. Wide desktop, 16:10. Use reference strictly ONLY for the consistent thin dotted white canvas background, top-left wordmark LORE with indigo O and world selector "Море стекла", the top center "Поиск по миру", sliders and "+ Создать" at top right, small white tool palette on left, zoom on lower right, Russian Inter font and miniature round artwork. REMOVE the entire old middle scene with rectangular frames, frame titles, labels, stickies and its connections, no such frames remain. Redesign the core workspace from scratch. This is the OVERVIEW OF CATEGORIES with one very large OPEN circular bubble containing four items. True clean circle packing. Ultra-legible whitespace, no decorative elements. Software UI screenshot, no browser chrome.
Large nearly transparent pale indigo circular area in the center of the board (50% x, 47% y, diameter 60% of SCREEN HEIGHT). Single thin periwinkle circular outline. Neatly INSIDE its top write bold "Предметы" with muted count "4" and chevron up. Inside this bubble, place exactly FOUR ROUND small illustrated item avatars with tiny labels beneath in a clean loose diamond or 2 by 2 layout with breathing room. Top left round detailed brass shell key "Ключ отлива", top right glass bottle "Сосуд эха", bottom left antique brass compass "Компас", bottom right bronze bell "Колокол". No connections inside this bubble. Small "+ Предмет" control toward bottom INSIDE the bubble.
Outside it EXACTLY FOUR smaller CLOSED category disks 165 px diameter homogeneous light pastel fill with fine border and simple crisp outline glyph above each name. At (20% x, 28% y) lilac closed group, users icon, "Персонажи" with count "1" below; (20%, 67%) warm light amber closed group, flag, "Фракции", "1"; (80%,28%) pale teal closed group, pin, "Места", "2"; (80%,67%) pale sky blue group, star glyph, "Умения", "2". Typography crisp dark graphite.
Exactly four quiet curved gray lines go from the rim of the large circle to the rim of each neighboring group. These are aggregate connections, NO arrowheads. Each has a tiny white centered count pill: upper left "2 связи", lower left "1 связь", upper right "1 связь", lower right "2 связи". Equal thin widths. Lines stop AT THE RIM, do not cross the category disks. No lines elsewhere, no connections between the outer groups.
BOTTOM LEFT instead of weight legend use floating white tab strip of independent sheets "Мир" (selected indigo underline), "Глава 7", "Умения Мары", plus icon. Bottom right zoom "65%". Keep beautiful reserved shadcn/ui, balanced composition, only five groups, one central disk with 4 illustrations, 4 closed groups. No sidebar, no drawer, no extra text.
```

## [world.png](world.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Collapse the large central category bubble into ONE small lavender disk in the exact center, slightly larger than the other four, ~280px diameter with clean thin purple rim. Remove the 4 illustrations INSIDE it and the interior + Предмет button and old heading completely. Instead put a crisp thin outline cube glyph inside this disk and centered underneath that bold "Предметы" then count "4" and a small chevron down below. Same design as the 4 outer closed disks. Leave the other 4 closed category disks as they are. Four gently curved uniform thin gray lines connect each outer bubble border to central disk border, with the same badges "2 связи" northwest, "1 связь" southwest, "1 связь" northeast, "2 связи" southeast. No other lines. Lots of white space. Keep tabs and all controls same. Top left "LORE | Море стекла".
```

## [pair.png](pair.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. This is a close-up of one selected bundle "2 связи" between the Characters and Items bubbles. Keep the same controls and tabs but replace the whole diagram with ONLY TWO LARGE circular open bubbles, no other categories. One translucent pale lavender circle centered at x=27%,y=49%, diameter 440px has heading INSIDE "Персонажи  1" and small chevron. Inside that a round portrait of a female dark-haired sailor with white rim and caption "Мара Вей". Other larger pale indigo circle centered at x=72%,y=49%, diameter 635px with "Предметы  4" and chevron above the same 4 item avatars in same 2x2 formation. Left column Ключ отлива above Компас. Right column Сосуд эха above Колокол. All captions below. Keep wide separation between the two bubbles. Exactly TWO arrows cross from inside first large bubble to inside second bubble starting at the rim of the same portrait and ending at the actual item nodes. One THICK indigo gently curved arrow from the portrait up to the shell key, ending precisely on the key circle, with small white label "владеет · 5" centered at midpoint. A second thin gray arrow goes from the same portrait down to compass with white label "носит · 2". No other connections whatsoever. Top left LORE | Море стекла. White button "К категориям" with back arrow below top left toolbar. This is a readable uncluttered graph of nested circles, always render both connecting arrows from woman to the two things. Keep all sheet tabs bottom left like reference. No drawer.
```

## [start.png](start.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Show the FIRST step in building this world, when the board is totally empty except for ONE freshly created bubble preview. Keep top bar with LORE | Море стекла, search and Create, left tool rail, dotted background, bottom right zoom 65%; bottom left tabs now ONLY "Мир" underlined in indigo and "+" to its right, no other tabs. Remove ALL original nodes, items, bubbles and connections. Instead a single soft lavender pastel disk 310px diameter with a thin indigo outline, centered at x=34% y=48%. Inside it show a crisp outlined cube, below that bold "Предметы", below that gray "0". No other objects, nothing behind disk.
Rightmost third of screen has ONE tall floating white panel, thin gray border, subtle shadow, gently rounded corners, with lots of whitespace. Large heading "Новая категория", X close top right. Form top to bottom. Label "Название" above active field "Предметы". Then label "Один объект" over field "Предмет". Then label "Значок" over a row of five monochrome icon buttons (outline cube selected lavender, person, flag, location pin, star). Next "Цвет" with 5 pastel circle swatches lavender selected, sky blue, green, amber, pink. Thin divider. Checked box "Показать на листе «Мир»". At bottom large black full width button "Создать категорию". One beautiful simple Russian shadcn-style panel, no extra text, no other UI. User previews their new category in an empty world.
```

## [create.png](create.png)

Основа — start.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. User just created Предметы and is typing their very first item. Retain EXACT first board controls, bottom left "Мир" and plus only. In center left replace the lavender disc by a larger open lavender circle. Inside top of circle, visible header "Предметы  1" and chevron up. In its middle is one small white-rimmed round illustrated avatar of an antique brass key with a scallop shell bow on cream, with black caption "Ключ отлива". Near bottom inside the disk small white "+ Предмет" button. Nothing else on board.
Replace contents of white right drawer with item creation form. First line small cube outline icon then "Предметы" and X. Header "Новый предмет". Label "Название" above an active input containing "Ключ отлива". Label "Изображение" over a small round thumbnail of the brass key with shell bow and text button "Заменить". Label "Описание" over textarea containing exactly "Латунный ключ с раковиной вместо кольца." Divider and small plus then "Добавить свойство". At bottom one large black button "Создать предмет". Keep all other details as before, no extra UI, no colors outside the original palette.
```

## [field.png](field.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Show the right-side sheet for DEFINING A CUSTOM PROPERTY for all objects in the category. Shift category graph left so that the main lavender Предметы circle with all four items is centered at x=41% and fully visible. Allow rightmost two outer circles to flow off screen behind drawer. Keep all 4 item circles, counts, left icons, tabs "Мир", "Глава 7", "Умения Мары", plus unchanged. NO dimming. One white right drawer from x67% to 99%, beginning just below the top controls ending above zoom control, border and subtle shadow, generous white. Clean simple SaaS form with crisp typography.
Top of drawer: tiny cube icon and grey breadcrumb "Предметы", X close at top right. Large bold "Новое свойство".
Form rows from top to bottom. Each small label immediately ABOVE its input:
"Название" input showing "Масса".
"Тип значения" dropdown showing "#  Число" and a down chevron.
Two fields side by side: "Единица" with "г", "Минимум" with "0".
"Где использовать" with two radio options, selected indigo radio "У всех предметов", empty radio "Только у ключа".
Light divider. Small gray note "У 4 предметов появится пустое поле."
One full-width black button with white text "Добавить свойство" at bottom. No extra lettering, no tables. Preserve the dots and the light airy design.
```

## [item.png](item.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Show the state after clicking on the brass key and entering its mass. Shift whole graph left a little so main lavender circle is centered slightly left at x40% and fits with 4 round item illustrations, to the right open a single, wide white drawer (rightmost 32% of canvas, from below top controls to just above zoom control) covering the right pair of outside bubbles. Keep bottom left sheet tabs. Soft shadow. Highlight ONLY the key circle with a thin purple selection ring. No dimming, no frames, preserve MOST of the screen as graph.
Drawer header tiny outline cube icon and small label "Предмет" on left, expand and X on right. Bold title "Ключ отлива" below. Short text "Латунный ключ с раковиной вместо кольца." Thin separator. Below section heading bold "Свойства" with + button at far right. Two neat rows. First row muted "Материал" with value "Латунь" aligned at right. Second row muted "Масса" with a small active, indigo outline input field containing exactly "180" with muted unit "г" inside the input at right. Thin divider.
Heading "Связи" with + at right. Four neat text rows with small simple thin line icons left:
Мара Вей      владеет · 5
Северный шлюз    открывает · 5
Дом соли        создал · 3
Слух глубин     требует · 2
At bottom one outlined button "История" with clock icon and one black full width button "Показать связи" with network icon. Preserve high precision readable Russian and all four illustrated items in the bubble and bottom sheet tabs.
```

## [chapter.png](chapter.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Switch to the SECOND sheet for an author writing a book. At bottom left keep 3 sheet tabs, "Мир", active "Глава 7" underlined in indigo, "Умения Мары", plus icon. Preserve all controls and LORE logo. REMOVE THE ENTIRE OLD GRAPH OF BUBBLES. Completely new layout for a SCENE sheet. Lightly dotted board, large open space. In the middle ONE big, very thin gray rounded rectangular frame about 75% of screen width by 62% of screen height, with bold black title "Передача ключа" outside upper left of the frame. Inside frame place three crisp round illustrated nodes in a loose triangle across left and central part with very wide space between each. Top left circular illustration of a ferry on calm water caption "Паром". Bottom left female dark haired sailor portrait in circle caption "Мара Вей". Center right in circle the exact same illustrated "Ключ отлива" brass key node with label as in reference. Thin dotted outline between ferry and woman caption "спасла". Thick indigo arrow between woman and key caption "владеет · 5". No other connections. Near the right inside of the frame is a single small pastel yellow square sticky note with neat, clear 2-line text "Кто видел передачу?" and slight shadow. No other text or cards. The focus is the same item appearing in the book sheet. Do not include category bubbles or any other circles. This is a minimalist whiteboard for a story.
```

## [skills.png](skills.png)

Основа — items.

```text
Use case: ui-mockup. Edit this exact desktop screenshot of LORE, a beautiful clean freeform whiteboard for worldbuilding, showing ONE other state of the same interface at the same wide ~16:10 ratio. Keep light dotted infinite canvas, exact top controls with same font, illustrated circular avatar nodes with labels below, LORE logo top left and sheet tabs bottom left, neutral shadow and rounded shadcn-style controls, crisp legible Russian, no browser chrome, no watermarks. Preserve the same art, typography and screen proportions. Switch to THIRD sheet of the same project. Keep bottom tabs exactly but underline "Умения Мары" as active in indigo; leave "Мир" and "Глава 7" unselected. Keep the white LORE board dotted background and toolbars identical. Remove all preexisting nodes, category bubbles, counts, and diagram, REPLACE WITH THE FOLLOWING SPARSE LEFT-TO-RIGHT SKILL GRAPH. A SINGLE large thin understated gray rounded rectangle frame with header "Дерево умений" outside the frame at top left. Inside, FOUR round illustrated nodes forming a simple horizontal tree. Left at (21%, 49%) a round illustration of a blue wave, caption "Чтение волн". Center at (47%,49%) sonar symbol over dark water, white rim and indigo ring, caption "Слух глубин". Right two nodes: at (76%,32%) the blue bottle "Сосуд эха" and (76%,68%) the same scallop brass key "Ключ отлива". One indigo arrow from wave to sonar; one indigo arrow from sonar diagonally up to bottle with white label "Ранг 1"; one gray arrow from sonar diagonally down to key with small lock icon and label "Ранг 2". No other lines, circles, boxes or text. At top right inside frame, a single small quiet white button with a sliders icon and black text "Проверить сборку". No sidebar. This is a RPG skill-tree sheet in a worldbuilding tool. Crisp Russian text.
```

## [atlas.png](atlas.png)

Встроенный ImageGen. Восемь миниатюр для «Атласа» и «Орбиты». Первый ряд — ключ, компас, сосуд и колокол. Второй ряд — Мара, шлюз, порт и знак гильдии.

```text
Use case: UI asset sheet for LORE. Make an attractive highly detailed illustrated atlas of EIGHT distinct collectible illustrated square miniature portrait paintings arranged edge-to-edge, 4 columns x 2 rows, in a landscape 2:1 image. UNIFORM PRECISE GRID, each of 8 paintings fills exactly one square, all the same size. No outer margins. No inner gutters. No borders between images. The central 70 percent of each square should work well as an avatar cropped to a circle in CSS. Crisp, beautiful, warm yet moody maritime fantasy, jewel-toned oil and gouache realism. Clear silhouettes against contrasting backgrounds. No writing, lettering, labels, symbols, watermarks or ornament frames anywhere.
TOP ROW left to right:
1. A single polished ornate brass key with a scallop shell as its bow, lying diagonally from bottom left toward top right over dark petrol teal folded velvet silk. Make it large and clearly legible, brilliant gold metal, directional light.
2. Nautical magnetic compass with a brass rim, ivory compass rose, lying on a mariner's map on a wooden table.
3. Beautiful small crystalline stoppered blue potion bottle containing luminescent seawater on a muted ivory-sand beach background.
4. A classic gleaming bronze ship bell with clapper in warm sun against deep oxblood red background.
BOTTOM ROW left to right:
1. Portrait of a fearless female ship pilot, dark brown windswept hair, three quarter profile, mid 30s, rich navy coat, a golden earring, warm skin and pale stormy sky, cinematic.
2. Dramatic stone coastal watergate with sun shining through arch in cliffs over turquoise ocean.
3. A bright saltwater harbour scene with tall masts and ships at sunset and small houses near the lighthouse.
4. Detailed heraldic insignia of a golden tall sailing ship with two laurel branches on blackened midnight blue uniform fabric.
Vivid premium editorial imagery for small thumbnail UI. All eight images must be individual square compositions, centered at exact positions on a regular grid of four columns and two rows.
```

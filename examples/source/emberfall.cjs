const { project, processes, trees, text, field, choice } = require('./kit.cjs');

module.exports = () => {
  const p = project('project-emberfall', 'Emberfall', `Emberfall is a small story game about a courier, a borrowed ship and a lighthouse that went dark. This project holds the whole design: the world, two linked quests, three upgrade trees and the plan to ship the demo.

## Start here

Open **The dark lighthouse** and press **Try it** to play the quest as text. Then open **Ash’s skills** to spend points, and **World map** to see who lives where.
`, undefined, ['scenarios', 'progression']);
  p.category('cat-place', 'Places', { color: '#e9b872', shape: 'hexagon', symbol: 'map', attributes: [
    choice('danger', 'Danger', ['Safe', 'Risky', 'Deadly'], { default: 'safe' }), text('mood', 'Mood'), field('art', 'Concept art', 'image')],
    presentation: { kind: 'profile', subtitle: 'mood', status: 'danger', facts: [] } });
  p.category('cat-character', 'Characters', { color: '#96aaff', symbol: 'users', attributes: [
    text('role', 'Role'), field('height', 'Height', 'integer', { unit: 'cm', min: 0 }), text('wants', 'Wants'),
    field('home', 'Home', 'reference', { target: 'cat-place' }), field('portrait', 'Portrait', 'image')],
    presentation: { kind: 'profile', subtitle: 'role', facts: ['home', 'height'] } });
  p.category('cat-hero', 'Playable', { parent: 'cat-character', color: '#f5c65d', symbol: 'star', attributes: [
    field('level', 'Level', 'integer', { min: 1, max: 20, default: 1 }), field('trust', 'Trust of Port Ember', 'integer', { min: 0, max: 10, default: 0 })],
    presentation: { kind: 'profile', subtitle: 'role', facts: ['level', 'trust', 'home'] } });
  p.category('cat-material', 'Materials', { color: '#a9b4c4', symbol: 'gem', attributes: [
    choice('rarity', 'Rarity', ['Common', 'Rare', 'Unique'], { default: 'common' }), field('found', 'Found in', 'reference', { target: 'cat-place' })] });
  p.category('cat-item', 'Items', { color: '#73cdb5', shape: 'square', symbol: 'package', attributes: [
    field('material', 'Material', 'reference', { target: 'cat-material', open: true }), field('price', 'Price', 'integer', { unit: 'coins', min: 0 }), text('effect', 'Effect'), field('blade', 'Blade length', 'number', { unit: 'cm', min: 0 })],
    presentation: { kind: 'profile', subtitle: 'effect', facts: ['material', 'price'] } });
  p.category('cat-ship', 'Ships', { color: '#77c8ef', shape: 'hexagon', symbol: 'ship', attributes: [
    field('crew', 'Crew', 'integer', { min: 0 }), field('speed', 'Speed', 'integer', { unit: 'knots', min: 0 })],
    presentation: { kind: 'profile', facts: ['crew', 'speed'] } });
  p.relation('rel-lives', 'lives in', { source: 'cat-character', target: 'cat-place', attributes: [] });
  p.relation('rel-knows', 'knows', { source: 'cat-character', target: 'cat-character', attributes: [text('how', 'How')] });
  p.relation('rel-carries', 'carries', { source: 'cat-character', target: 'cat-item', attributes: [] });
  p.relation('rel-road', 'leads to', { source: 'cat-place', target: 'cat-place', attributes: [text('way', 'Way')] });
  p.relation('rel-appears', 'takes place in', { source: 'cat-process', target: ['cat-place', 'cat-character'], attributes: [] });
  const { process } = processes(p, { many: 'Quests',
    attributes: [text('summary', 'Summary'), field('coins', 'Coins', 'integer', { min: 0 }), field('xp', 'Experience', 'integer', { min: 0 })],
    presentation: { kind: 'profile', subtitle: 'summary', facts: ['coins', 'xp'] } });
  const { tree } = trees(p, 'Upgrade trees', 'Upgrades', [field('sight', 'Sight', 'integer', { unit: '%' }), field('calm', 'Calm', 'integer', { unit: '%' }), field('oil', 'Oil saved', 'integer', { unit: '%' })]);

  p.entity('loc-port', 'Port Ember', 'cat-place', { attributes: { danger: 'safe', mood: 'Warm lamps, cold sea' }, links: [['rel-road', 'loc-coast', { way: 'Coast path, one hour' }], ['rel-road', 'loc-deep', { way: 'By ship only' }]] },
    'The last harbour that still keeps a fire at night. Everyone here owes somebody a delivery.');
  p.entity('loc-coast', 'Cinder Coast', 'cat-place', { attributes: { danger: 'risky', mood: 'Black sand and gulls' }, links: [['rel-road', 'loc-lighthouse', { way: 'Broken stairs' }]] },
    'A strip of volcanic sand under the lighthouse. Low tide opens a cave with driftglass.');
  p.entity('loc-lighthouse', 'Old lighthouse', 'cat-place', { attributes: { danger: 'risky', mood: 'Silent, smells of oil' } },
    'Dark since the night the Warden took its lens. The first quest ends here.');
  p.entity('loc-deep', 'The Quiet Deep', 'cat-place', { attributes: { danger: 'deadly', mood: 'No wind, no echo' } },
    'Ships drift here with their lamps still burning. Reachable once the lighthouse shows the way.');

  p.entity('loc-tavern', 'The Last Lamp', 'cat-place', { parent: 'loc-port', attributes: { danger: 'safe', mood: 'Fish soup and gossip' } },
    'A tavern on the pier, two floors high. Mira lives above it and keeps her bench there.');
  p.entity('loc-pier', 'Long pier', 'cat-place', { parent: 'loc-port', attributes: { danger: 'safe', mood: 'Ropes and wet boards' } }, 'The Kestrel is moored at its end.');
  p.entity('loc-market', 'Lamp market', 'cat-place', { parent: 'loc-port', attributes: { danger: 'safe', mood: 'Forty lamps, no two alike' } }, 'Lampwrights sell here every evening. The brass is cheap, the glass is not.');

  p.entity('hero-ash', 'Ash', 'cat-hero', { mark: 'star', attributes: { role: 'Courier', height: 172, wants: 'To pay for the ship', home: p.ref('loc-port'), level: 2, trust: 1 },
    links: [['rel-lives', 'loc-port'], ['rel-knows', 'npc-mira', { how: 'Apprentice' }, 3], ['rel-carries', 'itm-lantern', {}, 2]] },
    `Ash carries parcels nobody else wants to carry. The player.

Ash never lies to Mira, even when a lie would be kinder. Dialogue should keep that rule.

<!-- document: Voice -->

Short sentences. Ash answers a question with a question when money is involved.

- "Parcels don't ask. Neither do I."
- "The sea is cheaper than the road. Usually."

<!-- document: Open questions -->

- [ ] Who taught Ash to sail?
- [x] Does Ash keep the lens at the end? Only on the bright path.`);
  p.entity('npc-mira', 'Mira Holt', 'cat-character', { attributes: { role: 'Lampwright', height: 164, wants: 'The lighthouse lit again', home: p.ref('loc-port') },
    links: [['rel-lives', 'loc-port'], ['rel-knows', 'npc-warden', { how: 'Former partner' }, 2]] }, 'Built the lens of the old lighthouse. Teaches Ash to read light.');
  p.entity('npc-warden', 'The Warden', 'cat-character', { mark: 'skull', attributes: { role: 'Keeper of the Quiet Deep', height: 198, wants: 'Nobody else to follow the light', home: p.ref('loc-deep') },
    links: [['rel-lives', 'loc-deep'], ['rel-carries', 'itm-lens', {}, 3]] }, 'Not evil. His crew followed the light into the Deep and never came back, so he put the light out.');
  p.entity('npc-tam', 'Tam', 'cat-character', { attributes: { role: 'Ferryman', height: 181, wants: 'A quiet season', home: p.ref('loc-port') }, links: [['rel-lives', 'loc-port'], ['rel-knows', 'hero-ash', { how: 'Lent the ship' }]] },
    'Owns the Kestrel and lends it with a long list of rules.');

  p.entity('mat-driftglass', 'Driftglass', 'cat-material', { attributes: { rarity: 'rare', found: p.ref('loc-coast') } }, 'Sea-worn volcanic glass. Holds light for a night. Collected at **Cinder Coast** when the tide is low.');
  p.entity('mat-brass', 'Brass', 'cat-material', { attributes: { rarity: 'common', found: p.ref('loc-port') } }, 'Salvaged from ship fittings.');
  p.entity('mat-deepsalt', 'Deepsalt', 'cat-material', { attributes: { rarity: 'unique', found: p.ref('loc-deep') } }, 'Only forms where nothing moves. Makes any lamp burn cold and blue.');
  p.entity('itm-lantern', 'Courier lantern', 'cat-item', { attributes: { material: p.ref('mat-brass'), price: 15, effect: 'Shows hidden footprints' } }, 'The first tool. Every puzzle in the demo can be solved with it.');
  p.entity('itm-lens', 'Lighthouse lens', 'cat-item', { mark: 'key-round', attributes: { material: p.ref('mat-driftglass'), effect: 'Lights the way to the Quiet Deep' } }, 'The object both quests are about.');
  p.entity('itm-rope', 'Tarred rope', 'cat-item', { attributes: { material: 'Hemp and tar', price: 4, effect: 'Opens the cliff shortcut' } }, 'Sold by Tam.');
  p.entity('itm-blade', 'Keeper’s blade', 'cat-item', { attributes: { material: p.ref('mat-deepsalt'), price: 120, effect: 'Glows near the Quiet Deep', blade: 71 } }, 'The short sword of a lighthouse keeper. Its drawing holds the real sizes: change the blade here and the drawing can follow.');
  p.entity('ship-kestrel', 'Kestrel', 'cat-ship', { attributes: { crew: 2, speed: 7 }, links: [] }, 'A small two-mast ship with room for one cabin upgrade at a time. See **Kestrel upgrades**.');

  const gte = (path, value) => ({ op: 'gte', left: { field: { ref: 'subject', path } }, right: { value } });
  const mira = p.ref('npc-mira'), warden = p.ref('npc-warden');
  process('qst-lighthouse', 'The dark lighthouse', { order: 1, mark: 'flame', attributes: { summary: 'Find out why the light went out', coins: 40, xp: 120 },
    scenario: { inputs: [], variables: [{ key: 'told', name: 'Mira knows', type: 'boolean' }], outputs: [{ key: 'told', name: 'Mira knows the truth', type: 'boolean' }] },
    links: [['rel-appears', 'loc-lighthouse', {}, 3], ['rel-appears', 'npc-mira', {}, 2]] }, [
    ['start', 'Mira asks for help', { type: 'start', speaker: mira }, [['climb']], {}, 'The lamp was fine. Somebody took the lens. Go and look before the tide does.'],
    ['climb', 'How do you go up?', { type: 'choice' }, [['footprints', 'lantern', { label: 'Follow the footprints with the lantern' }], ['fall', 'stairs', { label: 'Run up the broken stairs' }]], {}, 'The stairs are missing every third step. Wet footprints shine on the wall.'],
    ['fall', 'The stairs give way', { type: 'step' }, [['footprints']], {}, 'You lose an hour and a boot. The prints are still there.'],
    ['footprints', 'A note under the lamp', { type: 'step', speaker: warden }, [['mira']], {}, 'It called them down. I will not let it call anyone else.'],
    ['mira', 'What do you tell Mira?', { type: 'choice', speaker: mira }, [['truth', 'truth', { label: 'The truth. Her partner did it' }], ['hide', 'hide', { label: 'Only that the lens is gone' }]], {}, 'Well? What is up there? I already have my coat on.'],
    ['truth', 'Mira sits down', { type: 'action', speaker: mira, action: { name: 'Mira knows', simulate: { told: true } } }, [['result']], {}, 'Then I owe him a word. Take my key, and next time I come along.'],
    ['hide', 'Mira nods', { type: 'action', speaker: mira, action: { name: 'Mira does not know', simulate: { told: false } } }, [['result']], {}, 'Only gone. Of course. Then go after it alone, if you must.'],
    ['result', 'Remember the choice', { type: 'output', outputs: { told: { input: 'told' } } }, [['end']]],
    ['end', 'The light stays dark', { type: 'end', result: 'completed' }, [], {}, 'Reward: 40 coins and 120 experience.']
  ], 'The first quest. It teaches the lantern and asks one honest question. Whatever you answer returns in **Into the Quiet Deep**.');
  process('qst-deep', 'Into the Quiet Deep', { order: 2, attributes: { summary: 'Bring the lens home, or leave it', coins: 150, xp: 400 },
    scenario: { inputs: [{ key: 'told', name: 'Mira knows the truth', type: 'boolean', required: true }], variables: [], outputs: [],
      requires: { op: 'all', of: [{ op: 'eq', left: { completed: p.ref('qst-lighthouse') }, right: { value: true } }, gte('level', 3)] } },
    links: [['rel-appears', 'loc-deep', {}, 3], ['rel-appears', 'npc-warden', {}, 3]] }, [
    ['start', 'The Kestrel sails', { type: 'start' }, [['who']], {}, 'No wind, and still the ship moves.'],
    ['who', 'Is Mira on board?', { type: 'condition', when: { op: 'eq', left: { input: 'told' }, right: { value: true } } }, [['together', 'true'], ['alone', 'false']]],
    ['together', 'Mira speaks first', { type: 'step', speaker: mira }, [['warden']], {}, 'You could have asked me. All these years, and you could have asked.'],
    ['alone', 'The Warden waits', { type: 'step', speaker: warden }, [['warden']], {}, 'She sent a courier. Of course she did.'],
    ['warden', 'The lens is on the table', { type: 'choice', speaker: warden }, [
      ['home', 'talk', { label: 'Ask him to come home', when: gte('trust', 3) }], ['taken', 'take', { label: 'Take the lens' }], ['left', 'leave', { label: 'Leave it with him' }]], {}, 'Take it. I will not stop you.'],
    ['home', 'Two lamps return', { type: 'end', result: 'together' }, [], {}, 'The lighthouse is lit and the Warden keeps it.'],
    ['taken', 'The light returns', { type: 'end', result: 'light' }, [], {}, 'Ships find the harbour again. Some follow the light too far.'],
    ['left', 'The coast stays dark', { type: 'end', result: 'dark' }, [], {}, 'Nobody else is lost. Port Ember slowly empties.']
  ], 'Opens when **The dark lighthouse** is completed **and** Ash is level 3 or higher. Three endings.');

  const count = (key, op, by) => ({ key, op, by: typeof by === 'string' ? { input: by } : { value: by } });
  const over = key => ({ op: 'lte', left: { input: key }, right: { value: 0 } });
  process('qst-hound', 'The hound under the pier', { order: 3, attributes: { summary: 'Keep the long pier safe for one night', coins: 25, xp: 60 },
    scenario: { inputs: [], variables: [{ key: 'life', name: 'Your life', type: 'integer', value: 6, min: 0, max: 6 }, { key: 'hound', name: 'Hound life', type: 'integer', value: 12, min: 0, max: 12 },
      { key: 'charge', name: 'Lantern charge', type: 'integer', value: 2, min: 0, max: 2 }, { key: 'score', name: 'Score', type: 'integer', value: 0 }], outputs: [] },
    links: [['rel-appears', 'loc-pier', {}, 3]] }, [
    ['start', 'The boards creak', { type: 'start' }, [['round']], {}, 'Something heavy breathes under the pier. It smells the oil in your lantern.'],
    ['round', 'The hound circles you', { type: 'choice' }, [
      ['dead', 'flash', { label: 'Flash the lantern', when: { op: 'gt', left: { input: 'charge' }, right: { value: 0 } }, changes: [count('charge', 'subtract', 1), count('hound', 'subtract', 5), count('score', 'add', 2)] }],
      ['dead', 'strike', { label: 'Strike with the blade', changes: [count('hound', 'subtract', 3), count('score', 'add', 1)] }],
      ['dead', 'rest', { label: 'Step back and breathe', changes: [count('life', 'add', 3)] }]], {}, 'Your life: {Your life}. Flashes left: {Lantern charge}. The hound still has {Hound life}.'],
    ['dead', 'Is the hound beaten?', { type: 'condition', when: over('hound') }, [['won', 'true'], ['bite', 'false']]],
    ['bite', 'The hound bites', { type: 'step', changes: [count('life', 'subtract', 2)] }, [['fallen']], {}, 'Cold teeth, and sea water in the wound.'],
    ['fallen', 'Are you down?', { type: 'condition', when: over('life') }, [['lost', 'true'], ['round', 'false']]],
    ['won', 'Quiet under the pier', { type: 'end', result: 'won', changes: [count('score', 'add', 'life')] }, [], {}, 'The hound slides back into the water. You kept {Your life} life. Score: {Score}.'],
    ['lost', 'You wake up at the inn', { type: 'end', result: 'failed' }, [], {}, 'Somebody carried you. Score: {Score}. The hound is still out there.']
  ], 'A short fight that counts: two lives, the charge of the lantern and a score. Open **Values** to change where they start, and an answer to change what it costs.');

  // A fight in a ring. The captain shows his next move, you answer it, and the numbers are told as they are counted.
  const sets = values => Object.entries(values).map(([key, value]) => count(key, 'set', value));
  const health = (key, name, value, more) => ({ key, name, type: 'integer', value, min: 0, max: value, ...more });
  const number = (key, name) => ({ key, name, type: 'integer', min: 0 });
  const next = value => ({ op: 'eq', left: { input: 'move' }, right: { value } });
  process('qst-captain', 'The drowned captain', { order: 4, mark: 'swords', attributes: { summary: 'Win a duel on a wreck that the tide is taking', coins: 90, xp: 200 },
    scenario: { inputs: [], variables: [health('health', 'Your health', 20), health('captain', 'Captain’s health', 30), health('flasks', 'Flasks', 2),
      number('blow', 'His blow'), number('guard', 'His guard'), number('attack', 'Your attack'), number('block', 'Your block'), number('dealt', 'Damage dealt'), number('taken', 'Damage taken'), number('move', 'His next move')], outputs: [] },
    links: [['rel-appears', 'loc-coast', {}, 3]] }, [
    ['start', 'He climbs aboard', { type: 'start' }, [['heavy']], {}, 'Water runs out of his sleeves. “One of us stays with the ship.”'],
    ['heavy', 'He lifts the anchor', { type: 'step', changes: sets({ blow: 8, guard: 0, move: 2 }) }, [['fight']], {}, 'A slow, heavy swing. It will hurt, and it leaves him open.'],
    ['quick', 'He draws the sabre', { type: 'step', changes: sets({ blow: 5, guard: 1, move: 3 }) }, [['fight']], {}, 'Short and fast. He hardly covers himself.'],
    ['shield', 'He hides behind a hatch', { type: 'step', changes: sets({ blow: 3, guard: 5, move: 1 }) }, [['fight']], {}, 'Most blows will end in the wood. A good moment to breathe.'],
    ['fight', 'Your move', { type: 'choice' }, [
      ['hit', 'strike', { label: 'Strike: attack 6, block 1', changes: sets({ attack: 6, block: 1 }) }],
      ['hit', 'hard', { label: 'Strike hard: attack 10, his blow +2', changes: [...sets({ attack: 10, block: 0 }), count('blow', 'add', 2)] }],
      ['hit', 'block', { label: 'Block: attack 2, block 6', changes: sets({ attack: 2, block: 6 }) }],
      ['hit', 'drink', { label: 'Drink a flask: health +8, block 1', when: { op: 'gt', left: { input: 'flasks' }, right: { value: 0 } },
        changes: [count('flasks', 'subtract', 1), count('health', 'add', 8), ...sets({ attack: 0, block: 1 })] }]], {},
    'Your health: {health}. The captain: {captain}. His blow is {blow}, his guard is {guard}.'],
    ['hit', 'You strike', { type: 'step', changes: [count('dealt', 'set', 'attack'), count('dealt', 'subtract', 'guard'), count('captain', 'subtract', 'dealt')] }, [['down']], {}, 'Attack {attack} − guard {guard} = {dealt} damage. The captain has {captain} left.'],
    ['down', 'Is the captain down?', { type: 'condition', when: over('captain') }, [['won', 'true'], ['hurt', 'false']]],
    ['hurt', 'He strikes back', { type: 'step', changes: [count('taken', 'set', 'blow'), count('taken', 'subtract', 'block'), count('health', 'subtract', 'taken')] }, [['standing']], {}, 'Blow {blow} − block {block} = {taken} damage. You have {health} left.'],
    ['standing', 'Are you down?', { type: 'condition', when: over('health') }, [['lost', 'true'], ['sabre', 'false']]],
    ['sabre', 'Does he draw the sabre?', { type: 'condition', when: next(2) }, [['quick', 'true'], ['hatch', 'false']]],
    ['hatch', 'Does he hide?', { type: 'condition', when: next(3) }, [['shield', 'true'], ['heavy', 'false']]],
    ['won', 'The ship is yours', { type: 'end', result: 'won' }, [], {}, 'He lets go of the rail. You are still standing with {health} health.'],
    ['lost', 'The tide takes you', { type: 'end', result: 'failed' }, [], {}, 'You wake up on the sand. The captain had {captain} health left.']
  ], `A boss fight in a ring: he shows a move, you answer, both blows are counted, and the next round begins until somebody has no health left.

## How a round is counted

- Your attack − his guard = damage dealt
- His blow − your block = damage taken
- Less than zero counts as zero

He repeats three moves: the anchor, the sabre, the hatch. Blind strikes lose. Block the anchor, strike hard at the sabre, and drink behind the hatch.`);

  tree('tree-ash', 'Ash’s skills', 5, [
    ['read', 'Read the light', 3, 1, [], 'The lantern shows older footprints with each rank.'],
    ['steps', 'Quiet steps', 2, 1, [], 'Gulls and guards notice you later.'],
    ['climb', 'Cliff runner', 1, 2, [['steps', 1]], 'Climb without a rope.'],
    ['memory', 'Light memory', 1, 2, [['read', 2]], 'Replay what a lamp has seen.'],
    ['whisper', 'Speak to the Deep', 1, 3, [['memory', 1], ['climb', 1]], 'The Warden answers a question honestly.']
  ], 'Personal upgrades. One point per level. A locked skill says what it needs.', { order: 1 });
  tree('tree-kestrel', 'Kestrel upgrades', 4, [
    ['hull', 'Tarred hull', 2, 1, [], 'Survive one more reef hit per rank.'],
    ['sail', 'Storm sail', 2, 1, [['hull', 1]], '+2 knots per rank.'],
    ['lamp', 'Bow lamp', 1, 2, [], 'See drifting wrecks in the Quiet Deep.'],
    ['cabin', 'Second cabin', 1, 2, [['hull', 2]], 'Room for Mira.']
  ], 'Ship upgrades use the same rules as personal skills, with their own points.', { order: 2 });
  // Any learned neighbour opens the next star, so there are several ways to each end.
  const star = (symbol, attributes, size) => ({ symbol, attributes, ...(size && { size }) });
  tree('tree-lantern', 'Lantern constellation', 9, [
    ['spark', 'First spark', 1, 0, [], 'Every lampwright starts here.', star('flame', { sight: 5 })],
    ['wick', 'Trimmed wick', 1, 1, [['spark', 1]], 'The flame stops smoking.', star('droplet', { oil: 5 })],
    ['glass', 'Clean glass', 1, 1, [['spark', 1]], 'Light goes further.', star('eye', { sight: 5 })],
    ['breath', 'Held breath', 1, 1, [['spark', 1]], 'The flame does not shake when you do.', star('heart', { calm: 5 })],
    ['oil', 'Whale oil', 2, 1, [['wick', 1]], 'Burns longer with every rank.', star('flask-conical', { oil: 8 })],
    ['far', 'Far light', 2, 1, [['glass', 1]], 'Shows the next reef early.', star('compass', { sight: 8 })],
    ['quiet', 'Quiet hands', 2, 1, [['breath', 1]], 'The lantern makes no sound.', star('feather', { calm: 8 })],
    ['patience', 'A keeper’s patience', 1, 2, [['oil', 1], ['far', 1]], 'The lantern lasts a whole night.', star('hourglass', { oil: 15, calm: 5 }, 'notable')],
    ['truth', 'Honest light', 1, 2, [['far', 1], ['quiet', 1]], 'Footprints show who left them.', star('scan-eye', { sight: 20 }, 'notable')],
    ['storm', 'Storm flame', 1, 2, [['quiet', 1], ['oil', 1]], 'No wind puts it out.', star('cloud-lightning', { calm: 15 }, 'notable')],
    ['harbour', 'The whole harbour', 1, 3, [['patience', 1], ['truth', 1]], 'Every lamp in Port Ember answers yours.', star('castle', { sight: 30 }, 'keystone')],
    ['deep', 'A light for the Deep', 1, 3, [['truth', 1], ['storm', 1]], 'The Quiet Deep looks back, and does not call.', star('moon', { calm: 30, sight: -10 }, 'keystone')]
  ], 'A constellation opens from any learned neighbour. Press **Builder** to plan a whole path before spending a point.', { order: 3, progression: { look: 'web', builds: [
    { id: 'build-watcher', name: 'Watcher', points: 9, steps: ['spark', 'glass', 'far', 'truth', 'harbour'].map(key => 'tree-lantern-' + key) }] } });

  p.sheet('sheet-map', 'World map', 1, { mode: 'graph' }, [['loc-port', 0, 0], ['loc-coast', 320, -120], ['loc-lighthouse', 640, -190], ['loc-deep', 420, 250],
    ['npc-mira', -260, -110], ['hero-ash', -300, 60], ['npc-tam', -200, 210], ['npc-warden', 720, 260], ['ship-kestrel', 170, 330]]);
  require('./emberfall-drawings.cjs')(p);
  p.plan('plan-demo', 'Demo in spring', [
    ['write-one', 'Write the first quest', 'Ira', 'done', '2026-02-13', [], ['qst-lighthouse']],
    ['draw-port', 'Draw Port Ember', 'Leo', 'review', '2026-02-20', [], ['loc-port']],
    ['write-two', 'Write the second quest', 'Ira', 'doing', '2026-03-06', ['write-one'], ['qst-deep']],
    ['balance', 'Balance both upgrade trees', 'Sam', 'todo', '2026-03-13', [], ['tree-ash', 'tree-kestrel']],
    ['play', 'Play it from start to end', 'Sam', 'todo', '2026-03-20', ['write-two', 'draw-port', 'balance']]]);
  p.folders([
    ['folder-world', 'World', 'drawings', {}, ['draw-world']],
    ['folder-towns', 'Towns and houses', 'drawings', { parent: 'folder-world' }, ['draw-port', 'draw-tavern', 'draw-lighthouse']],
    ['folder-gear', 'Gear', 'drawings', {}, ['draw-blade', 'draw-kestrel']],
    ['folder-shore', 'Mainland', 'records', { of: 'cat-place' }, ['loc-port', 'loc-coast', 'loc-lighthouse']],
    ['folder-sea', 'Open sea', 'records', { of: 'cat-place' }, ['loc-deep']]]);
  return p.docs;
};

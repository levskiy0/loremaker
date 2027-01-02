// The world, a town, a house of two floors and a sword. Every size is real, in
// the unit of its drawing.
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

module.exports = p => {
  p.drawing('draw-world', 'The world', 2, { unit: 'km', road: 'rel-road', relation: 'rel-road', category: 'cat-place', grid: { step: 1 }, sheets: [{ id: 'map', name: 'Map', kind: 'plan' }] }, [
    ['map', 'area', 'sea', { look: 'water', points: box(0, 0, 64, 42), name: 'Ember Sea' }],
    ['map', 'area', 'mainland', { look: 'land', points: [[0, 0], [58, 0], [56, 5, -0.2], [50, 9, 0.25], [43, 9, -0.2], [36, 13, 0.3], [28, 15, -0.15], [22, 21, 0.25], [13, 25, -0.2], [6, 32, 0.2], [0, 34]] }],
    ['map', 'area', 'cinder', { look: 'sand', points: [[36, 13, 0.3], [28, 15, -0.1], [25, 11], [34, 7], [43, 9, -0.2]] }],
    ['map', 'area', 'pines', { look: 'forest', points: [[6, 5, 0.3], [18, 4, 0.2], [21, 11, 0.3], [12, 15, 0.3], [5, 12, 0.3]], name: 'Whisper pines' }],
    ['map', 'area', 'ridge', { look: 'rock', points: [[27, 2, 0.15], [44, 1, 0.25], [45, 5, 0.2], [30, 6, 0.3]], name: 'Broken ridge' }],
    ['map', 'area', 'quiet', { look: 'zone', color: '#7a6fb0', points: [[38, 27, 0.41], [54, 27, 0.41], [54, 38, 0.41], [38, 38, 0.41]] }],
    ['map', 'line', 'ember-river', { look: 'river', points: [[23, 0, -0.2], [23, 7, 0.25], [17, 17, -0.2], [18, 23.4]], name: 'Ember river' }],
    ['map', 'line', 'road-coast', { look: 'road', points: [[13, 23, 0.12], [24, 14, -0.12], [32, 10]], link: ['loc-port', 'loc-coast'] }],
    ['map', 'line', 'road-light', { look: 'path', points: [[32, 10, -0.15], [41, 7, 0.1], [53, 4]], link: ['loc-coast', 'loc-lighthouse'] }],
    ['map', 'line', 'road-deep', { look: 'border', points: [[13, 23, -0.2], [46, 32.5]], link: ['loc-port', 'loc-deep'] }],
    ['map', 'place', 'port', { at: [13, 23], ref: 'loc-port' }], ['map', 'place', 'coast', { at: [32, 10], ref: 'loc-coast' }],
    ['map', 'place', 'lighthouse', { at: [53, 4], ref: 'loc-lighthouse' }], ['map', 'place', 'deep', { at: [46, 32.5], ref: 'loc-deep' }],
    ['map', 'dimension', 'sailing', { from: [13, 23], to: [46, 32.5], offset: 4 }]
  ]);

  p.drawing('draw-port', 'Port Ember', 3, { of: 'loc-port', unit: 'm', road: 'rel-road', category: 'cat-place', grid: { step: 1 }, sheets: [{ id: 'town', name: 'Town', kind: 'plan' }] }, [
    ['town', 'area', 'shore', { look: 'land', points: [[0, 0], [180, 0], [180, 62, -0.1], [120, 70, 0.12], [60, 66, -0.1], [0, 78]] }],
    ['town', 'area', 'harbour', { look: 'water', points: [[0, 78, 0.1], [60, 66, -0.12], [120, 70, 0.1], [180, 62], [180, 130], [0, 130]], name: 'Harbour' }],
    ['town', 'line', 'high-street', { look: 'road', width: 6, points: [[0, 36, 0.06], [70, 44, -0.06], [180, 34]], name: 'High street' }],
    ['town', 'line', 'pier-lane', { look: 'road', width: 4, points: [[92, 43], [92, 70]] }],
    ['town', 'line', 'coast-path', { look: 'path', points: [[150, 36, 0.2], [180, 12]], name: 'To Cinder Coast' }],
    ['town', 'area', 'pier', { look: 'wood', points: box(88, 66, 8, 46), ref: 'loc-pier' }],
    ['town', 'area', 'square', { look: 'sand', points: box(28, 10, 34, 24), ref: 'loc-market' }],
    ['town', 'area', 'tavern', { look: 'building', points: box(100, 50, 12, 9), ref: 'loc-tavern' }],
    ...[[72, 12, 14, 10], [92, 10, 12, 13], [112, 14, 16, 10], [134, 10, 10, 14], [8, 48, 13, 10], [28, 48, 11, 9], [48, 50, 16, 9], [122, 48, 14, 10], [144, 46, 13, 11]].map((house, i) =>
      ['town', 'area', 'house-' + (i + 1), { look: 'building', points: box(...house) }]),
    ['town', 'item', 'stalls', { size: [3, 2], at: [34, 17], count: 6, step: 4.5, look: 'table' }], ['town', 'item', 'stalls-2', { size: [3, 2], at: [34, 26], count: 6, step: 4.5, look: 'table' }],
    ['town', 'item', 'kestrel', { size: [5, 18], at: [103, 98], ref: 'ship-kestrel', color: '#77c8ef' }],
    ['town', 'dimension', 'pier-length', { from: [88, 66], to: [88, 112], offset: -6 }]
  ]);

  const room = (sheet, id, points, name, look, extra) => [sheet, 'room', id, { points, name, ...(look && { look }), ...extra }];
  const shell = sheet => [
    [sheet, 'wall', sheet + '-shell', { width: 0.4, points: [[0, 0], [12, 0], [12, 9], [0, 9], [0, 0]] }]
  ];
  p.drawing('draw-tavern', 'The Last Lamp', 4, { of: 'loc-tavern', unit: 'm', grid: { step: 0.5 }, sheets: [
    { id: 'ground', name: 'Ground floor', kind: 'plan', level: 0, height: 3.2 }, { id: 'upper', name: 'Upper floor', kind: 'plan', level: 3.2, height: 2.8 },
    { id: 'section-a', name: 'Section A', kind: 'section', line: [[-1.5, 4], [13.5, 4]] }, { id: 'facade', name: 'Facade', kind: 'facade', line: [[-1.5, 10], [13.5, 10]], depth: 2 }] }, [
    room('ground', 'taproom', box(0, 0, 8, 9), 'Taproom', 'hall'), room('ground', 'kitchen', box(8, 0, 4, 5), 'Kitchen', 'service'), room('ground', 'store', box(8, 5, 4, 4), 'Store', 'service'),
    ...shell('ground'), ['ground', 'wall', 'g-inner', { points: [[8, 0], [8, 9]] }], ['ground', 'wall', 'g-cross', { points: [[8, 5], [12, 5]] }],
    ['ground', 'door', 'front', { at: [3, 9], width: 1.6, look: 'double' }], ['ground', 'door', 'to-kitchen', { at: [8, 2.5], turn: 90 }], ['ground', 'door', 'to-store', { at: [10, 5] }],
    ['ground', 'door', 'window-1', { at: [6, 9], width: 1.4, look: 'window' }], ['ground', 'door', 'window-2', { at: [0, 4], turn: 90, width: 1.4, look: 'window' }],
    ['ground', 'item', 'bar', { look: 'shelf', size: [0.8, 4], at: [6.6, 3.5], high: 1.1, name: 'Bar' }], ['ground', 'item', 'tables', { look: 'round', size: [1.2, 1.2], at: [1.8, 3.9], count: 2, step: 2.1, high: 0.75 }],
    ['ground', 'item', 'tables-2', { look: 'round', size: [1.2, 1.2], at: [1.8, 6.4], count: 2, step: 2.1, high: 0.75 }],
    ['ground', 'item', 'stove', { size: [1.4, 0.8], at: [10.9, 3.8], high: 0.9, name: 'Stove' }], ['ground', 'lift', 'stairs-up', { at: [1.4, 1.4], width: 2, to: { sheet: 'upper' } }],
    ['ground', 'dimension', 'g-width', { from: [0, 0], to: [12, 0], offset: 1.2 }], ['ground', 'dimension', 'g-depth', { from: [12, 0], to: [12, 9], offset: 1.2 }],
    room('upper', 'landing', box(0, 0, 4, 9), 'Landing', 'open'), room('upper', 'mira-room', box(4, 0, 8, 5), 'Mira’s workshop', undefined), room('upper', 'guest', box(4, 5, 8, 4), 'Guest room', undefined),
    ...shell('upper'), ['upper', 'wall', 'u-inner', { points: [[4, 0], [4, 9]] }], ['upper', 'wall', 'u-cross', { points: [[4, 5], [12, 5]] }],
    ['upper', 'door', 'to-mira', { at: [4, 3.4], turn: 90 }], ['upper', 'door', 'to-guest', { at: [4, 6.5], turn: 90 }], ['upper', 'door', 'u-window-1', { at: [3, 9], width: 1.4, look: 'window' }], ['upper', 'door', 'u-window-2', { at: [8, 9], width: 1.8, look: 'window' }],
    ['upper', 'item', 'bench', { look: 'table', size: [3, 0.9], at: [8, 3.9], high: 0.9, name: 'Lens bench' }], ['upper', 'item', 'bed', { size: [2, 1.6], at: [10.6, 7.8], high: 0.5, name: 'Bed' }],
    ['upper', 'lift', 'stairs-down', { at: [1.4, 1.4], width: 2, to: { sheet: 'ground' } }], ['upper', 'place', 'mira', { at: [6, 2], ref: 'npc-mira' }],
    ['section-a', 'area', 'roof-a', { look: 'wood', points: [[0.8, -6], [7.5, -9], [14.2, -6]], name: 'Roof' }], ['section-a', 'dimension', 'height-a', { from: [13.7, 0], to: [13.7, -6], offset: -1.3 }],
    ['facade', 'area', 'roof-f', { look: 'wood', points: [[0.8, -6], [7.5, -9], [14.2, -6]] }], ['facade', 'item', 'sign', { size: [2.4, 0.7], at: [4.5, -2.75], name: 'The Last Lamp', color: '#f5c65d' }]
  ]);

  // Drawn point up. The blade, the guard and the hilt are shapes of their own.
  p.drawing('draw-blade', 'Keeper’s blade', 5, { of: 'itm-blade', unit: 'cm', grid: { step: 1 }, sheets: [{ id: 'front', name: 'Front', kind: 'view' }, { id: 'side', name: 'Side', kind: 'view' }] }, [
    ['front', 'area', 'blade', { look: 'steel', points: [[-2.6, 71], [-2.2, 12, 0.18], [0, 0, 0.18], [2.2, 12], [2.6, 71]], name: 'Blade' }],
    ['front', 'line', 'fuller', { look: 'thin', points: [[0, 14], [0, 60]] }],
    ['front', 'area', 'guard', { look: 'gold', points: [[-9, 71], [9, 71, 0.9], [9, 74, 0.12], [-9, 74, 0.9]], name: 'Guard' }],
    ['front', 'area', 'grip', { look: 'leather', points: [[-1.7, 74.5], [1.7, 74.5, -0.08], [1.5, 87.5], [-1.5, 87.5, -0.08]], name: 'Grip' }],
    ['front', 'area', 'pommel', { look: 'gold', points: [[0, 87.2, 0.414], [2.4, 89.6, 0.414], [0, 92, 0.414], [-2.4, 89.6, 0.414]] }],
    ['front', 'dimension', 'whole', { from: [-2.6, 0], to: [-2.6, 92], offset: -16 }], ['front', 'dimension', 'blade-size', { from: [-2.6, 0], to: [-2.6, 71], offset: -9, field: ['itm-blade', 'blade'] }], ['front', 'dimension', 'guard-size', { from: [-9, 71], to: [9, 71], offset: 5 }],
    ['front', 'dimension', 'grip-size', { from: [1.7, 74.5], to: [1.7, 87.5], offset: 10 }],
    ['side', 'area', 'blade-side', { look: 'steel', points: [[-0.35, 72], [-0.3, 10], [0, 0], [0.3, 10], [0.35, 72]] }], ['side', 'area', 'guard-side', { look: 'gold', points: box(-1.4, 71, 2.8, 3) }],
    ['side', 'area', 'grip-side', { look: 'leather', points: [[-1.2, 74], [1.2, 74, -0.08], [1.1, 87.5], [-1.1, 87.5, -0.08]] }], ['side', 'area', 'pommel-side', { look: 'gold', points: [[0, 87.2, 0.414], [1.8, 89.6, 0.414], [0, 92, 0.414], [-1.8, 89.6, 0.414]] }],
    ['side', 'dimension', 'thick', { from: [-1.4, 71], to: [1.4, 71], offset: 5 }], ['side', 'dimension', 'whole-side', { from: [0, 0], to: [0, 92], offset: -8 }]
  ]);

  // A round tower with a hut. The section cuts the stairs, the rooms and the lamp.
  const ring = (x, y, r) => [[x - r, y, 0.414], [x, y - r, 0.414], [x + r, y, 0.414], [x, y + r, 0.414]];
  const tower = (sheet, r, name, look) => [room(sheet, sheet + '-room', ring(5, 5, r), name, look), [sheet, 'wall', sheet + '-wall', { width: 0.6, points: [...ring(5, 5, r), [5 - r, 5]] }]];
  p.drawing('draw-lighthouse', 'Old lighthouse', 6, { of: 'loc-lighthouse', unit: 'm', grid: { step: 0.5 }, sheets: [
    { id: 'base', name: 'Entrance', kind: 'plan', level: 0, height: 4 }, { id: 'watch', name: 'Watch room', kind: 'plan', level: 4, height: 3.5 }, { id: 'lamp', name: 'Lamp room', kind: 'plan', level: 7.5, height: 3 },
    { id: 'section-a', name: 'Section A', kind: 'section', line: [[-1, 5], [16, 5]] }] }, [
    ...tower('base', 4.5, 'Oil store', 'service'), room('base', 'hut', box(9.5, 2.5, 5, 5), 'Keeper’s hut', 'hall'), ['base', 'wall', 'hut-wall', { width: 0.3, points: [[9.5, 2.5], [14.5, 2.5], [14.5, 7.5], [9.5, 7.5]] }],
    ['base', 'door', 'hut-door', { at: [12, 7.5], width: 1.2 }], ['base', 'door', 'tower-door', { at: [9.5, 5], turn: 90, width: 1 }], ['base', 'door', 'hut-window', { at: [14.5, 5], turn: 90, width: 1.2, look: 'window' }],
    ['base', 'item', 'barrels', { look: 'round', size: [0.8, 0.8], at: [3.1, 7.3], count: 3, step: 1, high: 1.1, name: 'Oil barrels' }], ['base', 'item', 'hut-bed', { size: [1, 2], at: [13.8, 3.8], high: 0.5, name: 'Bed' }], ['base', 'item', 'hut-table', { look: 'table', size: [1.2, 0.8], at: [11.2, 3.3], high: 0.75, name: 'Table' }],
    ['base', 'lift', 'up-1', { at: [4, 3], width: 1.4, to: { sheet: 'watch' } }], ['base', 'dimension', 'tower-width', { from: [0.5, 5], to: [9.5, 5], offset: -6 }],
    ...tower('watch', 4, 'Watch room', 'hall'), ['watch', 'lift', 'down-1', { at: [4, 3], width: 1.4, to: { sheet: 'base' } }], ['watch', 'lift', 'up-2', { at: [6.5, 3.2], width: 1.2, to: { sheet: 'lamp' } }],
    ['watch', 'item', 'log-desk', { look: 'table', size: [2, 0.8], at: [5, 7.4], high: 0.8, name: 'Log desk' }], ['watch', 'door', 'sea-window', { at: [1, 5], turn: 90, width: 1.4, look: 'window' }], ['watch', 'place', 'warden', { at: [3, 5.6], ref: 'npc-warden' }],
    ...tower('lamp', 3.2, 'Lamp room', 'open'), ['lamp', 'item', 'lamp-glass', { look: 'round', size: [2, 2], at: [5, 5], high: 2, name: 'The dead lamp', color: '#f5c65d' }], ['lamp', 'lift', 'down-2', { at: [6.5, 3.2], width: 1.2, to: { sheet: 'watch' } }],
    ['section-a', 'area', 'cap', { look: 'steel', points: [[2.4, -10.5], [6, -13], [9.6, -10.5]], name: 'Cap' }], ['section-a', 'dimension', 'tower-height', { from: [1, -13], to: [1, 0], offset: -1.8 }]
  ]);

  // Two decks seen from above and the whole ship from the side.
  const hull = [[0, 2.5, 0.16], [5, 0.2], [16, 0.4, 0.15], [18, 1.5], [18, 3.5, 0.15], [16, 4.6], [5, 4.8, 0.16]];
  p.drawing('draw-kestrel', 'Kestrel', 7, { of: 'ship-kestrel', unit: 'm', grid: { step: 0.5 }, sheets: [
    { id: 'deck', name: 'Deck', kind: 'plan', level: 2.2, height: 2.2 }, { id: 'hold', name: 'Hold', kind: 'plan', level: 0, height: 2.2 }, { id: 'side', name: 'Side', kind: 'view' }] }, [
    ['deck', 'area', 'deck-planks', { look: 'wood', points: hull }], room('deck', 'cabin', box(12.5, 1.1, 4, 2.8), 'Cabin', 'hall'), ['deck', 'wall', 'cabin-wall', { width: 0.15, points: [...box(12.5, 1.1, 4, 2.8), [12.5, 1.1]] }], ['deck', 'door', 'cabin-door', { at: [12.5, 2.5], turn: 90, width: 0.8 }],
    ['deck', 'item', 'cabin-bunk', { size: [1.9, 0.8], at: [15.4, 1.7], high: 0.5, name: 'Bunk' }], ['deck', 'item', 'fore-mast', { look: 'column', size: [0.4, 0.4], at: [5.5, 2.5], name: 'Fore mast' }], ['deck', 'item', 'main-mast', { look: 'column', size: [0.45, 0.45], at: [10.2, 2.5], name: 'Main mast' }],
    ['deck', 'item', 'wheel', { look: 'round', size: [0.8, 0.8], at: [17.2, 2.5], high: 1.2, name: 'Wheel' }], ['deck', 'lift', 'hatch', { at: [7.8, 2.5], width: 1.2, to: { sheet: 'hold' } }],
    ['deck', 'dimension', 'ship-length', { from: [0, 2.5], to: [18, 2.5], offset: -4 }], ['deck', 'dimension', 'ship-width', { from: [18, 0.2], to: [18, 4.8], offset: 1.5 }],
    ['hold', 'area', 'hold-planks', { look: 'wood', points: hull }], room('hold', 'cargo', box(4.5, 0.9, 7, 3.2), 'Cargo', 'service'), room('hold', 'galley', box(11.5, 0.9, 4, 3.2), 'Galley', 'hall'), ['hold', 'wall', 'bulkhead', { width: 0.15, points: [[11.5, 0.9], [11.5, 4.1]] }], ['hold', 'door', 'galley-door', { at: [11.5, 2.5], turn: 90, width: 0.8 }],
    ['hold', 'item', 'crates', { size: [0.7, 0.7], at: [5.2, 1.4], count: 4, step: 1.1, high: 1, name: 'Crates' }], ['hold', 'item', 'galley-stove', { size: [0.8, 0.8], at: [14.9, 1.5], high: 0.9, name: 'Stove' }], ['hold', 'lift', 'ladder', { at: [7.8, 2.5], width: 1.2, to: { sheet: 'deck' } }],
    ['side', 'area', 'side-sea', { look: 'water', points: box(-4, 0, 27, 3) }],
    ['side', 'area', 'side-hull', { look: 'wood', points: [[-0.6, -2.6], [5, -2], [13, -2], [18.2, -2.8], [17.4, 0.9, 0.06], [3, 1.1, 0.1]], name: 'Hull' }],
    ['side', 'area', 'side-cabin', { look: 'building', points: [[12.5, -2], [12.5, -3.9], [16.6, -4.1], [16.6, -2.55]] }],
    ['side', 'line', 'side-fore', { look: 'edge', points: [[5.5, -2], [5.5, -12.5]] }], ['side', 'line', 'side-main', { look: 'edge', points: [[10.2, -2], [10.2, -14.5]] }], ['side', 'line', 'bowsprit', { look: 'edge', points: [[0, -2.6], [-3, -4]] }],
    ['side', 'area', 'jib', { look: 'zone', color: '#e8dcc0', points: [[-2.8, -4.2], [5.2, -12], [4.8, -3.6]], name: 'Jib' }], ['side', 'area', 'fore-sail', { look: 'zone', color: '#e8dcc0', points: [[5.8, -11.8], [9.7, -9.4], [9.7, -3.4], [5.8, -3.4]] }], ['side', 'area', 'main-sail', { look: 'zone', color: '#e8dcc0', points: [[10.5, -13.8], [17.5, -10.5], [17.8, -4.8], [10.5, -4.6]], name: 'Main sail' }],
    ['side', 'dimension', 'mast-height', { from: [18.2, -14.5], to: [18.2, 0], offset: 2 }]
  ]);
};

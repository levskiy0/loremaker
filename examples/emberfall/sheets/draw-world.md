---
lore: 2
kind: sheet
id: draw-world
name: The world
order: 2
view:
  mode: drawing
  layout: manual
drawing:
  unit: km
  relation: rel-road
  category: cat-place
  grid:
    step: 1
  sheets:
    - id: map
      name: Map
      kind: plan
folder: folder-world
---
```lore-drawing
{"id":"sea","type":"area","sheet":"map","look":"water","points":[[0,0],[64,0],[64,42],[0,42]],"name":"Ember Sea"}
{"id":"mainland","type":"area","sheet":"map","look":"land","points":[[0,0],[58,0],[56,5,-0.2],[50,9,0.25],[43,9,-0.2],[36,13,0.3],[28,15,-0.15],[22,21,0.25],[13,25,-0.2],[6,32,0.2],[0,34]]}
{"id":"cinder","type":"area","sheet":"map","look":"sand","points":[[36,13,0.3],[28,15,-0.1],[25,11],[34,7],[43,9,-0.2]]}
{"id":"pines","type":"area","sheet":"map","look":"forest","points":[[6,5,0.3],[18,4,0.2],[21,11,0.3],[12,15,0.3],[5,12,0.3]],"name":"Whisper pines"}
{"id":"ridge","type":"area","sheet":"map","look":"rock","points":[[27,2,0.15],[44,1,0.25],[45,5,0.2],[30,6,0.3]],"name":"Broken ridge"}
{"id":"quiet","type":"area","sheet":"map","look":"zone","color":"#7a6fb0","points":[[38,27,0.41],[54,27,0.41],[54,38,0.41],[38,38,0.41]]}
{"id":"ember-river","type":"line","sheet":"map","look":"river","points":[[23,0,-0.2],[23,7,0.25],[17,17,-0.2],[18,23.4]],"name":"Ember river"}
{"id":"road-coast","type":"line","sheet":"map","look":"road","points":[[13,23,0.12],[24,14,-0.12],[32,10]],"link":{"from":{"project":"project-emberfall","id":"loc-port"},"to":{"project":"project-emberfall","id":"loc-coast"},"edge":"edge-1"}}
{"id":"road-light","type":"line","sheet":"map","look":"path","points":[[32,10,-0.15],[41,7,0.1],[53,4]],"link":{"from":{"project":"project-emberfall","id":"loc-coast"},"to":{"project":"project-emberfall","id":"loc-lighthouse"},"edge":"edge-3"}}
{"id":"road-deep","type":"line","sheet":"map","look":"border","points":[[13,23,-0.2],[46,32.5]],"link":{"from":{"project":"project-emberfall","id":"loc-port"},"to":{"project":"project-emberfall","id":"loc-deep"},"edge":"edge-2"}}
{"id":"port","type":"place","sheet":"map","at":[13,23],"ref":{"project":"project-emberfall","id":"loc-port"}}
{"id":"coast","type":"place","sheet":"map","at":[32,10],"ref":{"project":"project-emberfall","id":"loc-coast"}}
{"id":"lighthouse","type":"place","sheet":"map","at":[53,4],"ref":{"project":"project-emberfall","id":"loc-lighthouse"}}
{"id":"deep","type":"place","sheet":"map","at":[46,32.5],"ref":{"project":"project-emberfall","id":"loc-deep"}}
{"id":"sailing","type":"dimension","sheet":"map","from":[13,23],"to":[46,32.5],"offset":4}
```

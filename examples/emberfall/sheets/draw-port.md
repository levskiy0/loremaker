---
lore: 2
kind: sheet
id: draw-port
name: Port Ember
order: 3
view:
  mode: drawing
  layout: manual
drawing:
  of:
    project: project-emberfall
    id: loc-port
  unit: m
  category: cat-place
  grid:
    step: 1
  sheets:
    - id: town
      name: Town
      kind: plan
folder: folder-towns
---
```lore-drawing
{"id":"shore","type":"area","sheet":"town","look":"land","points":[[0,0],[180,0],[180,62,-0.1],[120,70,0.12],[60,66,-0.1],[0,78]]}
{"id":"harbour","type":"area","sheet":"town","look":"water","points":[[0,78,0.1],[60,66,-0.12],[120,70,0.1],[180,62],[180,130],[0,130]],"name":"Harbour"}
{"id":"high-street","type":"line","sheet":"town","look":"road","width":6,"points":[[0,36,0.06],[70,44,-0.06],[180,34]],"name":"High street"}
{"id":"pier-lane","type":"line","sheet":"town","look":"road","width":4,"points":[[92,43],[92,70]]}
{"id":"coast-path","type":"line","sheet":"town","look":"path","points":[[150,36,0.2],[180,12]],"name":"To Cinder Coast"}
{"id":"pier","type":"area","sheet":"town","look":"wood","points":[[88,66],[96,66],[96,112],[88,112]],"ref":{"project":"project-emberfall","id":"loc-pier"}}
{"id":"square","type":"area","sheet":"town","look":"sand","points":[[28,10],[62,10],[62,34],[28,34]],"ref":{"project":"project-emberfall","id":"loc-market"}}
{"id":"tavern","type":"area","sheet":"town","look":"building","points":[[100,50],[112,50],[112,59],[100,59]],"ref":{"project":"project-emberfall","id":"loc-tavern"}}
{"id":"house-1","type":"area","sheet":"town","look":"building","points":[[72,12],[86,12],[86,22],[72,22]]}
{"id":"house-2","type":"area","sheet":"town","look":"building","points":[[92,10],[104,10],[104,23],[92,23]]}
{"id":"house-3","type":"area","sheet":"town","look":"building","points":[[112,14],[128,14],[128,24],[112,24]]}
{"id":"house-4","type":"area","sheet":"town","look":"building","points":[[134,10],[144,10],[144,24],[134,24]]}
{"id":"house-5","type":"area","sheet":"town","look":"building","points":[[8,48],[21,48],[21,58],[8,58]]}
{"id":"house-6","type":"area","sheet":"town","look":"building","points":[[28,48],[39,48],[39,57],[28,57]]}
{"id":"house-7","type":"area","sheet":"town","look":"building","points":[[48,50],[64,50],[64,59],[48,59]]}
{"id":"house-8","type":"area","sheet":"town","look":"building","points":[[122,48],[136,48],[136,58],[122,58]]}
{"id":"house-9","type":"area","sheet":"town","look":"building","points":[[144,46],[157,46],[157,57],[144,57]]}
{"id":"stalls","type":"item","sheet":"town","size":[3,2],"at":[34,17],"count":6,"step":4.5,"look":"table"}
{"id":"stalls-2","type":"item","sheet":"town","size":[3,2],"at":[34,26],"count":6,"step":4.5,"look":"table"}
{"id":"kestrel","type":"item","sheet":"town","size":[5,18],"at":[103,98],"color":"#77c8ef","ref":{"project":"project-emberfall","id":"ship-kestrel"}}
{"id":"pier-length","type":"dimension","sheet":"town","from":[88,66],"to":[88,112],"offset":-6}
```

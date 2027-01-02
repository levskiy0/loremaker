---
lore: 2
kind: sheet
id: draw-kestrel
name: Kestrel
order: 7
view:
  mode: drawing
  layout: manual
drawing:
  of:
    project: project-emberfall
    id: ship-kestrel
  unit: m
  grid:
    step: 0.5
  sheets:
    - id: deck
      name: Deck
      kind: plan
      level: 2.2
      height: 2.2
    - id: hold
      name: Hold
      kind: plan
      level: 0
      height: 2.2
    - id: side
      name: Side
      kind: view
folder: folder-gear
---
```lore-drawing
{"id":"deck-planks","type":"area","sheet":"deck","look":"wood","points":[[0,2.5,0.16],[5,0.2],[16,0.4,0.15],[18,1.5],[18,3.5,0.15],[16,4.6],[5,4.8,0.16]]}
{"id":"cabin","type":"room","sheet":"deck","points":[[12.5,1.1],[16.5,1.1],[16.5,3.9],[12.5,3.9]],"name":"Cabin","look":"hall"}
{"id":"cabin-wall","type":"wall","sheet":"deck","width":0.15,"points":[[12.5,1.1],[16.5,1.1],[16.5,3.9],[12.5,3.9],[12.5,1.1]]}
{"id":"cabin-door","type":"door","sheet":"deck","at":[12.5,2.5],"turn":90,"width":0.8}
{"id":"cabin-bunk","type":"item","sheet":"deck","size":[1.9,0.8],"at":[15.4,1.7],"high":0.5,"name":"Bunk"}
{"id":"fore-mast","type":"item","sheet":"deck","look":"column","size":[0.4,0.4],"at":[5.5,2.5],"name":"Fore mast"}
{"id":"main-mast","type":"item","sheet":"deck","look":"column","size":[0.45,0.45],"at":[10.2,2.5],"name":"Main mast"}
{"id":"wheel","type":"item","sheet":"deck","look":"round","size":[0.8,0.8],"at":[17.2,2.5],"high":1.2,"name":"Wheel"}
{"id":"hatch","type":"lift","sheet":"deck","at":[7.8,2.5],"width":1.2,"to":{"sheet":"hold"}}
{"id":"ship-length","type":"dimension","sheet":"deck","from":[0,2.5],"to":[18,2.5],"offset":-4}
{"id":"ship-width","type":"dimension","sheet":"deck","from":[18,0.2],"to":[18,4.8],"offset":1.5}
{"id":"hold-planks","type":"area","sheet":"hold","look":"wood","points":[[0,2.5,0.16],[5,0.2],[16,0.4,0.15],[18,1.5],[18,3.5,0.15],[16,4.6],[5,4.8,0.16]]}
{"id":"cargo","type":"room","sheet":"hold","points":[[4.5,0.9],[11.5,0.9],[11.5,4.1000000000000005],[4.5,4.1000000000000005]],"name":"Cargo","look":"service"}
{"id":"galley","type":"room","sheet":"hold","points":[[11.5,0.9],[15.5,0.9],[15.5,4.1000000000000005],[11.5,4.1000000000000005]],"name":"Galley","look":"hall"}
{"id":"bulkhead","type":"wall","sheet":"hold","width":0.15,"points":[[11.5,0.9],[11.5,4.1]]}
{"id":"galley-door","type":"door","sheet":"hold","at":[11.5,2.5],"turn":90,"width":0.8}
{"id":"crates","type":"item","sheet":"hold","size":[0.7,0.7],"at":[5.2,1.4],"count":4,"step":1.1,"high":1,"name":"Crates"}
{"id":"galley-stove","type":"item","sheet":"hold","size":[0.8,0.8],"at":[14.9,1.5],"high":0.9,"name":"Stove"}
{"id":"ladder","type":"lift","sheet":"hold","at":[7.8,2.5],"width":1.2,"to":{"sheet":"deck"}}
{"id":"side-sea","type":"area","sheet":"side","look":"water","points":[[-4,0],[23,0],[23,3],[-4,3]]}
{"id":"side-hull","type":"area","sheet":"side","look":"wood","points":[[-0.6,-2.6],[5,-2],[13,-2],[18.2,-2.8],[17.4,0.9,0.06],[3,1.1,0.1]],"name":"Hull"}
{"id":"side-cabin","type":"area","sheet":"side","look":"building","points":[[12.5,-2],[12.5,-3.9],[16.6,-4.1],[16.6,-2.55]]}
{"id":"side-fore","type":"line","sheet":"side","look":"edge","points":[[5.5,-2],[5.5,-12.5]]}
{"id":"side-main","type":"line","sheet":"side","look":"edge","points":[[10.2,-2],[10.2,-14.5]]}
{"id":"bowsprit","type":"line","sheet":"side","look":"edge","points":[[0,-2.6],[-3,-4]]}
{"id":"jib","type":"area","sheet":"side","look":"zone","color":"#e8dcc0","points":[[-2.8,-4.2],[5.2,-12],[4.8,-3.6]],"name":"Jib"}
{"id":"fore-sail","type":"area","sheet":"side","look":"zone","color":"#e8dcc0","points":[[5.8,-11.8],[9.7,-9.4],[9.7,-3.4],[5.8,-3.4]]}
{"id":"main-sail","type":"area","sheet":"side","look":"zone","color":"#e8dcc0","points":[[10.5,-13.8],[17.5,-10.5],[17.8,-4.8],[10.5,-4.6]],"name":"Main sail"}
{"id":"mast-height","type":"dimension","sheet":"side","from":[18.2,-14.5],"to":[18.2,0],"offset":2}
```

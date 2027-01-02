---
lore: 2
kind: sheet
id: draw-lighthouse
name: Old lighthouse
order: 6
view:
  mode: drawing
  layout: manual
drawing:
  of:
    project: project-emberfall
    id: loc-lighthouse
  unit: m
  grid:
    step: 0.5
  sheets:
    - id: base
      name: Entrance
      kind: plan
      level: 0
      height: 4
    - id: watch
      name: Watch room
      kind: plan
      level: 4
      height: 3.5
    - id: lamp
      name: Lamp room
      kind: plan
      level: 7.5
      height: 3
    - id: section-a
      name: Section A
      kind: section
      line:
        - - -1
          - 5
        - - 16
          - 5
folder: folder-towns
---
```lore-drawing
{"id":"base-room","type":"room","sheet":"base","points":[[0.5,5,0.414],[5,0.5,0.414],[9.5,5,0.414],[5,9.5,0.414]],"name":"Oil store","look":"service"}
{"id":"base-wall","type":"wall","sheet":"base","width":0.6,"points":[[0.5,5,0.414],[5,0.5,0.414],[9.5,5,0.414],[5,9.5,0.414],[0.5,5]]}
{"id":"hut","type":"room","sheet":"base","points":[[9.5,2.5],[14.5,2.5],[14.5,7.5],[9.5,7.5]],"name":"Keeper’s hut","look":"hall"}
{"id":"hut-wall","type":"wall","sheet":"base","width":0.3,"points":[[9.5,2.5],[14.5,2.5],[14.5,7.5],[9.5,7.5]]}
{"id":"hut-door","type":"door","sheet":"base","at":[12,7.5],"width":1.2}
{"id":"tower-door","type":"door","sheet":"base","at":[9.5,5],"turn":90,"width":1}
{"id":"hut-window","type":"door","sheet":"base","at":[14.5,5],"turn":90,"width":1.2,"look":"window"}
{"id":"barrels","type":"item","sheet":"base","look":"round","size":[0.8,0.8],"at":[3.1,7.3],"count":3,"step":1,"high":1.1,"name":"Oil barrels"}
{"id":"hut-bed","type":"item","sheet":"base","size":[1,2],"at":[13.8,3.8],"high":0.5,"name":"Bed"}
{"id":"hut-table","type":"item","sheet":"base","look":"table","size":[1.2,0.8],"at":[11.2,3.3],"high":0.75,"name":"Table"}
{"id":"up-1","type":"lift","sheet":"base","at":[4,3],"width":1.4,"to":{"sheet":"watch"}}
{"id":"tower-width","type":"dimension","sheet":"base","from":[0.5,5],"to":[9.5,5],"offset":-6}
{"id":"watch-room","type":"room","sheet":"watch","points":[[1,5,0.414],[5,1,0.414],[9,5,0.414],[5,9,0.414]],"name":"Watch room","look":"hall"}
{"id":"watch-wall","type":"wall","sheet":"watch","width":0.6,"points":[[1,5,0.414],[5,1,0.414],[9,5,0.414],[5,9,0.414],[1,5]]}
{"id":"down-1","type":"lift","sheet":"watch","at":[4,3],"width":1.4,"to":{"sheet":"base"}}
{"id":"up-2","type":"lift","sheet":"watch","at":[6.5,3.2],"width":1.2,"to":{"sheet":"lamp"}}
{"id":"log-desk","type":"item","sheet":"watch","look":"table","size":[2,0.8],"at":[5,7.4],"high":0.8,"name":"Log desk"}
{"id":"sea-window","type":"door","sheet":"watch","at":[1,5],"turn":90,"width":1.4,"look":"window"}
{"id":"warden","type":"place","sheet":"watch","at":[3,5.6],"ref":{"project":"project-emberfall","id":"npc-warden"}}
{"id":"lamp-room","type":"room","sheet":"lamp","points":[[1.7999999999999998,5,0.414],[5,1.7999999999999998,0.414],[8.2,5,0.414],[5,8.2,0.414]],"name":"Lamp room","look":"open"}
{"id":"lamp-wall","type":"wall","sheet":"lamp","width":0.6,"points":[[1.7999999999999998,5,0.414],[5,1.7999999999999998,0.414],[8.2,5,0.414],[5,8.2,0.414],[1.7999999999999998,5]]}
{"id":"lamp-glass","type":"item","sheet":"lamp","look":"round","size":[2,2],"at":[5,5],"high":2,"name":"The dead lamp","color":"#f5c65d"}
{"id":"down-2","type":"lift","sheet":"lamp","at":[6.5,3.2],"width":1.2,"to":{"sheet":"watch"}}
{"id":"cap","type":"area","sheet":"section-a","look":"steel","points":[[2.4,-10.5],[6,-13],[9.6,-10.5]],"name":"Cap"}
{"id":"tower-height","type":"dimension","sheet":"section-a","from":[1,-13],"to":[1,0],"offset":-1.8}
```

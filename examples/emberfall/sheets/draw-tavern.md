---
lore: 2
kind: sheet
id: draw-tavern
name: The Last Lamp
order: 4
view:
  mode: drawing
  layout: manual
drawing:
  of:
    project: project-emberfall
    id: loc-tavern
  unit: m
  grid:
    step: 0.5
  sheets:
    - id: ground
      name: Ground floor
      kind: plan
      level: 0
      height: 3.2
    - id: upper
      name: Upper floor
      kind: plan
      level: 3.2
      height: 2.8
    - id: section-a
      name: Section A
      kind: section
      line:
        - - -1.5
          - 4
        - - 13.5
          - 4
    - id: facade
      name: Facade
      kind: facade
      line:
        - - -1.5
          - 10
        - - 13.5
          - 10
      depth: 2
folder: folder-towns
---
```lore-drawing
{"id":"taproom","type":"room","sheet":"ground","points":[[0,0],[8,0],[8,9],[0,9]],"name":"Taproom","look":"hall"}
{"id":"kitchen","type":"room","sheet":"ground","points":[[8,0],[12,0],[12,5],[8,5]],"name":"Kitchen","look":"service"}
{"id":"store","type":"room","sheet":"ground","points":[[8,5],[12,5],[12,9],[8,9]],"name":"Store","look":"service"}
{"id":"ground-shell","type":"wall","sheet":"ground","width":0.4,"points":[[0,0],[12,0],[12,9],[0,9],[0,0]]}
{"id":"g-inner","type":"wall","sheet":"ground","points":[[8,0],[8,9]]}
{"id":"g-cross","type":"wall","sheet":"ground","points":[[8,5],[12,5]]}
{"id":"front","type":"door","sheet":"ground","at":[3,9],"width":1.6,"look":"double"}
{"id":"to-kitchen","type":"door","sheet":"ground","at":[8,2.5],"turn":90}
{"id":"to-store","type":"door","sheet":"ground","at":[10,5]}
{"id":"window-1","type":"door","sheet":"ground","at":[6,9],"width":1.4,"look":"window"}
{"id":"window-2","type":"door","sheet":"ground","at":[0,4],"turn":90,"width":1.4,"look":"window"}
{"id":"bar","type":"item","sheet":"ground","look":"shelf","size":[0.8,4],"at":[6.6,3.5],"high":1.1,"name":"Bar"}
{"id":"tables","type":"item","sheet":"ground","look":"round","size":[1.2,1.2],"at":[1.8,3.9],"count":2,"step":2.1,"high":0.75}
{"id":"tables-2","type":"item","sheet":"ground","look":"round","size":[1.2,1.2],"at":[1.8,6.4],"count":2,"step":2.1,"high":0.75}
{"id":"stove","type":"item","sheet":"ground","size":[1.4,0.8],"at":[10.9,3.8],"high":0.9,"name":"Stove"}
{"id":"stairs-up","type":"lift","sheet":"ground","at":[1.4,1.4],"width":2,"to":{"sheet":"upper"}}
{"id":"g-width","type":"dimension","sheet":"ground","from":[0,0],"to":[12,0],"offset":1.2}
{"id":"g-depth","type":"dimension","sheet":"ground","from":[12,0],"to":[12,9],"offset":1.2}
{"id":"landing","type":"room","sheet":"upper","points":[[0,0],[4,0],[4,9],[0,9]],"name":"Landing","look":"open"}
{"id":"mira-room","type":"room","sheet":"upper","points":[[4,0],[12,0],[12,5],[4,5]],"name":"Mira’s workshop"}
{"id":"guest","type":"room","sheet":"upper","points":[[4,5],[12,5],[12,9],[4,9]],"name":"Guest room"}
{"id":"upper-shell","type":"wall","sheet":"upper","width":0.4,"points":[[0,0],[12,0],[12,9],[0,9],[0,0]]}
{"id":"u-inner","type":"wall","sheet":"upper","points":[[4,0],[4,9]]}
{"id":"u-cross","type":"wall","sheet":"upper","points":[[4,5],[12,5]]}
{"id":"to-mira","type":"door","sheet":"upper","at":[4,3.4],"turn":90}
{"id":"to-guest","type":"door","sheet":"upper","at":[4,6.5],"turn":90}
{"id":"u-window-1","type":"door","sheet":"upper","at":[3,9],"width":1.4,"look":"window"}
{"id":"u-window-2","type":"door","sheet":"upper","at":[8,9],"width":1.8,"look":"window"}
{"id":"bench","type":"item","sheet":"upper","look":"table","size":[3,0.9],"at":[8,3.9],"high":0.9,"name":"Lens bench"}
{"id":"bed","type":"item","sheet":"upper","size":[2,1.6],"at":[10.6,7.8],"high":0.5,"name":"Bed"}
{"id":"stairs-down","type":"lift","sheet":"upper","at":[1.4,1.4],"width":2,"to":{"sheet":"ground"}}
{"id":"mira","type":"place","sheet":"upper","at":[6,2],"ref":{"project":"project-emberfall","id":"npc-mira"}}
{"id":"roof-a","type":"area","sheet":"section-a","look":"wood","points":[[0.8,-6],[7.5,-9],[14.2,-6]],"name":"Roof"}
{"id":"height-a","type":"dimension","sheet":"section-a","from":[13.7,0],"to":[13.7,-6],"offset":-1.3}
{"id":"roof-f","type":"area","sheet":"facade","look":"wood","points":[[0.8,-6],[7.5,-9],[14.2,-6]]}
{"id":"sign","type":"item","sheet":"facade","size":[2.4,0.7],"at":[4.5,-2.75],"name":"The Last Lamp","color":"#f5c65d"}
```

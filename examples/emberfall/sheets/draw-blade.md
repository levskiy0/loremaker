---
lore: 2
kind: sheet
id: draw-blade
name: Keeper’s blade
order: 5
view:
  mode: drawing
  layout: manual
drawing:
  of:
    project: project-emberfall
    id: itm-blade
  unit: cm
  grid:
    step: 1
  sheets:
    - id: front
      name: Front
      kind: view
    - id: side
      name: Side
      kind: view
folder: folder-gear
---
```lore-drawing
{"id":"blade","type":"area","sheet":"front","look":"steel","points":[[-2.6,71],[-2.2,12,0.18],[0,0,0.18],[2.2,12],[2.6,71]],"name":"Blade"}
{"id":"fuller","type":"line","sheet":"front","look":"thin","points":[[0,14],[0,60]]}
{"id":"guard","type":"area","sheet":"front","look":"gold","points":[[-9,71],[9,71,0.9],[9,74,0.12],[-9,74,0.9]],"name":"Guard"}
{"id":"grip","type":"area","sheet":"front","look":"leather","points":[[-1.7,74.5],[1.7,74.5,-0.08],[1.5,87.5],[-1.5,87.5,-0.08]],"name":"Grip"}
{"id":"pommel","type":"area","sheet":"front","look":"gold","points":[[0,87.2,0.414],[2.4,89.6,0.414],[0,92,0.414],[-2.4,89.6,0.414]]}
{"id":"whole","type":"dimension","sheet":"front","from":[-2.6,0],"to":[-2.6,92],"offset":-16}
{"id":"blade-size","type":"dimension","sheet":"front","from":[-2.6,0],"to":[-2.6,71],"offset":-9,"field":{"ref":{"project":"project-emberfall","id":"itm-blade"},"path":["blade"]}}
{"id":"guard-size","type":"dimension","sheet":"front","from":[-9,71],"to":[9,71],"offset":5}
{"id":"grip-size","type":"dimension","sheet":"front","from":[1.7,74.5],"to":[1.7,87.5],"offset":10}
{"id":"blade-side","type":"area","sheet":"side","look":"steel","points":[[-0.35,72],[-0.3,10],[0,0],[0.3,10],[0.35,72]]}
{"id":"guard-side","type":"area","sheet":"side","look":"gold","points":[[-1.4,71],[1.4,71],[1.4,74],[-1.4,74]]}
{"id":"grip-side","type":"area","sheet":"side","look":"leather","points":[[-1.2,74],[1.2,74,-0.08],[1.1,87.5],[-1.1,87.5,-0.08]]}
{"id":"pommel-side","type":"area","sheet":"side","look":"gold","points":[[0,87.2,0.414],[1.8,89.6,0.414],[0,92,0.414],[-1.8,89.6,0.414]]}
{"id":"thick","type":"dimension","sheet":"side","from":[-1.4,71],"to":[1.4,71],"offset":5}
{"id":"whole-side","type":"dimension","sheet":"side","from":[0,0],"to":[0,92],"offset":-8}
```

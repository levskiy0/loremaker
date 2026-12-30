---
lore: 2
kind: entity
id: pipe-release
name: Release pipeline
category: cat-pipeline
description: A change reaches passengers in about twenty minutes.
attributes:
  trigger: Merge to main
relations:
  - id: edge-27
    type: rel-deploys
    target:
      project: project-ferry
      id: svc-booking
    weight: 2
    attributes: {}
---
## When a release fails

The smoke test runs against one canary replica. If it fails, **Roll back** returns the previous image. Database migrations only add columns, so the old image keeps working.
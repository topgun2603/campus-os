# Plan of record

These documents decide what gets built. Code that contradicts them is a bug in
one or the other — raise it rather than diverging quietly.

| Document | What it settles | In repo |
| --- | --- | --- |
| `stack-blueprint.html` | Technology per surface, the AI gate, money flow, slice mapping | yes |
| School ERP Prototype | 30 clickable screens across 10 roles, all five states | **to be added** |
| Design System v0.1 | Tokens, components, tenancy rules, layout, five states | **to be added** |
| Developer Handoff v0.1 | Screen map with routes, entities, permission matrix, API surface | **to be added** |
| Stakeholder Walkthrough | The pitch: four layers, AI stance, revenue lines | **to be added** |

The four `.dc.html` design files are not yet committed. Add them here so the
registry's `source` field points at something real — several backlog items name
a specific screen or contract in the handoff, and a reviewer needs to be able to
open it.

## Precedence

1. What the user or school actually needs
2. The design system and handoff
3. The stack blueprint
4. Whatever seems convenient in the moment

When 2 and 3 conflict, the handoff wins and the blueprint gets a PR.

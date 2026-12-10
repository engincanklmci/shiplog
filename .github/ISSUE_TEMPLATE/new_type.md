---
name: New commit type or section
about: Propose a type token to recognise, or a grouping rule to change
title: "[type] "
labels: enhancement
assignees: engincanklmci
---

**The type token**
Which prefix should be recognised (e.g. `deps:`, `release:`, `wip:`), or which
existing type should move to a different section?

**Where it exists today**
Name a tool or convention that already writes it this way — the Conventional
Commits spec, a changelog generator, a widely used repo. `shiplog` follows
practice, it does not invent it.

**The section it should land in**
Give the section a human title, or argue it belongs in an existing one.
Anything unrecognised goes to `Other` with the raw subject — that is the
no-losing guarantee, not an invitation to guess.

**Constraints**
The project keeps: zero dependencies, one file, Node 18+, no network, read-only
against the repository except with `--write`. If your idea breaks one of those,
say so explicitly.

---
name: Wrong parsing or grouping
about: A commit is misread, dropped, or lands in the wrong section
title: "[parse] "
labels: bug
assignees: engincanklmci
---

**The offending commit**
Paste the exact subject line — the whole first line of the commit message.
This is the minimum needed to reproduce:

```bash
git log -1 --format='%s' <the-hash>
git log -1 --format='%b' <the-hash>   # body, if a footer is involved
```

**Command and version**
```bash
node shiplog.js <repoDir> --json
```

**What shiplog produced**
Which section did the commit land in, and what did the bullet look like?


**What it should have produced**


**Evidence**
Run `git log --no-merges --oneline -15` around the commit and paste the output.
Every grouping decision is derived from the subject and body text alone, so a
disagreement is always reproducible from those two fields.

**Environment**
- OS:
- Node version (`node -v`):
- git version (`git --version`):

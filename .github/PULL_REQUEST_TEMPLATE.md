<!--
One file, zero dependencies. Keep the diff readable and say what changed in the
grouping rules, because that is the part people argue about.
-->

**What changes**


**Why it improves the changelog**


**Verification**
Build a throwaway repo under `/tmp` with a `feat:`, a `fix(scope):`, a
`BREAKING CHANGE:` footer, and a subject containing a `|` and a `"`. Run the
matrix below and paste the real output:

```bash
node shiplog.js /tmp/fixture --quiet                 # normal run
node shiplog.js /tmp/untagged-repo --quiet           # no-tag fallback is reported
node shiplog.js /tmp/not-a-repo ; echo "exit=$?"     # 2, and the path is named
node shiplog.js /tmp/fixture --since v9.9.9 --to v9.9.9 ; echo "exit=$?"  # 1, nothing in range
node shiplog.js /tmp/fixture --json | node -e 'JSON.parse(require("fs").readFileSync(0,"utf8"))'
shasum -a 256 /tmp/fixture/CHANGELOG.md               # before and after --dry-run
node shiplog.js /tmp/fixture --dry-run > /dev/null
shasum -a 256 /tmp/fixture/CHANGELOG.md               # must be identical
```

- [ ] A subject containing `|` and `"` parses intact, in its own section
- [ ] Unknown commit formats still appear, in `Other`, with the raw subject
- [ ] Merge commits are excluded and the output says so
- [ ] `--write` twice keeps both entries and all previous content intact
- [ ] `--dry-run` stdout is byte-identical to the block `--write` adds
- [ ] Exit codes stay `0` / `1` / `2` and every failure message names the thing
      that failed (the revision, the flag, the path)
- [ ] No dependency added, no second file added, no network call anywhere
- [ ] README documents the change, in English and Turkish

Closes #

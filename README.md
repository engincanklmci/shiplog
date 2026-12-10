# shiplog

**You already wrote the commits. Stop hand-writing the changelog.**

One file, zero dependencies, no install, no account, no network. Point it at any
git repository and it reads the history since your newest semver tag, groups the
Conventional Commits into a real changelog, and tells you which version to cut
next.

```bash
npx github:engincanklmci/shiplog
```

<p>
  <img alt="node 18+" src="https://img.shields.io/badge/node-%3E%3D18-3c873a?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-b8912d?style=for-the-badge">
  <img alt="quality workflow passing" src="https://github.com/engincanklmci/shiplog/actions/workflows/quality.yml/badge.svg">
  <img alt="single file" src="https://img.shields.io/badge/one%20file-17%20KB-7c6ff0?style=for-the-badge">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2f855a?style=for-the-badge">
</p>

<p align="center">
  <img src="docs/social.png" alt="shiplog social card: a git log grouped into a changelog with a suggested v2.0.0 tag" width="100%">
</p>

---

## Why this exists

Every team that adopted Conventional Commits made a bargain: write structured
messages now, get automation later. Then the changelog stays hand-written,
because the tooling is five npm packages deep, needs a config file, and wants a
network call. `shiplog` holds up its end of the bargain with one script that
shells out to `git log` and sorts what you already wrote.

## What it looks like

Real output from a 16-commit throwaway repo tagged `v1.0.0` partway through:

```
shiplog /tmp/shiplog-fixture2  v1.0.0..HEAD  12 commits (merge commits excluded)

BREAKING CHANGES 2
  952fa85  rename config keys
        ↳ config.keys moved to config.settings
  b0f2a2f  api: drop legacy endpoints

Features 3
  b0f2a2f  api: drop legacy endpoints
  c79c422  add beta banner
  9c621fc  cli: add --json output

Bug Fixes 2
  952fa85  rename config keys
  fcc5af9  parser: quote subjects containing | and " stay intact

Performance 1
  d51ab70  cache rev-walk results

Refactor 1
  a55fdc5  extract commit model

CI 1
  e0b7c6f  run tests on node 18 and 22

Reverts 1
  4ad4158  Revert "feat: add beta banner"

Other 3
  27660b1  style: reformat the parser with two-space indent
  367cfcf  update notes
  8fb6b79  deps: drop lodash usage

next version  v2.0.0 (major)
  git tag -a v2.0.0 -m "v2.0.0"
```

Note the `|` and `"` in the parser commit's subject — parsing uses git's
porcelain control characters as delimiters, so quotes, pipes and even newlines
in a message cannot break it.

On a repo with no tags at all, the fallback is stated, not hidden. Verbatim run
against the author's own [gitfit](https://github.com/engincanklmci/gitfit)
repository, which had no tags when this was captured:

```
shiplog /Volumes/Paylasim/github/github-vitrin/yeni-repo/gitfit  HEAD  3 commits (merge commits excluded)
! no tags found — covering the full history

Other 3
  cf35580  Link the bilingual portfolio from related work
  8525d13  Add issue and pull request templates
  1a5e0fc  gitfit: score a GitHub profile the way a recruiter reads it

next version  v0.0.1 (patch · base assumed 0.0.0)
  git tag -a v0.0.1 -m "v0.0.1"
```

## The changelog block

`--markdown` prints the same run as a Keep-a-Changelog-ready entry, and
`--write` prepends it to `CHANGELOG.md` (creating the file with a header if
missing, never touching what was already there):

```md
## v2.0.0 — 2026-12-10

Changes since `v1.0.0`.

### BREAKING CHANGES

* rename config keys — config.keys moved to config.settings (952fa85)
* **api:** drop legacy endpoints (b0f2a2f)

### Features

* **api:** drop legacy endpoints (b0f2a2f)
* add beta banner (c79c422)
* **cli:** add --json output (9c621fc)

### Bug Fixes

* rename config keys (952fa85)
* **parser:** quote subjects containing | and " stay intact (fcc5af9)

### Performance

* cache rev-walk results (d51ab70)

### Refactor

* extract commit model (a55fdc5)

### CI

* run tests on node 18 and 22 (e0b7c6f)

### Reverts

* Revert "feat: add beta banner" (4ad4158)

### Other

* style: reformat the parser with two-space indent (27660b1)
* update notes (367cfcf)
* deps: drop lodash usage (8fb6b79)

[Full changes](https://github.com/engincanklmci/shiplog-fixture/compare/v1.0.0...v2.0.0)
```

`--dry-run` prints exactly what `--write` would add — byte-identical, checksum
proven — and does not open the file.

## Install

Nothing to install — the script is the package.

```bash
# run it straight from GitHub
npx github:engincanklmci/shiplog

# or grab the single file
curl -sO https://raw.githubusercontent.com/engincanklmci/shiplog/main/shiplog.js
node shiplog.js ~/projects/my-repo
```

It shells out to `git` (read-only commands: `rev-parse`, `describe`, `log`,
`remote get-url`) and never opens a socket. `--write` is the only flag that
touches your files, and only `CHANGELOG.md`.

## Options

| Flag | Effect |
| --- | --- |
| `--since <rev>` | start at `<rev>` instead of the newest semver tag |
| `--to <rev>` | stop at `<rev>` (default `HEAD`) |
| `--tag <version>` | use `<version>` as the release heading instead of the suggestion |
| `--author <substr>` | only commits whose author matches the substring |
| `--limit <n>` | at most `n` commits |
| `--markdown` | print the CHANGELOG-ready block instead of the report |
| `--dry-run` | show the block `--write` would add; touch nothing |
| `--write` | prepend the block to `CHANGELOG.md` at the repo root |
| `--json` | machine-readable object (keys below) |
| `--quiet` | one summary line: count, range, next version |
| `-h`, `--help` / `--version` | usage / version |

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | changelog produced |
| `1` | no commits in range — nothing to write (not an error) |
| `2` | could not run — not a git repo, git missing, bad flag or revision, unwritable target. The message names the thing that failed |

### JSON keys

```
tool, toolVersion, generated        who produced this and when
repo, range, baseTag, baseReason    what was read; baseTag is null without a semver tag
version                             the heading used (suggestion or --tag override)
suggestion                          { version, bump, baseVersion, fromTag }
tagCommand                          the copy-pasteable git tag line
counts                              { total, breaking, byType }
sections                            [{ title, commits: [...] }] in print order
commits                             [{ hash, shortHash, author, date, subject, body,
                                       type, scope, breaking, breakingNote, title, section }]
```

## How commits are grouped

| Commit subject | Section | Notes |
| --- | --- | --- |
| `feat: ...` | Features | drives the minor bump |
| `fix: ...` | Bug Fixes | |
| `perf: ...` | Performance | |
| `refactor: ...` | Refactor | |
| `docs: ...` | Documentation | |
| `test: ...` | Tests | |
| `build: ...` | Build | |
| `ci: ...` | CI | |
| `chore: ...` | Chores | |
| `revert: ...` and `Revert "x"` | Reverts | git's own revert subjects are recognised |
| `style: ...` | Other | recognised, but gets no section of its own |
| anything else | Other | raw subject, never dropped |
| `type!: ...` or a `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer | also listed in **BREAKING CHANGES**, which prints first | same double-listing as conventional-changelog |

Optional scopes are preserved: `fix(parser): ...` renders as
`**parser:** ... (fcc5af9)`.

## How the next version is suggested

| Condition | Bump | From `v1.2.3` → | With no tag (base `0.0.0`) → |
| --- | --- | --- | --- |
| any breaking commit | major | `v2.0.0` | `v1.0.0` |
| else any `feat` | minor | `v1.3.0` | `v0.1.0` |
| else | patch | `v1.2.4` | `v0.0.1` |

The `v` prefix follows your tag. The tool never creates the tag — it prints the
exact command: `git tag -a v1.3.0 -m "v1.3.0"`.

## Automating it

Release-drafter style: on every tag push, regenerate the notes for that release
from the history git already has.

```yaml
# .github/workflows/release-notes.yml
name: Release notes
on:
  push:
    tags: ["v*.*.*"]
jobs:
  notes:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0            # shiplog reads tags; the clone needs them
      - run: |
          npx github:engincanklmci/shiplog --markdown > block.md || {
            rc=$?
            [ "$rc" -eq 1 ] || exit "$rc"   # 1 = nothing in range: empty notes are fine
          }
      - run: gh release edit "$GITHUB_REF_NAME" --notes-file block.md
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

And a gate on release hygiene — a release with nothing new since the last tag
should not go out:

```bash
if ! node shiplog.js --quiet > /dev/null; then
  echo "shiplog: nothing to ship (or nothing readable) since the last tag" >&2
  exit 1
fi
```

## Limits, honestly

- **Garbage commits in, garbage changelog out.** A history of `update notes`
  produces a wall of Other bullets. The tool sorts what you wrote; it cannot
  read intent, and it will not pretend otherwise.
- **Merge commits are collapsed.** `--no-merges` is non-negotiable here; the
  content of a squashed merge lives in its commits, not its bubble.
- **One branch, newest tag.** The base is `git describe --tags --abbrev=0` from
  `HEAD`. If the newest reachable tag is not semver, or does not exist, the
  full history is used and the output says so on its own line.
- **Prerelease tags** (`v1.2.3-beta.1`) are accepted as a base; the suggestion
  drops the suffix and bumps from the numbers.
- **A commit message containing the raw control bytes `\x1f` or `\x1e` would
  break parsing.** Git permits them, but so does every other git porcelain
  consumer; this is the trade the format itself makes.
- **Nothing is fetched, pushed, or tagged.** The only writes happen under
  `--write`, and only to `CHANGELOG.md`.

## Tech

Node 18+, `child_process.spawnSync`, and nothing else. No build step, no
lockfile, no telemetry. The whole tool is one readable file — read it, change
the section map, ship your own grouping.

---

## Türkçe

**shiplog, `git log`'dan yayımlanabilir bir CHANGELOG.md üretir.** Yükleme yok,
bağımlılık yok, ağ yok — tek dosya, `npx github:engincanklmci/shiplog` yeter.
En yeni semver etiketinden sonraki Conventional Commit'leri okur, türlerine göre
bölümler (`feat` → Features, `fix` → Bug Fixes, `BREAKING CHANGE` → en üstte
BREAKING CHANGES), tanımadığı her mesajı ham hâliyle Other'a koyar; hiçbir commit
kaybolmaz. Ardından sonraki sürümü önerir (breaking → major, feat → minor,
değilse patch) ve kopyalanabilir `git tag` komutunu yazar.

`--markdown` CHANGELOG'a yapıştırılacak bloğu basar, `--write` bu bloğu
`CHANGELOG.md` dosyasının başına ekler — mevcut içeriğe dokunmadan —,
`--dry-run` hiçbir şeye dokunmadan eklenecek bloğu gösterir, `--json` CI'a
bağlamak için makine-okunur çıktı verir. Etiket yoksa tüm geçmişi alır ve bunu
çıktıda açıkça söyler; exit kodları: 0 = üretildi, 1 = aralıkta commit yok,
2 = çalışamadı (mesaj hatanın adını verir). Birleştirme (merge) commit'leri
toplanır; girdiğiniz çöpse çıktı da çöptür — bunu da bilir, süslemez.

---

## Related work

- [gitfit](https://github.com/engincanklmci/gitfit) — audit a GitHub profile the way a hiring manager reads it
- [readmefit](https://github.com/engincanklmci/readmefit) — score a README before anyone else does
- [Cafe Rush](https://github.com/engincanklmci/cafe-rush) — a bilingual arcade game in one HTML file

## Contributing

The dev loop is the tool itself: edit `shiplog.js`, point it at a throwaway repo, read the output.

```bash
mkdir -p /tmp/sl && cd /tmp/sl && git init -q
echo a > a.txt && git add a.txt && git commit -qm "feat!: first thing"
node /path/to/shiplog.js . --dry-run
```

Four rules keep it trustworthy:

- `node --check shiplog.js` passes and the file stays dependency-free — `fs`, `path`, `child_process` only.
- Git runs as `spawnSync('git', [args])`, never through a shell, so a commit subject cannot become a command.
- Exit codes are a contract: `0` produced a changelog, `1` the range was empty, `2` it could not run.
- `--dry-run` must be byte-identical to what `--write` inserts. If it drifts, that is a bug.

An issue quoting one commit subject and the section you expected it in is the easiest kind to fix.

## License

MIT — see [LICENSE](LICENSE).

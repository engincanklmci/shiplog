#!/usr/bin/env node
/*
  shiplog — turn a git log into a CHANGELOG.md you would actually ship.

  Zero dependencies. Needs Node 18+ and git on PATH. Reads the history since the
  newest semver tag, parses Conventional Commits, groups them into changelog
  sections and suggests the next version. It is read-only against the repository:
  it shells out to log-style git commands only, never touches the network, and
  writes a file only when you ask with --write.

    node shiplog.js [repoDir] [options]

  Garbage commits in, garbage changelog out. The tool sorts what you wrote; it
  cannot read your intent.
*/

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const VERSION = '1.0.0';

/* Field and record delimiters for --pretty=format. Git's own porcelain uses
   these control characters; a subject containing | or " cannot break parsing. */
const US = '\x1f';
const RS = '\x1e';

/* ----------------------------------------------------------- conventional -- */

/* type(scope)!: subject — the optional "!" marks a breaking change. */
const CC_RE = /^([A-Za-z][A-Za-z0-9-]*)(\(([^)]*)\))?(!)?:\s+(.+)$/;
/* git's own revert commits: Revert "feat: add beta banner" */
const REVERT_RE = /^Revert\s+"(.+)"$/;
/* BREAKING CHANGE: / BREAKING-CHANGE: in the body, per the spec's footer rules */
const BREAK_RE = /^BREAKING[ -]CHANGE:\s*(.*)$/;

const SECTION_FOR = {
  feat: 'Features',
  fix: 'Bug Fixes',
  perf: 'Performance',
  refactor: 'Refactor',
  docs: 'Documentation',
  test: 'Tests',
  build: 'Build',
  ci: 'CI',
  chore: 'Chores',
  revert: 'Reverts',
  style: 'Other', // recognised, but it gets no section of its own
};
const SECTION_ORDER = ['Features', 'Bug Fixes', 'Performance', 'Refactor', 'Documentation',
  'Tests', 'Build', 'CI', 'Chores', 'Reverts', 'Other'];
const BREAKING_TITLE = 'BREAKING CHANGES';

/* ---------------------------------------------------------------- args ---- */

function parseArgs(argv) {
  const out = {
    dir: '.', since: '', to: '', tag: '', author: '', limit: 0,
    json: false, markdown: false, write: false, dryRun: false, quiet: false,
    help: false, showVersion: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = (name) => {
      const v = argv[++i];
      if (v === undefined) fail(`--${name} needs a value`);
      return v;
    };
    if (a === '--json') out.json = true;
    else if (a === '--markdown' || a === '-m') out.markdown = true;
    else if (a === '--write') out.write = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--quiet' || a === '-q') out.quiet = true;
    else if (a === '--since') out.since = value('since');
    else if (a === '--to') out.to = value('to');
    else if (a === '--tag') out.tag = value('tag');
    else if (a === '--author') out.author = value('author');
    else if (a === '--limit') {
      out.limit = Number.parseInt(value('limit'), 10);
      if (!Number.isInteger(out.limit) || out.limit < 1) fail(`--limit needs a positive integer, got "${argv[i]}"`);
    }
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--version') out.showVersion = true;
    else if (!a.startsWith('-') && out.dir === '.') out.dir = a;
    else if (!a.startsWith('-')) fail(`unexpected argument: ${a} (only one repository directory is accepted)`);
    else fail(`unknown flag: ${a}`);
  }
  return out;
}

class ShiplogError extends Error {
  constructor(msg, code) { super(msg); this.name = 'ShiplogError'; this.code = code || 2; }
}

function fail(msg) {
  process.stderr.write(`shiplog: ${msg}\n`);
  process.exit(2);
}

/* ---------------------------------------------------------------- git ----- */

function git(dir, args, tolerate) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) {
    if (r.error.code === 'ENOENT') throw new ShiplogError('git binary not found on PATH — shiplog reads the repository through git');
    throw new ShiplogError(`running git ${args[0]} failed: ${r.error.message}`);
  }
  if (r.status !== 0) {
    if (tolerate) return null;
    const hint = (r.stderr || '').trim().split('\n')[0] || `git exited with status ${r.status}`;
    throw new ShiplogError(`git ${args.join(' ')} failed in ${dir}: ${hint}`);
  }
  return r.stdout;
}

function resolveRepo(dir) {
  const abs = path.resolve(dir);
  let st = null;
  try { st = fs.statSync(abs); } catch { /* reported below */ }
  if (!st || !st.isDirectory()) throw new ShiplogError(`no such directory: ${abs}`);
  const gitdir = git(abs, ['rev-parse', '--git-dir'], true);
  if (gitdir === null) throw new ShiplogError(`not a git repository: ${abs}`);
  const top = git(abs, ['rev-parse', '--show-toplevel'], true);
  return { abs, root: top ? top.trim() : path.resolve(abs, gitdir.trim()) };
}

function verifyRev(repo, rev, flag) {
  const ok = git(repo.abs, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], true);
  if (ok === null) throw new ShiplogError(`${flag} "${rev}" is not a commit in ${repo.abs}`);
}

/* Newest tag reachable from HEAD, semver only (v1.2.3 or 1.2.3). */
function findBaseTag(repo) {
  const described = (git(repo.abs, ['describe', '--tags', '--abbrev=0'], true) || '').trim();
  if (!described) return { tag: null, reason: 'no tags found — covering the full history' };
  if (!/^v?\d+\.\d+\.\d+([-+.].*)?$/.test(described)) {
    return { tag: null, reason: `newest tag "${described}" is not a semver version — covering the full history` };
  }
  return { tag: described, reason: '' };
}

function remoteUrl(repo) {
  const u = (git(repo.abs, ['remote', 'get-url', 'origin'], true) || '').trim();
  const m = u.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
  return m ? `https://github.com/${m[1]}/${m[2]}` : '';
}

/* --------------------------------------------------------------- commits -- */

function collect(repo, rangeArgs, opts) {
  const fmt = ['%H', '%h', '%an', '%aI', '%s', '%b'].join(US) + RS;
  const args = ['log', '--no-merges', `--pretty=format:${fmt}`, ...rangeArgs];
  if (opts.author) args.push(`--author=${opts.author}`);
  if (opts.limit) args.push(`--max-count=${opts.limit}`);
  const raw = git(repo.abs, args);
  return raw.split(RS)
    .map((rec) => rec.replace(/^\n/, '').replace(/\n+$/, ''))
    .filter((rec) => rec !== '')
    .map(parseRecord);
}

function parseRecord(rec) {
  const f = rec.split(US);
  const c = {
    hash: f[0] || '',
    shortHash: f[1] || '',
    author: f[2] || '',
    date: f[3] || '',
    subject: (f[4] || '').trim(),
    body: f.slice(5).join(US).trim(),
    type: null, scope: '', breaking: false, breakingNote: '',
  };
  const foot = c.body.split('\n').map((l) => l.trim()).find((l) => BREAK_RE.test(l));
  if (foot) {
    c.breaking = true;
    c.breakingNote = foot.match(BREAK_RE)[1].trim();
  }
  let type = null;
  const m = c.subject.match(CC_RE);
  if (m) {
    type = m[1].toLowerCase();
    c.scope = (m[3] || '').trim();
    if (m[4]) c.breaking = true;
    if (!(type in SECTION_FOR)) type = null; // unknown type: raw subject lands in Other
  } else if (REVERT_RE.test(c.subject)) {
    type = 'revert';
  }
  c.type = type;
  c.title = m && type ? m[5].trim() : c.subject; // display text inside its section
  c.section = type ? SECTION_FOR[type] : 'Other';
  return c;
}

/* ------------------------------------------------------------- semver ----- */

function suggest(baseTag, commits) {
  let prefix = 'v', major = 0, minor = 0, patch = 0, fromTag = false;
  const m = baseTag ? baseTag.match(/^(v?)(\d+)\.(\d+)\.(\d+)/) : null;
  if (m) { prefix = m[1]; major = +m[2]; minor = +m[3]; patch = +m[4]; fromTag = true; }
  const breaking = commits.some((c) => c.breaking);
  const feat = commits.some((c) => c.type === 'feat');
  const bump = breaking ? 'major' : feat ? 'minor' : 'patch';
  const parts = bump === 'major' ? [major + 1, 0, 0] : bump === 'minor' ? [major, minor + 1, 0] : [major, minor, patch + 1];
  const version = `${fromTag ? prefix : 'v'}${parts.join('.')}`;
  return { version, bump, baseVersion: fromTag ? `${major}.${minor}.${patch}` : '0.0.0', fromTag };
}

/* --------------------------------------------------------------- model ---- */

function buildModel(repo, opts, base, commits) {
  const bySection = new Map();
  for (const c of commits) {
    if (!bySection.has(c.section)) bySection.set(c.section, []);
    bySection.get(c.section).push(c);
  }
  const sections = [];
  const breaking = commits.filter((c) => c.breaking);
  if (breaking.length) sections.push({ title: BREAKING_TITLE, commits: breaking });
  for (const title of SECTION_ORDER) if (bySection.has(title)) sections.push({ title, commits: bySection.get(title) });

  const sug = suggest(base.tag, commits);
  const version = opts.tag || sug.version;
  const rangeLeft = opts.since || base.tag || '';
  const rangeRight = opts.to || 'HEAD';
  const byType = {};
  for (const c of commits) byType[c.type || 'other'] = (byType[c.type || 'other'] || 0) + 1;

  return {
    repo: repo.abs, root: repo.root, sections,
    baseTag: base.tag, baseReason: base.reason,
    rangeLabel: rangeLeft ? `${rangeLeft}..${rangeRight}` : rangeRight,
    explicitSince: !!opts.since,
    version, suggestion: sug,
    date: new Date().toISOString().slice(0, 10),
    compareUrl: base.tag ? remoteUrl(repo) : '',
    counts: { total: commits.length, breaking: breaking.length, byType },
    commits,
  };
}

/* ------------------------------------------------------------- rendering -- */

const C = process.stdout.isTTY ? {
  b: '\x1b[1m', dim: '\x1b[2m', green: '\x1b[32m', amber: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m', off: '\x1b[0m',
} : new Proxy({}, { get: () => '' });

function bullet(c, inBreaking) {
  const label = c.section === 'Other' ? c.subject : (c.scope ? `**${c.scope}:** ` : '') + c.title;
  const note = inBreaking && c.breaking && c.breakingNote ? ` — ${c.breakingNote}` : '';
  return `* ${label}${note} (${c.shortHash})`;
}

function markdown(m) {
  const L = [`## ${m.version} — ${m.date}`, ''];
  L.push(m.explicitSince
    ? `Changes since \`${m.baseTag || m.rangeLabel.split('..')[0]}\` (\`--since\`).`
    : (m.baseTag ? `Changes since \`${m.baseTag}\`.` : 'Initial entry — no previous tag was found, the full history is listed below.'));
  for (const s of m.sections) {
    L.push('', `### ${s.title}`, '');
    for (const c of s.commits) L.push(bullet(c, s.title === BREAKING_TITLE));
  }
  L.push('');
  if (m.compareUrl) L.push(`[Full changes](${m.compareUrl}/compare/${m.baseTag}...${m.version})`);
  else L.push(`_Range: \`${m.rangeLabel}\` · ${m.counts.total} commits._`);
  return L.join('\n');
}

function printReport(m, opts) {
  const lines = [];
  lines.push(`${C.b}shiplog${C.off} ${C.dim}${m.repo}${C.off}  ${C.b}${m.rangeLabel}${C.off}  ${C.dim}${m.counts.total} commits (merge commits excluded)${C.off}`);
  if (opts.since) {
    lines.push(`${C.dim}base: --since ${opts.since}${m.baseTag ? ` (newest tag ${m.baseTag} ignored)` : ''}${C.off}`);
  } else if (!m.baseTag) {
    lines.push(`${C.amber}! ${m.baseReason}${C.off}`);
  }
  for (const s of m.sections) {
    lines.push('');
    const color = s.title === BREAKING_TITLE ? C.red : s.title === 'Other' ? C.amber : C.cyan;
    lines.push(`${C.b}${color}${s.title}${C.off} ${C.dim}${s.commits.length}${C.off}`);
    for (const c of s.commits) {
      lines.push(`  ${C.dim}${c.shortHash}${C.off}  ${c.scope && c.section !== 'Other' ? `${C.b}${c.scope}:${C.off} ` : ''}${c.section === 'Other' ? c.subject : c.title}`);
      if (s.title === BREAKING_TITLE && c.breaking && c.breakingNote) lines.push(`        ${C.red}↳ ${c.breakingNote}${C.off}`);
    }
  }
  lines.push('');
  lines.push(`${C.b}next version${C.off}  ${C.green}${m.version}${C.off} ${C.dim}(${m.suggestion.bump}${m.suggestion.fromTag ? '' : ' · base assumed ' + m.suggestion.baseVersion}${opts.tag ? ` · heading from --tag ${opts.tag}` : ''})${C.off}`);
  lines.push(`  ${C.dim}${tagCommand(m)}${C.off}`);
  process.stdout.write(lines.join('\n') + '\n');
}

function tagCommand(m) { return `git tag -a ${m.version} -m "${m.version}"`; }

/* -------------------------------------------------------------- writing --- */

const NEW_HEADER = `# Changelog

All notable changes to this project are documented in this file.
Sections follow Conventional Commit types; versions follow SemVer.
`;

function prependBlock(file, block) {
  const existed = fs.existsSync(file);
  const old = existed ? fs.readFileSync(file, 'utf8') : '';
  let out;
  if (!old.trim()) out = `${NEW_HEADER}\n${block}\n`;
  else {
    const lines = old.split('\n');
    const idx = lines.findIndex((l) => l.startsWith('## '));
    if (idx === -1) out = `${block}\n\n${old.replace(/\n+$/, '')}\n`;
    else out = `${lines.slice(0, idx).join('\n').replace(/\s+$/, '')}\n\n${block}\n\n${lines.slice(idx).join('\n').replace(/\n+$/, '')}\n`;
  }
  try { fs.writeFileSync(file, out, 'utf8'); }
  catch (e) { throw new ShiplogError(`cannot write ${file}: ${e.message}`); }
  const added = block.split('\n').length + (old.trim() ? 2 : 0);
  return { added, kept: old.trim() ? old.trimEnd().split('\n').length : 0, created: !old.trim() };
}

function printWriteSummary(file, res, m) {
  process.stdout.write(`${C.b}${res.created ? 'created' : 'wrote'}${C.off} ${file}\n`);
  process.stdout.write(`  ${C.green}+${res.added}${C.off} lines prepended  ${C.dim}${res.created ? 'new file with header' : `${res.kept} existing lines left untouched`}${C.off}\n`);
  for (const s of m.sections) process.stdout.write(`  ${C.dim}+${String(s.commits.length).padStart(3)}${C.off} ${s.title}\n`);
}

/* ---------------------------------------------------------------- main ---- */

const HELP = `shiplog ${VERSION} — turn a git log into a CHANGELOG.md you would actually ship

usage: shiplog [repoDir] [options]        (repoDir defaults to .)

  --since <rev>     start at <rev> instead of the newest semver tag
  --to <rev>        stop at <rev> (default HEAD)
  --tag <version>   use <version> as the release heading instead of the suggestion
  --author <s>      only commits whose author matches the substring
  --limit <n>       at most n commits
  --markdown        print the CHANGELOG-ready block instead of the report
  --dry-run         show exactly what --write would add; touch nothing
  --write           prepend the block to CHANGELOG.md at the repo root
  --json            emit the machine-readable object
  --quiet           one summary line only
  -h, --help        this text
  --version         print the version

Read-only against the repository except with --write. Never touches the network.

exit codes: 0 = changelog produced, 1 = no commits in range, 2 = could not run`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { process.stdout.write(HELP + '\n'); process.exit(0); }
  if (opts.showVersion) { process.stdout.write(`shiplog ${VERSION}\n`); process.exit(0); }

  const repo = resolveRepo(opts.dir);
  if (opts.since) verifyRev(repo, opts.since, '--since');
  if (opts.to) verifyRev(repo, opts.to, '--to');

  const base = findBaseTag(repo);
  const head = git(repo.abs, ['rev-parse', '--verify', '--quiet', 'HEAD'], true);
  let commits = [];
  if (head !== null) {
    const left = opts.since || base.tag;
    const right = opts.to || 'HEAD';
    commits = collect(repo, left ? [`${left}..${right}`] : [right], opts);
  }
  const m = buildModel(repo, opts, base, commits);

  if (opts.json) {
    const view = {
      tool: 'shiplog', toolVersion: VERSION, generated: new Date().toISOString(),
      repo: m.repo, range: m.rangeLabel, baseTag: m.baseTag, baseReason: m.baseReason,
      version: m.version, suggestion: m.suggestion, tagCommand: tagCommand(m),
      counts: m.counts,
      sections: m.sections.map((s) => ({ title: s.title, commits: s.commits.map(jsonCommit) })),
      commits: m.commits.map(jsonCommit),
    };
    process.stdout.write(JSON.stringify(view, null, 2) + '\n');
    process.exit(commits.length ? 0 : 1);
  }

  if (!commits.length) {
    process.stdout.write(`shiplog: no commits in ${m.rangeLabel} — nothing to write\n`);
    process.exit(1);
  }

  if (opts.quiet) {
    process.stdout.write(`${commits.length} commits · ${m.rangeLabel} · next: ${m.version} (${m.suggestion.bump})\n`);
    process.exit(0);
  }

  if (opts.dryRun) {
    process.stdout.write(markdown(m) + '\n');
    process.stderr.write(`shiplog: --dry-run — ${path.join(m.root, 'CHANGELOG.md')} was not modified\n`);
    process.exit(0);
  }
  if (opts.write) {
    const file = path.join(m.root, 'CHANGELOG.md');
    const res = prependBlock(file, markdown(m));
    printWriteSummary(file, res, m);
    process.exit(0);
  }
  if (opts.markdown) {
    process.stdout.write(markdown(m) + '\n');
    process.exit(0);
  }
  printReport(m, opts);
  process.exit(0);
}

function jsonCommit(c) {
  const { section, ...rest } = c;
  return { ...rest, section };
}

main().catch((e) => fail(e && e.message ? e.message : String(e)));

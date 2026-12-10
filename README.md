# SkillHub Lite

SkillHub Lite is a local-first registry and audit CLI for agent skill directories. It discovers `SKILL.md` files, validates the metadata consumers need before installing a skill, hashes each skill directory, and exports a searchable static catalog.

It is intentionally small: no server, no account system, and no network calls during audit. Teams can run it in CI, publish the generated catalog, and review changes as normal Git diffs.

## Why

Agent skills are becoming reusable software packages, but many skill folders still ship with missing descriptions, unclear licenses, duplicate names, or unsafe shell snippets. SkillHub Lite gives maintainers a fast pre-publish check and gives users a catalog they can inspect before trusting a skill.

## Install

```bash
git clone https://github.com/lispzk-tech/skillhub-lite.git
cd skillhub-lite
npm test
```

Node.js 20 or newer is required. There are no runtime dependencies.

## Usage

Audit a workspace:

```bash
node ./src/cli.js audit examples --fail-on error
node ./src/cli.js audit examples --format markdown
```

Check registry health and the highest-value fixes:

```bash
node ./src/cli.js doctor examples
node ./src/cli.js doctor examples --json
```

List discovered skills:

```bash
node ./src/cli.js list examples
```

Search by name, title, tag, or description (every keyword must match):

```bash
node ./src/cli.js search audit examples
node ./src/cli.js search github audit examples --json
```

Create a new skill template:

```bash
node ./src/cli.js init release-notes
```

Export a static catalog:

```bash
node ./src/cli.js export examples --out dist
```

The export writes:

- `registry.json` for tools and CI
- `catalog.md` for GitHub-readable documentation
- `index.html` for a searchable static page with tag filters and an audit issue summary

## Skill format

Each skill is a directory containing `SKILL.md` with frontmatter:

```markdown
---
name: repo-audit
description: Review a repository for release readiness and missing project metadata.
version: 0.1.0
license: MIT
tags: [github, audit, release]
---

# Repo Audit

Use this skill when preparing a public repository release.
```

## Audit rules

Errors:

- missing or non-kebab-case `name`
- missing `description`
- duplicate skill names

Warnings:

- short description
- missing or non-semver-like `version`
- missing license metadata or `LICENSE`
- missing README
- unsafe patterns such as `curl | bash`, root-targeted recursive deletes, or `eval(`

## Roadmap

- Signed registry snapshots
- GitHub release import
- Grok API-assisted audit explanations
- Webhook notifications for failed audits

## License

MIT

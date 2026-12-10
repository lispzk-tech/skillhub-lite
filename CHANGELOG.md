# Changelog

## 0.5.0

- Add `skillhub search <keyword> [path]` matching name, title, tags, and description; every keyword must match and name hits rank first.
- Add `--json` output for search results so other tools can consume matches.

## 0.4.0

- Add `skillhub doctor` with a 0-100 registry health score, grade, issue counts by code, and ranked next fixes.
- Add JSON output for doctor results so CI can surface the same health summary.

## 0.3.0

- Add tag filters and an audit issue summary to the exported HTML catalog.
- Add `audit --format markdown` for GitHub-readable audit reports.

## 0.2.0

- Add `skillhub init <name>` to scaffold a valid skill directory.
- Reject non-kebab-case skill names and existing skill directories during init.

## 0.1.0

- Discover `SKILL.md` files recursively.
- Validate skill names, descriptions, versions, licenses, and duplicate names.
- Hash skill directories with SHA-256 for reproducible catalogs.
- Export JSON, Markdown, and searchable HTML catalogs.
- Warn on common unsafe shell and JavaScript patterns.

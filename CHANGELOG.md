# Changelog

## 0.2.0

- Add `skillhub init <name>` to scaffold a valid skill directory.
- Reject non-kebab-case skill names and existing skill directories during init.

## 0.1.0

- Discover `SKILL.md` files recursively.
- Validate skill names, descriptions, versions, licenses, and duplicate names.
- Hash skill directories with SHA-256 for reproducible catalogs.
- Export JSON, Markdown, and searchable HTML catalogs.
- Warn on common unsafe shell and JavaScript patterns.

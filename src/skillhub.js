import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.skillhub']);
const UNSAFE_PATTERNS = [
  { id: 'curl-pipe-shell', pattern: /curl[^\n|]*\|\s*(bash|sh)\b/i, message: 'Downloads and executes a shell script in one step.' },
  { id: 'rm-root', pattern: /rm\s+-rf\s+\//, message: 'Contains a recursive delete targeting the filesystem root.' },
  { id: 'eval', pattern: /\beval\s*\(/, message: 'Uses eval, which can execute untrusted code.' }
];

export function parseFrontmatter(text) {
  if (!text.startsWith('---')) return { data: {}, body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { data: {}, body: text };
  const raw = text.slice(3, end).trim();
  const body = text.slice(end + 4).replace(/^\r?\n/, '');
  const data = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    const [, key, value] = match;
    data[key] = parseValue(key, value.trim());
  }
  return { data, body };
}

function parseValue(key, value) {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    return value.slice(1, -1).split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  }
  if ((key === 'tags' || key === 'keywords') && value.includes(',')) return value.split(',').map((item) => item.trim()).filter(Boolean);
  return value;
}

export async function findSkillFiles(root) {
  const results = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(full);
      } else if (entry.isFile() && entry.name === 'SKILL.md') {
        results.push(full);
      }
    }
  }
  await walk(path.resolve(root));
  return results.sort();
}

async function listFiles(dir, base = dir) {
  const files = [];
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(full);
      } else if (entry.isFile()) {
        files.push(path.relative(base, full));
      }
    }
  }
  await walk(dir);
  return files.sort();
}

async function hashDirectory(dir) {
  const hash = createHash('sha256');
  for (const file of await listFiles(dir)) {
    hash.update(file);
    hash.update('\0');
    hash.update(await readFile(path.join(dir, file)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

export async function readSkill(skillFile, root) {
  const dir = path.dirname(skillFile);
  const text = await readFile(skillFile, 'utf8');
  const { data, body } = parseFrontmatter(text);
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || data.name || path.basename(dir);
  const files = await listFiles(dir);
  return {
    name: data.name || '',
    title: heading,
    description: data.description || '',
    version: data.version || '',
    license: data.license || '',
    tags: Array.isArray(data.tags) ? data.tags : data.tags ? [data.tags] : [],
    path: path.relative(path.resolve(root), dir) || '.',
    dir,
    skillFile,
    files,
    hash: await hashDirectory(dir),
    body,
    frontmatter: data
  };
}

export async function auditSkill(skill, root) {
  const issues = [];
  const add = (level, code, message) => issues.push({ level, code, message, skill: skill.name || skill.path });
  if (!skill.name) add('error', 'missing-name', 'SKILL.md frontmatter must include name.');
  else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name)) add('error', 'invalid-name', 'Skill name must be kebab-case.');
  if (!skill.description) add('error', 'missing-description', 'SKILL.md frontmatter must include description.');
  else if (skill.description.length < 20) add('warning', 'short-description', 'Description should explain when to use the skill.');
  if (!skill.version) add('warning', 'missing-version', 'Add a version so consumers can pin updates.');
  else if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(skill.version)) add('warning', 'invalid-version', 'Version should look like semver, for example 0.1.0.');

  const rootLicense = await exists(path.join(path.resolve(root), 'LICENSE'));
  const skillLicense = await exists(path.join(skill.dir, 'LICENSE'));
  if (!skill.license && !rootLicense && !skillLicense) add('warning', 'missing-license', 'Add a license field or LICENSE file.');

  const rootReadme = await exists(path.join(path.resolve(root), 'README.md'));
  const skillReadme = await exists(path.join(skill.dir, 'README.md'));
  if (!rootReadme && !skillReadme) add('warning', 'missing-readme', 'Add a README with install and usage notes.');

  for (const file of skill.files.filter((name) => /\.(md|sh|js|mjs|cjs|py|ps1)$/i.test(name))) {
    const text = await readFile(path.join(skill.dir, file), 'utf8');
    for (const unsafe of UNSAFE_PATTERNS) {
      if (unsafe.pattern.test(text)) add('warning', unsafe.id, `${file}: ${unsafe.message}`);
    }
  }
  return issues;
}

export async function buildRegistry(root) {
  const resolvedRoot = path.resolve(root);
  const skillFiles = await findSkillFiles(resolvedRoot);
  const skills = [];
  const issues = [];
  for (const file of skillFiles) {
    const skill = await readSkill(file, resolvedRoot);
    skills.push(skill);
    issues.push(...await auditSkill(skill, resolvedRoot));
  }
  const byName = new Map();
  for (const skill of skills) {
    if (!skill.name) continue;
    if (byName.has(skill.name)) {
      issues.push({ level: 'error', code: 'duplicate-name', message: `Duplicate skill name: ${skill.name}`, skill: skill.name });
    } else {
      byName.set(skill.name, skill);
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    root: resolvedRoot,
    skills: skills.map(({ body, dir, skillFile, ...publicSkill }) => publicSkill),
    issues,
    summary: {
      skills: skills.length,
      errors: issues.filter((issue) => issue.level === 'error').length,
      warnings: issues.filter((issue) => issue.level === 'warning').length
    }
  };
}

const FIX_GUIDANCE = {
  'missing-name': 'Add a kebab-case name to SKILL.md frontmatter.',
  'invalid-name': 'Rename the skill to kebab-case, for example repo-audit.',
  'missing-description': 'Add a description that says when the skill should be used.',
  'short-description': 'Expand the description with the trigger and expected outcome.',
  'missing-version': 'Add a semver version so consumers can pin updates.',
  'invalid-version': 'Use a semver version such as 0.1.0.',
  'missing-license': 'Add license metadata or a LICENSE file.',
  'missing-readme': 'Add a README with install and usage notes.',
  'duplicate-name': 'Rename one of the duplicate skills so names stay unique.',
  'curl-pipe-shell': 'Replace download-and-execute snippets with reviewed install steps.',
  'rm-root': 'Remove recursive deletes that target the filesystem root.',
  eval: 'Avoid eval; use a parser or explicit dispatch instead.'
};

export function summarizeHealth(registry) {
  const byCode = {};
  for (const issue of registry.issues) {
    byCode[issue.code] = (byCode[issue.code] || 0) + 1;
  }
  const score = Math.max(0, 100 - registry.summary.errors * 25 - registry.summary.warnings * 5);
  const grade = score >= 90 ? 'excellent' : score >= 75 ? 'good' : score >= 50 ? 'needs-work' : 'blocked';
  const nextFixes = Object.entries(byCode)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([code, count]) => ({ code, count, fix: FIX_GUIDANCE[code] || 'Review the audit issue and update the skill metadata.' }));
  return {
    score,
    grade,
    skills: registry.summary.skills,
    errors: registry.summary.errors,
    warnings: registry.summary.warnings,
    byCode,
    nextFixes
  };
}

export function searchSkills(registry, query) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return registry.skills
    .map((skill) => {
      const fields = [
        [skill.name, 4], [skill.title, 3],
        [(skill.tags || []).join(' '), 3], [skill.description, 2], [skill.path, 1]
      ];
      let score = 0;
      for (const term of terms) {
        const hit = fields.find(([text]) => String(text || '').toLowerCase().includes(term));
        if (!hit) return null;
        score += hit[1];
      }
      return { ...skill, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function renderMarkdown(registry) {
  const lines = ['# SkillHub Lite Catalog', '', `Generated: ${registry.generatedAt}`, ''];
  for (const skill of registry.skills) {
    lines.push(`## ${skill.title}`, '', skill.description || '_No description._', '', `- Name: \`${skill.name || 'missing'}\``, `- Version: ${skill.version || 'unversioned'}`, `- Path: \`${skill.path}\``, `- SHA-256: \`${skill.hash}\``, '');
  }
  if (registry.issues.length) {
    lines.push('## Audit issues', '');
    for (const issue of registry.issues) lines.push(`- **${issue.level}** \`${issue.code}\` (${issue.skill}): ${issue.message}`);
  }
  return `${lines.join('\n')}\n`;
}

export function renderHtml(registry) {
  const cards = registry.skills.map((skill) => `
    <article class="card" data-tags="${escapeHtml(skill.tags.join(' '))}" data-search="${escapeHtml(`${skill.name} ${skill.title} ${skill.description} ${skill.tags.join(' ')}`.toLowerCase())}">
      <h2>${escapeHtml(skill.title)}</h2>
      <p>${escapeHtml(skill.description || 'No description.')}</p>
      <dl>
        <div><dt>Name</dt><dd><code>${escapeHtml(skill.name || 'missing')}</code></dd></div>
        <div><dt>Version</dt><dd>${escapeHtml(skill.version || 'unversioned')}</dd></div>
        <div><dt>Path</dt><dd><code>${escapeHtml(skill.path)}</code></dd></div>
        <div><dt>SHA-256</dt><dd><code>${escapeHtml(skill.hash.slice(0, 16))}…</code></dd></div>
      </dl>
    </article>`).join('\n');
  const tags = [...new Set(registry.skills.flatMap((skill) => skill.tags))].sort();
  const tagButtons = ['all', ...tags].map((tag) => `<button type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join('');
  const issueSummary = registry.issues.length
    ? `<ul>${registry.issues.map((issue) => `<li><strong>${escapeHtml(issue.level)}</strong> <code>${escapeHtml(issue.code)}</code> (${escapeHtml(issue.skill)}): ${escapeHtml(issue.message)}</li>`).join('')}</ul>`
    : '<p>No audit issues.</p>';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SkillHub Lite Catalog</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; line-height: 1.5; }
    input { width: min(42rem, 100%); padding: .7rem; font-size: 1rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1rem; margin-top: 1rem; }
    .card { border: 1px solid #ddd; border-radius: 12px; padding: 1rem; }
    dt { font-weight: 700; } dd { margin: 0 0 .4rem; overflow-wrap: anywhere; }
    .tags { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
    .tags button { border: 1px solid #bbb; border-radius: 999px; background: white; padding: .35rem .7rem; cursor: pointer; }
    .tags button[aria-pressed="true"] { background: #111; color: white; }
  </style>
</head>
<body>
  <h1>SkillHub Lite Catalog</h1>
  <p>${registry.summary.skills} skills · ${registry.summary.errors} errors · ${registry.summary.warnings} warnings</p>
  <input id="search" type="search" placeholder="Search skills">
  <div class="tags" id="tags">${tagButtons}</div>
  <section>
    <h2>Audit issues</h2>
    ${issueSummary}
  </section>
  <section class="grid">${cards}</section>
  <script>
    const input = document.querySelector('#search');
    const cards = [...document.querySelectorAll('.card')];
    const buttons = [...document.querySelectorAll('[data-tag]')];
    let activeTag = 'all';
    function applyFilters() {
      const q = input.value.toLowerCase();
      for (const card of cards) {
        const matchesSearch = card.dataset.search.includes(q);
        const matchesTag = activeTag === 'all' || card.dataset.tags.split(' ').includes(activeTag);
        card.hidden = !(matchesSearch && matchesTag);
      }
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.tag === activeTag));
    }
    input.addEventListener('input', applyFilters);
    for (const button of buttons) button.addEventListener('click', () => { activeTag = button.dataset.tag; applyFilters(); });
    applyFilters();
  </script>
</body>
</html>
`;
}

export function skillTemplate(name) {
  const title = name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
  return `---
name: ${name}
description: Describe when an agent should use this skill and what outcome it produces.
version: 0.1.0
license: MIT
tags: [agent]
---

# ${title}

Use this skill when the task matches the description above. Keep the instructions concrete, include the expected output, and avoid secrets or destructive commands.
`;
}

export async function initSkill(root, name, options = {}) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name || '')) {
    throw new Error('Skill name must be kebab-case, for example repo-audit.');
  }
  const dir = path.resolve(root, options.dir || 'skills', name);
  const file = path.join(dir, 'SKILL.md');
  if (await exists(file)) throw new Error(`Skill already exists: ${file}`);
  await mkdir(dir, { recursive: true });
  await writeFile(file, skillTemplate(name));
  return { name, dir, file };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

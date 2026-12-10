import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildRegistry, initSkill, parseFrontmatter, renderHtml, searchSkills, summarizeHealth } from '../src/skillhub.js';

async function fixture(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'skillhub-lite-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return root;
}

test('parseFrontmatter reads scalar and list values', () => {
  const parsed = parseFrontmatter('---\nname: demo-skill\ndescription: A useful demo skill for tests.\ntags: [agent, audit]\n---\n# Demo\n');
  assert.equal(parsed.data.name, 'demo-skill');
  assert.deepEqual(parsed.data.tags, ['agent', 'audit']);
});

test('valid skill passes audit', async () => {
  const root = await fixture({
    'README.md': '# Root\n',
    'LICENSE': 'MIT\n',
    'skills/demo/SKILL.md': '---\nname: demo-skill\ndescription: A useful demo skill for validating registry output.\nversion: 0.1.0\nlicense: MIT\n---\n# Demo Skill\n'
  });
  const registry = await buildRegistry(root);
  assert.equal(registry.summary.skills, 1);
  assert.equal(registry.summary.errors, 0);
});

test('missing description and duplicate names are errors', async () => {
  const root = await fixture({
    'a/SKILL.md': '---\nname: same-name\n---\n# A\n',
    'b/SKILL.md': '---\nname: same-name\ndescription: Another skill with the same public name.\n---\n# B\n'
  });
  const registry = await buildRegistry(root);
  assert.ok(registry.issues.some((issue) => issue.code === 'missing-description'));
  assert.ok(registry.issues.some((issue) => issue.code === 'duplicate-name'));
});

test('initSkill creates a discoverable skill template', async () => {
  const root = await fixture({ 'README.md': '# Root\n', 'LICENSE': 'MIT\n' });
  const created = await initSkill(root, 'release-notes');
  const registry = await buildRegistry(root);
  assert.equal(created.name, 'release-notes');
  assert.equal(registry.summary.skills, 1);
  assert.equal(registry.summary.errors, 0);
});

test('summarizeHealth scores issues and ranks fixes', async () => {
  const root = await fixture({
    'a/SKILL.md': '---\nname: same-name\n---\n# A\n',
    'b/SKILL.md': '---\nname: same-name\ndescription: Another skill with the same public name.\n---\n# B\n'
  });
  const health = summarizeHealth(await buildRegistry(root));
  assert.equal(health.skills, 2);
  assert.ok(health.errors >= 2);
  assert.ok(health.score < 100);
  assert.ok(health.nextFixes.some((item) => item.code === 'duplicate-name'));
});

test('html export contains searchable skill cards', async () => {
  const root = await fixture({
    'README.md': '# Root\n',
    'LICENSE': 'MIT\n',
    'skills/demo/SKILL.md': '---\nname: demo-skill\ndescription: A useful demo skill for validating registry output.\nversion: 0.1.0\nlicense: MIT\ntags: [demo, audit]\n---\n# Demo Skill\n'
  });
  const html = renderHtml(await buildRegistry(root));
  assert.match(html, /Demo Skill/);
  assert.match(html, /data-search=/);
  assert.match(html, /data-tag="audit"/);
  assert.match(html, /No audit issues/);
});

test('searchSkills matches every term and ranks name hits first', async () => {
  const root = await fixture({
    'README.md': '# Root\n', 'LICENSE': 'MIT\n',
    'a/SKILL.md': '---\nname: repo-audit\ndescription: Review a repository before release day.\nversion: 0.1.0\nlicense: MIT\ntags: [github]\n---\n# Repo Audit\n',
    'b/SKILL.md': '---\nname: release-notes\ndescription: Draft notes and audit the changelog.\nversion: 0.1.0\nlicense: MIT\ntags: [github]\n---\n# Release Notes\n'
  });
  const registry = await buildRegistry(root);
  assert.deepEqual(searchSkills(registry, 'github audit').map((s) => s.name), ['repo-audit', 'release-notes']);
  assert.deepEqual(searchSkills(registry, 'missing'), []);
});

#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildRegistry, initSkill, renderHtml, renderMarkdown, searchSkills, summarizeHealth } from './skillhub.js';

function usage() {
  return `SkillHub Lite

Usage:
  skillhub audit [path] [--format text|json|markdown] [--fail-on error|warning]
  skillhub doctor [path] [--json]
  skillhub list [path] [--json]
  skillhub search <keyword> [path] [--json]
  skillhub export [path] --out <dir>
  skillhub init <name> [path] [--dir skills]

Commands:
  audit   Validate SKILL.md metadata and report unsafe patterns.
  doctor  Print a registry health score and the highest-value fixes.
  init    Create a new skill directory with a valid SKILL.md template.
  list    Print discovered skills.
  search  Find skills by name, title, tag, or description.
  export  Write registry.json, catalog.md, and index.html.
`;
}

function parseArgs(argv) {
  const args = { _: [], json: false, format: 'text', failOn: 'error', out: 'dist', dir: 'skills' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') { args.json = true; args.format = 'json'; }
    else if (arg === '--format') args.format = argv[++i];
    else if (arg === '--fail-on') args.failOn = argv[++i];
    else if (arg === '--out') args.out = argv[++i];
    else if (arg === '--dir') args.dir = argv[++i];
    else if (arg === '--help' || arg === '-h') args.help = true;
    else args._.push(arg);
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0] || 'audit';
const target = command === 'search' ? (args._[2] || '.') : (args._[1] || '.');

if (args.help || command === 'help') {
  console.log(usage());
  process.exit(0);
}

if (command === 'init') {
  const name = args._[1];
  const root = args._[2] || '.';
  try {
    const created = await initSkill(root, name, { dir: args.dir });
    console.log(`Created ${created.file}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}

const registry = await buildRegistry(target);

if (command === 'doctor') {
  const health = summarizeHealth(registry);
  if (args.json) console.log(JSON.stringify(health, null, 2));
  else {
    console.log(`Health: ${health.score}/100 (${health.grade})`);
    console.log(`Skills: ${health.skills}, errors: ${health.errors}, warnings: ${health.warnings}`);
    if (health.nextFixes.length) {
      console.log('Next fixes:');
      for (const item of health.nextFixes) console.log(`- ${item.code} x${item.count}: ${item.fix}`);
    } else {
      console.log('No fixes needed.');
    }
  }
  if (health.errors > 0) process.exitCode = 1;
} else if (command === 'list') {
  if (args.json) console.log(JSON.stringify(registry.skills, null, 2));
  else for (const skill of registry.skills) console.log(`${skill.name || '(missing name)'}\t${skill.version || 'unversioned'}\t${skill.path}`);
} else if (command === 'search') {
  const results = searchSkills(registry, args._[1]);
  if (!args._[1]) { console.error('Usage: skillhub search <keyword> [path] [--json]'); process.exitCode = 2; }
  else if (args.json) console.log(JSON.stringify(results, null, 2));
  else if (!results.length) { console.log(`No skills match "${args._[1]}".`); process.exitCode = 1; }
  else for (const skill of results) console.log(`${skill.name || '(missing name)'}\t${skill.version || 'unversioned'}\t${skill.path}\t${skill.description}`);
} else if (command === 'export') {
  const out = path.resolve(args.out);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, 'registry.json'), `${JSON.stringify(registry, null, 2)}\n`);
  await writeFile(path.join(out, 'catalog.md'), renderMarkdown(registry));
  await writeFile(path.join(out, 'index.html'), renderHtml(registry));
  console.log(`Exported ${registry.summary.skills} skills to ${out}`);
} else if (command === 'audit') {
  if (args.format === 'json') {
    console.log(JSON.stringify(registry, null, 2));
  } else if (args.format === 'markdown') {
    console.log(renderMarkdown(registry));
  } else {
    console.log(`Skills: ${registry.summary.skills}, errors: ${registry.summary.errors}, warnings: ${registry.summary.warnings}`);
    for (const issue of registry.issues) console.log(`${issue.level.toUpperCase()} ${issue.code} (${issue.skill}): ${issue.message}`);
  }
  const shouldFail = args.failOn === 'warning'
    ? registry.summary.errors + registry.summary.warnings > 0
    : registry.summary.errors > 0;
  if (shouldFail) process.exitCode = 1;
} else {
  console.error(`Unknown command: ${command}`);
  console.error(usage());
  process.exitCode = 2;
}

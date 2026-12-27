// The Claude directory bundle connects only to the hosted OAuth server. Every
// tool its skills name must be one that server lists, or the client refuses
// the call (403 hosted_tool_not_allowed) and the skill dead-ends.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const skillsDir = new URL('../directory/skills/', import.meta.url);
const { default: handler } = await import('../../pincushion-landing/api/mcp.js');
const hosted = new Set(handler._test.HOSTED_TOOL_LIST.map((t) => t.name));

const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => ({ name: d.name, text: readFileSync(new URL(`${d.name}/SKILL.md`, skillsDir), 'utf8') }));

// Tool names are snake_case identifiers; arguments are camelCase.
const toolNames = (text) => [...text.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g)].map((m) => m[1]);

test('the hosted tool list loads', () => {
  assert.ok(hosted.size >= 20, `only ${hosted.size} hosted tools`);
});

test('every tool a directory skill names exists on the hosted server', () => {
  let seen = 0;
  for (const { name, text } of skills) {
    for (const tool of toolNames(text)) {
      seen += 1;
      assert.ok(hosted.has(tool), `skills/${name} names ${tool}, which the hosted server does not offer`);
    }
  }
  assert.ok(seen > 0, 'no tool names found in the directory skills');
});

test('no directory skill names a local-only resolve tool', () => {
  for (const { name, text } of skills) {
    for (const tool of ['fix_and_resolve', 'resolve_annotation', 'implement_approved_pins']) {
      assert.ok(!text.includes(tool), `skills/${name} names ${tool}`);
    }
  }
});

test('with no pins, pins and setup offer a first crit instead of stopping', () => {
  for (const name of ['pins', 'setup']) {
    const text = skills.find((s) => s.name === name)?.text;
    assert.ok(text, `skills/${name} is missing`);
    for (const tool of ['get_project_context', 'start_first_crit', 'get_first_crit_status', 'list_setup_pins']) {
      assert.ok(text.includes(`\`${tool}\``), `skills/${name} does not use ${tool}`);
    }
    assert.ok(!/no pins, say so and stop/i.test(text), `skills/${name} stops when there are no pins`);
  }
});

test('the README lists every directory skill', () => {
  const readme = readFileSync(new URL('../directory/README.md', import.meta.url), 'utf8');
  for (const { name } of skills) assert.ok(readme.includes(`| \`${name}\` |`), `README does not list ${name}`);
});

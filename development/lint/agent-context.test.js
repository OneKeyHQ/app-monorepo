const fs = require('fs');
const os = require('os');
const path = require('path');

const { auditAgentContext } = require('./agent-context');

function createConfig(overrides = {}) {
  return {
    schemaVersion: 1,
    skillsDirectory: '.skillshare/skills',
    projectInstructionFiles: ['CLAUDE.md', 'AGENTS.md'],
    budgets: {
      maxDiscoverableSkills: 4,
      maxExplicitDescriptionCharactersPerSkill: 100,
      maxImplicitDescriptionCharacters: 100,
      maxImplicitDescriptionCharactersPerSkill: 50,
      maxImplicitSkills: 2,
      maxProjectInstructionBytes: 100,
      maxSkillBodyLines: 10,
      maxTotalDescriptionCharacters: 200,
      ...overrides,
    },
  };
}

function writeSkill(
  rootDir,
  name,
  {
    body = '# Skill\n\nUse this workflow.',
    description = 'Focused test skill.',
    explicit = false,
    fileName = 'SKILL.md',
    frontmatter = [],
    modelExplicit = false,
    policySource,
  } = {},
) {
  const skillDirectory = path.join(rootDir, '.skillshare/skills', name);
  fs.mkdirSync(skillDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(skillDirectory, fileName),
    [
      '---',
      `name: ${name}`,
      `description: ${description}`,
      ...frontmatter,
      ...(modelExplicit ? [`disable-model-invocation: ${modelExplicit}`] : []),
      '---',
      '',
      body,
      '',
    ].join('\n'),
  );
  const resolvedPolicySource =
    policySource ??
    (explicit ? 'policy:\n  allow_implicit_invocation: false\n' : null);
  if (resolvedPolicySource) {
    const agentsDirectory = path.join(skillDirectory, 'agents');
    fs.mkdirSync(agentsDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(agentsDirectory, 'openai.yaml'),
      resolvedPolicySource,
    );
  }
  return skillDirectory;
}

describe('agent context lint', () => {
  let rootDir;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-context-lint-'));
    fs.mkdirSync(path.join(rootDir, '.skillshare/skills'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(rootDir, 'CLAUDE.md'), '# Instructions\n');
  });

  afterEach(() => {
    fs.rmSync(rootDir, { force: true, recursive: true });
  });

  it('accepts implicit and cross-agent explicit skills within budget', () => {
    writeSkill(rootDir, 'implicit-skill');
    writeSkill(rootDir, 'explicit-skill', {
      explicit: true,
      modelExplicit: true,
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toEqual([]);
    expect(result.stats).toEqual(
      expect.objectContaining({
        discoverableSkills: 2,
        explicitSkills: 1,
        implicitSkills: 1,
      }),
    );
  });

  it('rejects startup catalog and project-instruction budget regressions', () => {
    writeSkill(rootDir, 'first-skill', { description: 'abcde' });
    writeSkill(rootDir, 'second-skill', { description: 'fghij' });
    fs.writeFileSync(path.join(rootDir, 'CLAUDE.md'), 'too large');

    const result = auditAgentContext({
      config: createConfig({
        maxImplicitDescriptionCharacters: 9,
        maxImplicitSkills: 1,
        maxProjectInstructionBytes: 4,
      }),
      rootDir,
    });

    expect(result.errors).toEqual(
      expect.arrayContaining([
        'Implicit skills: 2 exceeds budget 1',
        'Implicit description characters: 10 exceeds budget 9',
        'CLAUDE.md bytes: 9 exceeds budget 4',
      ]),
    );
  });

  it('rejects missing, unknown, and invalid budget settings', () => {
    const config = createConfig({
      maxImplicitDescriptionCharacters: Number.POSITIVE_INFINITY,
      maxProjectInstructionBytes: -1,
      maxSkillBodyLines: '10',
      maxTotalDescriptionCharacter: 200,
    });
    delete config.budgets.maxTotalDescriptionCharacters;

    const result = auditAgentContext({ config, rootDir });

    expect(result.errors).toEqual([
      'Agent context config: budget maxImplicitDescriptionCharacters must be a finite non-negative number',
      'Agent context config: budget maxProjectInstructionBytes must be a finite non-negative number',
      'Agent context config: budget maxSkillBodyLines must be a finite non-negative number',
      'Agent context config: missing required budget: maxTotalDescriptionCharacters',
      'Agent context config: unsupported budget: maxTotalDescriptionCharacter',
    ]);
    expect(result.stats.discoverableSkills).toBe(0);
  });

  it.each([
    '>+',
    '>-',
    '|+',
    '|-',
    '>2',
    '>2+',
    '>2-',
    '>+2',
    '>-2',
    '|2',
    '|2+',
    '|2-',
    '|+2',
    '|-2',
    '> # catalog note',
    '>2- # catalog note',
  ])(
    'rejects oversized descriptions using the %s block scalar',
    (blockStyle) => {
      writeSkill(rootDir, 'oversized-description', {
        description: `${blockStyle}\n  ${'x'.repeat(120)}`,
      });

      const result = auditAgentContext({
        config: createConfig({
          maxImplicitDescriptionCharacters: 10,
          maxImplicitDescriptionCharactersPerSkill: 10,
          maxTotalDescriptionCharacters: 10,
        }),
        rootDir,
      });

      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^\.skillshare\/skills\/oversized-description\/SKILL\.md implicit description characters: 12[01] exceeds budget 10$/,
          ),
          expect.stringMatching(
            /^Implicit description characters: 12[01] exceeds budget 10$/,
          ),
          expect.stringMatching(
            /^Total description characters: 12[01] exceeds budget 10$/,
          ),
        ]),
      );
    },
  );

  it('preserves content indentation beyond an explicit block indicator', () => {
    writeSkill(rootDir, 'indented-description', {
      description: `>2-\n    ${'x'.repeat(20)}`,
    });

    const result = auditAgentContext({
      config: createConfig({
        maxImplicitDescriptionCharacters: 21,
        maxImplicitDescriptionCharactersPerSkill: 21,
        maxTotalDescriptionCharacters: 21,
      }),
      rootDir,
    });

    expect(result.errors).toEqual(
      expect.arrayContaining([
        '.skillshare/skills/indented-description/SKILL.md implicit description characters: 22 exceeds budget 21',
        'Implicit description characters: 22 exceeds budget 21',
        'Total description characters: 22 exceeds budget 21',
      ]),
    );
  });

  it('budgets equivalent project instruction files independently', () => {
    writeSkill(rootDir, 'focused-skill');
    fs.writeFileSync(path.join(rootDir, 'CLAUDE.md'), '1234567890');
    fs.writeFileSync(path.join(rootDir, 'AGENTS.md'), '1234567890');

    const result = auditAgentContext({
      config: createConfig({ maxProjectInstructionBytes: 10 }),
      rootDir,
    });

    expect(result.errors).toEqual([]);
    expect(result.stats.projectInstructionBytes).toBe(10);
  });

  it('counts multiline frontmatter against the skill line budget', () => {
    const skillDirectory = writeSkill(rootDir, 'frontmatter-heavy-skill', {
      body: '# Skill',
      frontmatter: [
        'metadata: |',
        ...Array.from({ length: 10 }, (_, index) => `  line ${index}`),
      ],
    });
    const skillFile = path.join(skillDirectory, 'SKILL.md');
    const sourceLines = fs
      .readFileSync(skillFile, 'utf8')
      .split(/\r?\n/).length;

    const result = auditAgentContext({
      config: createConfig({ maxSkillBodyLines: 10 }),
      rootDir,
    });

    expect(result.errors).toContain(
      `.skillshare/skills/frontmatter-heavy-skill/SKILL.md body lines: ${sourceLines} exceeds budget 10`,
    );
  });

  it.each(['true', 'True', 'TRUE'])(
    'requires Codex explicit policy for Claude explicit skills using %s',
    (modelExplicit) => {
      writeSkill(rootDir, 'operation-skill', { modelExplicit });

      const result = auditAgentContext({
        config: createConfig(),
        rootDir,
      });

      expect(result.errors).toContain(
        '.skillshare/skills/operation-skill/SKILL.md: disable-model-invocation requires agents/openai.yaml policy.allow_implicit_invocation: false',
      );
    },
  );

  it.each(['"true"', '"false"'])(
    'rejects non-boolean disable-model-invocation values using %s',
    (modelExplicit) => {
      writeSkill(rootDir, 'invalid-model-policy-skill', { modelExplicit });

      const result = auditAgentContext({
        config: createConfig(),
        rootDir,
      });

      expect(result.errors).toContain(
        '.skillshare/skills/invalid-model-policy-skill/SKILL.md: disable-model-invocation must be true or false',
      );
    },
  );

  it('reads only the nested invocation policy and accepts inline comments', () => {
    writeSkill(rootDir, 'implicit-skill', {
      policySource: 'metadata:\n  allow_implicit_invocation: false\n',
    });
    writeSkill(rootDir, 'explicit-skill', {
      modelExplicit: true,
      policySource:
        'policy:\n  allow_implicit_invocation: false # explicit skill\n',
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toEqual([]);
    expect(result.stats).toEqual(
      expect.objectContaining({
        explicitSkills: 1,
        implicitSkills: 1,
      }),
    );
  });

  it('rejects non-boolean nested invocation policies', () => {
    writeSkill(rootDir, 'invalid-policy-skill', {
      policySource: 'policy:\n  allow_implicit_invocation: "false"\n',
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toContain(
      '.skillshare/skills/invalid-policy-skill/agents/openai.yaml: allow_implicit_invocation must be true or false',
    );
  });

  it('rejects incorrect filenames, oversized bodies, and broken links', () => {
    writeSkill(rootDir, 'broken-skill', {
      body: `${Array.from({ length: 11 }, () => 'line').join('\n')}\n[Missing](references/missing.md)`,
      fileName: 'skill.md',
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toEqual(
      expect.arrayContaining([
        '.skillshare/skills/broken-skill: rename skill.md to SKILL.md',
        '.skillshare/skills/broken-skill/skill.md body lines: 18 exceeds budget 10',
        '.skillshare/skills/broken-skill/skill.md: missing relative link: references/missing.md',
      ]),
    );
  });

  it('rejects broken reference-style links', () => {
    writeSkill(rootDir, 'broken-reference-skill', {
      body: '[Guide][guide]\n\n[guide]: references/missing.md',
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toContain(
      '.skillshare/skills/broken-reference-skill/SKILL.md: missing relative link: references/missing.md',
    );
  });

  it('validates heading anchors across files and ignores inline or fenced link examples', () => {
    const skillDir = writeSkill(rootDir, 'anchor-skill', {
      body: [
        '# Skill',
        '',
        '## Setup',
        '## Setup',
        '',
        '- [Good local](#setup-1)',
        '- [Good ref](references/guide.md#step-1-build-check)',
        '- [Missing local](#does-not-exist)',
        '- [Missing ref](references/guide.md#wrong-heading)',
        '- Format: `• [#number title](url)`',
        '',
        '```markdown',
        '[Ignored fenced link](references/does-not-exist.md#nope)',
        '```',
      ].join('\n'),
    });
    fs.mkdirSync(path.join(skillDir, 'references'), { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, 'references', 'guide.md'),
      '# Guide\n\n## Step 1: Build (check)\n',
    );

    const result = auditAgentContext({
      config: createConfig({ maxSkillBodyLines: 50 }),
      rootDir,
    });

    expect(result.errors).toEqual([
      '.skillshare/skills/anchor-skill/SKILL.md: missing heading anchor: #does-not-exist',
      '.skillshare/skills/anchor-skill/SKILL.md: missing heading anchor: references/guide.md#wrong-heading',
    ]);
  });

  it('rejects relative links that escape the repository root', () => {
    writeSkill(rootDir, 'escaping-link-skill', {
      body: '[Escape](../../../../outside.md)',
    });

    const result = auditAgentContext({
      config: createConfig(),
      rootDir,
    });

    expect(result.errors).toContain(
      '.skillshare/skills/escaping-link-skill/SKILL.md: relative link escapes repository root: ../../../../outside.md',
    );
  });

  it('validates links across project instructions, cursor rules, and claude commands without double-reporting symlinks', () => {
    fs.writeFileSync(
      path.join(rootDir, 'CLAUDE.md'),
      '# Instructions\n\nSee [Missing](missing.md).\n',
    );
    fs.symlinkSync('CLAUDE.md', path.join(rootDir, 'AGENTS.md'));

    fs.mkdirSync(path.join(rootDir, 'apps/cli'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, 'apps/cli/AGENTS.md'),
      '# CLI\n\nSee [Broken](nope.md).\n',
    );

    fs.mkdirSync(path.join(rootDir, '.cursor/rules'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, '.cursor/rules/sample.mdc'),
      '---\ndescription: Sample\n---\n\nSee [Bad Anchor](../../CLAUDE.md#no-such-section).\n',
    );

    fs.mkdirSync(path.join(rootDir, '.claude/commands'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, '.claude/commands/sample.md'),
      '# Command\n\nFormat: `• [#123 title](url)`\nSee [Missing](missing-cmd.md).\n',
    );

    const result = auditAgentContext({
      config: createConfig({ maxProjectInstructionBytes: 500 }),
      rootDir,
    });

    expect(result.errors).toEqual([
      'CLAUDE.md: missing relative link: missing.md',
      'apps/cli/AGENTS.md: missing relative link: nope.md',
      '.cursor/rules/sample.mdc: missing heading anchor: ../../CLAUDE.md#no-such-section',
      '.claude/commands/sample.md: missing relative link: missing-cmd.md',
    ]);
  });

  it('validates explicit repository file paths in inline code while skipping placeholders and build outputs', () => {
    fs.mkdirSync(path.join(rootDir, 'packages/kit/src'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, 'packages/kit/src/existing.ts'),
      'export {};\n',
    );

    writeSkill(rootDir, 'repo-paths-skill', {
      body: [
        '# Paths',
        '',
        '- Valid: `packages/kit/src/existing.ts`',
        '- Missing: `packages/kit/src/missing.ts`',
        '- Ellipsis: `packages/kit/.../File.ts`',
        '- Template: `packages/kit/src/{category}/Item.tsx`',
        '- Build output: `apps/desktop/dist/index.js`',
        '- Example directory: `packages/core/src/chains/mychain/`',
      ].join('\n'),
    });

    const result = auditAgentContext({
      config: createConfig({ maxSkillBodyLines: 50 }),
      rootDir,
    });

    expect(result.errors).toEqual([
      '.skillshare/skills/repo-paths-skill/SKILL.md: missing referenced repo path: packages/kit/src/missing.ts',
    ]);
  });

  it('validates colon-namespaced yarn scripts against root package.json', () => {
    fs.writeFileSync(
      path.join(rootDir, 'package.json'),
      JSON.stringify({
        scripts: {
          'agent:check': 'node check.js',
          'app:web': 'webpack',
        },
      }),
    );

    writeSkill(rootDir, 'scripts-skill', {
      body: [
        '# Scripts',
        '',
        '- Valid inline: `yarn app:web` and `yarn agent:check --profile commit`',
        '- Wildcard: `yarn i18n:*`',
        '- Workspace: `yarn --cwd apps/cli app:other`',
        '- Invalid inline: `yarn app:nonexistent`',
        '',
        '```bash',
        '# yarn agent:commented-out',
        'yarn agent:typo --flag',
        '```',
      ].join('\n'),
    });

    const result = auditAgentContext({
      config: createConfig({ maxSkillBodyLines: 50 }),
      rootDir,
    });

    expect(result.errors).toEqual([
      '.skillshare/skills/scripts-skill/SKILL.md: unknown package.json script: yarn app:nonexistent',
      '.skillshare/skills/scripts-skill/SKILL.md: unknown package.json script: yarn agent:typo',
    ]);
  });

  it('enforces git safety redlines while allowing explicit negative examples and scratch repos', () => {
    writeSkill(rootDir, 'safe-examples-skill', {
      body: [
        '# Safe examples',
        '',
        'Never use `git add -A` or `git add .` when staging.',
        'Do not bypass hooks with',
        '`--no-verify` in commits.',
        '',
        '```bash',
        '# ✅ Correct',
        'git add -- path/to/file.ts',
        '',
        '# ❌ NEVER do this',
        'git add -A',
        'git add .',
        'git commit --no-verify -m "bad"',
        '```',
        '',
        '```bash',
        'REPO=$(mktemp -d); (cd "$REPO" && git init -q && git add -A && git commit -qm base)',
        '```',
      ].join('\n'),
    });

    writeSkill(rootDir, 'unsafe-skill', {
      body: [
        '# Unsafe workflow',
        '',
        'Run `git add .` to automatically stage all changes.',
        '',
        '```bash',
        'git add --all',
        'git commit --no-verify -m "wip"',
        '```',
      ].join('\n'),
    });

    const result = auditAgentContext({
      config: createConfig({ maxSkillBodyLines: 50 }),
      rootDir,
    });

    expect(result.errors).toEqual([
      '.skillshare/skills/unsafe-skill/SKILL.md: forbidden git safety pattern: git add --all',
      '.skillshare/skills/unsafe-skill/SKILL.md: forbidden git safety pattern: --no-verify',
      '.skillshare/skills/unsafe-skill/SKILL.md: forbidden git safety pattern: git add .',
      '.skillshare/skills/unsafe-skill/SKILL.md: forbidden git safety pattern: automatically stage all',
    ]);
  });
});

const fs = require('fs');
const path = require('path');

const MarkdownIt = require('markdown-it');
const { parseDocument } = require('yaml');

const markdown = new MarkdownIt();

const ALLOWED_CONFIG_KEYS = new Set([
  'budgets',
  'projectInstructionFiles',
  'schemaVersion',
  'skillsDirectory',
]);

const ALLOWED_FRONTMATTER_KEYS = new Set([
  'allowed-tools',
  'argument-hint',
  'description',
  'disable-model-invocation',
  'license',
  'metadata',
  'name',
]);

const ALLOWED_SKILL_ENTRIES = new Set([
  'SKILL.md',
  'agents',
  'assets',
  'evals',
  'references',
  'scripts',
  'templates',
]);

const REQUIRED_BUDGET_KEYS = new Set([
  'maxDiscoverableSkills',
  'maxExplicitDescriptionCharactersPerSkill',
  'maxImplicitDescriptionCharacters',
  'maxImplicitDescriptionCharactersPerSkill',
  'maxImplicitSkills',
  'maxProjectInstructionBytes',
  'maxSkillBodyLines',
  'maxTotalDescriptionCharacters',
]);

function relative(rootDir, filePath) {
  const relativePath = path.relative(rootDir, filePath);
  return relativePath ? relativePath.split(path.sep).join('/') : '.';
}

function isMapping(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateConfig(config, errors) {
  let valid = true;
  if (!isMapping(config)) {
    errors.push('Agent context config must be an object');
    return false;
  }

  for (const key of Object.keys(config)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
      errors.push(`Agent context config: unsupported field: ${key}`);
      valid = false;
    }
  }

  if (config.schemaVersion !== 1) {
    errors.push(
      `Unsupported agent-context config schema: ${config.schemaVersion}`,
    );
    valid = false;
  }
  if (
    typeof config.skillsDirectory !== 'string' ||
    !config.skillsDirectory.trim()
  ) {
    errors.push(
      'Agent context config: skillsDirectory must be a non-empty string',
    );
    valid = false;
  }
  if (
    !Array.isArray(config.projectInstructionFiles) ||
    !config.projectInstructionFiles.every(
      (filePath) => typeof filePath === 'string' && filePath.trim(),
    )
  ) {
    errors.push(
      'Agent context config: projectInstructionFiles must contain only non-empty strings',
    );
    valid = false;
  }

  if (!isMapping(config.budgets)) {
    errors.push('Agent context config: budgets must be an object');
    return false;
  }

  for (const key of REQUIRED_BUDGET_KEYS) {
    if (!Object.hasOwn(config.budgets, key)) {
      errors.push(`Agent context config: missing required budget: ${key}`);
      valid = false;
    } else {
      const value = config.budgets[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        errors.push(
          `Agent context config: budget ${key} must be a finite non-negative number`,
        );
        valid = false;
      }
    }
  }
  for (const key of Object.keys(config.budgets)) {
    if (!REQUIRED_BUDGET_KEYS.has(key)) {
      errors.push(`Agent context config: unsupported budget: ${key}`);
      valid = false;
    }
  }

  return valid;
}

function parseYamlMapping(source, displayPath, errors) {
  const document = parseDocument(source, {
    prettyErrors: false,
    uniqueKeys: true,
  });
  if (document.errors.length > 0) {
    for (const error of document.errors) {
      errors.push(`${displayPath}: invalid YAML: ${error.message}`);
    }
    return null;
  }

  const value = document.toJS();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${displayPath}: YAML root must be a mapping`);
    return null;
  }
  return value;
}

function parseFrontmatter(source, filePath, errors) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    errors.push(`${filePath}: missing or malformed YAML frontmatter`);
    return { body: source, fields: {}, keys: new Set() };
  }

  const fields = parseYamlMapping(match[1], filePath, errors) ?? {};
  const keys = new Set(Object.keys(fields));

  for (const key of keys) {
    if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
      errors.push(`${filePath}: unsupported frontmatter key: ${key}`);
    }
  }

  return {
    body: source.slice(match[0].length),
    fields,
    keys,
  };
}

function readInvocationPolicy(policyPath, displayPath, errors) {
  if (!fs.existsSync(policyPath)) return true;

  const source = fs.readFileSync(policyPath, 'utf8');
  const config = parseYamlMapping(source, displayPath, errors);
  if (!config) return true;

  const policy = config.policy;
  if (policy === undefined) return true;
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    errors.push(`${displayPath}: policy must be a mapping`);
    return true;
  }

  const value = policy.allow_implicit_invocation;
  if (value === undefined) return true;
  if (typeof value !== 'boolean') {
    errors.push(
      `${displayPath}: allow_implicit_invocation must be true or false`,
    );
    return true;
  }
  return value;
}

const KNOWN_REPO_FILE_EXTENSIONS =
  /\.(?:[cm]?[jt]sx?|json|ya?ml|mdc?|sh|gradle|properties|rb|swift|kt|java|plist|xml|css|scss|html|txt)$/i;

const REPO_FILE_PATH_PATTERN =
  /(?:^|[\s("'])((?:packages|apps|development|\.skillshare|\.claude|\.cursor)\/[A-Za-z0-9._/@-]+)/g;

const IGNORED_REPO_PATH_SEGMENTS =
  /(?:^|\/)(?:node_modules|dist|build|out-dir-bundle)(?:\/|$)/;

const YARN_SCOPED_SCRIPT_PATTERN =
  /\byarn\s+(?:run\s+)?([a-z0-9_-]+:[a-z0-9_:*<>{}$-]+)/gi;

const SAFETY_GIT_ADD_ALL_PATTERN =
  /\bgit\s+add\s+(?:\.|-A|--all)(?=\s|`|$|['".,;)])/;

const SAFETY_NO_VERIFY_PATTERN = /\B--no-verify\b/;

const SAFETY_AUTO_STAGE_PATTERN = /automatically stage all/i;

const NEGATIVE_CONTEXT_PATTERN =
  /(?:❌|✗|\b(?:never|do not|don't|forbid|forbidden|avoid|must not|prohibit|banned|not allow)\b)/i;

const NEGATIVE_COMMENT_PATTERN =
  /(?:❌|✗|\b(?:never|don't|do not|bad|wrong|avoid|forbidden)\b)/i;

const POSITIVE_COMMENT_PATTERN = /(?:✅|✓|\b(?:correct|good|instead|right)\b)/i;

function stripFrontmatter(source) {
  const match = source.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  return match ? source.slice(match[0].length) : source;
}

function collectMarkdownFiles(directory, extensions = ['.md']) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  for (const entry of fs
    .readdirSync(directory, { withFileTypes: true })
    .toSorted((left, right) => left.name.localeCompare(right.name))) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectMarkdownFiles(entryPath, extensions));
    } else if (
      entry.isFile() &&
      extensions.some((extension) => entry.name.endsWith(extension))
    ) {
      files.push(entryPath);
    }
  }
  return files;
}

const MARKDOWN_LINK_ATTRS = { link_open: 'href', image: 'src' };
// cspell:words softbreak
const HEADING_TEXT = {
  text: (token) => token.content,
  code_inline: (token) => token.content,
  softbreak: () => ' ',
};

function indexMarkdown(source) {
  const index = {
    links: [],
    paths: [],
    scripts: [],
    blocks: [],
    prose: [],
    slugs: new Set(),
  };
  const slugCounts = new Map();
  function visit(tokens) {
    for (const [position, token] of tokens.entries()) {
      const { type, content, children } = token;
      const linkAttribute = MARKDOWN_LINK_ATTRS[type];
      if (linkAttribute) index.links.push(token.attrGet(linkAttribute));
      if (type === 'heading_open') {
        const title = tokens[position + 1]?.children ?? [];
        const slug = title
          .map((child) => HEADING_TEXT[child.type]?.(child) ?? '')
          .join('')
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, '')
          .replace(/\s/g, '-');
        const count = slugCounts.get(slug) ?? 0;
        slugCounts.set(slug, count + 1);
        index.slugs.add(count ? `${slug}-${count}` : slug);
      }
      if (type === 'code_inline') index.paths.push(content);
      const isBlock = type === 'fence' || type === 'code_block';
      if (isBlock || type === 'code_inline') {
        const lines = content.split(/\r?\n/);
        index.scripts.push(...lines);
        if (isBlock) index.blocks.push(lines);
      }
      if (type === 'inline') index.prose.push(content.split(/\r?\n/));
      if (children) visit(children);
    }
  }
  visit(markdown.parse(stripFrontmatter(source), {}));
  return index;
}

function getMarkdownIndex(realPath, documentCache) {
  if (!documentCache.has(realPath)) {
    documentCache.set(
      realPath,
      indexMarkdown(fs.readFileSync(realPath, 'utf8')),
    );
  }
  return documentCache.get(realPath);
}

function validateMarkdownLink({
  filePath,
  documentCache,
  linkTarget,
  report,
  rootDir,
}) {
  if (!linkTarget || /^(?:data:|https?:|mailto:|skill:|\/)/i.test(linkTarget)) {
    return;
  }

  const hashIndex = linkTarget.indexOf('#');
  const rawTarget =
    hashIndex === -1 ? linkTarget : linkTarget.slice(0, hashIndex);
  const rawAnchor = hashIndex === -1 ? '' : linkTarget.slice(hashIndex + 1);
  const targetWithoutQuery = rawTarget.split('?')[0];

  if (
    targetWithoutQuery.includes('<') ||
    targetWithoutQuery.includes('*') ||
    targetWithoutQuery.includes('{')
  ) {
    return;
  }

  let decodedTarget = '';
  if (targetWithoutQuery) {
    try {
      decodedTarget = decodeURIComponent(targetWithoutQuery);
    } catch {
      report(`invalid link: ${targetWithoutQuery}`);
      return;
    }
  }

  const resolvedTarget = decodedTarget
    ? path.resolve(path.dirname(filePath), decodedTarget)
    : filePath;
  const relativeFromRoot = path.relative(rootDir, resolvedTarget);
  if (relativeFromRoot.startsWith('..') || path.isAbsolute(relativeFromRoot)) {
    report(`relative link escapes repository root: ${linkTarget}`);
    return;
  }

  const targetExists = fs.existsSync(resolvedTarget);
  if (decodedTarget && !targetExists) {
    report(`missing relative link: ${targetWithoutQuery}`);
    return;
  }

  if (
    rawAnchor &&
    targetExists &&
    fs.statSync(resolvedTarget).isFile() &&
    /\.(?:md|mdc)$/i.test(resolvedTarget)
  ) {
    let decodedAnchor;
    try {
      decodedAnchor = decodeURIComponent(rawAnchor);
    } catch {
      report(`invalid link anchor: ${linkTarget}`);
      return;
    }

    const { slugs } = getMarkdownIndex(
      fs.realpathSync(resolvedTarget),
      documentCache,
    );
    if (!slugs.has(decodedAnchor.toLowerCase())) {
      report(`missing heading anchor: ${linkTarget}`);
    }
  }
}

function validateRepoFilePaths(paths, rootDir, report) {
  for (const code of paths) {
    for (const match of code.matchAll(REPO_FILE_PATH_PATTERN)) {
      const candidate = match[1].replace(/[.,;:')]+$/, '');
      const nextChar = code[match.index + match[0].length] ?? '';
      const shouldCheck =
        !/[*<{[$]/.test(nextChar) &&
        KNOWN_REPO_FILE_EXTENSIONS.test(candidate) &&
        !candidate.includes('...') &&
        !IGNORED_REPO_PATH_SEGMENTS.test(candidate);
      if (shouldCheck && !fs.existsSync(path.join(rootDir, candidate))) {
        report(`missing referenced repo path: ${candidate}`);
      }
    }
  }
}

function loadPackageScripts(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(packageJsonPath)) return null;

  try {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    if (!isMapping(pkg) || !isMapping(pkg.scripts)) return new Set();
    return new Set(Object.keys(pkg.scripts));
  } catch {
    return null;
  }
}

function validatePackageScripts(lines, packageScripts, report) {
  if (!packageScripts) return;
  const checkedLines = lines.filter(
    (line) => !/^\s*#|\byarn\s+(?:--cwd|workspace)\b/.test(line),
  );
  for (const line of checkedLines) {
    for (const match of line.matchAll(YARN_SCOPED_SCRIPT_PATTERN)) {
      const scriptName = match[1].replace(/[.,;:')]+$/, '');
      if (!/[*<>{}$]|:$/.test(scriptName) && !packageScripts.has(scriptName)) {
        report(`unknown package.json script: yarn ${scriptName}`);
      }
    }
  }
}

const REQUIRED_GIT_SAFETY_PATTERNS = [
  SAFETY_NO_VERIFY_PATTERN,
  SAFETY_AUTO_STAGE_PATTERN,
];
const ALL_GIT_SAFETY_PATTERNS = [
  SAFETY_GIT_ADD_ALL_PATTERN,
  ...REQUIRED_GIT_SAFETY_PATTERNS,
];

function validateSafetyLine(line, patterns, report) {
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) report(`forbidden git safety pattern: ${match[0]}`);
  }
}

function validateSafetyRedlines({ blocks, prose }, report) {
  for (const lines of blocks) {
    const content = lines.join('\n');
    const isScratchRepo =
      /\bmktemp\b/.test(content) && /\bgit\s+init\b/.test(content);
    const patterns = isScratchRepo
      ? REQUIRED_GIT_SAFETY_PATTERNS
      : [...REQUIRED_GIT_SAFETY_PATTERNS, SAFETY_GIT_ADD_ALL_PATTERN];
    let inNegativeExample = false;

    for (const line of lines) {
      if (!line.trim()) {
        inNegativeExample = false;
      } else if (/^\s*#/.test(line)) {
        if (NEGATIVE_COMMENT_PATTERN.test(line)) inNegativeExample = true;
        else if (POSITIVE_COMMENT_PATTERN.test(line)) inNegativeExample = false;
      } else if (!inNegativeExample) {
        validateSafetyLine(line, patterns, report);
      }
    }
  }

  for (const lines of prose) {
    for (const [index, line] of lines.entries()) {
      const previousLine = lines[index - 1] ?? '';
      const wrappedFromNegativeLine =
        !/[.!?。！？]\s*$/.test(previousLine) &&
        NEGATIVE_CONTEXT_PATTERN.test(previousLine);
      if (!NEGATIVE_CONTEXT_PATTERN.test(line) && !wrappedFromNegativeLine) {
        validateSafetyLine(line, ALL_GIT_SAFETY_PATTERNS, report);
      }
    }
  }
}

function validateMarkdownDocument(
  filePath,
  { errors, documentCache, packageScripts, rootDir, validatedRealPaths },
) {
  const realPath = fs.realpathSync(filePath);
  if (validatedRealPaths.has(realPath)) return;
  validatedRealPaths.add(realPath);

  const index = getMarkdownIndex(realPath, documentCache);
  const displayPath = relative(rootDir, filePath);
  const report = (message) => errors.push(`${displayPath}: ${message}`);
  for (const linkTarget of index.links) {
    validateMarkdownLink({
      filePath,
      documentCache,
      linkTarget,
      report,
      rootDir,
    });
  }
  validateRepoFilePaths(index.paths, rootDir, report);
  validatePackageScripts(index.scripts, packageScripts, report);
  validateSafetyRedlines(index, report);
}

function collectAdditionalMarkdownDocs(config, rootDir) {
  const docs = [];
  for (const documentPath of config.projectInstructionFiles) {
    const absolutePath = path.resolve(rootDir, documentPath);
    if (fs.existsSync(absolutePath)) {
      docs.push(absolutePath);
    }
  }

  const cliAgentsPath = path.join(rootDir, 'apps/cli/AGENTS.md');
  if (fs.existsSync(cliAgentsPath)) {
    docs.push(cliAgentsPath);
  }

  docs.push(
    ...collectMarkdownFiles(path.join(rootDir, '.cursor/rules'), [
      '.mdc',
      '.md',
    ]),
  );
  docs.push(
    ...collectMarkdownFiles(path.join(rootDir, '.claude/commands'), ['.md']),
  );

  return docs;
}

function addBudgetError(errors, label, actual, maximum) {
  if (actual > maximum) {
    errors.push(`${label}: ${actual} exceeds budget ${maximum}`);
  }
}

function auditAgentContext({ config, rootDir }) {
  const errors = [];
  const stats = {
    discoverableSkills: 0,
    explicitSkills: 0,
    implicitDescriptionCharacters: 0,
    implicitSkills: 0,
    projectInstructionBytes: 0,
    totalDescriptionCharacters: 0,
  };

  if (!validateConfig(config, errors)) return { errors, stats };

  const skillsDirectory = path.resolve(rootDir, config.skillsDirectory);
  const budgets = config.budgets;
  if (!fs.existsSync(skillsDirectory)) {
    errors.push(`${config.skillsDirectory}: skills directory does not exist`);
    return { errors, stats };
  }

  const validationContext = {
    errors,
    documentCache: new Map(),
    packageScripts: loadPackageScripts(rootDir),
    rootDir,
    validatedRealPaths: new Set(),
  };

  const skillDirectories = fs
    .readdirSync(skillsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .toSorted((left, right) => left.name.localeCompare(right.name));

  for (const skillEntry of skillDirectories) {
    const skillDirectory = path.join(skillsDirectory, skillEntry.name);
    const entries = fs.readdirSync(skillDirectory);
    const caseInsensitiveSkillFile = entries.find(
      (entry) => entry.toLowerCase() === 'skill.md',
    );

    if (!caseInsensitiveSkillFile) {
      errors.push(
        `${relative(rootDir, skillDirectory)}: every skill directory must contain SKILL.md`,
      );
    } else {
      if (caseInsensitiveSkillFile !== 'SKILL.md') {
        errors.push(
          `${relative(rootDir, skillDirectory)}: rename ${caseInsensitiveSkillFile} to SKILL.md`,
        );
      }

      for (const entry of entries) {
        if (
          entry !== caseInsensitiveSkillFile &&
          !ALLOWED_SKILL_ENTRIES.has(entry)
        ) {
          errors.push(
            `${relative(rootDir, path.join(skillDirectory, entry))}: unsupported top-level skill entry`,
          );
        }
      }

      const skillFile = path.join(skillDirectory, caseInsensitiveSkillFile);
      const displaySkillFile = relative(rootDir, skillFile);
      const source = fs.readFileSync(skillFile, 'utf8');
      const { fields } = parseFrontmatter(source, displaySkillFile, errors);
      const name = fields.name;
      const description = fields.description;
      const disableModelInvocation = fields['disable-model-invocation'];

      stats.discoverableSkills += 1;

      if (typeof name !== 'string' || !/^[a-z0-9-]{1,64}$/.test(name)) {
        errors.push(
          `${displaySkillFile}: name must be 1-64 hyphen-case characters`,
        );
      } else if (name !== skillEntry.name) {
        errors.push(
          `${displaySkillFile}: name ${name} must match folder ${skillEntry.name}`,
        );
      }

      if (typeof description !== 'string' || !description.trim()) {
        errors.push(
          `${displaySkillFile}: description must be a non-empty string`,
        );
      }

      if (
        Object.hasOwn(fields, 'disable-model-invocation') &&
        typeof disableModelInvocation !== 'boolean'
      ) {
        errors.push(
          `${displaySkillFile}: disable-model-invocation must be true or false`,
        );
      }

      const policyPath = path.join(skillDirectory, 'agents', 'openai.yaml');
      const implicit = readInvocationPolicy(
        policyPath,
        relative(rootDir, policyPath),
        errors,
      );
      const descriptionLength =
        typeof description === 'string' ? description.length : 0;

      stats.totalDescriptionCharacters += descriptionLength;
      if (implicit) {
        stats.implicitSkills += 1;
        stats.implicitDescriptionCharacters += descriptionLength;
        addBudgetError(
          errors,
          `${displaySkillFile} implicit description characters`,
          descriptionLength,
          budgets.maxImplicitDescriptionCharactersPerSkill,
        );
      } else {
        stats.explicitSkills += 1;
        addBudgetError(
          errors,
          `${displaySkillFile} explicit description characters`,
          descriptionLength,
          budgets.maxExplicitDescriptionCharactersPerSkill,
        );
      }

      if (disableModelInvocation === true && implicit) {
        errors.push(
          `${displaySkillFile}: disable-model-invocation requires agents/openai.yaml policy.allow_implicit_invocation: false`,
        );
      }

      const bodyLines = source ? source.split(/\r?\n/).length : 0;
      addBudgetError(
        errors,
        `${displaySkillFile} body lines`,
        bodyLines,
        budgets.maxSkillBodyLines,
      );

      for (const markdownFile of collectMarkdownFiles(skillDirectory)) {
        validateMarkdownDocument(markdownFile, validationContext);
      }
    }
  }

  for (const documentPath of config.projectInstructionFiles) {
    const absolutePath = path.resolve(rootDir, documentPath);
    if (fs.existsSync(absolutePath)) {
      const bytes = fs.statSync(absolutePath).size;
      stats.projectInstructionBytes = Math.max(
        stats.projectInstructionBytes,
        bytes,
      );
      addBudgetError(
        errors,
        `${documentPath} bytes`,
        bytes,
        budgets.maxProjectInstructionBytes,
      );
    }
  }

  for (const documentPath of collectAdditionalMarkdownDocs(config, rootDir)) {
    validateMarkdownDocument(documentPath, validationContext);
  }

  addBudgetError(
    errors,
    'Discoverable skills',
    stats.discoverableSkills,
    budgets.maxDiscoverableSkills,
  );
  addBudgetError(
    errors,
    'Implicit skills',
    stats.implicitSkills,
    budgets.maxImplicitSkills,
  );
  addBudgetError(
    errors,
    'Total description characters',
    stats.totalDescriptionCharacters,
    budgets.maxTotalDescriptionCharacters,
  );
  addBudgetError(
    errors,
    'Implicit description characters',
    stats.implicitDescriptionCharacters,
    budgets.maxImplicitDescriptionCharacters,
  );
  return { errors, stats };
}

function loadConfig() {
  const configPath = path.join(__dirname, 'agent-context.config.json');
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function printStats(stats, budgets) {
  console.log(
    `[agent-context] skills: ${stats.discoverableSkills}/${budgets.maxDiscoverableSkills} discoverable, ` +
      `${stats.implicitSkills}/${budgets.maxImplicitSkills} implicit, ${stats.explicitSkills} explicit`,
  );
  console.log(
    `[agent-context] descriptions: ${stats.implicitDescriptionCharacters}/${budgets.maxImplicitDescriptionCharacters} implicit chars, ` +
      `${stats.totalDescriptionCharacters}/${budgets.maxTotalDescriptionCharacters} total chars`,
  );
  console.log(
    `[agent-context] largest project instruction: ${stats.projectInstructionBytes}/${budgets.maxProjectInstructionBytes} bytes`,
  );
}

function main() {
  const rootDir = path.resolve(__dirname, '../..');
  const config = loadConfig();
  const result = auditAgentContext({ config, rootDir });

  if (result.errors.length > 0) {
    console.error(
      `[agent-context] failed with ${result.errors.length} violation(s):\n- ${result.errors.join('\n- ')}`,
    );
    process.exitCode = 1;
    return;
  }

  printStats(result.stats, config.budgets);
  console.log('[agent-context] passed');
}

if (require.main === module) {
  main();
}

module.exports = {
  auditAgentContext,
};

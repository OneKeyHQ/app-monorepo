// What an agent reads of the components (/mcp). Storybook writes it, but gives up on a component whose file imports a package
// that only has separate entries for `import` and `require`, as every one of shadcn's does: this fills those in. It also names
// the kinds a component comes in, which Storybook knows only as VariantProps<…>.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { builtinResolvers, parse as parseDocs } from 'react-docgen';
import { babelParse, types as t, traverse } from 'storybook/internal/babel';

type IProp = {
  description?: string;
  required?: boolean;
  tsType?: { name: string; raw?: string };
  defaultValue?: { value: unknown };
};
type IDocs = {
  displayName?: string;
  description?: string;
  props?: Record<string, IProp>;
};
type IComponent = {
  name: string;
  path: string;
  import?: string;
  description?: string;
  error?: { message: string };
  reactDocgen?: IDocs;
};
export type IManifests = {
  components?: { components: Record<string, IComponent> };
};

const COMPONENTS = path.resolve(
  import.meta.dirname,
  '../../../../packages/components/src',
);

const nameOf = (key: unknown) => {
  if (t.isIdentifier(key as t.Node)) return (key as t.Identifier).name;
  return (key as t.StringLiteral).value;
};
const member = (object: t.Node | null | undefined, name: string) => {
  if (!t.isObjectExpression(object)) return undefined;
  const found = object.properties.find(
    (item) => t.isObjectProperty(item) && nameOf(item.key) === name,
  );
  return t.isObjectProperty(found) ? found.value : undefined;
};
const keysOf = (object: t.Node | undefined) =>
  t.isObjectExpression(object)
    ? object.properties
        .filter((item) => t.isObjectProperty(item))
        .map((item) => nameOf(item.key))
    : [];

// The kinds of each cva() in a file, by its name: { buttonVariants: { size: "'xs' | 'sm'" } }.
function kindsIn(code: string) {
  const kinds: Record<string, Record<string, string>> = {};
  traverse(babelParse(code), {
    VariableDeclarator({ node }) {
      const { id, init } = node;
      if (
        !t.isIdentifier(id) ||
        !t.isCallExpression(init) ||
        !t.isIdentifier(init.callee, { name: 'cva' })
      ) {
        return;
      }
      const variants = member(init.arguments[1], 'variants');
      kinds[id.name] = Object.fromEntries(
        keysOf(variants).map((name) => [
          name,
          keysOf(member(variants, name))
            .map((kind) => `'${kind}'`)
            .join(' | '),
        ]),
      );
    },
  });
  return kinds;
}

// Where the story says its component comes from.
const fileOf = ({ name, import: lines = '' }: IComponent) => {
  const from = [
    ...lines.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*"@onekeyhq\/components\/src\/([^"]+)"/g,
    ),
  ].find(([, names]) => names.split(/[\s,]+/).includes(name));
  return from && path.join(COMPONENTS, `${from[2]}.tsx`);
};

const saidOver = (story: string) =>
  /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*const meta\b/
    .exec(readFileSync(story, 'utf8'))?.[1]
    .replace(/^\s*\*\s?/gm, '')
    .trim();

// One that only passes its own on has nothing to say, which the parser takes for a mistake.
function docsIn(code: string, filename: string) {
  try {
    return parseDocs(code, {
      filename,
      importer: () => null,
      resolver: new builtinResolvers.FindAllDefinitionsResolver(),
    }) as IDocs[];
  } catch {
    return [];
  }
}

function filled(component: IComponent): IComponent {
  const file = fileOf(component);
  if (!component.error || !file) return component;
  const code = readFileSync(file, 'utf8');
  const docs = docsIn(code, file).find(
    ({ displayName }) => displayName === component.name,
  );
  const { error: _known, ...rest } = component;
  // Its own cva is the one it takes the kinds of.
  const own = `${component.name[0].toLowerCase()}${component.name.slice(1)}Variants`;
  const props = { ...docs?.props };
  Object.entries(kindsIn(code)[own] ?? {}).forEach(([name, raw]) => {
    props[name] = { ...props[name], tsType: { name: 'union', raw } };
  });
  return {
    ...rest,
    description: saidOver(path.resolve(component.path)),
    reactDocgen: { ...docs, props },
  };
}

// This Storybook's own helpers (stage/) are no part of using a component, and Storybook takes them for the package's.
const withoutHelpers = (component: IComponent): IComponent => ({
  ...component,
  import: component.import
    ?.split(/\n(?=import)/)
    .filter((line) => !line.endsWith('from "@onekeyhq/components";'))
    .join('\n'),
});

export function fillManifest(known: IManifests): IManifests {
  if (!known.components) return known;
  return {
    ...known,
    components: {
      ...known.components,
      components: Object.fromEntries(
        Object.entries(known.components.components).map(([id, component]) => [
          id,
          withoutHelpers(filled(component)),
        ]),
      ),
    },
  };
}

const FABRIC_CONTAINERS = new Set([
  'View',
  'Stack',
  'XStack',
  'YStack',
  'ZStack',
]);

const NON_NATIVE_OR_TEST_FILE_RE =
  /\.(web|desktop|ext|test|spec|stories)\.[jt]sx?$/i;

// These renderers are selected by non-native entry points.
const NON_NATIVE_RENDERER_RE =
  /(?:^|[\\/])(?:TradingViewNative[\\/]web[\\/].+|TabPageHeader[\\/]components[\\/]WebAccountPanel[\\/].+|MarketBanner[\\/]MarketBannerDesktopScroller)\.[jt]sx?$/;

const ANDROID_TRUE_PLATFORM_FLAGS = new Set(['isNative', 'isNativeAndroid']);
const ANDROID_FALSE_PLATFORM_FLAGS = new Set([
  'isWeb',
  'isDesktop',
  'isExtension',
  'isNativeIOS',
]);

// React Native 0.88's Cursor conversion falls back to Auto for other values.
const FABRIC_STACKING_CURSORS = new Set([
  'alias',
  'all-scroll',
  'cell',
  'col-resize',
  'context-menu',
  'copy',
  'crosshair',
  'default',
  'e-resize',
  'ew-resize',
  'grab',
  'grabbing',
  'help',
  'move',
  'n-resize',
  'ne-resize',
  'nesw-resize',
  'ns-resize',
  'nw-resize',
  'nwse-resize',
  'no-drop',
  'none',
  'not-allowed',
  'pointer',
  'progress',
  'row-resize',
  's-resize',
  'se-resize',
  'sw-resize',
  'text',
  'url',
  'w-resize',
  'wait',
  'zoom-in',
  'zoom-out',
]);

const FABRIC_CHECKED_PROPS = new Set([
  'accessible',
  'collapsable',
  'cursor',
  'id',
  'nativeID',
  'opacity',
  'overflow',
  'pointerEvents',
  'position',
  'transition',
  'zIndex',
]);

const FABRIC_STYLE_SHORTHANDS = new Map([
  ['cur', 'cursor'],
  ['ov', 'overflow'],
  ['pos', 'position'],
  ['zi', 'zIndex'],
]);

const UNKNOWN_VALUE = Symbol('unknown');
const UNDEFINED_EXPRESSION = { type: 'Literal', value: undefined };

function isTypeWrapper(node) {
  return (
    node?.type === 'TSAsExpression' ||
    node?.type === 'TSSatisfiesExpression' ||
    node?.type === 'TSTypeAssertion' ||
    node?.type === 'TSNonNullExpression'
  );
}

function unwrapExpression(expression) {
  let node = expression;
  while (isTypeWrapper(node)) node = node.expression;
  return node;
}

function getLiteralValue(node) {
  if (node?.type === 'Literal') return node.value;
  if (node?.type === 'Identifier' && node.name === 'undefined')
    return undefined;
  if (node?.type === 'UnaryExpression') {
    if (node.operator === 'void') return undefined;
    if (node.operator === '-' && typeof node.argument.value === 'number') {
      return -node.argument.value;
    }
  }
  return UNKNOWN_VALUE;
}

function getPropertyName(key, computed) {
  if (!computed && key.type === 'Identifier') return key.name;
  return key.type === 'Literal' ? key.value : null;
}

// Returns true, false, or null if the truthiness is unknown on Android native.
function evalConditionOnAndroid(expression, context) {
  const node = unwrapExpression(expression);
  const literal = getLiteralValue(node);
  if (literal !== UNKNOWN_VALUE) return Boolean(literal);
  if (node?.type === 'Identifier' && context) {
    const variable = getLocalVariable(node, context);
    const declaration = getConstDeclaration(variable);
    if (declaration) return evalConditionOnAndroid(declaration.node.init);
  }
  if (
    node?.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'platformEnv'
  ) {
    const flag = getPropertyName(node.property, node.computed);
    if (ANDROID_TRUE_PLATFORM_FLAGS.has(flag)) return true;
    if (ANDROID_FALSE_PLATFORM_FLAGS.has(flag)) return false;
  }
  if (node?.type === 'UnaryExpression' && node.operator === '!') {
    const inner = evalConditionOnAndroid(node.argument, context);
    return inner === null ? null : !inner;
  }
  if (node?.type === 'LogicalExpression') {
    const left = evalConditionOnAndroid(node.left, context);
    const right = evalConditionOnAndroid(node.right, context);
    if (node.operator === '&&') {
      if (left === false || right === false) return false;
      if (left === true && right === true) return true;
    }
    if (node.operator === '||') {
      if (left === true || right === true) return true;
      if (left === false && right === false) return false;
    }
  }
  return null;
}

function classifyAndroidValue(expression, classify, context) {
  const node = unwrapExpression(expression);
  const literal = getLiteralValue(node);
  if (literal !== UNKNOWN_VALUE) return classify(literal);
  if (node?.type === 'ConditionalExpression') {
    const test = evalConditionOnAndroid(node.test, context);
    if (test === true)
      return classifyAndroidValue(node.consequent, classify, context);
    if (test === false)
      return classifyAndroidValue(node.alternate, classify, context);
    const consequent = classifyAndroidValue(node.consequent, classify, context);
    const alternate = classifyAndroidValue(node.alternate, classify, context);
    return consequent === alternate ? consequent : null;
  }
  if (node?.type === 'LogicalExpression') {
    const left = evalConditionOnAndroid(node.left, context);
    if (
      (node.operator === '&&' && left === true) ||
      (node.operator === '||' && left === false)
    ) {
      return classifyAndroidValue(node.right, classify, context);
    }
    if (
      (node.operator === '&&' && left === false) ||
      (node.operator === '||' && left === true)
    ) {
      return classifyAndroidValue(node.left, classify, context);
    }
  }
  if (
    (node?.type === 'UnaryExpression' && node.operator === '!') ||
    node?.type === 'MemberExpression'
  ) {
    const value = evalConditionOnAndroid(node, context);
    if (value !== null) return classify(value);
  }
  return null;
}

function formsPointerEventsStackingContext(value) {
  return value === 'none' || value === 'box-only';
}

function formsCursorStackingContext(value) {
  return FABRIC_STACKING_CURSORS.has(value);
}

function getValueParent(node) {
  let child = node;
  let parent = child.parent;
  while (
    isTypeWrapper(parent) ||
    (parent?.type === 'LogicalExpression' && parent.right === child) ||
    (parent?.type === 'ConditionalExpression' && parent.test !== child)
  ) {
    child = parent;
    parent = child.parent;
  }
  return parent;
}

function isReadOnlyPropReference(node, object) {
  const parent = getValueParent(node);
  if (
    parent?.type === 'MemberExpression' &&
    parent.object === node &&
    parent.parent?.type === 'VariableDeclarator' &&
    parent.parent.init === parent &&
    parent.parent.id.type === 'Identifier'
  ) {
    const name = getPropertyName(parent.property, parent.computed);
    return (
      FABRIC_CHECKED_PROPS.has(name) &&
      object.properties.some(
        (prop) =>
          prop.type === 'Property' &&
          getPropertyName(prop.key, prop.computed) === name,
      ) &&
      object.properties.every(
        (prop) => prop.type === 'SpreadElement' || prop.kind === 'init',
      )
    );
  }
  return (
    parent?.type === 'JSXSpreadAttribute' ||
    parent?.type === 'SpreadElement' ||
    parent?.type === 'TSTypeQuery' ||
    (parent?.type === 'JSXExpressionContainer' &&
      parent.parent?.type === 'JSXAttribute' &&
      isStyleProp(parent.parent.name.name))
  );
}

function getLocalVariable(node, context) {
  let scope = context.sourceCode?.getScope?.(node) ?? context.getScope?.();
  while (scope && !scope.set?.has(node.name)) scope = scope.upper;
  return scope?.set?.get(node.name);
}

function getConstDeclaration(variable) {
  const def = variable?.defs.length === 1 ? variable.defs[0] : null;
  if (
    def?.node.type !== 'VariableDeclarator' ||
    def.node.id.type !== 'Identifier' ||
    def.parent?.kind !== 'const'
  ) {
    return null;
  }
  return def;
}

function getLocalPropObject(node, context) {
  const variable = getLocalVariable(node, context);
  const def = getConstDeclaration(variable);
  if (!def || def.parent.parent?.type === 'ExportNamedDeclaration') return null;
  const object = unwrapExpression(def.node.init);
  if (object?.type !== 'ObjectExpression') return null;
  return variable.references.every(
    (ref) =>
      ref.identifier === def.node.id ||
      isReadOnlyPropReference(ref.identifier, object),
  )
    ? object
    : null;
}

function isStyleProp(name) {
  return (
    name === 'style' ||
    FABRIC_STYLE_SHORTHANDS.has(name) ||
    (typeof name === 'string' &&
      (name.startsWith('$') || name.endsWith('Style')))
  );
}

function mayOverrideStyle(expression, name, context) {
  const node = unwrapExpression(expression);
  if (node?.type === 'Identifier' && context) {
    const object = getLocalPropObject(node, context);
    if (object) return mayOverrideStyle(object, name);
  }
  if (getLiteralValue(node) !== UNKNOWN_VALUE) return false;
  if (node?.type === 'ConditionalExpression') {
    const onAndroid = evalConditionOnAndroid(node.test, context);
    return (
      (onAndroid !== false &&
        mayOverrideStyle(node.consequent, name, context)) ||
      (onAndroid !== true && mayOverrideStyle(node.alternate, name, context))
    );
  }
  if (node?.type !== 'ObjectExpression') return true;
  return node.properties.some((prop) => {
    if (prop.type === 'SpreadElement')
      return mayOverrideStyle(prop.argument, name);
    const key = getPropertyName(prop.key, prop.computed);
    return (
      key === null ||
      key === name ||
      FABRIC_STYLE_SHORTHANDS.get(key) === name ||
      (!FABRIC_STYLE_SHORTHANDS.has(key) &&
        isStyleProp(key) &&
        mayOverrideStyle(prop.value, name))
    );
  });
}

function joinSpreadValues(test, consequent, alternate) {
  const whenTrue = consequent ?? UNDEFINED_EXPRESSION;
  const whenFalse = alternate ?? UNDEFINED_EXPRESSION;
  return whenTrue === whenFalse
    ? whenTrue
    : {
        type: 'ConditionalExpression',
        test,
        consequent: whenTrue,
        alternate: whenFalse,
      };
}

function getFabricProps(attributes, context, style) {
  const props = {
    known: new Map(),
    candidates: new Map(),
    hasUnknownSpread: false,
  };
  const activeObjects = new Set();

  function recordProp(state, name, expression, reportNode) {
    if (FABRIC_CHECKED_PROPS.has(name) || isStyleProp(name)) {
      state.known.set(name, expression);
    }
    if (name === 'pointerEvents' || name === 'cursor') {
      state.candidates.set(name, { expression, reportNode });
    }
  }

  function invalidateKnownProps(state) {
    // An unknown spread can overwrite a guarantee. Report only when
    // there is a pointerEvents or cursor expression the rule can inspect.
    state.known.clear();
    state.hasUnknownSpread = true;
  }

  function visitConditionalSpread(
    state,
    test,
    consequent,
    alternate,
    reportNode,
  ) {
    const onAndroid = evalConditionOnAndroid(test, context);
    if (onAndroid !== null) {
      visitSpread(state, onAndroid ? consequent : alternate, reportNode);
      return;
    }

    const clone = () => ({
      known: new Map(state.known),
      candidates: new Map(state.candidates),
      hasUnknownSpread: state.hasUnknownSpread,
    });
    const left = clone();
    const right = clone();
    visitSpread(left, consequent, reportNode);
    visitSpread(right, alternate, reportNode);

    state.known.clear();
    for (const name of new Set([...left.known.keys(), ...right.known.keys()])) {
      const leftValue = left.known.get(name);
      const rightValue = right.known.get(name);
      if (
        (leftValue || !left.hasUnknownSpread) &&
        (rightValue || !right.hasUnknownSpread)
      ) {
        state.known.set(name, joinSpreadValues(test, leftValue, rightValue));
      }
    }
    state.hasUnknownSpread = left.hasUnknownSpread || right.hasUnknownSpread;

    for (const name of new Set([
      ...left.candidates.keys(),
      ...right.candidates.keys(),
    ])) {
      const leftProp = left.candidates.get(name);
      const rightProp = right.candidates.get(name);
      state.candidates.set(
        name,
        leftProp === rightProp
          ? leftProp
          : {
              expression: joinSpreadValues(
                test,
                leftProp?.expression,
                rightProp?.expression,
              ),
              reportNode,
            },
      );
    }
  }

  function visitSpread(state, expression, reportNode) {
    const node = unwrapExpression(expression);
    // Spreading primitives cannot replace a named prop.
    if (getLiteralValue(node) !== UNKNOWN_VALUE) return;
    if (node?.type === 'LogicalExpression' && node.operator === '&&') {
      visitConditionalSpread(
        state,
        node.left,
        node.right,
        UNDEFINED_EXPRESSION,
        reportNode,
      );
      return;
    }
    if (node?.type === 'ConditionalExpression') {
      visitConditionalSpread(
        state,
        node.test,
        node.consequent,
        node.alternate,
        reportNode,
      );
      return;
    }
    const object =
      node?.type === 'Identifier' ? getLocalPropObject(node, context) : node;
    if (object?.type !== 'ObjectExpression' || activeObjects.has(object)) {
      invalidateKnownProps(state);
      return;
    }
    activeObjects.add(object);
    for (const prop of object.properties) {
      if (prop.type === 'SpreadElement') {
        visitSpread(state, prop.argument, reportNode);
      } else {
        const name = getPropertyName(prop.key, prop.computed);
        if (name === null) {
          invalidateKnownProps(state);
        } else {
          recordProp(state, name, prop.value, reportNode);
        }
      }
    }
    activeObjects.delete(object);
  }

  if (style) visitSpread(props, style, style);
  for (const attr of attributes) {
    if (attr.type === 'JSXSpreadAttribute') {
      visitSpread(props, attr.argument, attr);
    } else {
      const expression =
        attr.value?.type === 'JSXExpressionContainer'
          ? attr.value.expression
          : (attr.value ?? { type: 'Literal', value: true });
      recordProp(props, attr.name.name, expression, attr);
    }
  }
  return props;
}

function getFabricContainerName(nameNode) {
  if (!nameNode) return null;
  if (nameNode.type === 'JSXIdentifier') {
    return FABRIC_CONTAINERS.has(nameNode.name) ? nameNode.name : null;
  }
  if (
    nameNode.type === 'JSXMemberExpression' &&
    nameNode.object &&
    nameNode.object.name === 'Animated' &&
    nameNode.property &&
    nameNode.property.name === 'View'
  ) {
    return 'Animated.View';
  }
  return null;
}

function hasPermanentStackingContext(
  { known, hasUnknownSpread },
  containerName,
  context,
) {
  const always = (name, classify) =>
    classifyAndroidValue(known.get(name), classify, context) === true;
  const isNonemptyString = (value) =>
    typeof value === 'string' && value.length > 0;
  if (
    always('collapsable', (value) => value === false) ||
    always('accessible', (value) => value === true) ||
    always('id', isNonemptyString) ||
    (always('nativeID', isNonemptyString) &&
      ((!known.has('id') && !hasUnknownSpread) ||
        always('id', (value) => value === undefined)))
  ) {
    return true;
  }

  // React Native View takes these properties in style. Tamagui stacks
  // also accept them as top-level props.
  if (
    containerName === 'View' ||
    containerName === 'Animated.View' ||
    hasUnknownSpread
  )
    return false;
  const hasStyleOverride = (name) =>
    [...known].some(
      ([prop, expression]) =>
        FABRIC_STYLE_SHORTHANDS.get(prop) === name ||
        (!FABRIC_STYLE_SHORTHANDS.has(prop) &&
          isStyleProp(prop) &&
          mayOverrideStyle(expression, name, context)),
    );
  return (
    (always('overflow', (value) => value === 'hidden' || value === 'scroll') &&
      !hasStyleOverride('overflow')) ||
    (always('cursor', formsCursorStackingContext) &&
      !hasStyleOverride('cursor')) ||
    // Yoga defaults to relative for views without a position override.
    ((!known.has('position') ||
      always(
        'position',
        (value) =>
          value === undefined || value === 'absolute' || value === 'relative',
      )) &&
      always(
        'zIndex',
        (value) => typeof value === 'number' && Number.isFinite(value),
      ) &&
      !hasStyleOverride('position') &&
      !hasStyleOverride('zIndex'))
  );
}

function isNonNativeFile(context) {
  const filename = context.filename || context.getFilename?.() || '';
  return (
    NON_NATIVE_OR_TEST_FILE_RE.test(filename) ||
    NON_NATIVE_RENDERER_RE.test(filename)
  );
}

const noUnsafeAndroidFabricFlattening = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Prevent Android Fabric crashes from moving flattened views between parents when dynamic pointerEvents or cursor toggles formsStackingContext without collapsable stabilization',
    },
    schema: [],
  },
  create(context) {
    if (isNonNativeFile(context)) return {};

    return {
      JSXOpeningElement(node) {
        const containerName = getFabricContainerName(node.name);
        if (!containerName) return;

        const props = getFabricProps(node.attributes, context);
        if (hasPermanentStackingContext(props, containerName, context)) return;

        const pointerEvents = props.candidates.get('pointerEvents');
        if (
          pointerEvents &&
          classifyAndroidValue(
            pointerEvents.expression,
            formsPointerEventsStackingContext,
            context,
          ) === null
        ) {
          context.report({
            node: pointerEvents.reportNode,
            message:
              `Dynamic \`pointerEvents\` on <${containerName}> can toggle Android Fabric \`formsStackingContext\` ` +
              `and crash SurfaceMountingManager.addViewAt during transitions (REACT-NATIVE-3RP). ` +
              `Prefer \`disabled\` on child controls, or stabilize with ` +
              `\`collapsable={platformEnv.isNativeAndroid ? false : undefined}\` ` +
              `(and \`collapsableChildren\` if direct children also toggle \`focusable\`/\`onPress\`).`,
          });
        }

        const cursor = props.candidates.get('cursor');
        if (
          cursor &&
          classifyAndroidValue(
            cursor.expression,
            formsCursorStackingContext,
            context,
          ) === null
        ) {
          context.report({
            node: cursor.reportNode,
            message:
              `Dynamic \`cursor\` on <${containerName}> is unused on Android native but toggles Fabric \`formsStackingContext\` ` +
              `and can trigger crashes from moving flattened views between parents (REACT-NATIVE-3RP). ` +
              `Gate \`cursor\` off on Android native or stabilize with \`collapsable={platformEnv.isNativeAndroid ? false : undefined}\`.`,
          });
        }
      },
    };
  },
};

// 2026-12-30, OneKey 6.9.0, Android 16 emulator, RN 0.88.0, react-native-screens 4.30.1.
// On a plain YStack, 0.5 -> 1 let Fabric move a text child to its grandparent.
// Dismissing in that commit reproduced addViewAt ("already has a parent").
// 0.5 -> 0.8 and a fixed collapsable={false} both kept the parent stable.
// StakingAmountResultLine's animated 0.4 -> 1 did not move the text either.
// A future RN release may fix the race. On upgrade, repeat the same-frame
// dismissal without the guard to decide whether this warning is still needed.
function crossesDefaultOpacity(expression, context) {
  let hasDefault = false;
  let hasDimmed = false;
  classifyAndroidValue(
    expression,
    (value) => {
      if (value === 1 || value === undefined) hasDefault = true;
      if (typeof value === 'number' && value >= 0 && value < 1)
        hasDimmed = true;
      return null;
    },
    context,
  );
  return hasDefault && hasDimmed;
}

const reviewAndroidFabricOpacity = {
  meta: {
    type: 'suggestion',
    schema: [],
  },
  create(context) {
    if (isNonNativeFile(context) || /\.ios\.[jt]sx?$/i.test(context.filename)) {
      return {};
    }
    return {
      JSXOpeningElement(node) {
        const container = getFabricContainerName(node.name);
        if (!container || container === 'Animated.View' || node.selfClosing)
          return;
        const props = getFabricProps(node.attributes, context);
        const { known } = props;
        if (!known.has('opacity') && !known.has('style')) return;
        // Only check direct prop updates. An animation can own the native opacity.
        if (
          known.has('transition') ||
          hasPermanentStackingContext(props, container, context)
        )
          return;
        if (
          classifyAndroidValue(
            known.get('pointerEvents'),
            formsPointerEventsStackingContext,
            context,
          ) === true
        )
          return;

        const style = known.get('style');
        const opacity =
          style && mayOverrideStyle(style, 'opacity', context)
            ? getFabricProps([], context, style).known.get('opacity')
            : known.get('opacity');
        if (!opacity || !crossesDefaultOpacity(opacity, context)) return;
        context.report({
          node: node.name,
          message:
            'Changing opacity to or from 1 can move a child in Android Fabric. Check its native parent when dismissing in the same frame (REACT-NATIVE-3RP).',
        });
      },
    };
  },
};

module.exports = {
  noUnsafeAndroidFabricFlattening,
  reviewAndroidFabricOpacity,
};

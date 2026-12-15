---
name: 1k-patch-package-workflow
description: Create or regenerate patch-package patches, handling resolutions failures and build-artifact verification.
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Bash, Edit, Write
---

# patch-package workflow

Patches live in `patches/<pkg>+<version>.patch` and auto-apply on install. Never hand-edit a `.patch` — edit the `node_modules/` source, then generate.

## `@onekeyfe/*` packages

Do not commit patches to `@onekeyfe/*` on `x` or branches targeting it. This includes JS, types and npm aliases such as `react-native-pager-view` → `@onekeyfe/react-native-pager-view`. Move the change to [app-modules](https://github.com/OneKeyHQ/app-modules), publish it and upgrade the dependency here.

Only hot updates targeting `release/*` may patch these packages, limited to `.js`, `.jsx`, `.ts` and `.tsx`. Remove the patches before merging back to `x`. Run `yarn lint:onekeyfe-patches` for the root and desktop app. CI uses `GITHUB_BASE_REF` and denies all OneKey patches if it is missing. Locally, the check uses `gh pr view` to find the open PR base. If the lookup fails, file type checks still run. To test a target explicitly, run `GITHUB_BASE_REF=x yarn lint:onekeyfe-patches`.

For native code (Objective-C, Swift, Java, Kotlin, C/C++) and native build files:

- **Debug:** edit them directly in `node_modules/`, then rebuild with `yarn workspace @onekeyhq/mobile dev-shell --platform <android|ios> --shell local`. The default `--shell auto` reuses a cached shell because the shell key ignores edits inside `node_modules`.
- **Ship:** open a PR in [OneKeyHQ/app-modules](https://github.com/OneKeyHQ/app-modules), publish a release, then upgrade the dependency here. Never commit the native change as a patch.
- **Undo without upgrading:** delete `apps/mobile/out-dir-bundle/dev-shell/local-cache/<platform>`. The `--shell local` build is cached under the unchanged key, so `--shell auto` would keep installing it. Upgrading changes `yarn.lock`, and with it the key.

## Generate

1. Edit `node_modules/<pkg>/...`. Comment lines out (don't delete) with a `// OneKey patch: <why>` note above.
2. Generate — **must drop `resolutions` first** or it fails with `Couldn't find any versions for ...`:

```bash
cp package.json /tmp/pkg.bak
node -e "const fs=require('fs');const p=require('./package.json');delete p.resolutions;fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n')"
npx patch-package <pkg>          # npx, not yarn
cp /tmp/pkg.bak package.json     # restore byte-exact
```

## Fallback (generate still fails: offline / private dep)

Diff the edited file against the pristine tarball in the Yarn cache:

```bash
EXTRACT=$(mktemp -d); unzip -q .yarn/cache/<pkg>-npm-<ver>-*.zip -d "$EXTRACT"
PRISTINE=$(find "$EXTRACT" -path "*<rel/path/File.ext>"); SUB="node_modules/<pkg>/<rel/path/File.ext>"
REPO=$(mktemp -d); (cd "$REPO" && git init -q && mkdir -p "$(dirname "$SUB")" \
  && cp "$PRISTINE" "$SUB" && git add -A && git -c user.email=x -c user.name=x commit -qm base \
  && cp "$OLDPWD/$SUB" "$SUB" && git diff) > patches/<pkg>+<version>.patch
```

## Verify (required)

```bash
git apply --check -p1 patches/<pkg>+<version>.patch   # must pass against a pristine file
grep -c android/build patches/<pkg>+<version>.patch   # must be 0 (else rm -rf node_modules/<pkg>/android/build, regenerate)
```

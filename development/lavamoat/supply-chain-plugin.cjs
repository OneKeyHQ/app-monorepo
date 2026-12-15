// cspell:ignore npath Syml
/* eslint-disable max-classes-per-file -- Yarn registers one command class per CLI route. */

module.exports = {
  name: 'onekey-supply-chain',
  factory(require) {
    const fs = require('node:fs');
    const path = require('node:path');
    const { createRequire } = require('node:module');
    const { BaseCommand } = require('@yarnpkg/cli');
    const {
      Cache,
      Configuration,
      InstallMode,
      Project,
      structUtils,
    } = require('@yarnpkg/core');
    const { npath } = require('@yarnpkg/fslib');
    const { parseSyml } = require('@yarnpkg/parsers');
    const resolutionContexts = new WeakMap();
    const executionContexts = new WeakMap();

    function checkerFor(project) {
      const root = npath.fromPortablePath(project.cwd);
      const checkout = path.resolve(root, '../../..');
      const standaloneProject = [
        path.join('.github', 'tools', 'eas-cli'),
        path.join('apps', 'desktop', 'app'),
      ].some((directory) => root === path.join(checkout, directory));
      const checkerRoot = standaloneProject ? checkout : root;
      const localRequire = createRequire(
        path.join(checkerRoot, 'package.json'),
      );
      const checker = localRequire('./development/lavamoat/supply-chain.cjs');
      const context = checker.loadContext(
        root,
        parseSyml,
        project.workspaces.map((workspace) =>
          npath.fromPortablePath(workspace.cwd),
        ),
      );
      return { checker, context };
    }

    async function attachArchiveResolver(project, context) {
      const cache = await Cache.find(project.configuration, {
        immutable: true,
        check: false,
      });
      context.resolveArchivePath = (resolution) => {
        const locator = structUtils.parseLocator(resolution, true);
        const primary = cache.getLocatorPath(locator, null);
        if (primary) {
          const nativePrimary = npath.fromPortablePath(primary);
          if (fs.existsSync(nativePrimary)) return nativePrimary;
        }
        if (cache.mirrorCwd !== null) {
          const mirror = cache.getLocatorMirrorPath(locator);
          if (mirror) {
            const nativeMirror = npath.fromPortablePath(mirror);
            if (fs.existsSync(nativeMirror)) return nativeMirror;
          }
        }
        return primary ? npath.fromPortablePath(primary) : null;
      };
    }

    class CheckCommand extends BaseCommand {
      static paths = [['supply-chain', 'check']];

      async execute() {
        const configuration = await Configuration.find(
          this.context.cwd,
          this.context.plugins,
        );
        const { project } = await Project.find(configuration, this.context.cwd);
        const { checker, context } = checkerFor(project);
        await attachArchiveResolver(project, context);
        checker.checkConfiguration(context, configuration.get('enableScripts'));
        const installed = checker.checkInstalled(context);
        this.context.stdout.write(
          `LavaMoat supply chain: checked ${installed.length} installed package locations.\n`,
        );
      }
    }

    class BinariesCommand extends BaseCommand {
      static paths = [['supply-chain', 'binaries']];

      async execute() {
        const configuration = await Configuration.find(
          this.context.cwd,
          this.context.plugins,
        );
        const { project } = await Project.find(configuration, this.context.cwd);
        const { checker, context } = checkerFor(project);
        await attachArchiveResolver(project, context);
        checker.checkConfiguration(context, configuration.get('enableScripts'));
        const installed = checker.checkInstalled(context);
        const localRequire = createRequire(
          path.join(context.root, 'package.json'),
        );
        const { checkBinaries } = localRequire(
          './development/lavamoat/check-install-binaries.cjs',
        );
        checkBinaries(context, installed);
      }
    }

    class InventoryCommand extends BaseCommand {
      static paths = [['supply-chain', 'inventory']];

      async execute() {
        const configuration = await Configuration.find(
          this.context.cwd,
          this.context.plugins,
        );
        const { project } = await Project.find(configuration, this.context.cwd);
        const { checker, context } = checkerFor(project);
        this.context.stdout.write(
          `${JSON.stringify(checker.inventory(context), null, 2)}\n`,
        );
      }
    }

    return {
      commands: [CheckCommand, BinariesCommand, InventoryCommand],
      hooks: {
        validateProject(project) {
          const current = checkerFor(project);
          resolutionContexts.set(project, current);
          const { checker, context } = current;
          checker.checkConfiguration(
            context,
            project.configuration.get('enableScripts'),
          );
        },
        reduceDependency(dependency, project) {
          let current = resolutionContexts.get(project);
          if (!current) {
            current = checkerFor(project);
            resolutionContexts.set(project, current);
          }
          const locatorHash = project.storedResolutions.get(
            dependency.descriptorHash,
          );
          const locator = project.originalPackages.get(locatorHash);
          current.checker.checkGitSpecifier(current.context, dependency.range, {
            descriptor: structUtils.stringifyDescriptor(dependency),
            resolution: locator && structUtils.stringifyLocator(locator),
            checksum: project.storedChecksums.get(locatorHash),
          });
          return dependency;
        },
        async setupScriptEnvironment(project, env) {
          let current = executionContexts.get(project);
          if (!current) {
            current = checkerFor(project);
            await attachArchiveResolver(project, current.context);
            executionContexts.set(project, current);
          }
          const { checker, context } = current;
          checker.checkConfiguration(
            context,
            project.configuration.get('enableScripts'),
          );
          checker.checkExecution(
            context,
            env.npm_package_json,
            env.npm_lifecycle_event,
          );
          if (
            env.npm_lifecycle_event === 'setup:dependencies' ||
            env.npm_lifecycle_event === 'patch:runtime-dependencies'
          ) {
            // Manual setup and after-install use the same full admission gate.
            checker.checkInstalled(context);
          }
          // Keep nested npm/Yarn fallback installers from enabling their own hooks.
          env.npm_config_ignore_scripts = 'true';
          env.YARN_ENABLE_SCRIPTS = 'false';
        },
        async afterAllInstalled(project, options) {
          // Only Yarn's lockfile-only mode omits linking. This hook receives the
          // official mode and runs before the configured after-install plugin.
          if (options?.mode === InstallMode.UpdateLockfile) return;
          const { checker, context } = checkerFor(project);
          await attachArchiveResolver(project, context);
          checker.checkInstalled(context, {
            allowBuildOutputs: options?.mode !== InstallMode.SkipBuild,
          });
        },
      },
    };
  },
};

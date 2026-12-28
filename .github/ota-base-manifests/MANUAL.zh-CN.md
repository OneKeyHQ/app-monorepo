# 手动提交正式 OTA 基线 PR

**已经拿到正式归档的 `Ready-to-Commit Pinned Record`？直接看[第二步](#pin)。**
手动提 PR 无需配置 GitHub App。归档和差分仍由 CI 完成。
正式基线只使用已确认发布的安装包。不要用 daily、QA 包或 OTA bundle 号代替正式构建。

| 阶段                         | 仓库中的文件                                     | PR 目标分支                 | 谁提供内容                            |
| ---------------------------- | ------------------------------------------------ | --------------------------- | ------------------------------------- |
| 1. 确认正式发版，触发归档    | `.github/ota-base-approvals/v<版本>-<平台>.json` | 受保护的 `x` 或 `release/*` | 发版人填写构建信息和审批记录          |
| 2. 固定基线，供后续 OTA 使用 | `.github/ota-base-manifests/v<版本>-<平台>.json` | 仅 `x`                      | 从正式归档的 Actions Summary 原样复制 |

首次手动配置需要先后合并两个 PR。每一步都可以把三个平台合在一个 PR 中。
同一底包后续发 OTA 无需重复操作。同版本重新提审且正式底包发生变化时，
只对受影响的平台重走两步，替换同名文件。单纯修改版本号或沿用旧摘要会指向错误的构建。

## 1. 确认正式构建并归档

打开 [release-ota-base-archive](https://github.com/OneKeyHQ/app-monorepo/actions/workflows/release-ota-base-archive.yml)，
选择 **Run workflow**，选择包含正式构建提交的受保护分支。手动运行时每次选一个平台。
首次建议用 `dry_run=true` 验证产物并从 Summary 取得 `packageSha256`。

| 工作流参数               | 确认记录中的字段      | 填写方法                                                                                                            |
| ------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `platform`               | `platform`            | `ios`、`android` 或 `desktop`。桌面端文件名也用 `desktop`                                                           |
| `app_version`            | `appVersion`          | 正式 App 版本（最低 `6.8.0`），如 `6.9.0`，仅文件名加 `v` 前缀                                                      |
| `source_commit`          | `sourceCommit`        | 构建正式安装包所用的完整 40 位 Git SHA。不要填当前分支最新提交或热更新提交                                          |
| `build_number`           | `buildNumber`         | 可选。填正式包构建号，Android 使用 versionCode。JSON 中写成数字字符串                                               |
| `eas_build_id`           | `buildId`             | 仅移动端。分别取 iOS 和 Android 已完成的 `production-store` EAS Build ID                                            |
| `expected_eas_project`   | `project`             | 仅移动端。工作流参数可留空，默认读取 [app.json](../../apps/mobile/app.json)。确认记录必填 `@owner/slug` 或项目 UUID |
| `desktop_release_run_id` | `desktopReleaseRunId` | 仅桌面端。取正式 `release-desktop-all` 运行链接中 `/actions/runs/` 后的数字，填到 JSON 时用字符串                   |
| `dry_run`                | 无                    | 预检选 `true`，正式归档选 `false`。预检不会上传 GHCR 或生成可提交的基线记录                                         |
| `skip_pin_pr`            | 无                    | 手动运行正式归档、准备自己提基线 PR 时选 `true`。它只跳过自动提 PR，仍需已合并的确认记录和环境审批                  |

参照[移动端和桌面端 JSON 示例](../ota-base-approvals/README.md#record-schemas-schemaversion-1)，
在 `.github/ota-base-approvals/` 下按平台创建或更新确认记录。保留 `schemaVersion: 1`，
填入上表对应字段，并更新以下信息。

- **移动端**将预检返回的 IPA 或 AAB 的 `packageSha256` 填入同名字段，`storeReleaseRef` 填对应商店发布记录链接。
- **桌面端**将预检返回的 `packageSha256` 填入可选的 `rendererPackageSha256`，建议填写。该值来自渲染器内容。用 `releaseRef` 记录正式发布链接。
- **各平台**将 `approvedBy` 填为独立审核人的 GitHub 账号（如 `@release-approver`），`approvedAt` 填实际确认时间（含时区的 ISO 8601）。该审核人须以 CODEOWNER 身份批准 PR 最后一次提交。

合并确认 PR 后，CI 自动触发归档。请环境审核人批准 `ota-base-archive-publish`，再查看各平台的 `archive-base` 结果。

> [!IMPORTANT]
> 合并触发的归档默认会尝试自动提 PR。未配置 GitHub App 时，若正式归档步骤成功，
> 仅后续 `Check OTA base pin PR GitHub App configuration` 失败，仍可使用 Summary 中的记录。
> 如需一次成功的手动运行，在确认 PR 合入的分支重新选择 **Run workflow**，沿用该平台的构建参数，
> 设置 `dry_run=false` 和 `skip_pin_pr=true`。相同构建会复用已验证的归档。
> 如果归档失败、审批已被新构建取代或缺少完整记录，先解决问题，切勿从 GHCR 标签猜测摘要。

<a name="pin"></a>

## 2. 手动提基线 PR 到 x

1. 从最新 `origin/x` 新建分支。在每个平台正式归档运行的 **Summary** 中，找到
   `Official OTA Base Archival`，按 `Repository Pin Path` 指定的位置保存
   `Ready-to-Commit Pinned Record` 下的完整 JSON 对象。不要复制外层运行结果、Markdown 围栏或预检输出。
2. 以 `6.9.0` 为例，按本次实际发布的平台更新以下文件。**所有字段由 CI 生成，整份替换，无需手填。**

   ```text
   .github/ota-base-manifests/v6.9.0-ios.json
   .github/ota-base-manifests/v6.9.0-android.json
   .github/ota-base-manifests/v6.9.0-desktop.json
   ```

3. 将 `appVersion`、`platform`、`sourceCommit`、`buildId`、`buildNumber`（如有）和 `packageSha256`
   与最新确认记录核对。桌面端的 `buildId` 为 `gh-run-<desktopReleaseRunId>`。
   确认 `manifestDigest` 等于 Summary 中的 `Immutable OCI Manifest Digest`，
   `publishedReference` 以 `@<manifestDigest>` 结尾。保留 `metadataSha256`、`baseBundleSha256`、
   Android 的 `assetIndexSha256` 及 CI 输出的其他字段。
4. 只提交本次变更的基线 JSON，向 `x` 提 PR。附上发版确认 PR 和各平台归档运行链接，
   方便审核人核对来源。待 CI 和 `@OneKeyHQ/big-fe-reviewer` 审核通过后合并。

## 3. 检查下一次热更新

在对应平台的 `release-native-bundle` 或 `release-desktop-bundle` 运行中确认 CI 从 `x` 读取记录、
按固定摘要拉取 GHCR 基线，Summary 出现 `Verified … OTA diff` 和体积占比。
有 QA 上传时，再检查 `Verify QA upload receipts`。缺少有效基线时 CI 会回退到全量包，
因此仅看到构建成功还不能确认生成了差分。

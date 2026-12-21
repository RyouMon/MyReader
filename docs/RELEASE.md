# MyReader 发布手册

自 v0.23.1 起，正式发布面向 Windows、macOS、Android 和 iOS。Linux 安装包停止分发。

1. 从最新的 `main` 创建 `release/<版本>`，例如 `release/0.23.1`。同步桌面和移动版本，更新中英文更新日志，向 `main` 开 MR。创建或更新 MR 会启动验证，正式标签要等到合并之后。
2. 在发布 Mac 的仓库目录运行 `pnpm release:local --pr <MR 编号>`。命令检查 MR 所属仓库、目标分支、版本和当前提交，在独立工作目录构建。Windows 流水线与本机可以同时工作。

   | 平台 | 构建位置 | 产物 |
   | --- | --- | --- |
   | Windows x64 | Gitea Actions | MSI、NSIS 安装程序 |
   | macOS | Mac | Apple Silicon、Intel 各一个 Developer ID 签名、公证并装订公证票据的 DMG |
   | Android | Mac，EAS local | 使用生产签名的 APK 及 SHA-256 |
   | iOS | Mac | 分发 IPA，以及供 iPhone/iPad 测试的 Release simulator app |

3. Mac 汇集同一提交的 Windows 和本机产物，核验文件清单、大小和 SHA-256，上传到按 MR 编号和提交区分的 Gitea 草稿。候选清单记录 MR、提交、Git tree、版本和摘要。MR 上的 `QA`、`Unit tests`、`Changed-line coverage` 及候选上传校验均须通过。有人推送修复后，用原 MR 编号重跑命令，旧提交的候选包不能用于新提交。
4. Gitea 在 Mac mini 和独立的 Windows 测试桌面运行完整桌面 E2E。发布 Mac 仅在专用模拟器中运行移动端 E2E。将失败、跳过或缺少报告的平台、用例或日志位置和提交号贴到 MR，作为警告。审阅者根据实际产品风险决定是否修复。E2E 警告无需豁免或重新跑绿。
5. 审阅并合并 MR。发布工作流核对候选的提交和合并后的文件树，提交同一份 IPA 到 TestFlight，在实际合并提交上生成 `v<版本>`，回下载附件并验证 SHA-256 后发布 Gitea Release。IPA 用于 TestFlight，模拟器包用于诊断。已存在且指向其他提交的正式标签会阻止发布。

## 本机准备

候选草稿使用 `candidate-pr-<编号>-<完整提交号>` 作为草稿名称。正式版使用 `v<版本>`。同一提交重试时，本机构建缓存复用已经校验的产物。日志在 `~/Library/Caches/MyReader-release/pr-<编号>-<提交号>/`。

在发布 Mac 上确认 `git fetch origin` 和 EAS 登录可用。本机通过 Git 凭据助手访问 Gitea，或使用环境变量 `GITEA_TOKEN`。EAS 本地构建使用该项目托管的 Android keystore、iOS 分发证书和 provisioning profile。TestFlight 提交使用项目的 App Store Connect 密钥。

在登录钥匙串导入带私钥的 Developer ID Application 证书。用开发者账号和 Team ID 运行下列命令，按系统提示输入 App 专用密码。已有公证配置可直接用第二条验证。

```sh
xcrun notarytool store-credentials MyReader-Notary --apple-id "开发者账号邮箱" --team-id "团队编号"
xcrun notarytool history --keychain-profile MyReader-Notary
```

Mac 需要 Xcode、CocoaPods、Fastlane、JDK 和 Android SDK/NDK、Rust 两种 macOS 架构目标、pnpm 及 Maestro。Gitea 仓库的 Actions 密钥 `EXPO_TOKEN` 供签名构建和 TestFlight 使用。变量 `TESTFLIGHT_INTERNAL_GROUP` 指定内部测试组，`EXPO_PUBLIC_SENTRY_DSN` 用于构建时的 Sentry 配置。本机 Expo 可使用已登录的账号或环境变量 `EXPO_TOKEN`。

## GitHub 镜像

主仓是 [public/MyReader](https://gitea.mini.ryoumon.fun/public/MyReader)，仓库为私有。PR、质量门禁、构建和发布均在 Gitea 进行。
[镜像工作流](../.gitea/workflows/mirror.yml) 在推送 `main`、创建版本标签时同步，每六小时补同步一次，也可以在 `main` 手动运行。
它使用仓库密钥 `MIRROR_SSH_KEY` 对应的 GitHub 写入部署密钥，只推送 `main` 与 `v主版本.次版本.修订号` 标签。
同步采用原子推送，不强推、不删除远端引用。冲突时核对两端的提交和标签后再重试。

GitHub 保留迁移前的分支、PR 和 Release，不再运行 Actions。草稿、安装包、IPA 和测试报告不参与 Git 镜像。
现有客户端查询 GitHub Releases，无法发现仅在 Gitea 上发布的新版本。需要仓库权限才能下载新安装包。

## 失败和重试

质量检查、签名、公证、构建、文件缺失或摘要不符都需要处理。源码修复提交到同一个发布分支。上传失败时可重试同一提交的候选。合并后的发布重跑须复用经过验证的字节和合并提交。上一版的标签保持原指向。

移动设备和模拟器操作详见[移动 E2E 手册](../my-reader-mobile/e2e/README.md)。质量检查见[质量手册](./QUALITY.md)。

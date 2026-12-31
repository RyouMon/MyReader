# ADR-0025 由 Rust 公开契约生成桌面和移动接口

- 状态：已实施
- 日期：2026-12-29
- 延续 [ADR-0019](./0019-adopt-modular-my-reader-core.md) 的模块化 Core 与薄适配器设计

## 问题

在两个应用都展示人物来源时，新增一个字段原先要同步维护 Core、移动 FFI、桌面 DTO 和转换。
UniFFI 能生成 JSI，Specta 能生成 TypeScript，但两者都看不到各自入口之前手写的重复签名。
桌面还分别维护运行时、测试和导出清单。生成文件过期时，启动开发应用会改写工作区，
很难判断提交的契约能否重现。

接口重复还会掩盖语义差异。偏好页面只拥有偏好字段，元数据更新需要区分未传和清空，
书库移除必须与持有旧路径的任务互斥。这三项行为由操作本身及其回归测试保证。

## 决策

保留单个 Rust Core、Tauri IPC 和 React Native JSI。按职责选择最窄的出口。

| 场景 | 定义位置 | 平台职责 |
| --- | --- | --- |
| 同构记录，例如 CharacterSource | Core 的公开模型按 feature 派生 UniFFI Record 和 Specta Type | 导入同一个类型，保留原有 JS 名称 |
| 只接收和返回跨语言值的函数 | Core 的 api 模块按 mobile-bindings 导出 | 聚合库链接元数据，桌面按需要显式注册 |
| 双端普通方法 | 在共享导出清单选择一次，从 Core 推导参数、返回值和调用 | 生成 FFI、桌面命令和注册，按需注入配置位置及书库上下文 |
| 需要授权、窗口、回调、取消或后台任务 | 显式适配器 | 准备资源，调用用例，投递事件并释放资源 |

只公开明确选定的能力。禁止自动暴露所有 Rust 公共方法，禁止用字符串方法名加任意 JSON 取代类型检查。
Core 默认构建不依赖界面运行时。两个绑定 feature 必须能独立和同时构建。
同一个移动库链接 Core 和 FFI 两个命名空间，JSI 初始化、CMake、iOS 和 TS 入口一起生成。

## 六个阶段与验收条件

1. 用真实文件验证偏好保存保留登记、部分更新支持清空、注销后旧查询不能重建数据库。
2. 在临时目录重建并比对绑定，默认检查只读。升级 UBRN 和配套运行库至 0.31.0-8，
   移除旧的 package.json 补丁，保持与 UniFFI 0.31 的兼容性。
3. 桌面运行、测试、类型导出共用注册源。普通命令由生成签名推导，演示环境缺少实现时不得调用真实 IPC。
4. 先迁移人物来源等同构值和无状态函数，再复用配置查询签名。增加同构字段只改一个 Rust 模型。
5. 以命名的书库上下文代替多组位置参数。Core 负责已登记路径、书目计数、存储解析和通用同步错误分类。
   移动仅传书库身份、操作参数与短期凭据，保留系统授权和后台下载。
6. 一起升级 Tauri、tauri-specta 和 Specta，复用 Tauri 命令元数据。固定事件由 Rust 定义名称和载荷，
   订阅者从生成类型推导可空字段，动态通道保留专门生命周期。

## 序列化与兼容

- Serde 的 flatten、default 和跳过空值不会自动赋予 UniFFI 相同语义。读模型允许桌面 null 与移动缺省的区别。
  部分更新必须保留未提供、显式清空、设置值三态。
- UniFFI 原生 64 位整数保留 `bigint`。已有 `number` 契约在 Rust 转换前验证整数范围，嵌套记录或列表中
  任一值越界会使调用失败。异步进度保留首个转换错误，任务结束时返回。桌面通过 `tauri-api` 和
  `tauri-events` 检查命令参数、返回值和事件，业务代码通过这两个入口使用 Specta 生成物。
- 存储配置和凭据不作为通用返回值。书库身份不能代替系统安全作用域授权。移除只清理应用管理的容器。
- 不改变 Automerge 协议、持久化结构、Readium 或 Expo/RN 主版本。升级这些组件不能消除重复声明。

## 取舍和依据

共享模型的变更将同时影响两个前端，需在同一变更中重建并检查两套产物。生成命令独立于应用启动；
默认测试不能修正过期文件。移动构建仍需验证原生链接、回调释放、取消和重载，
主机上的生成比对只验证源码契约。若某个接口出现不同权限或数据语义，将它移回显式适配器，保留已发布的调用约定。

参考 [UniFFI 跨 crate 类型](https://mozilla.github.io/uniffi-rs/latest/types/remote_ext_types.html)、
[UBRN 回调释放修复](https://github.com/jhugman/uniffi-bindgen-react-native/releases/tag/0.31.0-8)、
[tauri-specta 命令与事件](https://docs.rs/crate/tauri-specta/2.0.0-rc.30)。

## 既有接口迁移结果

按本次迁移前后的生成文件比较，移动保留 165 个公开函数，桌面保留 125 个命令。
这里统计的是平台入口。一个 Core 操作可能对应多个入口，例如桌面分别提供添加和移除收藏。

| 入口 | 由契约生成或直接导出 | 平台适配 |
| --- | --- | --- |
| 移动 | 149 个生成的 FFI 函数和 1 个直接导出的 Core 函数 | 15 个函数负责 Android 更新初始化、下载去重规则、协调器和任务句柄、进度回调与取消 |
| 桌面 | 95 个生成的 Tauri 命令 | 30 个命令负责授权、系统窗口与文件、书库状态提交、事件、任务调度和流式传输 |

所有公开函数的 JS 调用入口都由 UniFFI/UBRN 或 Tauri Specta 生成。
[共享清单](../../my-reader-core/bindings/src/exports.rs)集中维护 68 条跨端映射，包含使用桌面专用服务的操作。
这与上表按入口统计的生成数量有重叠。一个方法可能服务多个历史接口。
只有清单选中的普通方法才会同时开放给两个应用。增加一个 Rust 公共方法不会赋予 JS 调用权限。

### 如何从 Rust 生成入口

同构记录在 Core 派生 `uniffi::Record` 或 `specta::Type`。例如下载任务直接交给 UniFFI，
桌面同步事件通过 Serde 展平 Core 的进度与报告，Specta 从同一结构导出 TS。
原生类型使用 Rust 自带的同类型转换，无需另列透传清单。

[my-reader-bindings](../../my-reader-core/bindings/src/lib.rs) 负责跨端方法选择和差异适配。
过程宏用 syn 读取选中模块的公开方法、自由函数和需要投影的记录，
并通过 `include_str!` 让 Cargo 追踪增量构建依赖。Core 无需依赖生成器、Tauri 或移动运行时。
宏只处理源码里可见的定义。条件编译、宏生成的服务、私有字段、需要系统资源的生命周期都需要显式设计。

| 场景 | 做法与实例 |
| --- | --- |
| 普通方法 | 在 [ordinary()](../../my-reader-core/bindings/src/exports.rs) 选择服务与方法。两端的 shared 模块已接入，新增服务无需再登记 Tauri 模块 |
| 需要书库上下文 | 在同一文件的 bookmark 等分组中选择一次。服务负责解析书库和结果投影，命令可在成功后安排推送 |
| 已有桌面服务 | 清单用 service 指定需要调用的桌面适配器。移动端从 Core 签名推导，桌面端从适配器推导，保留授权、凭据和校正步骤 |
| 字符串枚举 | 通过 strum 派生遍历成员。[移动类型](../../my-reader-mobile/modules/my-reader-core/rust/src/types.rs)用实际序列化值生成各 crate 的 UniFFI 配置，UBRN 据此生成 TS |
| 转换移动记录 | `mobile_records!` 区分输入、输出和双向模型，处理安全整数、集合、扁平化与计算字段。示例见[移动类型](../../my-reader-mobile/modules/my-reader-core/rust/src/types.rs) |
| 有保密要求的枚举 | `mobile_variants!` 要求字段白名单，新增字段必须显式处理。`RemoteCredential` 只生成输入转换。桌面只返回凭据是否存在 |

[命令注册](../../my-reader/src-tauri/src/lib.rs)只列出对外的命令模块。模块内公开且标记为
`#[tauri::command]` 的函数和上述命令声明一起进入运行时、测试及 Specta。
普通 helper 不会暴露，重名命令导致编译失败。在已登记模块内添加命令无需再次编辑注册表。
新增独立的平台命令模块时仍需把模块加入清单。
桌面服务分组按清单收集命令名与运行时参数，复用已生成的服务签名。
只有混合分组还需读取手写实现。普通直连方法从 Core 签名判断是否注入配置路径。

### 兼容性与边界

- 保留移动方法名、参数顺序、异步调用与取消、定位器 JSON、配置路径和 JS 安全整数校验。
  记录字段的原生布局可能变化，JSI 和本地二进制必须一起更新。
- 桌面在保持原有平铺字段的同时提供 `titleSort` 与 `conflictCount`。
  Serde 默认值会使部分输入可选，前端区分写入类型和读取类型，进入 Readium 时检查定位器。
- 保留元数据补丁的三态转换、桌面凭据库、移动授权目录、文件访问许可和原生任务句柄。
  仅凭字段名无法决定空值含义、授权有效期或任务释放时机。
- 回归测试覆盖公开范围、命令重名、凭据方向、字段白名单、无效别名和异步约束。
  入口行为用真实临时书库、Tauri IPC 和移动 FFI 测试验证。过程宏纳入 Rust 覆盖率报告。

### 一次声明如何工作

对于只接收跨端值的公开关联函数，支持同步或异步、普通返回值或 Core Result。
若首个参数是配置文件路径，桌面从应用目录注入，移动端仍传入配置路径。
使用已经支持的参数和返回类型时，在现有分组的 `methods` 里增加一行方法名即可。
例如，假设在 SyncService 实现了 `contract_probe(prefix: &str, page_size: u32)`，
将下面一个条目加入 `ordinary()`，两端都能得到 `contractProbe(prefix, pageSize)`。

```rust
Group::new("services/sync.rs", "sync", "SyncService")
    .methods(quote!(contract_probe;))
```

这段示例仅用于说明，生产接口中没有探针。新增 DTO 仍需保证类型可在两端表达。
不允许直接把带凭据的模型或需要授权的目录作为普通方法暴露。

已有书签添加声明为 `add_reader_bookmark as reading_add_bookmark via add_for_library push;`。
第一个名称是 Core 方法。`as` 保留移动名称，`via` 指定桌面服务方法，`=>` 可以覆盖桌面命令名。
`push` 仅在写入成功后触发，`required` 要求显式书库 ID。需要桌面专用行为时，
`adapted` 保留已有服务实现，`custom` 保留独立命令。名称一致的普通方法省略这些修饰。

下载状态和文件状态使用 Core 的 `uniffi::custom_type!`。四个同步枚举在 FFI 方法内校验，
使非法输入仍返回 `CoreFfiError::Sync`。闭集派生 `strum::VariantArray`，开放的文件状态用
`EnumIter` 列出已知值，未知值仍可原样往返。为现有枚举增加成员只改 Core，再运行生成命令。
同步任务进度另含取消和失败阶段，保留字符串字段，普通阶段复用 Core 的 Serde 值。

## 新增接口的操作步骤

1. 先在 Core 定义用例。共享输入和结果参考 [CharacterSource](../../my-reader-core/src/models/narration.rs)。
   保持字段名和可空性兼容。为桌面保留类型名时用 Serde 容器重命名。
2. 双端普通调用在[共享清单](../../my-reader-core/bindings/src/exports.rs)选择一次。
   确实只供移动使用的纯值函数可参考 [catalog_validate_library](../../my-reader-core/src/api/catalog.rs)。
   平台资源交给适配器管理。
3. 移动端有两个及以上业务参数的函数会自动获得具名参数入口，可直接从 `my-reader-core/src/generated/named` 导入。
   [生成脚本](../../my-reader-mobile/modules/my-reader-core/scripts/generate-named.mjs)只读取 UBRN 输出，
   按原参数顺序生成调用，用 `Parameters` 推导字段。需传 AbortSignal 时直接调用位置参数接口。
4. 运行 `pnpm bindings:generate`，审查 TS 形状、事件名和原生入口。普通命令直接从生成 API 调用。
   只有涉及权限、缓存、业务投影等特殊语义时才增加平台代码。Demo 有对应场景时补上模拟行为。
5. 运行 `pnpm bindings:check`、`pnpm qa`、`pnpm test:unit` 和 `cargo test --locked --workspace`。
   修改移动导出后还需重建原生库和消费应用，见[开发指南](../DEVELOPMENT.md)。

例如新增一个可空的人物来源字段，只更新 Core 记录和需要填写该字段的构造点。
不再维护移动 Record、桌面 DTO 或三份逐字段转换。编译检查 Rust 构造点，
两端生成比对检查提交产物，平台测试验证读写语义。

## 实施记录

本次采用 UniFFI 0.31.0、UBRN 与 `@ubjs/core` 0.31.0-8、Tauri 2.13.1、tauri-specta rc.30、
Specta rc.29 和 specta-typescript 0.0.16。升级时需一起检查锁文件、桌面 WebDriver 插件和 JS 服务。
固定事件与普通命令分别由生成的 `events`、`commands` 提供。保留动态下载事件及流式取消逻辑。

- 桌面书库变更由 Core 持久化。异步操作返回后在状态锁内读取最新登记，只发布书库列表和活动库 ID，
  保留期间发生的偏好、数据源和选中项变更。切换书库和写入数据源也不再回写整份旧快照。
- 创建、打开、书目、元数据刷新、同步、上传和通用存储共用托管目录约定。容器固定为配置旁的
  `libraries/<id>`，注册时拒绝其他托管根目录。iOS 外部书库允许系统书签重新解析到绝对路径。
- `get_tts_provider_capabilities` 和 `get_tts_change_usage` 由共享清单生成两端入口。
  移动端 TTS 用量查询收到的 `bookId` 为 bigint，服务层转换为安全整数后交给现有 UI。
- `CatalogContext` 在系统授权范围内构造。`LibraryAccess` 单向传入临时凭据和授权目录，
  签名 URL 与必要的请求头仍可传给系统下载服务。
- [书库生命周期](../ARCHITECTURE.md#书库的登记与移除)由 Core 管理。移除时先排空在途写入，
  再关闭数据库、清理桌面派生缓存、隔离应用容器并提交登记变更。配置写入失败时回滚。
  启动时根据登记恢复或清理按 ID 隔离的目录。旧版 `.removing-*` 缺少可靠归属，自动恢复会跳过它们。
  运行期间配置丢失时，桌面偏好写入和移除书库均返回错误。
- 移动端按下载尝试区分回调。取得凭据后复核来源和路径，取消、超时或移除时等待原生停止，
  停止失败时保留任务以便重试。移除 OneDrive 数据源后，旧授权请求不能回写令牌。
  移动书籍写入和计数刷新分开完成，
  计数刷新失败时保留成功的写入，后续刷新或同步校正计数。

在隔离副本中分别制造 TS 字段和 CMake 注册差异，检查命令均拒绝旧产物并保持文件内容不变。
iOS 和 Android 的开发包在临时模拟器上验证了书籍导入、删除、注销后旧查询、流式回调、取消和 JS 重载。
流式测试使用本地响应，设备验证不涵盖真实云服务或生产环境长时间运行。

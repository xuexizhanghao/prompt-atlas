# Prompt Atlas V0.7.1 · Windows Docker 部署

## 安装

本版包含图库、22/218 标准分类、图片详情、结构化工作台以及 OpenNana GitHub / 网站双渠道采集。部署包与知识库备份文件名带版本号，可与以前版本分开存放。首次安装使用 Docker Desktop 的 Linux 容器模式，Windows 主机不需要另外安装 Node.js 或 Python。

1. 安装、启动 Docker Desktop，使用 WSL 2 / Linux containers 模式。
2. 解压部署包到本地目录，例如 `D:\PromptAtlas`。不要从 ZIP 内直接运行。
3. 如果迁移原知识库，在第一次启动前将知识库备份 ZIP 解压到同一个目录，确保得到 `data/atlas.sqlite` 和 `data/import-sources/`。
4. 双击 `start-windows.cmd`。首次通过 Docker 构建，需要能访问 Docker Hub 的 Node 镜像；启动成功后自动打开浏览器。默认地址 http://localhost:8765/。
5. 双击 `stop-windows.cmd` 停止服务；数据库不会删除。

## 构建失败 / 端口占用 / 启动失败

`start-windows.cmd` 会分别提示：Docker 未安装、未启动、Compose 过旧、端口被占用、镜像构建失败、容器不健康（并自动打印最后 30 行日志）。

- **构建失败（连不上 Docker Hub 或 Debian 源）**：在 `.env` 填镜像源后重新运行，例如 `ATLAS_NODE_IMAGE=docker.m.daocloud.io/library/node:24-bookworm-slim`、`ATLAS_APT_MIRROR=mirrors.aliyun.com`；也可在 Docker Desktop 设置里配置 registry mirror 或代理。留空则用官方源。
- **端口被占用**：修改 `.env` 的 `ATLAS_PORT`（如 8766）。
- **数据库位置**：为避免 Windows 绑定挂载上 SQLite 极慢（实测 7.0 s 对 0.05 s），数据库存放在 Docker 命名卷 `prompt-atlas-data`。首次启动会把 `data/` 里的知识库导入卷一次，之后 `data/` 不再被使用；用 `backup-windows.cmd` 导出备份到 `backup\`。

## 数据与密钥

- 私有部署包中存在原本的 `.env`（含 API Key），不应提交 Git、分享或上传；ZIP 未加密，请妥善保管。无需再次输入密钥；非私有部署包仅有配置模板，需要自行填写。
- 系统包与数据库备份独立。数据库包含已保存图片、提示词、结构化片段、已有向量及工作流（若来源提供）；来源采集文件随库迁移。
- 已经运行过的目标实例：**先停止容器并备份目标 data 目录**，再将备份解压至空的 data 目录；不要将快照覆盖运行中的数据库，也不要保留旧 sqlite-wal / sqlite-shm 文件。
- 启用自动向量索引时，新片段可能在服务启动后调用配置好的 Embedding API，产生用量。
- 修改 `.env` 的 ATLAS_PORT 可更换端口。原配置仅绑定本机 127.0.0.1。

## 更新及重新导入

从 V0.7.0 原地升级：先双击旧目录的 stop-windows.cmd，备份 data 目录和 .env 文件。将新版本 Windows-Deploy-NoKeys.zip 解压到原部署目录，允许同名程序文件覆盖；该 ZIP 不含 .env、data 目录及数据库，不会覆盖已有知识库或 API Key。不要使用 Private 包覆盖已有 .env（它适合新的部署）。

在 PowerShell 打开原部署目录执行：
```powershell
docker compose -f compose.yaml -f compose.windows.yaml up -d --build --wait
```

已运行采集脚本并拥有完整验证目录时，可在安装了 Node.js 24 的主机执行：
```powershell
node scripts/import-collected.mjs --dry-run
node scripts/import-collected.mjs --apply
```
脚本先备份正式数据库，再验证采集记录与图片校验和；原文重复记录跳过。采集目录必须位于 data/civitai-validation/。数据库备份并不包含整个验证目录。

Windows 的实际部署仍需在目标机器验证；本包不含 Docker Desktop 安装程序或预构建镜像。

## 整理老数据

更新到带有整理功能的版本后，第一次运行 `start-windows.cmd` 会自动整理一次老数据：先备份到 `backup\`，再执行整理，完成后做标记，以后启动不再重复。备份或整理失败时，数据保持原样，服务照常启动，下次启动会再试。

- 标签统一为中文，合并同义词，例如 woman、少女 都改为“女性”，去掉“人物”“person”这类泛词
- 按新规则重新归类，识别“不要什么”的负向描述
- 删除网页按钮文字、单独编号和小标题这类碎片
- 原始提示词、图片、手动归类和 AI 归类的结果都不改动；收藏的片段会更新标签，但不会被删除

**让 AI 处理剩余部分（可选）**：双击 `organize-ai-windows.cmd`。它先显示还有多少条规则认不出、需要多少次请求，输入 Y 后才会把片段文字发送给 `.env` 里配置的解析服务，会产生用量。中途停止后再次运行会接着处理。

手动查看或执行（在部署目录，使用 PostgreSQL 时）：

```powershell
docker compose --env-file .env --env-file .env.postgres -f compose.yaml -f compose.windows.yaml -f compose.postgres.yaml run --rm app node scripts/organize.mjs
```

不加参数只预览。恢复到整理前：停止服务后，用 `backup\` 中对应时间的备份还原。

## 分析重复片段

统计有多少片段完全相同、写法接近或意思相同，供决定合并规则时参考。命令只读：不写数据库，不生成文件，不调用外部接口。

- 文字报告：`docker exec prompt-atlas-app-1 node scripts/analyze-duplicates.mjs`
- 显示更多样例：加 `--examples=30`
- 调整门槛：`--text=0.8`、`--semantic=0.92`，数值越低归组越多，也越容易误合并

“意思相同”依赖已建好的向量索引，没有索引时会跳过。默认最多比较 8000 条，可用 `--semantic-limit` 调整，数值翻倍时耗时约为四倍。

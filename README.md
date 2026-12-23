# Prompt Atlas · 个人绘画提示词知识库

一个本地优先的文生图提示词管理工具。将优秀的完整提示词保留在 SQLite 中，拆解成可复用的描述片段，并通过类别、标签、关键词及同义词检索，组合成新提示词。

## Docker Compose 启动（推荐）

需要启动 Docker Desktop（Mac）或 Docker Engine，并安装 Docker Compose V2。Node.js 及应用运行环境均在容器内，无需宿主安装 Node.js。

```bash
docker compose up -d --build --wait
```

浏览器打开 http://127.0.0.1:8765 。

```bash
docker compose ps
docker compose logs -f app
docker compose down
```

修改代码后重新执行 `docker compose up -d --build --wait`。如果宿主端口冲突，执行 `ATLAS_PORT=8766 docker compose up -d --build --wait`，然后访问 http://127.0.0.1:8766 。也可将 `.env.example` 复制为 `.env` 后修改端口。

SQLite 数据和效果图保存在宿主机 `data/atlas.sqlite`，通过绑定挂载保留既有知识库。容器重建、升级、停止或执行 `docker compose down` 不会删除知识库。备份时先停止容器，再复制整个 `data/` 目录；也可在界面导出 JSON。不要同时启动 Docker 容器和直接运行 Node 服务来操作同一数据库。初次打开时为空库，可以点击载入示例。示例未经过实际出图验证。

容器内部监听所有接口，宿主端口只绑定 127.0.0.1，避免在局域网公开知识库。容器以当前 Mac 用户 UID 501、GID 20 运行，允许向挂载的数据目录写入。若在其他 Linux/macOS 主机部署，使用以下命令匹配宿主用户权限。

```bash
ATLAS_UID=$(id -u) ATLAS_GID=$(id -g) docker compose up -d --build --wait
```

首次构建需要可拉取 Node 基础镜像，后续无需安装应用第三方依赖。

### 镜像仓库不可用时：复用本地镜像开发

如果 Docker Hub 或镜像加速器无法下载 Node 基础镜像，而本机已经有之前成功构建的 `prompt-atlas:local` 镜像，可执行：

```bash
docker image inspect prompt-atlas:local --format '{{.Id}}'
docker compose -f compose.yaml -f compose.local.yaml up -d --no-build --pull never --wait
```

这个模式将项目的 server、src 和 package.json 只读挂载到现有容器内，不重新构建或拉取镜像。原有数据库挂载、环境变量、端口及安全设置不变。修改后端代码后需要重启该容器：

```bash
docker compose -f compose.yaml -f compose.local.yaml restart app
```

若本地镜像不存在，则必须先恢复镜像仓库连接并正常构建。此模式只适合兼容已有 Node 运行时的源代码更新；修改 Dockerfile、Node 版本或系统级依赖后，仍应重新构建标准镜像。恢复网络后执行 `docker compose up -d --build --wait` 即可切回标准部署。


## V0.6.0 MCP / Codex 接入

在原服务端口新增只读 Streamable HTTP MCP，地址 `http://localhost:8765/mcp`。无需新增容器、模型 API 或 npm 依赖。启动后在本机终端注册：

```bash
codex mcp add prompt-atlas --url http://localhost:8765/mcp
codex mcp list
```

可查询知识库、检索描述、查看完整原文和参考图，并按需求生成有来源的提示词草案，或使用片段 ID 精确组合正负向提示词。详情见 [MCP / Codex 使用指南](docs/MCP.md)。

V0.3–V0.5 已增加持久化批量入库、ComfyUI PNG/JSON 导入与工作流复用、Civitai 链接导入、自动向量索引、双语概念检索、相似原文非破坏性归组与本地提示词推荐。详见 [开发记录](docs/DEVELOPMENT.md)。

## 基础功能（v0.1–v0.6）

- 原始提示词、标题、来源和可选效果图入库。标题留空时，在同一 DeepSeek 解析请求中自动生成简洁中文标题；模型不可用或标题异常时由本地规则生成。手动标题优先。
- 规则化拆解预览、分类调整、原文位置一致性校验。
- 18 类视觉描述分类、关键词标签、同义词扩展及分类筛选。
- 完整原文的哈希去重、收藏和删除。
- 片段添加、移除、调整顺序、编辑、复制、浏览器工作台状态持久化。
- JSON 数据导入与导出。导入以事务合并，重复原文跳过，保留原有收藏、元数据及图片。
- 可选 OpenAI 兼容大模型解析，文本原文覆盖校验、超时与自动回退。
- 中文及英文规则解析，结构化部位、名称、标签及属性编辑。
- 可选 Embedding 检索，余弦相似度与 RRF 混合排序，索引按模型隔离并在片段修改时失效。
- 明确左手/右手查询排除显式相反方向，提供本地关键词跨语言同义词扩展。
- SQLite 持久化，原始提示词删除时级联清理片段。

## 配置云端 API（推荐）

项目默认推荐 DeepSeek 解析和阿里云百炼 Embedding。无需安装 Ollama 或下载模型。配置保存在本地 `.env`，不要提交密钥。未填写 API Key 时相应功能不会调用服务商，关键词与规则解析仍可离线使用。

若不存在 .env，复制模板（已有文件请直接编辑）。

```bash
cp .env.example .env
```

默认配置如下，分别填写自己的两个 API Key。

```dotenv
ATLAS_AI_ENABLED=1
ATLAS_AI_BASE_URL=https://api.deepseek.com
ATLAS_AI_API_KEY=
ATLAS_AI_MODEL=deepseek-flash
ATLAS_EMBED_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
ATLAS_EMBED_API_KEY=
ATLAS_EMBED_MODEL=qwen3.7-text-embedding-flash
ATLAS_EMBED_BATCH_SIZE=20
ATLAS_AI_TIMEOUT_MS=30000
```

- DeepSeek API Key 从 [DeepSeek 控制台](https://platform.deepseek.com/) 获取。
- 阿里云百炼 API Key 从 [百炼控制台](https://bailian.console.aliyun.com/) 获取；示例使用北京地域的兼容端点，也可在控制台复制业务空间专属端点。密钥、地域、模型必须匹配。
- 两套 API 配置相互独立，不会把 DeepSeek 的密钥发送给百炼，也不会把百炼的密钥发送给 DeepSeek。
- 使用 DeepSeek 官方端点时，解析请求启用 JSON 输出、关闭思考模式；源文一致性验证和规则兜底仍然有效。
- 使用百炼 Qwen3.7 Embedding 时单批最多 20 条；切换 text-embedding-v4 时自动限制至 10 条。其他兼容供应商的批量上限可修改 ATLAS_EMBED_BATCH_SIZE。
- 保存后执行 `docker compose up -d --build --wait`，在知识库点击「测试 API 连接」；测试仅使用固定示例，不提交知识库数据，也不生成索引。
- 启用解析 API 后，录入时解析预览/保存会提交原始提示词文本。模型输出必须按原文顺序覆盖所有非空白、非标点字符，失败回退规则解析。模型分类、标签、属性仍可能有误，可人工编辑。
- 启用 Embedding API 后，默认在后台补建缺失索引，也可关闭自动索引并手动点击「建立向量索引」。输入自然语言搜索后，点击「混合检索」调用查询向量 API；没有索引或请求失败时回退本地关键词。
- 只有启用并配置模型才会发送相关文本。图片不会发送到模型。向量保存在本地 SQLite；模型 ID 或端点变化时不会复用旧向量。
- 当前向量相似度使用全量精确计算和余弦阈值 0.35，RRF 融合最多 100 个结果，适合个人项目早期规模，阈值应基于实测校准。

官方接口文档：[DeepSeek Chat API](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/)、[百炼 Embedding OpenAI 兼容接口](https://help.aliyun.com/zh/model-studio/embedding-interfaces-compatible-with-openai/)。

## JSON 备份恢复

在知识库左侧点击导出或导入备份。导入只新增未存在的原文，整批事务提交，失败全量回滚。支持旧版 JSON 格式。备份 JSON 不包含可重建的向量索引，导入后会自动补建索引（开启自动索引时）。单文件上限 32 MB，更大知识库建议停机后备份、恢复整个 data 目录。数据库从 V0.1 升级时自动增量迁移，不需要清空已有数据。

## 项目结构

```
Dockerfile          应用镜像构建与测试阶段
compose.yaml        容器编排、端口、数据库挂载与健康检查
server/index.mjs    服务入口
server/handler.mjs  HTTP 请求处理与静态资源服务
server/mcp.mjs      本地只读 MCP 协议与工具
scripts/mcp-check.mjs 运行中 MCP 服务只读联调
server/store.mjs    SQLite 数据访问
server/batch.mjs    持久化后台批处理
server/civitai.mjs  Civitai 公开图片元数据提取
server/indexer.mjs  自动向量索引任务
server/comfy.mjs    ComfyUI PNG / 工作流元数据解析
server/parser.mjs   本地解析、分类与搜索
server/ai.mjs       模型配置、原文校验、解析回退与 Embedding
server/search.mjs   向量相似度与混合排序
server/concepts.mjs 中英文视觉概念及方向证据
server/recommend.mjs 相似原文与可追溯片段推荐
benchmarks/retrieval.mjs 固定检索回归样例
src/index.html      应用结构
src/styles/         设计令牌（tokens）、基础控件、布局、组件与弹窗样式，支持深浅主题
src/app.js          应用交互与列表渲染
src/collector-panel.js 网站采集面板
src/dom.js / feedback.js / motion.js / layout.js / theme.js / icons.js  DOM 工具、提示与确认、动效、抽屉与快捷键、主题、图标
tests/              自动化测试
data/               本地数据库（不提交）
docs/               开发记录
```

## 测试

```bash
docker build --target test .
```

开发时也可以通过 Node.js 22.13+ 执行 `npm test`。

已验证 58 项自动化测试，包含原文片段校验、动作依赖、方向过滤、跨语言检索、去重、收藏、级联删除、持久化、旧库迁移、备份事务回滚、模拟 AI 接口与向量索引完整流程、跨来源防护及 UTF-8 分段处理。模型测试使用模拟响应，未对实际模型服务联调。当前执行环境无法访问 Docker daemon，因此 Compose 配置已校验，容器实际构建、健康检查与浏览器端到端尚未验收。

## 后续路线

1. P0：真实提示词样本集、不同语言和模型的解析准确率及检索召回评估。
2. P0：完整 LLM 意图规划、远程 Rerank 与独立质量评估。
3. P1：更精细的动作对象、方向和光影属性、片段相似度去重及冲突检测。
4. P1：图片解析、以图搜词、生成模型评价。
5. P2：提示词组合 Agent、模型适配和浏览器收藏入口。

当前模型解析需要用户配置真实服务，关键词检索和规则解析不能覆盖所有复杂视觉语义。图片原始数据仍在 SQLite；描述列表仅返回图片 URL，以降低重复传输。大型知识库可后续拆分独立图片存储、全文/向量索引。

## Civitai 采集与隔离验证
参见 [Civitai 采集验证](docs/CIVITAI-VALIDATION.md)。支持 100 条真实公开 PG 样本的采集、测试结果持久化与 8766 独立预览。模拟数据与真实采集严格分离。

### Krea 2 热门作品采集
见 [Krea 2 热门采集说明](docs/KREA2-COLLECTION.md)。

### ZZAI 提示词画廊采集
见 [ZZAI 采集试验](docs/ZZAI-COLLECTION.md)。

### 采集任务列表（多任务并发）
「网站采集」弹窗现在是任务列表：每次点击「添加并开始采集」都会新建一个独立任务，可同时运行多个任务/来源（默认上限 5 个，每个任务独立进度、独立停止，最近 30 条历史保留在列表中）。接口：`GET /api/collections` 返回全部任务，`POST /api/collection` 新增任务，`POST /api/collection/cancel` 传 `{id}` 停止单个任务（不传则停止全部）。

### Civitai 在线模型说明

「Civitai 在线模型」页会在每个 LoRA 下说明用途、类型、建议强度和是否需要触发词，详情里可以看作者说明原文并复制触发词。

- 没有配置 AI 时，用途按名称和标签推断；建议强度只取作者写明的数值，并附原文。
- 配置 `ATLAS_AI_*` 后，可勾选「自动整理中文说明」。公开的模型名称、标签和作者说明会发送给所配置的 AI 服务，每 4 个模型调用一次，会产生用量；结果存入数据库，作者修改说明后才会重新整理。

### Civitai 网页批量采集

顶部「Civitai 采集」可配置新增目标、最大扫描页数（均可填写正整数）、排序、时间范围、基础模型、PG/PG-13 公开内容限制及 ComfyUI 确认策略。点击开始后后台逐页获取；只有正式库成功新增的图片才计数。已有 Civitai ID、完全相同的提示词或相同图片字节指纹均跳过，继续下一候选。首次采集会为旧图片补建 SHA-256 指纹；关闭窗口仍继续，容器重启会结束任务，但已保存记录保留。源数据、提示词和可用工作流保存至 data/import-sources/civitai-web/，图片保存至 SQLite。采集使用本地规则解析，已启用自动索引时会调用 Embedding API。

若容器访问 Civitai 失败，可在 .env 中配置可访问的代理：
```dotenv
ATLAS_HTTPS_PROXY=http://host.docker.internal:7890
ATLAS_HTTP_PROXY=http://host.docker.internal:7890
```
端口仅示例，请替换为实际代理监听端口，并确保代理允许 Docker 容器访问；不使用代理时留空。修改配置后重建容器。

### ZZAI 网页采集

「网站采集」支持 Civitai / ZZAI 切换。ZZAI 按公开归档分页或指定公开作品链接采集，支持新增目标（1–100）、起始页、扫描页数（1–20）、模型文本筛选及中文/英文偏好。保留两种语言原文以及源 HTML，跨来源三层去重。详细说明见 [ZZAI 采集](docs/ZZAI-COLLECTION.md)。本次增加 Python 3 容器依赖，需要执行带 `--build` 的 Docker Compose 更新命令。

## V0.7.0 — 图库、标准分类和结构化工作台

本版本根据 V0.6 原型实现，详见 [版本说明](docs/V0.7.0.md)。现有数据库保留，已有数据按规则即时匹配标准分类，不会自动调用收费 API 重解析。


### OpenNana 双渠道采集

网页「网站采集」选择 OpenNana，可切换 GitHub 公开数据集和网站公开详情，
重复案例不会占用新增目标。宿主网络采集、正式写入命令与网站访问限制见
[OpenNana 采集说明](docs/OPENNANA-COLLECTION.md)。

### V0.7.1 Windows 原地升级

采用无密钥部署包覆盖原程序目录中的代码与配置模板，保留原 .env 和整个 data 目录。停止旧服务后解压覆盖，再双击 start-windows.cmd 重新构建镜像。

# ZZAI 画廊采集试验

## 先采 3 条，使用公开详情页
在 Mac 项目根目录运行：

```sh
node --use-env-proxy scripts/collect-zzai.mjs --limit 3
```

需求：Node.js 22.13+（--use-env-proxy 需要支持此选项的版本，本机 Node 26 支持）和 Python 3.8+（只使用标准库）。无需安装第三方包。容器镜像不一定提供 Python，因此先在 Mac 本地执行。试采使用三条已查到的公开图片详情页（旅行海报、咖啡壶产品海报、护肤品俯拍广告），不触发生成 API、不使用登录态、不扣模型费用。

采集前自动读取站点及图片域名 robots.txt，按爬虫匹配规则判断是否允许；404/410 表示没有 robots 文件，401/403/429/5xx 或网络错误立即停止。仅使用明确允许的 HTTPS 主机并限制重定向，默认请求间隔至少 1.2 秒，同时尊重 Crawl-delay。请确认网站使用条款及作品授权允许你的个人收藏用途，不要未经授权转发或商业分发。

## 保存与查看
独立目录 `data/civitai-validation/zzai/`：
- images/：图片原始文件，最大 5 MiB。
- source-data/：公开详情页面原始 HTML（保存为 .html.txt，不执行脚本）。
- prompts/：中英文提示词 JSON，有哪个语言保存哪个，不自行翻译或补全。
- records/：原始文件引用、SHA-256、作品标题、来源网站及模型、标签。
- atlas.sqlite：图片、主提示词（优先中文）、模型和来源的独立可检索数据库；另一种语言保存在生成元数据及 prompts/ 中。
- validation.json：采集、验证及失败报告。未取得则保留 0 条，而非模拟填充。

成功后切换独立预览容器：
```sh
ATLAS_VALIDATION_SET=zzai docker compose -f compose.validation.yaml up -d --no-build --pull never --wait
```
进入 http://localhost:8766/。原正式库和现有 Civitai 验证库均不修改。暂未提供直接在 UI 中下载原始 HTML 的按钮。

## 扩展方式
首次试采成功，再对公开归档进行小批量扫描：
```sh
node --use-env-proxy scripts/collect-zzai.mjs --archive --start-page 2 --max-pages 3 --limit 10
```
也可传入 `--url https://www.zzai.app/prompt-gallery/具体作品ID`（支持多个 --url）。仅保留明确标注为图片的详情页，跳过视频、不完整提示词及不支持图片域名。重复执行复用已存记录并去重。网页结构或图片 CDN 改变可能要求调整解析器，不尝试绕过访问限制。

## 已验证与待验证
全量自动测试 76/76 通过，其中 5 项 ZZAI 模拟回归，覆盖 HTML 解析、中英文、主图保存、入库、续采和 robots 拒绝。实际运行发生 EPERM（当前执行环境无法连接 www.zzai.app），保存真实验证报告，0 条下载。静态公开详情页已经核实存在，但真实 HTML 解析和图片 CDN 下载仍需从 Mac 终端试运行。

## 网页正式采集（新增）

更新镜像后，在正式环境 http://localhost:8765/ 点击「网站采集」→「ZZAI（真真）」：
- 新增目标 1–100 张；起始页默认 2；每次最多扫描 1–20 页，默认 10。
- 可填入基础模型名称，按公开详情中已标注的模型文本不区分大小写进行包含匹配；未填则不限制。
- 选择优先中文或英文，缺少所选语言时保留另一语言；两种原文均可在详情查看。
- 可粘贴至多 100 个公开作品链接，每行一个；此模式仅访问这些作品，不扫描归档。
- 正式库在下载图片前检查作品 ID（兼容 ZZAI 域名别名）与提示词，在入库前再检查图片 SHA-256；跨网站重复也会跳过。仅实际成功新增计入目标。
- 原始 HTML、中英文提示词及采集记录存于 data/import-sources/zzai-web/，图片存入 SQLite。网站未公开提供的工作流不会伪造。不会调用 ZZAI 生图服务。
- Civitai 与 ZZAI 共用后台任务管理器，同一时间只运行一个采集任务，停止后保留已入库内容。关闭窗口仍可后台执行，容器重启会中断当前任务。
- Dockerfile 已增加 Python 3 标准库运行环境，首次更新必须重新构建镜像。

```sh
docker compose -f compose.yaml -f compose.local.yaml up -d --build --force-recreate --wait
```

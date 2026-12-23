# Krea 2 热门图像采集 (100 条)

## 采集方式
在 Mac 终端进入项目，运行（使用已经在本机配置并能访问 Civitai 的代理）：

```sh
node --use-env-proxy scripts/collect-krea2.mjs --limit 100
```

默认直接使用官方公开 REST 图片接口的参数：Most Collected、Year、Krea 2、PG/PG-13 (browsingLevel=3)、image、withMeta=true。对返回内容再次检查模型与浏览级别，不进入非公开内容。默认最多 100 页、每次请求间隔 1 秒，5 MiB 原始图片上限。没有公开正向提示词且无法从 PNG 元数据提取的作品不会入库。

ComfyUI 优先：公开 REST 没有 Tools 筛选参数，因此不声称完全复现网站的内部 Tools 筛选。在每个服务器按收藏排序的页面中，优先处理公开元数据已经声明 ComfyUI 或含有效工作流图的候选；保留其他符合条件的样本。实际图片下载后再次检查 PNG 元数据。正向提示词中仅出现 ComfyUI 一词不作为证据。输出 `comfyui_status` 与 `comfyui_evidence`。这不是全局 ComfyUI 排名。仅在有工作流图时保存工作流，不生成假的图。

若只想采集能确认的作品：
```sh
node --use-env-proxy scripts/collect-krea2.mjs --limit 100 --require-comfyui
```
严格模式是单独的数据集 krea2-top；默认优先模式为 krea2-top-all。重复执行复用已存记录，不覆盖既有 live 数据集。没有达到 100 时按实际数量保留并报告失败。

## 持久化
默认目录 `data/civitai-validation/krea2-top-all/`：
- images/：原始下载的图片（未重新编码）。
- source-data/：官方 API 每条 item 的完整 JSON 内容，包括未规范化的元字段。
- prompts/：原始正负提示词 JSON 及来源。
- workflows/：可提取的工作流 JSON（有则保存）。
- records/：规范化记录，引用原始文件并保存 SHA-256。
- atlas.sqlite：独立可检索数据库，包含图片、提示词、生成参数、可取得的工作流及工具确认标记。
- collection.json、validation.json：采集统计、文件/数据库一致性验证及失败原因。
- preview.html：本地预览。

完成后启动/切换验证容器：
```sh
ATLAS_VALIDATION_SET=krea2-top-all docker compose -f compose.validation.yaml up -d --no-build --pull never --wait
```
访问 http://localhost:8766/ 查看。不要覆盖 data/atlas.sqlite（正式库），现有 live 100 条也不会被覆盖。原始来源 JSON 及提示词文件在上述目录，网页现有生成参数页不提供原始 JSON 的单独下载按钮。

## 当前验证
71 项自动测试通过，包括排序字段、PG/PG-13 检查、ComfyUI 优先/严格模式、元数据文件及工作流回读。
当前执行环境发起真实采集返回 EPERM，已保存 0 条及失败报告；请在之前已成功采集的 Mac 终端执行命令。

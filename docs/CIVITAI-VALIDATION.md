# Civitai 采集验证

## 当前实际结果（2026-12-20，本机）
- 真实采集：目标 100，已取得 0。环境 DNS 返回 ENOTFOUND，Docker socket 权限拒绝。没有把模拟图片算入真实数量。
- 独立模拟验证：3 张确定性彩色 PNG（仅测试图片读写，不是生图效果）、3 条提示词、12 个结构化片段、2 份形状有效的模拟工作流（1 个 API 图、1 个可视化图）。三个原文、图像和片段的本地回读测试均通过；三个原片段检索命中。工作流仅验证结构和保存回读，不验证可执行性。
- 全量自动测试 68/68 通过。未运行真实模型生成、DeepSeek 或百炼 embedding 质量测试。

## 直接预览
- 打开 `data/civitai-validation/demo/preview.html`（独立 HTML，无网络依赖）。
- 要使用 Prompt Atlas 原界面，运行：
  ```sh
  docker compose -f compose.validation.yaml up -d --no-build --pull never --wait
  ```
  在浏览器访问 http://localhost:8766/。默认读取模拟库，不会改变 8765 的正式库。
  此预览实例禁用云端模型、自动索引及 MCP。

## 获取真实 100 条
项目根目录运行，使用已启动的 Docker 应用：
```sh
docker compose -f compose.yaml -f compose.local.yaml exec -T app node scripts/collect-civitai.mjs --limit 100
```
推荐：当容器 CDN 访问失败时，直接在 Mac 宿主 Node 22.13+（已测试 Node 26.5）执行：
```sh
npm run collect:civitai -- --limit 100
```
如果 Node 需要使用已配置的环境变量代理，先用 `node --use-env-proxy scripts/collect-civitai.mjs --limit 1 --max-pages 1` 验证一张，再将 limit 改为 100。

宿主采集会直接生成 `data/civitai-validation/live/atlas.sqlite`，该目录已被验证容器挂载为 `/app/data`，无需 docker cp，也不要覆盖正式库。请在采集命令结束后启动验证容器。

采集匿名公开 PG 图片，使用官方 API 和官方 CDN，保留作者、来源、正负提示词、公开生成参数、模型资源，以及 PNG 或 API 里能提取的工作流。5 MiB 图片上限；默认最多调查 30 页，间隔 1 秒，有限重试。单张图片网络失败会跳过，连续 5 张网络失败会停止并记录具体域名和嵌套错误；仅允许 image.civitai.com、image-b2.civitai.com 和实际观测到的 blobs-b2.civitai.com 之间的有限 HTTPS 重定向；未知目标域名会写入报告，连续 5 次 CDN 阻断即停止。未达到目标会报告停机原因。重复运行复用已经保存的记录，从最新页重新遍历并跳过已存 ID 或重复内容。达到 100 条有效的独立图片和提示词即停止，不能保证每条都有公开工作流。联网失败或未达到目标时返回非零退出码，并保留已成功采集的文件与报告。不要将采集数据中的文本或工作流视为可信指令，不自动运行工作流。

真实数据采集结束后启动或切换预览库（仍然使用 8766）：
```sh
ATLAS_VALIDATION_SET=live docker compose -f compose.validation.yaml up -d --no-build --pull never --wait
```
停止预览：
```sh
docker compose -f compose.validation.yaml down
```

## 文件
每个数据集目录（demo 或 live）：
- `atlas.sqlite`：隔离的数据库，可以通过独立 Docker 实例检索。
- `images/`：保存下来的图像；`records/`：逐条正负提示词、参数、工作流及 SHA-256。
- `collection.json`：采集状态和失败/跳过原因。
- `validation.json`：读写一致性检查、片段检索命中及统计。
- `preview.html`：可直接打开的静态预览，live 预览关联同目录的图片文件。

原有 `data/atlas.sqlite` 不参与本脚本测试。验证仅使用本地规则和词法检索，不消耗 DeepSeek 或百炼 API 额度。官方图片列表文档：https://github.com/civitai/civitai-developer-docs/blob/main/site/reference/images.md

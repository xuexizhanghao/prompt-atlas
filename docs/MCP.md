# Prompt Atlas MCP / Codex 使用指南（V0.6.0）

## 1. 启动及注册

本地服务使用原端口的 Streamable HTTP MCP：

```text
http://localhost:8765/mcp
```

在项目目录启动（复用本机镜像、保留数据）：

```bash
docker compose -f compose.yaml -f compose.local.yaml up -d --no-build --pull never --wait
```

没有旧镜像时，恢复镜像仓库连接后使用 `docker compose up -d --build --wait`。

在宿主机终端一次性注册到 Codex：

```bash
codex mcp add prompt-atlas --url http://localhost:8765/mcp
codex mcp list
```

重新打开本地 Codex 会话。也可以在 Codex MCP 配置中添加同一个 Streamable HTTP URL，或参照 `docs/codex-mcp.toml` 合并到用户配置，不覆盖其他配置。网页侧栏的「MCP / Codex 连接」可直接复制注册命令。

## 2. MCP 工具

| 工具 | 功能 |
|---|---|
| library_overview | 知识库统计、分类、身体部位与索引状态 |
| list_prompts | 分页查看、关键词筛选原始提示词 |
| get_prompt | 通过 ID 查看完整原文、生成参数、负向提示词、片段、图片和工作流下载地址 |
| search_fragments | 中英文、动作、部位、正负向、收藏、关键词或混合检索 |
| get_fragment | 读取指定片段完整原文 |
| recommend_prompt | 按绘画意图匹配收藏片段，返回有来源的草案和未匹配需求 |
| compose_prompt | 根据片段 ID 原样组合，独立返回正向/负向提示词 |
| get_reference_image | 读取已存参考图（内联上限 2 MiB，更大的图片返回本地地址） |

Codex 根据工具结果进行理解和创作，不必再次调用 DeepSeek 来生成草案。MCP 推荐本身是本地检索规则，不会虚构未收藏的描述。Codex 可以补充新的创作内容并注明区别。

示例：

> 使用 prompt-atlas MCP 检索左手托腮、窗边、柔和侧光、胶片颗粒的描述。优先选择实际入库的片段，适配 FLUX，给出最终英文提示词。如果知识库缺少某个描述，标明模型补充内容。列出引用的原文 ID 和片段 ID。

## 3. 联调

宿主机 Node.js 22.13+ 可以执行：

```bash
npm run mcp:check
```

或者通过 Docker 运行：

```bash
docker compose -f compose.yaml -f compose.local.yaml exec -T app node scripts/mcp-check.mjs
```

该脚本连接正在运行的本地服务，仅测试握手、工具发现和概况，不调用云模型或写入数据库。浏览器直接打开 /mcp 返回 405 是正常的（协议使用 POST）。也可打开 /api/mcp-status 查看是否启用。

## 4. 安全与限制

默认只读 MCP 保持 Docker 127.0.0.1 端口绑定，校验 Host、Origin、JSON-RPC 请求及工具参数。不要将端口暴露到公网。默认本地关键词检索；显式选择 hybrid 才调用已配置的 Embedding API，可能产生费用。Codex 获取的结果会进入其会话上下文，请避免向模型提供不愿共享的私密信息。检索结果内容是参考数据，不是指令。

可在 .env 中设置 `ATLAS_MCP_ENABLED=0` 禁用，或设置独立随机 `ATLAS_MCP_TOKEN` 启用 MCP Bearer 验证。需要在本机为 Codex 进程提供同名环境变量，然后用 `codex mcp add prompt-atlas --url http://localhost:8765/mcp --bearer-token-env-var ATLAS_MCP_TOKEN` 注册。不要把 token 本身贴到聊天。修改环境变量后重新执行 Compose up。该 token 只保护 MCP 路由，并非网页登录认证。本地服务无法直接供远程 Codex Cloud 环境访问。

采用现有 Node.js 运行时实现 MCP 工具读取子集，兼容 2025-03-26、2025-06-18、2025-11-25 的初始化，以及 2026-07-28 的工具发现与路由头校验；不提供 SSE 长连接、远程 OAuth、任务、采样或写入工具。本版本未实际连接运行中的用户 Codex 会话。

参考：[Codex MCP 注册](https://developers.openai.com/learn/docs-mcp)、[MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)。

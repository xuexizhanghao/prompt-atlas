# OpenNana GitHub 数据集采集

关联公开仓库：https://github.com/songguoxs/gpt4o-image-prompts （默认 master）。
数据文件 data/prompts.json，图像文件 images/。2026-12-21 核查：1050 个条目、1269 个图片路径。
没有付费、价格、会员字段；这不代表网站全部付费作品已公开，脚本不登录、不请求网站受限接口，跳过显式付费标记。
公开可读不代表图片或提示词统一可商用；保留原始来源链接和作者。

## 首次试验（默认仅写入隔离验证目录）
```bash
node --use-env-proxy scripts/collect-opennana.mjs --limit 100
```
可添加 --language en、--model "Nano Banana Pro"、--ref master（或完整 40 位提交 SHA）。
每条案例保存一张有效封面/示例图，保留所有原图片路径在原始 JSON 中；保存全部提示词、主/备语言、标题、作者、模型。
原文、备用提示词、作品 ID、图片 SHA256 去重，重复不计入新增目标。同一目录续采至目标总数。只有已通过校验的图片能写入验证库。

联网失败时可以在本地克隆：
```bash
git clone --depth 1 https://github.com/songguoxs/gpt4o-image-prompts.git
node scripts/collect-opennana.mjs --repo-dir ./gpt4o-image-prompts --limit 100
```
不下载图像、只检查100条元数据：
```bash
node scripts/collect-opennana.mjs --repo-dir ./gpt4o-image-prompts --limit 100 --metadata-only --dir data/opennana-metadata-check
```
元数据检查不会创建可正常导入的验证数据库。

## 验证后正式入库
```bash
node scripts/import-collected.mjs --dry-run opennana
node scripts/import-collected.mjs --apply opennana
```
正式导入仅在手动执行 --apply 时发生，会先生成数据库一致性备份。验证目录必须为默认 data/civitai-validation/opennana，完整记录、图片及原数据校验后才可导入。正式页面来源筛选自动出现 OpenNana（GitHub）。
本次仅新增 GitHub 数据集命令行导入，不涉及网站前端采集表单。

## 2026-12-21 验证记录

- GitHub 接口读取完整数据集：1050 条、1269 图片路径；无付费标志字段。
- 实际前100条数据的元数据验证：100/100；见 data/opennana-metadata-check/metadata-validation.json。
- 真实图片入隔离验证库：1/1，22 个片段；见 data/opennana-real-sample/validation.json。
- 模拟100条完整流程（包含真实格式的合成 PNG、数据库副本导入、续采及去重）通过；全量测试90/90。
- 本机沙箱直接联网返回 EPERM；剩余99张真实图片没有下载。请在正常联网的本地终端运行默认采集命令。
- 正式库只读检查：212条原文、212张图、6685片段，未写入新记录。

## 双渠道增量采集（正式库）

在「网站采集」选择 OpenNana，渠道可选 GitHub 公开数据集 / 网站公开详情。
统一来源筛选为 OpenNana；元数据包含 collection_channel、source_channels、source_urls，
原文、另一语言、封面图、源数据及提示词文件随记录保存。多示例图的地址保留在
example_images，当前数据库仍为每个案例保存一张实际主图。

GitHub 渠道每次从数据集开始扫描，目标为实际新增案例数，已存在的
ID、完整正/备用提示词或同 SHA256 图片跳过，不占配额。网站渠道只读取公开渲染的
图片详情与中英文提示词，拒绝付费/解锁内容，不使用账号、隐藏状态、未公开 API，
遵守 robots.txt；可输入公开详情链接（每行一条，至多 200 条）。留空时先从
公开图库首页发现详情链接；首页为纯客户端渲染、没有链接时，回退读取 robots.txt 公开声明的
sitemap.xml，只接受 opennana.com 的图片详情页路径（约 100 条），仍找不到则不冒充成功。
目前没有验证可用的 OpenNana 分页 API，不会自行构造分页参数。
扫描上限包含图库首页和详情页请求。GitHub 与网站的同一 ID 会合并渠道字段，
但不会覆盖既有原文、主图或原始采集文件。暂未实现感知哈希去重。

宿主机直接采集（容器不能访问外部网络时），默认隔离验证：
```sh
node --use-env-proxy scripts/collect-opennana-incremental.mjs --channel github --limit 100
node --use-env-proxy scripts/collect-opennana-incremental.mjs --channel website --limit 1 --url https://opennana.com/awesome-prompt-gallery/prompt-1050
```
验证输出至 data/opennana-incremental-validation，复跑按新增数量计算。
确认后使用 --apply 直接写入 data/atlas.sqlite（已有 Docker bind mount），例如：
```sh
node --use-env-proxy scripts/collect-opennana-incremental.mjs --channel github --limit 1050 --apply
```
避免同时运行宿主机采集与网页采集任务；正式环境建议事先备份。宿主机采集不主动触发
容器索引器，完成后可在网页建立向量索引。若使用 GitHub 仓库本地镜像，原有
collect-opennana.mjs --repo-dir 与 import-collected.mjs 流程仍受支持。

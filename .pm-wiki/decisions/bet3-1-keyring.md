# bet③.1：key 按接口域名分槽（keyring），模型列表静态 ∪ 拉取

日期：2026-11-28

## 背景
bet③ 只有一个 key 槽位，切换服务会把上一家的 key 覆盖；模型名手填，新用户不知道填什么。

## 决定
- `settings.json` 的 `llm.apiKeyEnc` → `keyring: { <主机名>: <密文> }`。槽位按 `hostOf(baseUrl)`，不按预设：自定义服务天然分开，预设换地址不用迁数据。
- 明文回退写 `plain:<key>` 前缀，密文不带前缀；启动 `migrateKeyring` 把旧的 `apiKeyEnc` / 明文挪进 `keyring[host(llm.baseUrl)]`，幂等。
- 渲染层拿 `keyMasks: Record<host, mask>`，面板按表单里的 baseUrl 查；`Settings.llm.apiKey` 仍是主进程内存里"当前配置那把"，翻译链路不动。
- 模型候选 = 预设静态列表 ∪ 该主机拉取过的列表，末项「手动输入…」兜底；拉取走 OpenAI 兼容 `GET /models`，失败不影响手填。

## 备选与否决理由
- 按预设 id 分槽：与预设耦合，自定义服务没法分；预设换域名要迁移。
- 只做静态下拉：模型半年一换代，列表必然过时。
- 只做动态拉取：方舟等不支持 `/models` 的服务会卡死，且离线不可用。

## 后果
- 删除 key 的入口暂不做（YAGNI）。
- GLM / Kimi 的默认模型未经真实 key 验证；强制思考的模型可能把 max_tokens 耗在思考上导致译文为空，验收时用真实 key 验证。

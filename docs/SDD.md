# SDD：Invoice Processing & Approval System

| 项 | 内容 |
|---|---|
| 版本 | 0.2（已确认） |
| 日期 | 2026-12-24 |
| 依据 | [PRD.md](PRD.md) 0.3 |

## 1. 架构

```
Gmail ──(轮询)── n8n（本机） ──Bearer──┐
                                       ▼
浏览器（React） ──会话 Cookie──>  Express 5 单进程
                                  ├─ API 与前端静态文件（同源）
                                  ├─ 提取 worker
                                  └─ 通知 worker
                                       │
                  PostgreSQL / PGlite ─┼─ PDF 存储（本地目录 / R2）
                                       ├─ LLM API
                                       └─ Telegram
```

worker 与 API 在同一进程，任务状态全部存在数据库里，进程重启不丢任务。

```
apps/api          路由、鉴权、worker
apps/web          React
packages/core     核对规则、金额与日期解析、状态机（纯函数，无 I/O）
packages/db       Drizzle schema、迁移、seed
packages/shared   API 与提取结果的 schema、类型
n8n/              导出的工作流（不含凭证）
eval/             发票生成与评估脚本
```

### 1.1 主要取舍

| 问题 | 选择 | 没选的方案及原因 |
|---|---|---|
| 后台任务 | 用发票表本身当队列 | 请求内同步处理：重启即丢，上传慢。Redis 或队列库：多一个依赖，本地 PGlite 不适用 |
| 并发控制 | 版本号 + 行锁 + 唯一索引，隔离级别 READ COMMITTED | 全部 SERIALIZABLE：每处都要处理重试，冲突原因难解释 |
| 给 LLM 的输入 | 后端抽取的 PDF 文字（按坐标还原行列） | 把页面转成图片传给模型：版式理解可能更好，但费用更高，且等于做了 OCR |
| 网页登录 | 服务端会话 | JWT：注销和失效处理更麻烦 |

## 2. 数据模型

约定：主键为自增 `bigint`；时间为 `timestamptz`（UTC 存储，界面按马来西亚时间显示）；金额列以 `_sen` 结尾，数量列以 `_milli` 结尾（千分之一单位），均为 `bigint`。

### 2.1 基准数据

| 表 | 主要列 | 约束与索引 |
|---|---|---|
| `users` | email, name, role, password_hash | unique(email)；check role ∈ processor, manager |
| `sessions` | token_hash, user_id, expires_at | PK(token_hash)；index(user_id) |
| `suppliers` | code, name, name_normalized | unique(code)；unique(name_normalized) |
| `supplier_aliases` | supplier_id, alias_normalized | unique(alias_normalized) |
| `supplier_bank_accounts` | supplier_id, account_normalized | unique(supplier_id, account_normalized) |
| `purchase_orders` | po_number, supplier_id, subtotal_sen | unique(po_number)；check subtotal_sen > 0 |
| `po_lines` | po_id, line_no, item_code, description, quantity_milli, unit_price_sen | unique(po_id, line_no)；unique(po_id, item_code)；check > 0 |
| `goods_receipts` | receipt_no, po_id, received_date | unique(receipt_no)；index(po_id) |
| `goods_receipt_lines` | receipt_id, po_line_id, quantity_milli | unique(receipt_id, po_line_id)；check > 0 |

### 2.2 发票

**`invoices`**

| 分组 | 列 |
|---|---|
| 状态 | status, version, checks (jsonb), checks_hash |
| 来源 | source (web/email), source_key, uploaded_by, original_filename, file_key, file_sha256, file_size |
| 提取值 | supplier_name_raw, supplier_id, invoice_number, invoice_number_normalized, po_number, po_id, invoice_date, due_date, currency, tax_sen, total_sen, bank_accounts (text[]) |
| 处理 | attempt_token, lease_until, extraction_attempts, failure_reason |
| 审批 | submitted_by, submission_seq, decided_by, decided_at, decision_reason |

约束与索引：

| 名称 | 定义 | 作用 |
|---|---|---|
| status 检查 | status 只能是 PRD 中的 6 个状态 | |
| 邮件幂等 | unique(source_key)（网页上传为 NULL） | 同一邮件附件只建一张 |
| 批准唯一 | unique(supplier_id, invoice_number_normalized) **where status = 'approved'** | 同号只能批准一次 |
| 批准完整性 | status = 'approved' 时 supplier_id、invoice_number_normalized、total_sen、decided_by、submitted_by 均非空 | NULL 不参与唯一比较，必须禁止 |
| 不能自批 | status = 'approved' 时 decided_by ≠ submitted_by，且 ≠ uploaded_by | 数据库兜底；“修改过的人”在事务中检查 |
| 查重索引 | index(supplier_id, invoice_number_normalized) | |
| 队列索引 | index(status, lease_until) where status in ('received','extracting') | |
| 列表索引 | index(status, id desc)、index(supplier_id)、index(invoice_date)、index(po_id) | |

| 表 | 主要列 | 约束与索引 |
|---|---|---|
| `invoice_lines` | invoice_id, line_no, item_code, description, quantity_milli, unit_price_sen, line_total_sen, po_line_id, po_line_manual | unique(invoice_id, line_no) |
| `invoice_anomalies` | invoice_id, code, line_no, expected, actual, diff_value, diff_unit (sen/qty_milli) | index(invoice_id)；index(code)。只存当前结果，历史在操作记录 |
| `audit_logs` | invoice_id, actor_id（NULL=系统）, action, before, after (jsonb), reason, created_at | index(invoice_id, id)。只增 |
| `llm_calls` | invoice_id, purpose, model, input_tokens, output_tokens, cache_tokens, cost_micro_usd, outcome, latency_ms | index(invoice_id)；index(created_at) |
| `notifications` | event_key, type, invoice_id（可空）, body, status, attempts, next_attempt_at, sent_at | unique(event_key)；index(status, next_attempt_at) |

**操作记录只增**：触发器拒绝对 `audit_logs` 的 UPDATE、DELETE、TRUNCATE；线上应用使用独立数据库角色，对该表只有 INSERT 和 SELECT，迁移用另一个角色。

## 3. 金额、数量与日期

- 马币以仙为单位的整数存储和计算，全程不出现浮点数。
- LLM 按发票原样返回**字符串**（如 `"RM 1,234.50"`、`"2.5"`、`"03/04/2026"`），由 `core` 解析。无法无损解析（如超过 2 位小数的金额）按提取校验失败处理。
- 行金额 = (quantity_milli × unit_price_sen + 500) ÷ 1000 取整，用 `BigInt` 计算，即四舍五入到仙。
- 单个金额设上限（1 万亿仙），保证传到前端时在安全整数范围内。
- 日期按 DD/MM/YYYY、DD-MM-YYYY 或英文月份写法解析，存 `date`。不存在的日期按解析失败处理。
- LLM 费用以百万分之一美元的整数存储，单价来自配置。

## 4. 接收

所有来源走同一个函数：

1. 限制大小 10 MB；检查 `%PDF` 文件头。
2. 用 `pdfjs-dist` 解析（禁用脚本执行，设超时）：加密、损坏、超过 10 页则拒绝。
3. 计算 SHA-256，以 `pdf/<sha256>.pdf` 写入存储。内容寻址，重复写入无害，数据库插入失败只留下一个无引用文件。
4. 插入发票（`received`）和操作记录，唤醒 worker。

### 4.1 邮件幂等

`source_key = gmail:<messageId>:<sha256>`，哈希由后端计算。`INSERT ... ON CONFLICT (source_key) DO NOTHING`；未插入时查出已有记录返回。并发请求由唯一索引裁决，不做“先查后插”。

| 响应 | 含义 | n8n 动作 |
|---|---|---|
| 201 / 200 | 新建 / 已存在，同一发票 ID | 视为成功 |
| 413 / 422 | 永久拒绝；后端写入一条通知（event_key 含 messageId 与附件序号） | 视为已处理 |
| 401 / 5xx / 超时 | 临时或配置错误 | 不打标签，下轮重试 |

### 4.2 n8n 工作流

定时（每 2 分钟）→ Gmail 查询 `has:attachment filename:pdf -label:ips-processed` → 逐个 PDF 附件 POST 到后端 → 该邮件全部附件都成功或被永久拒绝后打 `ips-processed` 标签。

- 用标签而不是“上次查询时间”，关机期间的邮件开机后仍会被查到。
- n8n 不含业务规则，只配后端地址和 Bearer 密钥。建议使用专门的收票邮箱。
- 请求超时设为 120 秒，以覆盖线上服务的冷启动。
- Google OAuth 应用若停在 “Testing” 状态，社区反馈授权约 7 天过期（[n8n 社区讨论](https://community.n8n.io/t/oauth-credentials-that-expire-quietly-google-testing-mode/330669)，未经官方文档核实）。阶段 3 开始时核实，必要时发布为 Production 并重新连接。

## 5. 提取

### 5.1 任务领取与重启恢复

worker 在启动时、上传后和每 60 秒扫描一次，用单条条件更新领取任务：

- 条件：`status = 'received'`，或 `status = 'extracting'` 且 `lease_until < now()`。
- 写入：`status = 'extracting'`、新的 `attempt_token`、`lease_until = now() + 5 分钟`、`extraction_attempts + 1`。
- 每次 LLM 调用前续租；单次调用超时 60 秒。
- 写回结果时必须匹配 `attempt_token`，过期 worker 的结果被丢弃。
- 中断过 1 次可自动重跑；再中断则置 `needs_review`，原因“处理中断”。

### 5.2 流程

1. 逐页抽取文字。任一页没有文字 → `needs_review`（“无可读文字”），不调用 LLM。
2. 调用 `InvoiceExtractor` 接口。实现有两个：云端 LLM、测试用的假实现。
3. 用 schema 校验并解析金额、数量、日期。
4. 保存提取值，运行核对，决定 `ready` 或 `needs_review`。

| 失败类型 | 处理 |
|---|---|
| schema 或解析失败、返回空白内容、输出被截断、内容被过滤 | 重试 1 次，再失败转人工 |
| 网络错误、超时、429、5xx | 退避重试 3 次，再失败转人工 |

SDK 自带重试关闭（`maxRetries = 0`），由应用控制，保证每次调用都记入 `llm_calls`。

### 5.3 提取 schema

`supplierName`、`invoiceNumber`、`poNumber`、`invoiceDate`、`dueDate`、`currency`、`taxAmount`、`totalAmount`：字符串或 null。
`bankAccounts`：发票上出现的**全部**账号（数组）。
`lines[]`：`itemCode`、`description`、`quantity`、`unitPrice`、`lineTotal`。
`isInvoice`、`containsMultipleInvoices`：布尔值，用于转人工。

schema 只在应用内定义和校验，模型接口不保证输出符合它。

### 5.4 模型配置（DeepSeek）

- 配置项：`LLM_PROVIDER`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`、各模型单价。使用 OpenAI 兼容接口；换兼容的提供商只改配置，不兼容的需新增一个实现。
- 默认模型 `deepseek-flash`；评估时同时跑 `deepseek-v4-pro`，再决定默认值。
- 输出用 `response_format: {"type": "json_object"}`。官方 [JSON Output](https://api-docs.deepseek.com/guides/json_mode) 页面只记载这种方式，因此提示词须含 “json” 一词和输出示例，并设足够的 `max_tokens`。该页说明有时会返回空白内容，按可重试失败处理。
- 关闭思考模式（`thinking: {"type": "disabled"}`，默认是开启的）以降低费用和延迟；评估中准确率不够时再开。见 [Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode)。
- 价格（每百万 token，美元，[官方价格页](https://api-docs.deepseek.com/quick_start/pricing)，2026-12-24 查阅）：

| 模型 | 缓存命中输入 | 未命中输入 | 输出 |
|---|---|---|---|
| `deepseek-flash`（高峰） | 0.006 | 0.30 | 1.20 |
| `deepseek-v4-pro`（高峰） | 0.044 | 1.32 | 3.96 |

- 非高峰为上表一半。高峰是周一至周五 UTC 01:00–04:00 和 06:00–10:00（马来西亚时间 09:00–12:00、14:00–18:00），中国公共假日除外。
- `llm_calls` 按调用时间选单价，分别记缓存命中与未命中的 token。不维护中国假日表，假日按高峰计，费用只会高估。
- 费用粗估（假设每张约 3,000 输入、1,500 输出 token，高峰价，非实测）：flash 约 US$0.003/张，v4-pro 约 US$0.01/张。

## 6. 核对

`core` 中的纯函数：输入发票当前值和基准数据快照，输出异常列表、提交阻止项、每项检查的结果（通过 / 异常 / 无法核对）。

**规范化**

| 字段 | 规则 |
|---|---|
| 供应商名称 | NFKC、小写、去标点、合并空格；与名称或别名完全匹配 |
| 发票号 | 去首尾空格、转小写 |
| 银行账号 | 去空格和连字符 |

**阻止提交**（与异常分开）：供应商未匹配到登记记录、发票号/总额/明细缺失、币种非 MYR、存在零或负数。
`ready` = 无异常且无阻止项，否则 `needs_review`。

**账号**：`bankAccounts` 中任一账号不在登记列表即 BANK_ACCOUNT_MISMATCH。

### 6.1 重复发票

- 重复发票照常保存。查重对象：同供应商同号、非 `rejected`，且（ID 更小 或 已批准）。
- 检查与写入在同一事务中，先对 (supplier_id, 发票号) 取 `pg_advisory_xact_lock`，避免两张同时提取时都漏标。
- 较早的发票后完成提取时，在同一事务里重新核对 ID 更大的同号发票，保证“后到的一张被标记”。
- 数据库只限制**批准**唯一，不限制存在多张。

### 6.2 累计（阶段 4）

- 数量：按 po_line 汇总已批准发票 + 本张，与收货总量比较。
- 金额：已批准发票行金额（不含税）+ 本张，与采购单 `subtotal_sen` 比较。

## 7. 状态与并发

| 动作 | 起始 → 结果 | 谁 |
|---|---|---|
| 领取提取 | received → extracting | 系统 |
| 提取完成 | extracting → ready / needs_review | 系统 |
| 修改 | ready / needs_review → ready / needs_review | 处理员、经理 |
| 提交 | ready / needs_review → pending_approval | 处理员、经理 |
| 撤回 | pending_approval → ready / needs_review | 处理员；经理限自己提交的 |
| 批准 | pending_approval → approved | 未上传、修改、提交过的经理 |
| 拒绝 | pending_approval → rejected | 经理 |

所有写操作请求携带 `version`，条件更新同时匹配 `id`、`version` 和允许的状态，成功后 `version + 1`。影响 0 行返回 409。每个动作与操作记录在同一事务。

### 7.1 批准事务

加锁顺序固定为**采购单 → 发票**，避免死锁：

1. 读出发票的 `po_id`，对该采购单行 `SELECT ... FOR UPDATE`。
2. 对发票行 `FOR UPDATE`；确认 `po_id` 未变、状态为 `pending_approval`、`version` 一致。
3. 从操作记录确认操作人没有上传、修改或提交过它。
4. 重新核对。READ COMMITTED 下，取得锁后的查询能看到先行事务已批准的发票。
5. 结果的 `checks_hash` 与经理看到的不一致：保存新结果并提交事务，不批准，返回 409 和新异常。
6. 有异常时要求理由非空。
7. 更新为 `approved`。唯一索引冲突返回 409“该发票号已有批准记录”。

| 场景 | 保证方式 |
|---|---|
| 两人同时修改 | version，后到者 409 |
| 两人同时批准/拒绝/撤回 | 行锁 + 状态条件，只有一个成功 |
| 同一采购单两张同时批准 | 采购单行锁串行化，第二张看到第一张 |
| 同号两张同时批准 | 部分唯一索引（无采购单时也有效） |

没有匹配到采购单的发票跳过第 1 步；它们不参与累计。

## 8. 通知

业务事务内写入 `notifications`（发件箱），通知 worker 事后调用 `sendNotification()`，失败按退避重试 5 次后标 `failed`。发送失败不影响发票。

| 事件 | event_key |
|---|---|
| 首次提取后有异常 | `anomaly:<invoiceId>` |
| 提交待批准 | `pending:<invoiceId>:<submission_seq>` |
| 处理失败（含无可读文字） | `failed:<invoiceId>` |
| 邮件附件被拒 | `rejected:<messageId>:<附件序号>` |

内容只由系统编号、异常代码和 `APP_BASE_URL/invoices/<id>` 拼成，纯文本发送。附件被拒时为原因和接收时间。
`event_key` 保证同一事件只入队一次；若进程恰在发送成功后、标记前崩溃，该条会重发一次。

## 9. 安全

### 9.1 不可信的发票内容与 prompt injection

| 措施 | 说明 |
|---|---|
| 模型无权限 | 不给任何工具；输出只能是 schema 内的字段 |
| 判断在代码 | 状态、异常、审批从不读取 LLM 的判断 |
| 指令与数据分开 | 系统指令声明发票文字只是待提取的数据；文字放在单独的消息块 |
| 输出再校验 | schema、格式解析、长度上限 |
| 展示与导出 | React 默认转义，不渲染链接；CSV 防公式注入；Telegram 不含发票文字 |

**剩余风险**：PDF 可含人眼看不见的文字，使提取值与版面显示不一致。缓解：提取全部账号、审核页左右对照、评估集包含此类样本。无法完全排除。

### 9.2 身份与访问

- **网页用户**：密码用 Node 内置 `scrypt` 加盐哈希；随机会话令牌放在 HttpOnly、Secure、SameSite=Lax 的 Cookie 中，数据库只存其哈希；写请求校验 Origin；登录失败按账号和 IP 限速。
- **n8n**：独立路由 `/api/ingest`，只认 `Authorization: Bearer <INGEST_API_KEY>`，常量时间比较。该路由不读 Cookie，其他路由不认这个密钥。
- 角色在每个接口的后端检查。
- 密钥只放环境变量；日志不记录密钥、密码、会话令牌、发票全文和银行账号。
- 阶段 1 无登录，服务只监听 `127.0.0.1`。

### 9.3 PDF 存储与访问

- 存储接口有两个实现：本地目录（开发）、Cloudflare R2（线上，私有桶）。
- 只能通过 `GET /api/invoices/:id/file` 读取，校验会话后由后端转发，不发放公开或预签名链接。
- 响应头：`Content-Type: application/pdf`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。
- 前端用 PDF.js 渲染，不执行 PDF 内脚本。

### 9.4 发给 LLM 的数据

发票全文（含银行账号）会发送到 DeepSeek。其[隐私政策](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)写明数据存储在中国，并把用户输入列为可用于训练；[开放平台条款](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html)未见对 API 输入的明确排除。当前只使用模拟数据。**处理真实发票前必须重新评估提供商。**

## 10. API

| 方法与路径 | 说明 |
|---|---|
| `POST /api/ingest` | n8n 收件（Bearer） |
| `POST /api/auth/login`、`/logout`；`GET /api/auth/me` | 登录 |
| `POST /api/invoices` | 网页上传 |
| `GET /api/invoices`、`GET /api/invoices/:id` | 列表、详情 |
| `GET /api/invoices/:id/file`、`/history` | PDF、操作记录 |
| `PATCH /api/invoices/:id` | 修改 |
| `POST /api/invoices/:id/submit`、`/withdraw`、`/approve`、`/reject` | 审批动作 |
| `GET /api/stats`、`GET /api/invoices/export.csv` | 统计、导出 |
| `GET /api/suppliers`、`GET /api/purchase-orders/:id` | 手工指定时查询 |

错误码：400 输入无效、401 未认证、403 无权限、404、409 状态或版本冲突、413 过大、422 文件或业务规则拒绝。

## 11. 测试

| 层 | 内容 | 数据库 |
|---|---|---|
| 单元 | 核对规则（每种异常正反例）、金额/日期解析、舍入、状态机、规范化 | 无 |
| 集成 | API、权限、提取流程（**假 LLM**）、恢复（控制时间使租约过期）、注入样本、只增触发器 | 本地 PGlite；CI PostgreSQL |
| 并发 | 见下 | **仅 CI 的 PostgreSQL** |

PGlite 是单连接，无法产生真正的并发，所以并发测试在本地跳过。

并发用例（多连接，用屏障让事务交错，每个重复多次）：

1. 同一邮件附件并发 10 次 → 1 张发票。
2. 两人基于同一版本修改 → 一成功一冲突。
3. 两名经理同时批准/拒绝同一发票 → 一个成功。
4. 同一采购单两张同时批准 → 第二张看到累计超额。
5. 同号两张同时批准 → 只有一张 `approved`。
6. 两张同号同时提取 → 恰好后到的一张被标记。

测试不调用真实 LLM、Telegram 或 Gmail。CI（GitHub Actions）从阶段 1 起运行类型检查、lint、迁移和全部测试。

## 12. 评估

- 脚本按 5 种以上模板生成 PDF，同时生成标准答案（字段值和应有异常），固定随机种子。
- 固定划出 30% 保留集，调 prompt 时不读取。
- 指标定义见 PRD 第 8 节；输出按调优集/保留集、按模型分别汇总的报告。
- 手动运行，需要真实 API 密钥。

## 13. 部署

| 部分 | 方案 | 已知限制 |
|---|---|---|
| 应用 | Render 免费 Web Service | 15 分钟无访问后休眠，唤醒约 1 分钟；本地磁盘不保留（[Render 文档](https://render.com/docs/free)） |
| 数据库 | Neon Free | 每项目 1 GB 存储、每月 100 CU-hours，闲置 5 分钟暂停（[Neon 套餐](https://neon.com/docs/introduction/plans)） |
| PDF | Cloudflare R2 | 每月免费 10 GB（[R2 价格](https://developers.cloudflare.com/r2/pricing/)）；开通时是否需绑定付款方式待核实 |
| LLM | 按量付费 | 不在免费范围内，建议在控制台设支出上限 |

- Render 的免费 Postgres 30 天到期，所以数据库用 Neon。
- 休眠期间待发通知和待处理任务停在数据库里，唤醒后继续。
- 部署时先跑迁移再启动；线上账号密码通过环境变量传给 seed，不进仓库。

## 14. 按阶段交付

| 阶段 | 本文涉及部分 |
|---|---|
| 1 | 2（除 users、sessions、audit_logs、notifications）、3、4、5、6.1、CI |
| 2 | users、sessions、audit_logs、7、9.2、9.3、审核页面与列表 |
| 3 | 4.1、4.2、notifications、8、重试完善 |
| 4 | 6.2、统计导出、12、13 |

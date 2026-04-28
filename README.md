# 侦探

**⚠️ 注意：本项目目前仅为一个实验性的半成品。**

目前这只是一个可在终端中游玩的 LLM 侦探推理游戏原型，主要用于验证案件逻辑与 LLM NPC 的自然语言对话交互。项目从早期的原型中抽离出核心玩法，只保留了基础的调查、询问、证据、时间线冲突和最终指认。

未来计划在此核心逻辑基础上，开发带有实际图形界面（GUI）和更丰富交互机制的完整游戏。

## 项目特性

- 菜单式交互：默认输入数字即可游玩，不需要记命令。
- 命令式交互：保留 `go / inspect / ask / show / accuse`，方便脚本测试。
- LLM NPC：读取 `.env` 调用 OpenAI 兼容接口；失败时自动回退本地 Mock。
- 固定真相：凶手、证据、时间线和结局判定都由本地逻辑控制，LLM 只负责 NPC 语气和自然回复。
- 提问提示：内置对每个 NPC 的推荐问题，玩家不会卡在“该问什么”。
- 存档读档：支持菜单保存/读取，也支持命令模式槽位存档。
- 可脚本回放：`--script` 可运行完整通关脚本，便于验收。

## 快速开始

```bash
cd terminal-detective
node cli.js
```

默认进入菜单模式。看到选项后输入序号即可，例如：

```text
1 查看当前房间
2 移动到其他房间
3 调查物品
4 询问在场人物
```

也可以用 npm scripts：

```bash
npm start          # 菜单模式
npm run commands   # 命令模式
npm run replay     # 回放完整通关脚本
npm run smoke      # 跑一条 LLM 对话烟测
```

## LLM 配置

CLI 会依次读取：

1. `terminal-detective/.env`
2. 上一级目录 `.env`
3. 系统环境变量

示例：

```env
OPENAI_API_KEY=你的密钥
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
USE_MOCK_LLM=false
```

可以复制 `.env.example` 为 `.env` 后填写。

如果想强制离线游玩：

```bash
$env:USE_MOCK_LLM='true'
node cli.js
```

对话后终端会显示来源：

```text
LLM source：llm (模型名)
LLM source：mock - USE_MOCK_LLM
LLM source：fallback - fetch failed
```

## 命令模式

如果你更想像传统文字冒险那样输入命令：

```bash
node cli.js --commands
```

常用命令：

```text
look
rooms
go study
inspect desk
ask zhou_yi 晚饭后谁去厨房泡过茶？
show gu_mingxuan e_kitchen_cup 这个杯子你怎么解释？
hint
evidence
timeline
people
notebook
save quick
load quick
saves
status
accuse
quit
```

## 存档

菜单模式中选择“保存游戏”或“读取存档”即可。命令模式也可以使用：

```text
save                 保存到默认槽位 quick
save chapter1        保存到 chapter1
load                 读取默认槽位 quick
load chapter1        读取 chapter1
saves                查看所有存档
```

存档文件会写入：

```text
saves/<slot>.json
```

存档包含当前房间、已获得证据、已解锁时间线、NPC 对话历史和 LLM 状态。`saves/` 已在根目录 `.gitignore` 中忽略。

房间 ID：

```text
hall       大厅
study      书房
kitchen    厨房
dining     餐厅
corridor   客房走廊
```

NPC ID：

```text
gu_mingxuan   顾明轩
shen_ruolin   沈若琳
lu_jingyan    陆景言
zhou_yi       周姨
```

## 脚本回放

完整通关脚本：

```bash
node cli.js --script scripts\sample-playthrough.txt
```

LLM 烟测脚本：

```bash
node cli.js --script scripts\llm-smoke.txt
```

脚本模式会逐行执行命令，适合测试案件闭环。

## 数据结构

核心数据都在 `data/`：

```text
data/
  evidence.json          证据
  timeline_events.json   时间线
  dialogue_topics.json   关键词触发与解锁规则
  npcs.json              NPC 基础资料
  agents/                LLM 角色约束
```

要加新线索，通常需要同时更新：

1. `evidence.json`
2. `timeline_events.json`
3. `dialogue_topics.json`
4. `cli.js` 中对应房间的调查点或 NPC 提问提示

## 玩法目标

你需要调查旧宅中的物品，与 NPC 对话，解锁关键证据和时间线。最终在 `accuse` 中选择：

- 凶手
- 动机
- 手法
- 支持证据

如果身份、动机、手法、证据和关键时间线都足够，游戏会进入成功结局。

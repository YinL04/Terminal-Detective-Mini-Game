import { createInterface } from "node:readline/promises";
import { argv, stdin as input, stdout as output } from "node:process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
loadEnv(join(ROOT, ".env"));
loadEnv(resolve(ROOT, "..", ".env"));

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const USE_MOCK_LLM = ["1", "true", "yes", "on"].includes(String(process.env.USE_MOCK_LLM || "").toLowerCase());
const SAVE_DIR = join(ROOT, "saves");
const SAVE_VERSION = 1;

const evidenceTable = indexById(loadJson("data/evidence.json"));
const timelineTable = indexById(loadJson("data/timeline_events.json"));
const topics = loadJson("data/dialogue_topics.json");
const npcs = indexById(loadJson("data/npcs.json"));
const agents = loadAgents();

const rooms = {
  hall: {
    name: "大厅",
    description: "暴雨拍打窗户，旧宅里所有人都被困在这里。大厅时钟和大门值得看看。",
    exits: ["study", "dining", "corridor"],
    npcs: ["gu_mingxuan"],
    items: {
      door: { name: "大门", text: "门外暴雨如墙。现在离开，只会把真相留在屋里。" },
      clock: {
        name: "大厅时钟",
        text: "时钟提醒你：晚宴后的时间顺序是本案关键。",
        unlockTimeline: ["t_2000_dinner_start", "t_2045_new_will", "t_2100_dead_enter_study"]
      }
    }
  },
  study: {
    name: "书房",
    description: "顾承远死在书桌旁。这里是命案现场，也是密室假象的核心。",
    exits: ["hall", "corridor"],
    npcs: [],
    items: {
      body: {
        name: "尸体",
        text: "顾承远倒在书桌旁，头部撞击桌角。但真正异常的是虚弱迹象和消失的茶杯。",
        unlockTimeline: ["t_2135_death"]
      },
      desk: {
        name: "书桌茶渍",
        text: "桌面有一圈新鲜茶杯水痕，但现场没有茶杯。",
        unlockEvidence: ["e_tea_stain"],
        unlockTimeline: ["t_2135_death"]
      },
      drawer: {
        name: "书桌抽屉",
        text: "抽屉里压着遗嘱草稿。顾明轩可能被排除在继承名单外。",
        unlockEvidence: ["e_will_draft"],
        unlockTimeline: ["t_2045_new_will"]
      },
      lock: {
        name: "门锁",
        text: "门从内侧反锁。密室更像死者最后关门后的结果，而不是凶手制造的机关。",
        unlockEvidence: ["e_locked_room"],
        unlockTimeline: ["t_2130_locked"]
      },
      gramophone: {
        name: "留声机",
        text: "留声机还在播放。它会误导旁人，以为顾承远更晚仍然活着。",
        unlockEvidence: ["e_gramophone"],
        unlockTimeline: ["t_2135_death"]
      }
    }
  },
  kitchen: {
    name: "厨房",
    description: "茶具台旁有淡淡红茶味，水槽下柜阴影很深。",
    exits: ["dining", "hall"],
    npcs: ["zhou_yi"],
    items: {
      sink: {
        name: "水槽下柜",
        text: "你在水槽下找到一只茶杯，杯底残留红茶和异常苦味。",
        unlockEvidence: ["e_kitchen_cup"],
        unlockTimeline: ["t_2142_hide_cup"]
      },
      tea: { name: "茶具台", text: "茶具还没完全干。有人在晚饭后用过这里泡红茶。" },
      candle: { name: "蜡烛柜", text: "周姨说停电时她在这里找蜡烛，这个位置说得通。" }
    }
  },
  dining: {
    name: "餐厅",
    description: "晚宴已经散场。餐桌、电话记录本和窗边雨声仍留下线索。",
    exits: ["hall", "kitchen"],
    npcs: ["lu_jingyan"],
    items: {
      table: { name: "餐桌", text: "杯盘已收。顾承远离席后没有再回到餐厅。" },
      phonebook: {
        name: "电话记录本",
        text: "夹页里有一张古董交易收据，签名与顾明轩有关。",
        unlockEvidence: ["e_receipt"]
      },
      window: { name: "窗边", text: "暴雨封住了旧宅，也让外人潜入的说法站不住脚。" }
    }
  },
  corridor: {
    name: "客房走廊",
    description: "走廊连接书房和客房。这里能听到书房方向的声音。",
    exits: ["hall", "study"],
    npcs: ["shen_ruolin"],
    items: {
      carpet: { name: "走廊地毯", text: "地毯上有匆忙经过的痕迹，但不足以单独指向任何人。" },
      folder: { name: "文件夹", text: "文件夹里有遗嘱整理记录。沈若琳知道顾承远准备修改遗嘱。" },
      studydoor: { name: "书房门外", text: "站在这里，确实能听见书房里压低声音的争吵。" }
    }
  }
};

const questionHints = {
  gu_mingxuan: [
    "晚饭后你有没有去厨房送茶？",
    "叔父修改遗嘱这件事，你什么时候知道的？",
    "停电时你具体在哪里？",
    "你和顾承远在书房争吵了吗？"
  ],
  zhou_yi: [
    "晚饭后谁去厨房泡过茶？",
    "停电时你在哪里？",
    "你有没有看到外人进入宅邸？",
    "顾承远晚饭后身体有没有异常？"
  ],
  shen_ruolin: [
    "你在书房附近听到争吵了吗？",
    "顾承远是不是准备修改遗嘱？",
    "顾明轩会不会被排除在继承名单外？",
    "你为什么一开始没有主动说遗嘱的事？"
  ],
  lu_jingyan: [
    "你和顾明轩有没有古董交易？",
    "这张古董交易收据怎么解释？",
    "案发时你在哪里？",
    "顾承远是否发现了藏品被转卖？"
  ]
};

const state = {
  room: "hall",
  foundEvidence: new Set(),
  unlockedTimeline: new Set(),
  histories: {},
  llmStatus: OPENAI_API_KEY ? `ready: ${OPENAI_MODEL}` : "mock: missing OPENAI_API_KEY"
};

for (const event of Object.values(timelineTable)) {
  if (event.unlocked_by_default) state.unlockedTimeline.add(event.id);
}

const scriptFile = getArgValue("--script");
const commandMode = argv.includes("--commands");
const scriptedLines = scriptFile
  ? readFileSync(resolve(ROOT, scriptFile), "utf8").split(/\r?\n/)
  : input.isTTY ? null : readFileSync(0, "utf8").split(/\r?\n/);
const rl = input.isTTY ? createInterface({ input, output }) : null;

printIntro();
if (commandMode || scriptedLines) await commandLoop();
else await menuLoop();
if (rl) rl.close();
console.log("调查暂告一段落。");

async function menuLoop() {
  while (true) {
    showLocationSummary();
    const action = await choose("你接下来要做什么？", [
      ["look", "查看当前房间"],
      ["move", "移动到其他房间"],
      ["inspect", "调查物品"],
      ["talk", "询问在场人物"],
      ["show", "展示证据追问"],
      ["hint", "查看提问提示"],
      ["notebook", "查看案卷"],
      ["timeline", "查看时间线"],
      ["accuse", "最终指认"],
      ["save", "保存游戏"],
      ["load", "读取存档"],
      ["status", "查看进度状态"],
      ["quit", "退出"]
    ]);

    if (action === "quit") break;
    if (action === "look") look();
    else if (action === "move") await moveMenu();
    else if (action === "inspect") await inspectMenu();
    else if (action === "talk") await talkMenu(false);
    else if (action === "show") await talkMenu(true);
    else if (action === "hint") await hintMenu();
    else if (action === "notebook") printNotebook();
    else if (action === "timeline") printTimeline();
    else if (action === "accuse") await accuse();
    else if (action === "save") await saveMenu();
    else if (action === "load") await loadMenu();
    else if (action === "status") printStatus();
  }
}

async function commandLoop() {
  while (true) {
    const raw = await promptLine("\n侦探> ");
    if (raw == null) break;
    const line = raw.trim();
    if (!line) continue;
    const [command, ...rest] = line.split(/\s+/);
    const argText = rest.join(" ");
    if (["quit", "exit", "q"].includes(command)) break;
    if (command === "menu") await menuLoop();
    else await runCommand(command, rest, argText);
  }
}

async function runCommand(command, rest, argText) {
  try {
    if (command === "help" || command === "?") printHelp();
    else if (command === "look" || command === "l") look();
    else if (command === "rooms") printRooms();
    else if (command === "go") go(argText);
    else if (command === "inspect" || command === "i") inspect(argText);
    else if (command === "ask") await askCommand(rest);
    else if (command === "show") await showCommand(rest);
    else if (command === "hints" || command === "hint") printAllHints();
    else if (command === "evidence" || command === "ev") printEvidence();
    else if (command === "timeline" || command === "time") printTimeline();
    else if (command === "people") printPeople();
    else if (command === "notebook" || command === "note") printNotebook();
    else if (command === "save") saveGame(argText || "quick");
    else if (command === "load") loadGame(argText || "quick");
    else if (command === "saves") listSaves();
    else if (command === "status") printStatus();
    else if (command === "accuse" || command === "solve") await accuse();
    else console.log("没有这个命令。输入 help 查看可用操作。");
  } catch (error) {
    console.log(`操作失败：${error.message}`);
  }
}

async function moveMenu() {
  const room = rooms[state.room];
  const options = room.exits.map((id) => [id, rooms[id].name]);
  const roomId = await choose("移动到哪里？", options.concat([["cancel", "取消"]]));
  if (roomId !== "cancel") go(roomId);
}

async function inspectMenu() {
  const room = rooms[state.room];
  const itemOptions = Object.entries(room.items).map(([id, item]) => [id, `${item.name} (${id})`]);
  if (itemOptions.length === 0) {
    console.log("当前房间没有可调查物品。");
    return;
  }
  const itemId = await choose("调查哪个物品？", itemOptions.concat([["cancel", "取消"]]));
  if (itemId !== "cancel") inspect(itemId);
}

async function talkMenu(withEvidence) {
  const room = rooms[state.room];
  if (room.npcs.length === 0) {
    console.log("当前房间没有可询问的人。");
    return;
  }
  const npcId = await choose(
    withEvidence ? "向谁展示证据？" : "询问谁？",
    room.npcs.map((id) => [id, `${npcs[id].name} (${id})`]).concat([["cancel", "取消"]])
  );
  if (npcId === "cancel") return;

  let presentedEvidence = [];
  if (withEvidence) {
    if (state.foundEvidence.size === 0) {
      console.log("你还没有可展示的证据。");
      return;
    }
    const evidenceId = await choose(
      "展示哪条证据？",
      [...state.foundEvidence].sort().map((id) => [id, `${evidenceTable[id].name} (${id})`]).concat([["cancel", "取消"]])
    );
    if (evidenceId === "cancel") return;
    presentedEvidence = [evidenceId];
  }

  const question = await chooseQuestion(npcId);
  if (!question) return;
  await talkToNpc(npcId, question, presentedEvidence);
}

async function hintMenu() {
  const ids = Object.keys(questionHints);
  const npcId = await choose("查看谁的提问提示？", ids.map((id) => [id, `${npcs[id].name} (${id})`]).concat([["all", "全部提示"], ["cancel", "取消"]]));
  if (npcId === "cancel") return;
  if (npcId === "all") printAllHints();
  else printHintsFor(npcId);
}

async function saveMenu() {
  const raw = await promptLine("存档槽位名（直接回车使用 quick）：");
  saveGame((raw || "").trim() || "quick");
}

async function loadMenu() {
  listSaves();
  const raw = await promptLine("读取哪个槽位？直接回车读取 quick，输入 cancel 取消：");
  const slot = (raw || "").trim() || "quick";
  if (slot.toLowerCase() === "cancel") return;
  loadGame(slot);
}

async function chooseQuestion(npcId) {
  const hints = questionHints[npcId] || [];
  const options = hints.map((text, index) => [`hint_${index}`, text]).concat([["custom", "自己输入问题"], ["cancel", "取消"]]);
  const selected = await choose(`你想问${npcs[npcId].name}什么？`, options);
  if (selected === "cancel") return "";
  if (selected === "custom") return (await promptLine("输入问题：")).trim();
  const index = Number(selected.replace("hint_", ""));
  return hints[index] || "";
}

function printIntro() {
  console.log("\n=== 雨夜留声机：终端侦探版 ===");
  console.log("你是侦探曼波。顾承远死在反锁书房中，留声机仍在播放。");
  console.log("目标：调查现场、询问 NPC、整理时间线，最后指认凶手。");
  console.log(`LLM：${state.llmStatus}`);
  console.log("默认是菜单模式：直接输入序号即可游玩。脚本/命令模式可用 --commands。");
  look();
}

function printHelp() {
  console.log(`
命令模式：
  menu                         进入菜单模式
  look                         查看当前房间
  rooms                        查看房间列表
  go <room_id>                 移动到房间，例如 go study
  inspect <item_id>            调查物品，例如 inspect desk
  ask <npc_id> <问题>           询问 NPC
  show <npc_id> <证据ID> <问题> 展示证据并追问
  hint                         查看提问提示
  evidence                     查看已获得证据
  timeline                     查看已解锁时间线和冲突
  people                       查看人物
  notebook                     查看案卷摘要
  save [slot]                  保存游戏，默认 slot 为 quick
  load [slot]                  读取存档，默认 slot 为 quick
  saves                        查看存档列表
  status                       查看 LLM 与进度状态
  accuse                       最终指认
  quit                         退出
`);
}

function showLocationSummary() {
  const room = rooms[state.room];
  const npcNames = room.npcs.map((id) => npcs[id].name).join("、") || "无";
  const itemCount = Object.keys(room.items).length;
  console.log(`\n当前位置：${room.name} | 可调查 ${itemCount} 处 | 在场人物：${npcNames}`);
}

function look() {
  const room = rooms[state.room];
  console.log(`\n[${room.name}] ${room.description}`);
  console.log(`出口：${room.exits.map((id) => `${rooms[id].name}(${id})`).join("，")}`);
  const itemRows = Object.entries(room.items).map(([id, item]) => `${id}=${item.name}`);
  console.log(`可调查：${itemRows.join("，") || "无"}`);
  const npcRows = room.npcs.map((id) => `${id}=${npcs[id]?.name || id}`);
  console.log(`在场人物：${npcRows.join("，") || "无"}`);
}

function printRooms() {
  for (const [id, room] of Object.entries(rooms)) console.log(`${id.padEnd(9)} ${room.name}`);
}

function go(roomId) {
  if (!roomId) return console.log("用法：go <room_id>");
  if (!rooms[roomId]) return console.log("没有这个房间。输入 rooms 查看列表。");
  if (!rooms[state.room].exits.includes(roomId) && roomId !== state.room) {
    return console.log(`从${rooms[state.room].name}不能直接去${rooms[roomId].name}。`);
  }
  state.room = roomId;
  look();
}

function inspect(itemId) {
  const room = rooms[state.room];
  const item = room.items[itemId];
  if (!item) return console.log("当前房间没有这个调查点。");
  console.log(`\n调查「${item.name}」：${item.text}`);
  unlockEvidence(item.unlockEvidence || []);
  unlockTimeline(item.unlockTimeline || []);
}

async function askCommand(parts) {
  const npcId = parts.shift();
  const question = parts.join(" ").trim();
  if (!npcId || !question) return console.log("用法：ask <npc_id> <问题>");
  await talkToNpc(npcId, question, []);
}

async function showCommand(parts) {
  const npcId = parts.shift();
  const evidenceId = parts.shift();
  const question = parts.join(" ").trim();
  if (!npcId || !evidenceId || !question) return console.log("用法：show <npc_id> <证据ID> <问题>");
  if (!state.foundEvidence.has(evidenceId)) return console.log("你还没有这条证据。");
  await talkToNpc(npcId, question, [evidenceId]);
}

async function talkToNpc(npcId, question, presentedEvidence) {
  if (!npcs[npcId]) return console.log("没有这个 NPC。输入 people 查看列表。");
  if (!rooms[state.room].npcs.includes(npcId)) return console.log(`${npcs[npcId].name}不在当前房间。`);

  const matches = matchTopics(npcId, question);
  appendHistory(npcId, "user", question);
  const response = await requestNpcReply({
    npc_id: npcId,
    player_question: question,
    game_phase: "investigation",
    discovered_evidence: [...state.foundEvidence],
    presented_evidence: presentedEvidence,
    unlocked_timeline_events: [...state.unlockedTimeline],
    conversation_history: recentHistory(npcId),
    matched_topics: matches
  });
  appendHistory(npcId, "assistant", response.reply);
  console.log(`\n${npcs[npcId].name}：${response.reply}`);
  console.log(`LLM source：${response.source}${response.model ? ` (${response.model})` : ""}${response.reason ? ` - ${response.reason}` : ""}`);
  state.llmStatus = response.source === "llm" ? `llm: ${response.model}` : `${response.source}: ${response.reason || "fallback"}`;

  const unlockedEvidence = [];
  const unlockedTimelineEvents = [];
  for (const topic of matches) {
    unlockedEvidence.push(...(topic.unlock_evidence || []));
    unlockedTimelineEvents.push(...(topic.unlock_timeline_events || []));
  }
  unlockEvidence(unlockedEvidence);
  unlockTimeline(unlockedTimelineEvents);
}

function matchTopics(npcId, text) {
  const lower = text.toLowerCase();
  return topics.filter((topic) => {
    if (topic.npc_id !== npcId) return false;
    if (topic.required_phase && topic.required_phase !== "investigation") return false;
    return (topic.keywords || []).some((keyword) => lower.includes(String(keyword).toLowerCase()));
  });
}

function unlockEvidence(ids) {
  for (const id of ids) {
    if (!evidenceTable[id] || state.foundEvidence.has(id)) continue;
    state.foundEvidence.add(id);
    console.log(`获得证据：${evidenceTable[id].name}`);
  }
}

function unlockTimeline(ids) {
  for (const id of ids) {
    if (!timelineTable[id] || state.unlockedTimeline.has(id)) continue;
    state.unlockedTimeline.add(id);
    console.log(`时间线更新：${timelineTable[id].time_label} ${timelineTable[id].title}`);
  }
}

function printEvidence() {
  if (state.foundEvidence.size === 0) return console.log("尚未获得证据。");
  for (const id of [...state.foundEvidence].sort()) {
    const item = evidenceTable[id];
    console.log(`${id}: ${item.name} - ${item.description}`);
  }
}

function printTimeline() {
  const events = [...state.unlockedTimeline].map((id) => timelineTable[id]).sort((a, b) => a.time_sort - b.time_sort);
  for (const event of events) {
    const conflicts = (event.conflicts_with || []).filter((id) => state.unlockedTimeline.has(id)).map((id) => timelineTable[id].title);
    const conflictText = conflicts.length ? `  [冲突：${conflicts.join(" / ")}]` : "";
    const keyText = event.is_key ? " [关键]" : "";
    console.log(`${event.time_label} ${event.title}${keyText}${conflictText}`);
    console.log(`  ${event.description}`);
  }
}

function printPeople() {
  for (const [id, npc] of Object.entries(npcs)) console.log(`${id}: ${npc.name} - ${npc.role}。${npc.description}`);
}

function printHintsFor(npcId) {
  console.log(`\n${npcs[npcId].name}的提问提示：`);
  for (const text of questionHints[npcId] || []) console.log(`- ${text}`);
}

function printAllHints() {
  for (const id of Object.keys(questionHints)) printHintsFor(id);
}

function printNotebook() {
  console.log("\n=== 证据 ===");
  printEvidence();
  console.log("\n=== 时间线 ===");
  printTimeline();
  console.log("\n=== 人物 ===");
  printPeople();
  console.log("\n=== 提问提示 ===");
  printAllHints();
}

function printStatus() {
  const keyEvents = Object.values(timelineTable).filter((event) => event.is_key);
  const unlockedKeys = keyEvents.filter((event) => state.unlockedTimeline.has(event.id)).length;
  console.log(`房间：${rooms[state.room].name}`);
  console.log(`证据：${state.foundEvidence.size}/${Object.keys(evidenceTable).length}`);
  console.log(`关键时间线：${unlockedKeys}/${keyEvents.length}`);
  console.log(`LLM：${state.llmStatus}`);
  console.log(`模型配置：${OPENAI_MODEL} @ ${OPENAI_BASE_URL}`);
}

function saveGame(slotName = "quick") {
  ensureSaveDir();
  const slot = normalizeSlotName(slotName);
  const payload = {
    version: SAVE_VERSION,
    saved_at: new Date().toISOString(),
    room: state.room,
    foundEvidence: [...state.foundEvidence],
    unlockedTimeline: [...state.unlockedTimeline],
    histories: state.histories,
    llmStatus: state.llmStatus
  };
  writeFileSync(savePath(slot), JSON.stringify(payload, null, 2), "utf8");
  console.log(`已保存到槽位：${slot}`);
}

function loadGame(slotName = "quick") {
  const slot = normalizeSlotName(slotName);
  const path = savePath(slot);
  if (!existsSync(path)) {
    console.log(`没有找到存档槽位：${slot}`);
    return false;
  }
  const payload = JSON.parse(readFileSync(path, "utf8"));
  if (payload.version !== SAVE_VERSION) {
    console.log(`存档版本不兼容：${payload.version ?? "unknown"}`);
    return false;
  }
  state.room = rooms[payload.room] ? payload.room : "hall";
  state.foundEvidence = new Set((payload.foundEvidence || []).filter((id) => evidenceTable[id]));
  state.unlockedTimeline = new Set((payload.unlockedTimeline || []).filter((id) => timelineTable[id]));
  state.histories = payload.histories && typeof payload.histories === "object" ? payload.histories : {};
  state.llmStatus = payload.llmStatus || state.llmStatus;
  console.log(`已读取槽位：${slot}`);
  look();
  return true;
}

function listSaves() {
  ensureSaveDir();
  const files = readdirSync(SAVE_DIR).filter((file) => file.endsWith(".json")).sort();
  if (files.length === 0) {
    console.log("暂无存档。");
    return;
  }
  console.log("存档列表：");
  for (const file of files) {
    const slot = file.replace(/\.json$/, "");
    try {
      const payload = JSON.parse(readFileSync(join(SAVE_DIR, file), "utf8"));
      const roomName = rooms[payload.room]?.name || payload.room || "未知房间";
      const evidenceCount = Array.isArray(payload.foundEvidence) ? payload.foundEvidence.length : 0;
      const timelineCount = Array.isArray(payload.unlockedTimeline) ? payload.unlockedTimeline.length : 0;
      console.log(`- ${slot}: ${roomName}，证据 ${evidenceCount}，时间线 ${timelineCount}，${payload.saved_at || "无时间"}`);
    } catch {
      console.log(`- ${slot}: 存档损坏或无法读取`);
    }
  }
}

function ensureSaveDir() {
  if (!existsSync(SAVE_DIR)) mkdirSync(SAVE_DIR, { recursive: true });
}

function savePath(slotName) {
  return join(SAVE_DIR, `${normalizeSlotName(slotName)}.json`);
}

function normalizeSlotName(slotName) {
  const cleaned = String(slotName || "quick")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 48);
  return cleaned || "quick";
}

async function accuse() {
  console.log("\n=== 最终指认 ===");
  const killer = await choose("凶手是谁？", [
    ["gu_mingxuan", "顾明轩"],
    ["shen_ruolin", "沈若琳"],
    ["lu_jingyan", "陆景言"],
    ["zhou_yi", "周姨"]
  ]);
  const motive = await choose("动机是什么？", [
    ["will_removed", "遗嘱变更"],
    ["debt", "债务压力"],
    ["antique", "古董纠纷"],
    ["accident", "意外冲突"]
  ]);
  const method = await choose("手法是什么？", [
    ["poisoned_tea", "毒茶"],
    ["head_attack", "头部袭击"],
    ["locked_room_trick", "机关密室"],
    ["blackout_murder", "停电谋杀"]
  ]);
  console.log("\n已获证据：");
  printEvidence();
  const selectedEvidence = await chooseManyEvidence();
  const result = judgeAccusation(killer, motive, method, selectedEvidence);
  if (result.success) {
    console.log("\n指认成功。");
    console.log("凶手是顾明轩。他因债务和遗嘱变更产生动机，在晚饭后泡下毒红茶送入书房。");
    console.log("顾承远中毒后虚弱跌倒，头部撞上书桌死亡；停电后的混乱给了顾明轩处理茶杯的机会。");
    console.log("留声机继续播放，误导了死亡时间，也让密室假象显得更完整。");
  } else {
    console.log("\n指认证据链不足，曼波决定继续调查。");
    console.log(`身份：${result.correctIdentity ? "正确" : "存疑"}，动机：${result.correctMotive ? "正确" : "存疑"}，手法：${result.correctMethod ? "正确" : "存疑"}`);
    console.log(`关键证据命中：${result.evidenceHits}/3，关键时间线命中：${result.timelineHits}/3`);
  }
}

async function chooseManyEvidence() {
  const ids = [...state.foundEvidence].sort();
  if (ids.length === 0) return [];
  console.log("选择支持证据：输入序号，用空格分隔；直接回车表示全选。");
  ids.forEach((id, index) => console.log(`  ${index + 1}. ${evidenceTable[id].name} (${id})`));
  const answer = (await promptLine("> ")).trim();
  if (!answer) return ids;
  const selected = [];
  for (const token of answer.split(/\s+/)) {
    const n = Number(token);
    if (Number.isInteger(n) && n >= 1 && n <= ids.length) selected.push(ids[n - 1]);
    else if (ids.includes(token)) selected.push(token);
  }
  return [...new Set(selected)];
}

async function choose(prompt, options) {
  console.log(prompt);
  options.forEach(([id, label], index) => console.log(`  ${index + 1}. ${label}`));
  while (true) {
    const raw = await promptLine("> ");
    if (raw == null) return options[0][0];
    const answer = raw.trim();
    const number = Number(answer);
    if (Number.isInteger(number) && number >= 1 && number <= options.length) return options[number - 1][0];
    const found = options.find(([id]) => id === answer);
    if (found) return found[0];
    console.log("请输入序号或 ID。");
  }
}

async function promptLine(prompt) {
  if (scriptedLines) {
    if (scriptedLines.length === 0) return null;
    const line = scriptedLines.shift();
    console.log(`${prompt}${line}`);
    return line;
  }
  return rl.question(prompt);
}

function judgeAccusation(killer, motive, method, selectedEvidence) {
  const requiredEvidence = ["e_kitchen_cup", "e_will_draft", "e_zhou_tea", "e_shen_argument"];
  const requiredTimeline = ["t_2110_gu_tea", "t_2115_gu_study", "t_2120_argument", "t_2142_hide_cup"];
  const evidenceHits = requiredEvidence.filter((id) => selectedEvidence.includes(id)).length;
  const timelineHits = requiredTimeline.filter((id) => state.unlockedTimeline.has(id)).length;
  const correctIdentity = killer === "gu_mingxuan";
  const correctMotive = ["will_removed", "debt"].includes(motive);
  const correctMethod = method === "poisoned_tea";
  return {
    success: correctIdentity && correctMotive && correctMethod && evidenceHits >= 3 && timelineHits >= 3,
    correctIdentity,
    correctMotive,
    correctMethod,
    evidenceHits,
    timelineHits
  };
}

async function requestNpcReply(payload) {
  const agent = agents[payload.npc_id];
  if (USE_MOCK_LLM) return { reply: mockReply(payload, agent), source: "mock", reason: "USE_MOCK_LLM" };
  if (!OPENAI_API_KEY) return { reply: mockReply(payload, agent), source: "mock", reason: "missing_api_key" };
  if (!agent) return { reply: mockReply(payload, agent), source: "mock", reason: "unknown_npc" };

  const system = [
    `你正在扮演侦探游戏《雨夜留声机》中的 NPC：${agent.name}。`,
    `身份：${agent.role}。性格：${agent.personality}。`,
    `已知事实：${agent.known_facts.join("；")}。`,
    `允许撒谎范围：${(agent.allowed_lies || []).join("；") || "无"}。`,
    "严格规则：只用第一人称回答；不要新增角色、地点、凶器或证据；不要改变固定真相；不要宣布玩家胜负；不要替游戏解锁证据；回答控制在 120 字以内。"
  ].join("\n");

  try {
    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: [
          { role: "system", content: system },
          ...payload.conversation_history.map((item) => ({
            role: item.role === "assistant" ? "assistant" : "user",
            content: String(item.content || "").slice(0, 500)
          })),
          { role: "user", content: JSON.stringify(payload, null, 2) }
        ],
        temperature: agent.can_lie ? 0.65 : 0.35,
        max_tokens: 320
      })
    });
    if (!response.ok) return { reply: mockReply(payload, agent), source: "fallback", reason: `http_${response.status}` };
    const data = await response.json();
    const reply = safetyTrim(data.choices?.[0]?.message?.content || mockReply(payload, agent), agent);
    return { reply, source: "llm", model: OPENAI_MODEL };
  } catch (error) {
    return { reply: mockReply(payload, agent), source: "fallback", reason: error.message };
  }
}

function mockReply(payload, agent) {
  const q = String(payload.player_question || "");
  const id = payload.npc_id;
  if (id === "zhou_yi" && /茶|厨房|明轩|泡/.test(q)) {
    return "我看见明轩少爷晚饭后进过厨房，亲手泡了一杯红茶。他说是送给老爷，我当时没有多想。";
  }
  if (id === "shen_ruolin" && /争吵|声音|书房|听/.test(q)) {
    return "我在走廊听见书房里有争执，声音像顾先生和明轩。内容听不全，但气氛绝不只是闲谈。";
  }
  if (id === "lu_jingyan" && /收据|古董|交易|藏品|卖/.test(q)) {
    return "我只是做生意的人。明轩确实问过几件藏品的价格，但那不代表我知道今晚发生了什么。";
  }
  if (id === "gu_mingxuan" && /茶|厨房|送|杯/.test(q)) {
    return "茶？我没有给叔父送过茶。停电前后我都在大厅附近，你们不要把每件事都往我身上套。";
  }
  if (id === "gu_mingxuan" && /遗嘱|债|继承/.test(q)) {
    return "叔父改遗嘱只是家事，我当然不高兴，但这和命案无关。你没有证据证明我会因此做什么。";
  }
  return `${agent?.name || "对方"}沉默片刻，说：“这雨夜已经够乱了。我只能说我知道的部分，别让我替你推理。”`;
}

function safetyTrim(reply, agent) {
  const forbidden = ["手枪", "刀", "绳索", "外人潜入", "鬼", "诅咒", "密道", "超自然"];
  if (forbidden.some((word) => reply.includes(word))) return mockReply({ npc_id: agent?.id }, agent);
  return String(reply).replace(/\s+/g, " ").trim().slice(0, 320);
}

function appendHistory(npcId, role, content) {
  state.histories[npcId] ||= [];
  state.histories[npcId].push({ role, content });
}

function recentHistory(npcId) {
  return (state.histories[npcId] || []).slice(-8);
}

function loadAgents() {
  const dir = join(ROOT, "data", "agents");
  const result = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const agent = JSON.parse(readFileSync(join(dir, file), "utf8"));
    result[agent.id] = agent;
  }
  return result;
}

function loadJson(relativePath) {
  return JSON.parse(readFileSync(join(ROOT, relativePath), "utf8"));
}

function indexById(items) {
  return Object.fromEntries(items.map((item) => [item.id, item]));
}

function loadEnv(path) {
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [rawKey, ...rawValue] = trimmed.split("=");
    const key = rawKey.trim();
    const value = rawValue.join("=").trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

function getArgValue(name) {
  const index = argv.indexOf(name);
  if (index < 0) return "";
  return argv[index + 1] || "";
}

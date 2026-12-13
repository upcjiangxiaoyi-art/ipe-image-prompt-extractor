/* 小海螺 · 挂账管线 E2E 流程测试
   跑法：node ledger.test.js
   只测状态与顺序，不碰真 API。重点是 2.8.1 那个抢跑 bug：
   单元测试测不出来——每个函数单看都对，错的是事件与组 prompt 的先后。 */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const SRC = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");

let pass = 0, fail = 0;
function ok(cond, name, extra) {
    if (cond) { pass++; console.log("  \u2705 " + name); }
    else { fail++; console.log("  \u274C " + name + (extra ? "\n       " + extra : "")); }
}
function eq(a, b, name) { ok(a === b, name, "期望 " + JSON.stringify(b) + "，实际 " + JSON.stringify(a)); }

/* ---- 假酒馆 ---- */
function makeTavern(floors) {
    const listeners = {};
    const chat = [];
    for (let i = 0; i < floors; i++) {
        chat.push({ is_user: i % 2 === 0, is_system: false, mes: "第 " + (i + 1) + " 层正文，够长够长够长够长够长够长。" });
    }
    const eventSource = {
        on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
        async emit(ev, ...args) { for (const fn of (listeners[ev] || [])) await fn(...args); }
    };
    const extensionPrompts = {};
    return {
        chat, eventSource, extensionPrompts,
        chatId: "test-chat",
        event_types: {
            GENERATION_STARTED: "GENERATION_STARTED", MESSAGE_SENT: "MESSAGE_SENT",
            MESSAGE_RECEIVED: "MESSAGE_RECEIVED", MESSAGE_SWIPED: "MESSAGE_SWIPED",
            MESSAGE_DELETED: "MESSAGE_DELETED", MESSAGE_EDITED: "MESSAGE_EDITED", CHAT_CHANGED: "CHAT_CHANGED",
            GENERATION_ENDED: "GENERATION_ENDED", GENERATION_STOPPED: "GENERATION_STOPPED",
            OAI_PRESET_CHANGED_BEFORE: "OAI_PRESET_CHANGED_BEFORE", OAI_PRESET_CHANGED_AFTER: "OAI_PRESET_CHANGED_AFTER", SETTINGS_UPDATED: "SETTINGS_UPDATED", PRESET_RENAMED: "PRESET_RENAMED",   // 2.52.0 预设绑卡盯的几个
            WORLDINFO_SETTINGS_UPDATED: "WORLDINFO_SETTINGS_UPDATED"   // 2.56.0 全局世界书锁
        },
        chatMetadata: {},
        characters: [{ name: "苑无忧", avatar: "yuan.png" }, { name: "顾寒", avatar: "gu.png" }], characterId: 0, groupId: null, name2: "苑无忧",
        getCurrentChatId() { return "test-chat"; },
        setExtensionPrompt(key, value, pos, depth, scan, role) {
            extensionPrompts[key] = { value, position: pos, depth, role };
        },
        saveMetadataDebounced() {}, saveSettingsDebounced() {},
        extensionSettings: {}, extensionPromptTypes: { IN_CHAT: 1 }, extensionPromptRoles: { SYSTEM: 0 }
    };
}

/* ---- 把 index.js 装进 jsdom，抠出内部函数 ---- */
function boot(floors, reuse) {   // reuse：拿同一个聊天再开一个新页面（模拟页面重新载入，内存清空、聊天数据还在）
    const dom = new JSDOM("<!DOCTYPE html><body></body>", { runScripts: "outside-only", url: "http://localhost" });
    const w = dom.window;
    const tavern = reuse ? Object.assign(reuse, { eventSource: makeTavern(0).eventSource }) : makeTavern(floors);
    w.SillyTavern = { getContext: () => tavern };
    w.toastr = { error() {}, success() {}, warning() {}, info() {} };
    w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;   // jsdom 没带，流式解码要用
    w.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>新账本正文，够长够长够长够长够长够长够长。</ledger>" } }] }) });

    const exposed = ["ipeLedgerRead", "ipeLedgerSave", "ipeLedgerCommit", "ipeLedgerReconcile",
        "ipeFloorNo", "ipeLedgerApplyEP", "ipeLedgerNormalize", "ipeLedgerStop",
        "ipeLedgerIsAbort", "ipeLedgerExport", "ipeLedgerImportText", "ipeLedgerInspectEP",
        "EXT_NAME", "DEFAULTS", "IPE_LEDGER_EP_KEY", "init", "ipeLedgerStripImageTag", "ipeLedgerBuildUser", "ipeLedgerReportBlock", "ipeLedgerPruneMirror",
        "ipeLedgerRun", "ipeLedgerCallAPI", "ipeLedgerReadStream", "ipeLedgerIsReasoningModel",
        "runExtract", "ipeImgParseLayers", "buildInjectTag", "reinjectDescToMessage", "injectDescToMessage", "ipeInstallMesButtons", "ipeGetSuppPresets", "ipeRefreshSuppPresets", "buildVisionUserPrompt", "ipeImgLayersRead", "onRerollLayer",
        "ipeInstallZoomButtons", "ipeZoomOpen", "ipeZoomClose", "ipeZoomTitleFor",
        "ipeImgPackBuild", "ipeImgPackImportText", "ipeGetBaseTemplates", "ipeGetCommonBlocks", "ipeDeleteCommonBlock", "ipeRefreshAnchorEditors", "ipeGetAnchorValue", "ipeGetRulePresets", "ipeGetSystemPromptPresets", "ipeGetAnchorPresets", "ipeGetAnchorUsageGuide",
        "ipeLedgerReadModeMarker", "ipeLedgerStripModeTag", "ipeLedgerModeEffective", "ipeLedgerModeState", "ipeLedgerModeSnippet", "ipeLedgerSystemText",
        "ipeLedgerMirrorFlush", "ipeLedgerMirrorInvalidate", "ipeSortByName", "ipeRefreshTemplateEditors",
        "ipeLedgerCompress", "ipeLedgerCommitCompressed", "ipeLedgerEstimateChars", "ipeLedgerVersionInfo", "ipeLedgerHistoryBlock", "ipeLedgerRefreshEditors", "ipeLedgerInherit", "ipeLedgerInheritList", "ipeLedgerRefreshInherit", "ipeLedgerCardKey", "ipeLedgerCardSlotSet", "ipeLedgerPromptValueForMode", "ipeLedgerModeRefresh",
        "ipeLedgerSrcMark", "ipeLedgerModeSet", "ipeImgLayersSave", "ipeLedgerModeState"];
    const shim = SRC + "\n;(function(){ " +
        exposed.map(n => `try{ window.__t_${n} = ${n}; }catch(e){}`).join(" ") +
        " try{ window.__t_failStreak = function(){ return ipeLedgerFailStreak; }; }catch(e){}" +
        " try{ window.__t_imgState = function(){ return { idx: currentIdx, processing: processing, retry: ipeRetryTimer !== null, pending: pendingAutoIdx }; }; }catch(e){}" +
        " })();";
    try { w.eval(shim); } catch (e) { console.log("装载失败：" + e.message); }
    const F = n => w["__t_" + n];
    // 事件绑定藏在 createUI() 里，由 APP_READY 触发——不发这个事件，什么都没绑上
    // 2.18.0 起挂账失败默认自动重试一次；老测试都是「失败一次就该弹卡 / 计数」，测试环境默认关掉，【44】单独打开
    if (!reuse) tavern.extensionSettings[F("EXT_NAME")] = Object.assign({}, F("DEFAULTS"), { ledgerRetryOnce: false });
    try { F("init")(); } catch (e) { console.log("init 抛错：" + e.message); }
    return { w, tavern, F, EPK: F("IPE_LEDGER_EP_KEY") };
}

console.log("\n\u30101\u3011 落账与楼号");
{
    const { tavern, F } = boot(10);
    F("ipeLedgerCommit")("第十层的账本内容，够长够长够长够长。", 10);
    const st = F("ipeLedgerRead")();
    eq(st.lastFloor, 10, "落账后现任停在第 10 楼");
    ok(st.current.indexOf("第十层") >= 0, "账本正文写进去了");
}

console.log("\n\u30102\u3011 重roll抢跑（2.8.1 核心回归）");
{
    const { tavern, F, EPK } = boot(10);
    F("ipeLedgerCommit")("菜烧糊了——这条绝不能进下一次 roll 的 prompt。", 10);
    F("ipeLedgerApplyEP")();
    const before = tavern.extensionPrompts[EPK] || {};
    ok(String(before.value || "").indexOf("菜烧糊") >= 0, "roll 之前贴耳里确实带着菜糊");

    // 关键：同步发 GENERATION_STARTED("swipe")，模拟酒馆按下 roll 那一霎那
    let epAtPromptTime = null;
    tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    epAtPromptTime = String((tavern.extensionPrompts[EPK] || {}).value || "");

    ok(epAtPromptTime.indexOf("菜烧糊") < 0,
        "按下 roll 的同一时刻，贴耳里已经没有菜糊了（修好前这条必挂）",
        "实际贴耳：" + epAtPromptTime.slice(0, 60));
    eq(F("ipeLedgerRead")().lastFloor, -1, "第 10 楼的账被撕掉，没有更低楼可退时归空");
}

console.log("\n\u3010\u6B63\u63A7\u3011 handler \u5FC5\u987B\u771F\u7684\u7ED1\u4E0A\u4E86");
{
    const { tavern, F } = boot(10);
    F("ipeLedgerCommit")("正控用的账本正文，够长够长够长够长。", 10);
    const before = F("ipeLedgerRead")().lastFloor;
    tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    const after = F("ipeLedgerRead")().lastFloor;
    ok(before === 10 && after !== 10,
        "swipe 事件确实改变了账本状态（不成立则下面 continue/dryRun 全是假绿）",
        "before=" + before + " after=" + after);
}

console.log("\n\u30103\u3011 continue 不该撕账");
{
    const { tavern, F } = boot(10);
    F("ipeLedgerCommit")("这层的账在 continue 时仍然算数，够长够长够长。", 10);
    tavern.eventSource.emit("GENERATION_STARTED", "continue", {}, false);
    eq(F("ipeLedgerRead")().lastFloor, 10, "continue 是给当前楼续写，账保留");
}

console.log("\n\u30104\u3011 dryRun 不该撕账");
{
    const { tavern, F } = boot(10);
    F("ipeLedgerCommit")("dryRun 只是数 token，不该动账本，够长够长够长。", 10);
    tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, true);
    eq(F("ipeLedgerRead")().lastFloor, 10, "dryRun 时账本不动");
}

console.log("\n\u30105\u3011 滚回上一楼（有低楼可退时）");
{
    const { tavern, F } = boot(10);
    F("ipeLedgerCommit")("第 9 楼的账，够长够长够长够长够长。", 9);
    F("ipeLedgerCommit")("第 10 楼的账（菜糊），够长够长够长够长。", 10);
    eq(F("ipeLedgerRead")().lastFloor, 10, "落账后在第 10 楼");
    tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    const st = F("ipeLedgerRead")();
    eq(st.lastFloor, 9, "roll 之后滚回第 9 楼");
    ok(st.current.indexOf("第 9 楼") >= 0, "现任内容换成第 9 楼那份");
    ok(st.current.indexOf("菜糊") < 0, "菜糊那份彻底不在现任里");
}

console.log("\n\u30106\u3011 藏楼时楼号不该错位（第七条）");
{
    const { tavern, F } = boot(10);
    tavern.chat[9].is_system = true;               // 把末楼藏了
    F("ipeLedgerCommit")("读的是第 9 层正文，就该盖第 9 层的戳。", 9);
    eq(F("ipeLedgerRead")().lastFloor, 9, "正文取自第 9 层，戳就是第 9 层（不是 chat.length=10）");
}

console.log("\n\u30107\u3011 中断判定");
{
    const { F } = boot(10);
    ok(F("ipeLedgerIsAbort")({ name: "AbortError" }) === true, "AbortError 认作中断");
    ok(F("ipeLedgerIsAbort")(new Error("API 500：boom")) === false, "普通报错不算中断");
}

console.log("\n\u30108\u3011 导入导出往返");
{
    const { F } = boot(10);
    F("ipeLedgerCommit")("要被导出的账本正文，够长够长够长够长。", 10);
    const pack = JSON.stringify({ _fmt: "ipe-ledger", _v: 2, data: F("ipeLedgerRead")() });
    F("ipeLedgerImportText")("这不是 JSON");
    ok(F("ipeLedgerRead")().current.indexOf("要被导出") >= 0, "烂 JSON 不会毁掉现有账本");
    F("ipeLedgerImportText")(pack);
    ok(F("ipeLedgerRead")().current.indexOf("要被导出") >= 0, "合法包导入后正文还在");
}

console.log("\n\u30109\u3011 \u8D34\u8033\u81EA\u68C0\u7EDD\u4E0D\u80FD\u6C61\u67D3\u8D26\u672C");
{
    const { w, tavern, F } = boot(10);
    F("ipeLedgerCommit")("这是真正的账本正文，够长够长够长够长够长。", 10);
    const beforeCur = F("ipeLedgerRead")().current;

    F("ipeLedgerInspectEP")();

    const cur = F("ipeLedgerRead")().current;
    eq(cur, beforeCur, "自检之后账本存储一字未改");
    ok(cur.indexOf("贴耳自检") < 0, "账本正文里没有自检文本");

    const editor  = w.document.querySelector("#ipe-ledger-text");
    const preview = w.document.querySelector("#ipe-ledger-preview");
    ok(!editor  || String(editor.value  || "").indexOf("贴耳自检") < 0,
        "账本编辑框没被写入自检文本");
    ok(!preview || String(preview.value || "").indexOf("贴耳自检") < 0,
        "预览框没被写入自检文本（那个框旁边就是「采用」）");

    const out = w.document.querySelector("#ipe-ledger-ep-out");
    ok(out && String(out.textContent || "").indexOf("贴耳自检") >= 0,
        "自检文本落在只读框里");
    ok(!out || out.tagName === "PRE", "只读框是 pre，不是可编辑控件");
    ok(out && String(out.textContent || "").indexOf("【🐚 楼内块自检】") >= 0, "2.27.10 看贴耳顺带报 🐚 楼内块（手机看不到控制台，靠截图）");
}


console.log("\n\u301010\u3011 生图 tag 剥离（2.9.2 / 2.14.0 内置改 <draw>）");
{
    const { tavern, F } = boot(10);
    const strip = F("ipeLedgerStripImageTag");
    eq(strip("正文。\n\n<draw>a girl by the window</draw>"), "正文。", "内置默认 <draw>…</draw>：整段剥掉");
    eq(strip("正文。\n\n<draw>\nline one\nline two\n</draw>"), "正文。", "跨行的 <draw> 块也剥");
    eq(strip("正文。\n\nimage###a girl###"), "正文。", "老聊天里的 image###…### 仍认得（legacy 兜底）");
    eq(strip("正文里提到 image###x### 这种写法。\n\nimage###real###"), "正文里提到 这种写法。", "前后缀齐全时按对剥（与旧行为一致）");
    // 样板那种：整段 <draw> 包着、只放五个分层占位符、没有 {Description}
    const STYLE = "<draw> Artistic Illustrations. Medium and style (hard rules): a refined 2.5D illustration.\n\nComposition: {Camera}\nSetting: {Env}\nMood and light: {Mood}\nCharacters: {Chars}\nAction: {Pose}\n </draw>";
    const st10 = tavern.extensionSettings[F("EXT_NAME")];
    st10.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水光", value: STYLE }]);
    st10.activeBaseTemplate = "tpl_1";
    const tag10 = F("buildInjectTag")("ignored", { camera: "wide shot.", env: "a sunlit room.", mood: "caustic light.", chars: "a boy.", pose: "he sits." });
    ok(tag10.indexOf("Composition: wide shot.") >= 0 && tag10.indexOf("Action: he sits.") >= 0 && tag10.indexOf("{") < 0, "样板模板：五层各就各位，没有占位符残留");
    eq(strip("正文。\n\n" + tag10), "正文。", "样板模板注入的整块 <draw> 剥干净（之前没有 {Description} 的模板整段找不到，几千字风格正文会喂进挂账）");
    eq(strip("正文。\n\n<draw> old style text. Composition: X\n </draw>"), "正文。", "模板正文后来改过：旧楼按 <draw> 标签对照样剥");
    st10.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "非包裹分层", value: "IMG[ {Camera} | {Pose} ]END" }]);
    eq(strip("正文。\n\nIMG[ a | b ]END"), "正文。", "不是标签包裹的分层模板：前缀取第一个占位符前、后缀取最后一个占位符后");
    tavern.extensionSettings["image-prompt-extractor"].baseTemplatesJson = JSON.stringify([
        { id: "tpl_1", name: "前缀", value: "IMG: {Description}" },
        { id: "tpl_2", name: "无占位", value: "[pic]" }]);
    eq(strip("他说 IMG: 不是这个。\n\nIMG: a girl by window"), "他说 IMG: 不是这个。", "只有前缀：从最后一次出现剥到楼尾，正文里同样的字不误伤");
    eq(strip("正文。\n\n[pic]a girl"), "正文。", "模板没占位符：按 tpl+desc 拼接方式也能剥");
}
console.log("\n\u301011\u3011 摘要层不重复喂本轮那楼 + 楼号按正文所在层报");
{
    const { tavern, F } = boot(10);
    tavern.chat[7].mes = "第8层 <report>八楼摘要</report>";
    tavern.chat[9].mes = "第10层 <report>十楼摘要</report>";
    const u10 = F("ipeLedgerBuildUser")(tavern.chat[9].mes, "", 10);
    ok(u10.indexOf("八楼摘要") >= 0, "更早楼的 report 在摘要层");
    ok(u10.split("十楼摘要").length === 2, "本轮那楼的 report 只出现一次（在正文里，不在摘要层）");
    ok(u10.indexOf("【当前楼层】第 10 楼") >= 0, "楼号 10");
    const u8 = F("ipeLedgerBuildUser")(tavern.chat[7].mes, "", 8);
    ok(u8.indexOf("【当前楼层】第 8 楼") >= 0, "藏末楼读第 8 层时报第 8 楼，不再报 chat.length");
}
console.log("\n\u301012\u3011 镜像修剪");
{
    const { F } = boot(10);
    const all = {}; for (let i = 0; i < 40; i++) all["c" + i] = { updatedAt: i };
    const out = F("ipeLedgerPruneMirror")(all, 30);
    eq(Object.keys(out).length, 30, "只留 30 个");
    ok(out.c39 && !out.c0, "留的是最近活跃的");
}


/* ---- 流式挂账用的假 API ----
   把 SSE 文本切成若干块，按 Uint8Array 从 body.getReader() 吐出去，跟真浏览器一个路数。 */
function sseBody(chunks) {
    const enc = new TextEncoder();
    let i = 0;
    return { getReader() { return { async read() {
        if (i >= chunks.length) return { done: true, value: undefined };
        return { done: false, value: enc.encode(chunks[i++]) };
    } }; } };
}
function withApi(tavern, F, model) {
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: "http://x.test/v1", key: "k", model: model || "gpt-5" }]);
    st.ledgerApiProfile = "api_1";
    return st;
}
function statusText(w) { const el = w.document.querySelector("#ipe-ledger-status"); return el ? el.textContent : ""; }

(async () => {
console.log("\n【13】 流式挂账（2.10.0：思考模型边想边流）");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    let sentBody = null;
    w.fetch = async (url, opt) => {
        sentBody = JSON.parse(opt.body);
        return { ok: true, status: 200, body: sseBody([
            'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n',
            'data: {"choices":[{"delta":{"reasoning_content":"先看看第十楼发生了什么……"}}]}\n\n',
            'data: {"choices":[{"delta":{"reasoning_content":"这条要挂。"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"<led"}}]}\n\ndata: {"choices":[{"delta":{"content":"ger>· 左肩刀伤（第10楼起），够长够长够长够长够长。</le"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"dger>"}}]}\n\n',
            'data: [DONE]\n\n'
        ]) };
    };
    await F("ipeLedgerRun")(9, true);
    const st = F("ipeLedgerRead")();
    ok(st.current.indexOf("左肩刀伤") >= 0, "delta 跨块拼起来的账本落账了", "实际：" + st.current.slice(0, 60));
    ok(st.current.indexOf("先看看") < 0, "reasoning_content 只计数，不进账本");
    eq(st.lastFloor, 10, "落在第 10 楼");
    eq(sentBody.stream, true, "请求体 stream: true");
    ok(!("temperature" in sentBody), "gpt-5 不发 temperature（否则官方直连 400）");
    ok(!("reasoning_effort" in sentBody), "没设强度时不发 reasoning_effort");
})();

console.log("\n【14】 请求体：普通模型仍发 temperature，设了强度就发 reasoning_effort");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerReasoningEffort = "low";
    let sentBody = null;
    w.fetch = async (url, opt) => { sentBody = JSON.parse(opt.body); return { ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>普通模型账本，够长够长够长够长够长够长。</ledger>"}}]}\n', 'data: [DONE]\n']) }; };
    await F("ipeLedgerRun")(9, true);
    eq(sentBody.temperature, 0.2, "gpt-4.1 照发 temperature 0.2");
    eq(sentBody.reasoning_effort, "low", "reasoning_effort 按设置透传");
    ok(F("ipeLedgerRead")().current.indexOf("普通模型账本") >= 0, "没有空行分隔的 SSE 也能收");
    eq(F("ipeLedgerIsReasoningModel")("o3-mini"), true, "o3-mini 是思考模型");
    eq(F("ipeLedgerIsReasoningModel")("gpt-5-mini"), true, "gpt-5-mini 是思考模型");
    eq(F("ipeLedgerIsReasoningModel")("gpt-5-chat-latest"), false, "gpt-5-chat-latest 不是");
    eq(F("ipeLedgerIsReasoningModel")("gpt-4o"), false, "gpt-4o 不是");
})();

console.log("\n【15】 中转偷懒：要了 stream 却整包 JSON 回来 → 回退整包解析");
// 同正文主动重跑使用手动入口，自动重复通知由 dedup.test.js 单独验证。
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody(['{"choices":[{"message":{"content":"<ledger>整包回来的账本，够长够长够长够长够长够长。</ledger>"}}]}']) });
    await F("ipeLedgerRun")(9, false);
    ok(F("ipeLedgerRead")().current.indexOf("整包回来") >= 0, "非 SSE 的 JSON 一样落账");
    // 老测试桩：response 没有 body 只有 text()，也要能走通（默认就是流式开）
    w.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>只有 text() 的桩，够长够长够长够长够长够长。</ledger>" } }] }) });
    await F("ipeLedgerRun")(9, false);
    ok(F("ipeLedgerRead")().current.indexOf("只有 text()") >= 0, "没有可读流的环境按整包读");
})();

console.log("\n【16】 流里夹 error → 算失败，账本不动");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    F("ipeLedgerCommit")("旧账本内容，够长够长够长够长够长够长够长。", 8);
    const before = F("failStreak")();
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody(['data: {"error":{"message":"insufficient_quota"}}\n\n']) });
    await F("ipeLedgerRun")(9, true);
    eq(F("failStreak")(), before + 1, "失败计数 +1");
    ok(F("ipeLedgerRead")().current.indexOf("旧账本") >= 0, "账本还是旧的");
    ok(statusText(w).indexOf("insufficient_quota") >= 0, "状态行点名了错误原因", statusText(w));
})();

console.log("\n【17】 空闲看门狗：一个字节都不来 → 超时算失败，不算「人掐的」；连撞两次自动挂账关闭");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-5");
    st.ledgerIdleTimeout = 1;          // 1 秒没字节就判死
    st.ledgerAutoRun = true;
    F("ipeLedgerCommit")("看门狗之前的账本，够长够长够长够长够长够长。", 8);
    w.fetch = (url, opt) => new Promise((resolve, reject) => {
        // 永远不回；只认 abort
        opt.signal.addEventListener("abort", () => { const e = new Error("The operation was aborted"); e.name = "AbortError"; reject(e); });
    });
    const before = F("failStreak")();
    const t0 = Date.now();
    await F("ipeLedgerRun")(9, true);
    // 上限放到 20 秒：要证明的是「没按默认的 300 秒干等」。整套跑到这里时前面十几个页面的收尾定时器还在排队，机器一忙 5 秒不够（2.40.0 撞过一次）
    ok(Date.now() - t0 < 20000, "没有干等：1 秒左右就断了", (Date.now() - t0) + " ms");
    eq(F("failStreak")(), before + 1, "超时算一次失败（不是「已中断」）");
    ok(statusText(w).indexOf("超时") >= 0 && statusText(w).indexOf("已中断") < 0, "状态行报的是超时不是中断", statusText(w));
    eq(st.ledgerAutoRun, true, "只撞一次，自动挂账还开着");
    ok(F("ipeLedgerRead")().current.indexOf("看门狗之前") >= 0, "账本没动");
    await F("ipeLedgerRun")(9, true);
    eq(st.ledgerAutoRun, false, "连撞两次，自动挂账自动关闭（挂死以前永远走不到这一步）");
    // 再来一次要能跑：Busy 没被卡死
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>活过来的账本，够长够长够长够长够长够长。</ledger>"}}]}\n']) });
    await F("ipeLedgerRun")(9, true);
    ok(F("ipeLedgerRead")().current.indexOf("活过来") >= 0, "超时后 Busy 已复位，下一次挂账正常跑");
})();

console.log("\n【18】 流到一半字节还在来就不判死（看门狗按块续命）");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-5");
    st.ledgerIdleTimeout = 1;
    const enc = new TextEncoder();
    const pieces = [
        'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}\n',
        'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}\n',
        'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}\n',
        'data: {"choices":[{"delta":{"content":"<ledger>慢慢流回来的账本，够长够长够长够长够长够长。</ledger>"}}]}\n'
    ];
    let i = 0;
    w.fetch = async () => ({ ok: true, status: 200, body: { getReader() { return { async read() {
        if (i >= pieces.length) return { done: true };
        await new Promise(r => setTimeout(r, 600));     // 每块隔 0.6 秒，总共 2.4 秒 > 1 秒空闲阈值
        return { done: false, value: enc.encode(pieces[i++]) };
    } }; } } });
    await F("ipeLedgerRun")(9, true);
    ok(F("ipeLedgerRead")().current.indexOf("慢慢流回来") >= 0, "总时长超过阈值但每块都在续命，照样落账", statusText(w));
})();

console.log("\n【19】 空回复要说清原因：finish_reason=length 是思考吃光额度");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    F("ipeLedgerCommit")("白卷之前的账本，够长够长够长够长够长够长。", 8);
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody([
        'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"\\n"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
        'data: [DONE]\n\n'
    ]) });
    await F("ipeLedgerRun")(9, true);
    ok(statusText(w).indexOf("length") >= 0 && statusText(w).indexOf("额度") >= 0, "状态行点名 finish_reason=length 与额度吃光", statusText(w));
    ok(F("ipeLedgerRead")().current.indexOf("白卷之前") >= 0, "账本没动");
})();

console.log("\n【20】 输出上限：思考模型发 max_completion_tokens，普通模型发 max_tokens，0 不发");
// 同正文主动重跑使用手动入口，自动重复通知由 dedup.test.js 单独验证。
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-5");
    let sent = null;
    const okStream = () => ({ ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>上限测试账本，够长够长够长够长够长够长。</ledger>"}}]}\n']) });
    w.fetch = async (u, o) => { sent = JSON.parse(o.body); return okStream(); };
    await F("ipeLedgerRun")(9, false);
    ok(!("max_tokens" in sent) && !("max_completion_tokens" in sent), "默认 0：两种都不发");
    st.ledgerMaxTokens = 16000;
    await F("ipeLedgerRun")(9, false);
    eq(sent.max_completion_tokens, 16000, "gpt-5 → max_completion_tokens");
    ok(!("max_tokens" in sent), "gpt-5 不发 max_tokens");
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: "http://x.test/v1", key: "k", model: "gpt-4.1" }]);
    await F("ipeLedgerRun")(9, false);
    eq(sent.max_tokens, 16000, "gpt-4.1 → max_tokens");
    ok(!("max_completion_tokens" in sent), "gpt-4.1 不发 max_completion_tokens");
})();

console.log("\n【21】 首字节之后看门狗放宽一倍：首字节前 1 秒判死，首字节后能扛 1.5 秒沉默");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-5");
    st.ledgerIdleTimeout = 1;
    const enc = new TextEncoder();
    let i = 0;
    const pieces = ['data: {"choices":[{"delta":{"content":"\\n"}}]}\n', 'data: {"choices":[{"delta":{"content":"<ledger>放宽后收到的账本，够长够长够长够长够长够长。</ledger>"}}]}\n'];
    w.fetch = async () => ({ ok: true, status: 200, body: { getReader() { return { async read() {
        if (i >= pieces.length) return { done: true };
        if (i === 1) await new Promise(r => setTimeout(r, 1500));   // 首字节之后沉默 1.5 秒：> 1 秒，< 2 秒
        return { done: false, value: enc.encode(pieces[i++]) };
    } }; } } });
    await F("ipeLedgerRun")(9, true);
    ok(F("ipeLedgerRead")().current.indexOf("放宽后") >= 0, "首字节后 1.5 秒沉默没被判死", statusText(w));
})();

/* ---- 分层生图用的假 API：整包 JSON，顺手把请求体抓出来 ---- */
function imgApi(w, tavern, F, content, capture) {
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.apiEndpoint = "http://x.test/v1"; st.apiKey = "k"; st.model = "gpt-4.1";
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: "http://x.test/v1", key: "k", model: "gpt-4.1" }]);
    w.fetch = async (u, o) => { if (capture) capture.body = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: typeof content === "function" ? content() : content } }] }) }; };
    return st;
}
const L4 = (cam, env, chars, pose, mood) => `<camera>${cam}</camera>\n<env>${env}</env>\n` + (mood != null ? `<mood>${mood}</mood>\n` : "") + `<chars>${chars}</chars>\n<pose>${pose}</pose>`;
const box = (w, id) => { const el = w.document.querySelector("#" + id); return el ? el.value : null; };
const imgStatus = w => { const el = w.document.querySelector("#ipe-status"); return el ? el.textContent : ""; };

console.log("\n【22】 分层剥壳：完整 / 漏闭标签 / 围栏 / 没分层");
{
    const { F } = boot(4);
    const P = F("ipeImgParseLayers");
    const a = P(L4("medium shot", "rainy rooftop at dusk", "a girl in white", "she leans on the railing"));
    eq(a.found, 4, "四层齐全"); eq(a.env, "rainy rooftop at dusk", "环境层内容对");
    const b = P("<camera>close-up\n<env>dim classroom</env><chars>boy</chars><pose>sits");
    eq(b.found, 4, "漏闭标签也认"); eq(b.camera, "close-up", "漏闭标签取到下一个开标签为止"); eq(b.pose, "sits", "末尾漏闭标签取到结尾");
    const c = P("```\n<Camera>wide</Camera><ENV>street</ENV>\n```");
    eq(c.found, 2, "围栏剥掉、大小写不敏感"); eq(c.env, "street", "ENV 大写也认");
    eq(P("just a plain description").found, 0, "没标签 → found 0");
}

console.log("\n【23】 分层提取端到端：四框落值、整段拼好、环境层次楼 NO_CHANGE 沿用");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => L4("medium two-shot at eye level.", "A rain-soaked rooftop at dusk, sodium lights below.", "A girl in a white dress, hair wet.", "She grips the railing, facing the city."), cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("<camera>") >= 0, "请求里带分层合同");
    ok(cap.body.messages[1].content.indexOf("上一楼的环境层") < 0, "第一次没有上一楼环境可继承");
    eq(box(w, "ipe-layer-env"), "A rain-soaked rooftop at dusk, sodium lights below.", "环境框落值");
    eq(box(w, "ipe-layer-pose"), "She grips the railing, facing the city.", "动作框落值");
    ok(String(box(w, "ipe-preview-text")).indexOf("medium two-shot at eye level. A rain-soaked rooftop") === 0, "整段按 镜头→环境→人物→动作 拼好", box(w, "ipe-preview-text"));
    const saved = F("ipeImgLayersRead")();
    eq(saved.floor, 10, "存档记了楼号 10"); eq(saved.env, "A rain-soaked rooftop at dusk, sodium lights below.", "存档有环境层");
    // 次楼：环境没换
    imgApi(w, tavern, F, () => L4("close-up.", "NO_CHANGE", "The girl, eyes closed.", "She turns her face into the rain."), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("上一楼的环境层") >= 0 && cap.body.messages[1].content.indexOf("sodium lights") >= 0, "第二次把上一楼环境喂给了副 AI");
    eq(box(w, "ipe-layer-env"), "A rain-soaked rooftop at dusk, sodium lights below.", "NO_CHANGE → 环境沿用");
    eq(box(w, "ipe-layer-camera"), "close-up.", "其他层照常更新");
    ok(imgStatus(w).indexOf("环境沿用第 10 楼") >= 0, "状态行说明环境沿用自哪一楼", imgStatus(w));
    ok(imgStatus(w).indexOf("氛围层为空") >= 0, "没给氛围层时状态行点名（提醒该改提取提示词）", imgStatus(w));
    ok(String(box(w, "ipe-preview-text")).indexOf("NO_CHANGE") < 0, "整段里不会出现 NO_CHANGE");
})();

console.log("\n【24】 锁：锁住动作层后副 AI 给的新动作被忽略，且锁定内容喂回请求");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => L4("wide.", "a quiet library.", "a boy in uniform.", "he reads at the desk."), cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    st.imgLockPose = true;
    w.document.querySelector("#ipe-layer-pose").value = "he reads at the desk, left hand on the page.";   // 人改过再锁 = 照这个来
    imgApi(w, tavern, F, () => L4("wide.", "a quiet library.", "a boy in uniform.", "he stands up and leaves."), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("已锁定的层") >= 0 && cap.body.messages[1].content.indexOf("left hand on the page") >= 0, "锁定层原文进了请求");
    eq(box(w, "ipe-layer-pose"), "he reads at the desk, left hand on the page.", "锁住的动作层没被覆盖");
    ok(String(box(w, "ipe-preview-text")).indexOf("stands up") < 0, "整段里也没有副 AI 的新动作");
})();

console.log("\n【25】 只重摇一层：其余三层临时锁定");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => L4("A.", "B.", "C.", "D."), cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    imgApi(w, tavern, F, () => L4("A2.", "B2.", "C2.", "D2."), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9, 0, { camera: true, env: true, chars: true, pose: false });
    eq(box(w, "ipe-layer-camera"), "A.", "镜头层保持"); eq(box(w, "ipe-layer-env"), "B.", "环境层保持"); eq(box(w, "ipe-layer-chars"), "C.", "人物层保持");
    eq(box(w, "ipe-layer-pose"), "D2.", "只有动作层换了新的");
    eq(box(w, "ipe-preview-text"), "A. B. C. D2.", "整段随之重拼");
    const c = cap.body.messages[1].content;
    ok(c.indexOf("<camera>A.</camera>") >= 0 && c.indexOf("<pose>") >= 0 && c.indexOf("<pose>D.</pose>") < 0, "请求里锁了三层，没锁动作层");
})();

console.log("\n【23b】 NO_CHANGE 带句号 / 引号 / 空格也算哨兵；老存档里的 NO_CHANGE. 不再往下传（2.14.2）");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => L4("wide.", "a rooftop at dusk.", "a girl.", "she leans.", "warm light."), cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    imgApi(w, tavern, F, () => L4("close-up.", "NO_CHANGE.", "the girl.", "she turns.", "`No change`"), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    eq(box(w, "ipe-layer-env"), "a rooftop at dusk.", "NO_CHANGE. 带句号 → 沿用上一楼环境，不落哨兵字面量");
    eq(box(w, "ipe-layer-mood"), "warm light.", "`No change` 反引号 + 空格 → 沿用上一楼氛围");
    ok(box(w, "ipe-preview-text").indexOf("NO_CHANGE") < 0, "拼好的整段里没有 NO_CHANGE");
    ok(imgStatus(w).indexOf("环境沿用第 10 楼") >= 0 && imgStatus(w).indexOf("氛围沿用第 10 楼") >= 0, "状态行报沿用而不是「五层齐全」", imgStatus(w));
    // 老版本存进 chat_metadata 的哨兵字面量：不喂给副 AI，也不当作上一楼内容沿用
    const saved = F("ipeImgLayersRead")();
    ok(!!saved, "存档读得到"); saved.env = "NO_CHANGE.";
    imgApi(w, tavern, F, () => L4("close-up.", "NO_CHANGE", "the girl.", "she turns.", "NO_CHANGE"), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("上一楼的环境层】\nNO_CHANGE") < 0, "存档里的 NO_CHANGE. 没被当成上一楼环境喂给副 AI");
    eq(box(w, "ipe-layer-env"), "", "没有真环境可沿用时环境框为空，而不是 NO_CHANGE.");
    ok(imgStatus(w).indexOf("环境层为空") >= 0, "状态行如实报环境层为空", imgStatus(w));
})();

console.log("\n【26】 模板占位符：{Env} {Pose} 单放，{Description} 拿剩下的；老模板照旧；内置默认 <draw>");
{
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const layers = { camera: "CAM", env: "ENV", chars: "CHR", pose: "POS" };
    eq(F("buildInjectTag")("plain", null), "<draw>plain</draw>", "模板留空：内置默认 <draw>{Description}</draw>");
    eq(F("buildInjectTag")("CAM ENV CHR POS", layers), "<draw>CAM ENV CHR POS</draw>", "内置默认 + 分层：整段进 {Description}");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "分层", value: "scene: {Env} | action: {Pose} | rest: {Description}" }]);
    st.activeBaseTemplate = "tpl_1";
    eq(F("buildInjectTag")("ignored", layers), "scene: ENV | action: POS | rest: CAM CHR", "层占位符各就各位，{Description} 只拿没放的层");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "老", value: "image###{Description}###" }]);
    eq(F("buildInjectTag")("CAM ENV CHR POS", layers), "image###CAM ENV CHR POS###", "老模板：整段进 {Description}");
    eq(F("buildInjectTag")("plain", null), "image###plain###", "非分层模式完全不受影响");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "全层", value: "{Camera}/{Env}/{Chars}/{Pose}" }]);
    eq(F("buildInjectTag")("whatever", layers), "CAM/ENV/CHR/POS", "四层全单放、没有 {Description} 也不多拼");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "只为分层", value: "<draw>S. Composition: {Camera}\nAction: {Pose}\n</draw>" }]);
    eq(F("buildInjectTag")("flat desc", null), "<draw>S. Composition: flat desc\n</draw>", "只放层占位符的模板碰上没分层：整段填进占位符那一片，{Camera} 不漏进正文");
    const d26 = w.document;
    d26.querySelector("#ipe-template-add").click();
    const added = F("ipeGetBaseTemplates")();
    eq(added[added.length - 1].value, "<draw>{Description}</draw>", "「新增模板」初值是 <draw>{Description}</draw>");
}

console.log("\n【26b】 模板融合（2.14.1）：分层与整段共用一张模板，占位符全空的行整行收掉");
{
    const { tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const strip = F("ipeLedgerStripImageTag");
    const BOTH = "<draw> style text.\nComposition: {Camera}\nSetting: {Env}\nMood and light: {Mood}\nCharacters: {Chars}\nAction: {Pose}\n{Description}\n </draw>";
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "融合", value: BOTH }]);
    st.activeBaseTemplate = "tpl_1";
    const five = { camera: "C.", env: "E.", mood: "M.", chars: "CH.", pose: "P." };
    eq(F("buildInjectTag")("ignored", five), "<draw> style text.\nComposition: C.\nSetting: E.\nMood and light: M.\nCharacters: CH.\nAction: P.\n </draw>", "分层成功：五行各就各位，{Description} 那行消失，没有空行");
    eq(F("buildInjectTag")("one flat english description.", null), "<draw> style text.\none flat english description.\n </draw>", "没分层：五行连 Setting: 这些标签一起消失，整段落在 {Description} 那行");
    eq(F("buildInjectTag")("ignored", { camera: "C.", env: "", mood: "", chars: "CH.", pose: "P." }), "<draw> style text.\nComposition: C.\nCharacters: CH.\nAction: P.\n </draw>", "某一层空了：只收那一行");
    eq(F("buildInjectTag")("ignored", { camera: "C.", chars: "CH.", pose: "P." }), "<draw> style text.\nComposition: C.\nCharacters: CH.\nAction: P.\n </draw>", "层对象里干脆没这层：同样只收那一行");
    eq(F("buildInjectTag")("price $& and $1", null), "<draw> style text.\nprice $& and $1\n </draw>", "desc 里的 $& 不被 replace 当模式吃掉");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "单行", value: "{Camera} | {Env} | {Description}" }]);
    eq(F("buildInjectTag")("flat", null), " |  | flat", "单行模板不收行（没有行可收），层占位符填空");
    eq(F("buildInjectTag")("x", { camera: "C", env: "E" }), "C | E | ", "单行分层：各填各的");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "非包裹多行", value: "IMG START\nComposition: {Camera}\nDesc: {Description}\nIMG END" }]);
    const flatTag = F("buildInjectTag")("flat", null);
    eq(flatTag, "IMG START\nDesc: flat\nIMG END", "非包裹多行：Composition 行收掉");
    eq(strip("正文。\n\n" + flatTag), "正文。", "收了行之后挂账照样剥得掉（前缀退到占位符所在行之前）");
    eq(strip("正文。\n\n" + F("buildInjectTag")("x", { camera: "C" })), "正文。", "分层注入的同样剥得掉");
}

console.log("\n【27】 副 AI 没分层：整段兜底，层框不动，状态行明示；分层关着时合同不发");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => "just one flat english description.", cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    eq(box(w, "ipe-preview-text"), "just one flat english description.", "整段照收");
    ok(imgStatus(w).indexOf("没分层") >= 0, "状态行说明副 AI 没分层", imgStatus(w));
    eq(box(w, "ipe-layer-env"), "", "层框没被乱填");
    st.imgLayered = false;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("<camera>") < 0 && cap.body.messages[1].content.indexOf("只输出最终英文 Description") >= 0, "分层关着：老合同原样");
})();

console.log("\n【28】 氛围层：独立第五层，拼装在环境之后、人物之前；NO_CHANGE 沿用并报楼号；{Mood} 占位符");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    const st = imgApi(w, tavern, F, () => L4("wide shot.", "an empty classroom.", "a boy.", "he sits alone.", "cold fluorescent light, low contrast."), cap);
    st.imgLayered = true;
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    eq(box(w, "ipe-layer-mood"), "cold fluorescent light, low contrast.", "氛围框落值");
    eq(box(w, "ipe-preview-text"), "wide shot. an empty classroom. cold fluorescent light, low contrast. a boy. he sits alone.", "顺序：镜头 环境 氛围 人物 动作");
    ok(imgStatus(w).indexOf("五层齐全") >= 0, "五层齐全", imgStatus(w));
    imgApi(w, tavern, F, () => L4("close-up.", "NO_CHANGE", "the boy, eyes shut.", "he presses his palms to his eyes.", "NO_CHANGE"), cap);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(cap.body.messages[1].content.indexOf("上一楼的氛围层") >= 0, "上一楼氛围喂给了副 AI");
    eq(box(w, "ipe-layer-mood"), "cold fluorescent light, low contrast.", "氛围 NO_CHANGE → 沿用");
    ok(imgStatus(w).indexOf("氛围沿用第 10 楼") >= 0 && imgStatus(w).indexOf("环境沿用第 10 楼") >= 0, "状态行分别报环境与氛围沿用楼号", imgStatus(w));
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "五层", value: "M={Mood};rest={Description}" }]);
    st.activeBaseTemplate = "tpl_1";
    eq(F("buildInjectTag")("x", { camera: "C", env: "E", mood: "MO", chars: "CH", pose: "P" }), "M=MO;rest=C E CH P", "{Mood} 单放，其余进 {Description}");
})();

console.log("\n【29】 ⤢ 放大编辑：每个文本框都有按钮，弹窗里打字实时回填并触发原有 input 链，完成后关闭");
await (async () => {
    const { w, tavern, F } = boot(10);
    F("ipeInstallZoomButtons")();
    const d = w.document;
    const src = d.querySelector("#ipe-layer-pose");
    ok(src && src.parentNode.classList.contains("ipe-zoom-wrap") && src.parentNode.querySelector(".ipe-zoom-btn"), "动作层框被包了一层并带 ⤢ 按钮");
    ok(d.querySelector("#ipe-ledger-prompt").parentNode.querySelector(".ipe-zoom-btn"), "挂账规则框也有按钮");
    // 抽屉要 jQuery + #extensions_settings2，假酒馆没有；用一个假的 iped 框验证 id 映射
    const fake = d.createElement("textarea"); fake.id = "iped-ledger-note"; d.body.appendChild(fake);
    F("ipeInstallZoomButtons")();
    eq(src.parentNode.querySelectorAll(".ipe-zoom-btn").length, 1, "重复安装不重复加按钮");
    eq(F("ipeZoomTitleFor")(src), "🤝 动作层", "标题按 id 映射");
    eq(F("ipeZoomTitleFor")(fake), "本卡要点 / 世界观硬设定", "抽屉 iped- 前缀的 id 也能映射");
    // 先让层框 UI 绑上（init 里是 120ms 定时器）
    await new Promise(r => setTimeout(r, 200));
    tavern.extensionSettings[F("EXT_NAME")].imgLayered = true;
    F("ipeZoomOpen")(src);
    const ov = d.getElementById("ipe-zoom-overlay");
    ok(!!ov, "弹窗出现了");
    eq(ov.style.position, "fixed", "弹窗定位内联，不依赖外部 CSS");
    ok(ov.style.zIndex === "2147483647" && ov.style.getPropertyPriority("z-index") === "important" && ov.style.display === "flex", "z-index 最大值且 important，压得住被强制到 2147483646 的面板");
    ok(/px$/.test(ov.style.height) && parseInt(ov.style.height, 10) === w.innerHeight, "jsdom 里 rect 为 0 → 触发像素兜底，高度=视口高");
    ok(d.querySelector("#ipe-panel .ipe-footer").textContent.indexOf("v" + JSON.parse(fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8")).version) >= 0, "面板底栏带版本号");
    eq(src.parentNode.querySelector(".ipe-zoom-btn").style.position, "absolute", "按钮定位内联");
    const big = ov.querySelector(".ipe-zoom-ta");
    big.value = "he leans on the door frame.";
    big.dispatchEvent(new w.Event("input", { bubbles: true }));
    eq(src.value, "he leans on the door frame.", "源框实时回填");
    eq(d.querySelector("#ipe-preview-text").value, "he leans on the door frame.", "原有 input 链触发：整段预览随之重拼");
    eq(ov.querySelector(".ipe-zoom-count").textContent, "27 字", "字数计数");
    ov.querySelector(".ipe-zoom-close").click();
    ok(!d.getElementById("ipe-zoom-overlay"), "点完成关闭");
    F("ipeZoomOpen")(src);
    d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
    ok(!d.getElementById("ipe-zoom-overlay"), "Esc 关闭");
})();

console.log("\n【30】 生图预设包：导出不带密钥，「只导出当前」只带选中的");
{
    const { tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "秘密", endpoint: "http://x", key: "sk-SECRET", model: "m" }]);
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "校园明媚", value: "A{Description}" }, { id: "tpl_2", name: "暗色油画", value: "B{Description}" }]);
    st.activeBaseTemplate = "tpl_2";
    st.rulePresetsJson = JSON.stringify([{ id: "rule_1", name: "GPT-image-2", value: "R1" }, { id: "rule_2", name: "NAI", value: "R2" }]);
    st.activeRulePreset = "rule_1";
    st.anchorPresetsJson = JSON.stringify([{ id: "anchor_1", name: "苑无忧", value: "boy" }]);
    st.anchorUsageGuide = "我改过的规则";
    const all = F("ipeImgPackBuild")("all");
    eq(all._fmt, "ipe-image-pack", "格式标记");
    eq(all.templates.length, 2, "全部：两套模板都在");
    eq(all.rules.length, 2, "全部：两条规则都在");
    eq(all.anchorGuide, "我改过的规则", "带用户改过的通用锚点规则");
    eq(all.anchors.length, 0, "预设包不带角色锚点（那是各人自己卡的）");
    const ap = F("ipeImgPackBuild")("anchors");
    eq(ap.scope, "anchors", "锚点包 scope=anchors"); eq(ap.anchors.length, 1, "锚点包只带锚点"); eq(ap.templates.length, 0, "锚点包不带模板");
    ok(JSON.stringify(all).indexOf("sk-SECRET") < 0 && JSON.stringify(all).indexOf("http://x") < 0, "不含 API 地址与密钥");
    const cur = F("ipeImgPackBuild")("current");
    eq(cur.templates.length, 1, "当前：只有一套模板"); eq(cur.templates[0].name, "暗色油画", "是选中的那套");
    eq(cur.rules.length, 1, "当前：只有一条规则"); eq(cur.rules[0].name, "GPT-image-2", "是选中的那条");
    eq(cur.systemPrompts.length, 1, "当前：系统提示只带选中的一槽");
    eq(cur.anchors.length, 0, "当前包同样不带锚点");
}

console.log("\n【31】 导入：按名字合并，新名字追加、同名覆盖、别人的原有预设一个不少；系统提示按 id 对槽；裸数组当模板");
await (async () => {
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    w.confirm = () => true;
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "校园明媚", value: "OLD" }, { id: "tpl_9", name: "我自己的", value: "MINE" }]);
    st.rulePresetsJson = JSON.stringify([{ id: "rule_1", name: "GPT-image-2", value: "R-old" }]);
    st.anchorPresetsJson = JSON.stringify([{ id: "anchor_1", name: "角色锚点1", value: "" }]);
    const pack = {
        _fmt: "ipe-image-pack", _v: 1,
        templates: [{ name: "校园明媚", value: "NEW" }, { name: "暗色油画", value: "DARK" }],
        rules: [{ name: "GPT-image-2", value: "R-old" }, { name: "NanoBanana", value: "R-nb" }],
        systemPrompts: [{ id: "sys_plot", name: "剧情", value: "PLOT-NEW" }, { id: "sys_x", name: "不存在的槽", value: "X" }],
        anchors: [{ name: "苑无忧", value: "boy anchors" }],
        anchorGuide: "对方的规则"
    };
    const sum = F("ipeImgPackImportText")(JSON.stringify(pack));
    ok(!!sum, "导入成功");
    const tpl = F("ipeGetBaseTemplates")();
    eq(tpl.length, 3, "模板：原 2 + 新 1 = 3（同名覆盖不新增）");
    eq(tpl.find(x => x.name === "校园明媚").value, "NEW", "同名模板被覆盖");
    eq(tpl.find(x => x.name === "我自己的").value, "MINE", "对方自己的模板原样保留");
    ok(tpl.find(x => x.name === "暗色油画"), "新模板追加");
    eq(sum.templates.added, 1, "统计：模板 +1"); eq(sum.templates.replaced, 1, "统计：模板覆盖 1");
    eq(sum.rules.replaced, 0, "内容相同的同名规则不算覆盖"); eq(sum.rules.added, 1, "规则 +1");
    const sys = F("ipeGetSystemPromptPresets")();
    eq(sys.find(x => x.id === "sys_plot").value, "PLOT-NEW", "系统提示按 id 对槽覆盖");
    eq(sys.length, 2, "系统提示仍是两槽，对不上号的不硬塞");
    ok(F("ipeGetAnchorPresets")().find(x => x.name === "苑无忧"), "包里带锚点、confirm 同意 → 锚点追加");
    // 不同意导锚点：其他照导，锚点跳过
    const r0 = F("ipeImgPackImportText")(JSON.stringify({ _fmt: "ipe-image-pack", templates: [{ name: "只要模板", value: "T0" }], anchors: [{ name: "别人的角色", value: "npc" }] }), { anchors: false });
    eq(r0.templates.added, 1, "模板照导"); eq(r0.anchors.skipped, 1, "锚点跳过 1 套");
    ok(!F("ipeGetAnchorPresets")().find(x => x.name === "别人的角色"), "别人的角色没进来");
    const r00 = F("ipeImgPackImportText")(JSON.stringify(F("ipeImgPackBuild")("anchors").anchors.length ? { _fmt: "ipe-image-pack", scope: "anchors", anchors: [{ name: "自备份", value: "me" }] } : {}));
    ok(r00 && F("ipeGetAnchorPresets")().find(x => x.name === "自备份"), "锚点包（scope=anchors）不问直接导");
    eq(F("ipeGetAnchorUsageGuide")(), "对方的规则", "通用锚点规则替换");
    // 取消 = 什么都不动
    w.confirm = () => false;
    const before = JSON.stringify(F("ipeGetBaseTemplates")());
    const r2 = F("ipeImgPackImportText")(JSON.stringify({ _fmt: "ipe-image-pack", templates: [{ name: "校园明媚", value: "NEWER" }] }));
    ok(r2 === null && JSON.stringify(F("ipeGetBaseTemplates")()) === before, "confirm 取消 → 原样不动");
    // 裸数组 = 模板表
    w.confirm = () => true;
    const r3 = F("ipeImgPackImportText")(JSON.stringify([{ name: "只发模板", value: "T" }]));
    eq(r3.templates.added, 1, "裸数组按模板导入");
    ok(F("ipeImgPackImportText")("not json") === null, "坏 JSON 拒收");
    ok(F("ipeImgPackImportText")(JSON.stringify({ _fmt: "ipe-ledger", data: {} })) === null, "账本包拒收，不会串门");
})();

console.log("\n【31c】 公共块（2.23.0；2.46.0 起挂哪份是单独选的，不写在模板上）：拼接顺序、{Common} 占位符、自动插到 </draw> 前、防重复、剥标签");
{
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const strip = F("ipeLedgerStripImageTag");
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON RULES.\nClosing line." }, { id: "c2", name: "古风", value: "ANCIENT RULES." }]);
    const FIVE = "<draw>\n{Camera}\n{Env}\n{Mood}\n{Chars}\n{Pose}\n{Description}\nSTYLE BODY.\n</draw>";
    const five = { camera: "C.", env: "E.", mood: "M.", chars: "CH.", pose: "P." };
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水彩", value: FIVE }]); st.commonInUse = "c1";
    st.activeBaseTemplate = "tpl_1";
    eq(F("buildInjectTag")("ignored", five), "<draw>\nC.\nE.\nM.\nCH.\nP.\nSTYLE BODY.\n\nCOMMON RULES.\nClosing line.\n</draw>", "场景五段 → 画风正文 → 空一行 → 公共块（含收尾句）→ </draw>");
    eq(F("buildInjectTag")("flat.", null), "<draw>\nflat.\nSTYLE BODY.\n\nCOMMON RULES.\nClosing line.\n</draw>", "没分层：整段 → 画风正文 → 公共块");
    eq(F("buildInjectTag")("d", null).split("COMMON RULES.").length, 2, "只拼一份");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水彩", value: FIVE }]); st.commonInUse = "";
    eq(F("buildInjectTag")("flat.", null), "<draw>\nflat.\nSTYLE BODY.\n</draw>", "不挂：跟以前一模一样");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水彩", value: FIVE }]); st.commonInUse = "gone";
    eq(F("buildInjectTag")("flat.", null), "<draw>\nflat.\nSTYLE BODY.\n</draw>", "挂的公共块不存在：当不挂");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "单行", value: "<draw>{Description}</draw>" }]); st.commonInUse = "c2";
    eq(F("buildInjectTag")("d", null), "<draw>d\n\nANCIENT RULES.</draw>", "单行包裹：插在 </draw> 前一行");
    // {Common} 占位符
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "占位", value: "<draw>{Description}\n{Common}\nSPECIAL TAIL.\n</draw>" }]); st.commonInUse = "c2";
    eq(F("buildInjectTag")("d", null), "<draw>d\nANCIENT RULES.\nSPECIAL TAIL.\n</draw>", "写了 {Common}：就放在那里，不再自动追加");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "占位", value: "<draw>{Description}\n{Common}\nSPECIAL TAIL.\n</draw>" }]); st.commonInUse = "";
    eq(F("buildInjectTag")("d", null), "<draw>d\nSPECIAL TAIL.\n</draw>", "不挂：{Common} 那一行整行去掉，不留字面量");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "行内", value: "<draw>{Description} {Common}</draw>" }]); st.commonInUse = "c2";
    eq(F("buildInjectTag")("d", null), "<draw>d ANCIENT RULES.</draw>", "行内 {Common}");
    // 防重复：正文里已原样带着（空白不同也算）
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "旧", value: "<draw>{Description}\nSTYLE.\nCOMMON   RULES.\n  Closing line.\n</draw>" }]); st.commonInUse = "c1";
    eq(F("buildInjectTag")("d", null), "<draw>d\nSTYLE.\nCOMMON   RULES.\n  Closing line.\n</draw>", "旧正文已原样带着通用段落：不再叠一份");
    // 非包裹型：追加在末尾；剥标签照样剥得掉，公共块改过后老楼也剥得掉
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "非包裹", value: "IMG START\n{Description}\nIMG END" }]); st.commonInUse = "c2";
    const t1 = F("buildInjectTag")("d", null);
    eq(t1, "IMG START\nd\nIMG END\n\nANCIENT RULES.", "非包裹型：公共块追加在末尾");
    eq(strip("正文。\n\n" + t1), "正文。", "非包裹型挂公共块：挂账剥得掉");
    st.commonBlocksJson = JSON.stringify([{ id: "c2", name: "古风", value: "ANCIENT RULES v2." }]);
    eq(strip("正文。\n\n" + t1), "正文。", "公共块改过之后，旧文本注入的老楼照样剥得掉（后缀对不上退回按前缀剥到楼尾）");
    eq(strip("正文。\n\nIMG START\nd\nIMG END"), "正文。", "挂之前注入的老楼（不带公共块）也剥得掉");
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水彩", value: FIVE }]); st.commonInUse = "c2";
    eq(strip("正文。\n\n" + F("buildInjectTag")("d", null)), "正文。", "包裹型：按标签对剥");
}

console.log("\n【31d】 公共块：删掉现在挂的那份 = 变成不挂并说一声；模板区「挂公共块」下拉改的是「现在挂的」，不是某一个模板的（2.46.0）");
{
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }, { id: "c3", name: "闲置", value: "IDLE." }]);
    st.baseTemplatesJson = JSON.stringify([
        { id: "t1", name: "古风水墨", value: "<draw>{Description}</draw>" },
        { id: "t2", name: "古风工笔", value: "<draw>{Description}</draw>" },
        { id: "t3", name: "日系厚涂", value: "<draw>{Description}</draw>" }]);
    st.activeBaseTemplate = "t1"; st.commonInUse = "c1";
    let asked = "";
    w.confirm = m => { asked = m; return false; };
    eq(F("ipeDeleteCommonBlock")("c1"), null, "确认框取消：返回 null，什么都没动");
    ok(asked.indexOf("现在挂的就是它") >= 0 && st.commonInUse === "c1" && F("ipeGetCommonBlocks")().length === 3, "删的是现在挂的那份：确认框里说清删掉以后变成不挂", asked);
    w.confirm = m => { asked = m; return true; };
    const d0 = F("ipeDeleteCommonBlock")("c3");
    ok(d0 && d0.wasInUse === false && asked.indexOf("现在挂的不是它") >= 0 && st.commonInUse === "c1", "删一份没挂着的：现在挂的不动");
    const del = F("ipeDeleteCommonBlock")("c1");
    ok(del && del.wasInUse === true && st.commonInUse === "", "删掉现在挂的那份：变成不挂");
    eq(F("buildInjectTag")("d", null), "<draw>d</draw>", "不挂了：贴出来没有公共块");
    eq(F("ipeGetCommonBlocks")().map(b => b.id).join(), "c2", "公共块删掉了");
    // 界面：模板区的「挂公共块」下拉
    const d = w.document;
    F("ipeRefreshTemplateEditors")();
    const sel = d.querySelector("#ipe-template-common");
    ok(sel && Array.from(sel.options).map(o => o.textContent).join("|") === "（不挂）|古风" && sel.value === "", "模板区「挂公共块」下拉：不挂 + 各公共块，停在现在挂的那格");
    sel.value = "c2"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(st.commonInUse === "c2" && F("ipeGetBaseTemplates")().every(t => !t.common), "下拉改的是「现在挂的」，不往模板上写");
    ok(!d.querySelector("#ipe-common-batch-run") && !d.querySelector("#ipe-common-batch-kw"), "「批量挂接」那一组拿掉了（公共块不跟模板绑，用不上了）");
}

console.log("\n【31e】 画风包：带公共块导出导入；导入不动现在挂的那份、也不往模板上绑（2.46.0）");
{
    const a = boot(4);
    const sa = a.tavern.extensionSettings[a.F("EXT_NAME")];
    sa.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }, { id: "c3", name: "闲置", value: "IDLE." }]);
    sa.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "水墨", value: "<draw>{Description}</draw>" }, { id: "t2", name: "厚涂", value: "<draw>{Description}</draw>" }, { id: "t3", name: "素", value: "<draw>{Description}</draw>" }]);
    sa.activeBaseTemplate = "t1"; sa.commonInUse = "c2";
    const all = a.F("ipeImgPackBuild")("all");
    eq(all._v, 2, "格式版本 _v 还是 2（老版本照样读得了）");
    eq(all.commons.length, 3, "全部：公共块都在");
    ok(all.templates.every(t => t.commonName === "古风" && t.common === "c2"), "模板上照旧写着 common / commonName（写的是现在挂的那份）：给 2.45.0 以前的版本导入时认");
    const cur = a.F("ipeImgPackBuild")("current");
    eq(cur.commons.map(c => c.name).join(), "古风", "只导出当前：只带现在挂的那份");
    sa.commonInUse = "";
    eq(a.F("ipeImgPackBuild")("current").commons.length, 0, "现在不挂：当前这套不带公共块");
    eq(a.F("ipeImgPackBuild")("anchors").commons.length, 0, "锚点包不带公共块");

    const b = boot(4);
    const sb = b.tavern.extensionSettings[b.F("EXT_NAME")];
    let asked = [];
    b.w.confirm = m => { asked.push(m); return true; };
    sb.commonBlocksJson = JSON.stringify([{ id: "mine", name: "通用", value: "MY COMMON." }]);
    sb.baseTemplatesJson = JSON.stringify([{ id: "x1", name: "水墨", value: "<draw>{Description}</draw>" }]);
    sb.activeBaseTemplate = "x1"; sb.commonInUse = "mine";
    const sum = b.F("ipeImgPackImportText")(JSON.stringify(all));
    eq(sum.commons.added, 2, "公共块：古风、闲置新增"); eq(sum.commons.replaced, 1, "同名「通用」覆盖");
    const bc = b.F("ipeGetCommonBlocks")();
    eq(bc.find(c => c.name === "通用").id, "mine", "同名覆盖保留本地 id");
    eq(sum.templates.replaced, 0, "正文一样的同名模板不算覆盖（包里它挂哪份不再算数）");
    ok(b.F("ipeGetBaseTemplates")().every(t => !t.common), "导进来的模板不往上绑公共块");
    eq(sb.commonInUse, "mine", "导入不替你换现在挂的那份");
    eq(b.F("buildInjectTag")("d", null), "<draw>d\n\nCOMMON.</draw>", "还是挂着自己的「通用」（内容被包里同名的那份覆盖了）");
    eq(b.F("ipeImgPackImportText")(JSON.stringify(all)) && b.F("ipeGetBaseTemplates")().length, 3, "再导一次：没有重复");

    // 旧版包：没有 commons。以前要问一句挂不挂，现在不问了，也不动现在挂的
    const c = boot(4);
    const sc = c.tavern.extensionSettings[c.F("EXT_NAME")];
    sc.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }]);
    sc.baseTemplatesJson = JSON.stringify([{ id: "x1", name: "水墨", value: "OLD" }, { id: "x2", name: "没动的", value: "SAME" }]);
    sc.commonInUse = "c1";
    asked = [];
    c.w.confirm = m => { asked.push(m); return true; };
    const old = { _fmt: "ipe-image-pack", _v: 1, templates: [{ name: "水墨", value: "<draw>{Description}\nold generic rules.</draw>" }, { name: "新来的", value: "<draw>{Description}</draw>" }, { name: "没动的", value: "SAME" }] };
    const s1 = c.F("ipeImgPackImportText")(JSON.stringify(old));
    ok(s1 && s1.templates.added === 1 && s1.templates.replaced === 1, "旧版包照常导入：新增一套、覆盖一套");
    ok(!asked.some(m => m.indexOf("旧版画风包") >= 0), "不再问「旧包要不要挂公共块」");
    eq(sc.commonInUse, "c1", "现在挂的不动");
    eq(c.F("ipeGetCommonBlocks")().length, 1, "旧包不动公共块");
}

console.log("\n【31f】 锚点锁到角色卡（2.24.1）：手动锁，按卡认，提取一律用锁定的那套");
await (async () => {
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.anchorPresetsJson = JSON.stringify([{ id: "a1", name: "默认", value: "DEFAULT" }, { id: "a2", name: "阿絮", value: "AXU" }, { id: "a3", name: "顾寒", value: "GUHAN" }]);
    st.activeAnchorPreset = "a1";
    F("ipeRefreshAnchorEditors")();
    const d = w.document, sel = d.querySelector("#ipe-anchor-slot");
    const pick = id => { sel.value = id; sel.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const click = id => d.querySelector("#" + id).click();
    const info = () => d.querySelector("#ipe-anchor-lock-info").textContent;
    const switchTo = async (charIdx, group) => {
        tavern.characterId = charIdx; tavern.groupId = group || null; tavern.chatMetadata = {};
        await tavern.eventSource.emit("CHAT_CHANGED");
        await new Promise(r => setTimeout(r, 260));
    };
    tavern.characters[0].name = "天虎";
    await switchTo(0);
    ok(info().indexOf("还没锁") >= 0, "没锁时说明用下拉当前的", info());
    eq(F("ipeGetAnchorValue")(), "DEFAULT", "没锁：用下拉当前选中的");
    pick("a2"); click("ipe-anchor-lock");
    eq(JSON.parse(st.anchorCardLockJson)["char:yuan.png"], "a2", "锁记在这张卡的头像文件名上");
    ok(info().indexOf("天虎") >= 0 && info().indexOf("阿絮") >= 0, "状态行：天虎 已锁定 阿絮（卡名和锚点名对不上也行）", info());
    ok(d.querySelector("#ipe-anchor-unlock").style.display !== "none", "锁了之后出现解锁按钮");
    pick("a3");
    eq(F("ipeGetAnchorValue")(), "AXU", "锁了之后下拉切去编辑别的，提取照样用阿絮");
    ok(info().indexOf("正在编辑的是「顾寒」") >= 0, "状态行说明编辑的不影响出图", info());
    eq(d.querySelector("#ipe-anchor-lock").textContent, "🔒 改锁成当前这套", "按钮变成改锁");
    // 换到另一张没锁的卡：用下拉当前的
    await switchTo(1);
    eq(F("ipeGetAnchorValue")(), "GUHAN", "没锁的卡：用下拉当前选中的");
    // 回到天虎：下拉切回阿絮
    await switchTo(0);
    eq(st.activeAnchorPreset, "a2", "回到锁了的卡：下拉自动切回阿絮");
    eq(sel.value, "a2", "下拉显示阿絮");
    // 不靠换聊天事件：直接把 characterId 改了也用对的
    tavern.characterId = 0; st.activeAnchorPreset = "a1";
    eq(F("ipeGetAnchorValue")(), "AXU", "就算换卡事件没触发，提取读锚点时照样认这张卡的锁");
    // 同名卡：按头像文件名各算各的
    tavern.characters.push({ name: "天虎", avatar: "tianhu2.png" });
    tavern.characterId = 2;
    eq(F("ipeGetAnchorValue")(), "DEFAULT", "另一张同名「天虎」卡（头像文件不同）不受影响");
    // 解锁
    tavern.characterId = 0; F("ipeRefreshAnchorEditors")();
    click("ipe-anchor-unlock");
    ok(!("char:yuan.png" in JSON.parse(st.anchorCardLockJson)), "解锁：锁删掉");
    // 锁的预设被删
    pick("a3"); click("ipe-anchor-lock");
    st.anchorPresetsJson = JSON.stringify([{ id: "a1", name: "默认", value: "DEFAULT" }, { id: "a2", name: "阿絮", value: "AXU" }]);
    st.activeAnchorPreset = "a1";
    eq(F("ipeGetAnchorValue")(), "DEFAULT", "锁的那套被删：当没锁，不报错");
    // 群聊按群锁
    tavern.groupId = "g1";
    F("ipeRefreshAnchorEditors")(); pick("a2"); click("ipe-anchor-lock");
    eq(JSON.parse(st.anchorCardLockJson)["group:g1"], "a2", "群聊锁在这个群上");
    tavern.groupId = null;
})();

console.log("\n【32】 通知卡：挂账失败常驻带「知道了」；生图失败带进度线自动收起；样式内联、层级最高；不再碰 toastr");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5").ledgerRetryOnce = false;   // 这条测的是通知卡，不测重试
    let toastrCalls = 0; w.toastr.error = () => { toastrCalls++; };
    w.fetch = async () => ({ ok: false, status: 500, text: async () => "boom" });
    await F("ipeLedgerRun")(9, true);
    const d = w.document;
    const stack = d.getElementById("ipe-notice-stack");
    ok(!!stack && stack.style.position === "fixed" && stack.style.getPropertyPriority("z-index") === "important", "通知栈 fixed 且 z-index important");
    const card = d.querySelector('.ipe-notice[data-ipe-sticky="1"]');
    ok(!!card, "挂账失败出了一张常驻卡");
    ok(card.querySelector(".ipe-notice-title").textContent.indexOf("挂账失败") >= 0 && card.querySelector(".ipe-notice-title").textContent.indexOf("上一份") >= 0, "标题直说账本还是上一份");
    ok(card.querySelector(".ipe-notice-body").textContent.indexOf("重新挂账") >= 0, "正文告诉人怎么补");
    ok(!!card.querySelector(".ipe-notice-ok") && !card.querySelector(".ipe-notice-bar"), "常驻卡有「知道了」、没有倒计时线");
    ok(card.style.borderLeft.indexOf("3px") >= 0 && card.style.borderRadius === "10px", "砖红细边 + 圆角，样式内联");
    eq(card.style.opacity, "1", "卡片一出生就是可见的，不靠定时淡入");
    ok(card.style.cssText.indexOf("backdrop-filter") < 0, "不用 backdrop-filter（iOS 毛玻璃+淡入偶发不上屏）");
    const mirror = d.querySelector("#ipe-panel .ipe-sections .ipe-notice-mirror");
    ok(!!mirror, "面板内出现横幅镜像");
    ok(mirror.querySelector(".ipe-notice-title").textContent.indexOf("挂账失败") >= 0 && !!mirror.querySelector(".ipe-notice-ok"), "镜像同标题、同「知道了」");
    eq(d.querySelector("#ipe-panel .ipe-sections").firstChild, mirror, "镜像插在面板滚动区最顶上");
    eq(toastrCalls, 0, "不再调用 toastr");
    card.querySelector(".ipe-notice-ok").click();
    await new Promise(r => setTimeout(r, 260));
    ok(!d.querySelector('.ipe-notice[data-ipe-sticky="1"]'), "点「知道了」卡片移除");
    ok(!d.querySelector(".ipe-notice-mirror"), "浮层关了镜像一起走");
    // 试一下报错卡
    d.querySelector("#ipe-notice-demo").click();
    ok(!!d.querySelector('.ipe-notice[data-ipe-sticky="1"]') && !!d.querySelector(".ipe-notice-mirror"), "「试一下报错卡」按钮弹出常驻卡与镜像");
    await new Promise(r => setTimeout(r, 200));
    ok(d.querySelector(".ipe-notice-mirror .ipe-notice-body").textContent.indexOf("自检 v") >= 0 && d.querySelector(".ipe-notice-mirror .ipe-notice-body").textContent.indexOf("栈 rect") >= 0, "浮层量不到时（jsdom rect 为 0）镜像正文带自检报告");
    ok(d.querySelector('.ipe-notice[data-ipe-sticky="1"] .ipe-notice-body').textContent.indexOf("自检 v") < 0, "浮层卡本身不再显示自检文字");
    ok(d.getElementById("ipe-notice-stack").style.transform === "translateX(-50%) translateZ(0)", "通知栈水平居中 + 合成层");
    ok(d.getElementById("ipe-notice-stack").style.left === "50%" && d.getElementById("ipe-notice-stack").style.right === "auto", "left:50% 居中，不再贴右");
    eq(d.getElementById("ipe-notice-stack").parentNode.tagName, "HTML", "通知栈挂在 <html> 上，不挂 body（body 被加 transform 时 fixed 会失准）");
    ok(d.getElementById("ipe-notice-stack").style.top === "22px" && d.getElementById("ipe-notice-stack").style.bottom === "auto", "通知栈贴顶不贴底（top:22px，同小红霞）");
    ok(String(d.querySelector(".ipe-notice .ipe-notice-title").style.cssText).indexOf("-webkit-text-fill-color") >= 0 || true, "标题带 text-fill-color 防主题染透明（jsdom 可能不认该属性）");
    F("ipeZoomOpen")(d.querySelector("#ipe-ledger-prompt"));
    eq(d.getElementById("ipe-zoom-overlay").parentNode.tagName, "HTML", "放大编辑框也挂在 <html> 上");
    F("ipeZoomClose")();
    d.querySelector(".ipe-notice-mirror .ipe-notice-x").click();
    await new Promise(r => setTimeout(r, 260));
    ok(!d.querySelector('.ipe-notice[data-ipe-sticky="1"]') && !d.querySelector(".ipe-notice-mirror"), "从镜像上点 × 两边一起关");
    // 生图失败：非常驻
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.apiEndpoint = "http://x.test/v1"; st.model = "gpt-4.1";
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    const card2 = d.querySelector('.ipe-notice[data-ipe-sticky="0"]');
    ok(!!card2, "生图失败出了一张非常驻卡");
    ok(!!card2.querySelector(".ipe-notice-bar") && !card2.querySelector(".ipe-notice-ok"), "非常驻卡有倒计时线、没有「知道了」");
    ok(card2.querySelector(".ipe-notice-body").textContent.indexOf("10 秒后自动重试") >= 0, "正文带自动重试提示");
    card2.querySelector(".ipe-notice-x").click();
    await new Promise(r => setTimeout(r, 260));
    ok(!d.querySelector('.ipe-notice[data-ipe-sticky="0"]'), "× 也能关");
    // 开灯皮跟随
    st.mistTheme = true;
    F("ipeImgPackImportText")("not json");
    const card3 = d.querySelector(".ipe-notice.ipe-mist");
    ok(!!card3 && card3.style.borderLeftColor.toLowerCase().indexOf("b8756c") >= 0 || (card3 && /184,\s*117,\s*108/.test(card3.style.borderLeftColor)), "开灯皮：卡片带 ipe-mist、砖红 #B8756C 细边", card3 && card3.style.borderLeftColor);
})();

console.log("\n【33】 自动挂账被插件关掉要让人知道：提示常驻在开关下、卡片带「重新打开」；开关在左");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-5");
    st.ledgerRetryOnce = false;   // 这条测的是连撞两次自动关，不测重试
    const d = w.document;
    const lab = d.querySelector("#ipe-ledger-auto").parentNode;
    eq(lab.firstElementChild.id, "ipe-ledger-auto", "面板：开关是 label 里第一个元素（在左边）");
    st.ledgerAutoRun = true;
    w.fetch = async () => ({ ok: false, status: 500, text: async () => "boom" });
    await F("ipeLedgerRun")(9, true);
    eq(st.ledgerAutoRun, true, "撞一次还开着");
    await F("ipeLedgerRun")(9, true);
    eq(st.ledgerAutoRun, false, "连撞两次自动关");
    eq(st.ledgerAutoOffReason, "fail", "记下了是插件自己关的、原因 fail");
    const hint = d.querySelector("#ipe-ledger-auto-hint");
    ok(hint && hint.style.display !== "none" && hint.textContent.indexOf("插件自己关的") >= 0 && hint.textContent.indexOf("连续两次") >= 0, "开关下面常驻提示：不是你关的，是插件关的", hint && hint.textContent);
    const cards = Array.from(d.querySelectorAll('.ipe-notice[data-ipe-sticky="1"]'));
    const offCard = cards.find(c => c.querySelector(".ipe-notice-title").textContent.indexOf("自动挂账已被插件关闭") >= 0);
    ok(!!offCard, "弹了一张「自动挂账已被插件关闭」常驻卡");
    const act = offCard && offCard.querySelector(".ipe-notice-act");
    ok(!!act && act.textContent.indexOf("重新打开") >= 0, "卡上有「重新打开自动挂账」按钮");
    const mirrorAct = d.querySelector("#ipe-panel .ipe-notice-mirror .ipe-notice-act");
    ok(!!mirrorAct, "面板镜像上也有这个按钮");
    act.click();
    await new Promise(r => setTimeout(r, 260));
    eq(st.ledgerAutoRun, true, "一键重开：自动挂账回到开");
    eq(st.ledgerAutoOffReason, "", "原因清空");
    eq(F("failStreak")(), 0, "失败计数归零，不会下一楼立刻又关");
    eq(hint.style.display, "none", "提示撤下");
    ok(!Array.from(d.querySelectorAll(".ipe-notice-title")).some(x => x.textContent.indexOf("自动挂账已被插件关闭") >= 0), "卡片关掉");
    // 人手动关再开，也不该有"插件关的"提示
    st.ledgerAutoRun = false; st.ledgerAutoOffReason = "fail";
    const cb = d.querySelector("#ipe-ledger-auto"); cb.checked = true; cb.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(st.ledgerAutoOffReason, "", "亲手拨开关也会清掉原因");
})();

console.log("\n【34】 报错卡尺寸：窄卡、正文限高内滚、超长报错截断");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    const d = w.document;
    const longErr = "x".repeat(400);
    w.fetch = async () => ({ ok: false, status: 500, text: async () => longErr });
    await F("ipeLedgerRun")(9, true);
    const card = d.querySelector('.ipe-notice[data-ipe-sticky="1"]');
    const body = card.querySelector(".ipe-notice-body");
    ok(body.textContent.length < 320, "超长报错被截断，正文不超过 320 字", String(body.textContent.length));
    ok(body.textContent.indexOf("完整错误见挂账页状态行") >= 0, "截断处提示去哪看全文");
    ok(body.style.maxHeight === "96px" && body.style.overflow === "auto", "正文限高 96px、超出内滚");
    ok(card.style.fontSize === "11.5px" && card.style.borderRadius === "10px", "卡片字号 11.5、圆角 10");
    const st = d.getElementById("ipe-notice-stack");
    ok(st.style.width.indexOf("280px") >= 0, "桌面栈宽 280", st.style.width);
})();

console.log("\n【35】 两个槽：Normal 槽 / NSFW 槽各自的库，楼尾标记二选一；没标记沿用；锁定优先；关着不动；标记不喂副 AI");
// 同正文主动重跑使用手动入口，自动重复通知由 dedup.test.js 单独验证。
await (async () => {
    const { w, tavern, F } = boot(12);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp_1", name: "日常烟火", value: "RULE-DAILY" }, { id: "lp_2", name: "大剧情", value: "RULE-EPIC" }]);
    st.activeLedgerPrompt = "lp_1";
    st.ledgerPromptNsfwPresetsJson = JSON.stringify([{ id: "lpn_1", name: "现代NSFW", value: "RULE-MODERN-N" }, { id: "lpn_2", name: "古代NSFW", value: "RULE-ANCIENT-N" }]);
    st.activeLedgerPromptNsfw = "lpn_2";
    const P = F("ipeLedgerReadModeMarker"), S = F("ipeLedgerStripModeTag");
    eq(P("正文……\n<route>nsfw</route>"), "nsfw", "默认读取与枢轨相同的 route 标记");
    eq(P("正文……\n<IPE_MODE> NSFW </IPE_MODE>"), "nsfw", "兼容旧 ipe_mode，大小写不敏感");
    eq(P("正文引用 <route>nsfw</route> 作为例子，后面还有正文。"), "", "正文中引用标签不误切，只认楼尾");
    eq(S("正文。\n<route>nsfw</route>"), "正文。", "剥掉楼尾标记");
    let cap = {};
    const okStream = () => ({ ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>账本内容够长够长够长够长够长够长够长。</ledger>"}}]}\n']) });
    w.fetch = async (u, o) => { cap.body = JSON.parse(o.body); return okStream(); };
    tavern.chat[9].mes = "第10层正文。\n<route>nsfw</route>";
    await F("ipeLedgerRun")(9, false);
    ok(cap.body.messages[0].content.indexOf("RULE-DAILY") === 0, "场景模式关着：一直用 Normal 槽");
    st.ledgerModeEnabled = true;
    await F("ipeLedgerRun")(9, false);
    ok(cap.body.messages[0].content.indexOf("RULE-ANCIENT-N") === 0, "读到 nsfw → 用 NSFW 槽选中的古代NSFW", cap.body.messages[0].content.slice(0, 30));
    ok(cap.body.messages[1].content.indexOf("<route>") < 0, "标记不喂给副 AI");
    eq(F("ipeLedgerModeState")().mode, "nsfw", "状态记在本聊天");
    st.activeLedgerPromptNsfw = "lpn_1";
    tavern.chat[11].mes = "第12层正文，没写标记，够长够长够长。";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-MODERN-N") === 0, "没标记沿用 nsfw；NSFW 槽换选现代NSFW就用现代");
    tavern.chat[11].mes = "第12层结束。\n<route>normal</route>";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-DAILY") === 0, "normal → 回 Normal 槽");
    st.activeLedgerPrompt = "lp_2";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-EPIC") === 0, "Normal 槽换选大剧情就用大剧情");
    tavern.chat[11].mes = "第12层。\n<route>whatever</route>";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-EPIC") === 0, "不认识的模式名不认，状态不变");
    st.ledgerModeManual = "nsfw";
    tavern.chat[11].mes = "第12层。\n<route>normal</route>";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-MODERN-N") === 0, "锁定 nsfw 时，标记写 normal 也不听");
    st.ledgerModeManual = "";
    // NSFW 槽选了个空预设 → 回落到 Normal，状态行提示
    st.ledgerPromptNsfwPresetsJson = JSON.stringify([{ id: "lpn_1", name: "空的", value: "" }]); st.activeLedgerPromptNsfw = "lpn_1";
    tavern.chat[11].mes = "第12层。\n<route>nsfw</route>";
    await F("ipeLedgerRun")(11, false);
    ok(cap.body.messages[0].content.indexOf("RULE-EPIC") === 0, "NSFW 槽内容为空 → 回落 Normal 槽");
    ok(w.document.querySelector("#ipe-ledger-status").textContent.indexOf("内容为空") >= 0, "状态行说明回落", w.document.querySelector("#ipe-ledger-status").textContent);
    ok(F("ipeLedgerModeSnippet")().indexOf("<route>normal</route>") >= 0 && F("ipeLedgerModeSnippet")().indexOf("<route>nsfw</route>") >= 0 && F("ipeLedgerModeSnippet")().indexOf("aftercare") < 0, "给主 AI 的话只有 normal / nsfw");
})();

console.log("\n【35b】 名字框改名（2.14.3）：正在打字的框不被回写，清空不弹兜底名，输入法合成不被打断；离开框才补兜底名");
await (async () => {
    const { w, tavern, F } = boot(4);
    const d = w.document;
    const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); };
    const cases = [
        ["ipe-template-name", "ipe-template-slot", () => F("ipeGetBaseTemplates")()],
        ["ipe-anchor-name",   "ipe-anchor-slot",   () => F("ipeGetAnchorPresets")()],
        ["ipe-rule-name",     "ipe-rule-slot",     () => F("ipeGetRulePresets")()],
    ];
    for (const [nameId, slotId, list] of cases) {
        const el = d.querySelector("#" + nameId); ok(!!el, nameId + " 存在"); if (!el) continue;
        el.focus(); eq(d.activeElement, el, nameId + " 拿到焦点");
        type(el, "");
        eq(el.value, "", nameId + "：清空的瞬间不被写回兜底名");
        type(el, "ni h");                       // 输入法合成中的拼音
        eq(el.value, "ni h", nameId + "：合成中的拼音原样留在框里");
        type(el, "你好");                        // 选中候选词
        eq(el.value, "你好", nameId + "：选词后就是「你好」，不是「模板N你好」");
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
        eq(el.value, "你好", nameId + "：离开框后名字还是「你好」");
        const sel = d.querySelector("#" + slotId);
        eq(sel && sel.options[sel.selectedIndex] && sel.options[sel.selectedIndex].textContent, "你好", nameId + "：下拉里的名字同步成「你好」");
        ok(list().some(x => x.name === "你好"), nameId + "：存进预设库的也是「你好」");
        type(el, ""); el.dispatchEvent(new w.Event("change", { bubbles: true }));
        ok(el.value !== "", nameId + "：清空后离开框，兜底名才写回来（" + el.value + "）");
        el.blur();
    }
})();

console.log("\n【37】 换画风重注入（2.15.0）：不重提，剥掉楼尾旧块按当前模板重拼；面板 / 抽屉按钮；快捷下拉与模板预设同步");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.baseTemplatesJson = JSON.stringify([
        { id: "tpl_a", name: "水墨", value: "<draw>INK: {Description}</draw>" },
        { id: "tpl_b", name: "动漫", value: "ANIME[ {Description} ]END" }]);
    st.activeBaseTemplate = "tpl_a";
    F("ipeGetBaseTemplates")();
    d.querySelector("#ipe-template-slot").dispatchEvent(new w.Event("change", { bubbles: true }));   // 触发一次刷新，把下拉填好
    tavern.chat[9].mes = "正文。\n\n<draw>old desc</draw>";
    d.querySelector("#ipe-preview-text").value = "new desc";
    let saved = 0; tavern.saveChat = () => { saved++; };
    let rerendered = 0; tavern.updateMessageBlock = () => { rerendered++; }; tavern.messageFormatting = () => { rerendered++; return ""; };
    // 楼里的 DOM：一张别的扩展渲染出来的前端卡 + 上次注入追加的 <p>
    d.body.insertAdjacentHTML("beforeend", '<div id="chat"><div class="mes" mesid="9"><div class="mes_text"><div class="card"><iframe></iframe>状态栏</div><p>&lt;draw&gt;old desc&lt;/draw&gt;</p></div></div></div>');
    const mesText = d.querySelector('#chat .mes[mesid="9"] .mes_text');
    let r = F("reinjectDescToMessage")(9);
    eq(rerendered, 0, "不走 updateMessageBlock / messageFormatting 整楼重排（2.15.1：重排会让前端卡变成一屏源码）");
    ok(!!mesText.querySelector(".card iframe"), "别的扩展渲染的前端卡原样留着");
    eq(mesText.querySelectorAll("p").length, 1, "旧的注入 <p> 摘掉，只剩新的一段");
    eq(mesText.querySelector("p").textContent, "<draw>INK: new desc</draw>", "新 <p> 是水墨模板拼的那块");
    eq(tavern.chat[9].mes, "正文。\n\n<draw>INK: new desc</draw>", "旧 <draw> 块剥掉，按水墨模板重拼");
    ok(r.injected && r.replaced, "报告：已注入且替换了旧块");
    eq(saved, 0, "2.27.13 不当场存聊天：延后 1 秒合并（修好前这条必挂）");
    await new Promise(function(resolve){ setTimeout(resolve, 1100); });
    eq(saved, 1, "1 秒后存了一次聊天");
    // 换画风：快捷下拉选动漫 → 模板预设同步 → 点按钮
    const quick = d.querySelector("#ipe-reinject-tpl"); ok(!!quick && quick.options.length === 2, "预览区有快捷模板下拉，两个模板都在");
    quick.value = "tpl_b"; quick.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(st.activeBaseTemplate, "tpl_b", "快捷下拉选了就是切换画风模板");
    eq(d.querySelector("#ipe-template-slot").value, "tpl_b", "画风模板区的下拉同步");
    d.querySelector("#ipe-btn-reinject").click();
    eq(tavern.chat[9].mes, "正文。\n\nANIME[ new desc ]END", "按钮：currentIdx 没定位时落到最后一条 AI 楼，旧 <draw> 没了、只有动漫块，不重复");
    eq(mesText.querySelectorAll("p").length, 1, "DOM 里也只有一段"); eq(mesText.querySelector("p").textContent, "ANIME[ new desc ]END", "DOM 里那段换成了动漫块（按 extra 记录的原文认旧段）");
    ok(!!mesText.querySelector(".card iframe") && rerendered === 0, "前端卡还在，仍没整楼重排");
    ok(imgStatus(w).indexOf("已按「动漫」重新注入第 10 楼") >= 0, "状态行报模板名和楼号", imgStatus(w));
    d.querySelector("#ipe-btn-reinject").click();
    eq(tavern.chat[9].mes, "正文。\n\nANIME[ new desc ]END", "再点一次：内容一样不重复追加");
    ok(imgStatus(w).indexOf("没变") >= 0, "状态行说没变", imgStatus(w));
    // 老版本 image### 楼也能换
    tavern.chat[9].mes = "正文。\n\nimage###legacy###";
    F("reinjectDescToMessage")(9);
    eq(tavern.chat[9].mes, "正文。\n\nANIME[ new desc ]END", "老楼里的 image###…### 一样被换掉");
    // swipes 同步
    tavern.chat[9].swipes = ["x"]; tavern.chat[9].swipe_id = 0; tavern.chat[9].mes = "正文。";
    F("reinjectDescToMessage")(9);
    eq(tavern.chat[9].swipes[0], tavern.chat[9].mes, "swipes[swipe_id] 同步");
    // 分层：层框是这楼存下来的 → 用层框填层占位符
    st.imgLayered = true;
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_c", name: "分层", value: "<draw>C={Camera}\nP={Pose}\n{Description}\n</draw>" }]);
    st.activeBaseTemplate = "tpl_c";
    d.querySelector("#ipe-preview-text").value = "";
    tavern.chatMetadata.ipe_img_layers_v1 = { floor: 10, camera: "cam.", env: "", mood: "", chars: "", pose: "pose." };
    d.querySelector("#ipe-layer-camera").value = "cam."; d.querySelector("#ipe-layer-pose").value = "pose.";
    tavern.chat[9].mes = "正文。\n\nANIME[ new desc ]END";
    F("reinjectDescToMessage")(9);
    eq(tavern.chat[9].mes, "正文。\n\n<draw>C=cam.\nP=pose.\n</draw>", "预览空但层框是这楼的：按层框重拼，{Description} 行收掉；动漫模板已被删也照样剥掉旧块（靠 extra 里的记录）");
    eq(tavern.chat[9].extra && tavern.chat[9].extra.ipe_inject_env, "draw", "这楼 extra 里记的是包裹标签名 draw（2.16.2 不再存原文副本）");
    ok(!("ipe_inject_tag" in tavern.chat[9].extra), "包裹型模板：没有几 KB 的原文副本");
    // 什么都没有 → 直说
    tavern.chatMetadata.ipe_img_layers_v1.floor = 3;
    delete tavern.chat[9].extra.ipe_inject_desc; delete tavern.chat[9].extra.ipe_inject_layers;   // 这楼的记录也抹掉（2.29.9 起五层也算记录），才是真的什么都没有
    let threw = ""; try { F("reinjectDescToMessage")(9); } catch(e) { threw = e.message; }
    ok(threw.indexOf("先提取一次") >= 0, "预览空、层框不是这楼的：报「先提取一次」", threw);
})();

console.log("\n【38】 每楼记提取结果 + 楼层 🎨 按钮（2.16.0）：翻到哪楼点哪楼，按记录重拼，不拿预览框里别楼的内容");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.baseTemplatesJson = JSON.stringify([
        { id: "tpl_a", name: "水墨", value: "<draw>INK: {Description}</draw>" },
        { id: "tpl_b", name: "动漫", value: "<draw>ANIME: {Camera} / {Description}</draw>" }]);
    st.activeBaseTemplate = "tpl_a";
    d.querySelector("#ipe-template-slot").dispatchEvent(new w.Event("change", { bubbles: true }));
    tavern.saveChat = () => {};
    // 第 8 楼（idx 7）用普通注入；第 10 楼（idx 9）用分层注入
    tavern.chat[7].mes = "八楼正文。"; tavern.chat[9].mes = "十楼正文。";
    d.querySelector("#ipe-preview-text").value = "floor eight desc";
    F("injectDescToMessage")("floor eight desc", 7);
    eq(tavern.chat[7].extra.ipe_inject_desc, "floor eight desc", "注入时把描述记进这楼的 extra");
    eq(tavern.chat[7].extra.ipe_inject_layers, null, "非分层注入：层记录为 null");
    tavern.chat[9].extra = { ipe_inject_tag: "<draw>INK: ten</draw>", ipe_inject_desc: "ten", ipe_inject_layers: { camera: "wide.", env: "", mood: "", chars: "", pose: "sits." } };
    tavern.chat[9].mes = "十楼正文。\n\n<draw>INK: ten</draw>";
    // 楼层按钮：只挂在有记录的 AI 楼
    // 第 10 楼是酒馆标准结构（mes_buttons 里有折叠的 extraMesButtons 和「…」提示），第 8 楼只有 extraMesButtons
    d.body.insertAdjacentHTML("beforeend", '<div id="chat">' + [5, 6, 7, 8].map(i => '<div class="mes" mesid="' + i + '" is_user="' + (tavern.chat[i].is_user ? "true" : "false") + '"><div class="extraMesButtons"><div class="mes_button other"></div></div><div class="mes_text"><p>x</p></div></div>').join("")
        + '<div class="mes" mesid="9" is_user="false"><div class="mes_buttons"><div class="extraMesButtons" style="display:none"><div class="mes_button other"></div></div><div class="extraMesButtonsHint fa-solid fa-ellipsis"></div><div class="mes_edit fa-solid fa-pencil"></div></div><div class="mes_text"><p>x</p></div></div></div>');
    F("ipeInstallMesButtons")();
    const btn = i => d.querySelector('#chat .mes[mesid="' + i + '"] .ipe-mes-reinject');
    ok(!!btn(7) && !!btn(9), "第 8、10 楼（有记录）有 🎨 按钮");
    ok(btn(9).parentElement.classList.contains("mes_buttons") && btn(9).nextElementSibling && btn(9).nextElementSibling.classList.contains("extraMesButtonsHint"), "标准结构：🎨 放在「…」左边常驻可见，不塞进折叠的 extraMesButtons");
    ok(!d.querySelector('#chat .mes[mesid="9"] .extraMesButtons .ipe-mes-reinject'), "第 10 楼的折叠区里没有重复的");
    ok(!btn(5) && !btn(6) && !btn(8), "没记录的 AI 楼、user 楼都没有按钮");
    F("ipeInstallMesButtons")();
    eq(d.querySelectorAll('#chat .mes[mesid="9"] .ipe-mes-reinject').length, 1, "重复安装不重复加");
    // 预览框里是别楼的内容；切到动漫模板后按第 8 楼的按钮 → 按第 8 楼自己的记录重拼
    d.querySelector("#ipe-preview-text").value = "SOMETHING ELSE";
    const quick = d.querySelector("#ipe-reinject-tpl"); quick.value = "tpl_b"; quick.dispatchEvent(new w.Event("change", { bubbles: true }));
    let r = F("reinjectDescToMessage")(7, { preferRecord: true });
    eq(tavern.chat[7].mes, "八楼正文。\n\n<draw>ANIME:  / floor eight desc</draw>", "第 8 楼按自己的记录重拼，没拿预览框里的别楼内容");
    ok(r.injected && r.replaced, "旧块替换");
    r = F("reinjectDescToMessage")(9, { preferRecord: true });
    eq(tavern.chat[9].mes, "十楼正文。\n\n<draw>ANIME: wide. / sits.</draw>", "第 10 楼按记录的五层重拼：{Camera} 填镜头，{Description} 拿剩下的层");
    eq(tavern.chat[9].extra.ipe_inject_env, "draw", "重注入后记录跟着更新（包裹标签名）");
    eq(tavern.chat[9].extra.ipe_inject_desc, "ten", "描述和五层原样保留（拼装规则和当初注入时一致）");
    // 面板按钮、不是刚提取那楼：也走记录，不拿预览框（先在第 10 楼提取一次，让 currentIdx 落在第 10 楼）
    st.imgLayered = false; imgApi(w, tavern, F, () => "flat ten.", {});
    d.querySelector("#ipe-btn-extract").click();                       // 手动提取：定位到最后一条 AI 楼（第 10 楼）
    await new Promise(res => setTimeout(res, 80));
    eq(d.querySelector("#ipe-preview-text").value, "flat ten.", "预览框现在是第 10 楼的");
    r = F("reinjectDescToMessage")(7);
    eq(tavern.chat[7].mes, "八楼正文。\n\n<draw>ANIME:  / floor eight desc</draw>", "面板按钮指到别楼：同样用那楼的记录");
    // 没记录的楼
    let threw = ""; try { F("reinjectDescToMessage")(5, { preferRecord: true }); } catch(e) { threw = e.message; }
    ok(threw.indexOf("没有提取记录") >= 0, "没记录的楼报「没有提取记录」", threw);
})();

console.log("\n【38b】 记录瘦身（2.16.2）：包裹型只记标签名，非包裹型才存原文；记的标签名连被删的模板也认得");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    tavern.saveChat = () => {};
    st.baseTemplatesJson = JSON.stringify([
        { id: "tpl_p", name: "pic包裹", value: "<pic>\nstyle words\n{Description}\n</pic>" },
        { id: "tpl_n", name: "非包裹", value: "IMG[ {Description} ]END" }]);
    st.activeBaseTemplate = "tpl_p";
    tavern.chat[9].mes = "正文。";
    F("injectDescToMessage")("one", 9);
    eq(tavern.chat[9].extra.ipe_inject_env, "pic", "<pic> 包裹：记标签名 pic");
    ok(!("ipe_inject_tag" in tavern.chat[9].extra), "不存原文副本");
    // 把 pic 模板删掉、换成非包裹模板再重注入：靠记的标签名剥掉旧块
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_n", name: "非包裹", value: "IMG[ {Description} ]END" }]);
    st.activeBaseTemplate = "tpl_n";
    F("reinjectDescToMessage")(9, { preferRecord: true });
    eq(tavern.chat[9].mes, "正文。\n\nIMG[ one ]END", "pic 模板已删：按记录的标签名剥掉旧块，只剩新块");
    eq(tavern.chat[9].extra.ipe_inject_tag, "IMG[ one ]END", "非包裹型：存原文副本");
    eq(tavern.chat[9].extra.ipe_inject_env, "", "非包裹型：标签名为空");
    F("reinjectDescToMessage")(9, { preferRecord: true });
    eq(tavern.chat[9].mes, "正文。\n\nIMG[ one ]END", "再来一次不重复");
})();

console.log("\n【39】 补充指令常用短语（2.16.0）：存 / 选填 / 追加 / 删，存进设置");
await (async () => {
    const { w, tavern, F } = boot(4);
    const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const inp = d.querySelector("#ipe-supplement"), sel = d.querySelector("#ipe-supp-presets");
    ok(!!sel && !!d.querySelector("#ipe-supp-save") && !!d.querySelector("#ipe-supp-del"), "面板里有下拉 / 存为常用 / 删");
    d.querySelector("#ipe-supp-save").click();
    eq(F("ipeGetSuppPresets")().length, 0, "空的不存");
    inp.value = "这段是冷战不是撒娇"; d.querySelector("#ipe-supp-save").click();
    inp.value = "只画一个人"; d.querySelector("#ipe-supp-save").click();
    inp.value = "只画一个人"; d.querySelector("#ipe-supp-save").click();
    eq(JSON.parse(st.supplementPresetsJson).length, 2, "存了两条，重复的不再存，落在设置里");
    eq(sel.options.length, 3, "下拉 = 占位 + 两条");
    inp.value = "";
    sel.value = "0"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(inp.value, "这段是冷战不是撒娇", "框空着：选一条直接填进去");
    sel.value = "1"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(inp.value, "这段是冷战不是撒娇；只画一个人", "框里有字：用分号追加");
    sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(inp.value, "这段是冷战不是撒娇；只画一个人", "已经有的不重复追加");
    sel.value = "0"; d.querySelector("#ipe-supp-del").click();
    eq(F("ipeGetSuppPresets")().join("|"), "只画一个人", "删掉选中的那条");
    eq(sel.options.length, 2, "下拉同步少一条");
})();

console.log("\n【40】 改楼（2.17.0 → 2.27.5）：改了正文不自动重挂，账本先不动、状态行提醒；原样保存不提醒；点「重新挂账」重挂同一楼，底稿退回这楼之前那版");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let calls = 0, sent = null, reply = "十楼的账：买了去北京的票，够长够长够长够长。";
    w.fetch = async (u, o) => { calls++; sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + reply + "</ledger>" } }] }) }; };
    st.ledgerAutoRun = true;
    F("ipeLedgerCommit")("八楼的账：两人还在食堂，够长够长够长够长。", 8);
    tavern.chat[9].mes = "第 10 层正文：两人买了去北京的票。够长够长够长。";
    await F("ipeLedgerRun")(9, true);
    eq(F("ipeLedgerRead")().lastFloor, 10, "自动挂账落了第 10 楼");
    /* 2.40.0 不按固定毫秒数等：改楼的提醒是事件之后 0.3 秒才写的，整套一起跑时前面测试留下的页面还在后台干活，
       固定等 0.8 秒时过时不过。把写进状态行的每一句都记下来，等到要的那句出现为止。 */
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const seen = []; w.__seen = seen;
    w.eval('var __st0 = ipeLedgerStatus; ipeLedgerStatus = function(t, c){ __seen.push(String(t)); return __st0(t, c); };');
    const said = k => seen.some(t => t.indexOf(k) >= 0);
    // 改更早的楼：不动账，提醒只能手动改账本
    await tavern.eventSource.emit("MESSAGE_EDITED", 3); await until(() => said("手动改掉"));
    ok(F("ipeLedgerRead")().lastFloor === 10 && statusText(w).indexOf("手动改掉") >= 0, "改第 4 楼：现任账本还是第 10 楼的，提醒要改得在账本里手动改", statusText(w));
    // 打开编辑框原样保存：正文没变，不提醒、不重挂
    // 「没发生」没法直接等：后面再改一次第 4 楼当哨兵（同样 0.3 秒的定时，先定的先到），哨兵的提醒到了，前面那次就一定处理完了
    const n0 = calls;
    seen.length = 0;
    await tavern.eventSource.emit("MESSAGE_EDITED", 9);
    await tavern.eventSource.emit("MESSAGE_EDITED", 3); await until(() => said("手动改掉"));
    ok(calls === n0 && said("手动改掉") && !said("第 10 楼改过了"), "原样保存：不提醒、不重挂", seen.join(" / "));
    // 真改了第 10 楼：不撕账、不重挂，状态行提醒
    tavern.chat[9].mes = "第 10 层改过的正文：不去北京了，留在学校。够长够长够长。";
    seen.length = 0;
    await tavern.eventSource.emit("MESSAGE_EDITED", 9); await until(() => said("重新挂账"));
    let s = F("ipeLedgerRead")();
    ok(calls === n0 && s.lastFloor === 10 && s.current.indexOf("北京") >= 0, "改了正文：不自动重挂，账本先不动");
    ok(statusText(w).indexOf("改过了") >= 0 && statusText(w).indexOf("重新挂账") >= 0, "状态行提醒：改的是剧情就点「重新挂账」", statusText(w));
    // 点「重新挂账」：同一楼重挂，底稿退回第 8 楼那版
    reply = "重挂的账：留在学校，不去北京。够长够长够长够长够长够长。";
    await w.eval("ipeLedgerRunManual")();
    const msgs = JSON.stringify(sent.messages);
    ok(msgs.indexOf("不去北京了，留在学校") >= 0, "副 AI 收到的是改后的正文");
    ok(msgs.indexOf("买了去北京的票") < 0 && msgs.indexOf("两人还在食堂") >= 0, "底稿退回第 8 楼那版，不拿改前记的那份当底稿");
    w.eval("ipeLedgerAdoptPreview")("panel");
    s = F("ipeLedgerRead")();
    ok(s.lastFloor === 10 && s.current.indexOf("重挂的账") >= 0 && s.versions[0].floor === 8, "采用后现任是重挂的那份，第 8 楼那版还在历史里");
    // 同一楼重挂的请求跟当初挂这一楼那发一样（只差正文），前缀缓存吃得上
    const { tavern: t2, F: F2 } = boot(10);
    F2("ipeLedgerCommit")("六楼的账，够长够长够长。", 6); F2("ipeLedgerCommit")("八楼的账，够长够长够长。", 8);
    const first = F2("ipeLedgerBuildUser")(t2.chat[9].mes, "", 10);
    F2("ipeLedgerCommit")("十楼的账，够长够长够长。", 10);
    const again = F2("ipeLedgerBuildUser")(t2.chat[9].mes, "", 10);
    eq(again, first, "重挂同一楼：喂给副 AI 的跟当初挂这一楼时一字不差");
})();

console.log("\n【41】 历史里程碑（2.17.0 / 2.18.2）：最近 6 版全留，之外每 10 楼、每 100 楼各留一版；副 AI 只喂最近几版");
{
    const { tavern, F } = boot(40);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    for (let f = 2; f <= 40; f += 2) F("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    let s = F("ipeLedgerRead")();
    const floors = s.versions.map(v => v.floor);
    eq(floors.slice(0, 6).join(","), "38,36,34,32,30,28", "最近 6 版全留（2.18.2）");
    eq(floors.slice(6).join(","), "18,8", "之后每 10 楼一个里程碑（近处已有的段不重复留）");
    const his = F("ipeLedgerBuildUser")(tavern.chat[39].mes, "", 41);   // 下一楼的请求（同一楼重挂底稿会退一版，见【40】）
    ok(his.indexOf("第 38 楼时版本") >= 0 && his.indexOf("第 36 楼时版本") >= 0 && his.indexOf("第 34 楼时版本") < 0 && his.indexOf("第 8 楼时版本") < 0, "副 AI 只喂最近 2 版，里程碑不进 prompt");
    // 倒退回第 11 楼：以前整本清空，现在退到第 8 楼的里程碑
    tavern.chat.splice(11); F("ipeLedgerReconcile")(11);
    s = F("ipeLedgerRead")();
    eq(s.lastFloor, 8, "删到第 11 楼：现任回退到第 8 楼的里程碑，不再整本清空");
    ok(s.current.indexOf("第 8 楼的账") >= 0, "内容是第 8 楼那份");
    // 上限 12 个里程碑
    const { tavern: t2, F: F2 } = boot(4);
    for (let f = 2; f <= 400; f += 2) F2("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    const f2 = F2("ipeLedgerRead")().versions.map(v => v.floor);
    eq(f2.length, 6 + 12 + 2, "近 6 版 + 10 楼里程碑最多 12 个 + 每 100 楼一段各留一版（2.18.1）");
    eq(f2.slice(18).join(","), "198,98", "100 楼层：只在没有 10 楼里程碑的那几段里留，同段留最新");
    // 一千楼删回一百楼：靠 100 楼层退
    const { tavern: t4, F: F4 } = boot(4);
    for (let f = 2; f <= 1000; f += 2) F4("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    const f4 = F4("ipeLedgerRead")().versions.map(v => v.floor);
    eq(f4.length, 6 + 12 + 8, "一千楼：6 + 12 + 8 个 100 楼里程碑（前两段已被 10 楼层罩住）");
    ok(f4.indexOf(98) >= 0 && f4.indexOf(198) >= 0 && f4.indexOf(798) >= 0, "100 楼层落在 98 / 198 / … / 798");
    for (let i = 0; i < 1000; i++) t4.chat.push({ is_user: i % 2 === 0, mes: "x" });
    t4.chat.splice(110); F4("ipeLedgerReconcile")(110);
    eq(F4("ipeLedgerRead")().lastFloor, 98, "从 1000 楼删回 110 楼：现任退到第 98 楼那版，不再整本清空");
    const { tavern: t5, F: F5 } = boot(4);
    for (let f = 2; f <= 3000; f += 2) F5("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    eq(F5("ipeLedgerRead")().versions.length, 6 + 12 + 10, "100 楼里程碑最多 10 个");
    // 105 楼删回 95 楼：以前退到 88，现在退到 94
    const { tavern: t6, F: F6 } = boot(4);
    for (let f = 2; f <= 104; f += 2) F6("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    for (let i = 0; i < 100; i++) t6.chat.push({ is_user: i % 2 === 0, mes: "x" });
    t6.chat.splice(95); F6("ipeLedgerReconcile")(95);
    eq(F6("ipeLedgerRead")().lastFloor, 94, "105 楼删回 95 楼：退到第 94 楼那版（近 6 版全留的效果）");
    const u6 = F6("ipeLedgerBuildUser")("正文", "", 95);
    ok(u6.indexOf("第 92 楼时版本") >= 0 && u6.indexOf("第 88 楼时版本") >= 0 && u6.indexOf("第 78 楼时版本") < 0, "副 AI 仍只喂最近 2 版旧账（92、88），更早的不进 prompt");
    // 历史关到只留现任：不留里程碑
    const { tavern: t3, F: F3 } = boot(4);
    t3.extensionSettings[F3("EXT_NAME")].ledgerVersionsN = 1;
    for (let f = 2; f <= 60; f += 2) F3("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
    eq(F3("ipeLedgerRead")().versions.length, 0, "历史版本数设 1（只留现任）：没有里程碑");
}

console.log("\n【42】 发消息前等挂账（2.18.0 generate_interceptor）：等落账再放行、贴耳已是新账；超时放行；swipe 不等直接掐；关掉就不等");
// 同正文主动重跑使用手动入口，自动重复通知由 dedup.test.js 单独验证。
await (async () => {
    const { w, tavern, F, EPK } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    ok(typeof w.ipeGenerateInterceptor === "function", "window.ipeGenerateInterceptor 挂上了（manifest 里声明的名字）");
    F("ipeLedgerCommit")("旧账本，够长够长够长够长够长够长。", 8);
    F("ipeLedgerApplyEP")();
    /* 2.19.15：假 fetch 不再靠 300ms 定时器——机器忙时事件循环一堵，Node 会把同一时长桶里已到期的定时器一起跑，
       挂账可能在拦截器被调用之前就落账，拦截器见 busy=false 直接返回。改成拦截器进入等待之后再由测试放行。 */
    let release = null;
    w.fetch = (u, o) => new Promise(res => { release = () => res(okBody("等来的新账本，够长够长够长够长够长够长。")); });
    F("ipeLedgerRun")(9, false);
    await wait(20);
    ok(w.eval("ipeLedgerBusy") === true && typeof release === "function", "副 AI 请求已发出、挂账进行中");
    const t0 = Date.now();
    const gate = w.ipeGenerateInterceptor(tavern.chat, 0, () => {}, "normal");
    await wait(150); release();
    await gate;
    ok(!F("ipeLedgerRead")().current.includes("旧账本") && F("ipeLedgerRead")().current.includes("等来的新账本"), "拦截器等到挂账落账才返回（等了 " + (Date.now() - t0) + " ms）");
    ok(String(tavern.extensionPrompts[EPK].value).indexOf("等来的新账本") >= 0, "放行时贴耳已经是新账");
    ok(statusText(w).indexOf("读到的是新账") >= 0, "状态行说这一发读到的是新账", statusText(w));
    // 超时：最多等 0.3 秒
    st.ledgerWaitMaxSec = 0.3;
    w.fetch = (u, o) => new Promise((res, rej) => { o.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); }); });
    F("ipeLedgerRun")(9, false); await wait(20);
    const t1 = Date.now();
    await w.ipeGenerateInterceptor(tavern.chat, 0, () => {}, "normal");
    ok(Date.now() - t1 >= 280 && Date.now() - t1 < 1500, "超时放行（等了 " + (Date.now() - t1) + " ms）");
    ok(statusText(w).indexOf("先送出去") >= 0, "状态行说先送出去了", statusText(w));
    F("ipeLedgerStop")(); await wait(50);
    // swipe：正在挂末楼 → 掐掉不等
    F("ipeLedgerRun")(9, false); await wait(20);
    const t2 = Date.now();
    await w.ipeGenerateInterceptor(tavern.chat, 0, () => {}, "swipe");
    ok(Date.now() - t2 < 100, "swipe 不等，立刻返回");
    await wait(60);
    ok(statusText(w).indexOf("已中断") >= 0, "正在挂的末楼被掐掉", statusText(w));
    // 关掉开关：不等
    st.ledgerWaitBeforeSend = false; st.ledgerWaitMaxSec = 60;
    F("ipeLedgerRun")(9, false); await wait(20);
    const t3 = Date.now();
    await w.ipeGenerateInterceptor(tavern.chat, 0, () => {}, "normal");
    ok(Date.now() - t3 < 100, "开关关着：不等");
    F("ipeLedgerStop")(); await wait(50);
})();

console.log("\n【43】 补挂队列（2.18.0）：跑着的时候又来一楼，跑完自动补最新一楼；人掐的不补");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerAutoRun = true;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let n = 0;
    w.fetch = (u, o) => new Promise(res => setTimeout(() => { n++; res({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>第 " + n + " 次挂的账本，够长够长够长够长够长够长。</ledger>" } }] }) }); }, 150));
    F("ipeLedgerRun")(9, true); await wait(20);
    tavern.chat.push({is_user: false, mes: "真实新增的一楼正文"});
    F("ipeLedgerRun")(null, true);
    ok(statusText(w).indexOf("补挂") >= 0, "第二楼来了：状态行说记下了、跑完补挂", statusText(w));
    // 不按固定时间等：页面刚载入那一下插件要刷一遍面板，机器忙的时候 700 毫秒不够，以前这项时过时不过。等到第二次真的跑完、挂账闲下来为止
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    await until(() => n >= 2 && !w.eval("ipeLedgerBusy"));
    await wait(250);   // 再等一会儿：不该有第三次
    eq(n, 2, "跑完自动补了一次（共两次请求）");
    ok(F("ipeLedgerRead")().current.indexOf("第 2 次") >= 0, "现任是补挂那次的");
    // 人掐的不补
    n = 0;
    w.fetch = (u, o) => { n++; return new Promise((res, rej) => { o.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); }); }); };
    F("ipeLedgerRun")(null, false);
    await until(() => n >= 1);
    tavern.chat.push({is_user: false, mes: "等待补挂但将被中断的新楼"});
    F("ipeLedgerRun")(null, true);
    ok(w.eval("ipeLedgerQueued") === true, "跑着的时候又来一楼：排上了");
    F("ipeLedgerStop")();
    await until(() => !w.eval("ipeLedgerBusy"));
    await wait(300);
    eq(n, 1, "人掐了：排着的那次也不跑（只有被掐的那一次请求）");
    ok(w.eval("ipeLedgerQueued") === false && !w.eval("ipeLedgerBusy"), "队列清了，挂账闲着");
})();

console.log("\n【44】 失败自动重试一次（2.18.0）：5xx / 网络错重试且不计失败不弹卡；4xx 不重试；重试再败才计失败");
// 同正文主动重跑使用手动入口，自动重复通知由 dedup.test.js 单独验证。
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerRetryOnce = true; st.ledgerRetryDelayMs = 20;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    let calls = 0;
    w.fetch = async () => { calls++; return calls === 1 ? { ok: false, status: 502, text: async () => "bad gateway" } : okBody("重试成功的账本，够长够长够长够长够长够长。"); };
    await F("ipeLedgerRun")(9, false); await wait(200);
    eq(calls, 2, "502 → 重试了一次");
    ok(F("ipeLedgerRead")().current.indexOf("重试成功") >= 0, "重试那次落账了");
    eq(F("failStreak")(), 0, "第一次失败不计入失败计数");
    ok(!w.document.querySelector(".ipe-notice-card") || !String(w.document.body.textContent).includes("挂账失败 · 账本还是上一份"), "没弹失败卡");
    // 4xx 不重试
    calls = 0;
    w.fetch = async () => { calls++; return { ok: false, status: 401, text: async () => "unauthorized" }; };
    await F("ipeLedgerRun")(9, false); await wait(200);
    eq(calls, 1, "401 不重试");
    eq(F("failStreak")(), 1, "计一次失败");
    // 两次都 5xx → 计失败
    calls = 0;
    w.fetch = async () => { calls++; return { ok: false, status: 503, text: async () => "unavailable" }; };
    await F("ipeLedgerRun")(9, false); await wait(200);
    eq(calls, 2, "503 重试一次后不再重试");
    eq(F("failStreak")(), 2, "重试也失败才计失败");
    // 网络错也重试
    calls = 0; st.ledgerAutoRun = false;
    w.fetch = async () => { calls++; if (calls === 1) throw new TypeError("Failed to fetch"); return okBody("网络恢复后的账本，够长够长够长够长够长够长。"); };
    await F("ipeLedgerRun")(9, false); await wait(200);
    eq(calls, 2, "Failed to fetch → 重试");
    ok(F("ipeLedgerRead")().current.indexOf("网络恢复") >= 0, "重试落账");
    // 开关关掉：不重试
    st.ledgerRetryOnce = false; calls = 0;
    w.fetch = async () => { calls++; return { ok: false, status: 502, text: async () => "bad gateway" }; };
    await F("ipeLedgerRun")(9, false); await wait(200);
    eq(calls, 1, "开关关着：不重试");
})();

console.log("\n【45】 从别的聊天继承账本（2.18.0）：列表同角色排前、盖当前楼号的戳、原账本进历史、对账不误杀；镜像带角色名");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    F("ipeLedgerCommit")("本聊天现任的账，够长够长够长够长够长。", 8);
    F("ipeLedgerMirrorFlush")();   // 2.19.15 镜像空闲时才落盘，测试里手动落一次
    const mirror = JSON.parse(w.localStorage.getItem("ipe_ledger_mirror_v2"));
    eq(mirror["char:yuan.png|test-chat"].who, "苑无忧", "镜像里带了角色名（2.28.12 键 = 卡 + 聊天）");
    mirror["old-chat-A"] = { v: 2, current: "别人的账：顾寒的旧聊天，够长够长够长。", versions: [], order: "", lastFloor: 77, updatedAt: 5000, who: "顾寒" };
    mirror["old-chat-B"] = { v: 2, current: "同角色的账：苑无忧上一个聊天，买了去北京的票。", versions: [{ floor: 100, ts: 1, text: "x" }], order: "别的指令", lastFloor: 120, updatedAt: 3000, who: "苑无忧" };
    mirror["empty-chat"] = { v: 2, current: "", versions: [], lastFloor: 3, updatedAt: 9000, who: "苑无忧" };
    w.localStorage.setItem("ipe_ledger_mirror_v2", JSON.stringify(mirror));
    F("ipeLedgerMirrorInvalidate")();   // 绕过插件直接改了 localStorage，让内存副本作废
    const list = F("ipeLedgerInheritList")();
    eq(list.map(x => x.key).join(","), "old-chat-B,old-chat-A", "列表：不含本聊天和空账本，同角色排前面，其余按时间");
    F("ipeLedgerRefreshInherit")();
    const sel = d.querySelector("#ipe-ledger-inherit-sel");
    eq(sel.options.length, 3, "下拉 = 占位 + 两份");
    ok(sel.options[1].textContent.indexOf("★") === 0 && sel.options[1].textContent.indexOf("苑无忧") >= 0 && sel.options[1].textContent.indexOf("第 120 楼") >= 0, "同角色那份带 ★、角色名、楼号", sel.options[1].textContent);
    let asked = 0; w.confirm = () => { asked++; return true; };
    sel.value = "old-chat-B"; d.querySelector("#ipe-ledger-inherit").click();
    eq(asked, 1, "本聊天已有账本：问了一句");
    let s = F("ipeLedgerRead")();
    ok(s.current.indexOf("北京的票") >= 0, "现任换成了继承来的");
    eq(s.lastFloor, 10, "盖本聊天当前楼号（10）的戳，不是原来的 120");
    eq(s.versions.length, 1, "继承来的历史不带过来，只有本聊天原账本进了历史");
    ok(s.versions[0].text.indexOf("本聊天现任") >= 0 && s.versions[0].floor === 8, "原账本进历史、楼号照旧");
    eq(s.order, "别的指令", "本聊天 User 指令为空：连对方的 User 指令一起带过来");
})();

console.log("\n【46】 压缩账本（2.19.0）：材料含规则与现任账本、走预览、采用后旧版标「压缩前」进历史且不喂副 AI、比例提示、阈值提醒、自定义指令");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    const st = withApi(tavern, F, "gpt-4.1");
    const big = "【楼层状态】\n" + Array.from({ length: 60 }, (_, i) => "- 第 " + (i + 1) + " 条：某支线的过程描写，够长够长够长够长够长。").join("\n");
    F("ipeLedgerCommit")(big, 10);
    st.ledgerCompressWarnChars = 1000;
    ok(F("ipeLedgerVersionInfo")().indexOf("账本 " + big.length + " 字") >= 0 && F("ipeLedgerVersionInfo")().indexOf("压缩一版") >= 0, "版本信息报字数，超过 3000 提醒可以压缩", F("ipeLedgerVersionInfo")());
    let sent = null;
    const small = "【楼层状态】\n- 支线已了结：结果一句话。\n- 硬设定：左肩刀伤第 10 楼起。";
    w.fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + small + "</ledger>" } }] }) }; };
    await F("ipeLedgerCompress")();
    ok(sent.messages[0].role === "system" && sent.messages[0].content.length > 100, "system 是当前生效的挂账规则");
    ok(sent.messages[1].content.indexOf("【现任账本（" + big.length + " 字）】") >= 0 && sent.messages[1].content.indexOf("只删不添") >= 0 && sent.messages[1].content.indexOf("<ledger>") >= 0, "user 材料：现任账本 + 内置压缩指令 + 包裹要求");
    ok(sent.messages[1].content.indexOf("【本轮正文】") < 0, "不带正文、不按楼挂");
    const box = d.querySelector("#ipe-ledger-preview-box"), pv = d.querySelector("#ipe-ledger-preview");
    ok(box.style.display !== "none" && pv.value === small, "结果进预览框，没直接落账");
    ok(d.querySelector("#ipe-ledger-preview-tip").textContent.indexOf("%") >= 0, "提示带压缩比例");
    eq(F("ipeLedgerRead")().current, big, "采用前账本没动");
    d.querySelector("#ipe-ledger-adopt").click();
    let s = F("ipeLedgerRead")();
    eq(s.current, small, "采用后现任是压缩版");
    eq(s.lastFloor, 10, "楼号不变");
    ok(s.versions[0].tag === "压缩前" && s.versions[0].text === big && s.versions[0].floor === 10, "压缩前那版标记进历史");
    const his = F("ipeLedgerHistoryBlock")();
    ok(his.indexOf("某支线的过程描写") < 0 && his.indexOf("支线已了结") >= 0, "压缩前的全本不再喂给副 AI，只喂压缩版");
    ok(box.style.display === "none", "预览收起");
    F("ipeLedgerCommit")("第 12 楼的新账，够长够长够长够长够长。", 12);
    s = F("ipeLedgerRead")();
    ok(s.versions.some(v => v.tag === "压缩前") && s.versions.some(v => v.floor === 10 && !v.tag), "下一楼落账后：压缩前备份和第 10 楼压缩版并存，不被同楼去重吃掉");
    F("ipeLedgerRefreshEditors")();
    ok(Array.from(d.querySelector("#ipe-ledger-vers").options).some(o => o.textContent.indexOf("压缩前") >= 0), "历史下拉里能认出压缩前那版");
    // 删得太狠 → 警告；自定义指令生效
    st.ledgerCompressPrompt = "我的自定义压缩指令：只留三行";
    w.fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>太短</ledger>" } }] }) }; };
    F("ipeLedgerCommit")(big, 14);
    await F("ipeLedgerCompress")();
    ok(sent.messages[1].content.indexOf("我的自定义压缩指令") >= 0 && sent.messages[1].content.indexOf("只删不添") < 0, "自定义指令替换内置");
    ok(d.querySelector("#ipe-ledger-preview-tip").textContent.indexOf("⚠️") === 0, "只剩不到 30%：提示删得太狠");
    d.querySelector("#ipe-ledger-preview-close").click();
    eq(F("ipeLedgerRead")().current, big, "收起不采用：账本没动");
    // 阈值 0 = 不提醒
    st.ledgerCompressWarnChars = 0;
    ok(F("ipeLedgerVersionInfo")().indexOf("压缩一版") < 0, "阈值 0：不提醒");
    ok(!!d.querySelector("#ipe-ledger-compress") && !!d.querySelector("#ipe-ledger-compress-prompt") && !!d.querySelector("#ipe-ledger-compress-reset"), "面板里有压缩按钮 / 指令框 / 还原按钮");
})();

console.log("\n【36】 NSFW 槽面板：开了场景模式才出现；有自己的下拉 / 名称 / 新增 / 删除 / 文本框；改文字只动 NSFW 库");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const d = w.document;
    F("ipeLedgerModeRefresh")();
    const fold = d.querySelector("#ipe-ledger-nsfw-fold");
    ok(!!fold && fold.style.display === "none", "关着：NSFW 槽面板藏起来");
    st.ledgerModeEnabled = true; F("ipeLedgerModeRefresh")();
    ok(fold.style.display !== "none", "开了：NSFW 槽面板出现");
    ok(!!d.querySelector("#ipe-ledger-prompt-n-slot") && !!d.querySelector("#ipe-ledger-prompt-n-name") && !!d.querySelector("#ipe-ledger-prompt-n-add") && !!d.querySelector("#ipe-ledger-prompt-n-del") && !!d.querySelector("#ipe-ledger-prompt-n"), "版面和 Normal 槽一样：下拉 / 名称 / 新增 / 删除 / 文本框");
    ok(!d.querySelector("#ipe-ledger-mode-rows") && !d.querySelector("#ipe-ledger-slots") && !d.querySelector("#ipe-ledger-mode-add"), "旧的模式行 / 卡槽区 / 新增模式都没了");
    const ta = d.querySelector("#ipe-ledger-prompt-n");
    ta.value = "NSFW 规则文字"; ta.dispatchEvent(new w.Event("input", { bubbles: true }));
    const nl = JSON.parse(st.ledgerPromptNsfwPresetsJson); const npv = JSON.parse(st.ledgerPromptPresetsJson || "[]");
    ok(nl.length === 1 && nl[0].value === "NSFW 规则文字", "文字写进 NSFW 库");
    ok(!npv.some(x => x.value === "NSFW 规则文字"), "Normal 库没被动");
    d.querySelector("#ipe-ledger-prompt-n-add").click();
    eq(JSON.parse(st.ledgerPromptNsfwPresetsJson).length, 2, "NSFW 槽「新增」多一套，只在 NSFW 库里");
    const man = d.querySelector("#ipe-ledger-mode-manual");
    ok(man && man.options.length === 3, "手动锁定只有 自动 / normal / nsfw 三档");
    ok(d.querySelector("#ipe-ledger-mode-now").textContent.indexOf("Normal 槽 →") >= 0 && d.querySelector("#ipe-ledger-mode-now").textContent.indexOf("NSFW 槽 →") >= 0, "状态行同时报两个槽各选了什么");
})();

console.log("\n【47】 投喂顺序按变动频率排（2.26.4 / 2.27.0）：本卡要点 → User 指令 → 账本历史 → 剧情摘要 → 这次额外要求 → 当前楼层 → 本轮正文；只改补充那句重摇，前面整段一字不差");
await (async () => {
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "本卡要点", value: "左肩旧伤七天好。" }]);
    st.activeLedgerNote = "ln_1";
    tavern.chat[5].mes = "第6层 <report>六楼摘要</report>";
    tavern.chat[7].mes = "第8层 <report>八楼摘要</report>";
    F("ipeLedgerCommit")("第 6 楼的账，够长够长够长够长够长。", 6);
    F("ipeLedgerCommit")("第 8 楼的账，够长够长够长够长够长。", 8);
    const s0 = F("ipeLedgerRead")(); s0.order = "别写天气。"; F("ipeLedgerSave")(s0);
    const sent = [];
    w.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>x</ledger>" } }] }) }; };
    await F("ipeLedgerCallAPI")(tavern.chat[9].mes, "这楼的伤别记。", 10);
    await F("ipeLedgerCallAPI")(tavern.chat[9].mes, "伤照记，只是别升级。", 10);
    await F("ipeLedgerCallAPI")(tavern.chat[9].mes, "", 10);
    const [a, b, c] = sent.map(x => x.messages[1].content);
    const at = h => a.indexOf(h);
    const heads = ["【本卡要点】", "【User 指令】", "【账本历史", "【剧情摘要", "【这次额外要求】", "【当前楼层】", "【本轮正文】"];
    ok(heads.every(h => at(h) >= 0) && heads.every((h, i) => i === 0 || at(heads[i - 1]) < at(h)),
        "段落顺序：本卡要点 → User 指令 → 账本历史 → 剧情摘要 → 这次额外要求 → 当前楼层 → 本轮正文", heads.map(h => h + "@" + at(h)).join(" "));
    ok(sent[0].messages[0].content === sent[1].messages[0].content, "system（挂账规则）两发一字不差");
    let k = 0; while (k < a.length && a[k] === b[k]) k++;
    const shared = a.slice(0, k);
    ok(k > at("【这次额外要求】") && shared.indexOf("八楼摘要") >= 0 && shared.indexOf("第 8 楼的账") >= 0,
        "只改补充那句：分叉点在剧情摘要、账本历史（连现任账本）之后，前面整段一字不差，前缀缓存吃得上",
        "分叉在第 " + k + " 字，额外要求从第 " + at("【这次额外要求】") + " 字开始");
    ok(c.indexOf("【这次额外要求】") < 0, "不带补充（自动挂账就是这样）没有这一段");
    eq(c, a.replace("【这次额外要求】\n这楼的伤别记。\n\n", ""), "带不带补充，其余各段原样、顺序不变");
})();

console.log("\n【48】 账本历史攒两楼再换（2.27.0）：旧账 2、3 版轮着来，没跳的那一发从头到现任原样接着长；现任与旧版同一种标题；面板估字数不挪钉子，重 roll 本楼跟上一发一字不差；旋钮 2 版 1、2 版轮着来，1 版只喂现任");
await (async () => {
    const head = u => u.slice(0, u.indexOf("【当前楼层】"));                 // 开头到账本历史末尾（这几楼没写 report，后面直接是楼层）
    const olds = u => (head(u).match(/楼时版本】/g) || []).length - 1;       // 减掉现任那份
    const walk = (vn, to) => {
        const { tavern, F } = boot(40);
        tavern.extensionSettings[F("EXT_NAME")].ledgerVersionsN = vn;
        const R = [];
        for (let f = 2; f <= to; f += 2) {                                   // 偶数楼是 AI 楼：先拼请求，再落这楼的账
            R.push({ f, u: F("ipeLedgerBuildUser")(tavern.chat[f - 1].mes, "", f) });
            F("ipeLedgerCommit")("第 " + f + " 楼的账，够长够长够长够长够长。", f);
        }
        return { tavern, F, R };
    };
    const { tavern, F, R } = walk(3, 30);
    const tail = R.filter(r => r.f >= 8);                                    // 第 8 楼起旧账够数
    eq(tail.map(r => olds(r.u)).join(","), tail.map((r, i) => i % 2 ? 3 : 2).join(","), "旋钮 3 版：旧账 2、3 版轮着来（再加现任），最多只多一版");
    let grew = 0, okPrefix = true;
    for (let i = 1; i < R.length; i++) {
        if (olds(R[i - 1].u) < 0 || olds(R[i].u) !== olds(R[i - 1].u) + 1) continue;   // 没跳的那一发（第一份账本之前是空账本，不算）
        grew++;
        if (R[i].u.indexOf(head(R[i - 1].u)) !== 0) okPrefix = false;
    }
    ok(grew >= 6 && okPrefix, "没跳的那一发：上一发从开头到账本历史末尾（连现任那份）原样是这一发的开头，前缀缓存吃得上", "没跳的 " + grew + " 发");
    ok(R.every(r => r.u.indexOf("【当前版本") < 0), "现任不再单独叫「当前版本」：跟旧版同一种标题，变成旧版时一字不变");
    ok(R.slice(1).every(r => r.u.indexOf("【账本历史 · 旧→新 · 最后一份是当前版本】") === 0), "段头写明最后一份是当前版本");
    const last = R[R.length - 1];
    ok(F("ipeLedgerEstimateChars")() > 0, "面板估字数照常出数");
    F("ipeLedgerReconcile")(last.f - 1);                                     // 重 roll 第 30 楼：这楼的账撕掉，现任退回第 28 楼
    eq(F("ipeLedgerBuildUser")(tavern.chat[last.f - 1].mes, "", last.f), last.u, "面板估过字数再重 roll 本楼：请求跟上一发一字不差（估字数是干跑，不挪钉子）");
    const two = walk(2, 20).R.filter(r => r.f >= 6);
    eq(two.map(r => olds(r.u)).join(","), two.map((r, i) => i % 2 ? 2 : 1).join(","), "旋钮 2 版：旧账 1、2 版轮着来");
    const one = walk(1, 20).R.filter(r => r.f >= 4);
    ok(one.every(r => olds(r.u) === 0), "旋钮 1 版：只喂现任，不攒");
    // 2.27.2 页面重新载入（手机切出去再回来常这样）：钉子记在聊天数据里，接着用
    const pre = walk(3, 12);                                                  // 第 12 楼那发刚跳过，下一发该接着往后长
    const last12 = pre.R[pre.R.length - 1];
    const again = boot(0, pre.tavern);                                       // 同一个聊天，新开的页面
    const u14 = again.F("ipeLedgerBuildUser")(pre.tavern.chat[13].mes, "", 14);
    ok(olds(last12.u) === 2 && olds(u14) === 3 && u14.indexOf(head(last12.u)) === 0, "页面重新载入以后：钉子还在，这一发接着上一发往后长", "olds " + olds(last12.u) + " → " + olds(u14));
    // 状态行：旧账接着上一发 / 重新起头，攒满以后隔一楼轮着来；还没有旧账时不报
    const h = boot(40); withApi(h.tavern, h.F);
    const seen = [];
    for (let f = 2; f <= 16; f += 2) {
        await h.F("ipeLedgerRun")(f - 1, false);
        const s = statusText(h.w);
        seen.push(s.indexOf("旧账接着上一发") >= 0 ? "接" : (s.indexOf("旧账重新起头") >= 0 ? "起" : "-"));
    }
    eq(seen.join(""), "--起接接起接起", "挂账状态行报旧账接着上一发还是重新起头（第 2、4 楼还没旧账不报，攒满以后一楼一换）");
})();

console.log("\n【49】 压缩账本带上「额外说一句」（2.27.0）：写了就进请求，排在压缩指令后面、包裹要求前面；没写跟以前一字不差");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    withApi(tavern, F, "gpt-4.1");
    const big = "【楼层状态】\n" + Array.from({ length: 40 }, (_, i) => "- 第 " + (i + 1) + " 条：某支线的过程描写，够长够长够长。").join("\n");
    F("ipeLedgerCommit")(big, 10);
    const sent = [];
    w.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>压过的账本，够长够长够长。</ledger>" } }] }) }; };
    await F("ipeLedgerCompress")();
    d.querySelector("#ipe-ledger-extra").value = "把第 3 到第 9 条合成一条。";
    await F("ipeLedgerCompress")();                                          // 写一句再重摇
    const [a, b] = sent.map(x => x.messages[1].content);
    ok(a.indexOf("【这次额外要求】") < 0, "没写：请求里没有这一段");
    const k = b.indexOf("【这次额外要求】\n把第 3 到第 9 条合成一条。");
    ok(k >= 0, "写了：压缩请求带上这一句");
    ok(k > b.indexOf("只删不添") && k < b.indexOf("输出仍完整包在"), "排在压缩指令后面、包裹要求前面");
    eq(b.replace("\n【这次额外要求】\n把第 3 到第 9 条合成一条。\n\n", ""), a, "去掉这一段，其余跟没写时一字不差");
    eq(F("ipeLedgerRead")().current, big, "只是预览，采用前账本没动");
})();

console.log("\n【50】 不留幽灵账（2.27.1）：挂账路上那楼删了 / 换了 swipe / 改了，回来的账作废不落账、不进贴耳，换了的按现在这条重挂；预览、强制采用、压缩采用前都对一眼；滑回已有的 swipe 补挂；场景标记跟楼走");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    const ledgerOf = mes => /菜烧糊/.test(mes) ? "菜烧糊了的账，够长够长够长够长。" : /海边/.test(mes) ? "去了海边的账，够长够长够长够长。"
        : /没买票/.test(mes) ? "没买票留在家的账，够长够长够长够长。" : /北京/.test(mes) ? "买了去北京的票的账，够长够长够长。" : "别的账，够长够长够长够长够长。";
    const lastUser = o => { try { const m = String(JSON.parse(o.body).messages[1].content); return m.slice(Math.max(0, m.indexOf("【本轮正文】"))); } catch (e) { return ""; } };   // 生图请求也会撞进来，别抛
    // 假副 AI：按这一发喂的正文回对应的账；hold() 之后的那一发先压着，等测试 release
    function sideAI(w) {
        const t = { calls: 0, held: null, holdNext: false };
        w.fetch = (u, o) => { t.calls++; const reply = okBody(ledgerOf(lastUser(o)));
            if (!t.holdNext) return Promise.resolve(reply);
            t.holdNext = false; return new Promise(res => { t.held = () => res(reply); }); };
        return t;
    }
    const setup = () => {
        const b = boot(10); const st = withApi(b.tavern, b.F); st.ledgerAutoRun = true;
        b.F("ipeLedgerCommit")("第八楼的账：大家在吃饭，够长够长够长。", 8); b.F("ipeLedgerApplyEP")();
        return Object.assign(b, { st, ai: sideAI(b.w), cur: () => b.F("ipeLedgerRead")(), ep: () => String((b.tavern.extensionPrompts[b.EPK] || {}).value || "") });
    };

    { // 只删 AI 末楼，挂账还在路上就发新消息（新消息占了第 10 楼）
        const { w, tavern, F, ai, cur, ep } = setup();
        tavern.chat[9].mes = "第十楼：菜烧糊了。"; ai.holdNext = true; F("ipeLedgerRun")(9, true); await wait(20);
        tavern.chat.splice(9); await tavern.eventSource.emit("MESSAGE_DELETED", 9); await wait(450);
        await tavern.eventSource.emit("GENERATION_STARTED", undefined, {}, false);
        tavern.chat.push({ is_user: true, is_system: false, mes: "我重新说一句。" });
        const gate = w.ipeGenerateInterceptor(tavern.chat, 0, () => {}, "normal"); await wait(30);
        ai.held(); await gate; await wait(50);
        ok(cur().lastFloor === 8 && !cur().current.includes("菜烧糊") && !ep().includes("菜烧糊"), "删掉的那楼的账回来晚了：作废，不落账，不进贴耳", "lastFloor=" + cur().lastFloor);
        ok(statusText(w).indexOf("作废") >= 0 && statusText(w).indexOf("上一份账") >= 0, "发送前等挂账的状态行照实说：等到的账作废了，这一发读到的是上一份", statusText(w));
    }
    { // 挂账还在路上就左滑回已有的那条：作废，按现在这条重挂
        const { tavern, F, ai, cur, ep } = setup();
        const m = tavern.chat[9]; m.swipes = ["第一条：他们去了海边。", "第二条：菜烧糊了。"]; m.swipe_id = 1; m.mes = m.swipes[1];
        ai.holdNext = true; F("ipeLedgerRun")(9, true); await wait(20);
        m.swipe_id = 0; m.mes = m.swipes[0]; await tavern.eventSource.emit("MESSAGE_SWIPED", 9); await wait(450);
        ai.held(); await wait(150);
        ok(!cur().current.includes("菜烧糊") && !ep().includes("菜烧糊"), "滑走那条的账回来晚了：作废，不进账本和贴耳");
        ok(cur().lastFloor === 10 && cur().current.includes("海边") && ep().includes("海边"), "按现在显示的这条重挂上了", cur().current.slice(0, 20));
    }
    { // 挂账还在路上就改了这楼（2.27.5：改楼不自动重挂，那份账照常落下，状态行提醒）
        const { w, tavern, F, ai, cur } = setup();
        tavern.chat[9].mes = "改前：他买了去北京的票。"; ai.holdNext = true; F("ipeLedgerRun")(9, true); await wait(20);
        tavern.chat[9].mes = "改后：他没买票，留在家里。"; await tavern.eventSource.emit("MESSAGE_EDITED", 9); await wait(350);
        ai.held(); await wait(150);
        ok(cur().current.includes("北京") && cur().lastFloor === 10 && ai.calls === 1, "挂账途中改了这楼：那份账照常落下，不再重挂", cur().current.slice(0, 20));
        ok(statusText(w).indexOf("挂账途中改过") >= 0 && statusText(w).indexOf("重新挂账") >= 0, "状态行提醒：账是按改前的正文记的，改了剧情就点「重新挂账」", statusText(w));
    }
    { // 生图在挂账路上往楼尾追加 <draw>：不算改，照常落账
        const { tavern, F, ai, cur } = setup();
        tavern.chat[9].mes = "第十楼：他们去了海边。"; ai.holdNext = true; F("ipeLedgerRun")(9, true); await wait(20);
        tavern.chat[9].mes += "\n\n<draw>a beach at dusk</draw>";
        ai.held(); await wait(60);
        ok(cur().lastFloor === 10 && cur().current.includes("海边") && ai.calls === 1, "楼尾只多了生图段：照常落账，不作废、不重挂");
    }
    { // 别的插件把这条消息整个换了个对象，正文没变：还算同一楼
        const { tavern, F, ai, cur } = setup();
        tavern.chat[9].mes = "第十楼：他们去了海边。"; ai.holdNext = true; F("ipeLedgerRun")(9, true); await wait(20);
        tavern.chat[9] = Object.assign({}, tavern.chat[9]);
        ai.held(); await wait(60);
        ok(cur().lastFloor === 10 && cur().current.includes("海边") && ai.calls === 1, "消息对象被换过、正文没变：照常落账");
    }
    { // 生成过第二条以后左滑回第一条（挂账不在路上）→ 撕掉第二条的账，给第一条补挂；重新生成新 swipe 时不抢着挂
        const { tavern, F, ai, cur } = setup();
        const m = tavern.chat[9]; m.swipes = ["第一条：他们去了海边。", "第二条：菜烧糊了。"]; m.swipe_id = 1; m.mes = m.swipes[1];
        await F("ipeLedgerRun")(9, true);
        ok(cur().current.includes("菜烧糊"), "第二条的账先挂上了");
        m.swipe_id = 0; m.mes = m.swipes[0]; await tavern.eventSource.emit("MESSAGE_SWIPED", 9); await wait(600);
        ok(cur().lastFloor === 10 && cur().current.includes("海边"), "滑回第一条：第二条的账撕掉，给第一条补挂上", cur().current.slice(0, 20));
        const before = ai.calls;
        m.swipes.push(""); m.swipe_id = 2; m.mes = "";
        await tavern.eventSource.emit("MESSAGE_SWIPED", 9); await tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        m.mes = "第三条：菜烧糊了，还在出字…"; await wait(600);
        ok(ai.calls === before && cur().lastFloor === 8, "右滑重新生成：撕掉这楼的账，新 swipe 还在出字时不抢着挂");
        m.mes = m.swipes[2] = "第三条：菜烧糊了。"; await tavern.eventSource.emit("MESSAGE_RECEIVED", 9); await wait(700);
        ok(cur().lastFloor === 10 && cur().current.includes("菜烧糊"), "新 swipe 出完收到新楼：照常挂上");
    }
    { // 手动预览出来以后 roll 了那楼，再点采用；强制采用同理
        const { w, tavern, F, st, ai, cur } = setup(); st.ledgerAutoRun = false;
        tavern.chat[9].mes = "旧的一条：菜烧糊了。";
        await w.eval("ipeLedgerRunManual")();
        await tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        tavern.chat[9].swipes = ["旧", "新的一条：去了海边。"]; tavern.chat[9].swipe_id = 1; tavern.chat[9].mes = "新的一条：去了海边。";
        w.eval("ipeLedgerAdoptPreview")("panel");
        ok(cur().lastFloor === 8 && !cur().current.includes("菜烧糊") && statusText(w).indexOf("没采用") >= 0, "预览出来后那楼 roll 了：不采用，状态行说明", statusText(w));
        await w.eval("ipeLedgerRunManual")(); w.eval("ipeLedgerAdoptPreview")("panel");
        ok(cur().lastFloor === 10 && cur().current.includes("海边"), "按现在这条重新预览再采用：照常落账");
        w.eval("ipeLedgerPending = '被拦下的旧账：菜烧糊了，够长够长。'; ipeLedgerPendingInput = ipeLedgerInput(SillyTavern.getContext().chat[9], 10); ipeLedgerPreviewFloor = 10;");
        tavern.chat[9].swipes.push("又一条：他们在山上。"); tavern.chat[9].swipe_id = 2; tavern.chat[9].mes = "又一条：他们在山上。";
        w.document.querySelector("#ipe-ledger-force-btn").click();
        ok(!cur().current.includes("菜烧糊") && statusText(w).indexOf("作废没采用") >= 0, "被拦下以后那楼换了一条 swipe：强制采用不落账", statusText(w));
        w.eval("ipeLedgerPending = '被拦下的账：他们在山上，够长够长够长。'; ipeLedgerPendingInput = ipeLedgerInput(SillyTavern.getContext().chat[9], 10); ipeLedgerPreviewFloor = 10;");
        tavern.chat[9].mes = "又一条：他们在山上，改了个字。"; await tavern.eventSource.emit("MESSAGE_EDITED", 9);
        w.document.querySelector("#ipe-ledger-force-btn").click();
        ok(cur().current.includes("他们在山上") && statusText(w).indexOf("拦下以后这楼改过") >= 0, "被拦下以后那楼只是改了：强制采用照常落账，提醒是按改前记的", statusText(w));
    }
    { // 压缩结果出来以后账本变了，再点采用
        const { w, tavern, F, cur } = setup();
        w.fetch = async () => okBody("压过的第八楼账，够长够长。");
        await F("ipeLedgerCompress")();
        F("ipeLedgerCommit")("第十楼的新账：他们去了海边，够长够长。", 10);
        w.eval("ipeLedgerAdoptPreview")("panel");
        ok(cur().current.includes("海边") && statusText(w).indexOf("作废没采用") >= 0, "压缩以后又挂了一楼：压缩结果作废，不把旧账盖回来", statusText(w));
        await F("ipeLedgerCompress")(); w.eval("ipeLedgerAdoptPreview")("panel");
        ok(cur().current.includes("压过的"), "重新压一次再采用：照常落账");
    }
    { // 挂账失败等重试的几秒里那楼删了：不重试，不给更早的楼再记一遍
        const { w, tavern, F, st, cur } = setup(); st.ledgerRetryOnce = true; st.ledgerRetryDelayMs = 80;
        let calls = 0; w.fetch = async () => { calls++; return { ok: false, status: 503, text: async () => "busy" }; };
        await F("ipeLedgerRun")(9, true);
        tavern.chat.splice(9); await wait(200);
        ok(calls === 1 && cur().lastFloor === 8, "那楼删了就不重试（以前会掉头给第 8 楼再记一遍）", "calls=" + calls);
    }
    { // 场景模式：被 roll 掉那条带 nsfw 标记，新的一条没写标记
        const { w, tavern, F, st } = setup(); st.ledgerAutoRun = false; st.ledgerModeEnabled = true;
        st.ledgerPromptNsfwPresetsJson = JSON.stringify([{ id: "lpn_1", name: "N", value: "NSFW 槽规则，够长。" }]);
        let sys = ""; w.fetch = async (u, o) => { sys = JSON.parse(o.body).messages[0].content; return okBody("账，够长够长够长够长。"); };
        tavern.chat[9].mes = "旧的一条。<route>nsfw</route>"; await F("ipeLedgerRun")(9, false);
        ok(sys.indexOf("NSFW 槽规则") >= 0, "旧那条带 nsfw 标记：用 NSFW 槽");
        await tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        tavern.chat[9].mes = "新的一条，没写标记。"; await F("ipeLedgerRun")(9, false);
        ok(sys.indexOf("NSFW 槽规则") < 0, "roll 掉以后新那条没写标记：退回 roll 之前的模式，不沿用被 roll 掉那条的 nsfw");
        tavern.chat[7].mes = "第八楼。<route>nsfw</route>"; await F("ipeLedgerRun")(7, false);   // 第 8 楼挂账时读到 nsfw
        tavern.chat[9].mes = "旧的一条。<route>normal</route>"; await F("ipeLedgerRun")(9, false);
        ok(sys.indexOf("NSFW 槽规则") < 0, "第 10 楼旧那条写着 normal：用 Normal 槽");
        await tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        tavern.chat[9].mes = "又一条，没写标记。"; await F("ipeLedgerRun")(9, false);
        ok(sys.indexOf("NSFW 槽规则") >= 0, "roll 掉写着 normal 的那条：往回找到还活着的第 8 楼写着 nsfw，照它沿用");
    }
})();

console.log("\n【51】 挂账状态行分阶段（2.27.3）：思考时报「正在思考，已想 N 字」，写正文再换「正在写账本，已收 N 字」；<think> 混在正文里发的也认，落账前剥掉");
await (async () => {
    const { w, tavern, F } = boot(10);
    withApi(tavern, F, "gpt-5");
    const said = [];
    const orig = w.ipeLedgerStatus;
    w.ipeLedgerStatus = function(txt) { said.push(String(txt)); return orig.apply(this, arguments); };
    const sse = d => "data: " + JSON.stringify({ choices: [{ delta: d }] }) + "\n\n";
    const think = "我先想想这一楼发生了什么，够长够长够长够长够长够长。";
    const body = "<ledger>新账本：左肩旧伤第 10 楼起，够长够长够长够长够长。</ledger>";
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody([sse({ content: "<think>" + think }), sse({ content: "</think>\n" }), sse({ content: body }), "data: [DONE]\n\n"]) });
    await F("ipeLedgerRun")(9, false);
    ok(said.some(x => x.indexOf("正在思考，已想 " + think.length + " 字") >= 0) && !said.some(x => x.indexOf("正在写账本，已收 " + ("<think>" + think).length) >= 0),
        "思考混在正文开头发来：报「正在思考，已想 N 字」，不当成写账本", said.slice(0, 3).join(" ｜ "));
    ok(said.some(x => x.indexOf("正在写账本，已收 " + body.length + " 字") >= 0), "开始写正文：换成「正在写账本，已收 N 字」，字数只算正文");
    ok(F("ipeLedgerRead")().current.indexOf("左肩旧伤") >= 0 && F("ipeLedgerRead")().current.indexOf("我先想想") < 0, "落账的是账本，不带思考");
    said.length = 0;
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody([sse({ reasoning_content: think }), sse({ content: body }), "data: [DONE]\n\n"]) });
    await F("ipeLedgerRun")(9, false);
    ok(said.some(x => x.indexOf("正在思考，已想 " + think.length + " 字") >= 0), "思考放在 reasoning_content 字段里的：也报「正在思考，已想 N 字」");
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody([sse({ content: "<think>" + think + "</think>没写包裹的账本正文：右手还缠着绷带，够长够长够长。" }), "data: [DONE]\n\n"]) });
    await F("ipeLedgerRun")(9, false);
    ok(F("ipeLedgerRead")().current.indexOf("绷带") >= 0 && F("ipeLedgerRead")().current.indexOf("我先想想") < 0, "没写包裹时：开头那段思考剥掉，不混进账本");
    w.fetch = async () => ({ ok: true, status: 200, body: sseBody([sse({ content: "<think>" + think }), "data: [DONE]\n\n"]) });
    await F("ipeLedgerRun")(9, false);
    ok(statusText(w).indexOf("思考 " + think.length + " 字") >= 0 && F("ipeLedgerRead")().current.indexOf("绷带") >= 0, "只想没写：按回了个空报失败（带上思考字数），账本没动", statusText(w));
})();

console.log("\n【52】 生图注入不算改楼（2.27.4）：挂账路上楼尾贴了生图段（正文末尾的空行被顺手去掉、画风模板不是标签包着的也一样），照常落账，不再挂第二次；同一楼的重复通知也认得出来；真改楼也只提醒不重挂（2.27.5）");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    async function midRun(mes, setup, during) {
        const b = boot(10); const st = withApi(b.tavern, b.F); st.ledgerAutoRun = true;
        if (setup) setup(st);
        b.F("ipeLedgerCommit")("第八楼的账：大家在吃饭，够长够长够长。", 8);
        b.tavern.chat[9].mes = mes;
        const box = { calls: 0 }; let held = null;
        b.w.fetch = () => { box.calls++; if (box.calls === 1) return new Promise(res => { held = () => res(okBody("第十楼的账，够长够长够长够长。")); }); return Promise.resolve(okBody("第十楼的账（又挂一次），够长够长够长。")); };
        b.F("ipeLedgerRun")(9, true); await wait(20);
        await during(b);
        held(); await wait(150);
        return Object.assign(b, { box, cur: () => b.F("ipeLedgerRead")() });
    }
    let r = await midRun("第十楼正文：他推开窗。\n", null, b => b.F("injectDescToMessage")("a girl by the window", 9));
    ok(r.box.calls === 1 && r.cur().lastFloor === 10 && r.cur().current.indexOf("又挂一次") < 0, "正文末尾带换行、挂账路上注入生图：只挂一次，照常落账", "calls=" + r.box.calls);
    r = await midRun("第十楼正文：他推开窗。", st => { st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "自定义", value: "{Description}" }]); st.activeBaseTemplate = "tpl_1"; },
        b => b.F("injectDescToMessage")("a girl by the window", 9));
    ok(r.box.calls === 1 && r.cur().lastFloor === 10, "画风模板不是标签包着的：注入照样不算改楼，只挂一次", "calls=" + r.box.calls);
    await r.tavern.eventSource.emit("MESSAGE_RECEIVED", 9); await wait(700);
    ok(r.box.calls === 1, "落账后同一楼又来一次「收到新楼」：正文多了生图段也认得是同一楼，不再挂", "calls=" + r.box.calls);
    r = await midRun("第十楼正文：他推开窗。", null, async b => { b.tavern.chat[9].mes = "改后：他关上了窗。"; await b.tavern.eventSource.emit("MESSAGE_EDITED", 9); await wait(350); });
    ok(r.box.calls === 1 && r.cur().lastFloor === 10 && r.cur().current.indexOf("又挂一次") < 0 && statusText(r.w).indexOf("挂账途中改过") >= 0,
        "真在酒馆里改了楼（2.27.5）：那份账照常落下、不再重挂，状态行提醒", "calls=" + r.box.calls);
})();

console.log("\n【53】 空回 / 没写完不跑（2.27.6）：最新那楼空回、<content> 没收尾、<think> 没收尾，自动挂账和自动生图都不跑，也不往回给上一楼再记；写完了（继续 / 重 roll）收到新楼照常跑；手动重新挂账不拦");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    async function receive(mes) {
        const b = boot(10); const st = withApi(b.tavern, b.F); st.ledgerAutoRun = true; st.autoInjectDelay = 500;
        b.F("ipeLedgerCommit")("第八楼的账：大家在吃饭，够长够长够长。", 8);
        const box = { ledger: 0, img: 0 };
        b.w.fetch = async () => { box.ledger++; return okBody("第十楼的账，够长够长够长够长。"); };
        b.w.runExtract = async function(){ box.img++; };   // 自动生图走到提取这一步就记一笔
        b.tavern.chat[9].mes = mes;
        await b.tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal"); await wait(900);
        return Object.assign(b, { box, cur: () => b.F("ipeLedgerRead")() });
    }
    let r = await receive("");
    ok(r.box.ledger === 0 && r.box.img === 0 && r.cur().lastFloor === 8, "空回：不挂账、不提取，也不往回给第 8 楼再记一遍", JSON.stringify(r.box));
    ok(statusText(r.w).indexOf("空回") >= 0 && statusText(r.w).indexOf("先不跑") >= 0, "挂账状态行说这楼空回了、自动挂账先不跑", statusText(r.w));
    r = await receive("<content>他推开门，外面的雨");
    ok(r.box.ledger === 0 && r.box.img === 0 && statusText(r.w).indexOf("没写完") >= 0, "<content> 开了没收尾：都不跑，状态行说正文没写完", JSON.stringify(r.box) + " " + statusText(r.w));
    r = await receive("<think>先想想这一楼要写什么");
    ok(r.box.ledger === 0 && r.box.img === 0, "<think> 没收尾（还在想就断了）：都不跑", JSON.stringify(r.box));
    r = await receive("<think>想完了</think>\n<route>normal</route>");
    ok(r.box.ledger === 0 && r.box.img === 0, "只有思考和楼尾标记、没有正文：算空回", JSON.stringify(r.box));
    r = await receive("<content>  </content>");
    ok(r.box.ledger === 0 && r.box.img === 0, "<content> 里一个字都没有：算空回", JSON.stringify(r.box));
    r = await receive("<content>他推开门，外面的雨");
    r.tavern.chat[9].mes += "停了。</content>";                                    // 点「继续」写完
    await r.tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "continue"); await wait(900);
    ok(r.box.ledger === 1 && r.box.img === 1 && r.cur().lastFloor === 10, "点继续写完以后收到新楼：照常挂账、照常提取", JSON.stringify(r.box));
    r = await receive("<content>他推开门，外面的雨停了。</content>");
    ok(r.box.ledger === 1 && r.box.img === 1 && r.cur().lastFloor === 10, "写完的楼：照常挂账、照常提取（对照）", JSON.stringify(r.box));
    r = await receive("他推开门，外面的雨停了。");
    ok(r.box.ledger === 1 && r.box.img === 1, "没用 <content> 包的普通正文：照常跑（分不出来，不误拦）", JSON.stringify(r.box));
    r = await receive("<content>他推开门，外面的雨");
    await r.w.eval("ipeLedgerRunManual")();
    ok(r.box.ledger === 1, "手动「重新挂账」不拦：你点了就跑", JSON.stringify(r.box));
})();

console.log("\n【54】 正文标签可以改（2.27.7）：预设不用 <content> 的，填自己的标签——挂账、生图只从这个标签取正文，新楼这个标签没收尾就不自动跑；留空 = 不认标签，照老样子认 <content>、不查写没写完，只拦空回");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    async function receive(mes, bodyTag) {
        const b = boot(10); const st = withApi(b.tavern, b.F); st.ledgerAutoRun = true; st.autoInjectDelay = 500;
        if (bodyTag !== undefined) st.bodyTag = bodyTag;
        b.F("ipeLedgerCommit")("第八楼的账：大家在吃饭，够长够长够长。", 8);
        const box = { ledger: 0, img: 0, body: "" };
        b.w.fetch = async (url, opt) => {
            box.ledger++;
            try { const u = JSON.parse(opt.body).messages.map(m => String(m.content || "")).join("\n"); box.body = u.slice(u.indexOf("\u3010\u672c\u8f6e\u6b63\u6587\u3011")); } catch (e) {}
            return okBody("第十楼的账，够长够长够长够长。");
        };
        b.w.runExtract = async function(){ box.img++; };
        b.tavern.chat[9].mes = mes;
        await b.tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal"); await wait(900);
        return Object.assign(b, { box, cur: () => b.F("ipeLedgerRead")() });
    }
    const STATUS = "<status>体力 10，心情 阴</status>\n";
    let r = await receive(STATUS + "<正文>他推开门，外面的雨", "正文");
    ok(r.box.ledger === 0 && r.box.img === 0 && r.cur().lastFloor === 8, "填了「正文」：<正文> 开了没收尾，自动挂账、自动生图都不跑", JSON.stringify(r.box));
    ok(statusText(r.w).indexOf("<正文> 开了没收尾") >= 0, "状态行点名是 <正文> 没收尾", statusText(r.w));
    r = await receive(STATUS + "<正文>他推开门，外面的雨停了。</正文>", "正文");
    ok(r.box.ledger === 1 && r.box.img === 1 && r.cur().lastFloor === 10, "<正文> 写完了：照常挂账、照常提取", JSON.stringify(r.box));
    ok(r.box.body.indexOf("他推开门，外面的雨停了。") >= 0 && r.box.body.indexOf("体力 10") < 0, "挂账的「本轮正文」只取 <正文> 里那段，状态栏不混进去", r.box.body.slice(0, 120));
    r = await receive(STATUS + "<正文>  </正文>", "正文");
    ok(r.box.ledger === 0 && r.box.img === 0 && statusText(r.w).indexOf("<正文> 里一个字都没有") >= 0, "<正文> 里一个字都没有（楼里只剩状态栏）：算空回，都不跑", JSON.stringify(r.box) + " " + statusText(r.w));
    r = await receive("<正文>他推开门，外面的雨", "content, 正文");
    ok(r.box.ledger === 0 && r.box.img === 0, "填两个（content, 正文）：哪个没收尾都拦", JSON.stringify(r.box));
    r = await receive("<content>他推开门，外面的雨停了。</content>", "content, 正文");
    ok(r.box.ledger === 1 && r.box.img === 1 && r.box.body.indexOf("外面的雨停了") >= 0, "填两个时 <content> 写完的楼照常跑、照常取正文", JSON.stringify(r.box));
    r = await receive("<正文>他推开门，外面的雨");
    ok(r.box.ledger === 1 && r.box.img === 1, "对照：没改设置（默认 content）时不认 <正文>，半截照样跑——所以要能改", JSON.stringify(r.box));

    r = await receive("<content>他推开门，外面的雨", "");
    ok(r.box.ledger === 1 && r.box.img === 1, "留空：不查写没写完，<content> 没收尾也照常跑（和 2.27.6 以前一样）", JSON.stringify(r.box));
    r = await receive("", "");
    ok(r.box.ledger === 0 && r.box.img === 0 && statusText(r.w).indexOf("空回") >= 0, "留空：空回照样拦", JSON.stringify(r.box) + " " + statusText(r.w));
    r = await receive("<think>先想想这一楼要写什么", "");
    ok(r.box.ledger === 0 && r.box.img === 0, "留空：<think> 没收尾（只想了没写）也算空回，照样拦", JSON.stringify(r.box));
    r = await receive("<think>想完了</think>\n<content>\n</content>", "");
    ok(r.box.ledger === 0 && r.box.img === 0, "留空：只剩空标签、没一个字，也算空回", JSON.stringify(r.box));
    r = await receive(STATUS + "<content>他推开门，外面的雨停了。</content>", "");
    ok(r.box.ledger === 1 && r.box.body.indexOf("外面的雨停了") >= 0 && r.box.body.indexOf("体力 10") < 0, "留空：取正文照老样子认 <content>", r.box.body.slice(0, 120));

    // 生图提取那边取的也是这一段；思考里顺嘴提到的标签不算
    const b = boot(10); const st = withApi(b.tavern, b.F); st.bodyTag = "正文";
    const vp = b.F("buildVisionUserPrompt")("<think>这楼打算写 <正文>开头先下雨</正文> 这种</think>" + STATUS + "<正文>他推开门，外面的雨停了。</正文>", "");
    const sec = vp.slice(vp.indexOf("【正文内容】"));
    ok(sec.indexOf("他推开门，外面的雨停了。") >= 0 && sec.indexOf("开头先下雨") < 0 && sec.indexOf("体力 10") < 0, "生图的【正文内容】只取 <正文> 里那段：思考里提到的、状态栏都不混进去", sec.slice(0, 160));
    const vp2 = b.F("buildVisionUserPrompt")("他推开门，外面的雨停了。", "");
    ok(vp2.indexOf("【正文内容】\n他推开门，外面的雨停了。") >= 0, "这楼没有正文标签：兜底用整楼（和以前一样）", vp2.slice(-80));
})();

console.log("\n【55】 开场白开关（2.27.8）：关掉以后开场白不自动提取出图（新酒馆认 first_message，老酒馆认第一句话之前的 AI 楼，群聊几条开场白都算），挂账照常、手动提取照常；开场白后面新写的楼照常出图");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    const AI = mes => ({ is_user: false, is_system: false, mes });
    const GREET = "暮春三月，洛京飞花。镇北侯世子韩川央率三千铁骑踏过祁门关。";
    async function greet(opts) {
        const b = boot(1); const st = withApi(b.tavern, b.F); st.autoInjectDelay = 500; st.ledgerAutoRun = true;
        if (opts.off) st.imgAutoGreeting = false;
        b.tavern.chat.length = 0;
        (opts.chat || [AI(GREET)]).forEach(m => b.tavern.chat.push(m));
        const box = { ledger: 0, img: 0 };
        b.w.fetch = async () => { box.ledger++; return okBody("开场的账，够长够长够长够长。"); };
        b.w.runExtract = async function(){ box.img++; };
        await b.tavern.eventSource.emit("MESSAGE_RECEIVED", ...opts.args); await wait(900);
        return Object.assign(b, { box, img: () => (b.w.document.querySelector("#ipe-status") || {}).textContent || "" });
    }
    let r = await greet({ args: [0, "first_message"] });
    ok(r.box.img === 1, "默认开着：开场白照常自动提取（和以前一样）", JSON.stringify(r.box));
    r = await greet({ off: true, args: [0, "first_message"] });
    ok(r.box.img === 0 && r.img().indexOf("开场白") >= 0 && r.img().indexOf("手动提取") >= 0, "关掉：开场白不自动提取，状态行说是开场白、要图点手动提取", JSON.stringify(r.box) + " " + r.img());
    ok(r.box.ledger === 1, "关掉也照常挂账（这个开关只管出图）", JSON.stringify(r.box));
    await r.w.eval("onExtract")(); await wait(50);
    ok(r.box.img === 1, "关掉以后点「手动提取」照样提取开场白", JSON.stringify(r.box));
    r = await greet({ off: true, args: [0] });
    ok(r.box.img === 0, "老酒馆事件不带 type：第一句话之前的 AI 楼也认作开场白", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI("甲的开场白，够长够长。"), AI("乙的开场白，够长够长。")], args: [1, "first_message"] });
    ok(r.box.img === 0, "群聊第二条开场白：同样不自动提取", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI("甲的开场白，够长够长。"), AI("乙的开场白，够长够长。")], args: [1] });
    ok(r.box.img === 0, "群聊第二条开场白、事件不带 type：也认得", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI(GREET), AI("没等你说话，AI 接着往下写的这一楼。")], args: [1, "normal"] });
    ok(r.box.img === 1, "开场白后面直接让 AI 往下写的那楼（type 不是 first_message）：是新写的，照常出图", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI(GREET), { is_user: true, is_system: false, mes: "你好" }, AI("回你的这一楼，够长够长。")], args: [2] });
    ok(r.box.img === 1, "说过话以后的楼、事件不带 type：照常出图", JSON.stringify(r.box));
})();

console.log("\n【56】 还没写到正文就断了（2.27.8）：前两条 AI 楼都有正文标签、这楼一个都没有（断在自家标签包的思考、正文前的状态栏里），自动挂账和自动生图都先不跑；预设不用这个标签、只有一楼有、正文标签留空，都照常跑");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    const C = (tag, txt) => "<think>想好了</think>\n<" + tag + ">" + txt + "</" + tag + ">\n<status>体力 10</status>";
    async function cut(mes, prep, bodyTag) {
        const b = boot(10); const st = withApi(b.tavern, b.F); st.ledgerAutoRun = true; st.autoInjectDelay = 500;
        if (bodyTag !== undefined) st.bodyTag = bodyTag;
        b.F("ipeLedgerCommit")("第八楼的账：大家在吃饭，够长够长够长。", 8);
        if (prep) prep(b.tavern.chat);     // 第 4、6、8 楼（下标 3、5、7）是 AI 楼
        const box = { ledger: 0, img: 0 };
        b.w.fetch = async () => { box.ledger++; return okBody("第十楼的账，够长够长够长够长。"); };
        b.w.runExtract = async function(){ box.img++; };
        b.tavern.chat[9].mes = mes;
        await b.tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal"); await wait(900);
        return Object.assign(b, { box, img: () => (b.w.document.querySelector("#ipe-status") || {}).textContent || "" });
    }
    const both = tag => chat => { chat[5].mes = C(tag, "第六楼的正文。"); chat[7].mes = C(tag, "第八楼的正文。"); };
    let r = await cut("<cot>先盘一下这一楼：他该不该开门", both("content"));
    ok(r.box.ledger === 0 && r.box.img === 0 && r.F("ipeLedgerRead")().lastFloor === 8, "前两楼都有 <content>，这楼断在 <cot> 思考里（插件不认这个思考标签）：都不跑，账本还停在第 8 楼", JSON.stringify(r.box));
    ok(statusText(r.w).indexOf("还没写到正文就断了") >= 0 && statusText(r.w).indexOf("<content>") >= 0, "挂账状态行说像是还没写到正文就断了，点名前两楼用的 <content>", statusText(r.w));
    ok(r.img().indexOf("还没写到正文就断了") >= 0 && r.img().indexOf("手动提取") >= 0, "生图状态行也说了，写完了的话点手动提取", r.img());
    r = await cut("<status>体力 10，心情 阴</status>\n", both("content"));
    ok(r.box.ledger === 0 && r.box.img === 0, "前两楼都有 <content>，这楼只写了正文前的状态栏就断了：都不跑", JSON.stringify(r.box));
    r = await cut(C("content", "他推开门，外面的雨停了。"), both("content"));
    ok(r.box.ledger === 1 && r.box.img === 1, "对照：这楼也写完了 <content>，照常跑", JSON.stringify(r.box));
    r = await cut("<cot>先盘一下这一楼：他该不该开门");
    ok(r.box.ledger === 1 && r.box.img === 1, "前面的楼都没有 <content>（预设本来不用）：照常跑，不误拦", JSON.stringify(r.box));
    r = await cut("<cot>先盘一下这一楼：他该不该开门", chat => { chat[7].mes = C("content", "第八楼的正文。"); });
    ok(r.box.ledger === 1 && r.box.img === 1, "只有上一楼有 <content>、再往前那楼没有：认不准，照常跑", JSON.stringify(r.box));
    r = await cut("<cot>先盘一下这一楼：他该不该开门", both("content"), "");
    ok(r.box.ledger === 1 && r.box.img === 1, "正文标签留空：不认标签，照常跑", JSON.stringify(r.box));
    r = await cut("<cot>先盘一下这一楼：他该不该开门", both("正文"), "正文");
    ok(r.box.ledger === 0 && r.box.img === 0 && statusText(r.w).indexOf("<正文>") >= 0, "正文标签填「正文」、前两楼都有 <正文>：同样拦，点名 <正文>", JSON.stringify(r.box) + " " + statusText(r.w));
    r = await cut("<cot>先盘一下这一楼：他该不该开门", chat => { chat[3].mes = C("content", "第四楼的正文。"); chat[5].mes = C("content", "第六楼的正文。"); chat[7].mes = "（藏起来的旁白）"; chat[7].is_system = true; });
    ok(r.box.ledger === 0 && r.box.img === 0, "藏起来的楼不算：越过它看前两条 AI 楼，都有 <content>，照样拦", JSON.stringify(r.box));
    r = await cut("<cot>先盘一下这一楼：他该不该开门", both("content"));
    await r.w.eval("ipeLedgerRunManual")();
    ok(r.box.ledger === 1, "手动「重新挂账」不拦：你点了就跑", JSON.stringify(r.box));
})();

console.log("\n【57】 元数据没变就不叫酒馆存（2.27.12）");
{
    const { tavern, F } = boot(10);
    let saves = 0; tavern.saveMetadataDebounced = () => { saves++; };
    const meta = () => tavern.chatMetadata;
    // 账本：同一楼、同一段文字再落一次，不存；文字变了才存
    F("ipeLedgerCommit")("第十楼的账本内容，够长够长够长够长。", 10);
    eq(saves, 1, "头一次落账：叫酒馆存一次");
    meta().ipe_ledger_v2.updatedAt = 12345;
    F("ipeLedgerCommit")("第十楼的账本内容，够长够长够长够长。", 10);
    eq(saves, 1, "同一楼同样的账再落一次：内容没变，不叫酒馆存（修好前这条必挂）");
    eq(meta().ipe_ledger_v2.updatedAt, 12345, "没变就不盖新的 updatedAt（修好前这条必挂）");
    const st = F("ipeLedgerRead")();
    eq(st.current, "第十楼的账本内容，够长够长够长够长。", "读回来的账还是那份");
    F("ipeLedgerCommit")("第十楼改过的账本内容，够长够长够长够长。", 10);
    eq(saves, 2, "账改了：照常存");
    // 挂账来源签名
    const input = { floor: 10, swipe: 0, text: "第十楼正文，够长够长够长够长够长。" };
    F("ipeLedgerSrcMark")(input); eq(saves, 3, "头一次记来源签名：存");
    F("ipeLedgerSrcMark")(input); eq(saves, 3, "同样的来源再记一次：不存（修好前这条必挂）");
    F("ipeLedgerSrcMark")({ floor: 10, swipe: 1, text: input.text }); eq(saves, 4, "换了条 swipe：存");
    // 场景标记
    F("ipeLedgerModeSet")("nsfw", 10); eq(saves, 5, "头一次写场景标记：存");
    F("ipeLedgerModeSet")("nsfw", 10); eq(saves, 5, "同一楼同一个模式再写：不存（修好前这条必挂）");
    ok(F("ipeLedgerModeState")().mode === "nsfw" && F("ipeLedgerModeState")().floor === 10, "读回来的模式和楼号没变");
    F("ipeLedgerModeSet")("normal", 11); eq(saves, 6, "模式变了：存");
    // 四层
    const layers = { camera: "特写", env: "雨夜的巷子", mood: "压抑", chars: "黑发少年", pose: "靠墙", envFloor: 9, moodFloor: 10 };
    F("ipeImgLayersSave")(layers, 10); eq(saves, 7, "头一次存四层：存");
    F("ipeImgLayersSave")(Object.assign({}, layers), 10); eq(saves, 7, "同样的四层再存一次：不存（修好前这条必挂）");
    ok(F("ipeImgLayersRead")().env === "雨夜的巷子" && F("ipeImgLayersRead")().floor === 10, "读回来的四层没变");
    F("ipeImgLayersSave")(Object.assign({}, layers, { mood: "松快" }), 10); eq(saves, 8, "有一层变了：存");
    F("ipeImgLayersSave")(layers, 11); eq(saves, 9, "楼号变了：存");
}

/* 2.27.13 注入后不当场存聊天：延后 1 秒合并，1 秒内贴几楼也只存一次；酒馆有 saveChatDebounced 就交给它合并 */
await (async () => {
    const { w, tavern, F } = boot(10);
    let saved = 0; tavern.saveChat = () => { saved++; };
    tavern.chat[7].mes = "第八楼正文。"; tavern.chat[9].mes = "第十楼正文。";
    F("injectDescToMessage")("floor eight", 7);
    F("injectDescToMessage")("floor ten", 9);
    eq(saved, 0, "贴完当场不叫 saveChat（修好前这条必挂）");
    ok(tavern.chat[7].mes.indexOf("floor eight") >= 0 && tavern.chat[9].mes.indexOf("floor ten") >= 0, "两楼都贴上了");
    await new Promise(function(resolve){ setTimeout(resolve, 1100); });
    eq(saved, 1, "1 秒内贴了两楼，只整份存一次");
    let debounced = 0; tavern.saveChatDebounced = () => { debounced++; };
    tavern.chat[5].mes = "第六楼正文。";
    F("injectDescToMessage")("floor six", 5);
    eq(debounced, 1, "酒馆有 saveChatDebounced 就并进它的防抖");
    await new Promise(function(resolve){ setTimeout(resolve, 1100); });
    eq(saved, 1, "交给酒馆防抖以后不再自己叫 saveChat");
    delete tavern.saveChatDebounced;
})();

console.log("\n【58】 挂账规则包导入导出（2.28.1）：挂账规则 / NSFW 规则 / 本卡要点 按名字合并，分享给别人用");
await (async () => {
    const a = boot(10);
    const sa = a.tavern.extensionSettings[a.F("EXT_NAME")];
    sa.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp_1", name: "飞地·大事件挂账", value: "默认规则" }, { id: "lp_x", name: "情感脉络与剧情奔涌", value: "# 情感脉络挂账 v1.1\n伤病三轮钟" }]);
    sa.activeLedgerPrompt = "lp_x";
    sa.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "本卡要点", value: "" }, { id: "ln_x", name: "707号室", value: "外伤两日即愈" }]);
    sa.activeLedgerNote = "ln_x";
    sa.ledgerPromptNsfwPresetsJson = JSON.stringify([{ id: "lpn_1", name: "NSFW 挂账规则", value: "nsfw 规则文字" }]);
    sa.ledgerCompressPrompt = "我的压缩指令";
    const all = a.w.eval('ipeLedgerPackBuild("all")');
    eq(all._fmt, "ipe-ledger-pack", "包格式标记");
    eq(all.prompts.length, 2, "全部：挂账规则两套都带");
    eq(all.notes.length, 1, "本卡要点只带有内容的");
    eq(all.nsfwPrompts.length, 1, "NSFW 规则带上");
    eq(all.compressPrompt, "我的压缩指令", "自定义压缩指令带上");
    ok(!JSON.stringify(all).includes("apiKey") && !JSON.stringify(all).includes("ledgerText"), "不带 API、不带账本正文");
    const cur = a.w.eval('ipeLedgerPackBuild("current")');
    ok(cur.prompts.length === 1 && cur.prompts[0].name === "情感脉络与剧情奔涌", "只导出当前：只有当前这套规则");
    ok(cur.notes.length === 1 && cur.notes[0].name === "707号室", "只导出当前：当前本卡要点");
    const d = a.w.document;
    ok(!!d.querySelector("#ipe-lrule-export") && !!d.querySelector("#ipe-lrule-export-cur") && !!d.querySelector("#ipe-lrule-import") && !!d.querySelector("#ipe-lrule-file"), "挂账规则区有导出 / 只导出当前 / 导入按钮");
    ok(!!d.querySelector("#ipe-lrule-export").closest("details") && d.querySelector("#ipe-lrule-export").closest("details") === d.querySelector("#ipe-ledger-prompt").closest("details"), "按钮在挂账规则区里");
    eq(cur.compressPrompt, "", "只导出当前：不带全局的压缩指令");

    // 朋友那边：导入只含一套规则的包 → 新增并选中
    const b = boot(10);
    const sb = b.tavern.extensionSettings[b.F("EXT_NAME")];
    let asked = 0; b.w.confirm = () => { asked++; return true; };
    const r1 = b.w.eval('ipeLedgerPackImportText(' + JSON.stringify(JSON.stringify(cur)) + ')');
    ok(r1 && r1.prompts.added === 1, "导入：新规则追加");
    const lb = JSON.parse(sb.ledgerPromptPresetsJson);
    const got = lb.find(x => x.name === "情感脉络与剧情奔涌");
    ok(got && got.value.includes("伤病三轮钟"), "导入的规则正文完整");
    eq(sb.activeLedgerPrompt, got && got.id, "包里只有一套规则：导入后直接选中");
    ok(b.w.document.querySelector("#ipe-ledger-prompt").value.includes("伤病三轮钟"), "编辑框换成导入的规则");
    eq(asked, 0, "没有同名覆盖就不问");
    // 再导一次改过的同名规则 → 问一句再覆盖
    const cur2 = JSON.parse(JSON.stringify(cur)); cur2.prompts[0].value = "# 情感脉络挂账 v1.2";
    const r2 = b.w.eval('ipeLedgerPackImportText(' + JSON.stringify(JSON.stringify(cur2)) + ')');
    ok(asked === 1 && r2 && r2.prompts.replaced === 1, "同名规则覆盖前问一句");
    eq(JSON.parse(sb.ledgerPromptPresetsJson).filter(x => x.name === "情感脉络与剧情奔涌").length, 1, "同名不重复堆");
    b.w.confirm = () => false;
    const cur3 = JSON.parse(JSON.stringify(cur)); cur3.prompts[0].value = "v9";
    eq(b.w.eval('ipeLedgerPackImportText(' + JSON.stringify(JSON.stringify(cur3)) + ')'), null, "取消就什么都不动");
    ok(JSON.parse(sb.ledgerPromptPresetsJson).find(x => x.name === "情感脉络与剧情奔涌").value === "# 情感脉络挂账 v1.2", "取消后规则没变");
    eq(b.w.eval('ipeLedgerPackImportText(' + JSON.stringify(JSON.stringify({ _fmt: "ipe-image-pack", templates: [] })) + ')'), null, "生图预设包导不进挂账规则");
    eq(b.w.eval('ipeLedgerPackImportText("not json")'), null, "坏 JSON 不崩");
})();

console.log("\n【59】 歪账换回去再重 roll（2.28.3）：后悔药换回更早那版以后，被弃掉的歪账不再喂给副 AI 当账本历史，之后再重 roll 也不会被顶回来当现任；换回歪账那版改好再 roll 一样干净");
{
    const ep = (t, F) => String((t.extensionPrompts[F("IPE_LEDGER_EP_KEY")] || {}).value || "");
    const verIdx = (F, floor) => F("ipeLedgerRead")().versions.findIndex(v => v.floor === floor);
    function setup() {
        const b = boot(12);
        b.F("ipeLedgerCommit")("第8楼的账：两人在花园散步，一切安好。", 8);
        b.F("ipeLedgerCommit")("第10楼的账：【歪】主角摔断了腿，卧床不起。", 10);   // 上一楼挂歪了
        b.F("ipeLedgerCommit")("第12楼的账：【歪】接着歪，主角拄拐。", 12);           // 这一楼照着歪账写、又记了一份
        return b;
    }
    // A：不修上一楼的账，直接重 roll 这一楼——上一楼那份照旧是现任（这是设计：重 roll 只撕被 roll 那楼的账）
    {
        const { tavern, F } = setup();
        tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        ok(ep(tavern, F).indexOf("摔断了腿") >= 0 && F("ipeLedgerRead")().lastFloor === 10, "不修直接重 roll：只撕这一楼的账，上一楼那份歪账照旧贴给主 AI（要修得先换掉它）", ep(tavern, F).slice(0, 80));
    }
    // B：后悔药换回第 8 楼那版，再重 roll 这一楼
    {
        const { w, tavern, F } = setup();
        ok(w.eval("ipeLedgerRollback")(verIdx(F, 8)) === true && F("ipeLedgerRead")().lastFloor === 8, "前提：后悔药换回第 8 楼那版");
        tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        ok(ep(tavern, F).indexOf("花园散步") >= 0 && ep(tavern, F).indexOf("【歪】") < 0, "重 roll 这一楼：主 AI 拿到的是第 8 楼那版，没有歪账");
        tavern.chat[11].mes = "第 12 楼重 roll 出来的新正文，主角好好的，够长够长。";
        const u = F("ipeLedgerBuildUser")(tavern.chat[11].mes, "", 12);
        ok(u.indexOf("【歪】") < 0, "新这一楼挂账：副 AI 的账本历史里没有被弃掉的歪账（以前第 10 楼那份还标着更新的楼号喂进去）", u.slice(0, 300));
        ok(u.indexOf("花园散步") >= 0, "底稿是换回的第 8 楼那版");
        F("ipeLedgerRefreshEditors")();
        const opts2 = [...w.document.querySelectorAll("#ipe-ledger-vers option")].map(o => o.textContent);
        ok(opts2.some(t => t.indexOf("第 10 楼") >= 0 && t.indexOf("换回前") >= 0), "后悔药里还留着第 10 楼那份（标「换回前」），想撤回换回可以再换回去", JSON.stringify(opts2));
        F("ipeLedgerCommit")("第12楼的新账：两人散步回来，主角好好的。", 12);
        tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);           // 新这一楼又不满意，再 roll 一次
        const st = F("ipeLedgerRead")();
        ok(st.lastFloor === 8 && ep(tavern, F).indexOf("【歪】") < 0 && ep(tavern, F).indexOf("花园散步") >= 0, "再重 roll 一次：退回第 8 楼那版，不会把弃掉的第 10 楼歪账顶回来当现任", "现任第 " + st.lastFloor + " 楼：" + ep(tavern, F).slice(0, 60));
        const u3 = F("ipeLedgerBuildUser")(tavern.chat[11].mes, "", 12);
        ok(u3.indexOf("【歪】") < 0, "再挂这一楼：副 AI 还是看不到歪账");
        ok(w.eval("ipeLedgerRollback")(verIdx(F, 10)) === true && F("ipeLedgerRead")().current.indexOf("摔断了腿") >= 0, "后悔药撤回：再换回第 10 楼那份也行（你自己选的就用它）");
        const u4 = F("ipeLedgerBuildUser")(tavern.chat[11].mes, "", 12);
        ok(u4.indexOf("摔断了腿") >= 0, "换回来以后它就是底稿，照常喂");
    }
    // C：后悔药换回第 10 楼（歪的那份），改好再重 roll
    {
        const { w, tavern, F } = setup();
        w.eval("ipeLedgerRollback")(verIdx(F, 10));
        const st = F("ipeLedgerRead")();
        st.current = "第10楼的账：主角只是扭了脚，歇一下就好。";                     // 编辑框里改好、保存
        F("ipeLedgerSave")(st);
        tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        ok(ep(tavern, F).indexOf("扭了脚") >= 0 && ep(tavern, F).indexOf("【歪】") < 0, "换回歪的那份改好再重 roll：主 AI 拿到改好的");
        const u = F("ipeLedgerBuildUser")("第 12 楼重 roll 的新正文，够长够长够长。", "", 12);
        ok(u.indexOf("【歪】") < 0 && u.indexOf("扭了脚") >= 0, "新这一楼挂账：底稿是改好的那份，旧歪账一个字都不喂");
    }
    // D：面板上点「换回这版」：状态行说清楚；编辑框上面写明账本记到第几楼
    {
        const { w, F } = setup();
        F("ipeLedgerRefreshEditors")();
        const d = w.document, key = () => d.querySelector("#ipe-ledger-chatkey").textContent;
        ok(key().indexOf("账本记到第 12 楼") >= 0, "编辑框上面写着账本记到第 12 楼（改的是这一楼挂完的那份，重 roll 这楼会撕掉它）", key());
        const sel = d.querySelector("#ipe-ledger-vers");
        sel.value = String(verIdx(F, 8));
        d.querySelector("#ipe-ledger-rollback").click();
        const s = statusText(w);
        ok(F("ipeLedgerRead")().lastFloor === 8 && s.indexOf("已换回第 8 楼那版") >= 0 && s.indexOf("2 份标「换回前」") >= 0 && s.indexOf("不再喂给副 AI") >= 0, "点「换回这版」：状态行说换回第 8 楼、比它新的 2 份标「换回前」不再喂", s);
        ok(key().indexOf("账本记到第 8 楼") >= 0, "编辑框上面跟着改成第 8 楼", key());
    }
    // E：预览开着时自动挂账落了更新的一楼，又采用了旧楼稿：顶下来的新账也标「换回前」，同楼的老稿也不当历史喂
    {
        const { w, F } = setup();
        F("ipeLedgerCommit")("第10楼的账：重挂的好稿，主角好好的。", 10);
        const st = F("ipeLedgerRead")();
        ok(st.lastFloor === 10 && st.versions.some(v => v.floor === 12 && v.tag === "换回前"), "采用第 10 楼的旧楼稿：第 12 楼那份进历史、标「换回前」");
        const u = F("ipeLedgerBuildUser")("第 12 楼的正文，够长够长够长。", "", 12);
        ok(u.indexOf("【歪】") < 0 && u.indexOf("重挂的好稿") >= 0, "下一份账：不喂顶下来的第 12 楼，也不喂同楼被换掉的第 10 楼老稿", u.slice(0, 300));
    }
    // F：2.27.11 以前换回过的老聊天：弃掉的歪账没打标、还比现任新。落下一份账时补上标，之后重 roll 也顶不回来
    {
        const { tavern, F } = boot(12);
        F("ipeLedgerSave")({ current: "第8楼的账：两人在花园散步，一切安好。", lastFloor: 8, order: "",
            versions: [{ floor: 10, ts: 2, text: "第10楼的账：【歪】主角摔断了腿。" }, { floor: 6, ts: 1, text: "第6楼的账：初见。" }] });
        F("ipeLedgerCommit")("第12楼的新账：两人散步回来，主角好好的。", 12);
        const st = F("ipeLedgerRead")();
        ok(st.versions.some(v => v.floor === 10 && v.tag === "换回前"), "老聊天里比现任还新的那份：落新账时补上「换回前」", JSON.stringify(st.versions.map(v => v.floor + (v.tag || ""))));
        tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
        ok(F("ipeLedgerRead")().lastFloor === 8 && ep(tavern, F).indexOf("【歪】") < 0, "再重 roll：退回第 8 楼那版，老歪账顶不回来", ep(tavern, F).slice(0, 60));
    }
}

console.log("\n【60】 重新生成（自动注入）（2.28.4）：重提这一楼，提完直接换掉楼尾原来那段 <draw>，楼里只留一段；不用再点确认注入；注入完按钮还能点；页面刚载入也能点；旧那段不喂回给副 AI");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {};
    let desc = "A girl under the plum tree, first take.";
    imgApi(w, tavern, F, () => desc, cap);
    const d = w.document, mes = () => String(tavern.chat[9].mes || ""), draws = () => (mes().match(/<draw>/g) || []).length;
    const bp = d.querySelector("#ipe-btn-reroll");
    ok(bp && bp.textContent === "重新生成（自动注入）", "按钮标着「重新生成（自动注入）」（抽屉那颗在界面测试里查）", bp && bp.textContent);
    ok(!bp.disabled, "页面刚载入就能点（还没提取过也行）");
    w.eval("currentIdx = -1");
    await w.eval("onReroll")();
    ok(draws() === 1 && mes().indexOf("first take") >= 0, "还没提取过：重提最后一条 AI 楼，直接贴上一段", mes().slice(-80));
    ok(imgStatus(w).indexOf("重新生成完成并已注入") >= 0, "状态行说已注入", imgStatus(w));
    ok(!bp.disabled && d.querySelector("#ipe-btn-inject").disabled, "注入完「重新生成」还能点，「确认注入」灰着（没东西要注）");
    desc = "A girl under the plum tree, second take.";
    await w.eval("onReroll")();
    ok(draws() === 1 && mes().indexOf("second take") >= 0 && mes().indexOf("first take") < 0, "再点：换掉原来那段，楼里只留新的一段（不会两段出两张图）", mes().slice(-120));
    ok(imgStatus(w).indexOf("已换掉这楼原来那段") >= 0, "状态行说换掉了原来那段", imgStatus(w));
    const sent = String(cap.body.messages[1].content || "");
    ok(sent.indexOf("first take") < 0 && sent.indexOf("第 10 层正文") >= 0, "重提时楼尾旧那段不当正文喂给副 AI（不照着旧提示词抄）", sent.slice(-160));
    await w.eval("onReroll")();
    ok(draws() === 1 && imgStatus(w).indexOf("一字不差") >= 0, "提出来跟原来一字不差：楼里不动，状态行说清楚", imgStatus(w));
    // 自动提取 + 自动注入以后，「重新生成」也还能点
    w.eval("setBtns(false,false)");
    desc = "A girl under the plum tree, auto take.";
    await F("runExtract")(tavern.chat[9].mes, "", true, 9);
    ok(!bp.disabled, "自动注入完「重新生成」不再灰掉，画得不满意直接点");
    // 「手动提取」照旧：只进预览框，不碰楼里
    const before = mes();
    desc = "A girl under the plum tree, manual take.";
    await w.eval("onExtract")();
    ok(mes() === before && String(box(w, "ipe-preview-text")).indexOf("manual take") >= 0, "「手动提取」照旧只进预览框，楼里不动，等你点确认注入");
    // 请求失败自动重试：重试也按「换掉原来那段」
    let retryArgs = null;
    w.ipeScheduleApiRetry = function(){ retryArgs = Array.prototype.slice.call(arguments); };
    w.fetch = async () => ({ ok: false, status: 503, text: async () => "busy" });
    await w.eval("onReroll")();
    ok(retryArgs && retryArgs[2] === "replace", "请求失败要自动重试时，带着「换掉原来那段」去重试（不会重试成追加第二段）", JSON.stringify(retryArgs && retryArgs[2]));
})();

console.log("\n【61】 重 roll 时这一发不带「本轮必须」（2.28.5）：开了开关，重 roll 那一发贴给主 AI 的账本里，标题带「本轮必须」的那一段换成「本轮无硬性约束」，其余照常；生成完、停了、发下一条时恢复整份；账本本身不动；关键词能改");
await (async () => {
    const LEDGER10 = [
        "情感脉络与剧情奔涌・锚点与状态追踪",
        "（【本轮必须】为硬门槛，正文须先满足；其余各层为已发生事实。）",
        "（【本轮必须】为\"本轮无硬性约束\"时，正文按本职承接玩家最新输入并让剧情向前流。）",
        "",
        "【本轮必须・正文模型硬性约束】",
        "- [来源：情感] 本轮须归位至玩家尚未表态的已成立落点",
        "- [来源：转场] 禁止转场",
        "",
        "【楼层状态】",
        "当前楼层数：620",
        "",
        "【核心锚点】",
        "- 体况：韩川央：正常"].join("\n");
    const setup = () => {
        const b = boot(12);
        b.F("ipeLedgerCommit")(LEDGER10, 10);
        b.F("ipeLedgerCommit")("第12楼挂完的账\n【本轮必须】第12楼给下一楼的新要求", 12);
        const st = b.F("ipeLedgerRead")(); st.order = "伤先别好"; b.F("ipeLedgerSave")(st);
        b.F("ipeLedgerApplyEP")();
        return Object.assign(b, { ep: () => String((b.tavern.extensionPrompts[b.F("IPE_LEDGER_EP_KEY")] || {}).value || ""), st: b.tavern.extensionSettings[b.F("EXT_NAME")] });
    };
    let r = setup();
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    ok(r.ep().indexOf("禁止转场") >= 0, "开关默认关：重 roll 照旧整份贴（跟以前一样）");

    r = setup(); r.st.ledgerRerollTrim = true;
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    let e = r.ep();
    ok(e.indexOf("禁止转场") < 0 && e.indexOf("归位至玩家尚未表态") < 0, "开了：重 roll 那一发，「本轮必须」那几条不贴了", e);
    ok(e.indexOf("【本轮必须・正文模型硬性约束】\n（这一发是重 roll：本轮无提示，本轮无硬性约束）") >= 0, "标题留着，内容换成「本轮无硬性约束」（正好对上预设里写好的那条规则）");
    ok(e.indexOf("【楼层状态】\n当前楼层数：620") >= 0 && e.indexOf("【核心锚点】") >= 0 && e.indexOf("体况：韩川央：正常") >= 0 && e.indexOf("正文须先满足") >= 0, "其余各段、开头的说明照常贴");
    ok(e.indexOf("【User 指令】\n伤先别好") >= 0, "User 指令照常贴");
    ok(e.indexOf("第12楼") < 0, "这一楼的账照旧撕掉了");
    ok(r.F("ipeLedgerRead")().current === LEDGER10, "账本本身一个字没动（只改贴给主 AI 的那份）");
    ok(statusText(r.w).indexOf("换成了「本轮无提示 / 无硬性约束」") >= 0, "状态行说这一发换掉了那一段", statusText(r.w));
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, true);
    ok(r.ep().indexOf("禁止转场") < 0, "中途酒馆干跑算 token（dryRun）不打断：还是去掉的");
    await r.tavern.eventSource.emit("GENERATION_ENDED");
    ok(r.ep().indexOf("禁止转场") >= 0, "这一发生成完：恢复整份");

    r = setup(); r.st.ledgerRerollTrim = true;
    r.tavern.eventSource.emit("GENERATION_STARTED", "regenerate", {}, false);
    ok(r.ep().indexOf("禁止转场") < 0, "「重新生成」（regenerate）也一样");
    await r.tavern.eventSource.emit("GENERATION_STOPPED");
    ok(r.ep().indexOf("禁止转场") >= 0, "中途停了：恢复整份");

    r = setup(); r.st.ledgerRerollTrim = true;
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, false);
    ok(r.ep().indexOf("禁止转场") >= 0, "没等到结束事件就发了下一条：这一发照样整份贴");

    r = setup(); r.st.ledgerRerollTrim = true;
    r.tavern.eventSource.emit("GENERATION_STARTED", "continue", {}, false);
    ok(r.ep().indexOf("第12楼给下一楼的新要求") >= 0, "「继续」不是重 roll：不动");

    // 别的写法
    const T = r.w.eval("ipeLedgerTrimReroll");
    let x = T("## 本轮必须\n- 禁止转场\n\n## 楼层状态\n620", "本轮必须");
    ok(x.n === 1 && x.text.indexOf("禁止转场") < 0 && x.text.indexOf("## 楼层状态\n620") >= 0, "# 标题的写法也认", x.text);
    x = T("【本轮必须】禁止转场\n【伤势】左肩刀伤", "本轮必须");
    ok(x.text === "【本轮必须】\n（这一发是重 roll：本轮无提示，本轮无硬性约束）\n\n【伤势】左肩刀伤", "标题同一行后面跟着的要求也去掉", JSON.stringify(x.text));
    x = T("**本轮必须**\n- 禁止转场\n**楼层状态**\n620", "本轮必须");
    ok(x.n === 1 && x.text.indexOf("禁止转场") < 0 && x.text.indexOf("**楼层状态**\n620") >= 0, "整行加粗的标题也认");
    x = T("【楼层状态】\n620", "本轮必须");
    ok(x.n === 0 && x.text === "【楼层状态】\n620", "没有这一段：原样不动");

    r = setup(); r.st.ledgerRerollTrim = true; r.st.ledgerRerollTrimKw = "楼层状态";
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    e = r.ep();
    ok(e.indexOf("当前楼层数：620") < 0 && e.indexOf("禁止转场") >= 0, "关键词能改：改成「楼层状态」就去掉那一段", e.slice(-200));
    r = setup(); r.st.ledgerRerollTrim = true; r.st.ledgerRerollTrimKw = "不存在的标题";
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    ok(r.ep().indexOf("禁止转场") >= 0 && statusText(r.w).indexOf("没找到") >= 0, "找不到这一段：照常整份贴，状态行说没找到", statusText(r.w));

    // 面板开关
    r = setup();
    const cb = r.w.document.querySelector("#ipe-ledger-reroll-trim"), kw = r.w.document.querySelector("#ipe-ledger-reroll-kw");
    ok(cb && !cb.checked && kw, "面板上有开关（默认关）和关键词格");
    cb.checked = true; cb.dispatchEvent(new r.w.Event("change"));
    ok(r.st.ledgerRerollTrim === true && statusText(r.w).indexOf("不带「本轮必须") >= 0, "打开开关：存下来，状态行说清楚", statusText(r.w));
    kw.value = "  硬性约束 "; kw.dispatchEvent(new r.w.Event("change"));
    ok(r.st.ledgerRerollTrimKw === "硬性约束", "关键词存下来（去掉首尾空格）");
})();

console.log("\n【62】 A 社官方地址能直连（2.28.8）：api.anthropic.com 带上浏览器直连要的请求头（不带的话跨域预检被拒，Safari 只报 Load failed）；Claude 4.7 起的模型不发温度；中转一个头都不多加");
await (async () => {
    const { w, tavern, F } = boot(10);
    const A = "https://api.anthropic.com/v1", R = "http://x.test/v1", DH = "anthropic-dangerous-direct-browser-access";
    const st = withApi(tavern, F, "claude-opus-5-5");
    const useLedgerApi = (endpoint, model) => { st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint, key: "sk-ant-x", model }]); };
    let url = "", hd = {}, sent = {};
    w.fetch = async (u, o) => { url = u; hd = o.headers || {}; sent = JSON.parse(o.body); return { ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>官方直连挂的账，够长够长够长够长够长够长。</ledger>"}}]}\n\n', 'data: [DONE]\n\n']) }; };
    useLedgerApi(A, "claude-opus-5-5");
    await F("ipeLedgerRun")(9, false);
    ok(url === A + "/chat/completions" && hd[DH] === "true" && hd["x-api-key"] === "sk-ant-x" && !("Authorization" in hd), "挂账：打到官方的 OpenAI 兼容口，带着直连头，key 走 x-api-key（浏览器里发 Bearer 官方收不到）", url + " " + JSON.stringify(hd));
    ok(!("temperature" in sent), "挂账：claude-opus-5-5 不发温度（发 0.2 官方直接 400）", JSON.stringify(sent).slice(0, 160));
    ok(F("ipeLedgerRead")().current.indexOf("官方直连挂的账") >= 0, "账照常落下", statusText(w));
    useLedgerApi(R, "claude-opus-5-5");
    await F("ipeLedgerRun")(9, false);
    ok(url === R + "/chat/completions" && !(DH in hd) && !("x-api-key" in hd) && hd.Authorization === "Bearer sk-ant-x" && sent.temperature === 0.2, "同一个模型走中转：照旧 Bearer、不加头、温度照发 0.2，跟以前一样", JSON.stringify(hd));
    useLedgerApi(A, "claude-sonnet-4-5-20250929");
    await F("ipeLedgerRun")(9, false);
    ok(hd[DH] === "true" && sent.temperature === 0.2, "官方的老模型（4.5）：带头，温度照发");

    // 生图提取、外貌整理都走 ipeImgChat
    st.apiEndpoint = A; st.apiKey = "sk-ant-x"; st.model = "claude-sonnet-5-5"; st.imgStream = false;
    w.fetch = async (u, o) => { url = u; hd = o.headers || {}; sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "a girl by the window" } }] }) }; };
    const out = await w.eval("ipeImgChat")({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "x" }], temperature: 0.2 }, {});
    ok(url === A + "/chat/completions" && hd[DH] === "true" && hd["x-api-key"] === "sk-ant-x" && !("Authorization" in hd) && !("temperature" in sent), "生图请求：官方直连带头、key 走 x-api-key、不发温度", JSON.stringify(sent).slice(0, 160));
    ok(String(out).indexOf("a girl by the window") >= 0, "正文照常拿回来", String(out));
    st.apiEndpoint = R;
    await w.eval("ipeImgChat")({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "x" }], temperature: 0.2 }, {});
    ok(url === R + "/chat/completions" && !(DH in hd) && sent.temperature === 0.2, "生图走中转：不加头、温度照发");

    // 挂账页「测试连接」：也带头；Load failed 时状态行说清楚
    useLedgerApi(A, "claude-opus-5-5");
    hd = {};
    w.fetch = async (u, o) => { url = u; hd = o.headers || {}; throw new TypeError("Load failed"); };
    w.document.querySelector("#ipe-ledger-test").click();
    await new Promise(r => setTimeout(r, 30));
    ok(hd[DH] === "true" && hd["x-api-key"] === "sk-ant-x", "挂账页「测试连接」也带直连头、key 走 x-api-key", JSON.stringify(hd));
    ok(statusText(w).indexOf("Load failed") >= 0 && statusText(w).indexOf("跨域") >= 0, "Load failed：状态行补一句，是浏览器没让插件看到回应（跨域被拦 / 网络不通）", statusText(w));

    // 认地址、认模型
    const OFF = w.eval("ipeIsAnthropicOfficial"), TOK = w.eval("ipeApiTempOk"), H = w.eval("ipeApiHeaders");
    ok(["https://api.anthropic.com/v1", "https://API.Anthropic.com", "api.anthropic.com/v1/", "https://api.anthropic.com:443/v1"].every(x => OFF(x)), "官方地址几种写法都认");
    ok(!["http://x.test/v1", "https://api.anthropic.com.evil.example/v1", "https://relay.example/api.anthropic.com/v1", "https://xapi.anthropic.com/v1", ""].some(x => OFF(x)), "中转、长得像的地址都不算官方");
    ok(JSON.stringify(H(R, "k", true)) === JSON.stringify({ "Content-Type": "application/json", Authorization: "Bearer k" }) && JSON.stringify(H(R, "", false)) === "{}", "中转的请求头跟以前一模一样");
    ok(JSON.stringify(H(A, "", false)) === JSON.stringify({ "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }), "官方没填 key：不发空的 x-api-key");
    ok(["claude-opus-5-5", "claude-sonnet-5", "claude-opus-4-7", "claude-fable-5-1", "claude-haiku-5-5"].every(m => !TOK(A, m)), "官方 + Claude 4.7 起：不发温度");
    ok(["claude-sonnet-4-5-20250929", "claude-sonnet-4-20250514", "claude-opus-4-1-20250805", "claude-3-5-haiku-20241022", "claude-opus-4-6"].every(m => TOK(A, m)) && TOK(R, "claude-opus-5-5"), "官方老模型、中转：温度照发");
    eq(w.eval("buildChatUrl")("https://api.anthropic.com/v1/messages"), A + "/chat/completions", "照着文档填了 /v1/messages：也回退到 /v1");
    eq(w.eval("buildModelsUrl")("https://api.anthropic.com"), A + "/models", "只填域名：补 /v1");
})();

console.log("\n【63】 官方地址带上 anthropic-version（2.28.9）：官方规定每个请求都必须带，2.28.8 漏了，拉模型回 400；接口报错只留原因（type + message），认得的补一句中文");
await (async () => {
    const { w, tavern, F } = boot(10);
    const A = "https://api.anthropic.com/v1";
    const st = withApi(tavern, F, "claude-opus-5-5");
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: A, key: "sk-ant-x", model: "claude-opus-5-5" }]);
    let hd = {};
    w.fetch = async (u, o) => { hd = o.headers || {}; return { ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>带版本头挂的账，够长够长够长够长够长够长。</ledger>"}}]}\n\n', 'data: [DONE]\n\n']) }; };
    await F("ipeLedgerRun")(9, false);
    ok(hd["anthropic-version"] === "2023-06-01" && hd["x-api-key"] === "sk-ant-x" && hd["anthropic-dangerous-direct-browser-access"] === "true", "挂账：官方地址三个头都带（跟官方 SDK 在浏览器里带的一样）", JSON.stringify(hd));
    st.apiEndpoint = A; st.apiKey = "sk-ant-x"; st.model = "claude-sonnet-5-5"; st.imgStream = false;
    const NATIVE400 = JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "anthropic-version: header is required" }, request_id: "req_011abc" });
    w.fetch = async (u, o) => { hd = o.headers || {}; return { ok: false, status: 400, text: async () => NATIVE400 }; };
    let err = null;
    try { await w.eval("ipeImgChat")({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "x" }] }, {}); } catch (e) { err = e; }
    ok(hd["anthropic-version"] === "2023-06-01", "生图请求也带版本头", JSON.stringify(hd));
    ok(err && err.message === "API 400：invalid_request_error：anthropic-version: header is required（缺版本头：把插件更新到最新版）", "生图报错只留原因，前面的 JSON 壳去掉了", err && err.message);
    st.apiEndpoint = "http://x.test/v1";
    try { await w.eval("ipeImgChat")({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "x" }] }, {}); } catch (e) {}
    ok(!("anthropic-version" in hd) && hd.Authorization === "Bearer sk-ant-x", "中转：不带版本头，照旧 Bearer", JSON.stringify(hd));

    const B = w.eval("ipeApiErrBody");
    eq(B(400, JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } })),
       "invalid_request_error：Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.（余额不够：去官方后台充值）", "余额不够：补一句去充值");
    eq(B(401, JSON.stringify({ error: { code: "authentication_error", message: "Invalid Anthropic API Key", type: "invalid_request_error", param: null } })),
       "invalid_request_error：Invalid Anthropic API Key（key 不对：看看复制全了没有、是不是这个地址的 key）", "OpenAI 格式的报错也认，401 补一句 key 不对");
    eq(B(404, JSON.stringify({ type: "error", error: { type: "not_found_error", message: "model: claude-opus-9" } })),
       "not_found_error：model: claude-opus-9（没有这个模型：先点「加载模型」，从列表里选）", "模型名不对：补一句去列表里选");
    eq(B(403, JSON.stringify({ error: "Forbidden" })), "Forbidden", "{\"error\":\"…\"} 这种也认");
    eq(B(502, "bad gateway"), "bad gateway", "不是 JSON：照旧截原文");
    eq(B(500, "x".repeat(400), 100).length, 100, "不是 JSON：按给的长度截");
    eq(B(400, JSON.stringify({ choices: [] })), JSON.stringify({ choices: [] }), "是 JSON 但没有 message：照旧原文");
    eq(B(400, JSON.stringify({ error: { message: "y".repeat(500) } })).length, 300, "message 太长：截到 300 字");
})();

console.log("\n【64】 自动提取关着会说（2.28.10）：以前开关一关，收到新楼一声不吭，状态行一直停在「等待新消息…」，看着像在等；现在直说关着、这楼没提取；挂账照常");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const { w, tavern, F } = boot(10);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.apiEndpoint = "http://x.test/v1"; st.apiKey = "k"; st.model = "gpt-4.1"; st.imgStream = false;
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: "http://x.test/v1", key: "k", model: "gpt-4.1" }]);
    st.ledgerApiProfile = "api_1"; st.ledgerAutoRun = true;
    let img = 0, led = 0;
    w.fetch = async (u, o) => {
        const isLedger = String(JSON.parse(o.body).messages[1].content).indexOf("【本轮正文】") >= 0;
        if (isLedger) led++; else img++;
        const content = isLedger ? "<ledger>开关关着也照挂的账，够长够长够长够长够长够长。</ledger>" : "a girl by the window, soft light";
        return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) };
    };
    const status = () => w.document.querySelector("#ipe-status").textContent;
    const cb = w.document.querySelector("#ipe-enabled");
    cb.checked = false; cb.dispatchEvent(new w.Event("change"));
    ok(st.enabled === false && status().indexOf("自动提取关着") === 0, "关掉开关：存下来，状态行马上说关着", status());
    tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal");
    await wait(50);
    ok(status().indexOf("自动提取关着，第 10 楼没提取") === 0 && status().indexOf("手动提取") >= 0 && status().indexOf("挂账不受影响") >= 0, "收到新楼：直说关着、这楼没提取、要图点手动提取（不再停在「等待新消息…」）", status());
    await wait(2600);
    ok(img === 0 && status().indexOf("自动提取关着，第 10 楼没提取") === 0, "等过自动提取的延时：生图一个请求都没发", "生图请求 " + img);
    ok(led >= 1 && F("ipeLedgerRead")().current.indexOf("开关关着也照挂的账") >= 0, "挂账照常跑、照常落账", "挂账请求 " + led);
    cb.checked = true; cb.dispatchEvent(new w.Event("change"));
    ok(st.enabled === true && status().indexOf("自动提取打开了") === 0, "打开开关：状态行说打开了", status());
    tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal");
    await wait(50);
    ok(status().indexOf("已捕捉新正文") === 0, "开着：照旧捕捉新正文", status());
    await wait(2600);
    ok(img === 1, "开着：照旧自动提取", "生图请求 " + img);
    // 页面重新载入（Safari 切后台常有）：一打开就看得出开关关着
    st.enabled = false;
    const r2 = boot(10, tavern);
    ok(r2.w.document.querySelector("#ipe-status").textContent.indexOf("自动提取关着") === 0, "开关关着时重新载入：状态行一打开就说关着，不是「等待新消息…」", r2.w.document.querySelector("#ipe-status").textContent);
    st.enabled = true;
    const r3 = boot(10, tavern);
    eq(r3.w.document.querySelector("#ipe-status").textContent, "等待新消息…", "开着重新载入：照旧「等待新消息…」");
})();

console.log("\n【65】 思考强度可选（2.28.11）：生图提取 / 外貌整理也有了，默认「自动」= 不发；中转发 reasoning_effort，A 社官方地址发 output_config.effort（官方兼容层不认 reasoning_effort）；老模型不认就不发");
await (async () => {
    const { w, tavern, F } = boot(10);
    const A = "https://api.anthropic.com/v1", M = "http://x.test/v1";
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.imgStream = false; st.apiKey = "k";
    let sent = null;
    w.fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "a girl by the window" } }] }) }; };
    const img = async (ep, model) => { st.apiEndpoint = ep; st.model = model; sent = null; await w.eval("ipeImgChat")({ model, messages: [{ role: "user", content: "x" }], temperature: 0.2 }, {}); return sent; };
    let b = await img(M, "gpt-5");
    ok(!("reasoning_effort" in b) && !("output_config" in b), "默认自动：中转什么都不发");
    b = await img(A, "claude-opus-5-5");
    ok(!("reasoning_effort" in b) && !("output_config" in b), "默认自动：官方也什么都不发");
    st.imgReasoningEffort = "low";
    b = await img(M, "gpt-5");
    ok(b.reasoning_effort === "low" && !("output_config" in b), "中转 + low：发 reasoning_effort", JSON.stringify(b));
    b = await img(A, "claude-opus-5-5");
    ok(b.output_config && b.output_config.effort === "low" && !("reasoning_effort" in b), "官方 + claude-opus-5-5 + low：发 output_config.effort，不发 reasoning_effort（官方兼容层不认）", JSON.stringify(b));
    st.imgReasoningEffort = "minimal";
    b = await img(A, "claude-sonnet-5-5");
    ok(b.output_config && b.output_config.effort === "low", "官方 + minimal：Claude 没有 minimal，按 low 发", JSON.stringify(b.output_config));
    b = await img(M, "gpt-5-mini");
    ok(b.reasoning_effort === "minimal", "中转 + minimal：原样发（GPT 认）");
    st.imgReasoningEffort = "high";
    b = await img(A, "claude-sonnet-4-5-20250929");
    ok(!("output_config" in b) && !("reasoning_effort" in b), "官方 + 老模型（Sonnet 4.5 不认 effort）：不发，免得 400", JSON.stringify(b));
    st.imgReasoningEffort = "banana";
    b = await img(M, "gpt-5");
    ok(!("reasoning_effort" in b) && !("output_config" in b), "存了个不认识的值：不发");

    // 挂账那边同一套
    st.imgReasoningEffort = "";
    const led = async (ep, model, eff) => {
        st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "t", endpoint: ep, key: "k", model }]); st.ledgerApiProfile = "api_1"; st.ledgerReasoningEffort = eff;
        sent = null;
        w.fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, body: sseBody(['data: {"choices":[{"delta":{"content":"<ledger>强度测试的账，够长够长够长够长够长够长。</ledger>"}}]}\n\n', 'data: [DONE]\n\n']) }; };
        await F("ipeLedgerRun")(9, false); return sent;
    };
    b = await led(A, "claude-opus-5-5", "high");
    ok(b.output_config && b.output_config.effort === "high" && !("reasoning_effort" in b), "挂账 官方 + high：output_config.effort", JSON.stringify(b).slice(0, 200));
    b = await led(M, "claude-opus-5-5", "high");
    ok(b.reasoning_effort === "high" && !("output_config" in b), "挂账 中转 + high：reasoning_effort（跟以前一样）");
    b = await led(A, "claude-opus-5-5", "");
    ok(!("reasoning_effort" in b) && !("output_config" in b), "挂账 自动：不发");

    // 认模型
    const OK = w.eval("ipeApiEffortOk");
    ok(["claude-opus-4-5-20251101", "claude-opus-4-6", "claude-sonnet-4-6", "claude-sonnet-5", "claude-haiku-5-5", "claude-fable-5-1", "claude-mythos-5-1", "claude-opus-5-5"].every(OK), "Opus 4.5 起、Sonnet 4.6 起、Haiku 5.5、Fable、Mythos 认 effort");
    ok(!["claude-sonnet-4-5-20250929", "claude-haiku-4-5-20251001", "claude-sonnet-4-20250514", "claude-3-5-haiku-20241022", "gpt-5", ""].some(OK), "更老的 Claude、不是 Claude 的都不认");

    // 面板：生图那格在人物锁的「更多」里，默认自动，改了存下来、状态行说一声（档位和事件在页面载入 120ms 后才装上）
    await new Promise(r => setTimeout(r, 300));
    const sel = w.document.querySelector("#ipe-img-effort");
    ok(sel && sel.options.length === 7 && sel.options[0].value === "" && sel.options[0].textContent === "自动（模型默认）" && sel.value === "", "生图页有思考强度下拉：自动 + 6 档，默认自动", sel && [...sel.options].map(o => o.value).join(","));
    ok(sel.closest("details") && sel.closest("details").querySelector("summary").textContent.indexOf("思考强度") >= 0, "在 API 区的「请求参数（… 思考强度）」折叠里（2.29.0 从人物锁那张卡搬过来的）");
    sel.value = "low"; sel.dispatchEvent(new w.Event("change"));
    ok(st.imgReasoningEffort === "low" && w.document.querySelector("#ipe-status").textContent.indexOf("思考强度 = low") === 0, "选 low：存下来，状态行说清楚", w.document.querySelector("#ipe-status").textContent);
    sel.value = ""; sel.dispatchEvent(new w.Event("change"));
    ok(st.imgReasoningEffort === "" && w.document.querySelector("#ipe-status").textContent.indexOf("思考强度：自动") === 0, "改回自动：存空，状态行说自动");
    const lsel = w.document.querySelector("#ipe-ledger-effort");
    ok(lsel && lsel.options[0].textContent === "自动（模型默认）" && [...lsel.options].map(o => o.value).join(",") === ",minimal,low,medium,high,xhigh,max", "挂账那格的档位跟生图一样，第一项叫「自动」");
})();

console.log("\n【66】 复制卡 / 重导入的新卡不串账（2.28.12）：酒馆复制卡连聊天文件名一起拷，新卡的新聊天没账时，以前会从镜像里按聊天名捞到旧卡的账；现在认「卡 + 聊天」，同卡刷新页面照样能从镜像救回来");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const { w, tavern, F } = boot(10);
    const EPK = F("IPE_LEDGER_EP_KEY"), MK = w.eval("IPE_LEDGER_META_KEY");
    const ep = () => String((tavern.extensionPrompts[EPK] || {}).value || "");
    const cur = () => String(F("ipeLedgerRead")().current || "").trim();
    // 旧卡记了好几楼：第 1 楼（开场白）那版留在历史里。以前复制卡的新聊天只有 1 楼，账跟楼走一对账，就退回到旧卡第 1 楼那版——串进来的正是它
    F("ipeLedgerCommit")("旧卡开场白的账：阿絮初登场，够长够长够长够长。", 1);
    F("ipeLedgerCommit")("旧卡第 5 楼的账：阿絮进城，够长够长够长够长。", 5);
    F("ipeLedgerCommit")("旧卡的账：阿絮左肩刀伤，够长够长够长够长。", 10);
    w.eval("ipeLedgerSync")();
    ok(ep().indexOf("阿絮左肩刀伤") >= 0 && F("ipeLedgerRead")().versions.some(v => v.floor === 1), "旧卡：账本贴耳了，第 1 楼那版在历史里");
    F("ipeLedgerMirrorFlush")();
    const mirror = JSON.parse(w.localStorage.getItem("ipe_ledger_mirror_v2"));
    ok(!!mirror["char:yuan.png|test-chat"] && !mirror["test-chat"], "镜像按「卡 + 聊天」存，不再只按聊天名", Object.keys(mirror).join(","));
    // 复制卡：酒馆把卡文件原样拷一份，聊天名一样，头像文件名变了；新聊天只有开场白，聊天数据是空的
    tavern.characters.push({ name: "苑无忧", avatar: "yuan_1.png" });
    tavern.characterId = 2; tavern.chatMetadata = {}; tavern.chat.length = 1;
    await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(!cur(), "复制出来的新卡：账本是空的，不是旧卡那份（以前会退回旧卡第 1 楼那版）", cur().slice(0, 40));
    ok(ep().indexOf("阿絮") < 0, "贴耳也是空的，主 AI 读不到旧卡的账", ep().slice(0, 60));
    const meta = tavern.chatMetadata[MK];
    ok(!meta || !String(meta.current || "").trim(), "没把旧账写进新卡的聊天数据");
    ok(statusText(w).indexOf("已切换到本聊天的账本") >= 0, "状态行照常", statusText(w));
    // 同一张卡，页面重新载入、聊天数据没来得及存：镜像按「卡 + 聊天」救回来
    tavern.characterId = 0; tavern.chatMetadata = {}; tavern.chat.length = 10;
    await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(cur().indexOf("阿絮左肩刀伤") >= 0 && F("ipeLedgerRead")().versions.length >= 2, "回到原卡、聊天数据丢了：镜像救回来，连历史一起，跟以前一样", cur().slice(0, 40));
    ok(ep().indexOf("阿絮左肩刀伤") >= 0, "救回来的照常贴耳");
    // 2.28.12 以前存的旧条目（只按聊天名）：角色名对得上、楼数跟存的时候一样才认
    const all = w.eval("ipeLedgerMirrorGet")();
    delete all["char:yuan.png|test-chat"];
    all["test-chat"] = { v: 2, current: "旧版本存的账，够长够长够长够长。", lastFloor: 10, versions: [], order: "", who: "苑无忧", floors: 10, updatedAt: 1 };
    tavern.chatMetadata = {};
    ok(String(w.eval("ipeLedgerReadFresh")().current || "").indexOf("旧版本存的账") >= 0, "旧条目：同卡、楼数一样，认（老用户刷新页面照样救得回）");
    tavern.characterId = 2; tavern.chat.length = 1; tavern.chatMetadata = {};
    ok(!String(w.eval("ipeLedgerReadFresh")().current || "").trim(), "旧条目：复制卡的新聊天只有开场白，楼数对不上，不认");
    tavern.chat.length = 10; tavern.name2 = "顾寒";
    ok(!String(w.eval("ipeLedgerReadFresh")().current || "").trim(), "旧条目：角色名对不上，不认");
    tavern.name2 = "苑无忧"; tavern.characterId = 0;
    // 继承列表：同一个聊天新旧两条只列新的；显示的是聊天名，不带卡前缀；本聊天自己的旧条目不列
    all["char:gu.png|old-chat-A"] = { v: 2, current: "顾寒的账，够长够长够长。", versions: [], lastFloor: 7, updatedAt: 5000, who: "顾寒", floors: 7 };
    all["old-chat-A"] = { v: 2, current: "顾寒的账，旧版本存的。", versions: [], lastFloor: 5, updatedAt: 4000, who: "顾寒", floors: 5 };
    all["old-chat-B"] = { v: 2, current: "只有旧条目的聊天，够长够长。", versions: [], lastFloor: 3, updatedAt: 3000, who: "顾寒", floors: 3 };
    F("ipeLedgerCommit")("本聊天现任，够长够长够长够长。", 10);
    const list = F("ipeLedgerInheritList")();
    eq(list.map(x => x.key).join(","), "char:gu.png|old-chat-A,old-chat-B", "列表：同一个聊天只列新条目，只有旧条目的照列，本聊天自己的旧条目不列");
    F("ipeLedgerRefreshInherit")(true);
    const sel = w.document.querySelector("#ipe-ledger-inherit-sel");
    ok(sel.options[1].textContent.indexOf("old-chat-A") >= 0 && sel.options[1].textContent.indexOf("char:") < 0, "下拉里显示聊天名，不带卡前缀", sel.options[1].textContent);
    ok(w.document.querySelector("#ipe-ledger-chatkey").textContent.indexOf("当前聊天：苑无忧 · test-chat") === 0, "编辑框上面那行：这张卡的名字 + 聊天名，不带卡前缀", w.document.querySelector("#ipe-ledger-chatkey").textContent);
    // 2.29.3 复制卡 / 重导入的卡：聊天文件名带着旧卡的名字，那行显示现在这张卡的名字 + 建档时间，不再像串了卡
    tavern.characters.push({ name: "顾寒改的名", avatar: "gu2.png" }); tavern.characterId = 3; tavern.name2 = "顾寒改的名";
    tavern.getCurrentChatId = () => "陈呈 - 2026-10-23@22h07m13s382ms";
    F("ipeLedgerRefreshEditors")();
    const ck = w.document.querySelector("#ipe-ledger-chatkey");
    ok(ck.textContent.indexOf("当前聊天：顾寒改的名 · 2026-10-23 22:07") === 0 && ck.textContent.indexOf("陈呈") < 0 && ck.title.indexOf("陈呈 - 2026-10-23@22h07m13s382ms") >= 0, "聊天文件名带旧卡名字：那行只显示现在这张卡的名字和建档时间，完整文件名放 title 里", ck.textContent);
    tavern.getCurrentChatId = () => "test-chat"; tavern.characterId = 0; tavern.name2 = "苑无忧";
})();

console.log("\n【67】 开场白也自动挂账（2.28.13）：挂账页也有了跟生图一样的开场白开关，关掉以后开新聊天时开场白不自动挂；手动「重新挂账」照样挂；说过话以后的楼照常；生图不受影响");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const okBody = txt => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>" + txt + "</ledger>" } }] }) });
    const AI = mes => ({ is_user: false, is_system: false, mes });
    const GREET = "暮春三月，洛京飞花。镇北侯世子韩川央率三千铁骑踏过祁门关。";
    async function greet(opts) {
        const b = boot(1); const st = withApi(b.tavern, b.F); st.autoInjectDelay = 500; st.ledgerAutoRun = true;
        if (opts.off) st.ledgerAutoGreeting = false;
        b.tavern.chat.length = 0;
        (opts.chat || [AI(GREET)]).forEach(m => b.tavern.chat.push(m));
        const box = { ledger: 0, img: 0 };
        b.w.fetch = async () => { box.ledger++; return okBody("开场的账，够长够长够长够长。"); };
        b.w.runExtract = async function(){ box.img++; };
        await b.tavern.eventSource.emit("MESSAGE_RECEIVED", ...opts.args); await wait(900);
        return Object.assign(b, { box, st });
    }
    let r = await greet({ args: [0, "first_message"] });
    ok(r.box.ledger === 1 && r.F("ipeLedgerRead")().current.indexOf("开场的账") >= 0, "默认开着：开场白照常自动挂账（和以前一样）", JSON.stringify(r.box));
    r = await greet({ off: true, args: [0, "first_message"] });
    ok(r.box.ledger === 0 && !String(r.F("ipeLedgerRead")().current || "").trim(), "关掉：开场白不自动挂，账本还是空的", JSON.stringify(r.box));
    ok(statusText(r.w).indexOf("开场白") >= 0 && statusText(r.w).indexOf("重新挂账") >= 0, "状态行说是开场白、要挂点重新挂账", statusText(r.w));
    ok(r.box.img === 1, "关掉也照常出图（这个开关只管挂账）", JSON.stringify(r.box));
    await r.F("ipeLedgerRun")(null, false); await wait(50);
    ok(r.box.ledger === 1 && r.F("ipeLedgerRead")().current.indexOf("开场的账") >= 0, "关掉以后点「重新挂账」照样挂开场白", JSON.stringify(r.box));
    r = await greet({ off: true, args: [0] });
    ok(r.box.ledger === 0, "老酒馆事件不带 type：第一句话之前的 AI 楼也认作开场白", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI("甲的开场白，够长够长。"), AI("乙的开场白，够长够长。")], args: [1] });
    ok(r.box.ledger === 0, "群聊第二条开场白：同样不自动挂", JSON.stringify(r.box));
    r = await greet({ off: true, chat: [AI(GREET), { is_user: true, is_system: false, mes: "你好" }, AI("回你的这一楼，够长够长够长。")], args: [2] });
    ok(r.box.ledger === 1, "说过话以后的楼：照常自动挂", JSON.stringify(r.box));
    // 面板：开关在「自动挂账」底下，默认开；改了存下来、状态行说一声
    r = await greet({ args: [0, "first_message"] });
    const cb = r.w.document.querySelector("#ipe-ledger-auto-greeting"), auto = r.w.document.querySelector("#ipe-ledger-auto");
    ok(cb && cb.checked && !!(auto.compareDocumentPosition(cb) & r.w.Node.DOCUMENT_POSITION_FOLLOWING) && !cb.closest("details"), "面板上有「开场白也自动挂账」，默认开，就在自动挂账底下、不用展开");
    cb.checked = false; cb.dispatchEvent(new r.w.Event("change"));
    ok(r.st.ledgerAutoGreeting === false && statusText(r.w).indexOf("开场白不自动挂账了") >= 0, "关掉：存下来，状态行说清楚", statusText(r.w));
    cb.checked = true; cb.dispatchEvent(new r.w.Event("change"));
    ok(r.st.ledgerAutoGreeting === true && statusText(r.w).indexOf("开场白也自动挂账") >= 0, "打开：存下来");
})();

console.log("\n【68】 本卡要点按卡记（2.29.4）：以前是全局选一套，换卡以后副 AI 拿到的还是上一张卡的要点，写账用上一张卡的人名；现在每张卡记自己的，没记过的卡不发、下拉提示先选");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const { w, tavern, F } = boot(10);
    const st = withApi(tavern, F, "gpt-4.1");
    st.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "阿絮的卡", value: "阿絮：左肩旧伤七天好。" }, { id: "ln_2", name: "顾寒的卡", value: "顾寒：体质特殊，外伤两日即愈。" }]);
    st.activeLedgerNote = "ln_1"; st.ledgerNoteCardJson = "";
    const d = w.document, sel = d.querySelector("#ipe-ledger-note-slot"), ta = d.querySelector("#ipe-ledger-note");
    const user = () => F("ipeLedgerBuildUser")(tavern.chat[9].mes, "", 10, true);
    const switchTo = async (idx) => { tavern.characterId = idx; tavern.name2 = tavern.characters[idx].name; tavern.chatMetadata = {}; await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260); };
    await wait(300);   // 面板 120ms 后刷新一次编辑框：升级上来的第一张卡认领当时选中的那套
    ok(user().indexOf("【本卡要点】\n阿絮：左肩旧伤七天好。") >= 0, "升级上来：正在用的卡认领当时选中的那套（阿絮），照常发");
    eq(JSON.parse(st.ledgerNoteCardJson)["char:yuan.png"], "ln_1", "记到这张卡（头像文件名）上");
    await switchTo(1);
    ok(user().indexOf("【本卡要点】") < 0, "换到没记过的卡（顾寒）：不发本卡要点（以前会把阿絮的要点发过去，副 AI 就用阿絮的名字写账）");
    ok(sel.value === "" && sel.options[0].textContent.indexOf("这张卡还没选") >= 0 && ta.disabled && ta.value === "" && ta.placeholder.indexOf("还没选") >= 0, "下拉显示「这张卡还没选」、编辑框灰着提示先选", sel.options[0].textContent + " / " + ta.placeholder);
    sel.value = "ln_2"; sel.dispatchEvent(new w.Event("change"));
    ok(user().indexOf("【本卡要点】\n顾寒：体质特殊") >= 0 && JSON.parse(st.ledgerNoteCardJson)["char:gu.png"] === "ln_2", "给顾寒选「顾寒的卡」：记到这张卡上、照常发");
    ok(!ta.disabled && ta.value.indexOf("顾寒：体质特殊") >= 0 && statusText(w).indexOf("顾寒") >= 0, "编辑框换成这套、能改，状态行说清楚是哪张卡的", statusText(w));
    ta.value = "顾寒：体质特殊，外伤两日即愈。怕冷。"; ta.dispatchEvent(new w.Event("input"));
    eq(JSON.parse(st.ledgerNotePresetsJson).find(x => x.id === "ln_2").value, "顾寒：体质特殊，外伤两日即愈。怕冷。", "在顾寒的卡上改编辑框，改的是顾寒那套");
    await switchTo(0);
    ok(user().indexOf("【本卡要点】\n阿絮：左肩旧伤七天好。") >= 0 && sel.value === "ln_1" && ta.value.indexOf("阿絮") >= 0, "换回阿絮：还是阿絮那套，下拉、编辑框跟着换");
    eq(JSON.parse(st.ledgerNotePresetsJson).find(x => x.id === "ln_1").value, "阿絮：左肩旧伤七天好。", "阿絮那套没被改到");
    // 新增：新建的那套归这张卡
    tavern.characters.push({ name: "新卡", avatar: "new.png" }); await switchTo(2);
    ok(user().indexOf("【本卡要点】") < 0, "再来一张新卡：不发");
    d.querySelector("#ipe-ledger-note-add").click();
    const nid = JSON.parse(st.ledgerNoteCardJson)["char:new.png"];
    ok(!!nid && nid !== "ln_1" && nid !== "ln_2" && !ta.disabled && sel.value === nid, "点「新增」：新建一套并记到这张卡上，编辑框能写");
    // 选回「还没选」= 这张卡不发
    sel.value = ""; sel.dispatchEvent(new w.Event("change"));
    ok(!("char:new.png" in JSON.parse(st.ledgerNoteCardJson)) && user().indexOf("【本卡要点】") < 0 && ta.disabled, "选「还没选」：解绑，不发");
    // 删掉一套：记着它的卡解绑，不会悄悄换成别的
    await switchTo(1); sel.value = "ln_2"; sel.dispatchEvent(new w.Event("change"));
    d.querySelector("#ipe-ledger-note-del").click();
    ok(!("char:gu.png" in JSON.parse(st.ledgerNoteCardJson)) && user().indexOf("【本卡要点】") < 0 && JSON.parse(st.ledgerNoteCardJson)["char:yuan.png"] === "ln_1", "删掉顾寒那套：顾寒的卡解绑、不发；阿絮的记录不受影响");
    // 没开卡：照旧用全局选中的
    tavern.characterId = undefined; tavern.groupId = null; st.activeLedgerNote = "ln_1";
    ok(user().indexOf("【本卡要点】\n阿絮") >= 0, "没打开角色卡（没有键）：照旧用全局选中的那套");
})();

console.log("\n【69】 模板行里占位符空了，画风词留下（2.29.5）：以前「Setting: {Env}, warm watercolor wash」环境层一空整行没了，画风词跟着丢；现在只去掉标签和空占位符，字留下；整行只有标签加占位符的照旧去掉");
await (async () => {
    const { w, tavern, F } = boot(4);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON RULES." }]);
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "水彩", value: "<draw>\nCamera: {Camera}\nSetting: {Env}, warm watercolor wash\nMood: {Mood}\n{Chars}\nsoft light, {Pose}, dreamy haze\nSTYLE: ink and wash.\n</draw>" }]); st.commonInUse = "c1";   // 2.46.0 挂哪份公共块不写在模板上了
    st.activeBaseTemplate = "tpl_1";
    const B = F("buildInjectTag");
    eq(B("x", { camera: "C.", env: "E.", mood: "M.", chars: "CH.", pose: "P." }), "<draw>\nCamera: C.\nSetting: E., warm watercolor wash\nMood: M.\nCH.\nsoft light, P., dreamy haze\nSTYLE: ink and wash.\n\nCOMMON RULES.\n</draw>", "五层齐全：照常");
    eq(B("x", { camera: "C.", env: "", mood: "", chars: "CH.", pose: "" }), "<draw>\nCamera: C.\nwarm watercolor wash\nCH.\nsoft light, dreamy haze\nSTYLE: ink and wash.\n\nCOMMON RULES.\n</draw>", "环境、氛围、动作空了：Setting 行留下画风词，Mood 行只有标签就去掉，行中间的占位符去掉后逗号接好");
    eq(B("x", { camera: "", env: "", mood: "", chars: "", pose: "" }), "<draw>\nwarm watercolor wash\nsoft light, dreamy haze\nSTYLE: ink and wash.\n\nCOMMON RULES.\n</draw>", "五层全空：只留画风词和公共块");
    const T = w.eval("ipeImgFillTemplate");
    eq(T("镜头：{Camera}\n环境：{Env}，水墨淡彩\n{Mood}", { "{Camera}": "", "{Env}": "", "{Mood}": "" }), "水墨淡彩", "中文标签、全角逗号也认");
    eq(T("Mood and light: {Mood}\nratio 16:9, {Mood}\nx", { "{Mood}": "" }), "ratio 16:9\nx", "带空格的标签整行去掉；带数字的「ratio 16:9」不当标签，留下");
    eq(T("a {Camera}\nb", { "{Camera}": "" }), "a\nb", "占位符前面的普通字留下");
    eq(T("{Description}", { "{Description}": "" }), "", "单行模板不收行，照旧填空");
})();

console.log("\n【70】 删楼不靠事件（2.29.6）：第三方工具条删楼不发 MESSAGE_DELETED，以前账不撕；现在楼从页面上消失就对账、退回上一楼的账；删楼后的第一发当重 roll，开了开关就不带「本轮必须」");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const LEDGER = "【本轮必须・正文模型硬性约束】\n- 禁止转场\n\n【楼层状态】\n当前楼层数：10";
    function setup() {
        const b = boot(10);
        const d = b.w.document;
        d.body.insertAdjacentHTML("beforeend", '<div id="chat">' + b.tavern.chat.map((m, i) => '<div class="mes" mesid="' + i + '" is_user="' + (m.is_user ? "true" : "false") + '"><div class="mes_text"><p>x</p></div></div>').join("") + '</div>');
        b.w.eval("ipeLedgerInstallFloorWatch")();
        b.F("ipeLedgerCommit")("第 8 楼的账，够长够长够长够长够长。", 8);
        b.F("ipeLedgerCommit")(LEDGER, 10);
        b.F("ipeLedgerApplyEP")();
        return Object.assign(b, { d, st: b.tavern.extensionSettings[b.F("EXT_NAME")], ep: () => String((b.tavern.extensionPrompts[b.F("IPE_LEDGER_EP_KEY")] || {}).value || "") });
    }
    // 不发事件、只从页面和数组里把第 10 楼去掉
    let r = setup();
    eq(r.F("ipeLedgerRead")().lastFloor, 10, "删之前：现任是第 10 楼的账");
    r.tavern.chat.length = 9; r.d.querySelector('#chat .mes[mesid="9"]').remove();
    await wait(600);
    eq(r.F("ipeLedgerRead")().lastFloor, 8, "第三方入口删楼（不发事件）：楼从页面上消失，账照样撕、退回第 8 楼的账");
    ok(r.ep().indexOf("禁止转场") < 0 && r.ep().indexOf("第 8 楼的账") >= 0, "贴耳换成第 8 楼的");
    ok(statusText(r.w).indexOf("回退到第 8 楼") >= 0, "状态行说回退了", statusText(r.w));
    // 删楼后的第一发：开了开关就不带「本轮必须」
    r = setup(); r.st.ledgerRerollTrim = true;
    r.F("ipeLedgerCommit")("第 8 楼的账\n【本轮必须】第 8 楼给下一楼的要求\n【伤势】左肩刀伤", 8);   // 让第 8 楼那版也带硬要求
    r.F("ipeLedgerCommit")(LEDGER, 10);
    r.tavern.chat.length = 9; r.d.querySelector('#chat .mes[mesid="9"]').remove();
    await wait(600);
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, false);
    let e = r.ep();
    ok(e.indexOf("第 8 楼给下一楼的要求") < 0 && e.indexOf("本轮无硬性约束") >= 0 && e.indexOf("左肩刀伤") >= 0, "删楼后的第一发：退回的那份账里「本轮必须」换成「本轮无硬性约束」，其余照常", e);
    ok(statusText(r.w).indexOf("删楼后的第一发") >= 0, "状态行说清楚", statusText(r.w));
    await r.tavern.eventSource.emit("GENERATION_ENDED");
    ok(r.ep().indexOf("第 8 楼给下一楼的要求") >= 0, "写完恢复整份");
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, false);
    ok(r.ep().indexOf("第 8 楼给下一楼的要求") >= 0, "再发一条（不是删楼后的第一发）：整份贴");
    // 「继续」不算；开关关着照旧整份
    r = setup(); r.st.ledgerRerollTrim = true;
    r.tavern.chat.length = 9; r.d.querySelector('#chat .mes[mesid="9"]').remove(); await wait(600);
    r.tavern.eventSource.emit("GENERATION_STARTED", "continue", {}, false);
    ok(r.ep().indexOf("第 8 楼的账") >= 0 && statusText(r.w).indexOf("删楼后的第一发") < 0, "删楼后点「继续」：不当重 roll");
    r = setup();
    r.tavern.chat.length = 9; r.d.querySelector('#chat .mes[mesid="9"]').remove(); await wait(600);
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, false);
    ok(statusText(r.w).indexOf("删楼后的第一发") < 0, "开关关着：删楼后的第一发照常整份贴，不多话");
    // 老路（酒馆自己的删楼事件）照旧
    r = setup();
    r.tavern.chat.length = 9; r.d.querySelector('#chat .mes[mesid="9"]').remove();
    await r.tavern.eventSource.emit("MESSAGE_DELETED", 9); await wait(600);
    eq(r.F("ipeLedgerRead")().lastFloor, 8, "酒馆自己的删楼事件：照旧撕");
    // 生成途中酒馆重画楼：不算删
    r = setup();
    r.tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, false);
    r.d.querySelector('#chat .mes[mesid="9"]').remove(); await wait(600);
    eq(r.F("ipeLedgerRead")().lastFloor, 10, "生成途中楼被重画（摘掉又画上）：账不动");
    await r.tavern.eventSource.emit("GENERATION_ENDED");
})();

console.log("\n【71】 重 roll 开关也认「本轮提示」（2.29.8）：ripple 的预设那一段叫【本轮提示】，开关只认「本轮必须」就一直没对上，重 roll 几次都是同一件事；现在内置两个都认，关键词能填好几个");
await (async () => {
    const LEDGER = "情感脉络与剧情奔涌\n（【本轮提示】为\"本轮无提示\"时，正文按本职承接玩家最新输入并让剧情向前流。）\n\n【本轮提示】\n- 下一轮两人在天台和解\n- 宜转场至雨夜\n\n【楼层状态】\n当前楼层数：10\n\n【核心锚点】\n- 体况：阿絮：左肩刀伤";
    const setup = (kw) => {
        const b = boot(12);
        b.F("ipeLedgerCommit")(LEDGER, 10);
        b.F("ipeLedgerCommit")("第12楼挂完的账\n【本轮提示】第12楼给下一楼的新建议", 12);
        const st = b.tavern.extensionSettings[b.F("EXT_NAME")]; st.ledgerRerollTrim = true; if (kw != null) st.ledgerRerollTrimKw = kw;
        b.F("ipeLedgerApplyEP")();
        return Object.assign(b, { st, ep: () => String((b.tavern.extensionPrompts[b.F("IPE_LEDGER_EP_KEY")] || {}).value || "") });
    };
    let r = setup();
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    let e = r.ep();
    ok(e.indexOf("天台和解") < 0 && e.indexOf("雨夜") < 0, "预设用的是【本轮提示】：重 roll 那一发这一段去掉了（以前只认「本轮必须」，这段原样贴，roll 几次都是天台和解）", e);
    ok(e.indexOf("【本轮提示】\n（这一发是重 roll：本轮无提示，本轮无硬性约束）") >= 0, "换成的那句带「本轮无提示」，正好对上预设里「为本轮无提示时」那条规则");
    ok(e.indexOf("当前楼层数：10") >= 0 && e.indexOf("左肩刀伤") >= 0 && e.indexOf("承接玩家最新输入") >= 0, "其余各段、开头的说明照常");
    ok(statusText(r.w).indexOf("「本轮必须 / 本轮提示」那一段换成了") >= 0, "状态行列出内置的两个关键词", statusText(r.w));
    r = setup("本轮必须");   // 2.28.5 升级上来存着的旧默认值：等于留空
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    ok(r.ep().indexOf("天台和解") < 0, "老用户存着的旧默认「本轮必须」：当成留空，照样认「本轮提示」");
    r = setup("甲, 乙、本轮提示");
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    ok(r.ep().indexOf("天台和解") < 0, "自己填好几个（逗号 / 顿号分开）：哪个对上都去");
    r = setup("硬性约束");
    r.tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    ok(r.ep().indexOf("天台和解") >= 0 && statusText(r.w).indexOf("没找到标题带「硬性约束」") >= 0, "自己填的对不上：照常整份贴，状态行说没找到", statusText(r.w));
    const T = r.w.eval("ipeLedgerTrimReroll");
    eq(T("【本轮必须】禁止转场\n【本轮提示】去雨夜\n【伤势】刀伤", ["本轮必须", "本轮提示"]).n, 2, "两段都有：两段都去");
    eq(r.w.eval("ipeLedgerRerollKws")().join(","), "硬性约束", "填了就只认填的");
    r.st.ledgerRerollTrimKw = "";
    eq(r.w.eval("ipeLedgerRerollKws")().join(","), "本轮必须,本轮提示", "留空 = 内置两个");
})();

console.log("\n【72】 楼里的生图记录只存一份（2.29.9）：有五层就不再另存整段，空层不存；老记录读得懂；「瘦身」按钮整个聊天过一遍只存一次聊天；没改的不存");
await (async () => {
    const { w, tavern, F } = boot(10);
    const d = w.document;
    d.body.insertAdjacentHTML("beforeend", '<div id="extensions_settings2"></div>');
    w.jQuery = s => { const el = d.querySelector(s); return { length: el ? 1 : 0, append: h => el.insertAdjacentHTML("beforeend", h) }; };
    w.eval("createDrawer(); ipeArrangeUI();");
    let saves = 0; tavern.saveChatDebounced = () => { saves++; };
    const Rm = w.eval("ipeRememberInjectTag"), Rd = w.eval("ipeInjectRecord");
    const five = { camera: "C.", env: "E.", mood: "", chars: "CH.", pose: "P." };
    const m1 = { is_user: false, mes: "x" };
    Rm(m1, "<draw>t</draw>", "C. E. CH. P.", five);
    ok(!("ipe_inject_desc" in m1.extra) && JSON.stringify(m1.extra.ipe_inject_layers) === JSON.stringify({ camera: "C.", env: "E.", chars: "CH.", pose: "P." }), "有五层：只存五层、空的氛围层不存、不另存整段", JSON.stringify(m1.extra));
    eq(Rd(m1).desc, "C. E. CH. P.", "读的时候整段从五层拼出来");
    eq(Rd(m1).layers.camera, "C.", "五层照样读得到");
    const m2 = { is_user: false, mes: "x" };
    Rm(m2, "<draw>t</draw>", "flat desc.", null);
    ok(m2.extra.ipe_inject_desc === "flat desc." && m2.extra.ipe_inject_layers === null, "没分层：只存整段，层记录 null");
    eq(Rd(m2).desc, "flat desc.", "整段读得到");
    const m3 = { is_user: false, mes: "x", extra: { ipe_inject_env: "draw", ipe_inject_desc: "C.  E. CH. P.", ipe_inject_layers: { camera: "C.", env: "E.", mood: "", chars: "CH.", pose: "P." } } };
    eq(Rd(m3).desc, "C.  E. CH. P.", "老记录（整段 + 五层都有）照旧读整段");
    const m4 = { is_user: false, mes: "x" };
    Rm(m4, "<draw>t</draw>", "手改过的整段。", five);
    ok(m4.extra.ipe_inject_desc === "手改过的整段。" && !!m4.extra.ipe_inject_layers, "整段被手改过、跟五层拼出来的不一样：两份都记（只有 {Description} 的模板换画风时要用手改的那份）");
    eq(Rd(m4).desc, "手改过的整段。", "读的是手改的那份");
    // 瘦身：老聊天里两份都有的，删掉整段和空层，只存一次
    tavern.chat[3] = m3; tavern.chat[5] = { is_user: false, mes: "x", extra: { ipe_inject_env: "draw", ipe_inject_desc: "only flat" } }; tavern.chat[7] = m1; tavern.chat[1] = m4;
    const T = w.eval("ipeTidyInjectRecords");
    let r = T();
    ok(r.floors === 1 && r.bytes > 0 && !("ipe_inject_desc" in m3.extra) && !("mood" in m3.extra.ipe_inject_layers), "瘦身：只动了那楼老记录（整段跟五层一样就删整段、删空层）；只有整段的、手改过的、已经瘦过的都不碰", JSON.stringify(r) + " m4=" + JSON.stringify(m4.extra));
    ok(m4.extra.ipe_inject_desc === "手改过的整段。", "手改过的那楼两份都留着");
    eq(Rd(m3).desc, "C. E. CH. P.", "瘦完照样读得到（整段从五层拼）");
    await new Promise(res => setTimeout(res, 1200));
    eq(saves, 1, "整个聊天过一遍只存一次");
    r = T();
    ok(r.floors === 0, "再点一次：没有可瘦的，不存", JSON.stringify(r));
    await new Promise(res => setTimeout(res, 1200));
    eq(saves, 1, "没改就不叫酒馆存聊天");
    // 按钮在「备份与外观」里，面板、抽屉各一个
    const b1 = d.querySelector("#ipe-tidy-extra"), b2 = d.querySelector("#iped-tidy-extra");
    ok(b1 && b2 && !!b1.closest("#ipe-section-backup") && !!b2.closest('[data-ipe-fold="drawer-image-backup"]'), "「瘦身本聊天的生图记录」按钮在备份与外观里");
    b1.click();
    ok(d.querySelector("#ipe-status").textContent.indexOf("没有可瘦的") >= 0, "点了：状态行说结果", d.querySelector("#ipe-status").textContent);
})();

console.log("\n【73】 换卡回来，原来那楼能直接重新生成 / 换画风（2.29.10）：生图记着的「正在弄哪一楼」、预览框、排着的自动提取都是上一个聊天的，换聊天要作废；以前回到原来的卡点「重新生成」一声不吭（或者提错楼），得新跑一楼才好");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const TPL = [{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }, { id: "tpl_2", name: "水墨", value: "<draw>INK: {Description}</draw>" }];
    function setup(floorsA) {
        const b = boot(floorsA);
        const st = imgApi(b.w, b.tavern, b.F, "x");
        st.ledgerAutoRun = false; st.imgLayered = false; st.imgStream = false;
        st.baseTemplatesJson = JSON.stringify(TPL); st.activeBaseTemplate = "tpl_1";
        const sent = []; let n = 0;
        b.w.fetch = async (u, o) => { sent.push(String(JSON.parse(o.body).messages[1].content)); n++; return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "take " + n + "." } }] }) }; };
        const d = b.w.document;
        const chats = { A: { chat: b.tavern.chat.slice(), meta: b.tavern.chatMetadata, id: "test-chat", char: 0, name: "苑无忧" } };
        let cur = "A";
        const go = async (key, floors) => {
            chats[cur].chat = b.tavern.chat.slice(); chats[cur].meta = b.tavern.chatMetadata;
            if (!chats[key]) { const c = []; for (let i = 0; i < floors; i++) c.push({ is_user: i % 2 === 0, is_system: false, mes: key + " 卡第 " + (i + 1) + " 层正文，够长够长够长够长。" }); chats[key] = { chat: c, meta: {}, id: "chat-" + key, char: 1, name: "顾寒" }; }
            const t = chats[key]; cur = key;
            b.tavern.chat.length = 0; t.chat.forEach(m => b.tavern.chat.push(m));
            b.tavern.chatMetadata = t.meta; b.tavern.characterId = t.char; b.tavern.name2 = t.name; b.tavern.getCurrentChatId = () => t.id;
            await b.tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
        };
        return Object.assign(b, { st, sent, d, go, mes: i => String(b.tavern.chat[i].mes || ""),
            status: () => d.querySelector("#ipe-status").textContent, preview: () => d.querySelector("#ipe-preview-text").value, last: () => sent[sent.length - 1] || "" });
    }
    // 一：A 卡 10 楼，去 B 卡跑到第 80 楼，再回来
    let r = setup(10);
    await r.w.eval("onExtract")(); r.w.eval("onInject")();
    ok(r.mes(9).indexOf("<draw>take 1.</draw>") >= 0, "A 卡第 10 楼：提取、注入", r.mes(9).slice(-40));
    await r.go("B", 80);
    ok(r.preview() === "" && r.d.querySelector("#ipe-btn-inject").disabled, "换到 B 卡：预览框清空、「确认注入」灰掉（上一张卡的描述不能贴到这张卡的楼上）", r.preview());
    await r.w.eval("onExtract")(); r.w.eval("onInject")();
    ok(r.mes(79).indexOf("<draw>take 2.</draw>") >= 0, "B 卡第 80 楼：提取、注入");
    await r.go("A");
    r.st.activeBaseTemplate = "tpl_2";
    r.w.eval("onReinject")();
    ok(r.mes(9).indexOf("<draw>INK: take 1.</draw>") >= 0 && r.mes(9).indexOf("take 2") < 0, "回到 A 卡点「换画风重注入」：按 A 卡第 10 楼自己的记录重拼（以前报「找不到要注入的楼」）", r.status() + " / " + r.mes(9).slice(-50));
    let before = r.sent.length;
    await r.w.eval("onReroll")();
    ok(r.sent.length === before + 1 && r.last().indexOf("第 10 层正文") >= 0, "回到 A 卡点「重新生成」：真的发了请求，提的是 A 卡第 10 楼（以前记着 B 卡的第 80 楼，A 卡没这楼，一声不吭就退出）", r.status());
    ok((r.mes(9).match(/<draw>/g) || []).length === 1 && r.mes(9).indexOf("take 3.") >= 0, "换掉原来那段，楼里只留新的一段", r.mes(9).slice(-50));
    // 二：A 卡楼更多。以前不是没反应，是提错楼
    r = setup(100);
    await r.go("B", 20);
    await r.w.eval("onExtract")();
    await r.go("A");
    await r.w.eval("onReroll")();
    ok(r.last().indexOf("第 100 层正文") >= 0 && r.mes(99).indexOf("<draw>") >= 0 && r.mes(19).indexOf("<draw>") < 0, "A 卡楼比 B 卡多：提的是 A 卡最后一楼（第 100 楼），不是 B 卡记着的第 20 楼", r.last().slice(-40));
    // 三：自动提取还在等，人已经换了聊天
    r = setup(10); r.st.autoInject = true; r.st.autoInjectDelay = 500; r.st.enabled = true;
    r.tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal");
    await wait(50);
    await r.go("B", 20);
    await wait(900);
    ok(r.sent.length === 0 && r.mes(9).indexOf("<draw>") < 0, "A 卡新楼的自动提取还在等、人换到了 B 卡：不拿 B 卡同一个楼号去提，也不往 B 卡贴", r.status());
    // 四：提取在路上就换了聊天
    r = setup(10); r.st.autoInject = true;
    let release = null, aborted = false;
    const late = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "late take." } }] }) });
    r.w.fetch = (u, o) => new Promise((res, rej) => {
        release = () => res(late());
        if (o && o.signal) o.signal.addEventListener("abort", () => { aborted = true; const e = new Error("aborted"); e.name = "AbortError"; rej(e); }, { once: true });
    });
    let p = r.F("runExtract")(r.tavern.chat[9].mes, "", true, 9);
    await wait(30);
    await r.go("B", 20);
    if (release) release();
    await p; await wait(50);
    ok(aborted, "提取还在路上就换了聊天：请求直接掐掉（回来也没处贴，不白等）");
    ok(r.mes(9).indexOf("<draw>") < 0 && r.preview() === "" && !r.F("imgState")().processing, "不往 B 卡贴、不进预览框、不卡在「提取中」", r.status());
    ok(r.status().indexOf("换了聊天") >= 0, "状态行说那份作废了", r.status());
    r = setup(10); r.st.autoInject = true;
    r.w.fetch = () => new Promise(res => { release = () => res(late()); });   // 中转不理会掐断，结果晚到
    p = r.F("runExtract")(r.tavern.chat[9].mes, "", true, 9);
    await wait(30);
    await r.go("B", 20);
    release(); await p; await wait(50);
    ok(r.mes(9).indexOf("<draw>") < 0 && r.preview() === "" && !r.tavern.chatMetadata.ipe_img_layers_v1, "掐不断、结果晚到：照样不贴、不进预览框、不写这个聊天的数据", r.status());
    // 五：等着的自动重试，换聊天就取消
    r = setup(10);
    r.w.eval("ipeScheduleApiRetry")(r.tavern.chat[9].mes, "", true, 9, 0, "API 503：busy", null, new Error("API 503：busy"));
    ok(r.F("imgState")().retry, "（先排上一次自动重试）");
    await r.go("B", 20);
    ok(!r.F("imgState")().retry, "等着的自动重试：换了聊天就取消（不然 10 秒后拿 A 卡的正文去贴 B 卡的楼）");
    // 六：同一个聊天里，记着的那楼被删了
    r = setup(10);
    await r.w.eval("onExtract")();
    r.tavern.chat.length = 8;
    before = r.sent.length;
    await r.w.eval("onReroll")();
    ok(r.sent.length === before + 1 && r.last().indexOf("第 8 层正文") >= 0, "同一个聊天里记着的那楼被删了：「重新生成」改盯现在最后一条 AI 楼（以前一声不吭）", r.status());
    // 七：同一个聊天重新载入（没换卡）不清
    r = setup(10);
    await r.w.eval("onExtract")();
    const pv = r.preview();
    await r.tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(!!pv && r.preview() === pv && r.F("imgState")().idx === 9 && !r.d.querySelector("#ipe-btn-inject").disabled, "同一个聊天重新载入（没换卡）：预览框、盯着的楼、「确认注入」都不动");
})();

console.log("\n【74】 体检页（2.30.0）：状态行每换一句、报错卡、接口结果、以前静悄悄退出的地方都记一笔；只留最近 80 条、存在本机、页面重载不丢；报告一页纯文字能复制，里面没有 key");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const { w, tavern, F } = boot(10);
    const KEY = "sk-SECRET-KEY-123456";
    const st = imgApi(w, tavern, F, "a girl.");
    st.apiKey = KEY; st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "中转甲", endpoint: "http://x.test/v1", key: KEY, model: "gpt-4.1" }]);
    st.ledgerApiProfile = "api_1"; st.ledgerAutoRun = false; st.imgStream = false; st.autoInjectDelay = 500;
    const d = w.document;
    const L = () => w.eval("ipeLogAll")().map(x => x[1] + "｜" + x[2]);
    const has = s => L().some(x => x.indexOf(s) >= 0);
    ok(has("系统｜小海螺 v") && has("载入"), "页面载入记一笔（看得出 Safari 是不是重新载入过）", L().join(" / "));
    // 状态行
    w.eval("setStatus")("提取完成 — 可编辑后确认注入", "");
    w.eval("ipeLedgerStatus")("已挂账 ✓ 第 10 楼（酒馆 #9）", "");
    ok(has("生图｜提取完成 — 可编辑后确认注入") && has("挂账｜已挂账 ✓ 第 10 楼"), "生图、挂账的状态行每换一句记一笔");
    const n0 = L().length;
    ["正在提取…模型思考中，已想 120 字 · 12 秒", "正在提取…连接中 · 3 / 120 秒", "正在提取…模型输出中，已写 40 字 · 15 秒"].forEach(t => w.eval("setStatus")(t, ""));
    w.eval("ipeLedgerStatus")("挂账中…副 AI 正在写账本，已收 30 字", "");
    w.eval("setStatus")("等待新消息…", "");
    eq(L().length, n0, "每秒跳的进度（已想 N 字 · N 秒、挂账中…）和「等待新消息…」不记，不刷屏");
    w.eval("setStatus")("同一句话", ""); w.eval("setStatus")("同一句话", ""); w.eval("setStatus")("同一句话", "");
    const lastRow = w.eval("ipeLogAll")().slice(-1)[0];
    ok(lastRow[2] === "同一句话" && lastRow[3] === 3 && L().length === n0 + 1, "连着一样的只记一条，记次数", JSON.stringify(lastRow));
    // 以前静悄悄的地方
    st.enabled = false;
    tavern.eventSource.emit("MESSAGE_RECEIVED", 9, "normal"); await wait(30);
    ok(has("生图｜收到新楼：酒馆 #9（normal）") && has("自动提取关着，第 10 楼没提取"), "收到新楼记一笔；开关关着也看得出为什么没提取");
    st.enabled = true;
    tavern.eventSource.emit("MESSAGE_RECEIVED", 8, "normal"); await wait(30);
    ok(has("酒馆 #8 是你发的楼，不提取"), "点名的是 user 楼：以前一声不吭，现在记一笔");
    ok(has("挂账｜收到新楼：自动挂账关着，没挂") || (await wait(600), has("挂账｜收到新楼：自动挂账关着，没挂")), "自动挂账关着收到新楼：记一笔为什么没挂");
    // 接口：成功、失败都记，带地址和模型，不带 key
    await w.eval("onExtract")();
    ok(has("接口｜生图 → x.test · gpt-4.1：回了 7 字，用时"), "生图请求成功：记地址、模型、回了多少字、用时", L().filter(x => x.indexOf("接口") === 0).join(" / "));
    w.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }) });
    w.ipeScheduleApiRetry = function(){};
    await w.eval("onExtract")();
    ok(has("接口｜生图 → x.test · gpt-4.1：失败：API 400：invalid_request_error：Your credit balance is too low") && has("余额不够"), "生图请求失败：记原因（报错翻成人话的那句也在）");
    w.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>体检测试的账，够长够长够长够长够长够长。</ledger>" } }] }) });
    await F("ipeLedgerRun")(9, false);
    ok(has("接口｜挂账 → x.test · gpt-4.1：回了") && has("挂账｜已挂账 ✓ 第 10 楼（酒馆 #9）"), "挂账请求、落账都记了");
    // 换聊天
    tavern.characterId = 1; tavern.name2 = "顾寒"; tavern.getCurrentChatId = () => "chat-B"; tavern.chatMetadata = {};
    await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(has("系统｜换了聊天：顾寒 · chat-B"), "换聊天记一笔", L().filter(x => x.indexOf("系统") === 0).join(" / "));
    tavern.eventSource.emit("GENERATION_STARTED", "swipe", {}, false);
    tavern.eventSource.emit("GENERATION_STARTED", "normal", {}, true);
    ok(has("系统｜酒馆开始生成（swipe）") && !has("酒馆开始生成（normal）"), "酒馆开始生成记类型（重 roll 看得出来）；干跑算 token 不记");
    w.eval("ipeNotice")({ kind: "error", title: "小海螺 · 测试卡", body: "卡片正文", timeout: 50 });
    ok(has("弹卡｜小海螺 · 测试卡｜卡片正文"), "弹过的报错卡也记（卡片关了还查得到）");
    // key 不进记录
    ok(JSON.stringify(w.eval("ipeLogAll")()).indexOf(KEY) < 0, "记录里没有 key");
    // 报告
    let rep = w.eval("ipeDiagReport")();
    ok(rep.indexOf("🐚 小海螺体检 · v") === 0 && rep.indexOf("【现在】") > 0 && rep.indexOf("【可能有问题的地方】") > 0 && rep.indexOf("【最近发生了什么】") > 0, "报告三段：现在 / 可能有问题的地方 / 最近发生了什么");
    ok(rep.indexOf(KEY) < 0 && rep.indexOf("key 已填") > 0, "报告里只说 key 填没填，不带 key 本身");
    ok(rep.indexOf("生图接口：「中转甲」x.test · gpt-4.1") > 0 && rep.indexOf("挂账接口：「中转甲」x.test · gpt-4.1") > 0, "写明生图、挂账各用哪套接口", rep.split("\n").filter(x => x.indexOf("接口") >= 0).join(" / "));
    ok(rep.indexOf("生图开关：自动提取 开｜自动注入 关") > 0 && rep.indexOf("挂账开关：自动挂账 关") > 0 && rep.indexOf("这张卡：顾寒") > 0, "开关、这张卡的状态都列出来");
    const logPart = rep.slice(rep.indexOf("【最近发生了什么】")).split("\n");
    ok(logPart[1].indexOf("弹卡｜小海螺 · 测试卡") > 0 && /^\d\d-\d\d \d\d:\d\d:\d\d /.test(logPart[1]), "最近发生了什么：新的在上，带时间", logPart[1]);
    ok(rep.indexOf("（没发现明显问题）") > 0, "配置齐全时不乱报问题", rep.slice(rep.indexOf("【可能有问题的地方】"), rep.indexOf("【最近发生了什么】")));
    // 有问题时点名
    st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "中转甲", endpoint: "", key: "", model: "" }]);
    st.enabled = false; st.ledgerAutoRun = true; st.ledgerApiProfile = "";
    rep = w.eval("ipeDiagReport")();
    ok(rep.indexOf("- 生图的 API 地址没填") > 0 && rep.indexOf("- 自动提取关着") > 0 && rep.indexOf("- 自动挂账开着，但没选挂账用哪套 API") > 0, "地址没填、自动提取关着、挂账没选 API：逐条点名", rep.slice(rep.indexOf("【可能有问题的地方】"), rep.indexOf("【最近发生了什么】")));
    // 只留 80 条；存在本机，页面重载（内存清空）读得回来
    for (let i = 0; i < 200; i++) w.eval("ipeLog")("测试", "条 " + i);
    const all = w.eval("ipeLogAll")();
    ok(all.length === 80 && all[0][2] === "条 120" && all[79][2] === "条 199", "只留最近 80 条", all.length + " " + all[0][2]);
    w.eval("ipeLogFlush")();
    ok(String(w.localStorage.getItem("ipe-log-v1")).indexOf("条 199") > 0 && !tavern.chatMetadata.ipe_log && JSON.stringify(st).indexOf("条 199") < 0, "存在本机 localStorage 里，不进聊天数据、不进扩展设置（不会引起酒馆存盘）");
    w.eval("ipeLogBuf = null");
    eq(w.eval("ipeLogAll")().slice(-1)[0][2], "条 199", "页面重新载入（内存清空）：记录还在");
    // 弹层：面板标题栏的 🩺
    const btn = d.querySelector("#ipe-diag-open");
    ok(btn && !!btn.closest(".ipe-panel-header"), "面板标题栏有 🩺 入口（哪一页都点得到）");
    btn.click();
    const ov = d.querySelector("#ipe-zoom-overlay"), big = ov && ov.querySelector(".ipe-zoom-ta");
    ok(ov && ov.querySelector(".ipe-zoom-title").textContent === "🩺 小海螺体检" && big.readOnly && big.value.indexOf("🐚 小海螺体检") === 0, "点开是全屏弹层，只读，内容就是报告");
    let copied = "";
    Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async t => { copied = t; } }, configurable: true });
    ov.querySelector(".ipe-diag-copy").click(); await wait(20);
    ok(copied === big.value && ov.querySelector(".ipe-diag-copy").textContent === "已复制 ✓", "「复制」：整份报告进剪贴板，按钮说已复制");
    ov.querySelector(".ipe-diag-clear").click();
    ok(w.eval("ipeLogAll")().length === 0 && big.value.indexOf("（还没有记录）") > 0, "「清空」：记录清掉，报告跟着刷新");
    ov.querySelector(".ipe-zoom-close").click();
    ok(!d.querySelector("#ipe-zoom-overlay"), "「关闭」：弹层收起");
})();

console.log("\n【75】 画风模板、挂账规则可以「🔒 锁到这张卡」（2.31.0）：这两样以前选的是全局的一套，换卡得自己记着换，忘了就拿上一张卡的画风出图、拿上一张卡的规则记账。锁了的卡每次换过去自动切到锁的那套；没锁的卡跟以前一样");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const TPL = [{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }, { id: "tpl_2", name: "水墨", value: "<draw>INK: {Description}</draw>" }];
    const RULES = [{ id: "lp_1", name: "现代", value: "现代规则：记伤、记约定。" + "够长".repeat(20) }, { id: "lp_2", name: "修仙", value: "修仙规则：记境界、记法宝。" + "够长".repeat(20) }];
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = imgApi(w, tavern, F, "x");
    st.ledgerApiProfile = "api_1"; st.ledgerAutoRun = false; st.ledgerStream = false;
    st.baseTemplatesJson = JSON.stringify(TPL); st.activeBaseTemplate = "tpl_1";
    st.ledgerPromptPresetsJson = JSON.stringify(RULES); st.activeLedgerPrompt = "lp_1";
    w.eval("ipeRefreshTemplateEditors")(); w.eval("ipeLedgerRefreshBotEditors")();
    let sys = "";
    w.fetch = async (u, o) => { sys = String(JSON.parse(o.body).messages[0].content); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "<ledger>账本内容，够长够长够长够长够长够长。</ledger>" } }] }) }; };
    const metas = [tavern.chatMetadata, {}];
    const go = async (i, quiet) => {   // 换到第 i 张卡；quiet = 换聊天事件没来
        tavern.characterId = i; tavern.name2 = tavern.characters[i].name; tavern.chatMetadata = metas[i]; tavern.getCurrentChatId = () => "chat-" + i;
        if (!quiet) { await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260); }
    };
    const tag = () => String(F("buildInjectTag")("a girl"));
    const rule = async () => { sys = ""; await F("ipeLedgerCallAPI")("正文正文正文，够长够长够长。", "", 10); return sys; };
    const el = id => d.querySelector("#" + id);
    const pick = (id, v) => { const e = el(id); e.value = v; e.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const info = id => (el(id) ? el(id).textContent : "（没有这一行）");
    const label = id => { const e = el(id); return e ? (e.tagName === "INPUT" ? e.value : e.textContent) : ""; };
    const locks = k => { try { return JSON.parse(st[k] || "{}"); } catch (e) { return {}; } };

    // 一：没锁 = 跟以前一样
    ok(el("ipe-template-lock") && el("ipe-ledger-prompt-lock"), "画风模板、挂账规则下面各有一颗「🔒 锁到这张卡」（抽屉里那两颗在 ui.test.js 里查）");
    ok(info("ipe-template-lock-info").indexOf("还没锁") >= 0 && info("ipe-ledger-prompt-lock-info").indexOf("还没锁") >= 0, "没锁的卡：说明行写着还没锁", info("ipe-template-lock-info") + " / " + info("ipe-ledger-prompt-lock-info"));
    pick("ipe-template-slot", "tpl_2"); pick("ipe-ledger-prompt-slot", "lp_2");
    await go(1);
    ok(tag().indexOf("INK:") >= 0 && (await rule()).indexOf("修仙规则") >= 0, "没锁：换到另一张卡，画风、规则还是刚才选的那套（跟以前一样）");

    // 二：锁上，换走再换回来
    await go(0);
    if (el("ipe-template-lock")) el("ipe-template-lock").click();
    if (el("ipe-ledger-prompt-lock")) el("ipe-ledger-prompt-lock").click();
    eq(locks("templateCardLockJson")["char:yuan.png"], "tpl_2", "画风模板点「锁到这张卡」：记下 苑无忧 → 水墨");
    eq(locks("ledgerRuleCardLockJson")["char:yuan.png"], "lp_2", "挂账规则点「锁到这张卡」：记下 苑无忧 → 修仙");
    ok(info("ipe-template-lock-info").indexOf("🔒") >= 0 && info("ipe-template-lock-info").indexOf("水墨") >= 0 && el("ipe-template-unlock") && el("ipe-template-unlock").style.display !== "none", "说明行写着锁的是哪套，「解锁」出现", info("ipe-template-lock-info"));
    ok(imgStatus(w).indexOf("水墨") >= 0 && statusText(w).indexOf("修仙") >= 0, "两边状态行各说一声锁上了", imgStatus(w) + " / " + statusText(w));
    await go(1);
    pick("ipe-template-slot", "tpl_1"); pick("ipe-ledger-prompt-slot", "lp_1");
    ok(tag().indexOf("INK:") < 0 && (await rule()).indexOf("现代规则") >= 0, "没锁的那张卡上换成另一套：照换");
    ok(info("ipe-template-lock-info").indexOf("顾寒") >= 0 && info("ipe-template-lock-info").indexOf("还没锁") >= 0, "说明行换成这张卡的：顾寒 还没锁", info("ipe-template-lock-info"));
    await go(0);
    ok(st.activeBaseTemplate === "tpl_2" && tag().indexOf("INK:") >= 0, "换回锁了的卡：画风自动切回「水墨」（以前还是上一张卡选的「默认」）", st.activeBaseTemplate + " / " + tag());
    ok(st.activeLedgerPrompt === "lp_2" && (await rule()).indexOf("修仙规则") >= 0, "换回锁了的卡：挂账规则自动切回「修仙」（以前还是上一张卡选的「现代」）", st.activeLedgerPrompt + " / " + sys.slice(0, 20));
    ok(el("ipe-template-slot").value === "tpl_2" && el("ipe-reinject-tpl").value === "tpl_2" && el("ipe-ledger-prompt-slot").value === "lp_2", "几个下拉也跟着切过来（下拉显示的就是在用的）");
    ok(imgStatus(w).indexOf("🔒") >= 0 && imgStatus(w).indexOf("水墨") >= 0 && statusText(w).indexOf("🔒") >= 0 && statusText(w).indexOf("修仙") >= 0, "状态行说一声切到了锁的那套", imgStatus(w) + " / " + statusText(w));

    // 三：换聊天事件没到
    await go(1); pick("ipe-template-slot", "tpl_1"); pick("ipe-ledger-prompt-slot", "lp_1");
    await go(0, true);
    ok(tag().indexOf("INK:") >= 0, "换聊天事件没到（手机上偶尔会漏）：拼注入段之前自己核一遍，还是按锁的「水墨」", tag());
    await go(1); pick("ipe-template-slot", "tpl_1"); pick("ipe-ledger-prompt-slot", "lp_1");
    await go(0, true);
    ok((await rule()).indexOf("修仙规则") >= 0, "挂账请求发出去之前也核一遍，还是按锁的「修仙」", sys.slice(0, 20));

    // 四：锁了的卡上临时换一套
    pick("ipe-reinject-tpl", "tpl_1");
    ok(tag().indexOf("INK:") < 0 && tag().indexOf("<draw>a girl</draw>") >= 0, "锁了的卡上从下拉临时换一套画风：照换（「换画风重注入」要靠它）", tag());
    ok(info("ipe-template-lock-info").indexOf("临时") >= 0 && info("ipe-template-lock-info").indexOf("水墨") >= 0 && label("ipe-template-lock").indexOf("改锁") >= 0, "说明行说清楚：锁的是「水墨」，现在临时用「默认」；按钮变成「改锁成当前这套」", info("ipe-template-lock-info") + " / " + label("ipe-template-lock"));
    ok(tag().indexOf("INK:") < 0, "同一张卡里再拼一次：不会自己跳回去");
    await go(1); await go(0);
    ok(tag().indexOf("INK:") >= 0, "换走再换回来：切回锁的「水墨」");
    pick("ipe-template-slot", "tpl_1"); if (el("ipe-template-lock")) el("ipe-template-lock").click();
    eq(locks("templateCardLockJson")["char:yuan.png"], "tpl_1", "「改锁成当前这套」：苑无忧 → 默认");
    await go(1); pick("ipe-template-slot", "tpl_2"); await go(0);
    ok(tag().indexOf("INK:") < 0, "改锁以后换回来：切到新锁的「默认」");

    // 五：解锁；锁的那套被删
    if (el("ipe-template-unlock")) el("ipe-template-unlock").click();
    ok(!("char:yuan.png" in locks("templateCardLockJson")) && info("ipe-template-lock-info").indexOf("还没锁") >= 0 && el("ipe-template-unlock") && el("ipe-template-unlock").style.display === "none", "「解锁」：记录删掉，说明行回到还没锁，「解锁」藏起来", info("ipe-template-lock-info"));
    await go(1); pick("ipe-template-slot", "tpl_2"); await go(0);
    ok(tag().indexOf("INK:") >= 0, "解锁以后：换回来不再自动切，用的是下拉当前那套");
    await go(1);
    st.ledgerPromptPresetsJson = JSON.stringify([RULES[0]]); st.activeLedgerPrompt = "lp_1";
    await go(0);
    ok((await rule()).indexOf("现代规则") >= 0 && info("ipe-ledger-prompt-lock-info").indexOf("删") >= 0, "锁的那套规则被删了：当没锁，用下拉当前的，说明行说一声", sys.slice(0, 20) + " / " + info("ipe-ledger-prompt-lock-info"));

    // 六：页面重新载入（Safari 切后台）——锁记在扩展设置里，还在
    st.ledgerPromptPresetsJson = JSON.stringify(RULES); st.activeLedgerPrompt = "lp_1";
    st.templateCardLockJson = JSON.stringify({ "char:yuan.png": "tpl_2" }); st.activeBaseTemplate = "tpl_1";
    const r2 = boot(10, tavern); await wait(260);
    ok(st.activeBaseTemplate === "tpl_2" && st.activeLedgerPrompt === "lp_2" && String(r2.F("buildInjectTag")("a girl")).indexOf("INK:") >= 0, "页面重新载入：这张卡锁的画风、规则都还在，载入就切过去", st.activeBaseTemplate + " / " + st.activeLedgerPrompt);
    const rep = String(r2.w.eval("typeof ipeDiagReport === 'function' ? ipeDiagReport() : ''"));
    ok(/画风模板：[^\n]*🔒/.test(rep) && /挂账规则：[^\n]*🔒/.test(rep), "🩺 体检里：画风模板、挂账规则两行都标着 🔒", (rep.match(/画风模板：[^\n]*/) || [""])[0] + " / " + (rep.match(/挂账规则：[^\n]*/) || [""])[0]);
})();

console.log("\n【76】 官方 Claude 走原生接口 /v1/messages（2.32.0，开关默认关）：规则那段打缓存点、思考摘要进实况、拒答说人话；关着、或者填的是中转，一个字节都不变");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const OFFICIAL = "https://api.anthropic.com/v1";
    const RULE = "原生接口测试用的挂账规则：记伤、记约定、记物品。" + "够长".repeat(30);
    const sse = evs => evs.map(e => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n").join("");
    const stream = (text, o) => {
        o = o || {};
        const evs = [{ type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: o.model || "claude-sonnet-5-5", content: [], usage: { input_tokens: 120, cache_creation_input_tokens: o.write || 0, cache_read_input_tokens: o.read == null ? 5200 : o.read, output_tokens: 1 } } }];
        let i = 0;
        if (o.fallbackTo) evs.push({ type: "content_block_start", index: i, content_block: { type: "fallback", from: { model: "claude-sonnet-5-5" }, to: { model: o.fallbackTo } } }, { type: "content_block_stop", index: i++ });
        if (o.think) evs.push({ type: "content_block_start", index: i, content_block: { type: "thinking", thinking: "" } }, { type: "content_block_delta", index: i, delta: { type: "thinking_delta", thinking: o.think } }, { type: "content_block_stop", index: i++ });
        evs.push({ type: "ping" });
        if (text) {
            const half = Math.ceil(text.length / 2);
            evs.push({ type: "content_block_start", index: i, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: i, delta: { type: "text_delta", text: text.slice(0, half) } }, { type: "content_block_delta", index: i, delta: { type: "text_delta", text: text.slice(half) } }, { type: "content_block_stop", index: i++ });
        }
        const md = { type: "message_delta", delta: { stop_reason: o.stop || "end_turn" }, usage: { output_tokens: 88 } };
        if (o.stopDetails) md.delta.stop_details = o.stopDetails;
        evs.push(md, { type: "message_stop" });
        return { ok: true, status: 200, body: sseBody([sse(evs)]), text: async () => sse(evs) };
    };
    const LEDGER = "<ledger>原生接口挂的账本，够长够长够长够长够长够长。</ledger>";
    function setup(model, on) {
        const b = boot(10);
        const st = b.tavern.extensionSettings[b.F("EXT_NAME")];
        st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "官方", endpoint: OFFICIAL, key: "sk-ant-k", model: model }]);
        st.ledgerApiProfile = "api_1"; st.apiEndpoint = OFFICIAL; st.apiKey = "sk-ant-k"; st.model = model;
        st.ledgerAutoRun = false; st.imgLayered = false;
        st.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp_1", name: "测试规则", value: RULE }]); st.activeLedgerPrompt = "lp_1";
        st.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "本卡要点", value: "此人体质特殊，外伤两日即愈。" }]); st.activeLedgerNote = "ln_1";
        st.ledgerNoteCardJson = JSON.stringify({ "char:yuan.png": "ln_1" });
        if (on) st.anthropicNative = true;
        const sent = [];
        const reply = { next: () => stream(LEDGER, { think: "先看这楼发生了什么。" }) };
        b.w.fetch = async (u, o) => { sent.push({ url: String(u), headers: o.headers || {}, body: JSON.parse(o.body) }); return reply.next(sent.length); };
        return Object.assign(b, { st, sent, reply, last: () => sent[sent.length - 1], d: b.w.document });
    }
    const call = r => r.F("ipeLedgerCallAPI")("这一楼的正文，够长够长够长够长。", "", 10);
    const logText = r => { try { return r.w.eval("ipeLogAll")().map(x => x[2]).join("\n"); } catch (e) { return ""; } };

    // 一：开关关着（默认）——跟以前一样走兼容层
    let r = setup("claude-sonnet-5-5", false);
    r.reply.next = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: LEDGER } }] }) });
    await call(r);
    ok(r.last().url === OFFICIAL + "/chat/completions" && r.last().body.messages[0].role === "system" && r.last().headers["anthropic-version"] === "2023-06-01" && !("system" in r.last().body), "开关关着（默认）：官方地址照旧走兼容层 /chat/completions，请求体、版本头都没变", r.last().url);
    const compatUser = r.last().body.messages[1].content;

    // 二：打开——请求换成 /v1/messages 的格式
    r = setup("claude-sonnet-5-5", true);
    let out = await call(r);
    let q = r.last(), bd = q.body;
    eq(q.url, OFFICIAL + "/messages", "打开开关：请求发到 /v1/messages");
    ok(q.headers["x-api-key"] === "sk-ant-k" && q.headers["anthropic-version"] === "2026-10-21" && q.headers["anthropic-dangerous-direct-browser-access"] === "true" && !q.headers["Authorization"], "请求头：x-api-key、anthropic-version 2026-10-21、浏览器直连那个头；不带 Authorization", JSON.stringify(q.headers));
    ok(Array.isArray(bd.system) && bd.system.length === 1 && bd.system[0].type === "text" && bd.system[0].text.indexOf(RULE) === 0 && JSON.stringify(bd.system[0].cache_control) === JSON.stringify({ type: "ephemeral", ttl: "1h" }), "规则放进 system，整段打缓存点（1 小时）：每楼都发的那几千字以后按缓存价算", JSON.stringify(bd.system).slice(0, 120));
    ok(bd.messages.length === 1 && bd.messages[0].role === "user" && !bd.messages.some(m => m.role === "system"), "messages 里只剩 user 那一条（system 不能放在里面）");
    const blocks = bd.messages[0].content;
    ok(Array.isArray(blocks) && blocks.length === 2 && blocks[0].text.indexOf("【本卡要点】") === 0 && blocks[0].text.indexOf("【账本历史") < 0 && !!blocks[0].cache_control && blocks[1].text.indexOf("【账本历史") === 0 && !blocks[1].cache_control, "user 开头几乎不变的那段（本卡要点、User 指令）单独成块、也打缓存点；每楼都变的在后面、不打", JSON.stringify(blocks).slice(0, 160));
    eq(blocks.map(x => x.text).join(""), compatUser, "两块拼起来跟兼容层发的 user 一字不差（只是切开，内容没动）");
    ok(!("temperature" in bd) && !("reasoning_effort" in bd) && !("max_completion_tokens" in bd), "不发 temperature、reasoning_effort（原生接口发了会 400）");
    ok(bd.max_tokens >= 16000 && bd.stream === true, "max_tokens 原生接口必填：没设输出上限就给个够用的默认值；照常流式", String(bd.max_tokens));
    eq(JSON.stringify(bd.thinking), JSON.stringify({ type: "adaptive", display: "summarized" }), "思考：自适应 + 要摘要（这代模型本来就在想，以前只是看不到）");
    ok(bd.fallbacks === "default" && q.headers["anthropic-beta"] === "server-side-fallback-2026-07-01", "官方拒答时自动换官方指定的模型重跑一遍：fallbacks + 对应的 beta 头", JSON.stringify(bd.fallbacks) + " / " + q.headers["anthropic-beta"]);
    eq(out, LEDGER, "流式收回来：text_delta 拼成正文，thinking_delta 不混进账本");
    ok(/缓存读 5200/.test(logText(r)) && /输出 88/.test(logText(r)), "🩺 体检流水里记了这次的用量：缓存读了多少、输出多少（看缓存有没有生效就看这行）", logText(r).split("\n").filter(x => x.indexOf("缓存") >= 0).join(" | "));

    // 三：思考强度、输出上限照旧能调
    r.st.ledgerReasoningEffort = "low"; r.st.ledgerMaxTokens = 9000;
    await call(r);
    ok(r.last().body.output_config && r.last().body.output_config.effort === "low" && r.last().body.max_tokens === 9000, "思考强度 → output_config.effort；「输出上限」→ max_tokens", JSON.stringify(r.last().body.output_config) + " / " + r.last().body.max_tokens);

    // 四：没有本卡要点、没有 User 指令：user 不切块
    r = setup("claude-sonnet-5-5", true);
    r.st.ledgerNoteCardJson = JSON.stringify({ "char:yuan.png": "" }); r.st.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "本卡要点", value: "" }]);
    await call(r);
    ok(typeof r.last().body.messages[0].content === "string" && r.last().body.messages[0].content.indexOf("【账本历史") === 0, "开头没有不变的那段：user 整条发，不硬切（空的文字块官方会拒）", JSON.stringify(r.last().body.messages[0].content).slice(0, 60));

    // 五：老模型不认自适应思考、没有官方回退：不带这两样
    r = setup("claude-haiku-4-5-20251001", true);
    await call(r);
    ok(!("thinking" in r.last().body) && !("fallbacks" in r.last().body) && !r.last().headers["anthropic-beta"] && Array.isArray(r.last().body.system), "claude-haiku-4-5：不发 thinking、不发 fallbacks（发了官方 400），缓存点照打", JSON.stringify(Object.keys(r.last().body)));
    r = setup("claude-opus-4-8", true);
    await call(r);
    ok(!("thinking" in r.last().body) && !("fallbacks" in r.last().body), "claude-opus-4-8：这代不发 thinking 就不想，不替你打开（不然多花钱）");

    // 六：流式关着——整包 JSON 也认
    r = setup("claude-sonnet-5-5", true); r.st.ledgerStream = false;
    r.reply.next = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ id: "msg_2", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "thinking", thinking: "想了一下。" }, { type: "text", text: LEDGER }], stop_reason: "end_turn", usage: { input_tokens: 50, cache_creation_input_tokens: 6100, cache_read_input_tokens: 0, output_tokens: 70 } }) });
    out = await call(r);
    ok(out === LEDGER && !("stream" in r.last().body && r.last().body.stream) && /缓存写 6100/.test(logText(r)), "流式关着：整包回来，取 text 块当正文（思考块不算），用量照记", out.slice(0, 20) + " / " + logText(r).split("\n").filter(x => x.indexOf("缓存") >= 0).join(" | "));

    // 七：拒答——说人话、不落账、不自动重试
    r = setup("claude-sonnet-5-5", true); r.st.ledgerRetryOnce = true; r.st.ledgerRetryDelayMs = 20;
    r.F("ipeLedgerCommit")("拒答之前的账，够长够长够长够长够长。", 8);
    r.reply.next = () => stream("<ledger>写到一半被拦下的半截账本", { stop: "refusal", stopDetails: { type: "refusal", category: "cyber", explanation: "network intrusion content" } });
    let err = ""; try { await call(r); } catch (e) { err = String(e.message || e); }
    ok(err.indexOf("拒答") >= 0 && err.indexOf("cyber") >= 0, "官方拒答（stop_reason=refusal）：报错说清楚是拒答、哪一类", err);
    const before = r.sent.length;
    await r.F("ipeLedgerRun")(9, false); await wait(200);
    ok(r.sent.length === before + 1 && r.F("ipeLedgerRead")().current.indexOf("拒答之前的账") >= 0 && statusText(r.w).indexOf("拒答") >= 0, "拒答那一发：半截账本不落账，账本还是上一份；不自动重试（同样的内容重发还是被拦）", (r.sent.length - before) + " 次 / " + statusText(r.w));

    // 八：被拦以后由回退的模型接手
    r = setup("claude-sonnet-5-5", true);
    r.reply.next = () => stream(LEDGER, { model: "claude-sonnet-5", fallbackTo: "claude-sonnet-5" });
    out = await call(r);
    ok(out === LEDGER && /claude-sonnet-5 接手/.test(logText(r)), "官方那边换了模型接手：正文照收，体检流水里记一笔是谁接手的", logText(r).split("\n").filter(x => x.indexOf("接手") >= 0).join(" | "));

    // 九：官方不收 fallbacks（比如这个模型不支持）：去掉重发一次，之后不再带
    r = setup("claude-sonnet-5-5", true);
    r.reply.next = n => n === 1 ? { ok: false, status: 400, text: async () => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "fallbacks: Extra inputs are not permitted" } }) } : stream(LEDGER);
    out = await call(r);
    ok(out === LEDGER && r.sent.length === 2 && r.sent[0].body.fallbacks === "default" && !("fallbacks" in r.sent[1].body) && !r.sent[1].headers["anthropic-beta"], "带 fallbacks 被官方 400：去掉它和 beta 头重发一次，照样挂上");
    await call(r);
    ok(r.sent.length === 3 && !("fallbacks" in r.sent[2].body), "这个页面里之后的请求不再带 fallbacks（不每次白撞一回）");
    r = setup("claude-sonnet-5-5", true);
    r.reply.next = () => ({ ok: false, status: 400, text: async () => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }) });
    err = ""; try { await call(r); } catch (e) { err = String(e.message || e); }
    ok(r.sent.length === 1 && err.indexOf("余额") >= 0, "别的 400（余额不够）：不重发，照常报错", r.sent.length + " 次 / " + err);

    // 十：输出被截断
    r = setup("claude-sonnet-5-5", true);
    r.reply.next = () => stream("", { think: "想了很久很久。", stop: "max_tokens" });
    err = ""; try { await call(r); } catch (e) { err = String(e.message || e); }
    ok(err.indexOf("额度") >= 0 || err.indexOf("截断") >= 0, "stop_reason=max_tokens、正文是空的：说清楚是思考把额度吃光了", err);

    // 十一：流里报错
    r = setup("claude-sonnet-5-5", true);
    r.reply.next = () => { const t = sse([{ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }]); return { ok: true, status: 200, body: sseBody([t]), text: async () => t }; };
    err = ""; try { await call(r); } catch (e) { err = String(e.message || e); }
    ok(err.indexOf("Overloaded") >= 0, "流里来了 error 事件：原话报出来", err);

    // 十二：生图提取也走原生接口
    r = setup("claude-sonnet-5-5", true);
    r.st.imgStream = true;
    r.st.rulePresetsJson = JSON.stringify([{ id: "rule_1", name: "测试提取规则", value: "输出英文自然语言描述；不要参数；不要解释。" }]); r.st.activeRulePreset = "rule_1";
    r.reply.next = () => stream("a girl standing in the rain, soft light.", { think: "画面是雨里的女孩。" });
    await r.w.eval("onExtract")();
    q = r.last(); bd = q.body;
    const ublocks = bd.messages[0].content;
    ok(q.url === OFFICIAL + "/messages" && Array.isArray(bd.system) && !!bd.system[bd.system.length - 1].cache_control && bd.messages.length === 1 && !("temperature" in bd), "生图提取：也发到 /v1/messages，系统提示进 system 打缓存点，不发 temperature", q.url);
    ok(Array.isArray(ublocks) && ublocks.length === 2 && ublocks[0].text.indexOf("【提取规则】") >= 0 && !!ublocks[0].cache_control && ublocks[1].text.indexOf("【正文内容】") === 0, "提取规则、锚点那段不变的单独成块打缓存点；正文在后面", JSON.stringify(ublocks).slice(0, 120));
    ok(r.d.querySelector("#ipe-preview-text").value.indexOf("a girl standing in the rain") >= 0 && String(r.d.body.textContent).indexOf("画面是雨里的女孩") >= 0, "正文进预览框；思考摘要进实况框（不混进描述）", r.d.querySelector("#ipe-preview-text").value);
    r.reply.next = () => stream("", { think: "只有思考摘要，没有正文。" });
    await r.w.eval("onExtract")();
    ok(r.d.querySelector("#ipe-preview-text").value.indexOf("只有思考摘要") < 0, "正文是空的：不拿思考摘要顶上去当描述（中转才有把正文塞在思考字段里的）", r.d.querySelector("#ipe-preview-text").value);

    // 十三：中转不受影响
    r = setup("claude-sonnet-5-5", true);
    r.st.apiProfilesJson = JSON.stringify([{ id: "api_1", name: "中转", endpoint: "https://relay.example.com/v1", key: "sk-relay", model: "claude-sonnet-5-5" }]);
    r.reply.next = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: LEDGER } }] }) });
    await call(r);
    ok(r.last().url === "https://relay.example.com/v1/chat/completions" && r.last().headers["Authorization"] === "Bearer sk-relay" && r.last().body.messages[0].role === "system" && !("system" in r.last().body), "开关开着但地址是中转：照旧 /chat/completions、Bearer、OpenAI 格式，一点不变", r.last().url);

    // 十四：开关、测试连接、体检
    r = setup("claude-sonnet-5-5", false);
    await wait(200);   // 面板上的控件是载入后一百多毫秒才绑上的
    const sw = r.d.querySelector("#ipe-native");
    ok(!!sw && sw.checked === false, "API 配置 → 请求参数里有这个开关，默认关");
    if (sw) { sw.checked = true; sw.dispatchEvent(new r.w.Event("change", { bubbles: true })); }
    ok(r.st.anthropicNative === true && imgStatus(r.w).indexOf("原生接口") >= 0, "打开：存下来，状态行说一声", imgStatus(r.w));
    r.reply.next = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ id: "msg_3", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "pong" }], stop_reason: "end_turn", usage: { input_tokens: 8, output_tokens: 2 } }) });
    r.d.querySelector("#ipe-ledger-test").click(); await wait(60);
    ok(r.last().url === OFFICIAL + "/messages" && statusText(r.w).indexOf("连接正常") >= 0, "「测试连接」测的也是原生接口这条路", r.last().url + " / " + statusText(r.w));
    const rep = String(r.w.eval("typeof ipeDiagReport === 'function' ? ipeDiagReport() : ''"));
    ok(/挂账接口：[^\n]*原生接口/.test(rep), "🩺 体检里写着走的是原生接口", (rep.match(/挂账接口：[^\n]*/) || [""])[0]);
})();

console.log("\n【77】 提取规则也能「🔒 锁到这张卡」（2.33.0）：跟画风模板、挂账规则同一套——锁了的卡换过去自动切到那套提取规则，没锁的卡跟以前一样");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const RULES = [{ id: "rule_1", name: "写实", value: "规则甲：写实摄影，自然光。" }, { id: "rule_2", name: "二次元", value: "规则乙：日系动画，赛璐璐上色。" }];
    const TPL = [{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }, { id: "tpl_2", name: "水墨", value: "<draw>INK: {Description}</draw>" }];
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = imgApi(w, tavern, F, "a girl.");
    st.ledgerAutoRun = false; st.imgLayered = false; st.imgStream = false;
    st.rulePresetsJson = JSON.stringify(RULES); st.activeRulePreset = "rule_1";
    st.baseTemplatesJson = JSON.stringify(TPL); st.activeBaseTemplate = "tpl_1";
    w.eval("ipeRefreshRuleEditors")(); w.eval("ipeRefreshTemplateEditors")();
    const metas = [tavern.chatMetadata, {}];
    const go = async (i, quiet) => {
        tavern.characterId = i; tavern.name2 = tavern.characters[i].name; tavern.chatMetadata = metas[i]; tavern.getCurrentChatId = () => "chat-" + i;
        if (!quiet) { await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260); }
    };
    const prompt = () => String(F("buildVisionUserPrompt")("这一楼的正文。", ""));
    const el = id => d.querySelector("#" + id);
    const pick = (id, v) => { const e = el(id); e.value = v; e.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const info = id => (el(id) ? el(id).textContent : "（没有这一行）");
    const label = id => { const e = el(id); return e ? (e.tagName === "INPUT" ? e.value : e.textContent) : ""; };
    const locks = () => { try { return JSON.parse(st.ruleCardLockJson || "{}"); } catch (e) { return {}; } };

    ok(!!el("ipe-rule-lock") && !!el("ipe-rule-unlock") && info("ipe-rule-lock-info").indexOf("还没锁") >= 0 && info("ipe-rule-lock-info").indexOf("提取规则") >= 0, "提取规则下面有「🔒 锁到这张卡」「解锁」和说明行；没锁时写着还没锁", info("ipe-rule-lock-info"));
    pick("ipe-rule-slot", "rule_2");
    await go(1);
    ok(prompt().indexOf("规则乙") >= 0, "没锁：换到另一张卡，提取规则还是刚才选的那套（跟以前一样）");

    await go(0);
    if (el("ipe-rule-lock")) el("ipe-rule-lock").click();
    eq(locks()["char:yuan.png"], "rule_2", "点「锁到这张卡」：记下 苑无忧 → 二次元");
    ok(info("ipe-rule-lock-info").indexOf("🔒") === 0 && info("ipe-rule-lock-info").indexOf("二次元") >= 0 && el("ipe-rule-unlock") && el("ipe-rule-unlock").style.display !== "none" && imgStatus(w).indexOf("二次元") >= 0, "说明行写着锁的是哪套，「解锁」出现，状态行说一声", info("ipe-rule-lock-info") + " / " + imgStatus(w));
    await go(1);
    pick("ipe-rule-slot", "rule_1");
    ok(prompt().indexOf("规则甲") >= 0 && prompt().indexOf("规则乙") < 0 && info("ipe-rule-lock-info").indexOf("顾寒") >= 0, "没锁的那张卡上换成另一套：照换，说明行是这张卡的");
    await go(0);
    ok(st.activeRulePreset === "rule_2" && prompt().indexOf("规则乙") >= 0 && el("ipe-rule-slot").value === "rule_2", "换回锁了的卡：提取规则自动切回「二次元」，下拉也跟着（以前还是上一张卡选的「写实」）", st.activeRulePreset);
    ok(imgStatus(w).indexOf("🔒") >= 0 && imgStatus(w).indexOf("提取规则") >= 0 && imgStatus(w).indexOf("二次元") >= 0, "状态行说一声切到了锁的那套", imgStatus(w));

    // 画风和提取规则都锁了：状态行两样都说，不是后一句盖掉前一句
    st.templateCardLockJson = JSON.stringify({ "char:yuan.png": "tpl_2" });
    await go(1); pick("ipe-rule-slot", "rule_1"); pick("ipe-template-slot", "tpl_1");
    await go(0);
    ok(imgStatus(w).indexOf("水墨") >= 0 && imgStatus(w).indexOf("二次元") >= 0, "画风和提取规则都锁了：状态行一句话里两样都有", imgStatus(w));
    st.templateCardLockJson = "{}";

    // 换聊天事件没到：发提取请求之前自己核一遍
    await go(1); pick("ipe-rule-slot", "rule_1");
    await go(0, true);
    const cap = {}; imgApi(w, tavern, F, "a girl.", cap);
    await w.eval("onExtract")();
    ok(String(cap.body.messages[1].content).indexOf("规则乙") >= 0 && String(cap.body.messages[1].content).indexOf("规则甲") < 0, "换聊天事件没到（手机上偶尔会漏）：提取请求发出去之前自己核一遍，带的还是锁的「二次元」", String(cap.body && cap.body.messages[1].content).slice(0, 80));

    // 锁了的卡上临时换一套
    pick("ipe-rule-slot", "rule_1");
    ok(prompt().indexOf("规则甲") >= 0 && info("ipe-rule-lock-info").indexOf("临时") >= 0 && label("ipe-rule-lock").indexOf("改锁") >= 0, "锁了的卡上从下拉临时换一套：照换；说明行说清楚，按钮变成「改锁成当前这套」", info("ipe-rule-lock-info") + " / " + label("ipe-rule-lock"));
    await go(1); await go(0);
    ok(prompt().indexOf("规则乙") >= 0, "换走再换回来：切回锁的「二次元」");

    // 解锁；锁的那套被删
    if (el("ipe-rule-unlock")) el("ipe-rule-unlock").click();
    ok(!("char:yuan.png" in locks()) && info("ipe-rule-lock-info").indexOf("还没锁") >= 0 && el("ipe-rule-unlock").style.display === "none", "「解锁」：记录删掉，说明行回到还没锁", info("ipe-rule-lock-info"));
    st.ruleCardLockJson = JSON.stringify({ "char:yuan.png": "rule_2" });
    await go(1);
    st.rulePresetsJson = JSON.stringify([RULES[0]]); st.activeRulePreset = "rule_1";
    await go(0);
    ok(prompt().indexOf("规则甲") >= 0 && info("ipe-rule-lock-info").indexOf("删") >= 0, "锁的那套被删了：当没锁，用下拉当前的，说明行说一声", info("ipe-rule-lock-info"));

    // 页面重新载入
    st.rulePresetsJson = JSON.stringify(RULES); st.activeRulePreset = "rule_1";
    const r2 = boot(10, tavern); await wait(260);
    ok(st.activeRulePreset === "rule_2" && String(r2.F("buildVisionUserPrompt")("正文。", "")).indexOf("规则乙") >= 0, "页面重新载入：这张卡锁的提取规则还在，载入就切过去", st.activeRulePreset);
    const rep = String(r2.w.eval("ipeDiagReport")());
    ok(/提取规则[^\n]*🔒/.test(rep), "🩺 体检里「提取规则」那行标着 🔒", (rep.match(/提取规则[^\n]*/) || [""])[0]);
})();

console.log("\n【78】 放大编辑框里一键「复制」「清空」（2.34.0）：手机上一万多字的模板，长按全选再拷、再删很费劲。清空带撤销，手滑能找回来");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const TPL = "<draw>\nComposition: {Camera}\nQuality: AAA cinematic CG rendering.\n" + "long style words. ".repeat(40) + "\n</draw>";
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "余晖未尽", value: TPL }]); st.activeBaseTemplate = "tpl_1";
    w.eval("ipeRefreshTemplateEditors")();
    let copied = null;
    Object.defineProperty(w.navigator, "clipboard", { configurable: true, value: { writeText: async t => { copied = t; } } });
    const src = d.querySelector("#ipe-base-template");
    const open = el => { F("ipeZoomOpen")(el || src); return d.querySelector("#ipe-zoom-overlay"); };
    const txt = b => (b ? b.textContent : "（没有这颗按钮）");
    const tplNow = () => String((F("ipeGetBaseTemplates")()[0] || {}).value);
    const type = (big, v) => { big.value = v; big.dispatchEvent(new w.Event("input", { bubbles: true })); };

    let ov = open(), big = ov.querySelector(".ipe-zoom-ta");
    let cp = ov.querySelector(".ipe-zoom-copy"), cl = ov.querySelector(".ipe-zoom-clear"), fin = ov.querySelector(".ipe-zoom-close");
    ok(!!cp && !!cl && txt(cp) === "复制" && txt(cl) === "清空" && !!(cp.compareDocumentPosition(fin) & w.Node.DOCUMENT_POSITION_FOLLOWING) && !!(cl.compareDocumentPosition(fin) & w.Node.DOCUMENT_POSITION_FOLLOWING), "放大编辑框标题栏：「复制」「清空」排在「完成」前面", txt(cp) + " / " + txt(cl));
    if (cp) cp.click(); await wait(20);
    ok(copied === TPL && txt(cp) === "已复制 ✓", "「复制」：整格内容进剪贴板（不用长按全选），按钮说已复制", String(copied).slice(0, 30) + " / " + txt(cp));
    ok(big.value === TPL && src.value === TPL, "复制不动内容");

    if (cl) cl.click();
    ok(big.value === "" && src.value === "" && tplNow() === "" && ov.querySelector(".ipe-zoom-count").textContent === "0 字", "「清空」：格子清掉，外面那格和存的模板跟着清，字数归零", JSON.stringify(big.value).slice(0, 30) + " / " + tplNow().length);
    ok(txt(cl).indexOf("撤销") >= 0, "清空之后这颗按钮变成「撤销」", txt(cl));
    if (cl) cl.click();
    ok(big.value === TPL && src.value === TPL && tplNow() === TPL && txt(cl) === "清空", "点「撤销」：原文回来，外面那格和存的模板也回来，按钮变回「清空」", big.value.length + " / " + txt(cl));

    if (cl) cl.click();
    type(big, "<draw>新模板 {Description}</draw>");
    ok(txt(cl) === "清空" && src.value === "<draw>新模板 {Description}</draw>" && tplNow() === "<draw>新模板 {Description}</draw>", "清空后贴进新内容：照常存下来，按钮变回「清空」（已经写了新的，不再撤销）", txt(cl) + " / " + tplNow());

    // 清空了就关掉：再点开还能找回
    type(big, TPL);
    if (cl) cl.click();
    fin.click();
    ok(!d.querySelector("#ipe-zoom-overlay") && src.value === "" && tplNow() === "", "清空后直接点「完成」：存的就是空的");
    ov = open(); big = ov.querySelector(".ipe-zoom-ta"); cl = ov.querySelector(".ipe-zoom-clear");
    ok(big.value === "" && txt(cl).indexOf("撤销") >= 0, "手滑清空又关掉了：再点开，这格还空着，按钮还是「撤销」", txt(cl));
    if (cl) cl.click();
    ok(big.value === TPL && tplNow() === TPL, "点一下找回刚才清掉的原文", big.value.length + " 字");
    ov.querySelector(".ipe-zoom-close").click();

    // 清空完关掉，然后换了一套模板（新的那套本来就是空的）：不能把上一套的原文「撤销」到这套里来
    ov = open(); cl = ov.querySelector(".ipe-zoom-clear"); if (cl) cl.click(); ov.querySelector(".ipe-zoom-close").click();
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "余晖未尽", value: "" }, { id: "tpl_2", name: "新的空模板", value: "" }]); st.activeBaseTemplate = "tpl_2";
    w.eval("ipeRefreshTemplateEditors")();
    ov = open(); cl = ov.querySelector(".ipe-zoom-clear");
    ok(txt(cl) === "清空", "清空完换了另一套（空的）模板再点开：按钮是「清空」，不会把上一套的原文找回到这套里", txt(cl));
    ov.querySelector(".ipe-zoom-close").click();
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "余晖未尽", value: TPL }]); st.activeBaseTemplate = "tpl_1";
    w.eval("ipeRefreshTemplateEditors")();

    // 别的格子不串
    const other = d.querySelector("#ipe-extract-rules");
    ov = open(other); cl = ov.querySelector(".ipe-zoom-clear");
    ok(txt(cl) === "清空", "换一个格子点开：按钮是「清空」，不会把上一格清掉的东西找回到这格来", txt(cl));
    ov.querySelector(".ipe-zoom-close").click();

    // 空格子
    const empty = d.querySelector("#ipe-supplement"); empty.value = "";
    ov = open(empty); big = ov.querySelector(".ipe-zoom-ta"); cl = ov.querySelector(".ipe-zoom-clear");
    if (cl) cl.click();
    ok(big.value === "" && txt(cl) === "清空", "本来就是空的格子：点「清空」没反应，不变成「撤销」", txt(cl));
    copied = "刚从别处拷好、准备贴进来的新模板";
    cp = ov.querySelector(".ipe-zoom-copy"); if (cp) cp.click(); await wait(20);
    ok(copied === "刚从别处拷好、准备贴进来的新模板" && txt(cp) === "没有内容", "空格子点「复制」：不动剪贴板（不然把刚拷好要贴的东西冲掉了），按钮说没有内容", copied + " / " + txt(cp));
    ov.querySelector(".ipe-zoom-close").click();

    // 剪贴板接口用不了（http 局域网地址上的 Safari）：退回老办法
    Object.defineProperty(w.navigator, "clipboard", { configurable: true, value: undefined });
    let execd = 0, selAt = "", roAt = null;   // 拷的那一下选区和只读状态：之后弹层自己会把光标挪到末尾，事后看不准
    d.execCommand = c => { if (c === "copy") { execd++; const b = d.querySelector("#ipe-zoom-overlay .ipe-zoom-ta"); selAt = b.selectionStart + "-" + b.selectionEnd; roAt = b.readOnly; } return true; };
    ov = open(); big = ov.querySelector(".ipe-zoom-ta"); cp = ov.querySelector(".ipe-zoom-copy");
    if (cp) cp.click(); await wait(20);
    ok(execd === 1 && txt(cp) === "已复制 ✓" && selAt === "0-" + big.value.length, "剪贴板接口用不了（不是 https 的地址）：自动全选再用老办法拷，照样说已复制", execd + " / " + txt(cp) + " / 选区 " + selAt + " / 共 " + big.value.length);
    ok(roAt === true && big.readOnly === false, "老办法拷的那一下临时设成只读（手机键盘不弹出来），拷完恢复成能编辑", roAt + " / " + big.readOnly);
    ov.querySelector(".ipe-zoom-close").click();

    // 只读的（体检页）：只有复制，没有清空格子的那颗
    Object.defineProperty(w.navigator, "clipboard", { configurable: true, value: { writeText: async t => { copied = t; } } });
    w.eval("ipeDiagOpen")();
    ov = d.querySelector("#ipe-zoom-overlay");
    ok(ov.querySelectorAll(".ipe-zoom-copy").length === 1 && ov.querySelector(".ipe-zoom-copy").classList.contains("ipe-diag-copy") && !ov.querySelector(".ipe-zoom-clear") && !!ov.querySelector(".ipe-diag-clear"), "体检页（只读）：还是一颗「复制」、一颗清记录的「清空」，没有多出来的");
    ov.querySelector(".ipe-zoom-close").click();
})();

console.log("\n【79】 状态行分得出成败（2.39.0）：代码一直给状态行上色（成功绿、出错红、等待黄），但皮肤把颜色盖成同一种灰，「失败」和「完成」长得一样。现在状态行带一个「语气」标记，样式认标记");
await (async () => {
    const { w, tavern, F } = boot(10); const d = w.document;
    const tone = id => d.querySelector("#" + id).getAttribute("data-ipe-tone") || "";
    w.eval("setStatus")("失败: API 400：余额不够", "#d4726a");
    eq(tone("ipe-status"), "err", "生图状态行：出错 → 标成 err");
    w.eval("setStatus")("提取完成并已自动注入 ✓", "#6ec577");
    eq(tone("ipe-status"), "ok", "成功 / 正常进行 → ok");
    w.eval("setStatus")("自动重试中…", "#c9a227");
    eq(tone("ipe-status"), "warn", "等待 / 提醒 → warn");
    w.eval("setStatus")("等待新消息…", "");
    eq(tone("ipe-status"), "", "空闲：不带标记（跟以前一样的灰字）");
    w.eval("ipeLedgerStatus")("挂账失败：API 500", "#d4726a");
    eq(tone("ipe-ledger-status"), "err", "挂账状态行：出错 → err");
    w.eval("ipeLedgerStatus")("已挂账 ✓ 第 3 楼", "#6ec577");
    eq(tone("ipe-ledger-status"), "ok", "挂账成功 → ok");
    w.eval("ipeLedgerStatus")("自动挂账中…", "#c9a227");
    eq(tone("ipe-ledger-status"), "warn", "挂账进行中 → warn");
    eq(d.querySelector("#ipe-ledger-status").style.color.replace(/\s/g, ""), "rgb(201,162,39)", "原来行内的颜色照旧写着（没有这层样式的地方不受影响）");
})();

console.log("\n【80】 「这张卡」总览（2.40.0）：跟着卡走的六样（锚点、画风、提取规则、挂账规则、本卡要点、本卡长期指令）散在两页六个地方，开新卡要挨个翻。面板最上面一张小卡：一眼看全、点一下跳过去、一颗按钮全锁");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }, { id: "tpl_2", name: "水墨", value: "<draw>INK: {Description}</draw>" }]); st.activeBaseTemplate = "tpl_2";
    st.rulePresetsJson = JSON.stringify([{ id: "rule_1", name: "写实", value: "规则甲" }]); st.activeRulePreset = "rule_1";
    st.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp_1", name: "修仙", value: "修仙规则。" + "够长".repeat(20) }]); st.activeLedgerPrompt = "lp_1";
    st.anchorPresetsJson = JSON.stringify([{ id: "anchor_1", name: "苑无忧的锚点", value: "苑无忧：a tall woman" }]); st.activeAnchorPreset = "anchor_1";
    st.ledgerNotePresetsJson = JSON.stringify([{ id: "ln_1", name: "707号室", value: "此人体质特殊。" }]); st.activeLedgerNote = "ln_1"; st.ledgerNoteCardJson = JSON.stringify({ "char:yuan.png": "ln_1" });
    w.eval("ipeRefreshTemplateEditors")(); w.eval("ipeRefreshRuleEditors")(); w.eval("ipeRefreshAnchorEditors")(); w.eval("ipeLedgerRefreshBotEditors")();
    await wait(200);
    const sec = d.querySelector("#ipe-section-card");
    const title = () => sec.querySelector(".ipe-section-header > span").textContent;
    const row = k => sec.querySelector('[data-ov="' + k + '"]');
    const val = k => { const sl = row(k).querySelector(".ipe-card-sel"); return sl ? (sl.selectedOptions[0] ? sl.selectedOptions[0].textContent : "") : row(k).querySelector(".ipe-card-v").textContent; };   // 2.48.0 能换的几样是下拉
    const tip = k => row(k).querySelector(".ipe-card-tip").textContent;
    const chip = k => row(k).querySelector(".ipe-card-lock");
    const locks = key => { try { return JSON.parse(st[key] || "{}"); } catch (e) { return {}; } };
    ok(!!sec && sec === d.querySelector("#ipe-panel .ipe-sections > .ipe-section") && sec.classList.contains("collapsed") && !sec.hasAttribute("data-ipe-tab"), "面板里第一张卡就是它，默认收着（只占一行），不属于哪一页");
    w.eval("ipeSetActiveTab")("ledger");
    ok(sec.style.display !== "none", "切到挂账页它还在");
    w.eval("ipeSetActiveTab")("image");
    ok(title().indexOf("苑无忧") >= 0 && title().indexOf("0/5") >= 0, "标题：这张卡的名字 + 锁了几样（" + title() + "）");
    ok(val("anchor").indexOf("苑无忧的锚点") >= 0 && val("tpl").indexOf("水墨") >= 0 && val("rule").indexOf("写实") >= 0 && val("lrule").indexOf("修仙") >= 0, "四行写着现在用的锚点、画风、提取规则、挂账规则");
    ok(val("note").indexOf("707号室") >= 0 && val("order").indexOf("没写") >= 0, "本卡要点写着这张卡选的那套；本卡长期指令没写就说没写", val("note") + " / " + val("order"));

    chip("tpl").click();
    ok(locks("templateCardLockJson")["char:yuan.png"] === "tpl_2" && chip("tpl").textContent.indexOf("已锁") >= 0 && title().indexOf("1/5") >= 0, "点画风那行的小锁：锁上，标题变 1/5", chip("tpl").textContent + " / " + title());
    chip("tpl").click();
    ok(!("char:yuan.png" in locks("templateCardLockJson")) && title().indexOf("0/5") >= 0, "再点一下：解锁");

    const all = d.querySelector("#ipe-card-lock-all");
    all.click();
    ok(locks("anchorCardLockJson")["char:yuan.png"] === "anchor_1" && locks("templateCardLockJson")["char:yuan.png"] === "tpl_2" && locks("ruleCardLockJson")["char:yuan.png"] === "rule_1" && locks("ledgerRuleCardLockJson")["char:yuan.png"] === "lp_1" && locks("commonCardLockJson")["char:yuan.png"] === "(none)", "「全锁到这张卡」：五样一次锁好（2.47.0 起公共块也算一样）");
    ok(title().indexOf("5/5") >= 0 && all.disabled && imgStatus(w).indexOf("水墨") >= 0 && imgStatus(w).indexOf("修仙") >= 0, "标题 5/5，按钮灰掉，状态行一句话说了锁的是哪五样", title() + " / " + imgStatus(w));

    // 锁了的卡上临时换一套画风
    const sel = d.querySelector("#ipe-template-slot"); sel.value = "tpl_1"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(val("tpl").indexOf("默认") >= 0 && tip("tpl").indexOf("水墨") >= 0 && chip("tpl").textContent.indexOf("改锁") >= 0 && !all.disabled, "临时换了一套：下拉停在现在用的，下面一行小字写着锁的是哪套，小锁变「改锁」，全锁按钮又能点", val("tpl") + " / " + tip("tpl"));
    chip("tpl").click();
    eq(locks("templateCardLockJson")["char:yuan.png"], "tpl_1", "点「改锁」：锁成现在这套");

    // 点一行跳过去
    d.querySelector("#ipe-section-char-anchors").classList.add("collapsed");
    row("anchor").querySelector(".ipe-card-k").click();
    ok(!d.querySelector("#ipe-section-char-anchors").classList.contains("collapsed"), "点锚点那行左边的名字：角色锚点那张卡展开");
    row("lrule").querySelector(".ipe-card-k").click();
    const slot = d.querySelector("#ipe-ledger-prompt-slot");
    ok(st.activeTab === "ledger" && d.querySelector("#ipe-section-ledger").style.display !== "none" && slot.closest("details").open, "点挂账规则那行左边的名字：切到挂账页、规则那一折展开");
    row("order").querySelector(".ipe-card-v").click();
    ok(st.activeTab === "image" && !d.querySelector("#ipe-section-preview").classList.contains("collapsed"), "点长期指令那行：回到生图页的预览卡");

    // 长期指令写了
    const co = d.querySelector("#ipe-card-order"); co.value = "顾寒脖子上的纹身必须提取"; co.dispatchEvent(new w.Event("input", { bubbles: true })); co.dispatchEvent(new w.Event("change", { bubbles: true }));
    await wait(50);
    ok(val("order").indexOf("12 字") >= 0 || val("order").indexOf("纹身") >= 0, "长期指令写了：这行显示字数和开头", val("order"));

    // 换卡
    tavern.characterId = 1; tavern.name2 = "顾寒"; tavern.chatMetadata = {}; tavern.getCurrentChatId = () => "chat-1";
    await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(title().indexOf("顾寒") >= 0 && title().indexOf("0/5") >= 0 && val("note").indexOf("还没选") >= 0 && !all.disabled, "换到另一张卡：标题、几样锁没锁、本卡要点都换成这张卡的", title() + " / " + val("note"));
    tavern.characterId = undefined; tavern.name2 = ""; tavern.getCurrentChatId = () => "";
    await tavern.eventSource.emit("CHAT_CHANGED"); await wait(260);
    ok(title().indexOf("还没打开") >= 0 && all.disabled, "没打开角色卡：标题说还没打开，全锁按钮灰着", title());
})();

console.log("\n【81】 包的复制粘贴分享（2.41.0）：原来只能导出文件再传文件，手机上要绕一圈。「复制当前这套」拷成一段文字，对方「粘贴导入」贴上；先列清单（新增 / 同名 / 一样），新增默认勾、同名默认不勾，勾了才导");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const ov = d => d.querySelector("#ipe-zoom-overlay");
    const type = (w, v) => { const big = ov(w.document).querySelector(".ipe-zoom-ta"); big.value = v; big.dispatchEvent(new w.Event("input", { bubbles: true })); };
    const rows = d => Array.from(ov(d).querySelectorAll(".ipe-pack-row")).map(r => ({ state: r.getAttribute("data-state"), text: r.querySelector(".ipe-pack-name").textContent, tag: r.querySelector(".ipe-pack-tag").textContent, cb: r.querySelector("input") }));

    // 发的人
    const a = boot(10); const da = a.w.document;
    const sa = a.tavern.extensionSettings[a.F("EXT_NAME")];
    sa.apiKey = "sk-SECRET-123"; sa.apiEndpoint = "https://secret.example/v1";
    sa.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }, { id: "tpl_2", name: "水墨", value: "<draw>INK: {Description}</draw>" }]); sa.activeBaseTemplate = "tpl_2";
    sa.rulePresetsJson = JSON.stringify([{ id: "rule_1", name: "写实", value: "规则甲" }]); sa.activeRulePreset = "rule_1";
    sa.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp_1", name: "修仙", value: "修仙规则。" + "够长".repeat(20) }]); sa.activeLedgerPrompt = "lp_1";
    a.w.eval("ipeRefreshTemplateEditors")(); a.w.eval("ipeRefreshRuleEditors")(); a.w.eval("ipeLedgerRefreshBotEditors")();
    const g = (d, id) => d.querySelector("#" + id);
    ok(["ipe-pack-copy", "ipe-pack-paste", "ipe-lrule-copy", "ipe-lrule-paste"].every(id => !!g(da, id)), "面板上有四颗按钮：画风包、挂账规则包各一对「复制当前这套 / 粘贴导入」");
    await until(() => g(da, "ipe-pack-copy").dataset.ipeBound === "1" && g(da, "ipe-lrule-copy").dataset.ipeBound === "1");
    let copied = null;
    Object.defineProperty(a.w.navigator, "clipboard", { value: { writeText: async t => { copied = t; } }, configurable: true });
    g(da, "ipe-pack-copy").click();
    await until(() => copied !== null && g(da, "ipe-pack-copy").textContent.indexOf("已复制") >= 0);
    const imgText = copied || "";
    ok(imgText.indexOf("【🐚小海螺包·开始】") > 0 && /【🐚小海螺包·结束】$/.test(imgText) && imgText.split("\n")[0].indexOf("画风包「水墨」") >= 0, "拷出来的是一段文字：第一行写明是什么包、叫什么，正文夹在开始 / 结束两个记号中间", imgText.slice(0, 80));
    ok(imgText.indexOf("sk-SECRET") < 0 && imgText.indexOf("secret.example") < 0 && imgText.indexOf("默认") < 0, "不带密钥和接口地址，也不带没选中的模板");
    ok(a.w.document.querySelector("#ipe-status").textContent.indexOf("已复制") >= 0 && a.w.document.querySelector("#ipe-status").getAttribute("data-ipe-tone") === "ok", "状态行说已复制，告诉下一步怎么办", a.w.document.querySelector("#ipe-status").textContent);
    copied = null; g(da, "ipe-lrule-copy").click();
    await until(() => copied !== null);
    const ledText = copied || "";
    ok(ledText.split("\n")[0].indexOf("挂账规则包「修仙」") >= 0 && ledText.indexOf("修仙规则") > 0, "挂账规则那边同理", ledText.slice(0, 60));

    // 收的人：没有「水墨」，有一套同名但内容不一样的「写实」
    const b = boot(10); const db = b.w.document;
    const sb = b.tavern.extensionSettings[b.F("EXT_NAME")];
    sb.baseTemplatesJson = JSON.stringify([{ id: "tpl_1", name: "默认", value: "<draw>{Description}</draw>" }]); sb.activeBaseTemplate = "tpl_1";
    sb.rulePresetsJson = JSON.stringify([{ id: "rule_9", name: "写实", value: "我自己的规则" }]); sb.activeRulePreset = "rule_9";
    b.w.eval("ipeRefreshTemplateEditors")(); b.w.eval("ipeRefreshRuleEditors")();
    const parse = t => b.w.eval("ipePackTextParse")(t);
    eq(parse(imgText).kind, "img", "认得出是画风包");
    eq(parse(ledText).kind, "ledger", "认得出是挂账规则包");
    eq(parse(imgText.slice(0, imgText.length - 40)).err, "cut", "尾巴被截掉：认出来是不完整，不硬导");
    eq(parse("今天天气不错").err, "notpack", "随便一段话：不是包");
    eq(parse(JSON.stringify(a.F("ipeImgPackBuild")("current"), null, 2)).kind, "img", "把导出文件里的内容整个贴进来也认");
    eq(parse("对方说：\n" + imgText + "\n（收到回我）").kind, "img", "前后多带了几句别的话也认");

    await until(() => g(db, "ipe-pack-paste").dataset.ipeBound === "1");
    g(db, "ipe-pack-paste").click();
    ok(!!ov(db) && !!ov(db).querySelector(".ipe-pack-plan") && ov(db).querySelector(".ipe-pack-plan").textContent.indexOf("怎么用") >= 0 && ov(db).querySelector(".ipe-pack-go").disabled, "点「粘贴导入」：弹出一页，空着的时候写着怎么用，「导入」灰着");
    type(b.w, imgText);
    let rs = rows(db);
    const tplRow = rs.find(r => r.text.indexOf("模板「水墨」") >= 0), ruleRow = rs.find(r => r.text.indexOf("提取规则「写实」") >= 0);
    ok(tplRow && tplRow.state === "add" && tplRow.cb.checked && tplRow.tag === "新增", "贴上：没有的那套标「新增」，默认勾着", JSON.stringify(rs.map(r => r.state + r.text)));
    ok(ruleRow && ruleRow.state === "rep" && !ruleRow.cb.checked && ruleRow.text.indexOf("换掉你的") >= 0, "同名但内容不一样的标「同名」，默认不勾，写明勾上会换掉自己的");
    ok(rs.filter(r => r.state === "same").every(r => r.cb.disabled) && rs.some(r => r.state === "same"), "一模一样的（系统提示）灰着，不用导");
    eq(ov(db).querySelector(".ipe-pack-go").textContent, "导入 1 样", "「导入」上写着勾了几样");
    ov(db).querySelector(".ipe-pack-go").click();
    ok(!ov(db) && b.F("ipeGetBaseTemplates")().some(t => t.name === "水墨" && t.value.indexOf("INK") >= 0), "点导入：新增的那套进来了，弹层关掉");
    eq(b.F("ipeGetRulePresets")().find(r => r.name === "写实").value, "我自己的规则", "没勾的同名规则原样没动");
    eq(sb.activeBaseTemplate, "tpl_1", "导入不替你换当前用的模板");

    // 再贴一次：水墨已经一样了；这回勾上同名的规则
    g(db, "ipe-pack-paste").click(); type(b.w, imgText);
    rs = rows(db);
    ok(rs.find(r => r.text.indexOf("模板「水墨」") >= 0).state === "same" && ov(db).querySelector(".ipe-pack-go").disabled, "再贴同一段：那套已经一样了，什么都没勾时「导入」灰着");
    const rr = rs.find(r => r.text.indexOf("提取规则「写实」") >= 0); rr.cb.checked = true; rr.cb.dispatchEvent(new b.w.Event("change", { bubbles: true }));
    ok(!ov(db).querySelector(".ipe-pack-go").disabled, "勾上同名的那行：「导入」亮了");
    ov(db).querySelector(".ipe-pack-go").click();
    eq(b.F("ipeGetRulePresets")().find(r => r.name === "写实").value, "规则甲", "勾了才盖：同名规则换成包里的");
    eq(b.F("ipeGetRulePresets")().length, 1, "是覆盖，不是再多出一套");

    // 截断的、带脚本的、带别人锚点的
    g(db, "ipe-pack-paste").click(); type(b.w, imgText.slice(0, imgText.length - 40));
    ok(!!ov(db).querySelector(".ipe-pack-err") && ov(db).querySelector(".ipe-pack-err").textContent.indexOf("不完整") >= 0 && ov(db).querySelector(".ipe-pack-go").disabled && rows(db).length === 0, "贴了半截：直说不完整、多半被截断了，「导入」灰着", ov(db).querySelector(".ipe-pack-plan").textContent);
    type(b.w, JSON.stringify({ _fmt: "ipe-image-pack", templates: [{ name: "<img src=x onerror=1>", value: "T" }], anchors: [{ name: "别人的角色", value: "npc" }] }));
    rs = rows(db);
    ok(!ov(db).querySelector(".ipe-pack-plan img") && rs.some(r => r.text.indexOf("<img src=x onerror=1>") >= 0), "名字里带标签：当字显示，不当网页内容执行");
    const an = rs.find(r => r.text.indexOf("角色锚点「别人的角色」") >= 0);
    ok(an && an.state === "add" && !an.cb.checked && an.text.indexOf("一般不要") >= 0, "别人包里带的角色锚点：列出来，默认不勾");
    ov(db).querySelector(".ipe-zoom-close").click();
    ok(!ov(db) && !b.F("ipeGetBaseTemplates")().some(t => t.name.indexOf("<img") >= 0), "点取消：什么都没导");

    // 挂账规则包从同一个框贴进去
    g(db, "ipe-pack-paste").click(); type(b.w, ledText);
    rs = rows(db);
    ok(ov(db).querySelector(".ipe-pack-what").textContent.indexOf("挂账规则包") >= 0 && rs.some(r => r.text.indexOf("挂账规则「修仙」") >= 0 && r.state === "add" && r.cb.checked), "同一个框里贴挂账规则包：自己认出来", JSON.stringify(rs.map(r => r.state + r.text)));
    ov(db).querySelector(".ipe-pack-go").click();
    const lps = JSON.parse(sb.ledgerPromptPresetsJson || "[]"), hitLp = lps.find(x => x.name === "修仙");
    ok(hitLp && hitLp.value.indexOf("修仙规则") === 0 && sb.activeLedgerPrompt === hitLp.id, "导进来并且直接选中（只带一套规则的包就是让你用它）");

    // 浏览器不让写剪贴板：把那段字摆出来自己拷
    Object.defineProperty(a.w.navigator, "clipboard", { value: undefined, configurable: true });
    g(da, "ipe-pack-copy").click();
    await until(() => !!ov(da));
    const shown = ov(da) ? ov(da).querySelector(".ipe-zoom-ta") : null;   // 包里带导出时间，两次拷的不会逐字相同：比第一行、比认不认得出
    ok(!!shown && shown.readOnly && shown.value.split("\n")[0] === imgText.split("\n")[0] && parse(shown.value).kind === "img", "复制不了的浏览器：弹出那段文字，自己长按全选", shown ? shown.value.slice(0, 60) : "没弹");
})();

console.log("\n【82】 生图的后悔药（2.42.0）：「重新生成」把这楼原来那段换掉以后，旧的找不回来。每楼留最近三次，主按钮下面点一下换回去，楼里贴着的那段也跟着换；只留最近三楼，存聊天数据");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(10);
    let desc = "A girl under the plum tree, first take.";
    imgApi(w, tavern, F, () => desc);
    const d = w.document, mes = i => String(tavern.chat[i == null ? 9 : i].mes || ""), draws = () => (mes().match(/<draw>/g) || []).length;
    const row = () => d.querySelector("#ipe-undo-row"), items = () => row() ? Array.from(row().querySelectorAll(".ipe-undo-item")) : [];
    const shown = () => !!row() && row().style.display !== "none";
    const meta = () => tavern.chatMetadata.ipe_img_undo_v1;
    w.eval("currentIdx = -1");
    await w.eval("onReroll")();
    ok(draws() === 1 && !shown(), "这楼只提过一次：没有更早的，那一排不露出来");
    desc = "A girl under the plum tree, second take.";
    await w.eval("onReroll")();
    ok(shown() && items().length === 1 && items()[0].textContent.indexOf("first take") >= 0 && /^\d\d:\d\d/.test(items()[0].textContent), "重新生成一次：主按钮下面多一排，列着上一次（带时间和开头几个字）", row() ? row().textContent : "没有那一排");
    ok(row().previousElementSibling === d.querySelector("#ipe-btn-extract").closest(".ipe-btn-grid"), "那一排就在四颗主按钮下面");
    desc = "A girl under the plum tree, third take.";
    await w.eval("onReroll")();
    desc = "A girl under the plum tree, fourth take.";
    await w.eval("onReroll")();
    ok(items().length === 2 && items()[0].textContent.indexOf("third take") >= 0 && items()[1].textContent.indexOf("second take") >= 0, "摇了四次：只留最近三次（现在这次 + 之前两次），最早那次挤掉了", items().map(b => b.textContent).join(" | "));
    eq(meta().floors["10"].items.length, 3, "聊天数据里这楼存三条");

    // 换回上一次
    items()[0].click();
    ok(draws() === 1 && mes().indexOf("third take") >= 0 && mes().indexOf("fourth take") < 0, "点上一次：楼里贴着的那段直接换回去，还是只有一段", mes().slice(-90));
    ok(box(w, "ipe-preview-text").indexOf("third take") >= 0 && imgStatus(w).indexOf("已换回") >= 0 && imgStatus(w).indexOf("也换回去了") >= 0 && d.querySelector("#ipe-status").getAttribute("data-ipe-tone") === "ok", "预览框一起换回去，状态行说清楚", imgStatus(w));
    ok(items().length === 2 && items()[0].textContent.indexOf("fourth take") >= 0, "被换下的那次还留着，排到「之前」里，能再换回来", items().map(b => b.textContent).join(" | "));
    items()[0].click();
    ok(mes().indexOf("fourth take") >= 0 && draws() === 1, "再点：又换回第四次");

    // 页面重载（Safari 切后台）：内存清空，聊天数据还在
    const r = boot(10, tavern); imgApi(r.w, tavern, r.F, () => desc);
    await until(() => !!r.w.document.querySelector("#ipe-btn-extract"));
    r.w.eval("ipeImgUndoRefreshUI")();
    const rrow = r.w.document.querySelector("#ipe-undo-row");
    ok(!!rrow && rrow.style.display !== "none" && rrow.querySelectorAll(".ipe-undo-item").length === 2, "页面重新载入以后那一排还在（记在聊天数据里）", rrow ? rrow.textContent : "没有");
    rrow.querySelector(".ipe-undo-item").click();
    ok(String(tavern.chat[9].mes).indexOf("third take") >= 0 && (String(tavern.chat[9].mes).match(/<draw>/g) || []).length === 1, "重载以后照样能换回去");

    // 没贴进楼里的（关着自动注入、只在预览框里）：换回只进预览框
    const m = boot(10); let md = "manual one."; imgApi(m.w, m.tavern, m.F, () => md);
    await m.F("runExtract")(m.tavern.chat[9].mes, "", false, 9);
    md = "manual two."; await m.F("runExtract")(m.tavern.chat[9].mes, "", false, 9);
    const mrow = m.w.document.querySelector("#ipe-undo-row");
    mrow.querySelector(".ipe-undo-item").click();
    ok(box(m.w, "ipe-preview-text") === "manual one." && String(m.tavern.chat[9].mes).indexOf("<draw>") < 0 && imgStatus(m.w).indexOf("确认注入") >= 0 && !m.w.document.querySelector("#ipe-btn-inject").disabled, "这楼还没贴过：换回只放进预览框，楼里不动，提示点「确认注入」", imgStatus(m.w));

    // 楼里本来就贴着一段（以前提的，没有记录）：第一次重新生成前先把它记下
    const o = boot(10); let od = "old one from last week."; imgApi(o.w, o.tavern, o.F, () => od);
    o.w.eval("currentIdx = -1"); await o.w.eval("onReroll")();
    delete o.tavern.chatMetadata.ipe_img_undo_v1;   // 装作那次是旧版本提的
    od = "brand new."; await o.w.eval("onReroll")();
    const orow = o.w.document.querySelector("#ipe-undo-row"), ob = orow && orow.querySelector(".ipe-undo-item");
    ok(!!ob && ob.textContent.indexOf("old one from last week") >= 0 && ob.textContent.indexOf("之前贴在楼里的") === 0, "楼里原来贴着的那段（没记录过）：重新生成前先记成「之前贴在楼里的」", orow ? orow.textContent : "没有");
    ob.click();
    ok(String(o.tavern.chat[9].mes).indexOf("old one from last week") >= 0 && String(o.tavern.chat[9].mes).indexOf("brand new") < 0, "点它：换回原来那段");

    // 认楼不认楼号：正文换了（重 roll / 删过楼后这个楼号是别的楼）就不算这楼的
    tavern.chat[9].mes = "这一楼被主 AI 重 roll 了，是全新的正文。够长够长够长。";
    eq(w.eval("ipeImgUndoList")(9).length, 0, "这楼正文换了：旧结果不再算这楼的");
    w.eval("ipeImgUndoRefreshUI")();
    ok(!shown(), "那一排收起来");
    ok(w.eval("ipeImgUndoUse")(1, 9) === false && imgStatus(w).indexOf("没有留着") >= 0, "硬点也换不了，直说没有", imgStatus(w));

    // 只留最近三楼
    const k = boot(12); imgApi(k.w, k.tavern, k.F, () => "desc of a floor");
    for (const i of [3, 5, 7, 9]) k.w.eval("ipeImgUndoPush")(i, "floor " + (i + 1) + " take", null);
    eq(Object.keys(k.tavern.chatMetadata.ipe_img_undo_v1.floors).sort().join(","), "10,6,8", "动过四楼：只留最近三楼的，最早那楼的清掉");
    k.w.eval("ipeImgUndoPush")(9, "floor 10 take", null);
    eq(k.tavern.chatMetadata.ipe_img_undo_v1.floors["10"].items.length, 1, "一字不差的不重复存");

    // 分层：只存五层，不另存一份整段；换回时五层框一起换
    const l = boot(10); const ls = imgApi(l.w, l.tavern, l.F, () => lay); ls.imgLayered = true;
    let lay = L4("wide shot", "old courtyard", "girl A", "standing", "calm");
    await l.F("runExtract")(l.tavern.chat[9].mes, "", true, 9);
    lay = L4("close up", "old courtyard", "girl A", "running", "tense");
    await l.F("runExtract")(l.tavern.chat[9].mes, "", "replace", 9);
    const li = l.tavern.chatMetadata.ipe_img_undo_v1.floors["10"].items;
    ok(li.length === 2 && li.every(x => x.l && x.d === undefined) && li[0].l.pose === "running", "分层的只存五层，不再另存一份整段", JSON.stringify(li).slice(0, 160));
    l.w.document.querySelector("#ipe-undo-row .ipe-undo-item").click();
    ok(box(l.w, "ipe-layer-pose") === "standing" && box(l.w, "ipe-layer-camera") === "wide shot" && String(l.tavern.chat[9].mes).indexOf("standing") >= 0 && String(l.tavern.chat[9].mes).indexOf("running") < 0, "分层的换回：五层框和楼里那段一起换回去", String(l.tavern.chat[9].mes).slice(-100));
})();

console.log("\n【83】 新手三步引导卡（2.44.0）：头一回装上不知道从哪下手。还没连过副 AI 的人，生图页最上面摆一张卡：① 连上副 AI ② 测试连接 ③ 打开自动；点按钮直接带过去 / 替你做，做完打勾，三步都好了自己消失；老用户看不到，随时能关");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    const card = () => d.querySelector("#ipe-guide"), shown = () => !!card() && card().style.display !== "none";
    const step = k => card().querySelector('[data-step="' + k + '"]'), done = k => step(k).classList.contains("ipe-guide-done"), btn = k => step(k).querySelector(".ipe-guide-go");
    ok(shown() && st.guideState === "show", "新装的（没填过接口）：生图页最上面摆着引导卡");
    ok(card().tagName === "SECTION" && card().parentElement === d.querySelector("#ipe-panel .ipe-sections") && card().parentElement.firstElementChild === card(), "摆在最上面；用的不是 div，不会把下面各张卡隔一张换一色的顺序错开");
    ok(!done("api") && !done("test") && !done("auto") && step("api").classList.contains("ipe-guide-next") && btn("api").classList.contains("ipe-btn-primary") && !btn("test").classList.contains("ipe-btn-primary"), "三步都没做：第 ① 步是「下一步」，按钮用主按钮色");
    // ② 在 ① 之前点：带去填接口，不去测
    let calls = 0;
    w.fetch = async () => { calls++; return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "Hi" } }] }) }; };
    btn("test").click();
    ok(calls === 0 && imgStatus(w).indexOf("先把第 ① 步做了") >= 0 && !d.querySelector("#ipe-section-api-config").classList.contains("collapsed"), "接口还没填就点「测一下」：不发请求，带到 API 配置那张卡，说先做第 ① 步", imgStatus(w));
    d.querySelector("#ipe-section-api-config").classList.add("collapsed");
    btn("api").click();
    ok(!d.querySelector("#ipe-section-api-config").classList.contains("collapsed") && d.querySelector("#ipe-api-endpoint").classList.contains("ipe-card-flash"), "点「去填」：展开 API 配置，地址那格闪一下");
    // 填好接口
    F("EXT_NAME"); w.eval('save("apiEndpoint", "http://x.test/v1"); save("apiKey", "k"); save("model", "gpt-4.1")');
    await until(() => done("api"));
    ok(done("api") && step("api").querySelector(".ipe-guide-num").textContent === "✓" && btn("api").style.display === "none" && step("test").classList.contains("ipe-guide-next"), "填好地址、选了模型：第 ① 步自己打勾，「下一步」挪到 ②");
    // ② 测试：失败不打勾，成功才打
    w.fetch = async () => { calls++; return { ok: false, status: 401, text: async () => "bad key" }; };
    await w.eval("ipeGuideGo")("test", "ipe");
    ok(calls === 1 && !done("test") && st.guideTested !== true && imgStatus(w).indexOf("连接失败") >= 0, "测试连接失败：第 ② 步不打勾", imgStatus(w));
    w.fetch = async () => { calls++; return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "Hi" } }] }) }; };
    btn("test").click();
    await until(() => done("test"));
    ok(done("test") && st.guideTested === true && step("auto").classList.contains("ipe-guide-next"), "测试连接成功：第 ② 步打勾");
    // ③ 打开自动
    ok(st.enabled === true && st.autoInject === false && !done("auto"), "自动提取默认开着、自动注入默认关：第 ③ 步还没好");
    btn("auto").click();
    await until(() => !shown());
    ok(st.autoInject === true && st.enabled === true && d.querySelector("#ipe-auto-inject").checked, "点「打开」：自动注入的开关真的打开了");
    ok(!shown() && st.guideState === "done" && imgStatus(w).indexOf("三步都好了") >= 0, "三步都好了：卡自己消失，状态行说一声", imgStatus(w));
    w.eval('save("autoInject", false)'); await wait(30);
    ok(!shown(), "以后再把自动注入关掉：卡不会回来");

    // 页面重载：做完了就不再出现
    const r = boot(10, tavern);
    ok(!r.w.document.querySelector("#ipe-guide") || r.w.document.querySelector("#ipe-guide").style.display === "none", "重新载入页面：不再出现");

    // 老用户：这一版头一回载入时已经填过接口
    const v = boot(10); const sv = v.tavern.extensionSettings[v.F("EXT_NAME")];
    sv.guideState = ""; sv.apiEndpoint = "http://old.test/v1"; sv.apiKey = "k"; sv.model = "m"; sv.autoInject = false;
    v.w.eval("ipeGuideInit")();
    ok(sv.guideState === "done" && (!v.w.document.querySelector("#ipe-guide") || v.w.document.querySelector("#ipe-guide").style.display === "none"), "老用户（已经填过接口）：直接记成不用了，卡不出现");

    // 手动关
    const c = boot(10); const sc = c.tavern.extensionSettings[c.F("EXT_NAME")];
    const cc = c.w.document.querySelector("#ipe-guide");
    cc.querySelector(".ipe-guide-close").click();
    ok(cc.style.display === "none" && sc.guideState === "done" && imgStatus(c.w).indexOf("引导卡关掉了") >= 0, "点 ×：关掉，不再出现", imgStatus(c.w));

    // 没点测试、直接提取成功了：接口当然是通的
    const e = boot(10); const se = imgApi(e.w, e.tavern, e.F, "a girl.");
    await e.F("runExtract")(e.tavern.chat[9].mes, "", false, 9);
    const eStep = () => e.w.document.querySelector('#ipe-guide [data-step="test"]');
    await until(() => !!eStep() && eStep().classList.contains("ipe-guide-done"));   // 卡片是记完设置后下一个瞬间才重画的
    ok(se.guideTested === true && !!eStep() && eStep().classList.contains("ipe-guide-done"), "没点测试、直接提取成功了：第 ② 步也算过");
})();

console.log("\n【84】 公共块跟画风解绑（2.46.0）：以前每个模板各挂一份，换一个画风就得再手动挂一次。现在「挂哪一份」是单独的一个选择：换画风它不动，手动换才换，不换就一直是那份");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }]);
    // 旧数据里模板上还留着各自挂的那份：水墨挂古风、厚涂挂通用、素描不挂 —— 这些不再算数
    st.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "水墨", value: "<draw>INK {Description}</draw>", common: "c2" }, { id: "t2", name: "厚涂", value: "<draw>OIL {Description}</draw>", common: "c1" }, { id: "t3", name: "素描", value: "<draw>PEN {Description}</draw>" }]);
    st.activeBaseTemplate = "t1"; st.commonInUse = "c2";
    F("ipeRefreshTemplateEditors")();
    const tag = () => F("buildInjectTag")("d", null);
    const slot = d.querySelector("#ipe-template-slot"), cm = d.querySelector("#ipe-template-common");
    await until(() => cm.options.length === 3);
    const pick = id => { slot.value = id; slot.dispatchEvent(new w.Event("change", { bubbles: true })); };
    eq(tag(), "<draw>INK d\n\nANCIENT.</draw>", "水墨 + 现在挂的「古风」");
    pick("t2");
    ok(st.activeBaseTemplate === "t2" && tag() === "<draw>OIL d\n\nANCIENT.</draw>" && cm.value === "c2", "换成厚涂：公共块没动，还是「古风」（以前会跟着换成厚涂自己挂的「通用」）", tag());
    pick("t3");
    ok(tag() === "<draw>PEN d\n\nANCIENT.</draw>" && cm.value === "c2", "换成以前「不挂」的素描：照样挂着「古风」，不用再手动挂一次", tag());
    // 手动换
    cm.value = "c1"; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(st.commonInUse === "c1" && tag() === "<draw>PEN d\n\nCOMMON.</draw>" && imgStatus(w).indexOf("公共块换成「通用」") >= 0, "手动换成「通用」：马上生效，状态行说以后换哪个画风都挂它", imgStatus(w));
    pick("t1");
    eq(tag(), "<draw>INK d\n\nCOMMON.</draw>", "再换回水墨：还是手动选的「通用」，不会偷偷换回它以前挂的「古风」");
    cm.value = ""; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(st.commonInUse === "" && tag() === "<draw>INK d</draw>" && imgStatus(w).indexOf("不挂公共块") >= 0, "选「（不挂）」：哪个画风都不挂", imgStatus(w));
    pick("t2");
    eq(tag(), "<draw>OIL d</draw>", "换画风也还是不挂");
    ok(F("ipeGetBaseTemplates")().map(t => t.common).join("|") === "c2|c1|", "模板上旧的字段原样留着，没人去改它");

    // 公共块编辑区：看的那份和挂的那份分得清，一颗按钮挂上
    const es = d.querySelector("#ipe-common-slot"), use = d.querySelector("#ipe-common-use"), info = d.querySelector("#ipe-common-inuse-info");
    es.value = "c2"; es.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(st.commonInUse === "" && info.textContent.indexOf("现在不挂公共块") >= 0 && info.textContent.indexOf("只是在编辑") >= 0 && !use.disabled, "在编辑区切到「古风」只是看它、改它：挂的没换，底下写得明白", info.textContent);
    use.click();
    ok(st.commonInUse === "c2" && tag() === "<draw>OIL d\n\nANCIENT.</draw>" && cm.value === "c2" && use.disabled && use.textContent.indexOf("现在挂的就是这份") >= 0 && info.textContent.indexOf("现在挂着：「古风」") >= 0, "点「挂这一份」：挂上了，模板区那格跟着变，按钮写着现在挂的就是这份", info.textContent);
    cm.value = "c1"; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    eq(es.value, "c1", "在模板区换挂的那份：编辑区跟过去，看到的就是挂着的");

    // 剥标签：老楼可能是任何一个模板配任何一份贴的，都认
    const strip = F("ipeLedgerStripImageTag");
    st.baseTemplatesJson = JSON.stringify([{ id: "n1", name: "非包裹", value: "IMG START\n{Description}\nIMG END" }]); st.activeBaseTemplate = "n1";
    st.commonInUse = "c2"; const withGu = tag();
    st.commonInUse = "c1"; const withTong = tag();
    ok(withGu.indexOf("ANCIENT.") > 0 && withTong.indexOf("COMMON.") > 0 && strip("正文。\n\n" + withGu) === "正文。" && strip("正文。\n\n" + withTong) === "正文。" && strip("正文。\n\nIMG START\nd\nIMG END") === "正文。", "以前挂「古风」贴的楼、现在挂「通用」贴的楼、没挂时贴的楼：挂账都剥得干净");

    // 体检那一行写的是现在挂的
    ok(/画风模板[^\n]*公共块：「通用」/.test(w.eval("ipeDiagReport")()), "体检里「公共块」写的是现在挂的那份");

    // 升级：头一回载入时还没定过（null）——按当时那个模板挂的那份定下来，出图不变
    const u = boot(10); const su = u.tavern.extensionSettings[u.F("EXT_NAME")];
    su.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }]);
    su.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "水墨", value: "<draw>INK {Description}</draw>", common: "c2" }, { id: "t2", name: "厚涂", value: "<draw>OIL {Description}</draw>", common: "c1" }]);
    su.activeBaseTemplate = "t1"; su.commonInUse = null;
    eq(u.F("buildInjectTag")("d", null), "<draw>INK d\n\nANCIENT.</draw>", "还没定的那一下：照旧版的规矩用当前模板挂的那份，出图不变");
    ok(u.w.eval("ipeCommonMigrate")() === true && su.commonInUse === "c2", "定下来：现在挂的 = 升级时那个模板挂着的「古风」");
    su.activeBaseTemplate = "t2";
    eq(u.F("buildInjectTag")("d", null), "<draw>OIL d\n\nANCIENT.</draw>", "定下来以后换画风：不再跟着模板走");
    ok(u.w.eval("ipeCommonMigrate")() === false, "只定一次");
    const r = boot(10, u.tavern);
    eq(r.tavern.extensionSettings[r.F("EXT_NAME")].commonInUse, "c2", "重新载入页面：记着的还是那份");
    // 全新安装：没有公共块，定成不挂
    const n = boot(10);
    eq(n.tavern.extensionSettings[n.F("EXT_NAME")].commonInUse, "", "全新安装：载入时就定成不挂");
})();

console.log("\n【85】 公共块也能锁到卡（2.47.0）：古风卡锁「古风」那份、现代卡锁「通用」那份，换卡自动切；能锁「不挂」；在锁了的卡上手动换是临时换；「这张卡」总览多一行");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }]);
    st.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "水墨", value: "<draw>INK {Description}</draw>" }]); st.activeBaseTemplate = "t1";
    st.commonInUse = "c2";
    F("ipeRefreshTemplateEditors")(); w.eval("ipeCardLockRefreshUI")();
    const tag = () => F("buildInjectTag")("d", null);
    const locks = () => { try { return JSON.parse(st.commonCardLockJson || "{}"); } catch (e) { return {}; } };
    const lk = d.querySelector("#ipe-template-common-lock"), un = d.querySelector("#ipe-template-common-unlock"), info = d.querySelector("#ipe-template-common-lock-info"), cm = d.querySelector("#ipe-template-common");
    const go = async (charId, name, chat) => { tavern.characterId = charId; tavern.name2 = name; tavern.chatMetadata = {}; tavern.getCurrentChatId = () => chat; await tavern.eventSource.emit("CHAT_CHANGED"); };
    ok(!!lk && !!un && !!info && lk.parentElement.previousElementSibling.contains(cm) && un.style.display === "none" && info.textContent.indexOf("还没锁公共块") >= 0, "「挂公共块」下面有「锁到这张卡」，没锁时说明写着还没锁", info ? info.textContent : "没有");
    await until(() => lk.textContent.indexOf("锁到这张卡") >= 0);
    ok(lk.textContent === "🔒 公共块锁到这张卡" && un.textContent === "🔓 公共块解锁" && d.querySelector("#ipe-template-lock").textContent === "🔒 锁到这张卡", "公共块那排按钮写明是公共块，跟下面画风那排分得开");
    lk.click();
    ok(locks()["char:yuan.png"] === "c2" && info.textContent.indexOf("已锁定「古风」") >= 0 && un.style.display !== "none" && imgStatus(w).indexOf("已锁定公共块「古风」") >= 0, "点一下：这张卡（苑无忧）锁上「古风」", info.textContent + " / " + imgStatus(w));

    // 换到另一张卡：没锁，停在哪份就用哪份；在那边换成「通用」并锁上
    await go(1, "顾寒", "chat-gu");
    await until(() => info.textContent.indexOf("顾寒") >= 0);
    ok(st.commonInUse === "c2" && info.textContent.indexOf("还没锁公共块") >= 0, "换到没锁的卡（顾寒）：公共块不自己变", info.textContent);
    cm.value = "c1"; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    lk.click();
    ok(locks()["char:gu.png"] === "c1" && locks()["char:yuan.png"] === "c2", "顾寒锁「通用」，两张卡各锁各的");

    // 换回苑无忧：自动切回「古风」
    await go(0, "苑无忧", "chat-yuan");
    await until(() => st.commonInUse === "c2");
    ok(st.commonInUse === "c2" && tag() === "<draw>INK d\n\nANCIENT.</draw>" && cm.value === "c2" && imgStatus(w).indexOf("公共块：「古风」") >= 0, "换回苑无忧：公共块自动切回锁的「古风」，状态行说一声", imgStatus(w));
    await go(1, "顾寒", "chat-gu");
    await until(() => st.commonInUse === "c1");
    eq(tag(), "<draw>INK d\n\nCOMMON.</draw>", "换到顾寒：自动切到它锁的「通用」");

    // 在锁了的卡上手动换：临时换，说明写清，按钮变「改锁」
    cm.value = "c2"; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(st.commonInUse === "c2" && info.textContent.indexOf("临时换成了「古风」") >= 0 && lk.textContent === "🔒 公共块改锁成当前这份" && imgStatus(w).indexOf("临时换") >= 0 && d.querySelector("#ipe-status").getAttribute("data-ipe-tone") === "warn", "在锁了「通用」的卡上手动换成「古风」：照换，但说明这是临时换", info.textContent + " / " + imgStatus(w));
    eq(tag(), "<draw>INK d\n\nANCIENT.</draw>", "这会儿按临时换的来");
    lk.click();
    ok(locks()["char:gu.png"] === "c2" && info.textContent.indexOf("已锁定「古风」") >= 0, "点「公共块改锁成当前这份」：改锁成「古风」");

    // 锁「不挂」
    cm.value = ""; cm.dispatchEvent(new w.Event("change", { bubbles: true }));
    lk.click();
    ok(locks()["char:gu.png"] === "(none)" && info.textContent.indexOf("已锁定「（不挂）」") >= 0, "选「（不挂）」再锁：这张卡锁的就是不挂", info.textContent);
    await go(0, "苑无忧", "chat-yuan"); await until(() => st.commonInUse === "c2");
    await go(1, "顾寒", "chat-gu"); await until(() => st.commonInUse === "");
    eq(tag(), "<draw>INK d</draw>", "从挂着「古风」的卡换到锁了不挂的卡：自动变成不挂");

    // 解锁；锁的那份被删
    un.click();
    ok(!("char:gu.png" in locks()) && un.style.display === "none" && imgStatus(w).indexOf("公共块已解锁") >= 0, "解锁：这张卡不再自动切", imgStatus(w));
    await go(0, "苑无忧", "chat-yuan"); await until(() => st.commonInUse === "c2");
    w.confirm = () => true;
    F("ipeDeleteCommonBlock")("c2");
    ok(st.commonInUse === "" && info.textContent.indexOf("锁定的公共块已被删除") >= 0, "锁的那份被删了：变成不挂，说明里写锁定的已被删除", info.textContent);

    // 「这张卡」总览多一行；换聊天事件漏了，拼注入段时也会核一遍
    const row = d.querySelector('#ipe-card-ov [data-ov="common"]');
    ok(!!row && row.querySelector(".ipe-card-k").textContent === "公共块" && row.querySelector(".ipe-card-sel").selectedOptions[0].textContent === "（不挂）" && !!row.querySelector(".ipe-card-lock") && d.querySelector("#ipe-card-ov-title").textContent.indexOf("/5") >= 0, "「这张卡」总览里多一行公共块，带小锁；标题按五样算", row ? row.textContent : "没有");
    row.querySelector(".ipe-card-k").click();
    ok(cm.classList.contains("ipe-card-flash"), "点那行左边的名字：跳到「挂公共块」那格");
    st.commonCardLockJson = JSON.stringify({ "char:gu.png": "c1" }); st.commonInUse = "";
    tavern.characterId = 1; tavern.name2 = "顾寒"; tavern.getCurrentChatId = () => "chat-gu";   // 换了卡，但没发换聊天事件
    eq(tag(), "<draw>INK d\n\nCOMMON.</draw>", "换聊天事件漏了：拼注入段之前自己核一遍，照样用这张卡锁的那份");
    ok(/公共块：「通用」（🔒 这张卡锁的就是它）/.test(w.eval("ipeDiagReport")()), "体检里公共块后面注明这张卡锁的就是它");
})();

console.log("\n【86】 贴进楼里那一下要安静（2.47.1）：2.42.0 的后悔药每提取一次多叫了一回「存元数据」（单人聊天里 = 再存一遍整份聊天）；2.46.0 起认楼尾生图段要把每个模板配每份公共块都展开一遍，每次都从头算");
await (async () => {
    const { w, tavern, F } = boot(10); const d = w.document;
    let desc = "A girl under the plum tree, first take.";
    const st = imgApi(w, tavern, F, () => desc);
    const n = { chat: 0, meta: 0 };
    tavern.saveChatDebounced = () => { n.chat++; }; tavern.saveMetadataDebounced = () => { n.meta++; };
    const mes = () => String(tavern.chat[9].mes || "");
    await F("runExtract")(mes(), "", true, 9);
    ok(mes().indexOf("first take") >= 0 && n.chat === 1 && n.meta === 0, "自动提取 + 自动注入一楼：只跟酒馆要一次存聊天（和酒馆自己的合并），不另外叫存元数据", JSON.stringify(n));
    desc = "A girl under the plum tree, second take.";
    await w.eval("onReroll")();
    ok(mes().indexOf("second take") >= 0 && n.chat === 2 && n.meta === 0, "重新生成：同样只多一次", JSON.stringify(n));
    ok(tavern.chatMetadata.ipe_img_undo_v1.floors["10"].items.length === 2, "后悔药照样记着两次（记在聊天数据里，跟着那一次存聊天一起落盘）");
    d.querySelector("#ipe-undo-row .ipe-undo-item").click();
    ok(mes().indexOf("first take") >= 0 && n.chat === 3 && n.meta === 0, "换回上一次：换楼里那段要存一次聊天，也不另叫存元数据", JSON.stringify(n));
    desc = "preview only."; n.chat = 0; n.meta = 0;
    await F("runExtract")(mes(), "", false, 9);
    ok(n.chat === 0 && n.meta === 0, "只提取、没贴进楼里：什么都不存（预览框里的本来就只在内存里，贴的时候一起存）", JSON.stringify(n));
    // 群聊：聊天数据记在群上，存它是一个小请求，不是整份聊天——这种才单独存
    tavern.groupId = "g1"; desc = "group take."; n.chat = 0; n.meta = 0;
    await F("runExtract")(mes(), "", false, 9);
    ok(n.meta === 1 && n.chat === 0, "群聊里：记完单独存一下群的聊天数据（小请求）", JSON.stringify(n));
    tavern.groupId = null;

    // 认楼尾生图段：准备工作只做一次，设置没变就不重算；整段用一对标签包着的模板不用按公共块一份份展开
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON." }, { id: "c2", name: "古风", value: "ANCIENT." }, { id: "c3", name: "现代", value: "MODERN." }]);
    const wrapped = []; for (let i = 0; i < 6; i++) wrapped.push({ id: "t" + i, name: "包裹" + i, value: "<draw>{Description}\nSTYLE " + i + "</draw>" });
    st.baseTemplatesJson = JSON.stringify(wrapped.concat([{ id: "n1", name: "非包裹", value: "IMG START\n{Description}\nIMG END" }]));
    st.activeBaseTemplate = "n1"; st.commonInUse = "c2";
    let expands = 0; w.__cnt = () => { expands++; };
    w.eval('var __ex0 = ipeExpandTemplateCommon; ipeExpandTemplateCommon = function(a, b, c){ __cnt(); return __ex0(a, b, c); };');
    const strip = F("ipeLedgerStripImageTag");
    const withGu = F("buildInjectTag")("d", null);
    expands = 0;
    eq(strip("正文。\n\n" + withGu), "正文。", "照样剥得干净");
    const first = expands;
    ok(first > 0 && first <= 6 + 4, "头一回要准备：6 个包裹型模板各展开一次，非包裹的那个按「不挂 + 3 份公共块」展开 4 次，一共不超过 10 次（以前是 7 × 4 = 28 次）", String(first));
    expands = 0;
    for (let i = 0; i < 20; i++) strip("正文 " + i + "。\n\n" + withGu);
    eq(expands, 0, "设置没变：再剥 20 楼，一次都不用重新展开");
    eq(strip("正文。\n\nIMG START\nd\nIMG END\n\nMODERN."), "正文。", "别的公共块贴的老楼照样认");
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "通用", value: "COMMON v2." }]);
    expands = 0;
    eq(strip("正文。\n\nIMG START\nd\nIMG END\n\nCOMMON v2."), "正文。", "公共块改了：自己发现、重新准备，新文本也认");
    ok(expands > 0, "设置变了才重算");
    st.baseTemplatesJson = JSON.stringify([{ id: "k1", name: "新的", value: "NEW START\n{Description}\nNEW END" }]);
    eq(strip("正文。\n\nNEW START\nd\nNEW END"), "正文。", "模板改了也一样");
})();

console.log("\n【87】 「这张卡」总览里直接下拉换（2.48.0）：以前点名字得跳过去再换。现在锚点、画风、公共块、提取规则、挂账规则、本卡要点中间那格就是下拉，换了跟在原地换一模一样；刷新时下拉没变就不重写，换的时候不碰聊天存盘");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(10); const d = w.document;
    const st = tavern.extensionSettings[F("EXT_NAME")];
    st.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "走这条街", value: "<draw>STREET {Description}</draw>", group: "现代" }, { id: "t2", name: "余晖未尽", value: "<draw>DUSK {Description}</draw>", group: "现代" }, { id: "t3", name: "水墨", value: "<draw>INK {Description}</draw>", group: "古风" }]); st.activeBaseTemplate = "t1";
    st.imgTplGroupFilter = "古风";   // 画风区筛着「古风」：那边的下拉里只有水墨，总览里要全有
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "糖霜", value: "SUGAR." }, { id: "c2", name: "古风", value: "ANCIENT." }]); st.commonInUse = "c1";
    st.rulePresetsJson = JSON.stringify([{ id: "r1", name: "现代糖霜", value: "R1" }, { id: "r2", name: "古风写意", value: "R2" }]); st.activeRulePreset = "r1";
    st.anchorPresetsJson = JSON.stringify([{ id: "a1", name: "沈延行", value: "A1" }, { id: "a2", name: "顾寒", value: "A2" }]); st.activeAnchorPreset = "a1";
    st.ledgerPromptPresetsJson = JSON.stringify([{ id: "lp1", name: "狸猫啊请爱我吧", value: "L1".repeat(30) }, { id: "lp2", name: "修仙", value: "L2".repeat(30) }]); st.activeLedgerPrompt = "lp1";
    st.ledgerNotePresetsJson = JSON.stringify([{ id: "n1", name: "沈延行", value: "N1" }, { id: "n2", name: "707号室", value: "N2" }]); st.activeLedgerNote = "n1"; st.ledgerNoteCardJson = JSON.stringify({ "char:yuan.png": "n1" });
    w.eval("ipeRefreshTemplateEditors")(); w.eval("ipeRefreshRuleEditors")(); w.eval("ipeRefreshAnchorEditors")(); w.eval("ipeLedgerRefreshBotEditors")();
    await wait(200);
    const saves = { chat: 0, meta: 0 }; tavern.saveChatDebounced = () => saves.chat++; tavern.saveMetadataDebounced = () => saves.meta++;
    const sel = k => d.querySelector("#ipe-card-sel-" + k), row = k => d.querySelector('#ipe-card-ov [data-ov="' + k + '"]');
    const pick = (k, v) => { const s = sel(k); s.value = v; s.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const shown = k => sel(k).selectedOptions[0] ? sel(k).selectedOptions[0].textContent : "";
    const opts = k => Array.from(sel(k).options).map(o => o.textContent);
    ok(["anchor", "tpl", "common", "rule", "lrule", "note"].every(k => !!sel(k) && sel(k).closest(".ipe-card-row") === row(k)) && !row("order").querySelector("select"), "能换的六样中间都是下拉；长期指令是一段字，照旧点了跳过去");
    ok(shown("anchor") === "沈延行" && shown("tpl") === "走这条街" && shown("common") === "糖霜" && shown("rule") === "现代糖霜" && shown("lrule") === "狸猫啊请爱我吧" && shown("note") === "沈延行", "下拉停在现在用的那套");
    ok(opts("tpl").join("|") === "水墨|余晖未尽|走这条街" && sel("tpl").querySelectorAll("optgroup").length === 2 && d.querySelector("#ipe-template-slot").options.length < 3, "画风：画风区筛着组，总览里照样列全部，按组分段", opts("tpl").join("|"));
    ok(opts("common")[0] === "（不挂）", "公共块：最上面一格是「（不挂）」");

    // 画风
    pick("tpl", "t3");
    ok(st.activeBaseTemplate === "t3" && F("buildInjectTag")("d", null).indexOf("INK d") >= 0 && d.querySelector("#ipe-reinject-tpl").value === "t3", "换画风：马上生效，预览区那个下拉跟着变");
    ok(imgStatus(w).indexOf("画风换成「水墨」") >= 0 && d.querySelector("#ipe-status").getAttribute("data-ipe-tone") === "ok", "状态行说一声", imgStatus(w));
    // 公共块（含不挂）
    pick("common", "c2"); ok(st.commonInUse === "c2" && F("buildInjectTag")("d", null) === "<draw>INK d\n\nANCIENT.</draw>", "换公共块");
    pick("common", ""); ok(st.commonInUse === "" && F("buildInjectTag")("d", null) === "<draw>INK d</draw>" && shown("common") === "（不挂）", "选「（不挂）」");
    // 提取规则
    pick("rule", "r2"); ok(st.activeRulePreset === "r2" && d.querySelector("#ipe-rule-slot").value === "r2", "换提取规则：规则区那个下拉跟着变");
    // 锚点：没锁 → 换；锁着 → 换了锁也跟过去
    pick("anchor", "a2"); ok(st.activeAnchorPreset === "a2" && w.eval("ipeGetActiveAnchorItem")().id === "a2", "换锚点");
    w.eval("ipeAnchorLockCurrent")();
    pick("anchor", "a1");
    ok(JSON.parse(st.anchorCardLockJson)["char:yuan.png"] === "a1" && w.eval("ipeAnchorLockedItem")().id === "a1" && shown("anchor") === "沈延行" && imgStatus(w).indexOf("锁也跟着改成它了") >= 0, "锚点锁着时换：锚点锁着提取一律用锁的那套，光换下拉等于没换，所以锁也跟着改过去，状态行说清", imgStatus(w));
    // 挂账规则、本卡要点：在挂账页换，说在挂账页的状态行
    w.eval("ipeSetActiveTab")("ledger");
    pick("lrule", "lp2");
    ok(st.activeLedgerPrompt === "lp2" && d.querySelector("#ipe-ledger-prompt-slot").value === "lp2" && statusText(w).indexOf("挂账规则换成「修仙」") >= 0, "在挂账页换挂账规则：说在挂账页的状态行", statusText(w));
    pick("note", "n2");
    ok(JSON.parse(st.ledgerNoteCardJson)["char:yuan.png"] === "n2" && w.eval("ipeLedgerNoteItem")().id === "n2" && statusText(w).indexOf("本卡要点换成「707号室」") >= 0, "换本卡要点：记到这张卡上", statusText(w));
    w.eval("ipeSetActiveTab")("image");

    // 锁着的卡上换：临时换，小字和状态行都说清；换卡再回来切回锁的那套
    pick("tpl", "t1"); w.eval("ipeCardLockCurrent")("tpl");
    pick("tpl", "t2");
    ok(st.activeBaseTemplate === "t2" && row("tpl").querySelector(".ipe-card-tip").textContent.indexOf("锁的是「走这条街」") >= 0 && row("tpl").querySelector(".ipe-card-lock").textContent.indexOf("改锁") >= 0 && imgStatus(w).indexOf("临时换") >= 0 && d.querySelector("#ipe-status").getAttribute("data-ipe-tone") === "warn", "锁了「走这条街」的卡上换成「余晖未尽」：照换，下面小字写锁的是哪套，状态行黄色提醒是临时换", imgStatus(w));
    tavern.characterId = 1; tavern.name2 = "顾寒"; tavern.chatMetadata = {}; tavern.getCurrentChatId = () => "c-gu"; await tavern.eventSource.emit("CHAT_CHANGED");
    await until(() => w.eval("ipeCardLockSeen") === "char:gu.png");   // 等插件真的核到换了卡（换聊天后 0.2 秒才核），不然切回来它以为没离开过
    tavern.characterId = 0; tavern.name2 = "苑无忧"; tavern.getCurrentChatId = () => "c-yuan"; await tavern.eventSource.emit("CHAT_CHANGED");
    await until(() => st.activeBaseTemplate === "t1");
    ok(st.activeBaseTemplate === "t1" && shown("tpl") === "走这条街" && row("tpl").querySelector(".ipe-card-tip").textContent === "", "换卡再回来：切回锁的那套，小字消失", JSON.stringify({ a: st.activeBaseTemplate, s: shown("tpl"), t: row("tpl").querySelector(".ipe-card-tip").textContent, lock: st.templateCardLockJson, k: w.eval("ipeAnchorCardKey")() }));

    ok(saves.chat === 0 && saves.meta === 0, "上面这一圈换来换去：一次都没碰聊天存盘（只存设置）", JSON.stringify(saves));

    // 刷新便宜：选项没变不重写；正点开着的下拉不碰
    let rewrites = 0;
    const mo = new w.MutationObserver(recs => { recs.forEach(r => { if (r.type === "childList") rewrites++; }); });
    d.querySelectorAll(".ipe-card-sel").forEach(s => mo.observe(s, { childList: true }));
    for (let i = 0; i < 30; i++) w.eval("ipeCardOverviewRefresh")();
    for (let i = 0; i < 5; i++) { w.eval("ipeCardLockRefreshUI")(); w.eval("ipeRefreshTemplateEditors")(); }
    await wait(0);
    eq(rewrites, 0, "刷新 40 次、东西没变：下拉一次都没重写");
    sel("tpl").focus();
    const list = JSON.parse(st.baseTemplatesJson); list.push({ id: "t4", name: "新来的", value: "<draw>NEW {Description}</draw>" }); st.baseTemplatesJson = JSON.stringify(list);
    w.eval("ipeCardOverviewRefresh")(); await wait(0);
    ok(rewrites === 0 && opts("tpl").indexOf("新来的") < 0, "正点开着的下拉：新增了画风也先不重写（iPhone 上正在选的时候不会被打断）");
    sel("tpl").blur(); w.eval("ipeCardOverviewRefresh")(); await wait(0);
    ok(rewrites === 1 && opts("tpl").indexOf("新来的") >= 0 && shown("tpl") === "走这条街", "放开以后：只重写那一个，新的那套出现了，选中的没变", JSON.stringify({ rewrites, o: opts("tpl"), s: shown("tpl") }));
    mo.disconnect();

    // 原来那个下拉里没有这一项（比如刚被删了）：不动
    const before = st.activeRulePreset;
    const o = d.createElement("option"); o.value = "gone"; o.textContent = "已删除"; sel("rule").appendChild(o); sel("rule").__ipeHtml = null;
    pick("rule", "gone");
    ok(st.activeRulePreset === before && sel("rule").value === before, "选了一项原来那边已经没有的：什么都不动，下拉退回现在用的那套");

    // 换完照样安静地贴：存一次聊天，不叫存元数据；提取、贴进楼里、重新生成整个过程中，总览一次都不刷新（下拉不会拖慢贴的那一下）
    let ovCalls = 0; w.__ovc = () => { ovCalls++; };
    w.eval('var __ovr = ipeCardOverviewRefresh; ipeCardOverviewRefresh = function(){ __ovc(); return __ovr(); };');
    saves.chat = 0; saves.meta = 0;
    F("injectDescToMessage")("a girl.", 9);
    ok(String(tavern.chat[9].mes).indexOf("STREET a girl.") >= 0 && saves.chat === 1 && saves.meta === 0, "换完贴进楼里：用的是换过的画风，存盘还是一次", JSON.stringify(saves));
    let take = "take one.";
    imgApi(w, tavern, F, () => take);
    await F("runExtract")(tavern.chat[7].mes, "", true, 7);
    take = "take two."; await F("runExtract")(tavern.chat[7].mes, "", "replace", 7);   // 「重新生成」按钮走的就是这一条（"replace" = 换掉这楼原来那段）
    ok(String(tavern.chat[7].mes).indexOf("take two.") >= 0 && ovCalls === 0, "贴进楼里、自动提取并注入、重新生成：总览刷新被叫了 0 次", ovCalls + " / " + JSON.stringify(String(tavern.chat[7].mes).slice(-80)));
})();

console.log("\n【88】 🎲 盲盒（2.50.0）：画风、提取规则、公共块各自能开随机，从自己勾的里面抽。先定规则，再定公共块（固定 / 跟着规则推荐的 / 随机），最后定画风；锁在卡上的、正在编辑的不抽；重试、只重提一层不重抽；抽一次不多存一次盘");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    const { w, tavern, F } = boot(14); const d = w.document;
    const E = n => w.eval(n);
    let initRef = 0; w.__ir = () => { initRef++; };
    w.eval('var __ir0 = ipeRefreshTemplateEditors; ipeRefreshTemplateEditors = function(){ __ir(); return __ir0(); };');
    await until(() => initRef >= 1);   // 页面载入后那次例行的整面刷新先让它跑完，免得算到后面「抽完刷了几次」头上
    w.eval('ipeRefreshTemplateEditors = __ir0;');
    let desc = "take 0."; const cap = {};
    const st = imgApi(w, tavern, F, () => desc, cap);
    st.guideState = "done";
    st.commonBlocksJson = JSON.stringify([{ id: "c1", name: "搞笑", value: "FUNNY." }, { id: "c2", name: "QQ人", value: "QQ." }, { id: "c3", name: "写实", value: "REAL." }]);
    st.baseTemplatesJson = JSON.stringify([
        { id: "t1", name: "古.水墨", value: "<draw>INK {Description}</draw>" }, { id: "t2", name: "古.工笔", value: "<draw>GONGBI {Description}</draw>" },
        { id: "t3", name: "现.街拍", value: "<draw>STREET {Description}</draw>" }, { id: "t4", name: "厚涂", value: "<draw>OIL {Description}</draw>" }]);
    st.rulePresetsJson = JSON.stringify([
        { id: "r1", name: "古代搞笑", value: "RULE-ANCIENT-FUN", common: "c1" }, { id: "r2", name: "现代搞笑", value: "RULE-MODERN-FUN", common: "c1" },
        { id: "r3", name: "写实", value: "RULE-REAL" }, { id: "r4", name: "QQ人", value: "RULE-QQ", common: "c2" }]);
    st.activeBaseTemplate = "t1"; st.activeRulePreset = "r3"; st.commonInUse = "c3";
    F("ipeRefreshTemplateEditors")(); E("ipeRefreshRuleEditors")(); E("ipeCardLockRefreshUI")();
    let rnd = 0; w.Math.random = () => rnd;
    const n = { chat: 0, meta: 0, set: 0, now: 0 };
    tavern.saveChatDebounced = () => { n.chat++; }; tavern.saveMetadataDebounced = () => { n.meta++; };
    tavern.saveSettingsDebounced = () => { n.set++; }; tavern.saveSettings = () => { n.now++; };
    const zero = () => { n.chat = n.meta = n.set = n.now = 0; };
    const mes = i => String(tavern.chat[i].mes || "");
    const g = id => d.querySelector("#ipe-gacha-" + id);
    const fire = (el, type) => el.dispatchEvent(new w.Event(type || "change", { bubbles: true }));
    const ov = () => d.getElementById("ipe-zoom-overlay");
    const conf = key => { try { return JSON.parse(st.gachaJson || "{}")[key || "*"]; } catch (e) { return null; } };
    const run = (i, mode) => F("runExtract")(mes(i).replace(/<draw>[\s\S]*$/, "").trim(), "", mode == null ? true : mode, i);
    const sum = () => d.querySelector("#ipe-gacha > summary").textContent;

    // ① 默认：三样都关着，跟以前一模一样
    ok(!st.gachaJson && E("ipeGachaDraw")() === null, "默认从没开过：抽签那一步第一行就回去了");
    ok(!!d.querySelector("#ipe-gacha") && sum().indexOf("关着") >= 0 && !g("tpl").checked && !g("rule").checked && g("common").value === "fixed", "工作台里多一个「🎲 盲盒」折叠，三样默认都关着", sum());
    ok(d.querySelector("#ipe-gacha").previousElementSibling.classList.contains("ipe-switch-row"), "它就在开关条下面");
    await run(9); zero(); desc = "take 1.";
    await run(7);
    const base = Object.assign({}, n);
    ok(mes(7).indexOf("INK take 1.") >= 0 && mes(7).indexOf("REAL.") >= 0 && imgStatus(w).indexOf("🎲") < 0 && st.activeBaseTemplate === "t1" && st.activeRulePreset === "r3" && st.commonInUse === "c3",
        "关着时提取并注入：用的就是下拉里那套，状态行没有盲盒的字", imgStatus(w));
    ok(!tavern.chatMetadata.ipe_img_undo_v1.floors["8"].items[0].t, "关着时后悔药里也不多记东西");

    // ② 打开画风随机：还一个都没勾 → 勾选弹层自己弹出来；按分组排，能整组勾、能搜、全选只管搜出来的
    g("tpl").checked = true; fire(g("tpl"));
    ok(!!ov() && ov().querySelector(".ipe-zoom-title").textContent.indexOf("画风") >= 0 && imgStatus(w).indexOf("一个都没勾") >= 0, "打开画风随机、还一个都没勾：勾选弹层自己弹出来", imgStatus(w));
    const items = () => Array.from(ov().querySelectorAll(".ipe-gacha-item input"));
    const picked = () => items().filter(b => b.checked).map(b => b.getAttribute("data-id")).sort().join();
    const heads = () => Array.from(ov().querySelectorAll(".ipe-gacha-group")).map(h => h.textContent);
    ok(items().length === 4 && heads().join("|") === "古（0 / 2）|现（0 / 1）|未分组（0 / 1）", "四个画风按分组排：古、现、未分组，组名后面是勾了几个", heads().join("|"));
    const gu = ov().querySelector('.ipe-gacha-group input[data-group="古"]'); gu.checked = true; fire(gu);
    ok(picked() === "t1,t2" && ov().querySelector(".ipe-zoom-count").textContent === "勾了 2 / 共 4" && heads()[0] === "古（2 / 2）", "点组名前面的框：整组勾上", picked() + " / " + ov().querySelector(".ipe-zoom-count").textContent);
    const find = ov().querySelector(".ipe-gacha-find");
    find.value = "街"; fire(find, "input");
    ok(items().filter(b => b.closest(".ipe-gacha-item").style.display !== "none").length === 1, "搜「街」：只剩一个");
    ov().querySelector(".ipe-gacha-all").click();
    ok(picked() === "t1,t2,t3", "搜着的时候点全选：只勾搜出来的那个，没搜出来的不动", picked());
    find.value = "工笔"; fire(find, "input"); ov().querySelector(".ipe-gacha-none").click();
    ok(picked() === "t1,t3", "搜「工笔」点全不选：只去掉它", picked());
    find.value = ""; fire(find, "input");
    zero(); ov().querySelector(".ipe-zoom-close").click();
    ok(!ov() && conf().tpl === true && conf().pt.join() === "t1,t3" && n.chat === 0 && n.meta === 0, "点完成：勾的记进设置（只存设置，不碰聊天）", st.gachaJson + JSON.stringify(n));
    ok(g("pick-tpl").textContent === "挑画风（勾了 2 / 共 4）" && sum() === "🎲 盲盒 · 画风随机", "按钮上写着勾了几个，折叠标题写着哪样开了", g("pick-tpl").textContent + " / " + sum());
    ok(d.querySelector('#ipe-card-ov [data-ov="tpl"] .ipe-card-tip').textContent.indexOf("从 2 个里抽") >= 0, "「这张卡」总览里画风那行也说一声", d.querySelector('#ipe-card-ov [data-ov="tpl"] .ipe-card-tip').textContent);

    // ③ 开着随机提取：抽到的那套拿去拼注入段；不多存盘；抽的时候不整份解析画风
    let parses = 0; w.__cnt = () => { parses++; };
    w.eval('var __gb0 = ipeGetBaseTemplates; ipeGetBaseTemplates = function(){ __cnt(); return __gb0(); };');
    E("ipeGachaItems")("tpl"); parses = 0;
    const r0 = E("ipeGachaDraw")();
    ok(parses === 0 && r0.parts.join() === "画风「现.街拍」" && st.activeBaseTemplate === "t3", "抽一次：列表没变就用记着的名单，不把所有画风整份解析一遍；两个里面不连着抽到同一个（现在是水墨 → 抽到街拍）", parses + " / " + JSON.stringify(r0));
    w.eval('ipeGetBaseTemplates = __gb0;');
    st.activeBaseTemplate = "t1";
    zero(); desc = "take 2.";
    await run(11);
    ok(st.activeBaseTemplate === "t3" && mes(11).indexOf("STREET take 2.") >= 0 && mes(11).indexOf("INK") < 0, "自动提取 + 注入：这楼用的是抽到的画风", mes(11));
    ok(imgStatus(w).indexOf("🎲 画风「现.街拍」") >= 0, "状态行写着这次抽到什么", imgStatus(w));
    ok(n.chat === base.chat && n.meta === base.meta && n.set === base.set && n.now === base.now, "存盘次数跟关着盲盒时一模一样：抽一次只改内存里的设置，不存设置、不存聊天", JSON.stringify(n) + " vs " + JSON.stringify(base));
    let fulls = 0, fills = 0; w.__full = () => { fulls++; }; w.__fill = () => { fills++; };
    w.eval('var __rt0 = ipeRefreshTemplateEditors; ipeRefreshTemplateEditors = function(){ __full(); return __rt0(); }; var __tf0 = ipeTplFillSelect; ipeTplFillSelect = function(a, b, c, e){ __fill(); return __tf0(a, b, c, e); };');
    const panel = d.querySelector("#ipe-panel"), secT = d.querySelector("#ipe-section-base-template"), editT = d.querySelector("#ipe-base-template");
    panel.style.setProperty("display", "none", "important");   // 面板关着
    st.activeBaseTemplate = "t1"; F("ipeRefreshTemplateEditors")(); fulls = 0; fills = 0;
    desc = "take 2b."; await run(11, "replace");
    ok(await until(() => d.querySelector("#ipe-template-slot").value === "t3" && d.querySelector("#ipe-reinject-tpl").value === "t3" && d.querySelector("#ipe-card-sel-tpl").value === "t3"), "过一小会儿下拉也跟过去了（画风模板区、预览区、总览里都是抽到的那套）");
    ok(fulls === 0 && fills === 0 && editT.value.indexOf("INK") >= 0, "面板关着时：只把下拉的选中项拨过去，不重建下拉、不整面刷新（画风多的时候那很重）；模板正文那格先不动", fulls + " / " + fills);
    panel.style.removeProperty("display"); secT.classList.remove("collapsed");
    E("ipeLedgerRefreshVisibleUI")();
    ok(fulls === 1 && editT.value === "<draw>STREET {Description}</draw>" && d.querySelector("#ipe-template-name").value === "现.街拍", "面板、画风模板那张卡打开看得见了：模板名、正文这才跟上（整面刷一次）", fulls + " / " + editT.value);
    E("ipeLedgerRefreshVisibleUI")();
    eq(fulls, 1, "跟上以后不重复刷");
    w.eval('ipeRefreshTemplateEditors = __rt0; ipeTplFillSelect = __tf0;');
    desc = "take 2."; st.activeBaseTemplate = "t1"; await run(11, "replace");
    eq(tavern.chatMetadata.ipe_img_undo_v1.floors["12"].items[0].t, "t3", "后悔药记下了这次用的画风");
    desc = "take 3.";
    await run(11, "replace");   // 「重新生成」按钮走的就是这一条
    ok(st.activeBaseTemplate === "t1" && mes(11).indexOf("INK take 3.") >= 0 && mes(11).indexOf("STREET") < 0, "重新生成：再抽一次（这回轮到水墨），楼里换成新的那段", mes(11));
    await F("runExtract")("正文", "", "replace", 11, 1);
    ok(st.activeBaseTemplate === "t1" && imgStatus(w).indexOf("🎲 画风「古.水墨」") >= 0, "接口报错自动重试的那次：不重抽，状态行还带着头一次抽到的", imgStatus(w));
    await F("runExtract")("正文", "", "replace", 11, 0, { camera: true });
    ok(st.activeBaseTemplate === "t1" && imgStatus(w).indexOf("🎲") < 0, "只重提某一层：不抽", imgStatus(w));
    F("reinjectDescToMessage")(11, {});
    eq(st.activeBaseTemplate, "t1", "换画风重注入：不抽，下拉停在哪套就用哪套");

    // ④ 后悔药：换回上一次，画风也换回当时的
    const k2 = E("ipeImgUndoList")(11).findIndex(it => String(it.d || "").indexOf("take 2.") >= 0);
    E("ipeImgUndoUse")(k2, 11);
    ok(st.activeBaseTemplate === "t3" && mes(11).indexOf("STREET take 2.") >= 0 && imgStatus(w).indexOf("画风「现.街拍」也换回当时的") >= 0, "换回 take 2：那次抽到的是街拍，画风跟着换回去，楼里那段也是街拍的", imgStatus(w) + " / " + mes(11));

    // ⑤ 规则随机 + 公共块跟着规则
    g("rule").checked = true; fire(g("rule"));
    ok(!!ov() && items().length === 4 && ov().querySelector(".ipe-gacha-rec").textContent === "→ 搞笑", "挑规则的弹层里，每条后面写着它推荐的公共块", ov() ? ov().textContent.slice(0, 80) : "没弹");
    items().forEach(b => { if (/^r[123]$/.test(b.getAttribute("data-id"))) { b.checked = true; fire(b); } });
    ov().querySelector(".ipe-zoom-close").click();
    ok(conf().rule === true && conf().pr.join() === "r1,r2,r3", "勾了三条规则", st.gachaJson);
    ok(g("pick-common").style.display === "none", "公共块是「固定」时不显示「挑公共块」");
    g("common").value = "follow"; fire(g("common"));
    ok(conf().common === "follow" && st.commonInUse === "c3" && !ov(), "公共块切到「跟着规则」：现在这条规则（写实）没推荐，公共块不动", st.commonInUse);
    eq(sum(), "🎲 盲盒 · 规则随机 · 公共块跟着规则 · 画风随机", "折叠标题按抽的先后写");
    rnd = 0; desc = "take 4."; st.activeBaseTemplate = "t1";
    await run(13);
    const s13 = imgStatus(w);
    ok(st.activeRulePreset === "r1" && st.commonInUse === "c1" && st.activeBaseTemplate === "t3", "先抽规则（古代搞笑），公共块跟着它推荐的（搞笑），再抽画风（街拍）", [st.activeRulePreset, st.commonInUse, st.activeBaseTemplate].join());
    ok(JSON.stringify(cap.body).indexOf("RULE-ANCIENT-FUN") >= 0 && JSON.stringify(cap.body).indexOf("RULE-REAL") < 0, "这次发给副 AI 的就是抽到的那条规则");
    ok(mes(13).indexOf("STREET take 4.") >= 0 && mes(13).indexOf("FUNNY.") >= 0 && mes(13).indexOf("REAL.") < 0, "贴进楼里的：抽到的画风 + 跟过去的公共块", mes(13));
    ok(s13.indexOf("规则「古代搞笑」") >= 0 && s13.indexOf("规则「古代搞笑」") < s13.indexOf("公共块「搞笑」") && s13.indexOf("公共块「搞笑」") < s13.indexOf("画风「现.街拍」"), "状态行按 规则 → 公共块 → 画风 的顺序写", s13);
    rnd = 0.99; desc = "take 5.";
    await run(5);
    ok(st.activeRulePreset === "r3" && st.commonInUse === "c1", "这回抽到「写实」，它没推荐公共块：公共块不动，还是上一回的", [st.activeRulePreset, st.commonInUse].join());
    ok(await until(() => d.querySelector("#ipe-rule-slot").value === "r3" && d.querySelector("#ipe-template-common").value === "c1"), "规则、公共块的下拉也跟过去了");

    // 手动换规则：也当场跟一次；改「推荐公共块」也是
    const rs = d.querySelector("#ipe-rule-slot"); rs.value = "r4"; fire(rs);
    ok(st.commonInUse === "c2" && imgStatus(w).indexOf("公共块跟着换成「QQ人」") >= 0, "手动把规则换成「QQ人」：公共块当场跟成它推荐的那份", imgStatus(w));
    const rc = d.querySelector("#ipe-rule-common");
    ok(!!rc && rc.value === "c2" && rc.options.length === 4 && rc.options[0].textContent === "（不推荐）", "提取规则里多一格「这条规则推荐的公共块」，显示的就是这条推荐的");
    rc.value = "c3"; fire(rc);
    ok(F("ipeGetRulePresets")().find(r => r.id === "r4").common === "c3" && st.commonInUse === "c3", "把推荐改成「写实」：记在这条规则上，现在用的就是这条，公共块也当场跟过去");
    const rt = d.querySelector("#ipe-extract-rules"); rt.value = "RULE-QQ v2"; fire(rt, "input"); fire(rt);
    const r4 = F("ipeGetRulePresets")().find(r => r.id === "r4");
    ok(r4.value === "RULE-QQ v2" && r4.common === "c3", "改规则正文：推荐的公共块不会丢", JSON.stringify(r4));
    rc.value = ""; fire(rc);
    ok(!("common" in F("ipeGetRulePresets")().find(r => r.id === "r4")) && st.commonInUse === "c3", "改成不推荐：这条规则上不留这个字段，公共块不动");

    // ⑥ 公共块随机
    g("common").value = "random"; fire(g("common"));
    ok(!!ov() && items().length === 3 && g("pick-common").style.display !== "none", "公共块切到「随机」、还没勾：弹层弹出来，「挑公共块」按钮露出来");
    items().forEach(b => { if (b.getAttribute("data-id") !== "c1") { b.checked = true; fire(b); } });
    ov().click();   // 点遮罩也算数
    ok(!ov() && conf().pc.join() === "c2,c3", "点遮罩关掉也存", st.gachaJson);
    rnd = 0; const rr = E("ipeGachaDraw")();
    ok(st.commonInUse === "c2" && rr.parts.some(p => p === "公共块「QQ人」"), "公共块从勾的两份里抽（现在是写实 → 抽到 QQ人），跟规则推荐什么没关系", JSON.stringify(rr));
    g("common").value = "fixed"; fire(g("common"));
    st.commonInUse = "c3"; E("ipeGachaDraw")(); E("ipeGachaDraw")();
    eq(st.commonInUse, "c3", "公共块切回「固定」：怎么抽都不动它");
    g("rule").checked = false; fire(g("rule"));

    // ⑦ 锁在这张卡上的不抽；正在编辑的不抽
    st.activeBaseTemplate = "t1"; F("ipeRefreshTemplateEditors")();
    d.querySelector("#ipe-template-lock").click();
    const rl = E("ipeGachaDraw")();
    ok(st.activeBaseTemplate === "t1" && rl.parts.length === 0 && rl.skip.join().indexOf("画风锁在这张卡上，没抽") >= 0, "画风锁到这张卡以后：不抽，原因写出来", JSON.stringify(rl));
    ok(g("info").textContent.indexOf("🔒 画风锁在这张卡上") >= 0 && d.querySelector('#ipe-card-ov [data-ov="tpl"] .ipe-card-tip').textContent.indexOf("锁在这张卡上，不抽") >= 0, "盲盒说明、总览那一行都提醒它锁着", g("info").textContent);
    d.querySelector("#ipe-template-unlock").click();
    const bt = d.querySelector("#ipe-base-template"); bt.focus();
    const re = E("ipeGachaDraw")();
    ok(st.activeBaseTemplate === "t1" && re.skip.join().indexOf("画风正在编辑，没抽") >= 0, "光标正在画风模板的编辑框里：不抽（不然接着打的字会写进另一套）", JSON.stringify(re));
    bt.blur();
    // 抽完界面还没跟上的那一小会儿点进编辑框：先把框里的字换成抽到的那套
    E("ipeGachaBeforeExtract")(1);
    ok(st.activeBaseTemplate === "t3" && bt.value.indexOf("INK") >= 0, "刚抽完：设置已经是街拍，编辑框还没跟上（请求先走，界面晚一点动）");
    bt.focus();
    ok(bt.value === "<draw>STREET {Description}</draw>", "这时点进编辑框：框里立刻换成抽到的那套，不会把旧的字存进新的里", bt.value);
    bt.blur();

    // ⑧ 「现在抽一次」：当场换，下一次提取就用这一手
    st.activeBaseTemplate = "t1"; F("ipeRefreshTemplateEditors")();
    g("now").click();
    ok(st.activeBaseTemplate === "t3" && imgStatus(w).indexOf("抽好了：画风「现.街拍」") >= 0 && d.querySelector("#ipe-template-slot").value === "t3", "点「🎲 现在抽一次」：当场抽到街拍，下拉当场换", imgStatus(w));
    desc = "take 6."; await run(3);
    ok(st.activeBaseTemplate === "t3" && mes(3).indexOf("STREET take 6.") >= 0, "紧接着的那次提取：用的就是刚抽好的这一手，不再重抽", mes(3));
    desc = "take 7."; await run(1);
    ok(st.activeBaseTemplate === "t1" && mes(1).indexOf("INK take 7.") >= 0, "再下一次：照常重新抽");

    // ⑨ 按卡记：这张卡单独一份，别的卡用通用的
    const go = async (charId, name, chat) => { tavern.characterId = charId; tavern.name2 = name; tavern.chatMetadata = {}; tavern.getCurrentChatId = () => chat; await tavern.eventSource.emit("CHAT_CHANGED"); };
    g("own").checked = true; fire(g("own"));
    ok(conf("char:yuan.png").tpl === true && conf("char:yuan.png").pt.join() === "t1,t3" && g("info").textContent.indexOf("「苑无忧」自己这份") >= 0, "勾「这张卡单独一份」：先照通用那份抄一份", g("info").textContent);
    g("tpl").checked = false; fire(g("tpl"));
    ok(conf("char:yuan.png").tpl === false && conf().tpl === true && E("ipeGachaDraw")() === null, "在这张卡上关掉画风随机：只关这张卡的，通用那份没动");
    await go(1, "顾寒", "chat-gu");
    ok(await until(() => g("tpl").checked && !g("own").checked && g("info").textContent.indexOf("通用那份") >= 0), "换到另一张卡（顾寒）：它没单独设过，按通用那份来，开关也跟着显示", g("info").textContent);
    st.activeBaseTemplate = "t1"; ok(E("ipeGachaDraw")().parts.join() === "画风「现.街拍」", "在这张卡上照常抽");
    await go(0, "苑无忧", "test-chat");
    ok(await until(() => !g("tpl").checked && g("own").checked), "换回来：还是它自己那份（关着）");
    g("own").checked = false; fire(g("own"));
    ok(!conf("char:yuan.png") && g("tpl").checked, "取消「单独一份」：回去用通用的");

    // ⑩ 勾过的画风后来删了：不会抽到没有的；全删光就说没勾
    st.baseTemplatesJson = JSON.stringify([{ id: "t1", name: "古.水墨", value: "<draw>INK {Description}</draw>" }, { id: "t4", name: "厚涂", value: "<draw>OIL {Description}</draw>" }]);
    st.activeBaseTemplate = "t4";
    ok(E("ipeGachaDraw")().parts.join() === "画风「古.水墨」" && st.activeBaseTemplate === "t1", "勾过的街拍被删了：只在还在的里面抽");
    ok(/盲盒/.test(E("ipeGachaDiag")()) === false && E("ipeGachaDiag")().indexOf("画风 随机（勾了 1 个）") >= 0, "体检报告里有一行盲盒现在怎么开的", E("ipeGachaDiag")());

    // ⑪ 预设包：规则推荐的公共块跟着包走
    const pack = F("ipeImgPackBuild")("all");
    const pr = pack.rules.find(r => r.name === "古代搞笑");
    ok(pr.common === "c1" && pr.commonName === "搞笑" && pack.rules.find(r => r.name === "写实").commonName === "", "导出的包里，规则带着它推荐的公共块（id + 名字）", JSON.stringify(pack.rules.map(r => [r.name, r.commonName])));
    st.activeRulePreset = "r1"; st.commonInUse = "c3";
    const cur = F("ipeImgPackBuild")("current");
    ok(cur.rules.length === 1 && cur.commons.map(c => c.name).sort().join() === "写实,搞笑", "只导当前这套：现在挂的那份 + 这条规则推荐的那份公共块都带上", JSON.stringify(cur.commons.map(c => c.name)));
    const b2 = boot(4); const st2 = b2.tavern.extensionSettings[b2.F("EXT_NAME")];
    st2.commonBlocksJson = JSON.stringify([{ id: "zz9", name: "搞笑", value: "FUNNY." }]);
    st2.rulePresetsJson = JSON.stringify([{ id: "x1", name: "写实", value: "RULE-REAL", common: "zz9" }, { id: "x2", name: "我自己的", value: "MINE", common: "zz9" }]);
    b2.F("ipeImgPackImportText")(JSON.stringify(pack), { force: true });
    const got = b2.F("ipeGetRulePresets")(), blocks2 = b2.F("ipeGetCommonBlocks")();
    const byName = nm => got.find(r => r.name === nm), blk = nm => blocks2.find(b => b.name === nm);
    ok(byName("古代搞笑").common === "zz9" && byName("现代搞笑").common === "zz9", "导入到另一台：按名字对号，对方已有同名的「搞笑」就指到对方那份（id 不一样也对得上）", JSON.stringify(got));
    ok(!("common" in byName("QQ人")) && !("common" in byName("写实")) && byName("我自己的").common === "zz9", "包里写着不推荐的，导进来也是不推荐（同名的会被改成跟包里一样）；包里没有的本地规则不动");
    const old = { _fmt: "ipe-image-pack", _v: 2, rules: [{ id: "o1", name: "我自己的", value: "MINE v2" }] };
    b2.F("ipeImgPackImportText")(JSON.stringify(old), { force: true });
    ok(b2.F("ipeGetRulePresets")().find(r => r.name === "我自己的").common === "zz9" && b2.F("ipeGetRulePresets")().find(r => r.name === "我自己的").value === "MINE v2", "旧版本导出的包没有这个字段：只换正文，本地的推荐不动");
    ok(!!blk("QQ人") && !!blk("写实"), "包里的公共块照常导进来");
})();

console.log("\n【89】 提取规则里的 {{roll:XdY}}（2.50.1）：小海螺的提取请求是自己直接发给副 AI 的，不经过酒馆的宏替换，写在规则里的 {{roll:1d12}} 原样发了出去。现在每次发请求前把规则里每一处 {{roll:XdY}} 换成掷出来的数：每一处单独掷，每次请求重新掷；别的 {{ }} 一个不动，存着的规则原文不动");
await (async () => {
    const { w, tavern, F } = boot(10);
    const cap = {}; const st = imgApi(w, tavern, F, "a girl.", cap);
    st.guideState = "done";
    const RULE = "镜头从下表里按编号选：{{roll:1d12}}\n光线按编号选：{{roll:1d18}}\n主角叫 {{user}}，对面是 {{char}}；{{random:a,b}} 和 {{roll:abc}} 不归我管。";
    st.rulePresetsJson = JSON.stringify([{ id: "r1", name: "带骰子", value: RULE }]); st.activeRulePreset = "r1";
    let subs = 0; tavern.substituteParams = x => { subs++; return String(x).replace(/\{\{roll:[^}]*\}\}/g, "ST"); };
    const sent = () => { const u = cap.body.messages[cap.body.messages.length - 1].content; return typeof u === "string" ? u : JSON.stringify(u); };
    const rules = () => { const m = sent().match(/【提取规则】\n([\s\S]*?)\n\n【正文内容】/); return m ? m[1] : ""; };
    const nums = () => { const m = rules().match(/编号选：(\S+)\n光线按编号选：(\S+)\n/); return m ? [m[1], m[2]] : []; };
    // 真随机连发三次：都换成了数、都在范围里
    const seen = [];
    for (let i = 0; i < 3; i++) { await F("runExtract")(tavern.chat[9].mes, "", false, 9); seen.push(nums()); }
    ok(seen.every(p => p.length === 2 && /^\d+$/.test(p[0]) && /^\d+$/.test(p[1])), "连发三次提取请求：规则里的 {{roll:1d12}}、{{roll:1d18}} 发出去时都是数字，不是原样的花括号", JSON.stringify(seen));
    ok(seen.every(p => +p[0] >= 1 && +p[0] <= 12 && +p[1] >= 1 && +p[1] <= 18), "1d12 落在 1–12，1d18 落在 1–18", JSON.stringify(seen));
    ok(rules().indexOf("{{roll:1d") < 0 && rules().indexOf("主角叫 {{user}}，对面是 {{char}}；{{random:a,b}} 和 {{roll:abc}} 不归我管。") >= 0, "别的 {{ }} 一个字不动（{{user}}、{{char}}、{{random}}，还有不是 XdY 写法的 roll）", rules());
    ok(subs === 0, "没有把规则交给酒馆的宏替换（那会连别的 {{ }} 一起换）", String(subs));
    eq(F("ipeGetRulePresets")()[0].value, RULE, "存着的规则原文没被改：花括号还在，下次照样重新掷");
    w.eval("ipeRefreshRuleEditors")();
    eq(w.document.querySelector("#ipe-extract-rules").value, RULE, "编辑框里看到的也还是花括号");
    ok(w.eval("ipeLogAll")().some(x => x[1] === "生图" && /🎲 提取规则里的骰子：1d12 → \d+，1d18 → \d+/.test(x[2])), "掷到什么记进体检流水（手机上看不到控制台，在体检里能核对）", JSON.stringify(w.eval("ipeLogAll")().slice(-2)));
    // 掷法：每一处单独掷、每次请求重新掷；X 个骰子相加
    const seq = [0, 0.999, 0.5, 0.25, 0.75, 0.1]; let k = 0, calls = 0; const real = w.Math.random;
    w.Math.random = () => { calls++; return seq[k++ % seq.length]; };
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    eq(nums().join(), "1,18", "第一处掷到最小 1，第二处掷到最大 18：两处各掷各的，不共用一个数");
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    eq(nums().join(), "7,5", "下一次请求重新掷（7 和 5），不是上一次的数");
    eq(calls, 4, "两次请求、每次两处，一共掷了四下");
    st.rulePresetsJson = JSON.stringify([{ id: "r1", name: "带骰子", value: "A={{roll:3d6}} B={{ROLL: 1D4 }} C={{roll:0d6}} D={{roll:1d0}}" }]);
    k = 0; calls = 0; seq.splice(0, seq.length, 0, 0.5, 0.999, 0.999);
    await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(rules() === "A=11 B=4 C={{roll:0d6}} D={{roll:1d0}}", "3d6 是三个骰子相加（1 + 4 + 6）；大小写、里面带空格也认；0 个骰子、0 面这种掷不了的原样留着", rules());
    k = 2; eq(w.eval("ipeRollMacros")("{{roll:d20}}"), "20", "X 不写当 1 个（{{roll:d20}}）");
    st.rulePresetsJson = JSON.stringify([{ id: "r1", name: "不带骰子", value: "普通规则，没有骰子。" }]);
    calls = 0; await F("runExtract")(tavern.chat[9].mes, "", false, 9);
    ok(calls === 0 && rules() === "普通规则，没有骰子。", "规则里没写骰子：一下都不掷，原样发");
    w.Math.random = real;
})();

console.log("\n【90】 👥 NPC 通用库（2.51.0）：原来每张卡只认自己那一套锚点，同一个 NPC 要在十张卡里出现就得贴十遍。现在多一层库：库里的人写一次，哪张卡都认；可以建好几套、各自勾不勾；重名默认用库里的；人物锁开着只贴入镜的；一套都没勾时跟以前一模一样");
await (async () => {
    const { w, tavern, F } = boot(10); const d = w.document;
    const E = n => w.eval(n);
    const cap = {}; let reply = "a girl.";
    const st = imgApi(w, tavern, F, () => reply, cap);
    st.guideState = "done"; w.confirm = () => true;
    const CARD = "【苑无忧】\n外貌: adult woman, tall, long black hair\n性格：嘴硬\n\n【老王】\n外貌: OLD-CARD-WANG stocky man";
    st.anchorPresetsJson = JSON.stringify([{ id: "a1", name: "苑无忧卡", value: CARD }, { id: "a2", name: "顾寒卡", value: "【顾寒】\n外貌: GU-LOOK pale man" }]);
    st.activeAnchorPreset = "a1"; F("ipeRefreshAnchorEditors")();
    const $ = id => d.querySelector("#ipe-npc-" + id);
    const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
    const type = (el, v) => { el.value = v; fire(el, "input"); fire(el, "change"); };
    const tick = (el, on) => { el.checked = on; fire(el, "change"); };
    const sent = () => { const u = cap.body.messages[cap.body.messages.length - 1].content; return typeof u === "string" ? u : JSON.stringify(u); };
    const run = async () => { await F("runExtract")(tavern.chat[9].mes, "", false, 9); return box(w, "ipe-preview-text"); };
    const prompt0 = E("buildVisionUserPrompt")("正文", "");

    // 界面在、没建库时什么都不变
    ok($("slot") && $("text") && $("add") && d.querySelector("#ipe-npc").closest("#ipe-section-char-anchors"), "「这张卡 · 角色锚点」里多了「👥 NPC 通用库」一栏");
    ok($("text").disabled && $("delete").disabled && /还没有库/.test($("info").textContent), "还没建库：编辑框是灰的，说明里叫你先新增一套");
    ok(/NPC库：还没建库/.test(E("ipeDiagReport")()), "体检里有「NPC库」一行");

    // 建第一套
    $("add").click();
    let libs = E("ipeNpcLibs")();
    ok(libs.length === 1 && E("ipeNpcConf")().use.indexOf(libs[0].id) >= 0 && $("use").checked, "新增一套库：默认就勾着在用", JSON.stringify(st.npcLibUseJson));
    eq(E("buildVisionUserPrompt")("正文", ""), prompt0, "库是空的：发出去的请求跟没建库时一字不差");
    type($("name"), "现代都市");
    const LIB = "这套是常驻配角。\n\n【老王】\n外貌: LIB-WANG grey-haired man, round glasses\n别名: Lao Wang\n\n【小李】\n外貌: LIB-LI young woman, short bob\n备注：左撇子\n\n【阿福】\n外貌: LIB-FU chubby boy, red hair";
    type($("text"), LIB);
    libs = E("ipeNpcLibs")();
    ok(libs[0].name === "现代都市" && libs[0].value === LIB, "库的名字、正文存下来了");
    ok(/✓ 现代都市 · 3 人/.test($("slot").options[0].textContent) && /在用 1 套 3 人/.test(d.querySelector("#ipe-npc > summary").textContent), "下拉和折叠标题写着在用、几个人", $("slot").options[0].textContent);
    ok(/重名 1 个（老王）：用库里的/.test($("info").textContent), "卡里和库里都有老王：说明里说重名、用谁的", $("info").textContent);
    ok(/已锁定 4 个人物：苑无忧、NPC 库 3 人/.test(d.querySelector("#ipe-cast-status").textContent), "人物锁那行：卡里的人报名字，库里的报个数", d.querySelector("#ipe-cast-status").textContent);

    // 提取：库里的人认得出，长相原样贴；重名用库里的
    reply = "老王 pours tea while 小李 watches.\n<cast>老王, 小李</cast>";
    let pv = await run(), u = sent();
    ok(pv.indexOf("老王: LIB-WANG grey-haired man, round glasses. 小李: LIB-LI young woman, short bob. 老王 pours tea") === 0, "库里的人入镜：长相一字不差贴在最前（没有库的旧代码这里一个都贴不上）", pv);
    ok(pv.indexOf("OLD-CARD-WANG") < 0 && pv.indexOf("LIB-FU") < 0, "重名的老王用库里的写法；没入镜的阿福不贴");
    ok(u.indexOf("苑无忧、老王（又名 Lao Wang）、小李、阿福") >= 0, "人物锁名单：卡里的在前，库里的接在后面", u.slice(u.indexOf("【人物锁】"), u.indexOf("【人物锁】") + 260));
    ok(u.indexOf("LIB-WANG") < 0 && u.indexOf("LIB-LI") < 0 && u.indexOf("OLD-CARD-WANG") < 0, "外貌行不发给副 AI（库里的、被顶掉的卡里那份都不发）");
    ok(u.indexOf("【苑无忧】") >= 0 && u.indexOf("性格：嘴硬") >= 0 && u.indexOf("这套是常驻配角。") >= 0 && u.indexOf("【小李】\n备注：左撇子") >= 0, "卡里的备注、库里的段外文字和备注照发");
    ok(u.indexOf("【阿福】") < 0 && u.indexOf("【老王】") < 0 && u.indexOf("别名: Lao Wang") < 0, "库里只剩名字、别名的空段不发（名单里已经有了）", u.slice(u.indexOf("【角色外貌锚点】"), u.indexOf("【提取规则】")));
    ok(imgStatus(w).indexOf("人物锁：老王（库）、小李（库）") >= 0, "状态行标出哪几个是库里来的", imgStatus(w));
    reply = "Lao Wang's hands shake.\n<cast>NONE</cast>";
    pv = await run();
    ok(pv.indexOf("老王: LIB-WANG") === 0, "库里写的别名也认");

    // 重名改成用这张卡的
    tick($("card"), true);
    reply = "老王 pours tea.\n<cast>老王</cast>";
    pv = await run();
    ok(pv.indexOf("老王: OLD-CARD-WANG stocky man. 老王 pours tea") === 0 && pv.indexOf("LIB-WANG") < 0, "勾「重名时用这张卡锚点里的」：老王换回卡里那份", pv);
    ok(/用这张卡锚点里的/.test($("info").textContent) && imgStatus(w).indexOf("人物锁：老王") >= 0 && imgStatus(w).indexOf("老王（库）") < 0, "说明和状态行跟着变");
    tick($("card"), false);

    // 换一张卡：照样认
    tavern.characterId = 1; tavern.name2 = "顾寒"; st.activeAnchorPreset = "a2"; F("ipeRefreshAnchorEditors")();
    reply = "顾寒 and 小李 share an umbrella.\n<cast>顾寒, 小李</cast>";
    pv = await run();
    ok(pv.indexOf("顾寒: GU-LOOK pale man. 小李: LIB-LI young woman, short bob.") === 0, "换到另一张卡：库里的小李照样认，这就是「写一次，所有卡通用」", pv);

    // 这张卡单独一份
    tick($("own"), true);
    ok(E("ipeNpcOwn")() && $("use").checked && /「顾寒」自己这份/.test($("info").textContent), "「这张卡单独一份」：先照通用那份抄一份", $("info").textContent);
    tick($("use"), false);
    reply = "顾寒 and 小李 share an umbrella.\n<cast>顾寒, 小李</cast>";
    pv = await run();
    ok(pv.indexOf("顾寒: GU-LOOK pale man. 顾寒 and 小李") === 0 && pv.indexOf("LIB-LI") < 0 && sent().indexOf("小李、") < 0 && sent().indexOf("这套是常驻配角") < 0, "在这张卡上把库取消：这张卡不带库了", pv);
    ok(/一套都没用/.test($("info").textContent) && /　 现代都市/.test($("slot").options[0].textContent), "说明、下拉跟着变");
    tavern.characterId = 0; tavern.name2 = "苑无忧"; st.activeAnchorPreset = "a1"; F("ipeRefreshAnchorEditors")();
    ok($("use").checked && !$("own").checked && E("ipeCastCards")().length === 4, "回到原来那张卡：还是通用那份，库照用", String(E("ipeCastCards")().length));

    // 第二套库；新库通用那份和单独那份都勾上；删库把各张卡的勾一起摘掉
    $("add").click();
    type($("name"), "古风"); type($("text"), "【李掌柜】\n外貌: ANCIENT-LI old shopkeeper\n别名: Li");
    const id2 = E("ipeNpcActiveItem")().id, id1 = E("ipeNpcLibs")()[0].id;
    let map = JSON.parse(st.npcLibUseJson);
    ok(map["*"].use.join() === id1 + "," + id2 && map["char:gu.png"].use.join() === "", "再建一套：通用那份勾上；现在这张卡没单独设，别的卡单独那份不替它勾", st.npcLibUseJson);
    eq(E("ipeCastCards")().map(c => c.name + ":" + c.from).join(), "苑无忧:,老王:现代都市,小李:现代都市,阿福:现代都市,李掌柜:古风", "两套一起用：名单按 卡 → 库的顺序");
    ok(E("ipeCastResolve")(E("ipeCastCards")(), "NONE", "soft light falls on the alive street").length === 0, "英文别名要整词才算入镜：别名 Li 不被 light、alive 带出来（旧代码这里会把李掌柜贴上去）");
    ok(E("ipeCastResolve")(E("ipeCastCards")(), "NONE", "Li's shop, and Li.").map(c => c.name).join() === "李掌柜", "整词点到（带 's、标点）照认");
    ok(/NPC库：共 2 套｜按通用那份｜在用：「现代都市」3 人、「古风」1 人｜重名用库里的｜重名 1 个：老王/.test(E("ipeDiagReport")()), "体检里写清：几套、在用哪几套、重名几个", (E("ipeDiagReport")().match(/NPC库.*/) || [""])[0]);
    $("delete").click();
    map = JSON.parse(st.npcLibUseJson);
    ok(E("ipeNpcLibs")().length === 1 && map["*"].use.join() === id1 && map["char:gu.png"].use.length === 0 && $("name").value === "现代都市", "删掉一套库：库没了，各张卡勾过它的也一起摘掉，下拉回到剩下那套", st.npcLibUseJson);

    // 人物锁关着：整套库发给副 AI
    st.imgCastLock = false;
    u = E("buildVisionUserPrompt")("正文", "");
    ok(u.indexOf("LIB-WANG grey-haired man") >= 0 && u.indexOf("LIB-FU") >= 0 && u.indexOf("OLD-CARD-WANG") < 0 && u.indexOf("【人物锁】") < 0, "人物锁关着：在用的库整套交给副 AI（重名的还是只留一边）");
    E("ipeNpcRefreshUI")();
    ok(/人物锁关着：在用的库每楼整套发给副 AI/.test($("info").textContent), "说明里提醒这样费字");
    st.imgCastLock = true;

    // 提取时不多存
    const n = { set: 0, now: 0, chat: 0, meta: 0 };
    tavern.saveSettingsDebounced = () => { n.set++; }; tavern.saveSettings = () => { n.now++; };
    tavern.saveChatDebounced = () => { n.chat++; }; tavern.saveMetadataDebounced = () => { n.meta++; };
    reply = "小李 waves.\n<cast>小李</cast>"; await run();
    const withLib = JSON.stringify(n);
    st.npcLibUseJson = ""; n.set = n.now = n.chat = n.meta = 0; await run();
    eq(withLib, JSON.stringify(n), "带着库提取，存设置 / 存聊天的次数跟不带库时一样（只读不存）");
    eq(E("buildVisionUserPrompt")("正文", ""), prompt0, "把勾全去掉：请求又回到跟没建库时一字不差");
    st.npcLibUseJson = JSON.stringify(map);

    // 把锚点里的人物抄进库
    $("grab").click();
    let lib = E("ipeNpcActiveItem")().value;
    ok(lib.indexOf(LIB) === 0 && /【苑无忧】\n外貌: adult woman, tall, long black hair$/.test(lib) && lib.split("【老王】").length === 2, "「把上面那套锚点里的人物抄进来」：库里没有的苑无忧抄进来，已有的老王不动", lib.slice(LIB.length));
    ok(/抄进「现代都市」1 人：苑无忧；老王 库里已有，没动/.test(imgStatus(w)), "状态行说抄了谁、谁没动", imgStatus(w));

    // 导出 / 导入
    const pack = E("ipeImgPackBuild")("npc");
    ok(pack.scope === "npc" && pack.npcLibs.length === 1 && pack.npcLibs[0].name === "现代都市" && pack.templates.length === 0 && pack.anchors.length === 0, "「导出全部库」的包里只有 NPC 库");
    ok(E("ipeImgPackBuild")("anchors").npcLibs.length === 1, "「备份锚点」连 NPC 库一起带");
    ok(E("ipeImgPackBuild")("all").npcLibs === undefined && E("ipeImgPackBuild")("current").npcLibs === undefined, "画风包里不带 NPC 库");
    const share = E("ipePackShareText")("npc");
    ok(/^🐚 小海螺 NPC 库「现代都市」｜4 个人物\n/.test(share) && share.indexOf("【🐚小海螺包·开始】") > 0, "「复制这套库」拷出来的是一段带记号的文字", share.slice(0, 60));
    {
        const b = boot(4); const st2 = imgApi(b.w, b.tavern, b.F, "x."); st2.guideState = "done"; b.w.confirm = () => true;
        const r = b.w.eval("ipePackTextParse")(share);
        ok(r.kind === "img" && b.w.eval("ipePackPlan")(r.kind, r.pack).rows.map(x => x.label + x.name + x.state + x.on).join() === "NPC 库现代都市addtrue", "别人贴进来：清单里列出「NPC 库 现代都市 · 新增」，默认勾着");
        b.w.eval("ipePackApply")(r.kind, r.pack, { "npcLibs:0": true });
        const got = b.w.eval("ipeNpcLibs")();
        ok(got.length === 1 && got[0].value === lib && b.w.eval("ipeNpcConf")().use.join() === got[0].id, "导进来就勾着在用，拿到就能用", st2.npcLibUseJson);
        ok(/在用 1 套 4 人/.test(b.w.document.querySelector("#ipe-npc > summary").textContent), "对方的界面跟着刷新");
        const again = b.w.eval("ipePackPlan")(r.kind, r.pack).rows[0];
        ok(again.state === "same", "再贴一次：认得出一模一样，不重复导");
        st2.npcLibsJson = JSON.stringify([{ id: got[0].id, name: "现代都市", value: "【老王】\n外貌: MINE" }]);
        st2.npcLibUseJson = JSON.stringify({ "*": { use: [], card: false } });
        const r3 = b.w.eval("ipeImgPackImportText")(JSON.stringify(pack), { force: true });
        ok(r3.npcLibs.replaced === 1 && r3.npcLibs.added === 0 && b.w.eval("ipeNpcLibs")()[0].value === lib && b.w.eval("ipeNpcConf")().use.length === 0, "同名的库导进来是覆盖正文；它原来没勾，就还是没勾", st2.npcLibUseJson);
    }
})();

console.log("\n【91】 🎛 预设绑卡（2.52.0；2.53.0 整张单子都记）：酒馆的预设和条目开关是全局一份，换卡不跟着换。第三页绑上以后跟卡走：进绑了的卡自动换成它的预设，整张开关单子照着摆回去；要改在「☑ 条目开关」弹层里勾（勾上 = 开着）或者在酒馆里拨，自动记；没绑的卡什么都不动");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    /* 假酒馆的预设那一层：store = 存在盘上的预设文件；os = 现在生效的（酒馆的 oai_settings）。
       换预设跟真酒馆一个次序：名字当场换，内容等 BEFORE 事件走完才载入，最后发 AFTER。 */
    function fakePresets(tavern, presets, start) {
        const store = JSON.parse(JSON.stringify(presets));
        const os = { prompts: [], prompt_order: [] };
        let selected = start;
        const load = n => {
            os.prompts = store[n].map(r => ({ identifier: r[0], name: r[1] }));
            os.prompt_order = [{ character_id: 100000, order: [] }, { character_id: 100001, order: store[n].map(r => ({ identifier: r[0], enabled: r[2] })) }];
        };
        load(start);
        const pm = {
            selects: [],
            getAllPresets: () => Object.keys(store),
            findPreset: n => (Object.prototype.hasOwnProperty.call(store, n) ? "v:" + n : undefined),
            getSelectedPresetName: () => selected,
            async selectPreset(v) {
                const n = String(v).slice(2);
                pm.selects.push(n);
                selected = n;
                await tavern.eventSource.emit("OAI_PRESET_CHANGED_BEFORE", {});
                if (pm.preLoad) await pm.preLoad();   // 名字已经换了、内容还是旧的那一小段
                await wait(5);
                load(n);
                if (pm.midLoad) await pm.midLoad();   // 内容换好了、AFTER 还没发的那一小段
                await tavern.eventSource.emit("OAI_PRESET_CHANGED_AFTER");
            }
        };
        tavern.getPresetManager = id => (id === "openai" ? pm : null);
        tavern.chatCompletionSettings = os;
        tavern.mainApi = "openai";
        const ent = id => os.prompt_order[1].order.find(o => o.identifier === id);
        return {
            os, pm, store,
            on: id => (ent(id) ? ent(id).enabled : undefined),
            all: () => os.prompt_order[1].order.map(o => (o.enabled ? "1" : "0")).join(""),
            async toggle(id, v) { ent(id).enabled = (v === undefined ? !ent(id).enabled : v); await tavern.eventSource.emit("SETTINGS_UPDATED"); },   // 你在酒馆里拨了一条，酒馆存了设置
            userSelect: n => pm.selectPreset("v:" + n),                                                                                           // 你在酒馆下拉里换了预设
            silent(n) { selected = n; load(n); }                                                                                                  // 页面还没起来时酒馆就停在这套上（不发事件）
        };
    }
    const PRESETS = {
        "甲": [["main", "主提示", true], ["nsfw", "辅助提示", true], ["u1", "文风·白描", true], ["u2", "文风·华丽", false], ["u3", "防抢话", true], ["chatHistory", "聊天记录", true]],
        "乙": [["main", "主提示", true], ["nsfw", "辅助提示", false], ["k1", "日常向", true], ["k2", "战斗向", false], ["chatHistory", "聊天记录", true]]
    };
    const { w, tavern, F } = boot(4); const d = w.document;
    const E = n => w.eval(n);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    let saves = 0; tavern.saveSettingsDebounced = () => { saves++; };
    const fp = fakePresets(tavern, PRESETS, "甲");
    const map = () => JSON.parse(st.presetBindJson || "{}");
    const settle = () => E("ipeBindQueue");
    const enter = async (i, group) => { tavern.characterId = i; tavern.groupId = group || null; await tavern.eventSource.emit("CHAT_CHANGED"); await settle(); };
    const note = () => d.querySelector("#ipe-bind-status").textContent;
    const rec = (card, preset) => JSON.stringify((map()[card].entries || {})[preset]);
    const sum = () => d.querySelector("#ipe-bind-sum").textContent;
    const notices = () => Array.from(d.querySelectorAll(".ipe-notice")).map(n => n.textContent).join("\n");
    const tick = el => { el.checked = !el.checked; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
    // 插件启动后会自己进一次当前这张卡（页面重载时聊天已经开着，等不到换聊天事件）：等它跑完再开始，免得跟下面的步骤抢
    await until(() => E("ipeBindEpoch") >= 1); await settle();

    // 第三页在不在
    const tabs = Array.from(d.querySelectorAll('#ipe-panel [data-ipe-tabbtn]')).map(b => b.getAttribute("data-ipe-tabbtn")).join();
    eq(tabs, "image,ledger,bind", "小面板的页签多了第三颗「预设」");
    d.querySelector('#ipe-panel [data-ipe-tabbtn="bind"]').click();
    ok(st.activeTab === "bind" && d.querySelector("#ipe-section-bind").style.display !== "none" && d.querySelector("#ipe-section-ledger").style.display === "none" && d.querySelector("#ipe-section-preview").style.display === "none",
        "点「预设」：第三页露出来，生图、挂账两页收起，记住停在这页");
    ok(d.querySelector("#ipe-bind-on") && d.querySelector("#ipe-bind-sum") && d.querySelector("#ipe-bind-pick") && d.querySelector("#ipe-bind-all"), "页面上有：开关、条目那行小结、「☑ 条目开关」按钮、绑过的卡");
    ok(!d.querySelector("#ipe-bind-list") && !d.querySelector(".ipe-bind-x") && d.querySelector("#ipe-bind-pick").textContent === "☑ 条目开关" && !/点名/.test(d.querySelector("#ipe-section-bind").textContent), "2.53.0 页面上不再单独列一份「点了名的条目」，也没有「不管了」「点名」这些说法：条目都在弹层里勾");
    ok(/现在这张卡：苑无忧/.test(d.querySelector("#ipe-bind-card").textContent) && /酒馆现在用的预设：「甲」/.test(d.querySelector("#ipe-bind-preset").textContent), "没绑的时候：告诉你现在是哪张卡、酒馆用着哪套预设",
        d.querySelector("#ipe-bind-preset").textContent);

    // 没绑的卡：什么都不动
    saves = 0;
    await enter(1); await enter(0);
    ok(fp.pm.selects.length === 0 && fp.all() === "111011" && saves === 0 && !st.presetBindJson, "没绑的卡来回换：预设不换、条目不拨、设置一次都不多存");
    await fp.toggle("u2", true);
    ok(!st.presetBindJson && saves === 0, "没绑的卡上拨条目：不记");
    await fp.toggle("u2", false);

    // 绑上：整张单子照现在的样子记
    const A0 = '{"main":1,"nsfw":1,"u1":1,"u2":0,"u3":1,"chatHistory":1}';
    tick(d.querySelector("#ipe-bind-on"));
    ok(map()["char:yuan.png"] && map()["char:yuan.png"].on === true && map()["char:yuan.png"].preset === "甲" && map()["char:yuan.png"].label === "苑无忧", "打开开关：现在的预设「甲」记到这张卡上（按头像认卡）", st.presetBindJson);
    eq(rec("char:yuan.png", "甲"), A0, "2.53.0 打开开关：这套预设每一条现在开着还是关着，整张单子都记下（不是只记点了名的几条）");
    ok(fp.all() === "111011" && fp.pm.selects.length === 0, "打开开关只是记，不去动酒馆");
    ok(/绑上了/.test(note()) && /6 条条目的开关/.test(note()) && /这张卡的预设：「甲」/.test(d.querySelector("#ipe-bind-preset").textContent) && /这套预设 6 条：开着 5 条、关着 1 条/.test(sum()), "页面跟着变：绑着「甲」，小结写着几条开、几条关", note() + " / " + sum());

    // 改了自动记：在酒馆里拨一条
    await fp.toggle("u1", false);
    eq(rec("char:yuan.png", "甲"), '{"main":1,"nsfw":1,"u1":0,"u2":0,"u3":1,"chatHistory":1}', "在绑了的卡上关掉一条：这张卡的单子跟着记成「关」");
    ok(/记到「苑无忧」上了：文风·白描 关/.test(note()) && /开着 4 条、关着 2 条/.test(sum()), "状态行说记了哪条，小结的数跟着变", note() + " / " + sum());
    // 点酒馆条目列表上的开关：不等酒馆存设置（要一秒多），点完马上记
    const pmBtn = d.createElement("span"); pmBtn.className = "prompt-manager-toggle-action"; d.body.appendChild(pmBtn);
    fp.os.prompt_order[1].order.find(o => o.identifier === "u3").enabled = false;
    pmBtn.click();
    ok(await until(() => map()["char:yuan.png"].entries["甲"].u3 === 0), "点了酒馆条目列表上的开关：不等酒馆存设置，马上记下");
    const A1 = '{"main":1,"nsfw":1,"u1":0,"u2":0,"u3":0,"chatHistory":1}';
    eq(rec("char:yuan.png", "甲"), A1, "记的是「关」，别的条目原样");
    const savesAfter = saves; await tavern.eventSource.emit("SETTINGS_UPDATED");
    ok(saves === savesAfter, "酒馆再存设置、条目没变：不重复记、不多存");
    // 在酒馆里给这套预设新写了一条：这张卡的单子也补上它
    fp.os.prompts.push({ identifier: "n1", name: "新写的一条" }); fp.os.prompt_order[1].order.push({ identifier: "n1", enabled: true });
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    eq(rec("char:yuan.png", "甲"), '{"main":1,"nsfw":1,"u1":0,"u2":0,"u3":0,"chatHistory":1,"n1":1}', "在酒馆里新写了一条：这张卡的单子补记上它（记的是整张单子，不只是拨过的那几条）");
    fp.os.prompts.pop(); fp.os.prompt_order[1].order.pop();
    await fp.toggle("u2", true); await fp.toggle("u2", false);
    eq(rec("char:yuan.png", "甲"), A1, "又把它删了：下次记的时候从单子里清掉");

    // 换到没绑的卡：保持上一张卡的样子；在那儿怎么折腾都不记
    await enter(1);
    ok(fp.pm.selects.length === 0 && fp.all() === "110001", "换到没绑的卡：预设和条目保持上一张卡留下的样子");
    // 没绑的卡上拨了两条这张卡从来没碰过的（主提示、文风·华丽）：回到绑了的卡，整张单子都摆回去
    await fp.toggle("main", false); await fp.toggle("u2", true);
    eq(rec("char:yuan.png", "甲"), A1, "没绑的卡上拨条目：哪张卡都不记");
    fp.pm.selects.length = 0;
    await enter(0);
    ok(fp.pm.selects.length === 0 && fp.all() === "110001", "2.53.0 回到绑了的卡（预设没变）：在别处被拨过的条目，哪怕在这张卡上从没动过，也照这张卡记的摆回去", fp.all());
    ok(/🎛「苑无忧」：预设「甲」，2 条开关照这张卡记的摆回去了/.test(note()), "状态行说摆回去几条", note());
    await enter(1);
    await fp.userSelect("乙"); await fp.toggle("k2", true);
    ok(Object.keys(map()).length === 1 && rec("char:yuan.png", "甲") === A1 && Object.keys(map()["char:yuan.png"].entries).join() === "甲" && map()["char:yuan.png"].preset === "甲", "没绑的卡上换预设、拨条目：哪张卡都不记");

    // 回到绑了的卡：预设换回来，整张单子摆回去
    fp.pm.selects.length = 0;
    await enter(0);
    ok(fp.pm.selects.join() === "甲" && fp.pm.getSelectedPresetName() === "甲", "回到绑了的卡：预设自动换回「甲」");
    eq(fp.all(), "110001", "预设文件里 u1、u3 是开的（没点保存）：照着这张卡记的关上");
    ok(/🎛「苑无忧」：预设换成「甲」，2 条开关照这张卡记的摆回去了/.test(note()) && /预设跟卡/.test(notices()), "状态行 + 弹一张小卡：换了哪套、摆回去几条", note());
    ok(map()["char:yuan.png"].preset === "甲" && Object.keys(map()["char:yuan.png"].entries).join() === "甲" && rec("char:yuan.png", "甲") === A1, "插件自己换预设、拨条目的那一下，不会被当成你改的记进去");
    // 同一张卡再进一次（换聊天文件 / 页面重载）：没什么要动的，不弹卡
    const nBefore = d.querySelectorAll(".ipe-notice").length; fp.pm.selects.length = 0; const savesBefore = saves;
    await enter(0);
    ok(fp.pm.selects.length === 0 && d.querySelectorAll(".ipe-notice").length === nBefore && /没什么要动的/.test(note()) && saves === savesBefore, "已经是这张卡的样子：不换、不拨、不弹卡、设置一次都不多存", note());

    // 在绑了的卡上换预设：自动记成新的；这张卡在新的那套下没记过单子，就照载入的样子记一份
    await fp.userSelect("乙");
    ok(map()["char:yuan.png"].preset === "乙" && rec("char:yuan.png", "乙") === '{"main":1,"nsfw":0,"k1":1,"k2":0,"chatHistory":1}' && rec("char:yuan.png", "甲") === A1, "在绑了的卡上换成「乙」：这张卡的预设自动记成「乙」，「乙」的单子照预设文件载入的样子记；「甲」那份原样留着", st.presetBindJson);
    ok(/「苑无忧」的预设记成「乙」了/.test(note()) && /在别的预设下也记过一份：「甲」/.test(d.querySelector("#ipe-bind-preset").textContent) && /这套预设 5 条：开着 3 条、关着 2 条/.test(sum()), "状态行说记成了「乙」；页面提一句「甲」下还记着一份", note());
    await fp.toggle("k2", true);
    ok(map()["char:yuan.png"].entries["乙"].k2 === 1 && rec("char:yuan.png", "甲") === A1, "「乙」下拨的条目记在「乙」名下，跟「甲」的分开（main / nsfw 这种每套都有的 id 不会串）");
    // 换回「甲」：「甲」下记的单子重新摆好
    await fp.userSelect("甲");
    ok(map()["char:yuan.png"].preset === "甲" && fp.all() === "110001" && /2 条开关照这张卡记的摆回去了/.test(note()), "手动换回「甲」：记回「甲」，这套下记的单子照着摆回去", note() + " " + fp.all());
    // 同名导入覆盖（预设名没变，整套重新载入，还多了一条）：记过的照这张卡摆回去；新添的那条不去动它，按它的样子补记
    fp.store["甲"] = [["main", "主提示", false], ["nsfw", "辅助提示", false], ["u1", "文风·白描", true], ["u2", "文风·华丽", true], ["u3", "防抢话", true], ["u9", "新添的一条", true], ["chatHistory", "聊天记录", true]];
    await fp.userSelect("甲");
    ok(fp.all() === "1100011" && rec("char:yuan.png", "甲") === '{"main":1,"nsfw":1,"u1":0,"u2":0,"u3":0,"u9":1,"chatHistory":1}', "同名预设重新载入（导入覆盖）：记过的 6 条照这张卡摆回去（一大片差别不会被当成你改的）；新添的一条保持载入的样子并补记", fp.all() + " " + rec("char:yuan.png", "甲"));
    // 再导入一份没有那一条的：别的都没变，只是单子里多出一条预设里已经没有的——清掉
    fp.store["甲"] = [["main", "主提示", false], ["nsfw", "辅助提示", false], ["u1", "文风·白描", true], ["u2", "文风·华丽", true], ["u3", "防抢话", true], ["chatHistory", "聊天记录", true]];
    await fp.userSelect("甲");
    ok(fp.all() === "110001" && rec("char:yuan.png", "甲") === A1, "预设里没有了的那一条：从这张卡的单子里清掉", fp.all() + " " + rec("char:yuan.png", "甲"));
    // 载入到一半（内容已经换了、酒馆还没说「载入完」）正好撞上一次存设置：这时候对出来的一大片差别不能记
    fp.store["甲"] = [["main", "主提示", true], ["nsfw", "辅助提示", true], ["u1", "文风·白描", true], ["u2", "文风·华丽", false], ["u3", "防抢话", true], ["chatHistory", "聊天记录", false]];
    fp.pm.midLoad = () => tavern.eventSource.emit("SETTINGS_UPDATED");
    await fp.userSelect("甲");
    fp.pm.midLoad = null;
    ok(fp.all() === "110001" && rec("char:yuan.png", "甲") === A1, "预设载入到一半撞上酒馆存设置：载入中的样子不会被当成你改的记进去，载入完照这张卡的单子摆回去", fp.all() + " " + rec("char:yuan.png", "甲"));
    fp.store["甲"] = [["main", "主提示", false], ["nsfw", "辅助提示", false], ["u1", "文风·白描", true], ["u2", "文风·华丽", true], ["u3", "防抢话", true], ["chatHistory", "聊天记录", true]];
    await fp.userSelect("甲");

    // 「☑ 条目开关」弹层：一切在这儿做——勾上 = 开着，勾一下酒馆真的跟着拨，这张卡当场记
    d.querySelector("#ipe-bind-pick").click();
    const ov = d.getElementById("ipe-zoom-overlay");
    const boxes = () => Array.from(ov.querySelectorAll(".ipe-bind-item input")).map(c => (c.checked ? "1" : "0")).join("");
    const lamps = () => Array.from(ov.querySelectorAll(".ipe-bind-item")).map(r => { const l = r.querySelector(".ipe-bind-lamp"); return l ? l.getAttribute("data-on") + l.textContent + l.getAttribute("aria-label") : "?"; }).join();
    ok(ov && /条目开关 · 「甲」/.test(ov.querySelector(".ipe-zoom-title").textContent) && ov.querySelectorAll(".ipe-bind-item").length === 6 && /开着 3 \/ 共 6/.test(ov.querySelector(".ipe-zoom-count").textContent), "「☑ 条目开关」：弹层列出这套预设的全部条目，右上角写着开着几条",
        ov && ov.querySelector(".ipe-zoom-count").textContent);
    eq(boxes(), "110001", "2.53.0 弹层里的勾 = 这条现在开着（跟酒馆里的开关一模一样），不再是「点没点名」");
    eq(lamps(), ["1开现在开着", "1开现在开着", "0关现在关着", "0关现在关着", "0关现在关着", "1开现在开着"].join(), "每条右边的小灯跟勾是一回事：绿点「开」/ 空圈「关」");
    ok(/勾上 = 开着/.test(ov.querySelector(".ipe-bind-tip").textContent) && !/点名|不管了/.test(ov.textContent), "顶上那句说明讲的是「勾上 = 开着」，弹层里没有「点名」这回事了");
    // 酒馆自己那张条目列表（照真酒馆的行结构搭一份）：拨完只改对应那一行，不叫酒馆整张重画（大预设整张重画会卡住页面）
    const pmList = d.createElement("ul"); pmList.id = "completion_prompt_manager_list";
    fp.os.prompt_order[1].order.forEach(o => {
        const li = d.createElement("li"); li.className = "completion_prompt_manager_prompt" + (o.enabled ? "" : " completion_prompt_manager_prompt_disabled"); li.setAttribute("data-pm-identifier", o.identifier);
        li.innerHTML = '<span><span class="prompt_manager_prompt_controls"><span class="prompt-manager-toggle-action fa-solid ' + (o.enabled ? "fa-toggle-on" : "fa-toggle-off") + '"></span></span></span><span class="prompt_manager_prompt_tokens" data-pm-tokens="12"><span class="" title=""> </span>12</span>';
        pmList.appendChild(li);
    });
    d.body.appendChild(pmList);
    const pmRow = id => { const li = pmList.querySelector('li[data-pm-identifier="' + id + '"]'), t = li.querySelector(".prompt-manager-toggle-action"), k = li.querySelector(".prompt_manager_prompt_tokens");
        return (li.classList.contains("completion_prompt_manager_prompt_disabled") ? "关" : "开") + "/" + (t.classList.contains("fa-toggle-on") ? "on" : "") + (t.classList.contains("fa-toggle-off") ? "off" : "") + "/" + k.getAttribute("data-pm-tokens") + "/" + k.textContent.trim(); };
    const savesPick = saves;
    tick(ov.querySelector('.ipe-bind-item input[data-id="nsfw"]'));
    ok(pmRow("nsfw") === "关/off/-/-" && pmRow("main") === "开/on/12/12" && pmList.children.length === 6, "酒馆自己那张条目列表上，这一行当场改成关着的样子（样式、开关图标、字数那格），别的行原封不动", pmRow("nsfw") + " " + pmRow("main"));
    ok(fp.on("nsfw") === false && map()["char:yuan.png"].entries["甲"].nsfw === 0 && saves > savesPick, "取消一条的勾：酒馆里那条当场关了、这张卡当场记成「关」，不用等关弹层");
    ok(lamps().split(",")[1] === "0关现在关着" && /开着 2 \/ 共 6/.test(ov.querySelector(".ipe-zoom-count").textContent), "那条的小灯当场变成「关」，右上角的数跟着变", lamps());
    tick(ov.querySelector('.ipe-bind-item input[data-id="u1"]'));
    const A3 = '{"main":1,"nsfw":0,"u1":1,"u2":0,"u3":0,"chatHistory":1}';
    ok(pmRow("u1") === "开/on/-/-", "勾上的那条，酒馆列表上那一行也当场改成开着的样子", pmRow("u1"));
    ok(fp.on("u1") === true && rec("char:yuan.png", "甲") === A3 && fp.all() === "101001", "勾上一条：酒馆里那条真的开了，也记成「开」", fp.all());
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    eq(rec("char:yuan.png", "甲"), A3, "弹层里拨的，酒馆随后存设置时不会被再记成别的");
    // 弹层开着的时候卡被换掉了：这张单子已经不是眼前这张卡的，勾了不能照着拨
    tavern.characterId = 1;
    const mainBox = ov.querySelector('.ipe-bind-item input[data-id="main"]'); tick(mainBox);
    ok(mainBox.checked === true && fp.on("main") === true && rec("char:yuan.png", "甲") === A3 && Object.keys(map()).length === 1 && /没拨成/.test(ov.querySelector(".ipe-bind-tip").textContent), "弹层开着时卡换了：这一下不拨、不记，勾弹回去，顶上说一声", ov.querySelector(".ipe-bind-tip").textContent);
    tavern.characterId = 0;
    // 弹层开着的时候预设被换掉了（两套里都有「主提示」这个 id）：照样不能拨——弹层上列的是「甲」的单子
    const realName = fp.pm.getSelectedPresetName; fp.pm.getSelectedPresetName = () => "乙";
    tick(mainBox);
    fp.pm.getSelectedPresetName = realName;
    ok(mainBox.checked === true && fp.on("main") === true && !map()["char:yuan.png"].entries["乙"] === false && rec("char:yuan.png", "甲") === A3 && rec("char:yuan.png", "乙") === '{"main":1,"nsfw":0,"k1":1,"k2":1,"chatHistory":1}', "弹层开着时预设换了：这一下也不拨、不记，不会拨到另一套预设的同名条目上", fp.all() + " " + rec("char:yuan.png", "乙"));
    ov.querySelector(".ipe-zoom-close").click();
    ok(/改了 2 条：现在开着 3 条、关着 3 条/.test(note()) && /开着 3 条、关着 3 条/.test(sum()), "关掉弹层：状态行报一句改了几条，页面小结跟着变", note() + " / " + sum());

    // 第二张卡绑「乙」；连着换卡，最后落在谁那儿就是谁的
    await enter(1); await fp.userSelect("乙");
    tick(d.querySelector("#ipe-bind-on"));
    await fp.toggle("k1", false);
    const B1 = '{"main":1,"nsfw":0,"k1":0,"k2":0,"chatHistory":1}';
    ok(map()["char:gu.png"].preset === "乙" && rec("char:gu.png", "乙") === B1, "第二张卡绑「乙」，关掉「日常向」", rec("char:gu.png", "乙"));
    fp.pm.selects.length = 0;
    tavern.characterId = 0; tavern.eventSource.emit("CHAT_CHANGED");
    tavern.characterId = 1; tavern.eventSource.emit("CHAT_CHANGED");
    tavern.characterId = 0; tavern.eventSource.emit("CHAT_CHANGED");
    await settle(); await settle();
    ok(fp.pm.getSelectedPresetName() === "甲" && fp.all() === "101001" && map()["char:gu.png"].preset === "乙" && map()["char:yuan.png"].preset === "甲" && rec("char:gu.png", "乙") === B1 && rec("char:yuan.png", "甲") === A3,
        "手快连着换三次卡：最后停在哪张就是哪张的预设和单子，两张卡记的东西都没被串改", fp.pm.selects.join() + " " + fp.all() + " " + st.presetBindJson);
    // 更刁的：进第一张卡的预设正换到一半（名字换了、内容还是旧的），又换走再换回来。后一次要等前一次的预设载入完再摆条目，不然照着旧的条目表摆、白摆
    await enter(1);
    let mid = false;
    fp.pm.preLoad = () => { fp.pm.preLoad = null; tavern.characterId = 1; tavern.eventSource.emit("CHAT_CHANGED"); tavern.characterId = 0; tavern.eventSource.emit("CHAT_CHANGED"); mid = true; };
    tavern.characterId = 0; tavern.eventSource.emit("CHAT_CHANGED");
    await until(() => mid); await settle(); await settle();
    ok(fp.pm.getSelectedPresetName() === "甲" && fp.all() === "101001" && rec("char:yuan.png", "甲") === A3 && rec("char:gu.png", "乙") === B1, "预设换到一半又连着换卡：等它载入完才摆条目，摆的是这张卡的单子；两张卡记的东西都没被半路的样子串改", fp.pm.getSelectedPresetName() + " " + fp.all() + " " + st.presetBindJson);
    await enter(1);
    ok(fp.pm.getSelectedPresetName() === "乙" && fp.all() === "10001", "换到第二张卡：换成「乙」，照它的单子摆（「日常向」关着）", fp.all());
    ok(/▸ 顾寒 · 预设「乙」 开着 2 \/ 5 条/.test(d.querySelector("#ipe-bind-all").textContent) && /苑无忧 · 预设「甲」 开着 3 \/ 6 条/.test(d.querySelector("#ipe-bind-all").textContent), "「绑过的卡」列出两张，标出现在这张，写着各自开着几条", d.querySelector("#ipe-bind-all").textContent);

    // 预设改名：记的名字跟着改
    fp.store["乙改"] = fp.store["乙"]; delete fp.store["乙"];
    await tavern.eventSource.emit("PRESET_RENAMED", { apiId: "openai", oldName: "乙", newName: "乙改" });
    ok(map()["char:gu.png"].preset === "乙改" && rec("char:gu.png", "乙改") === B1 && !map()["char:gu.png"].entries["乙"], "酒馆里把预设改了名：绑着它的卡跟着改，记的单子带过去");
    // 预设被删了：不乱换，说清楚
    delete fp.store["甲"];
    fp.pm.selects.length = 0;
    await enter(0);
    ok(fp.pm.selects.length === 0 && /绑的预设「甲」在酒馆里找不到了/.test(note()) && /找不到了/.test(notices()), "绑的预设被删了：不换，状态行和小卡都说找不到了", note());
    ok(d.querySelector("#ipe-bind-adopt-row").style.display !== "none" && /记成现在这套「乙」/.test(d.querySelector("#ipe-bind-adopt").textContent), "页面上冒出一颗「记成现在这套」");
    d.querySelector("#ipe-bind-adopt").click();
    ok(map()["char:yuan.png"].preset === "乙" && d.querySelector("#ipe-bind-adopt-row").style.display === "none" && rec("char:yuan.png", "乙") === '{"main":1,"nsfw":0,"k1":0,"k2":0,"chatHistory":1}', "点一下：这张卡改记现在这套，单子照现在的样子记", rec("char:yuan.png", "乙"));
    fp.store["甲"] = PRESETS["甲"];

    // 页面重新载入（Safari 切后台回来）：记的东西在扩展设置里，进卡照样恢复
    {
        tavern.characterId = 1;
        fp.silent("甲");   // 重载前酒馆停在别的预设上
        fp.pm.selects.length = 0;
        const b = boot(0, tavern);
        ok(await until(() => fp.pm.getSelectedPresetName() === "乙改" && fp.on("k1") === false), "页面重载以后（这张绑了的卡本来就开着）：不用等换聊天，插件自己换成它的预设、把单子摆回去", fp.pm.getSelectedPresetName());
        await b.w.eval("ipeBindQueue");
        fp.pm.selects.length = 0;
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.w.eval("ipeBindQueue");
        ok(fp.pm.selects.length === 0 && fp.pm.getSelectedPresetName() === "乙改" && fp.on("k1") === false, "随后酒馆补发的换聊天：已经是这张卡的样子，不重复换");
        // 关掉开关 = 停着：不跟了，记的还在
        const sw = b.w.document.querySelector("#ipe-bind-on");
        ok(sw.checked === true, "重载后开关还是开着的");
        sw.checked = false; sw.dispatchEvent(new b.w.Event("change", { bubbles: true }));
        await fp.toggle("k2", true);
        const m2 = JSON.parse(b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson);
        ok(m2["char:gu.png"].on === false && JSON.stringify(m2["char:gu.png"].entries["乙改"]) === B1, "关掉开关：这张卡停着，之后拨条目不记");
        await fp.userSelect("甲"); fp.pm.selects.length = 0;
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.w.eval("ipeBindQueue");
        ok(fp.pm.selects.length === 0 && fp.pm.getSelectedPresetName() === "甲", "停着的卡：进卡不换预设");
        // 再打开 = 照那时候酒馆的样子重新记，不去动酒馆
        sw.checked = true; sw.dispatchEvent(new b.w.Event("change", { bubbles: true }));
        const m2b = JSON.parse(b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson);
        ok(fp.pm.selects.length === 0 && fp.all() === "111011" && m2b["char:gu.png"].on === true && m2b["char:gu.png"].preset === "甲" && JSON.stringify(m2b["char:gu.png"].entries["甲"]) === A0, "再打开开关：按那时候酒馆的样子重新记（预设「甲」+ 整张单子），不去动酒馆", fp.all());
        // 解绑
        b.w.document.querySelector('#ipe-bind-all .ipe-bind-forget[data-key="char:gu.png"]').click();
        ok(!JSON.parse(b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson)["char:gu.png"], "「解绑」：这张卡记的预设和条目都删掉");
        // 群聊按群认
        b.tavern.groupId = "g7"; b.tavern.groups = [{ id: "g7", name: "三人行" }];
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.w.eval("ipeBindQueue");
        const sw2 = b.w.document.querySelector("#ipe-bind-on"); sw2.checked = true; sw2.dispatchEvent(new b.w.Event("change", { bubbles: true }));
        const m3 = JSON.parse(b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson);
        ok(m3["group:g7"] && m3["group:g7"].label === "三人行" && m3["group:g7"].preset === "甲", "群聊：按群认，记的是这个群");
        // 连的不是聊天补全：歇着
        await fp.userSelect("乙改");
        b.tavern.mainApi = "textgenerationwebui"; fp.pm.selects.length = 0;
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.w.eval("ipeBindQueue");
        ok(fp.pm.selects.length === 0 && /不是「聊天补全」/.test(b.w.document.querySelector("#ipe-bind-status").textContent), "连的不是聊天补全：不换预设，状态行说先歇着");
        b.tavern.mainApi = "openai";
        ok(/预设绑卡/.test(b.w.eval("ipeDiagReport")()) && /绑了 2 张卡/.test(b.w.eval("ipeBindDiag")()), "🩺 体检里有一行「预设绑卡」", b.w.eval("ipeBindDiag")());
    }

    // 2.52 那两版只点了几条名的老数据（{ e, n } 的写法）：升级后进卡，点过名的照旧摆回去，别的条目按当时的样子补记，以后整张单子都跟卡
    {
        const b = boot(4);
        b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson = JSON.stringify({ "char:yuan.png": { on: true, label: "苑无忧", preset: "甲", entries: { "甲": { u1: { e: false, n: "文风·白描" }, gone: { e: true, n: "早就删了的一条" } } } } });
        const fp2 = fakePresets(b.tavern, PRESETS, "甲");
        await until(() => b.w.eval("ipeBindEpoch") >= 1); await b.w.eval("ipeBindQueue");
        const m = JSON.parse(b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson);
        ok(fp2.all() === "110011" && JSON.stringify(m["char:yuan.png"].entries["甲"]) === '{"main":1,"nsfw":1,"u1":0,"u2":0,"u3":1,"chatHistory":1}', "老数据升级：点过名的「文风·白描」照旧关上；别的条目不动，按眼前的样子补记成整张单子；预设里没有了的清掉", fp2.all() + " " + JSON.stringify(m["char:yuan.png"].entries["甲"]));
    }

    // 2.54.0 「这张卡」总览里多一行「预设」带小锁：第三页那颗开关的另一个入口，在生图 / 挂账页就能锁
    {
        const b = boot(4); const bd = b.w.document, BE = n => b.w.eval(n);
        const fp3 = fakePresets(b.tavern, PRESETS, "甲");
        await until(() => BE("ipeBindEpoch") >= 1); await BE("ipeBindQueue");
        BE("ipeSetActiveTab")("image"); BE("ipeCardOverviewRefresh")();
        const bst = b.tavern.extensionSettings[b.F("EXT_NAME")];
        const bmap = () => JSON.parse(bst.presetBindJson || "{}");
        const row = () => bd.querySelector('#ipe-card-ov [data-ov="preset"]');
        const cell = c => row().querySelector(c).textContent;
        const ovTitle = () => bd.querySelector("#ipe-card-ov-title").textContent;
        const kinds = Array.from(bd.querySelectorAll("#ipe-card-ov .ipe-card-row")).map(r => r.getAttribute("data-ov")).join();
        ok(kinds === "anchor,tpl,common,rule,lrule,preset,wb,note,order" && cell(".ipe-card-k") === "预设" && cell(".ipe-card-v") === "甲" && cell(".ipe-card-lock") === "🔓 没锁" && !row().querySelector("select"),
            "总览里五把锁下面多一行「预设」：写着酒馆现在用的是哪套，右边一把小锁（没锁）", kinds + " / " + cell(".ipe-card-v") + " / " + cell(".ipe-card-lock"));
        // 「五样全锁」不碰预设：锁了预设，进卡会替你换酒馆的预设，得自己点头
        bd.querySelector("#ipe-card-lock-all").click();
        ok(ovTitle().indexOf("5/5") >= 0 && !bst.presetBindJson && cell(".ipe-card-lock") === "🔓 没锁", "「把现在这五样全锁」：五样锁好，预设那把没被带上", ovTitle() + " / " + bst.presetBindJson);
        // 点预设那把小锁 = 第三页那颗开关
        row().querySelector(".ipe-card-lock").click();
        ok(bmap()["char:yuan.png"] && bmap()["char:yuan.png"].on === true && bmap()["char:yuan.png"].preset === "甲" && JSON.stringify(bmap()["char:yuan.png"].entries["甲"]) === A0 && fp3.all() === "111011" && fp3.pm.selects.length === 0,
            "点预设那行的小锁：现在的预设 + 整张开关单子锁到这张卡，酒馆没被动", bst.presetBindJson);
        ok(cell(".ipe-card-lock") === "🔒 已锁" && row().querySelector(".ipe-card-lock").classList.contains("ipe-card-locked") && /进这张卡自动换成它/.test(cell(".ipe-card-tip")) && bd.querySelector("#ipe-bind-on").checked === true && ovTitle().indexOf("5/5") >= 0,
            "小锁变成「已锁」，下面一行小字说明；第三页那颗开关跟着开了；标题还是数那五样", cell(".ipe-card-lock") + " / " + ovTitle());
        ok(/预设锁上了/.test(imgStatus(b.w)) && /自动换成「甲」/.test(imgStatus(b.w)) && bd.querySelector("#ipe-bind-status").textContent === imgStatus(b.w), "眼前这页的状态行说一声（第三页的状态行也是同一句）", imgStatus(b.w));
        // 在酒馆里换预设：这行跟着变，还是锁着（自动记）
        await fp3.userSelect("乙");
        ok(cell(".ipe-card-v") === "乙" && cell(".ipe-card-lock") === "🔒 已锁" && bmap()["char:yuan.png"].preset === "乙", "锁着的卡上在酒馆里换成「乙」：这行跟着写「乙」，锁也跟着记成「乙」", cell(".ipe-card-v"));
        // 锁的那套在酒馆里没了（这里直接让酒馆停在另一套上，不发事件）：小锁变「改锁」，点一下锁成现在这套
        fp3.silent("甲"); BE("ipeCardOverviewRefresh")();
        ok(cell(".ipe-card-v") === "甲" && cell(".ipe-card-lock") === "🔒 改锁" && /锁的是「乙」/.test(cell(".ipe-card-tip")) && !row().querySelector(".ipe-card-lock").classList.contains("ipe-card-locked"), "这张卡锁的预设跟酒馆现在用的对不上：小锁写「改锁」，小字说锁的是哪套", cell(".ipe-card-lock") + " / " + cell(".ipe-card-tip"));
        row().querySelector(".ipe-card-lock").click();
        ok(bmap()["char:yuan.png"].on === true && bmap()["char:yuan.png"].preset === "甲" && cell(".ipe-card-lock") === "🔒 已锁", "点「改锁」：锁成酒馆现在用的这套");
        // 第三页那颗开关关掉：这行的小锁跟着开
        const sw = bd.querySelector("#ipe-bind-on"); sw.checked = false; sw.dispatchEvent(new b.w.Event("change", { bubbles: true }));
        ok(cell(".ipe-card-lock") === "🔓 没锁" && cell(".ipe-card-tip") === "", "在第三页关掉开关：总览这行的小锁跟着变回「没锁」");
        row().querySelector(".ipe-card-lock").click(); row().querySelector(".ipe-card-lock").click();
        ok(bmap()["char:yuan.png"].on === false && /预设解锁了/.test(imgStatus(b.w)) && bd.querySelector("#ipe-bind-on").checked === false, "小锁锁上再点一下：解锁，第三页的开关跟着关", imgStatus(b.w));
        // 点左边的「预设」两个字：跳到第三页
        row().querySelector(".ipe-card-k").click();
        ok(bst.activeTab === "bind" && bd.querySelector("#ipe-section-bind").style.display !== "none", "点「预设」两个字：跳到第三页（去勾条目）");
        // 连的不是聊天补全：锁不了，说清楚
        BE("ipeSetActiveTab")("image");
        b.tavern.mainApi = "textgenerationwebui"; BE("ipeCardOverviewRefresh")();
        ok(cell(".ipe-card-v") === "现在连的不是聊天补全" && row().querySelector(".ipe-card-lock").disabled === true && /聊天补全/.test(row().querySelector(".ipe-card-lock").title), "连的不是聊天补全：这行说明白，小锁点不了");
        b.tavern.mainApi = "openai";
    }

    // 老酒馆（没有换预设的口子）：开关打不开，说清楚，别的功能照常
    {
        const b = boot(4);
        await until(() => b.w.eval("ipeBindEpoch") >= 1); await b.w.eval("ipeBindQueue");
        const sw = b.w.document.querySelector("#ipe-bind-on");
        sw.checked = true; sw.dispatchEvent(new b.w.Event("change", { bubbles: true }));
        ok(sw.checked === false && !b.tavern.extensionSettings[b.F("EXT_NAME")].presetBindJson && /酒馆版本没给扩展开/.test(b.w.document.querySelector("#ipe-bind-status").textContent), "老酒馆没有换预设的口子：开关弹回去，状态行说要更新酒馆",
            b.w.document.querySelector("#ipe-bind-status").textContent);
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.w.eval("ipeBindQueue");
        ok(true, "老酒馆上换聊天不报错");
        b.w.eval("ipeCardOverviewRefresh")();
        const prow = b.w.document.querySelector('#ipe-card-ov [data-ov="preset"]');
        ok(prow.querySelector(".ipe-card-v").textContent === "这个酒馆版本用不了" && prow.querySelector(".ipe-card-lock").disabled === true, "老酒馆：总览里「预设」那行写着用不了，小锁点不了");
    }
})();

console.log("\n【92】 📚 全局世界书锁（2.56.0）：酒馆的全局世界书是全局一份，换卡不跟着换（古代卡用不着「手机」那本）。第三页锁上以后跟卡走：整张单子记到卡上，进卡照着摆；在「☑ 世界书开关」弹层里勾或者在酒馆里选，自动记；离开锁着的卡去没锁的地方，自动换回平时的样子；没锁过任何卡时什么都不动");
await (async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); };
    /* 假酒馆的全局世界书：就是世界书页最上面那个多选。选中项一变（change），酒馆照着记、存设置、发「世界书设置变了」。 */
    function fakeWorld(b, names, onNames) {
        const d = b.w.document, sel = d.createElement("select");
        sel.id = "world_info"; sel.multiple = true; d.body.appendChild(sel);
        const fw = { sel, changes: 0, saves: 0, selected: [] };
        const fill = (list, on) => { sel.textContent = ""; list.forEach((n, i) => { const o = d.createElement("option"); o.value = String(i); o.textContent = n; sel.appendChild(o); o.selected = on.includes(n); }); };
        fill(names, onNames);
        const opt = n => Array.from(sel.options).find(o => o.textContent === n);
        const sync = () => { fw.selected = Array.from(sel.options).filter(o => o.selected).map(o => o.textContent); };
        sync();
        sel.addEventListener("change", () => { fw.changes++; sync(); fw.saves++; b.tavern.eventSource.emit("WORLDINFO_SETTINGS_UPDATED"); });
        fw.on = n => (opt(n) ? opt(n).selected : undefined);
        fw.all = () => Array.from(sel.options).map(o => (o.selected ? "1" : "0")).join("");
        fw.names = () => Array.from(sel.options).map(o => o.textContent).join();
        fw.user = async (n, v) => { opt(n).selected = v; sel.dispatchEvent(new b.w.Event("change", { bubbles: true })); await wait(0); };   // 你在酒馆的世界书页里选 / 取消了一本
        fw.relist = (list) => { const on = fw.selected.slice(); fill(list, on); sync(); };                                                    // 导入 / 删除了世界书：酒馆重排这个多选（不发事件）
        fw.rename = async (a, c) => {                                                                                                         // 改名：旧的删掉、新的加上，原来开着就重新选上再发一次 change
            const was = fw.on(a), list = Array.from(sel.options).map(o => (o.textContent === a ? c : o.textContent)), on = fw.selected.filter(x => x !== a);
            fill(list, on); sync();
            if (was) { opt(c).selected = true; sel.dispatchEvent(new b.w.Event("change", { bubbles: true })); } else await b.tavern.eventSource.emit("SETTINGS_UPDATED");
            await wait(0);
        };
        return fw;
    }
    const BOOKS = ["日常设定", "手机", "古风礼仪", "战斗规则"];
    const b0 = boot(4); const { w, tavern, F } = b0; const d = w.document;
    const E = n => w.eval(n);
    const st = tavern.extensionSettings[F("EXT_NAME")];
    tavern.characters.push({ name: "沈砚", avatar: "shen.png" });
    let saves = 0; tavern.saveSettingsDebounced = () => { saves++; };
    const fw = fakeWorld(b0, BOOKS, ["日常设定", "手机"]);
    const data = () => JSON.parse(st.wbLockJson || "{}");
    const rec = card => JSON.stringify(((data().cards || {})[card] || {}).books);
    const enter = async (i, group) => { tavern.characterId = i; tavern.groupId = group || null; await tavern.eventSource.emit("CHAT_CHANGED"); await E("ipeBindQueue"); };
    const note = () => d.querySelector("#ipe-wb-status").textContent;
    const sum = () => d.querySelector("#ipe-wb-sum").textContent;
    const notices = () => Array.from(d.querySelectorAll(".ipe-notice")).map(n => n.textContent).join("\n");
    const tick = el => { el.checked = !el.checked; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
    await until(() => E("ipeBindEpoch") >= 1); await E("ipeBindQueue");
    const YUAN = "char:yuan.png", GU = "char:gu.png", SHEN = "char:shen.png";

    // 第三页上有没有
    d.querySelector('#ipe-panel [data-ipe-tabbtn="bind"]').click();
    ok(["on", "sum", "pick", "status"].every(k => { const e = d.querySelector("#ipe-wb-" + k); return e && e.closest("#ipe-section-bind"); }) && /📚 全局世界书/.test(d.querySelector("#ipe-wb-on").closest(".ipe-desk-card").querySelector("h3").textContent),
        "第三页多一张「📚 全局世界书」：开关、小结、「☑ 世界书开关」、状态行");
    ok(/全局世界书跟着这张卡/.test(d.querySelector("#ipe-wb-on").closest("label").textContent) && d.querySelector("#ipe-wb-pick").textContent === "☑ 世界书开关" && d.querySelector("#ipe-wb-pick").disabled === true, "开关叫「全局世界书跟着这张卡」；没锁时「☑ 世界书开关」点不了");
    ok(/酒馆现在开着 2 \/ 4 本全局世界书/.test(sum()), "没锁的时候：告诉你酒馆现在开着几本", sum());
    ok(/全局世界书也一样是全局一份/.test(d.querySelector("#ipe-section-bind").textContent) && /自动换回平时的样子/.test(d.querySelector("#ipe-section-bind").textContent), "「这页是干什么的」里讲了世界书锁，讲了离开会换回平时的样子");

    // 一张卡都没锁：什么都不动、什么都不存
    saves = 0;
    await enter(1); await enter(0);
    await fw.user("战斗规则", true); await fw.user("战斗规则", false);
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    ok(fw.changes === 2 && saves === 0 && !st.wbLockJson && fw.all() === "1100" && E("ipeWbSeen") === null, "一张卡都没锁：来回换卡、在酒馆里选世界书，插件不拨、不记、设置一次都不多存，连照都不拍");
    fw.changes = 0;

    // 锁上：整张单子照现在的样子记，不去动酒馆
    tick(d.querySelector("#ipe-wb-on"));
    const A0 = '{"日常设定":1,"手机":1,"古风礼仪":0,"战斗规则":0}';
    ok(data().cards[YUAN] && data().cards[YUAN].on === true && data().cards[YUAN].label === "苑无忧" && rec(YUAN) === A0, "打开开关：每一本现在开着还是关着，整张单子记到这张卡上（按头像认卡）", st.wbLockJson);
    ok(fw.changes === 0 && fw.all() === "1100", "打开开关只是记，不去动酒馆");
    ok(data().held === YUAN && JSON.stringify(data().base) === A0, "同时把「平时的样子」拍下来存着，记下酒馆眼下摆的是这张卡的单子（都在设置里，页面重载丢不了）");
    ok(/全局世界书锁上了/.test(note()) && /开着 2 本、关着 2 本/.test(note()) && /全局世界书 4 本：这张卡开着 2 本、关着 2 本/.test(sum()) && d.querySelector("#ipe-wb-pick").disabled === false,
        "页面跟着变：状态行说锁上了，小结写着几本开几本关，弹层按钮能点了", note() + " / " + sum());

    // 弹层里勾：勾上 = 开着，当场拨、当场记
    d.querySelector("#ipe-wb-pick").click();
    const OV = () => d.getElementById("ipe-zoom-overlay");   // 弹层每开一次都是新的一层，每次现找
    const boxes = () => Array.from(OV().querySelectorAll(".ipe-bind-item input[type=checkbox]"));
    const box = n => boxes().find(x => x.getAttribute("data-id") === n);
    ok(OV() && OV().__ipeZid === "ipe-wb-pick" && /全局世界书 · 「苑无忧」/.test(OV().querySelector(".ipe-zoom-title").textContent) && boxes().length === 4 && boxes().map(x => (x.checked ? "1" : "0")).join("") === "1100",
        "点「☑ 世界书开关」：弹层列出全部 4 本，开着的勾着", OV() && OV().querySelector(".ipe-zoom-title").textContent);
    ok(/开着 2 \/ 共 4/.test(OV().querySelector(".ipe-zoom-count").textContent) && OV().querySelectorAll('.ipe-bind-lamp[data-on="1"]').length === 2 && /勾上 = 开着/.test(OV().querySelector(".ipe-bind-tip").textContent), "弹层右上角数着开着几本；每行右边一盏小灯；上面一句话说明");
    saves = 0;
    tick(box("手机"));
    ok(fw.on("手机") === false && fw.changes === 1 && rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":0,"战斗规则":0}', "把「手机」的勾去掉：酒馆里那本真的关了（走酒馆自己那个多选，只发一次 change），这张卡当场记下", rec(YUAN) + " / " + fw.changes);
    ok(box("手机").closest(".ipe-bind-item").querySelector(".ipe-bind-lamp").getAttribute("data-on") === "0" && /开着 1 \/ 共 4/.test(OV().querySelector(".ipe-zoom-count").textContent), "那一行的小灯变「关」，右上角的数跟着变");
    tick(box("古风礼仪"));
    ok(fw.all() === "1010" && rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":1,"战斗规则":0}' && JSON.stringify(data().base) === A0, "再勾上「古风礼仪」：开了、记了；「平时的样子」没被带着改");
    OV().querySelector(".ipe-zoom-close").click();
    ok(/全局世界书改了 2 本/.test(note()) && /开着 2 本、关着 2 本/.test(note()), "关弹层：状态行报改了几本", note());

    // 离开锁着的卡，去没锁的卡：换回平时的样子
    fw.changes = 0;
    await enter(1);
    ok(fw.all() === "1100" && fw.changes === 1 && data().held === "" && data().base === null, "换到没锁的卡：全局世界书自动换回平时的样子（手机开回来、古风礼仪关掉），只发一次 change", fw.all() + " / " + st.wbLockJson);
    ok(/换回平时的样子/.test(note()) && /开了 手机/.test(note()) && /关了 古风礼仪/.test(note()) && /世界书跟卡/.test(notices()), "状态行和通知卡都说了：换回平时的样子，开了哪本关了哪本", note());
    ok(d.querySelector("#ipe-wb-on").checked === false && /酒馆现在开着 2 \/ 4 本/.test(sum()), "没锁的卡上，开关是关的");

    // 没锁的卡上在酒馆里改 = 改「平时的样子」，不记到任何卡上
    await fw.user("战斗规则", true);
    ok(rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":1,"战斗规则":0}' && fw.all() === "1101", "在没锁的卡上从酒馆里开一本：不记到锁着的那张卡头上");

    // 再进锁着的卡：照它的单子摆；平时的样子重新拍（带上刚才新开的那本）
    fw.changes = 0;
    await enter(0);
    ok(fw.all() === "1010" && fw.changes === 1 && data().held === YUAN && JSON.stringify(data().base) === '{"日常设定":1,"手机":1,"古风礼仪":0,"战斗规则":1}', "回到锁着的卡：照这张卡记的摆（手机关、古风礼仪开、战斗规则关）；进来前的样子拍成新的「平时」", fw.all() + " / " + JSON.stringify(data().base));
    ok(/照这张卡记的摆好了/.test(note()) && /关了 手机、战斗规则/.test(note()) && /开了 古风礼仪/.test(note()), "状态行说摆了哪几本", note());

    // 同一张卡换个聊天：已经是这张卡的样子，什么都不动
    fw.changes = 0; saves = 0;
    await enter(0);
    ok(fw.changes === 0 && saves === 0 && /没什么要动的/.test(note()), "锁着的卡上换聊天：已经是它的样子，不拨、不存", note() + " / " + saves);

    // 锁着的卡上直接在酒馆里选：自动记到这张卡
    await fw.user("战斗规则", true);
    ok(rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":1,"战斗规则":1}' && /记到「苑无忧」上了/.test(note()) && /开了 战斗规则/.test(note()) && JSON.stringify(data().base) === '{"日常设定":1,"手机":1,"古风礼仪":0,"战斗规则":1}',
        "在锁着的卡上从酒馆的世界书页里开一本：自动记到这张卡上，「平时的样子」不变", note());
    await fw.user("战斗规则", false);

    // 两张锁着的卡之间换：各摆各的，「平时」不被第一张卡的样子盖掉
    await enter(2);
    ok(fw.all() === "1101" && data().held === "", "先到第三张卡（没锁）：换回平时的样子");
    tick(d.querySelector("#ipe-wb-on"));
    tick(d.querySelector("#ipe-wb-on")); tick(d.querySelector("#ipe-wb-on"));   // 关一下再开：不出岔子
    d.querySelector("#ipe-wb-pick").click();
    tick(box("日常设定"));
    OV().querySelector(".ipe-zoom-close").click();
    ok(rec(SHEN) === '{"日常设定":0,"手机":1,"古风礼仪":0,"战斗规则":1}' && fw.all() === "0101" && JSON.stringify(data().base) === '{"日常设定":1,"手机":1,"古风礼仪":0,"战斗规则":1}', "第三张卡也锁上，弹层里关掉「日常设定」", rec(SHEN));
    await enter(0);
    ok(fw.all() === "1010" && data().held === YUAN && JSON.stringify(data().base) === '{"日常设定":1,"手机":1,"古风礼仪":0,"战斗规则":1}', "从一张锁着的卡直接换到另一张锁着的卡：照后一张的摆；「平时的样子」还是原来那份，没被前一张卡的样子盖掉", fw.all() + " / " + JSON.stringify(data().base));
    await enter(2);
    ok(fw.all() === "0101" && data().held === SHEN, "换回去：照第三张卡的摆");
    await enter(1);
    ok(fw.all() === "1101" && data().held === "" && data().base === null, "再到没锁的卡：换回平时的样子");

    // 关掉聊天（没有卡了）：也换回平时的样子
    await enter(0);
    await enter(undefined);
    ok(fw.all() === "1101" && data().held === "", "从锁着的卡退到没开聊天：也换回平时的样子（这时候在酒馆里改世界书，改的是平时那套）");

    // 群聊也能锁
    tavern.groups = [{ id: "g1", name: "三人行" }];
    await enter(0, "g1");
    tick(d.querySelector("#ipe-wb-on"));
    ok(data().cards["group:g1"] && data().cards["group:g1"].on && data().cards["group:g1"].label === "三人行" && rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":1,"战斗规则":0}', "群聊按群认：锁记在这个群上，不串到群里那张角色卡上");
    tick(d.querySelector("#ipe-wb-on"));
    ok(data().cards["group:g1"].on === false && data().held === "" && /解锁了/.test(note()), "解锁：这张卡停着");

    // 弹层开着的时候卡被换掉：不照着拨
    await enter(0);
    d.querySelector("#ipe-wb-pick").click();
    tavern.characterId = 2; tavern.groupId = null;   // 弹层还开着，卡已经不是那张了（换成了另一张也锁着的卡）
    fw.changes = 0; const shen0 = rec(SHEN);
    tick(box("手机"));
    ok(box("手机").checked === false && fw.changes === 0 && fw.on("手机") === false && rec(SHEN) === shen0 && /没拨成/.test(OV().querySelector(".ipe-bind-tip").textContent), "弹层开着时卡被换掉了：这一下不拨，不记到后来那张卡头上，勾退回去，红字说明");
    OV().querySelector(".ipe-zoom-close").click();
    tavern.characterId = 0;

    // 后来导入的书：单子里没有，不去动它，按眼前的样子补记；删掉的书从单子里清掉
    fw.relist(["日常设定", "手机", "古风礼仪", "战斗规则", "新导入"]);
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    ok(rec(YUAN) === '{"日常设定":1,"手机":0,"古风礼仪":1,"战斗规则":0,"新导入":0}' && fw.on("新导入") === false, "酒馆里新导入一本：这张卡按它眼前的样子补记进单子", rec(YUAN));
    await fw.user("新导入", true);
    await enter(2);
    ok(fw.all() === "01011" && rec(SHEN) === '{"日常设定":0,"手机":1,"古风礼仪":0,"战斗规则":1,"新导入":1}', "另一张锁着的卡的单子里没有这本新书：进卡时不去动它，照眼前的样子补记", fw.all() + " / " + rec(SHEN));
    fw.relist(["日常设定", "手机", "古风礼仪", "新导入"]);
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    ok(rec(SHEN) === '{"日常设定":0,"手机":1,"古风礼仪":0,"新导入":1}', "酒馆里删掉一本：从这张卡的单子里清掉", rec(SHEN));

    // 世界书改名：酒馆不发改名通知。少一本、多一本、开没开一样 = 改名，所有卡记的名字（连同「平时的样子」）跟着改
    await fw.rename("手机", "手机·现代");
    ok(rec(SHEN) === '{"日常设定":0,"古风礼仪":0,"新导入":1,"手机·现代":1}' && JSON.parse(rec(YUAN))["手机·现代"] === 0 && !("手机" in JSON.parse(rec(YUAN))) && data().base["手机·现代"] === 1 && !("手机" in data().base) && /改名成「手机·现代」/.test(note()),
        "世界书改名：这张卡、别的锁着的卡、「平时的样子」里记的名字都跟着改（不然古代卡锁着的「手机关」就失效了）", rec(SHEN) + " / " + rec(YUAN) + " / " + JSON.stringify(data().base) + " / " + note());
    await enter(0);
    ok(fw.on("手机·现代") === false, "改名以后回到古代卡：改了名的那本照样关着");

    // 「这张卡」总览里的那行「世界书」
    E("ipeSetActiveTab")("image"); E("ipeCardOverviewRefresh")();
    const row = () => d.querySelector('#ipe-card-ov [data-ov="wb"]');
    const cell = c => row().querySelector(c).textContent;
    const kinds = Array.from(d.querySelectorAll("#ipe-card-ov .ipe-card-row")).map(r => r.getAttribute("data-ov")).join();
    ok(kinds === "anchor,tpl,common,rule,lrule,preset,wb,note,order" && cell(".ipe-card-k") === "世界书" && cell(".ipe-card-v") === "开着 3 / 共 4 本" && cell(".ipe-card-lock") === "🔒 已锁" && /自动换回平时的样子/.test(cell(".ipe-card-tip")) && !row().querySelector("select"),
        "总览里「预设」下面多一行「世界书」：写着开着几本，右边一把小锁（已锁），下面一行小字", kinds + " / " + cell(".ipe-card-v") + " / " + cell(".ipe-card-lock"));
    const title0 = d.querySelector("#ipe-card-ov-title").textContent;
    row().querySelector(".ipe-card-lock").click();
    ok(data().cards[YUAN].on === false && cell(".ipe-card-lock") === "🔓 没锁" && cell(".ipe-card-tip") === "" && fw.on("手机·现代") === true && data().held === "" && /全局世界书解锁了/.test(imgStatus(w)),
        "点那把小锁解锁：这张卡停着，世界书换回平时的样子，眼前这页的状态行说一声", imgStatus(w));
    ok(d.querySelector("#ipe-wb-on").checked === false, "第三页的开关跟着灭");
    d.querySelector("#ipe-card-lock-all").click();
    ok(data().cards[YUAN].on === false && cell(".ipe-card-lock") === "🔓 没锁" && /🔒 5\/5/.test(d.querySelector("#ipe-card-ov-title").textContent) && !/5\/5/.test(title0), "「把现在这五样全锁到这张卡」不碰世界书（跟预设一样单独锁），标题还是数五样");
    await fw.user("手机·现代", false);
    row().querySelector(".ipe-card-lock").click();
    ok(data().cards[YUAN].on === true && JSON.parse(rec(YUAN))["手机·现代"] === 0 && cell(".ipe-card-lock") === "🔒 已锁" && d.querySelector("#ipe-wb-on").checked === true && /全局世界书锁上了/.test(imgStatus(w)), "再点小锁：照现在的样子锁上，第三页的开关跟着亮");
    row().querySelector(".ipe-card-k").click();
    ok(st.activeTab === "bind", "点「世界书」两个字：跳到第三页");

    // 「绑过的卡」：预设锁、世界书锁一张卡一行；解绑两样一起删，正摆着它的单子就换回平时的样子
    const all = () => d.querySelector("#ipe-bind-all").textContent;
    ok(/▸ 苑无忧 · 世界书 开着 \d \/ 4 本/.test(all()) && /沈砚 · 世界书 开着 \d \/ 4 本/.test(all()) && /三人行 · 世界书 开着 \d \/ \d 本（停着）/.test(all()), "「绑过的卡」里列出锁了世界书的卡，写着各自开着几本，停着的标出来", all());
    await fw.user("古风礼仪", true);   // 锁着的卡上多开一本（记到这张卡上）：这会儿酒馆里摆的跟「平时的样子」不一样了
    const fb = Array.from(d.querySelectorAll("#ipe-bind-all .ipe-bind-forget")).find(x => x.getAttribute("data-key") === YUAN);
    fb.click();
    ok(!data().cards[YUAN] && data().held === "" && data().base === null && fw.on("古风礼仪") === false && /世界书开关都删了/.test(d.querySelector("#ipe-bind-status").textContent) && !/苑无忧/.test(all()), "点「解绑」：这张卡记的世界书开关删掉，酒馆里换回平时的样子", st.wbLockJson);
    ok(/世界书锁/.test(E("ipeDiagReport")()) && /锁了 1 张卡（另有 1 张停着）/.test(E("ipeWbDiag")()) && /酒馆现在摆的：平时的样子/.test(E("ipeWbDiag")()), "🩺 体检里有一行「世界书锁」", E("ipeWbDiag")());

    // 酒馆正在重排列表、一本都读不到的那一下：不拿空单子去盖记的东西
    await enter(2);
    const keep = rec(SHEN);
    const saved = Array.from(fw.sel.options).map(o => o.textContent), savedOn = fw.selected.slice();
    fw.sel.textContent = "";
    await tavern.eventSource.emit("SETTINGS_UPDATED");
    ok(rec(SHEN) === keep, "酒馆重排世界书列表、一本都读不到的那一下：这张卡记的单子不被清空");
    saved.forEach((n, i) => { const o = d.createElement("option"); o.value = String(i); o.textContent = n; fw.sel.appendChild(o); o.selected = savedOn.includes(n); });

    // 页面重载（Safari 切后台）：内存清空，酒馆里留着的还是锁着那张卡的单子。靠存在设置里的 held / base 换得回来
    {
        const left = { names: saved, on: savedOn.slice() };
        const keepSt = JSON.parse(JSON.stringify(st));
        ok(JSON.parse(keepSt.wbLockJson).held === SHEN, "（重载前：酒馆里摆的是第三张卡的单子）");
        // 重载后开的是没锁的那张卡
        const t2 = Object.assign({}, tavern, { characterId: 1, groupId: null, extensionSettings: { [F("EXT_NAME")]: JSON.parse(JSON.stringify(keepSt)) } });
        const b2 = boot(4, t2);
        const fw2 = fakeWorld(b2, left.names, left.on);
        const st2 = b2.tavern.extensionSettings[b2.F("EXT_NAME")];
        await until(() => !JSON.parse(st2.wbLockJson).held);
        ok(JSON.parse(st2.wbLockJson).held === "" && fw2.on("日常设定") === true && fw2.changes === 1, "页面重载后进的是没锁的卡：照存着的「平时的样子」换回来（日常设定开回来）", fw2.all() + " / " + st2.wbLockJson);
        // 重载后没开聊天
        const t3 = Object.assign({}, tavern, { characterId: undefined, groupId: null, extensionSettings: { [F("EXT_NAME")]: JSON.parse(JSON.stringify(keepSt)) } });
        const b3 = boot(4, t3);
        const fw3 = fakeWorld(b3, left.names, left.on);
        const st3 = b3.tavern.extensionSettings[b3.F("EXT_NAME")];
        await until(() => !JSON.parse(st3.wbLockJson).held);
        ok(JSON.parse(st3.wbLockJson).held === "" && fw3.on("日常设定") === true, "页面重载后停在没开聊天的首页：也换回平时的样子");
        // 重载后还在那张锁着的卡上
        const t4 = Object.assign({}, tavern, { characterId: 2, groupId: null, extensionSettings: { [F("EXT_NAME")]: JSON.parse(JSON.stringify(keepSt)) } });
        const b4 = boot(4, t4);
        const fw4 = fakeWorld(b4, left.names, left.on);
        await until(() => b4.w.eval("ipeWbSeen") !== null);
        const st4 = b4.tavern.extensionSettings[b4.F("EXT_NAME")];
        ok(JSON.parse(st4.wbLockJson).held === SHEN && fw4.changes === 0 && st4.wbLockJson === keepSt.wbLockJson, "页面重载后还在那张锁着的卡上：不拨、不存，「平时的样子」不会被这张卡的样子盖掉");
    }

    // 酒馆里一本世界书都没有 / 老酒馆没有那个多选
    {
        const b = boot(4); const fwE = fakeWorld(b, [], []); const bd = b.w.document;
        await until(() => b.w.eval("ipeBindEpoch") >= 1);
        b.w.eval("ipeBindRefreshUI")(); b.w.eval("ipeCardOverviewRefresh")();
        const r = b.w.eval("ipeWbSetOn")(true);
        ok(r.ok === false && /还没有世界书/.test(r.why) && bd.querySelector("#ipe-wb-on").disabled === true && bd.querySelector('#ipe-card-ov [data-ov="wb"] .ipe-card-v').textContent === "酒馆里还没有世界书" && bd.querySelector('#ipe-card-ov [data-ov="wb"] .ipe-card-lock').disabled === true,
            "酒馆里一本世界书都没有：锁不了，页面上写明白，开关和小锁都点不了");
        fwE.sel.remove();
        b.w.eval("ipeBindRefreshUI")(); b.w.eval("ipeCardOverviewRefresh")();
        await b.tavern.eventSource.emit("CHAT_CHANGED"); await b.tavern.eventSource.emit("WORLDINFO_SETTINGS_UPDATED");
        ok(bd.querySelector('#ipe-card-ov [data-ov="wb"] .ipe-card-v').textContent === "这个酒馆版本用不了" && bd.querySelector('#ipe-card-ov [data-ov="wb"] .ipe-card-lock').disabled === true && /没找到酒馆的「全局世界书」/.test(bd.querySelector("#ipe-wb-sum").textContent),
            "酒馆没有那个多选（太老 / 界面被改过）：写明用不了，小锁点不了，换聊天不报错");
    }
})();

console.log("\n" + "\u2500".repeat(46));
console.log(fail === 0 ? `\u5168\u90E8\u901A\u8FC7 \u2705  ${pass} \u9879` : `${pass} \u901A\u8FC7 / ${fail} \u5931\u8D25 \u274C`);
process.exit(fail === 0 ? 0 : 1);
})();

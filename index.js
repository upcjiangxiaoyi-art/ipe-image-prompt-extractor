/*
 *  Image Prompt Extractor v1.8.7
 *  SillyTavern 1.18 — SillyTavern.getContext() + fetch API
 */

const EXT_NAME = "image-prompt-extractor";
var IPE_VERSION = "2.59.0";
/* 内置生图包裹（2.14.0）：默认模板、新建模板的初值、挂账剥标签的兜底，都认这一个。
   之前是 image###…###；老聊天里已经注入过的 image### 楼仍按 IPE_LEGACY_IMAGE_TEMPLATE 剥，不留脏正文。 */
var IPE_DEFAULT_IMAGE_TEMPLATE = "<draw>{Description}</draw>";
var IPE_LEGACY_IMAGE_TEMPLATE  = "image###{Description}###";
/* 模板里认得的占位符：{Description} 拿整段 / 没单放的层，其余五个是分层占位符 */
var IPE_IMG_TPL_PH_RE = /\{(?:Description|Camera|Env|Mood|Chars|Pose)\}/g;
function ipeImgTemplatePlaceholders(t) {
    var out = [], m;
    IPE_IMG_TPL_PH_RE.lastIndex = 0;
    while ((m = IPE_IMG_TPL_PH_RE.exec(String(t || "")))) out.push({ i: m.index, e: m.index + m[0].length });
    return out;
}
/* 模板整体是一对 <xxx>…</xxx> 包着的（默认 <draw>）就返回标签名，否则空串 */
function ipeImgTemplateEnvelope(t) {
    var m = String(t || "").match(/^\s*<([A-Za-z][\w-]*)\s*>[\s\S]*<\/\1\s*>\s*$/);
    return m ? m[1] : "";
}
/* 填模板（2.14.1 融合规则）：vals 是 占位符 → 值。
   多行模板里，某一行的占位符全部填成空，这一整行连同 "Setting:" 这种标签一起不输出。
   于是一张模板同时服务两条路：分层成功时五行各就各位、{Description} 那行消失；
   没分层时五行连标签一起消失、整段落在 {Description} 那行。单行模板不收行。
   用回调替换，desc 里带 $& 之类也不会被 replace 当模式解释。 */
function ipeImgFillTemplate(tpl, vals) {
    var lines = String(tpl == null ? "" : tpl).split("\n");
    var multi = lines.length > 1;
    var out = [];
    for (var i = 0; i < lines.length; i++) {
        var hadPh = false, allEmpty = true;
        var filled = lines[i].replace(IPE_IMG_TPL_PH_RE, function(m){
            if (!Object.prototype.hasOwnProperty.call(vals, m)) return m;
            hadPh = true;
            var v = String(vals[m] == null ? "" : vals[m]);
            if (v.trim()) allEmpty = false;
            return v;
        });
        if (multi && hadPh && allEmpty) {
            /* 2.29.5 这一行占位符全空：以前整行不要。可画风词常跟占位符挤一行（「Setting: {Env}, warm watercolor wash」），
               环境层一空，画风词跟着没了。现在去掉「Setting:」这种标签和空占位符留下的逗号，还剩字就把字留下；只剩标签的才整行去掉。 */
            var rest = ipeImgTplLineRest(filled);
            if (rest) out.push(rest);
            continue;
        }
        out.push(filled);
    }
    return out.join("\n");
}
/* 占位符填空以后这一行还剩什么：去掉行首「标签:」、连着的分隔符、首尾分隔符；空串 = 整行只有标签 */
function ipeImgTplLineRest(line) {
    var s = String(line == null ? "" : line);
    s = s.replace(/^\s*[A-Za-z\u4e00-\u9fff][A-Za-z\u4e00-\u9fff \u3000]{0,29}\s*[:：]\s*/, "");   // 「Mood and light:」「环境：」这种标签；带数字的（ratio 16:9）不算
    s = s.replace(/\s*([,，;；])(?:\s*[,，;；])+\s*/g, function(m, p){ return p + (p === "," || p === ";" ? " " : ""); });
    s = s.replace(/^[\s,，;；·\-–—]+|[\s,，;；·\-–—]+$/g, "");
    return s.trim();
}
const DEFAULTS = {
    enabled: true,
    glassTheme: false, // 2.57.0 海玻璃：透明 / 一层雾，颜色跟着酒馆主题走，底下透出酒馆的背景图；浮标也是透的
    glassFog: "mist",  // 海玻璃的雾：clear 透明 / mist 一层雾 / thick 浓雾
    taroTheme: false,  // 2.49.0 香芋波波：香芋紫配奶茶色，底上沉着一颗颗珍珠；浮标是一小杯插着吸管的奶茶
    oreoTheme: false,  // 2.38.0 奥利奥：黑白两色的极简皮，白底黑字、黑勾线，漫画感；浮标是一块奥利奥
    dangoTheme: false, // 2.35.0 草莓团子：草莓奶粉、薄荷绿、奶油白；不只换色，按钮、卡片、标题栏的形状也换成圆滚滚的贴纸感，叠在浅色皮上
    lemonTheme: false, // 2.19.14 柠檬海滩：柠檬黄、长春花蓝与樱花粉，明媚，叠在浅色皮上
    pearlTheme: false, // 2.19.13 珠光海螺：灰蓝莫兰迪渐到珍珠白，叠在浅色皮上
    beachTheme: false, // 2.19.12 粉蓝海滩：海蓝与粉霞，叠在浅色皮上
    jadeTheme: false, // 碧岸：粉沙与浅碧海水
    apricotTheme: false, // 杏岸：独立保存，兼容旧开灯设置
    mistTheme: false,   // v1.8.7 开灯：莫兰迪雾蓝浅色皮，默认关（暗色）
    autoInject: false,
    guideState: "",        // 2.44.0 新手三步引导卡："" 还没定（头一回载入时定）/ "show" 摆着 / "done" 做完或关掉了，不再出现
    guideTested: false,    // 2.44.0 测试连接成功过（或者真提取成功过）
    autoInjectDelay: 1800,
    supplementPresetsJson: "[]",   // 2.16.0 补充指令常用短语
    requestTimeout: 0,
    anthropicNative: false, // 2.32.0 官方直连（api.anthropic.com）走原生接口 /v1/messages：规则吃缓存、能看思考摘要；中转不受影响。默认关
    imgStream: true,       // 2.26.0 生图提取流式接收：边收边看思考与输出，状态行按秒走；关 = 老的整包干等
    imgOpenTimeout: 120,   // 2.26.1 秒。开口时限：生图提取发出后这么多秒还没写出正文第一个字（思考不算）就掐断、自动重来一次，重来还不开口就弹窗劝换模型；开口后只防断流（连续 2 倍没字节）；0 = 不限
    apiEndpoint: "", apiKey: "", model: "",
    apiProfilesJson: "", activeApiProfile: "api_1",
    systemPrompt: "", baseTemplate: "", characterAnchors: "", extractionRules: "", anchorUsageGuide: "",
    activeBaseTemplate: "tpl_1",
    quickEntryLeft: "",
    quickEntryTop: "",
    baseTemplatesJson: "",
    commonBlocksJson: "[]",        // 2.23.0 公共块：[{id,name,value}]，模板的 common 字段指向其中一份
    activeCommonBlock: "",
    commonCardLockJson: "{}",      // 2.47.0 同上：这张卡锁定的公共块 id（"(none)" = 锁的是不挂）
    gachaJson: "",         // 2.50.0 🎲 盲盒：{ "*": 通用那份, "<卡的键>": 这张卡自己那份 }，每份 { tpl, rule, common: fixed|follow|random, pt, pr, pc }；空 = 从没开过
    npcLibsJson: "",               // 2.51.0 👥 NPC 通用库：[{ id, name, value }]，跨卡通用的人物段
    npcLibUseJson: "",             // 2.51.0 哪几套在用：{ "*": conf, "<卡键>": conf }，conf = { use: [库 id], card: 重名时用这张卡锚点里的 }
    activeNpcLib: "",              // 2.51.0 库的下拉里选着哪套（只管编辑）
    wbLockJson: "",                // 2.56.0 📚 全局世界书锁：{ cards: { "<卡键>": { on, label, books: { 书名: 1/0 } } }, base: 平时的样子 { 书名: 1/0 } 或 null, held: 眼下摆的是哪张卡的单子 }
    presetBindJson: "",            // 2.52.0 🎛 预设绑卡：{ "<卡键>": { on, label, preset: 预设名, entries: { 预设名: { 条目 id: { e: 开没开, n: 名字 } } } } }
    commonInUse: null,     // 2.46.0 现在挂的公共块：null = 还没定（升级后头一回载入时，按当时那个模板挂的那份定下来）/ "" = 不挂 / 公共块 id
    anchorPresetsJson: "",
    activeAnchorPreset: "anchor_1",
    anchorCardLockJson: "{}",      // 2.24.1 角色卡（头像文件名）/ 群 → 锁定的锚点预设 id
    templateCardLockJson: "{}",    // 2.31.0 同上：这张卡锁定的画风模板 id
    ledgerRuleCardLockJson: "{}",  // 2.31.0 同上：这张卡锁定的挂账规则预设 id
    ruleCardLockJson: "{}",        // 2.33.0 同上：这张卡锁定的提取规则预设 id
    rulePresetsJson: "",
    activeRulePreset: "rule_1",
    systemPromptPresetsJson: "",
    activeSystemPromptPreset: "sys_emo",
    showQuickEntry: true,
    quickEntryMotion: true,   // 2.19.16 浮标动效：波纹 <animate> + 阴影滤镜；关掉给怀疑手机发烫的人做对照
    baseTemplateSlot1: "",
    baseTemplateSlot2: "",
    baseTemplateSlot3: "",
    baseTemplateSlot4: "",
    baseTemplateName1: "预设1",
    baseTemplateName2: "预设2",
    baseTemplateName3: "预设3",
    baseTemplateName4: "预设4",
    activeTab: "image",
    ledgerEpEnabled: true,
    ledgerEpDepth: 2,
    ledgerRerollTrim: false,         // 2.28.5 重 roll 那一发，贴耳里标题带关键词的那一段换成「本轮无硬性约束」
    ledgerRerollTrimKw: "",          // 2.29.8 空 = 内置两个：本轮必须、本轮提示；多个用逗号分开
    ledgerWaitBeforeSend: true,   // 2.18.0 发消息前等挂账跑完（generate_interceptor）
    ledgerWaitMaxSec: 60,
    ledgerRetryOnce: true,        // 2.18.0 网络错 / 5xx / 超时 自动重试一次
    ledgerRetryDelayMs: 3000,
    ledgerCompressPrompt: "",       // 2.19.0 压缩指令，空 = 内置默认
    ledgerCompressWarnChars: 3000,  // 账本超过这么多字提醒可以压缩
    ledgerApiProfile: "",
    imgAutoGreeting: true,         // 2.27.8 开场白也自动出图：关掉 = 开场白不自动提取，要图点「手动提取」
    ledgerAutoGreeting: true,      // 2.28.13 开场白也自动挂账：关掉 = 开场白不自动挂，要挂点「重新挂账」
    ledgerNoteCardJson: "",        // 2.29.4 每张卡用哪套本卡要点：{ "char:头像.png" / "group:id": 预设 id }
    bodyTag: "content",            // 2.27.7 正文标签：挂账、生图从这里取正文，新楼没收尾就不自动跑；留空 = 不认标签（照老样子认 <content>，只拦空回）
    ledgerReportFloors: 10, ledgerReportOpen: "<report>", ledgerReportClose: "</report>",
    ledgerVersionsN: 3,
    ledgerTagOpen: "<ledger>", ledgerTagClose: "</ledger>",
    ledgerAllowNoChange: false,
    ledgerInlineShow: true,
    ledgerPromptPresetsJson: "", activeLedgerPrompt: "lp_1",
    ledgerNotePresetsJson: "",   activeLedgerNote: "ln_1",
    ledgerAutoRun: false,
    ledgerAutoOffReason: "",
    ledgerModeEnabled: false,      // 2.13.1 场景模式：与枢轨共用楼尾路由标记
    ledgerModeTag: "route, ipe_mode", // 新标记优先，兼容 2.13.0 的 <ipe_mode>
    ledgerPromptNsfwPresetsJson: "", activeLedgerPromptNsfw: "lpn_1",   // 2.13.3 NSFW 槽：自己的预设库，选哪个就是哪个
    ledgerModeManual: "",          // 手动指定：空 = 自动听标记；"normal" 或某个模式名 = 一直用它       // 2.12.4 自动挂账被插件自己关掉的原因：fail（连续失败）/ shrink（疑似事故）；人手动开回去就清空
    ledgerStream: true,            // 2.10.0 流式接收：思考模型边想边流，中转不会因空闲把连接掐断
    ledgerIdleTimeout: 300,        // 秒。「连续多少秒一个字节都没收到」才判死；0 = 永不
    ledgerReasoningEffort: "",     // reasoning_effort；空 = 不发，用模型默认
    ledgerMaxTokens: 0,            // 输出上限；0 = 不发。思考模型发 max_completion_tokens，普通模型发 max_tokens
    imgContinuity: false,          // 接戏笔记仅随现有分层请求读写
    imgLayered: false,             // 2.11.0 分层生图：一次请求四层输出（镜头 / 环境 / 人物 / 动作）
    imgLockCamera: false, imgLockEnv: false, imgLockMood: false, imgLockChars: false, imgLockPose: false,
    imgTplGroupFilter: "",         // 2.28.2 画风分组筛选："" = 全部，"__none__" = 未分组，其余 = 组名
    imgCardOrderJson: "",          // 2.28.0 本卡长期指令：{ 卡键: 文字 }，卡键同「锚点锁到卡」（头像文件名 / 群 id）
    imgCastLock: true,             // 2.20.0 人物锁：锚点里写成人物段的，长相由插件原样贴入
    imgTemperature: 0.2,           // 2.20.0 提取温度（原先写死 0.4）；空 = 不发，用模型默认
    imgReasoningEffort: ""         // 2.28.11 生图提取 / 外貌整理的思考强度；空 = 自动（不发，模型自己定）
};
let currentDesc = "", currentIdx = -1, processing = false, initialized = false;
let ipeAbortController = null;
let ipeUserAbortRequested = false;
let ipeRetryTimer = null;
let autoTimer = null, pendingAutoIdx = -1;

const IPE_CREDITS = "ripple & GPT & Claude Fable 5.1";
const IPE_DEFAULT_ANCHOR_USAGE_GUIDE = [
    "以下角色锚点仅为候选资料库，不是强制全部使用。提取时请严格根据正文当前场景按需调用：",
    "1. 只调用正文中明确出场、且当前画面确实需要入镜的角色。",
    "2. 未出场、仅被提及、仅存在于回忆/对话/电话/聊天记录中的角色，不要加入当前画面。",
    "3. 单人场景只输出单人描述，双人场景只输出双人描述；只有正文明确存在多人同场互动时，才输出多人描述。若多个主角并不处于同一场景、同一空间或同一时间片段，不需要强行生成同框互动图，此时可根据正文内容选择单人图，或输出拼图/分镜图。",
    "4. 若正文只出现某一个角色，例如只出char，则只调用char锚点；其他角色（包括NPC、{{user}}）若未实际出场，一律忽略。",
    "5. 这些角色锚点只用于校准已出场角色的外貌，不用于凭空增加角色，不用于强行拼成双人图或多人图。",
    "6. 如果当前段落没有明确描写某个角色的入镜需求，就不要因为锚点里有这个人而主动生成他/她。"
].join("\n");

function ipeGetAnchorUsageGuide() {
    var c = cfg();
    var custom = String((c && c.anchorUsageGuide) || "").trim();
    return custom || IPE_DEFAULT_ANCHOR_USAGE_GUIDE;
}

function ipeSetAnchorUsageGuide(val) {
    save("anchorUsageGuide", String(val || ""));
}

function ipeResetAnchorUsageGuide() {
    save("anchorUsageGuide", "");
    ["ipe-anchor-guide-editor","iped-anchor-guide-editor"].forEach(function(id){
        var el = q("#" + id);
        if (el) el.value = IPE_DEFAULT_ANCHOR_USAGE_GUIDE;
    });
    setStatus("已恢复默认通用锚点规则", "#62c073");
    ipeSaveNow();
}

function ipeToggleAnchorGuideEditor() {
    ["ipe-anchor-guide-editor-wrap","iped-anchor-guide-editor-wrap"].forEach(function(id){
        var el = q("#" + id);
        if (!el) return;
        if (el.style.display === "none" || !el.style.display) {
            el.style.display = "block";
        } else {
            el.style.display = "none";
        }
    });
}

function ipeStripBuiltInAnchorGuide(text) {
    var s = String(text || "").replace(/\r\n/g, "\n").trim();
    if (!s) return "";
    var currentGuide = ipeGetAnchorUsageGuide();
    var patterns = [
        currentGuide + "\n【角色锚点】",
        currentGuide,
        IPE_DEFAULT_ANCHOR_USAGE_GUIDE + "\n【角色锚点】",
        IPE_DEFAULT_ANCHOR_USAGE_GUIDE
    ];
    for (var i = 0; i < patterns.length; i++) {
        var p = String(patterns[i] || "").trim();
        if (p && s.indexOf(p) === 0) {
            s = s.slice(p.length).trim();
        }
    }
    return s;
}

function ctx() { return SillyTavern.getContext(); }

/* 2.27.13 贴完生图段存聊天，不再当场叫 saveChat（整份聊天写盘、再备份一份）。正文写完那一瞬间酒馆自己要存、
   画笺也要存，再叠一份几十 MB 的序列化挤在同一秒，手机上就白屏。酒馆有 saveChatDebounced（改楼、滑动都走它，
   同一秒里不管谁要存都只写一次）就并进它；没有就自己拖 1 秒再叫 saveChat，期间再贴几楼也只存一次。
   酒馆的保存自带互斥，同一时刻只有一次在途，这里只管别抢在高峰上。 */
var ipeSaveChatTimer = null;
var IPE_SAVE_CHAT_DELAY_MS = 1000;
function ipeSaveChatSoon() {
    var c = null;
    try { c = ctx(); } catch(e) { c = null; }
    if (c && typeof c.saveChatDebounced === "function") { try { c.saveChatDebounced(); } catch(e) {} return "debounced"; }
    if (ipeSaveChatTimer) return "queued";
    ipeSaveChatTimer = setTimeout(function(){
        ipeSaveChatTimer = null;
        try { var c2 = ctx(); if (c2 && typeof c2.saveChat === "function") c2.saveChat(); } catch(e) {}
    }, IPE_SAVE_CHAT_DELAY_MS);
    return "scheduled";
}

// 参考“小酒悬浮窗”的方式：优先把悬浮 UI 挂到顶层 SillyTavern 页面，而不是脚本 iframe 内。
function ipeRootWindow() {
    try {
        if (window.top && window.top.document) return window.top;
    } catch(e) {}
    return window;
}
function ipeRootDocument() {
    try {
        var w = ipeRootWindow();
        if (w && w.document) return w.document;
    } catch(e) {}
    return document;
}

// v1.8.7 开灯：莫兰迪雾蓝浅色皮。仅在 .ipe-panel 上挂/摘 ipe-mist 类，
// 全部配色交给 style.css 级联；不动任何功能逻辑。
/* 2.57.0 现在是十一档：后面又加了草莓团子 🍡、奥利奥 🍪、香芋波波 🧋、海玻璃 🫧（新加的排在最后）。下面是当初七档时写的说明：
   配色七档（2.19.14 加柠檬海滩）：月潮 🌙 → 海雾 ☀️ → 杏岸 🌅 → 碧岸 🌊 → 粉蓝海滩 🏝️ → 珠光海螺 🐚 → 柠檬海滩 🍋 → 月潮。
   除月潮外都是浅色皮 .ipe-mist 再叠一层自己的类只换颜色；设置里各存一个布尔，老设置照常。 */
var IPE_THEME_ORDER = ["night", "mist", "apricot", "jade", "beach", "pearl", "lemon", "dango", "oreo", "taro", "glass"];
var IPE_THEME_ICON = { night: "🌙", mist: "☀️", apricot: "🌅", jade: "🌊", beach: "🏝️", pearl: "🐚", lemon: "🍋", dango: "🍡", oreo: "🍪", taro: "🧋", glass: "🫧" };
var IPE_THEME_NAME = { night: "月潮", mist: "海雾", apricot: "杏岸", jade: "碧岸", beach: "粉蓝海滩", pearl: "珠光海螺", lemon: "柠檬海滩", dango: "草莓团子", oreo: "奥利奥", taro: "香芋波波", glass: "海玻璃" };
function ipeThemeCurrent() {
    var c = cfg();
    if (c.glassTheme === true) return "glass";
    if (c.taroTheme === true) return "taro";
    if (c.oreoTheme === true) return "oreo";
    if (c.dangoTheme === true) return "dango";
    if (c.lemonTheme === true) return "lemon";
    if (c.pearlTheme === true) return "pearl";
    if (c.beachTheme === true) return "beach";
    if (c.jadeTheme === true) return "jade";
    if (c.apricotTheme === true) return "apricot";
    if (c.mistTheme === true) return "mist";
    return "night";
}
function ipeThemeSet(name) {
    save("mistTheme", name !== "night" && name !== "glass");   // 海玻璃的深浅跟酒馆主题走（ipeThemeLight），不记在这儿
    save("apricotTheme", name === "apricot");
    save("jadeTheme", name === "jade");
    save("beachTheme", name === "beach");
    save("pearlTheme", name === "pearl");
    save("lemonTheme", name === "lemon");
    save("dangoTheme", name === "dango");
    save("oreoTheme", name === "oreo");
    save("taroTheme", name === "taro");
    save("glassTheme", name === "glass");
}
/* 现在这套是浅底深字吗。海玻璃看酒馆主题的字色，别的皮肤看设置 */
function ipeThemeLight() { return ipeThemeCurrent() === "glass" ? ipeGlass.light : cfg().mistTheme === true; }
function ipeThemeCycle() {
    var i = IPE_THEME_ORDER.indexOf(ipeThemeCurrent());
    ipeThemeSet(IPE_THEME_ORDER[(i + 1) % IPE_THEME_ORDER.length]);
}
/* 浮标的投影：默认一团深灰；草莓团子皮换成淡粉的（灰的压在奶油色上显脏）。写在行内带 important，CSS 盖不动，所以由这里给 */
function ipeCapsuleShadow() {
    var t = ipeThemeCurrent();
    if (t === "oreo") return "drop-shadow(1.5px 1.5px 0 rgba(17,17,17,.90))";   // 漫画里那种偏右下的实心黑影
    if (t === "taro") return "drop-shadow(0 2px 5px rgba(140,110,200,.42))";     // 香芋波波：淡紫的
    if (t === "glass") return "drop-shadow(0 0 1.5px rgba(160,190,255,.40))";     // 海玻璃：泡泡外面一圈很淡的光，不用黑影（会从泡泡里透出来，显脏）
    return t === "dango" ? "drop-shadow(0 2px 5px rgba(240,120,155,.40))" : "drop-shadow(0 3px 7px rgba(0,0,0,.30))";
}
/* 浮标里十一套图案都在，只有一套看得见。藏着的那些也会一直跟着算动画（闲着也费电），所以只给正在用的这套留着 <animate>，
   别的先摘下来放在 cap.__ipeAnims 里，换到它再装回去。关了「浮标动效」时一个都没有，这里就什么也不做 */
function ipeCapsuleMotion(cap) {
    var t = ipeThemeCurrent();
    var own = ["dango", "oreo", "taro", "glass"].indexOf(t) >= 0;   // 这四套不用那圈涟漪
    if (!cap.__ipeAnims) cap.__ipeAnims = Array.prototype.map.call(cap.querySelectorAll("animate"), function(a) { return { a: a, p: a.parentNode }; });
    cap.__ipeAnims.forEach(function(x) {
        var g = x.p.closest('g[class*="ipe-cap-"]');
        var on = g ? g.classList.contains("ipe-cap-" + t) : !own;
        if (on && !x.a.parentNode) x.p.appendChild(x.a);
        else if (!on && x.a.parentNode) x.a.parentNode.removeChild(x.a);
    });
}
function ipeApplyTheme() {
    try {
        try {
            var cap = ipeRootDocument().getElementById("ipe-chat-quick-entry");
            if (cap) ipeCapsuleMotion(cap);
            if (cap && cfg().quickEntryMotion !== false) cap.style.setProperty("filter", ipeCapsuleShadow(), "important");
        } catch(eC) {}
        var p = ipeRootDocument().getElementById("ipe-panel");
        if (!p) return;
        var glass = ipeThemeCurrent() === "glass";
        ipeGlassApply(p, glass);   // 先算好深浅，下面才知道挂不挂 ipe-mist
        var mist = ipeThemeLight();
        p.classList.toggle("ipe-mist", mist);
        p.classList.toggle("ipe-glass", glass);
        p.classList.toggle("ipe-apricot", cfg().apricotTheme === true);
        p.classList.toggle("ipe-jade", cfg().jadeTheme === true);
        p.classList.toggle("ipe-beach", cfg().beachTheme === true);
        p.classList.toggle("ipe-pearl", cfg().pearlTheme === true);
        p.classList.toggle("ipe-lemon", cfg().lemonTheme === true);
        p.classList.toggle("ipe-dango", cfg().dangoTheme === true);
        p.classList.toggle("ipe-oreo", cfg().oreoTheme === true);
        p.classList.toggle("ipe-taro", cfg().taroTheme === true);
        /* 2.19.15：抽屉和浮标的配色以前靠 body:has(#ipe-panel.ipe-xxx) 跟着面板走，
           :has() 盯着整棵 body，聊天区流式输出每改一次 DOM 浏览器都要重算一遍匹配。
           现在直接把当前配色写到 body 的类上（ipe-skin-xxx），CSS 不再需要 :has()。 */
        try {
            var body = ipeRootDocument().body;
            if (body) {
                var curTheme = ipeThemeCurrent();
                for (var ti = 0; ti < IPE_THEME_ORDER.length; ti++) {
                    var tn = IPE_THEME_ORDER[ti];
                    if (tn === "night") continue;
                    body.classList.toggle("ipe-skin-" + tn, tn === "mist" ? mist : curTheme === tn);
                }
            }
        } catch(eB) {}
        var tg = ipeRootDocument().getElementById("ipe-theme-toggle");
        if (tg) {
            var cur = ipeThemeCurrent();
            tg.textContent = IPE_THEME_ICON[cur];
            tg.title = "配色：" + IPE_THEME_NAME[cur] + " · 点击切换（🌙 → ☀️ → 🌅 → 🌊 → 🏝️ → 🐚 → 🍋 → 🍡 → 🍪 → 🧋 → 🫧）";
            tg.setAttribute("aria-label", tg.title);
        }
    } catch(e) {}
}

/* ============================================================
   2.57.0 海玻璃 🫧：透明 / 一层雾，跟着酒馆走
   颜色：读酒馆主题的字色、模糊底色、引号色（--SmartTheme*）。字浅 = 深色的雾，字深 = 浅色的雾。
   透明：不用 backdrop-filter——那要 iPhone 把面板底下整片聊天每一帧重新模糊一遍（2.19.5 拿掉的就是它），
         而且聊天的字会从面板底下透上来，跟面板的字叠在一起。
         面板里垫一块跟酒馆背景图对齐的「窗户」，看过去就是酒馆的背景。
         「一层雾」的模糊是把背景图缩成一小张、抹匀、再放大铺回去：只算一次，之后就是一张静止的小图。
   看得清：背景越亮（浅字）或越暗（深字），雾自动加厚，加到字读得清为止。
   酒馆换主题、换背景图，这边跟着换。
   ============================================================ */
var IPE_GLASS_FOG = { clear: { a: .14, read: 4.5, solo: .82, cap: .05 }, mist: { a: .36, read: 5.5, solo: .90, cap: .12 }, thick: { a: .64, read: 6, solo: .95, cap: .32 } };   // a 铺在背景图上的雾；read 字和底至少差多少（对比度）；solo 没有背景图时的雾；cap 浮标的雾（2.58.0 起是一颗泡泡，几乎全透，IPE 三个字自己带一圈雾边）
var ipeGlass = { light: false, vars: "", src: "", mark: "", bake: {}, mo: null, ro: null, onResize: null, timer: 0 };

function ipeGlassLevel() { var f = cfg().glassFog; return IPE_GLASS_FOG[f] ? f : "mist"; }
function ipeGlassParse(str) {   // "rgb(…)" / "rgba(…)" / "#…" / "color(srgb …)" → [r, g, b, a]；别的写法回 null
    str = String(str || "").trim();
    var h = /^#([0-9a-f]{3,8})$/i.exec(str);
    if (h) {
        var x = h[1]; if (x.length < 6) x = x.replace(/./g, "$&$&");
        return [0, 2, 4].map(function(i){ return parseInt(x.substr(i, 2), 16); }).concat(x.length === 8 ? parseInt(x.substr(6, 2), 16) / 255 : 1);
    }
    var m = /^(rgba?|color)\(\s*(srgb\s+)?([^()]+)\)$/i.exec(str);
    if (!m || (/^color$/i.test(m[1]) && !m[2])) return null;
    var n = m[3].split(/[\s,\/]+/).filter(Boolean).map(function(v, i){
        var f = parseFloat(v), pct = /%$/.test(v);
        return i === 3 ? (pct ? f / 100 : f) : pct ? f * 2.55 : m[2] ? f * 255 : f;
    });
    if (n.length < 3 || n.some(function(v){ return !isFinite(v); })) return null;
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
}
function ipeGlassThemeColor(name, dflt) {
    try {
        var d = ipeRootDocument(), w = ipeRootWindow();
        var raw = (w.getComputedStyle(d.body).getPropertyValue(name) || w.getComputedStyle(d.documentElement).getPropertyValue(name)).trim();
        if (!raw) return dflt;
        var c = ipeGlassParse(raw);
        if (!c) {   // 颜色名、hsl、color-mix：让浏览器翻成 rgb
            var s = d.createElement("span"); s.style.color = raw;
            if (s.style.color) { d.body.appendChild(s); c = ipeGlassParse(w.getComputedStyle(s).color); s.remove(); }
        }
        return c ? c.slice(0, 3) : dflt;
    } catch(e) { return dflt; }
}
function ipeGlassLum(c) {
    var l = c.slice(0, 3).map(function(v){ v = Math.max(0, Math.min(255, v)) / 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    return l[0] * .2126 + l[1] * .7152 + l[2] * .0722;
}
function ipeGlassContrast(a, b) { var x = ipeGlassLum(a), y = ipeGlassLum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
function ipeGlassMix(a, b, t) { return [0, 1, 2].map(function(i){ return a[i] + (b[i] - a[i]) * t; }); }
/* 把 c 往 to 那头推，推到跟 against 分得开为止 */
function ipeGlassPush(c, to, against, want) {
    for (var t = 0; t < 1; t += .1) { var m = ipeGlassMix(c, to, t); if (ipeGlassContrast(m, against) >= want) return m; }
    return to;
}
/* 一套颜色。back = 背景图里最难读的那一块的颜色（没量到就按最坏的算） */
function ipeGlassPalette(back) {
    var W = [255, 255, 255], K = [0, 0, 0];
    var ink = ipeGlassThemeColor("--SmartThemeBodyColor", [220, 220, 210]);
    var light = ipeGlassLum(ink) < .18, near = light ? W : K, far = light ? K : W;
    var fog = ipeGlassPush(ipeGlassThemeColor("--SmartThemeBlurTintColor", light ? W : [23, 23, 23]), near, ink, 5);   // 只在分不开时才动主题的颜色：先挪雾，再挪字
    ink = ipeGlassPush(ink, far, fog, 6.5);
    var acc = ipeGlassPush(ipeGlassThemeColor("--SmartThemeQuoteColor", ink), far, fog, 3.6);
    var lv = IPE_GLASS_FOG[ipeGlassLevel()], a = lv.a;
    back = back || far;
    /* 字都在卡片上，卡片自己还有一层三成的雾。主题的字本来就淡（粉紫字配奶白底那种）就按它自己的七成算，别把雾加成一堵墙 */
    var want = Math.min(lv.read, ipeGlassContrast(ink, fog) * .7);
    while (a < .94 && ipeGlassContrast(ink, ipeGlassMix(ipeGlassMix(back, fog, a), fog, .3)) < want) a += .02;
    return { light: light, ink: ink, fog: fog, acc: acc, on: ipeGlassContrast(acc, W) >= 3.2 ? W : K, a: a, solo: lv.solo, cap: lv.cap };
}
/* 酒馆现在的背景图铺在哪个元素上。聊天区自己铺满一张的主题也认；角落里的小装饰不算 */
function ipeGlassFindBg() {
    var d = ipeRootDocument(), w = ipeRootWindow(), ids = ["#chat", "#sheld", "#bg_custom", "#bg1", "body", "html"];
    for (var i = 0; i < ids.length; i++) {
        var el = d.querySelector(ids[i]); if (!el) continue;
        var cs = w.getComputedStyle(el), img = String(cs.backgroundImage || "");
        if (/cross-fade/.test(img)) return { wait: true };   // 酒馆换背景有一段渐变，等它换完
        var all = img.match(/url\((?:"(?:[^"\\]|\\.)*"|[^"')]+)\)/g);
        if (!all || cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
        var last = function(v){ return String(v || "").split(",").pop().trim(); };   // 图上叠了渐变的主题：照片是最后一层
        var size = last(cs.backgroundSize) || "auto";
        if (i < 2 && !/cover|100%/.test(size)) continue;
        return { el: el, url: all.pop().slice(4, -1).replace(/^"|"$/g, "").replace(/\\(.)/g, "$1"), size: size, pos: last(cs.backgroundPosition), rep: last(cs.backgroundRepeat) };
    }
    return null;
}
/* 把背景图缩成一小张：量明暗，顺便抹成雾。跨站的图浏览器不让读（ok:false），那就按最坏的明暗算，模糊改由样式表做 */
function ipeGlassBake(url, done) {
    var hit = ipeGlass.bake[url];
    if (hit) return hit.ready ? hit : null;
    hit = ipeGlass.bake[url] = { ready: false };
    var w = ipeRootWindow(), d = ipeRootDocument(), img = new w.Image(), cors = false;
    function end(r) { r.ready = true; r.w = img.naturalWidth; r.h = img.naturalHeight; ipeGlass.bake[url] = r; done(); }
    try { cors = new URL(url, w.location.href).origin !== w.location.origin && !/^(data|blob):/i.test(url); } catch(e) {}
    if (cors) img.crossOrigin = "anonymous";
    img.onload = function(){
        try {
            var W = img.naturalWidth, H = img.naturalHeight, vw = w.innerWidth || 390, vh = w.innerHeight || 844;
            var k = Math.min(1, Math.max(vw / W, vh / H) / 8, 320 / Math.max(W, H));   // 铺满屏幕时小图的一点约等于屏幕上 8 点
            var cv = d.createElement("canvas"), cw = cv.width = Math.max(2, Math.round(W * k)), ch = cv.height = Math.max(2, Math.round(H * k));
            var g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, cw, ch);
            var id = g.getImageData(0, 0, cw, ch), px = id.data, alpha = 0;
            for (var i = 3; i < px.length; i += 4) alpha += px[i];
            if (alpha / (cw * ch) < 40) return end({ none: true });   // 透明占位图 = 没有背景图
            var sharp = ipeGlassEnds(px);
            ipeGlassSmooth(px, cw, ch); g.putImageData(id, 0, 0);
            end({ ok: true, blur: cv.toDataURL("image/png"), sharp: sharp, soft: ipeGlassEnds(px) });
        } catch(e) { end({ ok: false }); }
    };
    img.onerror = function(){ end({ ok: false }); };
    img.src = url;
    return null;
}
/* 图里最暗、最亮的颜色（两头各去掉 7%，几颗星星不算） */
function ipeGlassEnds(px) {
    var list = [];
    for (var i = 0; i < px.length; i += 4) { var c = [px[i], px[i + 1], px[i + 2]]; list.push({ c: c, l: ipeGlassLum(c) }); }
    list.sort(function(a, b){ return a.l - b.l; });
    return { lo: list[Math.floor(list.length * .07)].c, hi: list[Math.floor(list.length * .93)].c };
}
/* 横竖各抹三遍，每遍取左右各 2 点的平均，效果接近高斯模糊 */
function ipeGlassSmooth(px, W, H) {
    function line(start, step, n) {
        var buf = [];
        for (var c = 0; c < 4; c++) {
            for (var i = 0; i < n; i++) buf[i] = px[start + i * step + c];
            for (i = 0; i < n; i++) { var s = 0; for (var j = -2; j <= 2; j++) s += buf[Math.max(0, Math.min(n - 1, i + j))]; px[start + i * step + c] = s / 5; }
        }
    }
    for (var r = 0; r < 3; r++) {
        for (var y = 0; y < H; y++) line(y * W * 4, 4, W);
        for (var x = 0; x < W; x++) line(x * 4, W * 4, H);
    }
}
function ipeGlassApply(p, on) {
    var d = ipeRootDocument(), html = d.documentElement, pane = p.querySelector(".ipe-glass-bg");
    if (!on) {
        ipeGlassWatch(p, false);
        if (pane) pane.remove();
        if (ipeGlass.vars) { ["ink", "fog", "acc", "on", "a", "solo", "cap"].forEach(function(k){ html.style.removeProperty("--ipe-g-" + k); }); ipeGlass.vars = ""; }
        return;
    }
    var bg = null, pic = null;
    try { bg = ipeGlassFindBg(); } catch(e) {}
    if (bg && bg.wait) { ipeGlassSoon(400); if (ipeGlass.vars) return; bg = null; }
    if (bg) { pic = ipeGlassBake(bg.url, function(){ ipeGlassSoon(0); }); if (pic && pic.none) bg = null; }
    var tone = ipeGlassPalette(null);
    var clear = ipeGlassLevel() === "clear";
    if (pic && pic.ok) tone = ipeGlassPalette((clear ? pic.sharp : pic.soft)[tone.light ? "lo" : "hi"]);
    ipeGlass.light = tone.light;
    var rgb = function(c){ return c.map(Math.round).join(","); };
    var vars = { ink: rgb(tone.ink), fog: rgb(tone.fog), acc: rgb(tone.acc), on: rgb(tone.on), a: tone.a.toFixed(2), solo: String(tone.solo), cap: String(tone.cap) };
    var sig = JSON.stringify(vars);
    if (sig !== ipeGlass.vars) { ipeGlass.vars = sig; Object.keys(vars).forEach(function(k){ html.style.setProperty("--ipe-g-" + k, vars[k]); }); }
    /* 窗户：里面那层 <i> 跟酒馆铺背景的元素一样大、一样的铺法，位置在 ipeGlassPlace 里对齐 */
    if (!pane) { pane = d.createElement("div"); pane.className = "ipe-glass-bg"; pane.setAttribute("aria-hidden", "true"); pane.appendChild(d.createElement("i")); p.insertBefore(pane, p.firstChild); }
    var show = !!bg && !!pic;   // 小图还没好之前先用纯雾顶着
    pane.style.display = show ? "" : "none";
    ipeGlass.src = show ? bg.el : null;
    if (show) {
        var i = pane.firstChild.style, url = !clear && pic.ok ? pic.blur : bg.url;
        var size = /^auto( auto)?$/.test(bg.size) && pic.w ? pic.w + "px " + pic.h + "px" : bg.size;
        var mark = [bg.url, !clear && pic.ok, size, bg.pos, bg.rep].join("|");
        if (ipeGlass.mark !== mark || !i.backgroundImage) {
            ipeGlass.mark = mark;
            i.backgroundImage = 'url("' + url.replace(/["\\]/g, "\\$&") + '")'; i.backgroundSize = size; i.backgroundPosition = bg.pos; i.backgroundRepeat = bg.rep;
        }
        pane.classList.toggle("ipe-glass-live", !clear && !pic.ok);
    }
    ipeGlassWatch(p, true);
    ipeGlassPlace(p);
}
/* 对齐：面板里那块窗户挪到跟酒馆背景重合 */
function ipeGlassPlace(p) {
    try {
        var pane = p && p.querySelector(".ipe-glass-bg"), src = ipeGlass.src; if (!pane || !src) return;
        var a = p.getBoundingClientRect(), b = src.getBoundingClientRect(); if (!a.width) return;
        var w = ipeRootWindow(), page = src.tagName === "BODY" || src.tagName === "HTML";   // 铺在 body / html 上的背景铺满整个窗口
        var i = pane.firstChild.style;
        i.left = Math.round((page ? 0 : b.left) - a.left - p.clientLeft) + "px"; i.top = Math.round((page ? 0 : b.top) - a.top - p.clientTop) + "px";
        i.width = Math.round(page ? w.innerWidth : b.width) + "px"; i.height = Math.round(page ? w.innerHeight : b.height) + "px";
    } catch(e) {}
}
function ipeGlassSoon(ms) {
    clearTimeout(ipeGlass.timer);
    ipeGlass.timer = setTimeout(function(){ ipeGlass.timer = 0; if (ipeThemeCurrent() === "glass") ipeApplyTheme(); }, ms);
}
/* 只在用着海玻璃时才盯：酒馆换主题改 html 的 style、换背景改 #bg1 的 style；面板展开收起、转屏时重新对齐。换成别的皮肤全部撤掉 */
function ipeGlassWatch(p, on) {
    var w = ipeRootWindow(), d = ipeRootDocument();
    if (!on) {
        clearTimeout(ipeGlass.timer);
        if (ipeGlass.mo) ipeGlass.mo.disconnect();
        if (ipeGlass.ro) ipeGlass.ro.disconnect();
        if (ipeGlass.onResize) w.removeEventListener("resize", ipeGlass.onResize);
        ipeGlass.mo = ipeGlass.ro = ipeGlass.onResize = ipeGlass.src = null; ipeGlass.mark = "";
        return;
    }
    if (ipeGlass.onResize) return;
    ipeGlass.onResize = function(){ ipeGlassPlace(p); };
    w.addEventListener("resize", ipeGlass.onResize);
    if (w.MutationObserver) {
        ipeGlass.mo = new w.MutationObserver(function(){ ipeGlassSoon(150); });
        [d.documentElement, d.body, d.getElementById("bg1"), d.getElementById("bg_custom")].forEach(function(el){ if (el) ipeGlass.mo.observe(el, { attributes: true, attributeFilter: ["style", "class"] }); });
    }
    if (w.ResizeObserver) { ipeGlass.ro = new w.ResizeObserver(ipeGlass.onResize); ipeGlass.ro.observe(p); }
}
/* 「备份与外观」里选雾的浓淡 */
function ipeGlassBuildPicker(d, p, panel) {
    var box = d.createElement("div"), lab = d.createElement("label"), sel = d.createElement("select"), hint = d.createElement(panel ? "div" : "small");
    lab.textContent = "🫧 海玻璃的雾"; lab.htmlFor = sel.id = p + "-glass-fog";
    if (!panel) { sel.className = "text_pole"; hint.style.color = "#888"; } else hint.className = "ipe-hint";
    [["clear", "透明"], ["mist", "一层雾"], ["thick", "浓雾"]].forEach(function(o){ var op = d.createElement("option"); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    sel.value = ipeGlassLevel();
    hint.textContent = "只管海玻璃这一套皮肤（标题栏的配色按钮点到 🫧）。颜色跟着酒馆主题走，底下透出来的是酒馆的背景图；背景太花、字看不清时雾会自动加厚。";
    sel.addEventListener("change", function(){
        save("glassFog", sel.value); ipeSaveNow();
        ["ipe", "iped"].forEach(function(k){ var o = q("#" + k + "-glass-fog"); if (o) o.value = sel.value; });
        ipeApplyTheme();
        setStatus("海玻璃的雾：" + sel.options[sel.selectedIndex].textContent + (ipeThemeCurrent() === "glass" ? "" : "（换到 🫧 海玻璃那套皮肤才看得到）"), "#6ec577");
    });
    box.appendChild(lab); box.appendChild(sel); box.appendChild(hint);
    return box;
}

function loadSettings() {
    try {
        const es = ctx().extensionSettings;
        if (!es[EXT_NAME]) es[EXT_NAME] = {};
        // 2.26.1「空闲超时」改成「开口时限」：2.26.0 里自己改过的数（含 0 = 不限）带过来
        var oldIdle = es[EXT_NAME].imgIdleTimeout;
        if (es[EXT_NAME].imgOpenTimeout === undefined && oldIdle !== undefined && Number(oldIdle) !== 120) es[EXT_NAME].imgOpenTimeout = Math.max(0, Math.floor(Number(oldIdle) || 0));
        for (const [k, v] of Object.entries(DEFAULTS)) {
            if (es[EXT_NAME][k] === undefined) es[EXT_NAME][k] = v;
        }

        var st = es[EXT_NAME];

        // V1.8 迁移：四槽位基础模板 -> 无限模板列表
        if (!st.baseTemplatesJson) {
            var list = [];
            for (var i = 1; i <= 4; i++) {
                var name = st["baseTemplateName" + i] || ("预设" + i);
                var value = st["baseTemplateSlot" + i] || "";
                if (i === 1 && !value && st.baseTemplate) value = st.baseTemplate;
                list.push({
                    id: "tpl_" + i,
                    name: name,
                    value: value
                });
            }
            st.baseTemplatesJson = JSON.stringify(list);
        }

        // V1.8 迁移：单一角色锚点 -> 角色锚点预设列表
        if (!st.anchorPresetsJson) {
            st.anchorPresetsJson = JSON.stringify([{
                id: "anchor_1",
                name: "角色锚点1",
                value: st.characterAnchors || ""
            }]);
        }

        // V1.8.5 迁移：单一提取规则 -> 提取规则预设列表
        if (!st.rulePresetsJson) {
            st.rulePresetsJson = JSON.stringify([{
                id: "rule_1",
                name: "GPT-image-2",
                value: st.extractionRules || ""
            }, {
                id: "rule_2",
                name: "NanoBanana",
                value: ""
            }, {
                id: "rule_3",
                name: "NAI",
                value: ""
            }]);
        }

        // V1.8.5 迁移：单一系统提示 -> 两套系统提示预设
        if (!st.systemPromptPresetsJson) {
            st.systemPromptPresetsJson = JSON.stringify([{
                id: "sys_emo",
                name: "情感",
                value: st.systemPrompt || "You extract concise visual image-generation descriptions from Chinese roleplay text. Focus on visible emotion, relationship tension, micro-expressions, body language, atmosphere, lighting, and cinematic mood. Output only the final English Description. Do not think aloud. Do not explain."
            }, {
                id: "sys_plot",
                name: "剧情",
                value: "You extract concise visual image-generation descriptions from Chinese roleplay text. Focus on visible plot actions, scene composition, character placement, objects, environment, time, lighting, camera distance, and narrative context. Output only the final English Description. Do not think aloud. Do not explain."
            }]);
        }

        // V1.8.6 迁移：单一 API 配置 -> 可切换 API 预设列表
        if (!st.apiProfilesJson) {
            st.apiProfilesJson = JSON.stringify([{
                id: "api_1",
                name: "默认 API",
                endpoint: st.apiEndpoint || "",
                key: st.apiKey || "",
                model: st.model || ""
            }]);
        }

        if (!st.activeBaseTemplate || String(st.activeBaseTemplate).indexOf("slot") === 0) {
            var n = String(st.activeBaseTemplate || "slot1").replace(/^slot/, "") || "1";
            st.activeBaseTemplate = "tpl_" + n;
        }
        try {
            var cleanedSingleAnchor = ipeStripBuiltInAnchorGuide(st.characterAnchors || "");
            if (cleanedSingleAnchor !== String(st.characterAnchors || "")) st.characterAnchors = cleanedSingleAnchor;

            var anchorPresetList = ipeSafeJsonParse(st.anchorPresetsJson, null);
            if (Array.isArray(anchorPresetList) && anchorPresetList.length) {
                var changed = false;
                for (var ai = 0; ai < anchorPresetList.length; ai++) {
                    if (!anchorPresetList[ai]) continue;
                    var rawVal = String(anchorPresetList[ai].value || "");
                    var cleanedVal = ipeStripBuiltInAnchorGuide(rawVal);
                    if (cleanedVal !== rawVal) {
                        anchorPresetList[ai].value = cleanedVal;
                        changed = true;
                    }
                }
                if (changed) st.anchorPresetsJson = JSON.stringify(anchorPresetList);
            }
        } catch (_e) {}

        if (!st.activeAnchorPreset) st.activeAnchorPreset = "anchor_1";
        if (!st.activeRulePreset) st.activeRulePreset = "rule_1";
        if (!st.activeSystemPromptPreset) st.activeSystemPromptPreset = "sys_emo";
        if (!st.activeApiProfile) st.activeApiProfile = "api_1";
        if (typeof st.anchorUsageGuide !== "string") st.anchorUsageGuide = "";
    } catch(e) { console.error("[IPE] loadSettings:", e); }
}
function cfg() {
    try { return ctx().extensionSettings[EXT_NAME]; }
    catch(e) { return {...DEFAULTS}; }
}
function ipeSaveNow() {
    try {
        var c = ctx();
        if (c && typeof c.saveSettings === "function") {
            c.saveSettings();
        } else if (c && typeof c.saveSettingsDebounced === "function") {
            c.saveSettingsDebounced();
        }
    } catch(e) {}
}

function save(key, val) {
    try {
        var c = ctx();
        c.extensionSettings[EXT_NAME][key] = val;
        if (typeof c.saveSettingsDebounced === "function") c.saveSettingsDebounced();
        else ipeSaveNow();
    } catch(e) {}
    try { if (IPE_GUIDE_WATCH[key]) ipeGuideLater(); } catch(eG) {}   // 2.44.0 引导卡盯着的那几项变了：重画一下
}

function saveCritical(key, val) {
    try {
        var c = ctx();
        c.extensionSettings[EXT_NAME][key] = val;
        ipeSaveNow();
    } catch(e) {}
}

function esc(s) {
    if (!s) return "";
    var d = ipeRootDocument().createElement("div"); d.textContent = s; return d.innerHTML;
}
function q(s) {
    var rd = ipeRootDocument();
    try {
        var a = rd.querySelector(s);
        if (a) return a;
    } catch(e) {}
    try { return document.querySelector(s); } catch(e) { return null; }
}

function ipeSafeJsonParse(text, fallback) {
    try {
        var v = JSON.parse(String(text || ""));
        return v;
    } catch(e) {
        return fallback;
    }
}

function ipeMakeId(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

/* ============================================================
   🐚 挂账 v2.0 · 账本失格化
   总纲：代码只认定界符和楼层数，语义一概不碰。
   账本是一整块不透明文本；分几层、怎么写、几楼算拖，全归预设。
   安全不靠格式校验，靠版本管理 + 事故保底。
   ============================================================ */

// 铁则：与 ARREBOL_D_DIRECTOR_FLOAT / ARREBOL_D_CARD_DRAWER 互异
var IPE_LEDGER_EP_KEY    = "IPE_LEDGER_FLOAT";
var IPE_LEDGER_META_KEY  = "ipe_ledger_v2";
var IPE_LEDGER_META_V1   = "ipe_ledger_v1";      // 保留不删，回滚保险
var IPE_LEDGER_LS_KEY    = "ipe_ledger_mirror_v2";
var IPE_LEDGER_LS_V1     = "ipe_ledger_mirror_v1";
var IPE_LEDGER_VER_MAX   = 10;               // 兜底极限；实际库存跟随旋钮，见 ipeLedgerVerMax()

/* 库存深度 = 界面那个 1~5 旋钮。旋钮是"总账数"（历史 + 现任），
   所以历史区上限 = 旋钮 - 1。一层一账、滚动淘汰，删太多全碎就重建。 */
function ipeLedgerVerMax() {
    var n = 3;
    try {
        var v = Number(cfg().ledgerVersionsN);
        if (Number.isFinite(v)) n = v;
    } catch(e) {}
    if (n < 1) n = 1;
    if (n > 5) n = 5;
    return n - 1;
}
var IPE_LEDGER_REPORT_CAP = 60000;   // 真管事的那道闸；2000 楼旋钮只是粗筛
var IPE_LEDGER_SHRINK    = 0.4;                   // 新文本 < 旧版 40% 视为疑似事故

/* ---- 基础工具 ---- */
/* 2.28.12 账本认「哪张卡 + 哪个聊天」，不只认聊天名。
   酒馆「复制角色卡」是把卡文件原样拷一份，卡里记的聊天文件名一起拷过去；导入的卡自带聊天名的也原样保留。
   新卡的新聊天跟旧卡聊天同名，自己还没账，就去镜像里按名字找，找到的是旧卡的账——串账。
   卡用头像文件名认（复制、重导入都会换新文件名），群聊用群 id；聊天名单独留一份（ipeChatIdPart），给人看、给旧条目兜底。 */
function ipeChatIdPart() {
    try {
        var c = ctx();
        if (typeof c.getCurrentChatId === "function") {
            var x = c.getCurrentChatId();
            if (x) return String(x);
        }
        if (c.chatId) return String(c.chatId);
        return String(c.characterId || "char") + "::" + String(c.name1 || "chat");
    } catch(e) { return "unknown-chat"; }
}
function ipeChatKey() {
    var id = ipeChatIdPart();
    if (id === "unknown-chat") return id;
    var card = ""; try { card = ipeAnchorCardKey(); } catch(e) {}
    return card ? card + "|" + id : id;
}
/* 2.28.12 以前镜像只按聊天名存。那样的旧条目要角色名对得上、楼数跟存的时候一模一样才敢认成同一个聊天：
   复制卡的新聊天只有开场白，楼数对不上，不认；同卡刷新页面、聊天数据没来得及存的，楼数一样，救回来。 */
/* 2.29.7 插件楼号从 1 数（= 楼数），酒馆的消息编号从 0 数（开场白是 #0）。界面上说「第 N 楼」时跟上酒馆编号 #N-1，两边对得上。 */
function ipeFloorLabel(n) { n = Number(n); return "第 " + n + " 楼（酒馆 #" + (n - 1) + "）"; }
/* 2.29.3 「当前聊天」那行：聊天文件名是酒馆起的，复制卡 / 重导入的卡会带着旧卡的名字（「陈呈 - 2026-10-23@22h07m13s382ms」），
   看着像卡串了，其实账本早按「卡 + 聊天」分开了。这里显示现在这张卡的名字 + 聊天建档时间，完整文件名放 title 里。 */
function ipeLedgerChatLabel() {
    var id = ipeChatIdPart(), card = "";
    try { card = ipeAnchorCardLabel(); } catch(e) {}
    var m = id.match(/(\d{4}-\d{2}-\d{2})\s*@\s*(\d{1,2})h\s*(\d{2})m/);
    var when = m ? m[1] + " " + m[2] + ":" + m[3] : id;
    return (card ? card + " · " : "") + when;
}
function ipeLedgerMirrorLegacyHit(all) {
    var id = ipeChatIdPart();
    if (!all || id === ipeChatKey()) return null;   // 认不出卡：键跟以前一样，正常那一步已经查过
    var v = all[id];
    if (!v || typeof v !== "object") return null;
    var who = String(v.who || ""), me = ipeCharName();
    if (who && me && who !== me) return null;
    if (Number(v.floors) !== ipeFloorNo()) return null;
    return v;
}
function ipeCharName() {
    try { var c = ctx(); return String(c.name2 || (c.characters && c.characters[c.characterId] && c.characters[c.characterId].name) || ""); } catch(e) { return ""; }
}
function ipeChatKeyReady() {
    var k = ipeChatKey();
    return !!k && k !== "unknown-chat";
}

// 数楼不数字：楼层存在即计数，藏楼不改数组长度，天然免疫
function ipeFloorNo() {
    try {
        var c = ctx();
        return (c && c.chat && c.chat.length) ? c.chat.length : 0;
    } catch(e) { return 0; }
}

function ipeMetaRoot() {
    try {
        var c = ctx();
        var m = c.chatMetadata || c.chat_metadata;
        if (m && typeof m === "object") return m;
    } catch(e) {}
    return null;
}
function ipeReadJsonLS(key) {
    try {
        var raw = localStorage.getItem(key);
        var v = raw ? JSON.parse(raw) : null;
        return (v && typeof v === "object") ? v : {};
    } catch(e) { return {}; }
}
var IPE_LEDGER_MIRROR_MAX_CHATS = 30;   // 镜像只留最近活跃的这么多个聊天，主档在 chat_metadata 里不受影响
function ipeLedgerPruneMirror(all, keepN) {
    var keys = Object.keys(all || {});
    if (keys.length <= keepN) return all;
    keys.sort(function(a, b){ return (Number(all[b] && all[b].updatedAt) || 0) - (Number(all[a] && all[a].updatedAt) || 0); });
    var out = {};
    for (var i = 0; i < keepN && i < keys.length; i++) out[keys[i]] = all[keys[i]];
    return out;
}
function ipeWriteJsonLS(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj || {})); return obj || {}; }
    catch(e) {
        // 撞到配额：只对账本镜像做减法——先砍到 10 个聊天，再砍到只剩当前这个，仍不行才放弃
        if (key !== IPE_LEDGER_LS_KEY) return null;
        try {
            var cur = ipeChatKey();
            var shrunk = ipeLedgerPruneMirror(obj, 10);
            try { localStorage.setItem(key, JSON.stringify(shrunk)); return shrunk; } catch(e2) {}
            var only = {}; if (obj && obj[cur]) only[cur] = obj[cur];
            localStorage.setItem(key, JSON.stringify(only)); return only;
        } catch(e3) { return null; }
    }
}

/* ---- 镜像缓存（2.19.15）----
   镜像是整份 localStorage JSON：最近 30 个聊天的账本连历史版本，动辄几百 KB 到几 MB。
   以前每次落账都在主线程里 parse 一遍、stringify 一遍、setItem 一遍，正好卡在新楼刚到、酒馆还在渲染的那一刻，
   手机上能顿半秒。现在解析一次留在内存里，改了只标脏，等浏览器空闲（或页面要藏起来 / 关掉）再落盘；
   读的人（回退读取、继承列表）都走这份内存副本。别的标签页改了镜像会发 storage 事件，收到就作废缓存。 */
var ipeMirrorCache = null, ipeMirrorFlushTimer = null, ipeMirrorFlushIdle = null, ipeMirrorBound = false;
function ipeLedgerMirrorInvalidate() { ipeMirrorCache = null; }
function ipeMirrorBind() {
    if (ipeMirrorBound) return;
    ipeMirrorBound = true;
    try {
        var w = ipeRootWindow() || window;
        w.addEventListener("storage", function(ev){ if (ev && ev.key === IPE_LEDGER_LS_KEY && !ipeMirrorFlushTimer && !ipeMirrorFlushIdle) ipeLedgerMirrorInvalidate(); });
        w.addEventListener("pagehide", function(){ ipeLedgerMirrorFlush(); });
        var d = w.document || document;
        d.addEventListener("visibilitychange", function(){ if (d.visibilityState === "hidden") ipeLedgerMirrorFlush(); });
    } catch(e) {}
}
function ipeLedgerMirrorGet() {
    if (ipeMirrorCache) return ipeMirrorCache;
    ipeMirrorCache = ipeReadJsonLS(IPE_LEDGER_LS_KEY);
    ipeMirrorBind();
    return ipeMirrorCache;
}
function ipeLedgerMirrorFlush() {
    if (ipeMirrorFlushTimer) { try { clearTimeout(ipeMirrorFlushTimer); } catch(e) {} ipeMirrorFlushTimer = null; }
    if (ipeMirrorFlushIdle) { try { var w0 = ipeRootWindow() || window; if (typeof w0.cancelIdleCallback === "function") w0.cancelIdleCallback(ipeMirrorFlushIdle); } catch(e) {} ipeMirrorFlushIdle = null; }
    if (!ipeMirrorCache) return true;
    var written = ipeWriteJsonLS(IPE_LEDGER_LS_KEY, ipeMirrorCache);
    if (written) { ipeMirrorCache = written; return true; }   // 撞配额被砍过：内存副本跟着砍，别下次再撞一遍
    return false;
}
function ipeLedgerMirrorPut(all) {
    ipeMirrorCache = all || {};
    ipeMirrorBind();
    if (ipeMirrorFlushTimer || ipeMirrorFlushIdle) return true;
    var w = null; try { w = ipeRootWindow() || window; } catch(e) { w = window; }
    if (w && typeof w.requestIdleCallback === "function") {
        ipeMirrorFlushIdle = w.requestIdleCallback(function(){ ipeMirrorFlushIdle = null; ipeLedgerMirrorFlush(); }, { timeout: 2000 });
    } else {
        ipeMirrorFlushTimer = setTimeout(function(){ ipeMirrorFlushTimer = null; ipeLedgerMirrorFlush(); }, 400);
    }
    return true;
}

/* ---- v2 结构规整：每次读都过，改 schema 不炸 ---- */
/* 里程碑（2.17.0）：最近 cap 版之外，每 10 楼再留一版（同一段留最新那版），最多 12 个。
   历史默认只留 2 版，倒退十几楼就没底稿可退、整本清空只剩近几楼摘要；有里程碑就能退到最近的那一版。
   副 AI 只喂最近几版（ipeLedgerHistoryBlock 只切前 n-1），里程碑不进 prompt，只是后悔药。 */
var IPE_LEDGER_MILESTONE_SPAN = 10;
var IPE_LEDGER_MILESTONE_MAX  = 12;
/* 第二层里程碑（2.18.1）：每 100 楼一段，只在那一段里连一个 10 楼里程碑都没有时才留一版（同段留最新），最多 10 个。
   12 个 10 楼里程碑只罩得住最近 120 楼；从一千多楼删回一百多楼，靠这层退。 */
var IPE_LEDGER_MILESTONE2_SPAN = 100;
var IPE_LEDGER_MILESTONE2_MAX  = 10;
/* 近处全留（2.18.2）：存档至少留最近 6 版，之后才跳到每 10 楼一版。
   以前只留「让它看最近几版」那 2 版，105 楼删回 95 楼要退到 88；现在退到 94。
   副 AI 仍只喂「让它看最近几版」那几版，多存的只是后悔药。 */
var IPE_LEDGER_RECENT_KEEP = 6;
function ipeLedgerNormalize(raw) {
    var o = (raw && typeof raw === "object") ? raw : {};
    var vs = Array.isArray(o.versions) ? o.versions : [];
    var out = [];
    var cap = ipeLedgerVerMax();
    var keepRecent = cap < 1 ? 0 : Math.max(cap, IPE_LEDGER_RECENT_KEEP);   // 历史关到只留现任：什么都不存
    var seenFloor = {}, buckets = {}, milestones = 0;   // 一层一账：同楼多版只留最新（数组头部即最新）
    var covered100 = {}, milestones2 = 0;                // 每个 100 楼段里有没有已留的版本（现任外的 cap 版 + 10 楼里程碑都算）
    for (var i = 0; i < vs.length; i++) {
        var v = vs[i];
        if (!v) continue;
        var t = String(v.text == null ? "" : v.text);
        if (!t.trim()) continue;
        var f = Number.isFinite(Number(v.floor)) ? Number(v.floor) : -1;
        var tag = String(v.tag || "");
        if (f >= 0) {
            var dk = f + "|" + tag;                    // 「压缩前」备份和同楼的正常版本不算重复
            if (seenFloor[dk]) continue;
            seenFloor[dk] = true;
        }
        var item = { floor: f, ts: Number.isFinite(Number(v.ts)) ? Number(v.ts) : 0, text: t };
        if (tag) item.tag = tag;
        var b100 = f >= 0 ? Math.floor(f / IPE_LEDGER_MILESTONE2_SPAN) : -1;
        var b = f >= 0 ? Math.floor(f / IPE_LEDGER_MILESTONE_SPAN) : -1;
        if (out.length < keepRecent) {
            out.push(item);
            if (b100 >= 0) { covered100[b100] = true; buckets[b] = true; }   // 近处已有的段，里程碑不再重复留
            continue;
        }
        if (f < 0 || cap < 1) continue;
        if (milestones < IPE_LEDGER_MILESTONE_MAX && !buckets[b]) {
            buckets[b] = true; milestones++; covered100[b100] = true;
            out.push(item); continue;
        }
        if (milestones2 < IPE_LEDGER_MILESTONE2_MAX && !covered100[b100]) {     // 这一百楼里一版都没有：留最新的这版
            covered100[b100] = true; milestones2++;
            out.push(item);
        }
    }
    return {
        v: 2,
        current:   String(o.current == null ? "" : o.current),
        versions:  out,
        order:     String(o.order || ""),
        lastFloor: Number.isFinite(Number(o.lastFloor)) ? Number(o.lastFloor) : -1,
        updatedAt: Number.isFinite(Number(o.updatedAt)) ? Number(o.updatedAt) : 0
    };
}

/* ---- v1 → v2 迁移：只在 v2 键不存在时跑一次，v1 键保留不删 ---- */
function ipeLedgerMigrateV1(rawV1) {
    var o = (rawV1 && typeof rawV1 === "object") ? rawV1 : {};
    var list = Array.isArray(o.entries) ? o.entries : [];
    var lines = [];
    for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (!e) continue;
        var t = String((typeof e === "string") ? e : (e.text || "")).trim();
        if (!t) continue;
        var since = Number(e && e.since);
        lines.push("\u00b7 " + t + (Number.isFinite(since) && since >= 0 ? "\uff08\u7b2c" + since + "\u697c\u8d77\uff09" : ""));
    }
    var text = lines.join("\n");
    var st = ipeLedgerNormalize({ current: text, order: String(o.order || ""), lastFloor: ipeFloorNo() });
    if (text) st.versions = [{ floor: ipeFloorNo(), ts: Date.now(), text: text }];
    return st;
}

// 仅同步调用栈内复用；离开同步立即释放，保存时立即失效。
var ipeLedgerReadScope = null;
function ipeLedgerRead() {
    if (!ipeLedgerReadScope) return ipeLedgerReadFresh();
    if (!ipeLedgerReadScope.state) ipeLedgerReadScope.state = ipeLedgerReadFresh();
    return ipeLedgerReadScope.state;
}
function ipeLedgerReadFresh() {
    // 1) v2 主档
    try {
        var root = ipeMetaRoot();
        if (root && root[IPE_LEDGER_META_KEY] && typeof root[IPE_LEDGER_META_KEY] === "object") {
            return ipeLedgerNormalize(root[IPE_LEDGER_META_KEY]);
        }
    } catch(e0) {}
    // 2) v2 镜像：先按「卡 + 聊天」找；2.28.12 以前只按聊天名存的旧条目，要对得上才认
    try {
        var all2 = ipeLedgerMirrorGet();
        var hit2 = all2[ipeChatKey()];
        if (hit2 && typeof hit2 === "object") return ipeLedgerNormalize(hit2);
        var legacy = ipeLedgerMirrorLegacyHit(all2);
        if (legacy) return ipeLedgerNormalize(legacy);
    } catch(e1) {}
    // 3) v1 迁移（主档优先，镜像兜底）
    try {
        var r = ipeMetaRoot();
        if (r && r[IPE_LEDGER_META_V1] && typeof r[IPE_LEDGER_META_V1] === "object") {
            var m1 = ipeLedgerMigrateV1(r[IPE_LEDGER_META_V1]);
            if (m1.current) { ipeLedgerSave(m1); return m1; }
        }
        var allV1 = ipeReadJsonLS(IPE_LEDGER_LS_V1);
        var hitV1 = allV1[ipeChatKey()];
        if (hitV1 && typeof hitV1 === "object") {
            var m2 = ipeLedgerMigrateV1(hitV1);
            if (m2.current) { ipeLedgerSave(m2); return m2; }
        }
    } catch(e2) {}
    return ipeLedgerNormalize(null);
}

/* 2.27.12 两份元数据除了 skip 里的字段（updatedAt 这类记账字段）是不是一模一样。
   酒馆的 saveMetadata 就是整份聊天写盘、再生成一份服务器备份；内容没变就别叫它。 */
function ipeMetaSame(a, b, skip) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    var ka = Object.keys(a).filter(function(k){ return !(skip && skip[k]); });
    var kb = Object.keys(b).filter(function(k){ return !(skip && skip[k]); });
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
        var k = ka[i];
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        var x = a[k], y = b[k];
        if (x && typeof x === "object") { if (!ipeMetaSame(x, y, null)) return false; }
        else if (x !== y) return false;
    }
    return true;
}
var IPE_META_SKIP_UPDATED = { updatedAt: true };
function ipeLedgerSave(state) {
    if (ipeLedgerReadScope) ipeLedgerReadScope.state = null;
    ipeLedgerLastAutoInput = null; // 手动改账、回退、导入后允许重新自动挂账。
    var clean = ipeLedgerNormalize(state);
    clean.updatedAt = Date.now();
    var metaOk = false, lsOk = false;
    try {
        var root = ipeMetaRoot();
        if (root) {
            var had = root[IPE_LEDGER_META_KEY];
            if (had && typeof had === "object" && ipeMetaSame(had, clean, IPE_META_SKIP_UPDATED)) {
                clean = had;   // 2.27.12 账没变：主档原样不动、不盖新时间、不叫酒馆整份存聊天
            } else {
                root[IPE_LEDGER_META_KEY] = clean;
                var c = ctx();
                if (typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced();
                else if (typeof c.saveMetadata === "function") c.saveMetadata();
            }
            metaOk = true;
        }
    } catch(eM) { metaOk = false; }
    if (ipeChatKeyReady()) {
        try {
            var all = ipeLedgerMirrorGet();
            all[ipeChatKey()] = Object.assign({}, clean, { who: ipeCharName(), floors: ipeFloorNo() });   // 镜像多记角色名，「继承账本」列表用
            all = ipeLedgerPruneMirror(all, IPE_LEDGER_MIRROR_MAX_CHATS);
            lsOk = ipeLedgerMirrorPut(all);   // 2.19.15 只改内存副本，空闲时再落盘
            ipeLedgerMirrorDirty = true;
        } catch(eL) { lsOk = false; }
    }
    return { meta: metaOk, ls: lsOk };
}

// 落新版：一层一账。上一楼的账入历史；同一楼重挂（重roll后再采用）直接替换，旧稿不留。
/* atFloor：正文实际取自哪一层，就盖哪一层的戳。
   末楼被藏起来时 ipeLedgerRun 会往下找活楼，读的是第 8 层正文，
   而 ipeFloorNo() 还是 chat.length=10——不传就会盖错戳，对账全靠楼号，一错就误伤。 */
function ipeLedgerCommit(text, atFloor) {
    var nowFloor = Number.isFinite(Number(atFloor)) && Number(atFloor) > 0
                 ? Number(atFloor) : ipeFloorNo();
    ipeLedgerReconcile(Math.max(nowFloor, ipeFloorNo()), { silent: true });  // 落账前先对账，底下全是活楼
    var st = ipeLedgerRead();
    var old = String(st.current || "");
    // 2.27.11 历史里比现任还新的，只可能是被换掉的那份（2.27.11 以前换回过的老聊天没打标）：翻楼前先补上「换回前」，
    // 不然现任一往前走，它的楼号就比现任旧了，混进账本历史、重 roll 时还会被顶回来
    if (old.trim() && st.lastFloor >= 0) ipeLedgerAbandonAfter(st, st.lastFloor);
    if (old.trim() && st.lastFloor >= 0 && st.lastFloor !== nowFloor) {
        // lastFloor < nowFloor：正常翻楼，旧账入历史。
        // lastFloor > nowFloor：预览开着时自动挂账已经落了更新的一楼，现在采用的是旧楼稿——
        // 新账不能就这么被静默覆盖掉，也进历史，后悔药里找得回。
        // 2.27.11 那份是按旧底稿记的，跟「后悔药换回更早那版」一样标「换回前」：不喂副 AI，重 roll / 删楼也不顶回来当现任
        var back = { floor: st.lastFloor, ts: Date.now(), text: old };
        if (st.lastFloor > nowFloor) back.tag = ipeLedgerAbandonAfter(st, nowFloor);
        st.versions.unshift(back);
    }
    st.current   = String(text || "");
    st.lastFloor = nowFloor;
    return ipeLedgerSave(st);
}

/* ---- 导出 / 导入 ----
   账本只活在 chat_metadata + localStorage 镜像里，聊天一删就没了，
   也没法挪到别的聊天。这两个函数不碰任何现有逻辑，纯进出。 */
function ipeLedgerExport() {
    var st = ipeLedgerRead();
    var pack = {
        _fmt: "ipe-ledger", _v: 2,
        exportedAt: new Date().toISOString(),
        chatKey: ipeChatKey(),
        floorAtExport: ipeFloorNo(),
        data: st
    };
    var name = "ipe-ledger-" + String(ipeChatIdPart() || "chat").replace(/[^\w.-]+/g, "_")
             + "-" + new Date().toISOString().slice(0, 10) + ".json";
    try {
        var blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
        var url  = URL.createObjectURL(blob);
        var a    = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function(){ try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch(e){} }, 200);
        ipeLedgerStatus("已导出 \u2713 " + name + "（当前版 + " + st.versions.length + " 个历史版）", "#6ec577");
    } catch(e) {
        ipeLedgerStatus("导出失败：" + (e && e.message ? e.message : String(e)), "#d4726a");
    }
}

function ipeLedgerImportText(txt) {
    var pack;
    try { pack = JSON.parse(String(txt || "")); }
    catch(e) { ipeLedgerStatus("导入失败：这不是合法 JSON", "#d4726a"); return false; }

    // 容两种：整包（有 _fmt）或裸账本对象
    var raw = (pack && pack._fmt === "ipe-ledger" && pack.data) ? pack.data : pack;
    if (!raw || typeof raw !== "object" || typeof raw.current !== "string") {
        ipeLedgerStatus("导入失败：里面没有账本正文（缺 current 字段）", "#d4726a");
        return false;
    }

    // 覆盖前先把现任存进历史，别让人一键抹掉自己攒的东西
    try {
        var cur = ipeLedgerRead();
        if (String(cur.current || "").trim()) {
            var bak = ipeLedgerNormalize(raw);
            bak.versions.unshift({ floor: cur.lastFloor, ts: Date.now(), text: String(cur.current) });
            ipeLedgerSave(ipeLedgerNormalize(bak));
        } else {
            ipeLedgerSave(ipeLedgerNormalize(raw));
        }
    } catch(e) {
        ipeLedgerStatus("导入失败：" + (e && e.message ? e.message : String(e)), "#d4726a");
        return false;
    }

    ipeLedgerSync();
    var st2 = ipeLedgerRead();
    ipeLedgerStatus("已导入 \u2713 当前版停在第 " + st2.lastFloor + " 楼，"
        + "原本的账本已存进历史可回滚。下一轮会自动对账到实际楼层。", "#6ec577");
    return true;
}

/* 2.27.11 换回更早那版 = 那之后记的都不作数了（多半是哪一楼挂歪了，后面几份照着歪的往下记）。
   比它新的几份标「换回前」：后悔药里留着、能再换回去，但不再喂给副 AI 当账本历史，
   之后重 roll、删楼退账时也不会被当成「幸存的最新一份」顶回来当现任。
   以前它们原样留在历史里：换回第 8 楼再重 roll，副 AI 看到的账本历史里第 10 楼那份歪账还排在第 8 楼前面；
   新这一楼挂完再 roll 一次，现任直接退回第 10 楼的歪账。 */
var IPE_LEDGER_ABANDON_TAG = "换回前";
function ipeLedgerAbandonAfter(st, floor) {
    var n = 0;
    if (floor >= 0) st.versions.forEach(function(x){
        if (x.floor > floor && x.tag !== IPE_LEDGER_ABANDON_TAG) { x.tag = IPE_LEDGER_ABANDON_TAG; n++; }
    });
    ipeLedgerLastAbandoned = n + 1;   // 连同被顶下来的现任
    return IPE_LEDGER_ABANDON_TAG;
}
var ipeLedgerLastAbandoned = 0;
function ipeLedgerRollback(idx) {
    var st = ipeLedgerRead();
    var v = st.versions[idx];
    if (!v) return false;
    var old = String(st.current || "");
    st.versions.splice(idx, 1);
    ipeLedgerLastAbandoned = 0;
    // 一层一账：现任与目标不同楼才把现任送回历史，同楼就是替换
    if (old.trim() && st.lastFloor >= 0 && st.lastFloor !== v.floor) {
        var back = { floor: st.lastFloor, ts: Date.now(), text: old };
        if (v.floor >= 0 && st.lastFloor > v.floor) back.tag = ipeLedgerAbandonAfter(st, v.floor);   // 换回更早的：现任和比目标新的都标「换回前」
        st.versions.unshift(back);
    } else if (v.floor >= 0) {
        ipeLedgerAbandonAfter(st, v.floor); ipeLedgerLastAbandoned--;
    }
    st.current = v.text;
    if (v.floor >= 0) st.lastFloor = v.floor;         // 账跟楼走，回滚后楼号也跟着回去
    ipeLedgerSave(st);
    return true;
}

/* ============================================================
   🐚 楼层对账 · 账跟楼走，楼没了账就碎
   limit = 允许存活的最大楼号。floor > limit 的版本（含现任）粉碎——真删，不留残余。
   现任账本永远是幸存版本里楼号最大的那份；全军覆没就回到"第一次挂账"，
   下轮副 AI 凭实时上下文 + report 重建。
   删楼场景 limit = 当前楼层数，挂账/刷新时自动跑，用户零操作；
   重roll 场景由事件或兜底钮带更小的 limit 进来（连当前楼的账一起碎）。
   ============================================================ */
function ipeLedgerReconcile(limit, opts) {
    opts = opts || {};
    try {
        if (!ipeChatKeyReady()) return false;          // 聊天没就绪不动账，防初始化竞态误杀
        var c = ctx();
        if (!c || !Array.isArray(c.chat)) return false;
        // 换聊天/清屏瞬间 chat 可能短暂为空：这时 limit=0 会把整本账连历史一起碎光。
        // 楼都没有就不对账，等楼回来再说。
        if (!c.chat.length) return false;
    } catch(e0) { return false; }
    if (!Number.isFinite(Number(limit)) || Number(limit) < 0) limit = ipeFloorNo();
    limit = Number(limit);
    try { ipeLedgerModeRewind(limit); } catch(eMR) {}   // 2.27.1 场景标记也跟楼走：撕到哪，模式就退回那之前的标记

    var st = ipeLedgerRead();
    var smashed = 0;

    var keep = [];
    for (var i = 0; i < st.versions.length; i++) {
        var v = st.versions[i];
        if (v.floor >= 0 && v.floor > limit) { smashed++; continue; }
        keep.push(v);
    }
    st.versions = keep;

    var demoted = false;
    if (String(st.current || "").trim() && st.lastFloor > limit) {
        st.current = ""; st.lastFloor = -1; smashed++; demoted = true;
        var bi = -1, bf = -1, br = 0;                  // 幸存者里楼号最大的顶上当现任
        for (var k = 0; k < st.versions.length; k++) {
            // 2.27.11 先挑正常版，没有再挑「压缩前」；「换回前」是你弃掉的，不顶回来
            var vk = st.versions[k], rk = !vk.tag ? 2 : (vk.tag === IPE_LEDGER_ABANDON_TAG ? 0 : 1);
            if (rk && (rk > br || (rk === br && vk.floor > bf))) { br = rk; bf = vk.floor; bi = k; }
        }
        if (bi >= 0) {
            var v2 = st.versions.splice(bi, 1)[0];
            st.current = v2.text;
            st.lastFloor = v2.floor;
        }
    }

    if (!smashed) return false;
    ipeLedgerSave(st);
    if (demoted && limit >= ipeFloorNo()) ipeLedgerFloorsGoneAt = Date.now();   // 2.29.6 是删楼（不是重 roll：重 roll 的 limit 比楼数少一）撕的现任：下一发当重 roll
    try { console.log("[IPE] 楼层对账", { limit: limit, smashed: smashed, currentFloor: st.lastFloor }); } catch(eL) {}
    if (opts.silent) ipeLog("挂账", "对账（没在状态行说）：撕掉 " + smashed + " 份已不存在楼层的账，" + (st.lastFloor >= 0 ? "现任是" + ipeFloorLabel(st.lastFloor) + "的账" : "账本空了"));
    if (!opts.silent) {
        var msg = "楼层对账：碎掉 " + smashed + " 份已不存在楼层的账";
        if (demoted) msg += (st.lastFloor >= 0
            ? "，已自动回退到" + ipeFloorLabel(st.lastFloor) + "的账"
            : "，账本已清空，下轮挂账会重建");
        ipeLedgerStatus(msg, "#c9a227");
    }
    return true;
}



/* ============================================================
   🐚 挂账 v2.0 · 三层视野 / 协议 / 保底 / 贴耳 / 楼内展示
   ============================================================ */

/* ---- 代码持有的最小协议：仅此两条 ---- */
var IPE_LEDGER_TAG_DEFAULT_OPEN  = "<ledger>";
var IPE_LEDGER_TAG_DEFAULT_CLOSE = "</ledger>";

/* 定界符可配：预设本来就输出 <掛帳>…</掛帳> 的，把这两项设成一样，
   插件就不再套第二层。中间是什么形状代码照旧一个字不看。 */
function ipeLedgerTagOpen()  { return String(cfg().ledgerTagOpen  || IPE_LEDGER_TAG_DEFAULT_OPEN); }
function ipeLedgerTagClose() { return String(cfg().ledgerTagClose || IPE_LEDGER_TAG_DEFAULT_CLOSE); }

// 标签按字面转义；尖括号形式容忍内部空格，非尖括号（###账本### / 【账本】）原样匹配
function ipeLedgerTagRe(tag) {
    var t = String(tag || "").trim();
    if (!t) return null;
    var esc = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    esc = esc.replace(/^</, "<\\s*").replace(/>$/, "\\s*>").replace(/\//g, "\\s*\\/\\s*");
    return new RegExp(esc, "i");
}
var IPE_LEDGER_SENTINEL  = "NO_CHANGE";
function ipeLedgerProtocolNote() { return [
    "记什么、分几层、什么格式，全归你的预设，代码一概不看。",
    "",
    "手动挂账（点「重新挂账」）：副 AI 说什么原样给你看，你点采用或重 roll。",
    "没有任何拦截和判定——你人在这儿，你就是校验器。",
    "",
    "自动挂账（挂机连跑、没人看屏幕时）才需要机器合同：",
    "① 输出包在 " + ipeLedgerTagOpen() + " … " + ipeLedgerTagClose() + " 之间。",
    "② 默认要求每轮都重写完整账本。想省 token 的话，去「高级设置」打开「允许回没变化」，",
    "   副 AI 就可以在真的没变化时只回一个 " + IPE_LEDGER_SENTINEL + "。状态快照式的预设不建议开。",
    "这两句插件会自动附在你的预设末尾；你自己写了就不再附加。",
    "",
    "定界符可以在「高级设置」里改成你预设本来就在用的标签（比如 <掛帳>），改了就不用套两层。"
].join("\n"); }

/* ---- report 摘要层：定界符按字面转义，不让用户直接写正则 ---- */
function ipeEscRe(s) { return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function ipeLedgerReportBlock(skipFloor) {
    var m = Number(cfg().ledgerReportFloors);
    if (!Number.isFinite(m) || m <= 0) return "";
    if (m > 2000) m = 2000;

    var open  = String(cfg().ledgerReportOpen  || "<report>");
    var close = String(cfg().ledgerReportClose || "</report>");
    if (!open || !close) return "";

    var chat;
    try { chat = ctx().chat || []; } catch(e) { return ""; }
    var start = Math.max(0, chat.length - m);
    var re = new RegExp(ipeEscRe(open) + "([\\s\\S]*?)" + ipeEscRe(close), "g");

    var picked = [];
    for (var i = start; i < chat.length; i++) {
        var msg = chat[i];
        if (!msg || msg.is_user === true) continue;   // 只在非 user 楼里抠；藏楼照抠（特性）
        if (Number.isFinite(Number(skipFloor)) && i === Number(skipFloor) - 1) continue;   // 本轮那楼已作正文全量投喂，摘要层不重复
        var txt = String(msg.mes || "");
        if (!txt) continue;
        re.lastIndex = 0;
        var hit;
        while ((hit = re.exec(txt)) !== null) {
            var body = ipeLedgerStripImageTag(String(hit[1] || "")).trim();
            if (body) picked.push(body);
        }
    }
    if (!picked.length) return "";

    // 安全阀：从最旧开始丢，直到不超顶
    var total = 0, keep = [];
    for (var k = picked.length - 1; k >= 0; k--) {
        total += picked[k].length + 2;
        if (total > IPE_LEDGER_REPORT_CAP) { ipeLedgerReportTruncated = true; break; }
        keep.unshift(picked[k]);
    }
    return keep.join("\n\n");
}
var ipeLedgerReportTruncated = false;
var ipeLedgerLastUserChars = 0;      // 上次拼装后的总字数，面板灰字用

/* ---- 账本历史层 ---- */
/* 2.27.0 旧账「攒两楼再换」：喂哪几版旧账，不再每楼往前挪一格。
   上一发喂的最老那版钉住，新落的一版只往后接；接到比旋钮多一版（旋钮 3 版 → 旧账 2 版、3 版轮着来，再加现任），
   下一发就跳回最近几版重新钉。开头没动的那一发，账本历史整段跟上一发一字不差，副 AI 那头的前缀缓存吃得上；跳的那一发断一次。
   旋钮 1 版只喂现任，没得攒。
   2.27.2 钉子记在这个聊天自己的数据里（chat_metadata），不再只放内存：手机上切出去看一眼别的 App，Safari 常常在后台把酒馆页面重新载入，
   内存里的钉子一丢，每楼都从最近几版重新钉，缓存就永远停在旧账开头，每楼命中的数一模一样。
   dry = 面板估字数的干跑：只看不挪钉子。不然估一下就把钉子推到下一楼的位置，重 roll 本楼时就跟上一发对不上了。 */
var IPE_LEDGER_HISPIN_META = "ipe_ledger_hispin_v1";   // { floor, ts }：上一发喂的最老那版旧账
var ipeLedgerHisKept = null;   // 上一次真发的请求：true = 旧账接着上一发，false = 重新起头，null = 没带旧账。状态行据此报一句
function ipeLedgerHistoryPick(vs, n, dry) {   // vs：旧版，新 → 旧；返回要喂的那几版，同样新 → 旧
    var want = Math.max(0, n - 1);
    if (!want || !vs.length) { if (!dry) ipeLedgerHisKept = null; return []; }
    var base = Math.min(want, vs.length), cnt = base, kept = false;
    var root = ipeMetaRoot(), pin = root ? root[IPE_LEDGER_HISPIN_META] : null;
    if (pin && typeof pin === "object") {
        for (var i = 0; i < vs.length; i++) {
            if (vs[i].floor !== pin.floor || vs[i].ts !== pin.ts) continue;
            if (i + 1 >= base && i + 1 <= want + 1) { cnt = i + 1; kept = true; }   // 还钉得住：从它一路喂到最新；攒满了 / 不够数就跳回最近几版
            break;
        }
    }
    var pick = vs.slice(0, cnt);
    if (!dry) {
        ipeLedgerHisKept = kept;
        var last = pick[cnt - 1];
        if (root && !(pin && pin.floor === last.floor && pin.ts === last.ts)) {   // 钉子挪了才写，隔一楼写一次
            root[IPE_LEDGER_HISPIN_META] = { floor: last.floor, ts: last.ts };
            try { var c = ctx(); if (c && typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced(); } catch(e) {}
        }
    }
    return pick;
}
function ipeLedgerHisHint() {
    return ipeLedgerHisKept === true ? "｜旧账接着上一发" : (ipeLedgerHisKept === false ? "｜旧账重新起头" : "");
}
/* 2.27.5 喂给副 AI 的底稿。同一楼重挂（自动挂账已经落了这一楼，又点「重新挂账」，比如改完正文想按改后的重记）：
   现任就是按这一楼记的，底稿退回这楼之前那一版——拿已经记过这楼的账再记一遍，伤势轮数这类计数会重复加。
   旧版也跟着退一格，跟当初挂这一楼时那一发一样，前缀缓存照样吃得上。 */
function ipeLedgerHistoryBase(st, forFloor) {
    var cur = String(st.current || ""), curFloor = st.lastFloor;
    // 「压缩前」备份不喂：刚压完就把压缩前的全本喂回去，副 AI 会照着重新写长
    // 2.27.11「换回前」也不喂：后悔药换回更早那版时弃掉的
    var olds = st.versions.filter(function(v){ return !v.tag; });
    if (forFloor > 0 && curFloor === forFloor && cur.trim()) {
        var bi = -1;                                   // 这楼之前最近的那一版
        for (var i = 0; i < olds.length; i++) if (olds[i].floor < forFloor && (bi < 0 || olds[i].floor > olds[bi].floor)) bi = i;
        if (bi >= 0) { cur = olds[bi].text; curFloor = olds[bi].floor; }
        else if (!olds.length) { cur = ""; curFloor = -1; }
    }
    // 2.27.11 账本历史只喂比底稿早的：比底稿新的不是「历史」，是被换掉的（采用旧楼稿顶下来的、老聊天里没打标的）
    if (curFloor >= 0) olds = olds.filter(function(v){ return v.floor < curFloor; });
    return { cur: cur, curFloor: curFloor, olds: olds };
}
function ipeLedgerHistoryBlock(dry, forFloor) {
    var n = Number(cfg().ledgerVersionsN);
    if (!Number.isFinite(n) || n < 1) n = 3;
    if (n > 5) n = 5;
    var b = ipeLedgerHistoryBase(ipeLedgerRead(), forFloor);
    var vs = ipeLedgerHistoryPick(b.olds, n, dry);   // 旧版
    var out = [];
    for (var i = vs.length - 1; i >= 0; i--) {           // 旧 → 新
        out.push("\u3010\u7b2c " + (vs[i].floor >= 0 ? vs[i].floor : "?") + " \u697c\u65f6\u7248\u672c\u3011\n" + vs[i].text);
    }
    if (b.cur.trim()) {
        // 2.27.0 现任跟旧版用同一种标题：下一楼它变成旧版时标题一字不变，这一整份也吃得上缓存。哪份是现任写在段头
        out.push("\u3010\u7b2c " + (b.curFloor >= 0 ? b.curFloor : ipeFloorNo()) + " \u697c\u65f6\u7248\u672c\u3011\n" + b.cur);
    }
    // 空账本必须说出来。什么都不说，副 AI 会以为不用建。
    if (!out.length) return "（当前还没有账本，这是第一次，请产出完整的一份。）";
    return out.join("\n\n");
}

/* ---- 投喂拼装：段落标题只做定位，不声明优先级 ---- */
/* 生图会把 <draw>…</draw>（2.14.0 前是 image###…###）追加进 msg.mes。有 <content> 标签的楼不受影响
   （只取标签内），没有标签的楼会兜底返回整条，那串英文 tag 就混进挂账正文了。
   这里按用户当前所有生图模板的字面前后缀剥掉，模板改了也跟着变。
   占位符不只 {Description}：只放 {Camera} {Env} {Mood} {Chars} {Pose} 的分层模板，
   前缀 = 第一个占位符之前，后缀 = 最后一个占位符之后（以前这种模板整段当字面量找，永远找不到，
   几千字的风格正文就原样喂进了挂账）。
   模板整体是 <xxx>…</xxx> 一对标签包着的，直接按标签对剥：模板正文后来改过、旧楼是老版模板注入的，一样认得。 */
/* 2.47.1 准备工作（把每个模板展开、推出前后缀、编好正则）只跟模板和公共块有关，跟楼无关：
   算一次存着，模板 / 公共块的原文没变就一直用。以前每剥一楼都从头算一遍，2.46.0 起还要乘上公共块的份数，
   几十个模板时一楼要十几毫秒，挂账、后悔药一楼要剥好几回。
   整段用一对标签包着的模板（<draw>…</draw>，最常见）是按标签对剥的，挂哪份公共块都一样，不用一份份展开。 */
var ipeStripPlanCache = { key: null, ops: null };
function ipeLedgerStripPlan() {
    var c = cfg();
    var key = String(c.baseTemplatesJson || "") + "\u0001" + String(c.commonBlocksJson || "") + "\u0001" + String(c.baseTemplate || "");
    if (ipeStripPlanCache.ops && ipeStripPlanCache.key === key) return ipeStripPlanCache.ops;
    var tpls = [];
    try {
        var list = ipeGetBaseTemplates(), blocks = ipeGetCommonBlocks();
        // 2.23.0 按展开公共块后的原文推前后缀；挂之前注入的老楼按不挂的样子也认一遍
        // 2.46.0 公共块不跟模板绑了：老楼可能是任何一个模板配任何一份公共块贴的，每一份都试一遍
        if (Array.isArray(list)) list.forEach(function(x){
            if (!x || !x.value) return;
            if (!ipeImgTemplateEnvelope(x.value)) blocks.forEach(function(b){ if (String(b.value || "").trim()) tpls.push(ipeExpandTemplateCommon(x, b, blocks)); });
            tpls.push(ipeExpandTemplateCommon(x, false));
        });
    } catch(e) {}
    try { if (c.baseTemplate) tpls.push(String(c.baseTemplate)); } catch(e) {}
    tpls.push(IPE_DEFAULT_IMAGE_TEMPLATE);
    tpls.push(IPE_LEGACY_IMAGE_TEMPLATE);

    var esc = function(x){ return String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); };
    var ops = [], seen = {}, seenEnv = {};
    for (var i = 0; i < tpls.length; i++) {
        var t = tpls[i];
        if (!t || seen[t]) continue;
        seen[t] = true;
        var phs = ipeImgTemplatePlaceholders(t);
        if (!phs.length) {
            // buildInjectTag 对无占位符模板是 tpl + desc 直接拼接：整个模板字面量就是前缀
            if (t.trim()) ops.push({ k: "tail", m: t });
            continue;
        }
        var envTag = ipeImgTemplateEnvelope(t);
        if (envTag) {
            // <draw>…</draw> 这类整体包裹：按标签对剥，不依赖中间那几千字风格正文一字不差。同一个标签名只留一条
            if (!seenEnv[envTag]) { seenEnv[envTag] = true; try { ops.push({ k: "re", re: new RegExp("\\s*<" + esc(envTag) + "\\s*>[\\s\\S]*?<\\/" + esc(envTag) + "\\s*>", "g") }); } catch(e) {} }
            continue;
        }
        var pre = t.slice(0, phs[0].i), suf = t.slice(phs[phs.length - 1].e);
        if (t.indexOf("\n") >= 0) {
            // 多行模板：占位符全空的行会被 ipeImgFillTemplate 整行收掉，"Setting: " 这种半行前缀可能不在正文里。
            // 前缀退到第一个占位符所在行之前、后缀退到最后一个占位符所在行之后，收不收行都对得上。
            var nl0 = pre.lastIndexOf("\n"), nl1 = suf.indexOf("\n");
            pre = nl0 >= 0 ? pre.slice(0, nl0 + 1) : "";
            suf = nl1 >= 0 ? suf.slice(nl1) : "";
        }
        if (!pre && !suf) continue;
        try {
            if (pre && suf) ops.push({ k: "both", re: new RegExp("\\s*" + esc(pre) + "[\\s\\S]*?" + esc(suf), "g"), m: pre });
            else if (pre) ops.push({ k: "tail", m: pre });
            // 只有后缀：desc + suf 追加在楼尾，没有可靠起点，只能剥掉最后一段（最后一个空行之后到后缀）
            else ops.push({ k: "re", re: new RegExp("\\n\\n(?:(?!\\n\\n)[\\s\\S])*?" + esc(suf) + "\\s*$") });
        } catch(e) {}
    }
    ipeStripPlanCache = { key: key, ops: ops };
    return ops;
}
function ipeLedgerStripImageTag(text) {
    var out = String(text || "");
    var ops = ipeLedgerStripPlan();
    /* 注入永远追加在楼尾（injectDescToMessage 只做 trimEnd + "\n\n" + tag）。
       所以「只有前缀」和「模板没占位符」这两种，都从**最后一次**出现的位置剥到楼尾，
       而不是从第一次出现就一路剥——正文里恰好有同样的字，不会被误伤。 */
    var stripTail = function(str, marker) {
        var k = str.lastIndexOf(marker);
        if (k < 0) return str;
        return str.slice(0, k).replace(/\s+$/, "");
    };
    for (var i = 0; i < ops.length; i++) {
        var op = ops[i];
        if (op.k === "tail") out = stripTail(out, op.m);
        else if (op.k === "re") { op.re.lastIndex = 0; out = out.replace(op.re, ""); }
        else {
            var was = out;
            op.re.lastIndex = 0; out = out.replace(op.re, "");
            // 2.23.0 后缀对不上（模板后半段或公共块改过，老楼是旧文本注入的）：注入永远在楼尾，退回按前缀剥到楼尾
            if (out === was) out = stripTail(out, op.m);
        }
    }
    return out;
}

/* 段落按「多久变一次」排，越稳越靠前：副 AI 那头的前缀缓存只认从头起一字不差的那一段，
   中间哪段变了，它后面全部重新计费。
     规则（system）→ 本卡要点 → User 指令：几乎不变
     账本历史：攒两楼再换（2.27.0），隔一楼整段跟上一发一字不差
     剧情摘要：每楼滑一格（最老的一条挤出去）
     这次额外要求：只这一发；当前楼层 → 本轮正文：每楼都新
   2.27.0 账本历史挪到剧情摘要前面：两块每楼都往后接新东西，排在前面那块一接新的，后面那块就跟着断，
   只有排在前面的吃得到缓存。账本历史是几整份账本，比四五条摘要大得多。
   2.26.4 这次额外要求垫到后面：手动挂账改一句补充再重摇，前面整段还能吃上一发的缓存。
   dry = 面板估字数的干跑，见 ipeLedgerHistoryBlock。 */
function ipeLedgerBuildUser(text, extra, atFloor, dry) {
    try { ipeLedgerReconcile(ipeFloorNo(), { silent: true }); } catch(eRec) {}   // 副 AI 只许拿活楼的账当底稿
    var st = ipeLedgerRead();
    var u = "";
    var note = ipeLedgerNoteValue().trim();
    if (note)  u += "\u3010\u672c\u5361\u8981\u70b9\u3011\n" + note + "\n\n";
    var order = String(st.order || "").trim();
    if (order) u += "\u3010User \u6307\u4ee4\u3011\n" + order + "\n\n";
    ipeLedgerLastStableLen = u.length;   // 2.32.0 到这儿为止几乎不变（原生接口在这儿打缓存点）

    var floorNo = (Number.isFinite(Number(atFloor)) && Number(atFloor) > 0) ? Number(atFloor) : ipeFloorNo();
    var his = ipeLedgerHistoryBlock(dry, floorNo);
    var curNote = ipeLedgerHistoryBase(st, floorNo).cur.trim() ? " \u00b7 \u6700\u540e\u4e00\u4efd\u662f\u5f53\u524d\u7248\u672c" : "";   // · 最后一份是当前版本
    if (his) u += "\u3010\u8d26\u672c\u5386\u53f2 \u00b7 \u65e7\u2192\u65b0" + curNote + "\u3011\n" + his + "\n\n";

    ipeLedgerReportTruncated = false;
    var rep = ipeLedgerReportBlock(floorNo);
    if (rep) u += "\u3010\u5267\u60c5\u6458\u8981 \u00b7 \u8fd1 " + Number(cfg().ledgerReportFloors || 0) + " \u697c \u00b7 \u65e7\u2192\u65b0\u3011\n" + rep + "\n\n";

    // 一次性补充：只这一发有效，不落盘，不污染常驻的 User 指令
    var ex = String(extra || "").trim();
    if (ex) u += "\u3010\u8fd9\u6b21\u989d\u5916\u8981\u6c42\u3011\n" + ex + "\n\n";

    u += "\u3010\u5f53\u524d\u697c\u5c42\u3011\u7b2c " + floorNo + " \u697c\n\n";   // 正文取自哪层就报哪层，藏末楼时不再虚报 chat.length
    u += "\u3010\u672c\u8f6e\u6b63\u6587\u3011\n" + ipeTrimSourceText(ipeLedgerStripModeTag(ipeLedgerStripImageTag(text)));
    ipeLedgerLastUserChars = u.length;
    return u;
}

// 面板灰字：不发请求，本地干跑一次拼装看有多大
function ipeLedgerEstimateChars() {
    try {
        var chat = ctx().chat || [];
        var msg = "", fl = 0;
        for (var i = chat.length - 1; i >= 0; i--) {
            var m = chat[i];
            if (m && !m.is_user && m.is_system !== true && String(m.mes || "").trim()) { msg = m.mes; fl = i + 1; break; }
        }
        var sys = ipeLedgerSystemText().length;
        var usr = ipeLedgerBuildUser(msg, "", fl, true).length;
        return sys + usr;
    } catch(e) { return 0; }
}

/* ---- API ---- */
function ipeLedgerApiItem() {
    var list = ipeGetApiProfiles();
    var id = cfg().ledgerApiProfile || "";
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
}

/* ---- 思考模型识别 ----
   o 系列 / gpt-5 系列不吃非默认 temperature，硬发 0.2 官方直连立刻 400。
   gpt-5-chat-latest 是例外：它不思考，也接受 temperature。 */
function ipeLedgerIsReasoningModel(model) {
    var m = String(model || "").trim().toLowerCase();
    if (!m) return false;
    if (/^gpt-5/.test(m) && m.indexOf("chat") >= 0) return false;
    return /^(o\d|gpt-5)/.test(m);
}

function ipeLedgerIdleMs() {
    var sec = Number(cfg().ledgerIdleTimeout);
    if (!Number.isFinite(sec) || sec <= 0) return 0;
    return Math.max(1, Math.floor(sec)) * 1000;
}

/* ---- 空闲看门狗 ----
   2.8.2 之前挂账没有任何超时：requestTimeout 默认 0 且没有界面能改，
   ipeFetchWithTimeout 拿到 0 直接返回裸 fetch。副 AI 一挂死，Busy 永远是
   true，之后每一楼自动挂账全被「上一次还没跑完」挡掉，失败计数也不走。
   现在改成看门狗：不是「总共多久」，是「连续多久一个字节都没收到」。
   思考模型想五分钟没关系，只要连接活着、字节还在流，就不判死。 */
function ipeLedgerWatchdog(controller, idleMs) {
    var timer = null, fired = false, mult = 1;
    function clear() { if (timer) { clearTimeout(timer); timer = null; } }
    function kick() {
        if (!idleMs || !controller) return;
        clear();
        timer = setTimeout(function(){
            fired = true;
            try { controller.abort(); } catch(e) {}
        }, idleMs * mult);
    }
    /* 首字节到了 = 连接证明是通的，之后的沉默大概率是模型在思考而不是中转吊死。
       阈值放宽一倍；首字节之前不放，那段才是中转最爱掐的地方。 */
    function relax() { mult = 2; }
    return { kick: kick, clear: clear, relax: relax, fired: function(){ return fired; }, currentMs: function(){ return idleMs * mult; } };
}

/* ---- SSE 逐块拼 delta ----
   四种回法都认，代码不看内容写了什么：
     1 标准流      data: {"choices":[{"delta":{"content":"…"}}]}
     2 思考流      delta.reasoning_content / delta.reasoning 只计数，不进账本
     3 中转偷懒    要了 stream:true 却整包 JSON 回来 → 回退 parseChatResponse
     4 流里夹 error 对象 → 当场抛，不等 [DONE]
   onChunk 每收到一块就喊一声（喂看门狗），onProgress 给状态行报字数。
   2.26.0 onDelta(正文新字, 思考新字)：生图提取要把思考和输出边收边显示；挂账不传，照旧只计数、不留思考原文。 */
async function ipeLedgerReadStream(res, onChunk, onProgress, onDelta) {
    var content = "", reasonChars = 0, sawData = false, buf = "", allText = "", finish = "";
    var native = null;   // 2.32.0 收到的是官方原生事件（message_start / content_block_delta…）时记：用量、谁答的、拒答详情
    function nativeUsage(u) {
        if (!u || typeof u !== "object") return;
        native.usage = native.usage || {};
        ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].forEach(function(k){ if (u[k] != null) native.usage[k] = u[k]; });
    }
    /* 原生事件一条。正文在 text_delta 里，思考摘要在 thinking_delta 里；ping、content_block_stop、message_stop 这些不用管 */
    function handleNative(j) {
        native = native || { usage: null, model: "", fallback: "", stopDetails: null };
        var piece = "", r = "";
        if (j.type === "message_start") { var m = j.message || {}; if (m.model) native.model = String(m.model); nativeUsage(m.usage); }
        else if (j.type === "content_block_start") {
            var cb = j.content_block || {};
            if (cb.type === "fallback") native.fallback = (cb.to && cb.to.model) || native.model || "另一个模型";
            else if (cb.type === "text" && typeof cb.text === "string") piece = cb.text;
            else if (cb.type === "thinking" && typeof cb.thinking === "string") r = cb.thinking;
        }
        else if (j.type === "content_block_delta") {
            var d = j.delta || {};
            if (d.type === "text_delta" && typeof d.text === "string") piece = d.text;
            else if (d.type === "thinking_delta" && typeof d.thinking === "string") r = d.thinking;
        }
        else if (j.type === "message_delta") {
            var md = j.delta || {};
            if (md.stop_reason) finish = String(md.stop_reason);
            if (md.stop_details || j.stop_details) native.stopDetails = md.stop_details || j.stop_details;
            nativeUsage(j.usage);
        }
        content += piece;
        reasonChars += r.length;
        if (typeof onDelta === "function" && (piece || r)) { try { onDelta(piece, r); } catch(eD) {} }
    }
    var lastReport = 0;
    function report(force) {
        if (typeof onProgress !== "function") return;
        var now = Date.now();
        if (!force && now - lastReport < 400) return;
        lastReport = now;
        try { onProgress(content.length, reasonChars, content); } catch(e) {}
    }
    function handleLine(line) {
        line = line.replace(/\r$/, "");
        if (!/^data:/.test(line)) return;
        var payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") return;
        var j; try { j = JSON.parse(payload); } catch(e) { return; }
        sawData = true;
        allText = ""; // 已确认 SSE，不再保留用于非流式 JSON 兜底的原始副本（含思考全文）
        if (j && j.error) {
            var em = (j.error && (j.error.message || j.error.msg)) || JSON.stringify(j.error);
            throw new Error("API 流内报错：" + String(em).slice(0, 180));
        }
        if (j && typeof j.type === "string" && !j.choices && /^(message_|content_block_|ping$)/.test(j.type)) { handleNative(j); return; }
        var ch = j && j.choices && j.choices[0];
        if (!ch) return;
        if (ch.finish_reason) finish = String(ch.finish_reason);
        var d = ch.delta || ch.message || {};
        var piece = "";
        if (typeof d.content === "string") piece = d.content;
        else if (Array.isArray(d.content)) d.content.forEach(function(p){
            if (!p) return;
            if (typeof p === "string") piece += p;
            else if (typeof p.text === "string") piece += p.text;
        });
        content += piece;
        var r = d.reasoning_content != null ? d.reasoning_content : d.reasoning;
        /* OpenRouter 新格式只给 reasoning_details（它同时也给 reasoning 字符串，那时不重复算） */
        if (typeof r !== "string" && Array.isArray(d.reasoning_details)) {
            r = d.reasoning_details.map(function(x){ return x && typeof (x.text || x.summary) === "string" ? (x.text || x.summary) : ""; }).join("");
        }
        if (typeof r === "string") reasonChars += r.length;
        if (typeof onDelta === "function" && (piece || (typeof r === "string" && r))) {
            try { onDelta(piece, typeof r === "string" ? r : ""); } catch(eD) {}   // 显示出错不能断了收流
        }
    }
    function feed(chunk) {
        if (!chunk) return;
        buf += chunk;
        if (!sawData) allText += chunk;
        var idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
            var line = buf.slice(0, idx); buf = buf.slice(idx + 1);
            handleLine(line);
        }
        report(false);
    }
    if (res.body && typeof res.body.getReader === "function" && typeof TextDecoder !== "undefined") {
        var reader = res.body.getReader();
        var dec = new TextDecoder("utf-8");
        while (true) {
            var r = await reader.read();
            if (r.done) break;
            if (typeof onChunk === "function") onChunk();
            feed(dec.decode(r.value, { stream: true }));
        }
        feed(dec.decode());
    } else {
        feed(await res.text());   // 没有可读流的环境：整包读
    }
    if (buf) handleLine(buf);
    report(true);
    if (sawData) return { text: content.trim(), finish: finish, reasonChars: reasonChars, native: native };
    // 一行 data: 都没见到 → 不是 SSE，按整包 JSON 处理
    var data;
    try { data = JSON.parse(allText); }
    catch(e) { throw new Error("返回既不是 SSE 也不是 JSON：" + allText.slice(0, 160)); }
    var nm = ipeNativeMetaOf(data);
    return { text: parseChatResponse(data), finish: ipeLedgerFinishOf(data), reasonChars: nm ? nm.thinking.length : 0, native: nm };
}

function ipeLedgerFinishOf(data) {
    try {
        if (data && data.type === "message" && data.stop_reason) return String(data.stop_reason);   // 2.32.0 官方原生格式
        var ch = data && data.choices && data.choices[0]; return ch && ch.finish_reason ? String(ch.finish_reason) : "";
    }
    catch(e) { return ""; }
}

/* 空回复不能只说「空」——空的原因决定下一步怎么调。 */
function ipeLedgerEmptyReason(finish, reasonChars) {
    var f = String(finish || "").toLowerCase();
    if (f === "length" || f === "max_tokens") {
        return "副 AI 回了个空：finish_reason=length，思考把输出额度吃光了，轮到写账本时一个 token 都不剩。"
             + "把「思考强度」调成 low；或在「输出上限」填个大数（如 16000）压过中转的默认值。";
    }
    if (f === "refusal") return "副 AI 回了个空：官方拒答了（stop_reason=refusal）。换个模型，或者改写这楼再试。";
    if (f === "content_filter") return "副 AI 回了个空：finish_reason=content_filter，被内容过滤拦下了。换个模型或改写本卡要点。";
    return "副 AI 回了个空（流式已收完，正文为零字，finish_reason=" + (finish || "无")
         + (reasonChars > 0 ? "，思考 " + reasonChars + " 字" : "") + "）";
}

async function ipeLedgerCallAPI(text, extra, atFloor, userOverride) {
    var t0 = Date.now(), it0 = ipeLedgerApiItem() || {};
    try {
        var out = await ipeLedgerCallAPICore(text, extra, atFloor, userOverride);
        ipeLogApi("挂账", it0.endpoint, it0.model, t0, "回了 " + String(typeof out === "string" ? out : (out && out.text) || "").length + " 字");
        return out;
    } catch(e) { ipeLogApi("挂账", it0.endpoint, it0.model, t0, ipeLogErr(e)); throw e; }
}
async function ipeLedgerCallAPICore(text, extra, atFloor, userOverride) {
    try { ipeCardLockSync(); } catch(eK) {}   // 2.31.0 换聊天事件漏了也按这张卡锁的挂账规则来
    var item = ipeLedgerApiItem();
    if (!item || !item.endpoint) throw new Error("请先在挂账页选一套 API 预设（地址为空）");
    if (!item.model) throw new Error("这套 API 预设没有选模型");
    if (userOverride == null) ipeLedgerModeIngest(text, atFloor);      // 先读这楼的场景标记，再拼 system；压缩账本不读楼，沿用当前模式

    var useStream = cfg().ledgerStream !== false;

    // system 只放用户预设，代码不再追加任何内容
    var body = {
        model: item.model,
        messages: [
            { role: "system", content: ipeLedgerSystemText() },
            { role: "user",   content: userOverride != null ? String(userOverride) : ipeLedgerBuildUser(text, extra, atFloor) }
        ],
        stream: useStream
    };
    var stableLen = userOverride != null ? 0 : ipeLedgerLastStableLen;   // 2.32.0 原生接口：user 开头不变的那段有多长（打缓存点用）
    if (!ipeLedgerIsReasoningModel(item.model) && ipeApiTempOk(item.endpoint, item.model)) body.temperature = 0.2;
    ipeApiEffortApply(body, item.endpoint, item.model, cfg().ledgerReasoningEffort);   // 2.28.11 官方发 output_config.effort，中转发 reasoning_effort
    var maxT = Math.floor(Number(cfg().ledgerMaxTokens) || 0);
    if (maxT > 0) {
        if (ipeLedgerIsReasoningModel(item.model)) body.max_completion_tokens = maxT;
        else body.max_tokens = maxT;
    }

    /* 副 AI 有时候半天不回，或者这套预设本来就不通——得能自己掐掉。
       ⏹ 按钮走 ipeLedgerAbort；看门狗也走它，但用 fired() 区分「人掐的」和「空闲判死」。 */
    ipeLedgerAbort = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var idleMs = ipeLedgerIdleMs();
    var dog = ipeLedgerWatchdog(ipeLedgerAbort, idleMs);
    var startedAt = Date.now();
    /* 2.27.3 思考和写账本分开报：思考放在 reasoning 字段里的、或者被中转用 <think>…</think> 包着混在正文开头发来的，
       都算「正在思考，已想 N 字」；思考收尾、开始写正文，才换成「正在写账本，已收 N 字」，字数只算正文。 */
    function progress(chars, reasonChars, text) {
        var sec = Math.round((Date.now() - startedAt) / 1000);
        var sp = ipeSplitThink(text == null ? "" : text);
        var thinkN = (Number(reasonChars) || 0) + sp.think.length;
        var outN = text == null ? chars : sp.out.trim().length;
        var t = outN >= 4
            ? "挂账中…副 AI 正在写账本，已收 " + outN + " 字"
            : (thinkN > 0
                ? "挂账中…副 AI 正在思考，已想 " + thinkN + " 字"
                : (outN > 0 ? "挂账中…副 AI 已开口（" + outN + " 字），后面在思考，连接是通的" : "挂账中…等副 AI 开口"));
        ipeLedgerStatus(t + "，" + sec + " 秒（先别发下一条，贴耳还是上一份）", "#c9a227");
    }

    try {
        dog.kick();
        var res = await ipeApiChatFetch(item.endpoint, item.key, body, { signal: ipeLedgerAbort ? ipeLedgerAbort.signal : undefined, stableLen: stableLen });
        dog.kick();
        if (!res.ok) {
            var errRaw = await res.text();
            throw new Error("API " + res.status + "：" + ipeApiErrBody(res.status, errRaw, 180));
        }
        var out, finish = "", reasonChars = 0, nativeMeta = null;
        if (useStream) {
            var got = await ipeLedgerReadStream(res, function(){ dog.relax(); dog.kick(); }, progress);
            out = got.text; finish = got.finish; reasonChars = got.reasonChars; nativeMeta = got.native || null;
        } else {
            var raw = await res.text();
            var data;
            try { data = JSON.parse(raw); } catch(e) { throw new Error("返回不是 JSON：" + raw.slice(0, 160)); }
            out = parseChatResponse(data);
            finish = ipeLedgerFinishOf(data);
            nativeMeta = ipeNativeMetaOf(data);
            if (nativeMeta) reasonChars = nativeMeta.thinking.length;
        }
        ipeNativeAfter("挂账", nativeMeta, finish);   // 2.32.0 原生回复：记用量；官方拒答就在这儿抛（半截账本不能落）
        // 2.27.3 开头的 <think>…</think> 是思考不是账本：剥掉再交出去，免得副 AI 没写包裹时整段思考被当成账本落下
        var spOut = ipeSplitThink(out);
        if (spOut.think || spOut.open) { reasonChars += spOut.think.length; out = spOut.out.trim(); }
        if (!out) throw new Error(ipeLedgerEmptyReason(finish, reasonChars));
        return out;
    } catch(e) {
        if (dog.fired()) {
            throw new Error("挂账超时：连续 " + Math.round(dog.currentMs() / 1000) + " 秒没收到副 AI 任何字节，已主动断开。"
                + (useStream ? "连接大概率在中转那头卡死了，换套 API 预设试试。" : "思考模型请把「流式接收」打开。"));
        }
        throw e;
    } finally {
        dog.clear();
    }
}

/* ---- 降级阶梯：笨 AI 记不住包裹也照样能收 ----
   照 Fable 在 adrCdSanitizePickResponse 里的路子——先机械剥壳，再逐级放宽。
   四级都不带语义判断，代码永远不看内容写了什么。
     1 完整一对   <ledger>…</ledger>
     2 只有开标签  取它后面全部
     3 只有闭标签  取它前面全部
     4 一个都没有  整段兜底（配合缩水保护 + 状态栏明示）
   标签匹配大小写不敏感、容忍空格，`< / LEDGER >` 也认。            */
var IPE_LEDGER_MIN_LEN  = 30;   // 兜底且账本原本为空时的长度地板，挡住"我不能协助"这类短回复

function ipeLedgerExtract(txt) {
    var s0 = String(txt || "");
    if (!s0.trim()) return null;

    // 机械剥壳：markdown 围栏
    var s1 = s0.replace(/^\s*```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "").trim();

    var reO = ipeLedgerTagRe(ipeLedgerTagOpen());
    var reC = ipeLedgerTagRe(ipeLedgerTagClose());
    var mo = reO ? s1.match(reO) : null;
    var mc = reC ? s1.match(reC) : null;

    if (mo && mc && mc.index > mo.index) {
        return { text: s1.slice(mo.index + mo[0].length, mc.index).trim(), level: 1 };
    }
    if (mo && !mc) {
        return { text: s1.slice(mo.index + mo[0].length).trim(), level: 2 };
    }
    if (!mo && mc) {
        return { text: s1.slice(0, mc.index).trim(), level: 3 };
    }
    return { text: s1.trim(), level: 4 };
}

var IPE_LEDGER_LEVEL_NOTE = {
    1: "",
    2: "（副 AI 漏了闭标签，已按开标签之后整段收下）",
    3: "（副 AI 漏了开标签，已按闭标签之前整段收下）",
    4: "（副 AI 没写包裹，已按整段兜底收下）"
};

/* ---- 保底：任一命中则保留旧版 + 报警 ---- */
/* ============================================================
   手动挂账 = 预览制
   人就站在旁边，人就是校验器。副 AI 说什么原样给你看，
   写得好点采用，写得烂点重 roll——跟 roll 正文一模一样。
   标签、阶梯、缩水拦截、哨兵那套机器合同只服务自动模式。
   ============================================================ */
/* 只在主动打开时创建，关闭就释放。弹层内容一律按纯文本写入。 */
function ipeStudioEl(parent, tag, text, cls) {
    var el = parent.ownerDocument.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    parent.appendChild(el);
    return el;
}
function ipeStudioButton(parent, text, action) {
    var el = ipeStudioEl(parent, "button", text);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
}
function ipeStudioOpen(title) {
    var d = ipeRootDocument(), old = d.getElementById("ipe-studio");
    if (old) old.remove();
    var root = ipeStudioEl(ipeOverlayHost(d), "dialog");
    root.id = "ipe-studio";
    root.setAttribute("aria-label", title);
    var head = ipeStudioEl(root,"div",null,"ipe-studio-bar");
    ipeStudioEl(head,"strong",title);
    ipeStudioButton(head,"关闭",function(){ root.remove(); });
    root.addEventListener("close",function(){ root.remove(); });
    var body = ipeStudioEl(root,"div",null,"ipe-studio-body");
    if (root.showModal) root.showModal(); else root.setAttribute("open","");
    return body;
}

/* 账本没有固定格式。先按行抵消相同项（重复项按次数算），再配对有相同小标题的条目。
   不猜语义，也不做逐字最长公共子序列。只在点对照时扫这两份文本。 */
function ipeLedgerChanges(before, after) {
    function lines(text) { return String(text).split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean); }
    function key(line) {
        var m = line.match(/^(【[^】]{1,48}】|[^：:]{1,48}[：:])/);
        return m && m[1].replace(/[:：\s]/g,"");
    }
    function put(map,k,i) {
        if (!map.has(k)) map.set(k,{ items:[], pos:0 });
        map.get(k).items.push(i);
    }
    function take(map,k) {
        var bucket = map.get(k);
        return bucket && bucket.items[bucket.pos++];
    }
    var a = lines(before), b = lines(after), exact = new Map(), titles = new Map();
    var removed = [], flags = [], others = [], counts = { edit:0, del:0, add:0 };
    b.forEach(function(line,i){ put(exact,line,i); });
    a.forEach(function(line){
        var i = take(exact,line);
        if (i == null) removed.push(line); else b[i] = null;
    });
    b.forEach(function(line,i){ var k = line && key(line); if (k) put(titles,k,i); });
    function add(kind, old, next) {
        counts[kind]++;
        var focus = /约定|承诺|答应|未结|未完|伏笔|知情|不知|知道|秘密|隐瞒|关系|转折|欠下|不能忘|伤势|约好/.test(old);
        (focus ? flags : others).push({kind:kind, before:old, after:next, focus:focus});
    }
    removed.forEach(function(line){
        var i = take(titles,key(line));
        if (i == null) add("del",line,"");
        else { add("edit",line,b[i]); b[i] = null; }
    });
    b.forEach(function(line){ if (line) add("add","",line); });
    return { rows: flags.concat(others), counts: counts, focus: flags.length };
}
function ipeShowChanges(prefix) {
    var base = ipeLedgerCompressBase, ta = q("#" + prefix + "-ledger-preview");
    if (!ta || ipeLedgerPreviewKind !== "compress" || !base || base.chat !== ipeChatKey()
        || String(ipeLedgerRead().current || "") !== base.text) {
        ipeLedgerStatus("原账本已变化，请重新压缩再对照。", "#c9a227"); return;
    }
    var body = ipeStudioOpen("压缩前后对照");
    var delta = ipeLedgerChanges(base.text,ta.value), c = delta.counts;
    ipeStudioEl(body,"strong","原文未匹配 " + c.del + " 行 · 改写 " + c.edit + " 行 · 新增 " + c.add + " 行");
    ipeStudioEl(body,"p","同标题按顺序对照。合并、改写也可能显示为未匹配。约定、知情、伏笔等关键词命中的旧条目排在前面，采用前请核对。");
    var page = ipeStudioEl(body,"div"), bar = ipeStudioEl(body,"div",null,"ipe-studio-bar"), start = 0;
    var back = ipeStudioButton(bar,"上一页",function(){ start -= 12; render(); });
    var label = ipeStudioEl(bar,"span");
    var more = ipeStudioButton(bar,"下一页",function(){ start += 12; render(); });
    function render() {
        page.textContent = ""; body.scrollTop = 0;
        delta.rows.slice(start,start+12).forEach(function(row) {
            var block = ipeStudioEl(page,"article");
            var title = {del:"原文未匹配",edit:"同标题改写",add:"新增"}[row.kind];
            ipeStudioEl(block,"strong",row.focus ? "★ 请留意 · " + title : title);
            if (row.before) ipeStudioEl(block,"p","− " + row.before,"ipe-studio-before");
            if (row.after) ipeStudioEl(block,"p","＋ " + row.after,"ipe-studio-after");
        });
        if (!delta.rows.length) ipeStudioEl(page,"p","逐行核对后没有文字变化。");
        bar.hidden = delta.rows.length <= 12;
        back.disabled = start === 0;
        more.disabled = start + 12 >= delta.rows.length;
        label.textContent = (1 + start / 12) + " / " + Math.ceil(delta.rows.length / 12);
    }
    render();
}

function ipeLedgerShowPreview(text, bare) {
    ["ipe","iped"].forEach(function(p){
        var b = q("#" + p + "-ledger-diff");
        if (b) b.hidden = ipeLedgerPreviewKind !== "compress";
    });
    ["ipe-ledger-preview-box","iped-ledger-preview-box"].forEach(function(id){
        var el = q("#" + id); if (el) el.style.display = "";
    });
    ["ipe-ledger-preview","iped-ledger-preview"].forEach(function(id){
        var el = q("#" + id); if (el) el.value = String(text || "");
    });
    ["ipe-ledger-preview-tip","iped-ledger-preview-tip"].forEach(function(id){
        var el = q("#" + id); if (el) el.textContent = bare
            ? "副 AI 没写包裹，这是它的原话。可以直接改，改完点采用；也可以回上面「额外说一句」补一句再重 roll。"
            : "可以直接在上面改，改完点采用；不满意就回上面「额外说一句」补一句，再点重 roll。";
    });
}
function ipeLedgerHidePreview() {
    ["ipe-ledger-preview-box","iped-ledger-preview-box"].forEach(function(id){
        var el = q("#" + id); if (el) el.style.display = "none";
    });
}
var ipeLedgerPreviewKind = "";        // "" = 普通手动挂账；"compress" = 压缩结果，采用时走 ipeLedgerCommitCompressed
function ipeLedgerAdoptPreview(which) {
    var el = q("#" + (which === "drawer" ? "iped-ledger-preview" : "ipe-ledger-preview"));
    var t = el ? String(el.value || "").trim() : "";
    if (!t) { ipeLedgerStatus("预览是空的，没什么可采用", "#c9a227"); return; }
    if (ipeLedgerPreviewKind === "compress") {
        var base = ipeLedgerCompressBase;
        if (!base || base.chat !== ipeChatKey() || String(ipeLedgerRead().current || "") !== base.text) {
            // 2.27.1 压缩期间账本变了（新挂了一楼、删楼 / 重 roll 撕回去、手改过）：这份是按旧账压的，采用就把旧账盖回来
            ipeLedgerStatus("压缩以后账本变过了（新挂了一楼、删楼或重 roll 撕回去、手改过），这份压缩结果是按旧账压的，作废没采用；要压请再点一次「压缩一版」", "#c9a227");
            return;
        }
        ipeLedgerPreviewKind = "";
        ipeLedgerCompressBase = null;
        ipeLedgerCommitCompressed(t);
        ipeLedgerHidePreview();
        return;
    }
    var f = ipeLedgerPreviewFloor || 0;   // 预览那份正文取自哪层，就盖哪层
    var driftV = ipeLedgerPreviewInput ? ipeLedgerInputDrift(ipeLedgerPreviewInput) : "";
    if (driftV) {   // 2.27.1 预览出来以后那楼删了 / roll 了 / 改了：采用就是把不存在的剧情记进账本
        ipeLedgerStatus("这份预览是按第 " + f + " 楼原来的正文记的，那楼" + IPE_LEDGER_DRIFT_WORD[driftV] + "，没采用；要按现在的正文重记请点「重新挂账」", "#c9a227");
        return;
    }
    ipeLedgerCommit(t, f);
    if (ipeLedgerPreviewInput) ipeLedgerSrcMark(ipeLedgerPreviewInput);
    ipeLedgerModeAfterRun(ipeLedgerPreviewMode);
    ipeLedgerHidePreview();
    ipeLedgerClearExtra();
    ipeLedgerSync();
    ipeLedgerStatus("已采用 \u2713 第 " + (f || ipeFloorNo()) + " 楼（旧版已进历史，可回滚）"
        + (ipeLedgerPreviewInput && ipeLedgerPreviewInput.edited ? "｜预览出来以后这楼改过，账是按改前的正文记的" : ""), "#6ec577");
}

function ipeLedgerExtraOnce() {
    var a = q("#ipe-ledger-extra"), b = q("#iped-ledger-extra");
    var v = (a && a.value) || (b && b.value) || "";
    return String(v).trim();
}
function ipeLedgerClearExtra() {
    ["ipe-ledger-extra","iped-ledger-extra"].forEach(function(id){
        var el = q("#" + id); if (el) el.value = "";
    });
}

/* ============================================================
   🗜 压缩账本（2.19.0）：账本只增不减，跑到几百楼贴耳几千字。让副 AI 把现任账本重写短一版：
   合并已了结的支线、精简语言，硬设定与未结项一字不丢。不自动压，只在超过阈值时提醒；
   压完先进预览，人看过点采用才落账；旧版打「压缩前」标记进历史可回滚，且不再喂给副 AI。
   ============================================================ */
var IPE_LEDGER_COMPRESS_DEFAULT = [
"【任务：压缩账本】",
"上面是现任账本。把它重写成更短的一版，交给你自己下一轮继续用。",
"铁律：",
"1. 格式照旧：分段、标题、条目写法全按你的挂账规则，不改结构，不换名字。",
"2. 只删不添：不新增任何事实、判断、推测。账本里没有的，压缩后也不能有。",
"3. 硬设定与未结项一字不丢：人物固定设定、伤病与恢复周期、承诺、欠债、约定、待回应项、楼层标记，原样保留。",
"4. 已了结的事合并：起因、过程、结果收成一句，只留对后续有影响的结果。纯过程描写、重复表述、已被后续事实覆盖的旧状态删掉。",
"5. 命令段照旧只写对下一轮有约束力的内容，不因压缩而变。",
"6. 目标长度不超过原来的 60%。删无可删时宁可长一点，也不许丢事实。"
].join("\n");
function ipeLedgerCompressPrompt() {
    var custom = String(cfg().ledgerCompressPrompt || "").trim();
    return custom || IPE_LEDGER_COMPRESS_DEFAULT;
}
function ipeLedgerCompressWarnChars() {
    var n = Number(cfg().ledgerCompressWarnChars);
    return (Number.isFinite(n) && n >= 0) ? n : 3000;
}
function ipeLedgerBuildCompressUser(cur, extra) {
    var u = "";
    var note = ipeLedgerNoteValue().trim();
    if (note) u += "\u3010\u672c\u5361\u8981\u70b9\u3011\n" + note + "\n\n";
    u += "\u3010\u73b0\u4efb\u8d26\u672c\uff08" + cur.length + " \u5b57\uff09\u3011\n" + cur + "\n\n";
    u += ipeLedgerCompressPrompt() + "\n";
    /* 2.27.0 「额外说一句」压缩也认：压不下去时提示叫人在这里点名哪段该合并再重 roll，以前请求里根本没带这一句。
       排在压缩指令后面，改一句再重摇，前面的现任账本和指令还吃得上缓存。 */
    var ex = String(extra || "").trim();
    if (ex) u += "\n\u3010\u8fd9\u6b21\u989d\u5916\u8981\u6c42\u3011\n" + ex + "\n\n";
    u += "输出仍完整包在 " + ipeLedgerTagOpen() + " 和 " + ipeLedgerTagClose() + " 之间，标签外不写任何东西。";
    return u;
}
function ipeLedgerCommitCompressed(text) {
    var st = ipeLedgerRead();
    var old = String(st.current || "");
    if (old.trim()) st.versions.unshift({ floor: st.lastFloor, ts: Date.now(), text: old, tag: "压缩前" });
    st.current = String(text || "");
    ipeLedgerSave(st);
    ipeLedgerClearExtra();
    ipeLedgerSync();
    var pct = old.length ? Math.round(String(text || "").length / old.length * 100) : 0;
    ipeLedgerStatus("已压缩 \u2713 " + old.length + " 字 → " + String(text || "").length + " 字（" + pct + "%），压缩前那版已进历史（标「压缩前」），换回去随时可以。", "#6ec577");
    try { console.log("[IPE] 账本压缩", { from: old.length, to: String(text || "").length }); } catch(e) {}
}
async function ipeLedgerCompress() {
    if (ipeLedgerBusy) { ipeLedgerStatus("上一次还在跑，等它一下", "#c9a227"); return; }
    var cur = String(ipeLedgerRead().current || "");
    if (!cur.trim()) { ipeLedgerStatus("账本是空的，没什么可压", "#c9a227"); return; }
    ipeLedgerHidePreview();
    ipeLedgerPreviewKind = "compress";
    var source = ipeLedgerCompressBase = { chat: ipeChatKey(), text: cur };
    ipeLedgerSetBusy(true);
    var ex = ipeLedgerExtraOnce();
    ipeLedgerStatus("正在压缩账本（" + cur.length + " 字）…副 AI 在合并支线、精简语言" + (ex ? "（带上了你补的那句）" : ""), "#c9a227");
    try {
        var out = await ipeLedgerCallAPI("", "", ipeLedgerRead().lastFloor, ipeLedgerBuildCompressUser(cur, ex));
        if (source !== ipeLedgerCompressBase || source.chat !== ipeChatKey()) return;
        var got = ipeLedgerExtract(out);
        var body = (got && got.text) ? got.text : String(out || "").trim();
        if (!body) { ipeLedgerPreviewKind = ""; ipeLedgerStatus("副 AI 回了个空，账本没动", "#d4726a"); return; }
        var pct = Math.round(body.length / cur.length * 100);
        ipeLedgerShowPreview(body, !got || got.level === 4);
        var tip = "压缩结果：" + cur.length + " 字 → " + body.length + " 字（" + pct + "%）。看一眼硬设定和未结项还在不在，点采用才落账，压缩前那版会进历史可回滚。";
        if (pct < 30) tip = "⚠️ 只剩原来的 " + pct + "%，删得太狠了，很可能丢了事实。仔细核对，或者不采用、重 roll 一次。" + tip;
        else if (pct >= 95) tip = "几乎没压下去（" + pct + "%），副 AI 觉得没什么可删。可以在「额外说一句」里点名哪段该合并，再重 roll。" + tip;
        ["ipe-ledger-preview-tip","iped-ledger-preview-tip"].forEach(function(id){ var el = q("#" + id); if (el) el.textContent = tip; });
        ipeLedgerStatus("压缩结果回来了（" + pct + "%），看一眼再采用", pct < 30 ? "#c9a227" : "#6ec577");
    } catch(e) {
        ipeLedgerPreviewKind = "";
        if (ipeLedgerIsAbort(e)) ipeLedgerStatus("已中断压缩。账本没动。", "#c9a227");
        else ipeLedgerStatus("压缩失败：" + ((e && e.message) ? e.message : String(e)) + "｜账本没动", "#d4726a");
    } finally {
        ipeLedgerSetBusy(false);
    }
}

async function ipeLedgerRunManual() {
    if (ipeLedgerBusy) { ipeLedgerStatus("上一次还在跑，等它一下", "#c9a227"); return; }
    ipeLedgerPreviewKind = "";
    var msg = null, msgFloor = 0;
    try {
        var chat = ctx().chat;
        for (var i = chat.length - 1; i >= 0; i--) {
            var m = chat[i];
            if (m && !m.is_user && m.is_system !== true && String(m.mes || "").trim()) { msg = m; msgFloor = i + 1; break; }
        }
    } catch(e) {}
    if (!msg) { ipeLedgerStatus("没找到可读的正文", "#d4726a"); return; }
    ipeLedgerPreviewFloor = msgFloor;
    ipeLedgerPreviewInput = ipeLedgerInput(msg, msgFloor);

    ipeLedgerSetBusy(true);
    ipeLedgerStatus("正在挂账…（这会儿先别发下一条，贴耳还是上一份）", "#c9a227");
    try {
        var ex  = ipeLedgerExtraOnce();
        var out = await ipeLedgerCallAPI(msg.mes, ex, msgFloor);
        ipeLedgerPreviewMode = ipeLedgerLastMode;
        var got = ipeLedgerExtract(out);          // 有标签顺手剥，没标签原样给
        var body = (got && got.text) ? got.text : String(out || "");
        ipeLedgerShowPreview(body, !got || got.level === 4);
        ipeLedgerStatus(ex ? "按你补的那句重跑了一次，看一眼" : "副 AI 回来了，看一眼再决定", "#6ec577");
    } catch(e) {
        if (ipeLedgerIsAbort(e)) {
            ipeLedgerStatus("已中断挂账。账本没动，还是上一份。", "#c9a227");
        } else {
            var d = (e && e.message) ? e.message : String(e);
            ipeLedgerFailStreak++;
            ipeLedgerStatus("挂账失败：" + d, "#d4726a");
            ipeLedgerFailNotice(d);
        }
    } finally {
        ipeLedgerSetBusy(false);
    }
}

var ipeLedgerBusy = false;
var ipeLedgerFailStreak = 0;
var ipeLedgerAbort = null;            // 当前挂账请求的中断句柄
var ipeLedgerAbortedByUser = false;   // 区分「人掐的」和「超时自己断的」

function ipeLedgerStop() {
    if (!ipeLedgerAbort) { ipeLedgerStatus("现在没有在跑的挂账", "#c9a227"); return false; }
    ipeLedgerAbortedByUser = true;
    try { ipeLedgerAbort.abort(); } catch(e) {}
    ipeLedgerAbort = null;
    return true;
}

function ipeLedgerIsAbort(e) {
    if (ipeLedgerAbortedByUser) return true;
    return !!e && (e.name === "AbortError" || /abort/i.test(String((e && e.message) || "")));
}

/* 插件自己把自动挂账关掉：记下原因、面板里留提示、弹一张带「重新打开」按钮的常驻卡。
   以前只在状态行说一句，人根本发现不了，之后几十楼都没记账。 */
function ipeLedgerAutoOff(reason) {
    save("ledgerAutoRun", false);
    save("ledgerAutoOffReason", String(reason || "fail"));
    try { ipeLedgerRefreshBotEditors(); } catch(e) {}
    var why = reason === "shrink"
        ? "上一轮副 AI 交回来的账本比旧版短太多，像是事故，已经拦下没落账。"
        : "已经连续两次挂账失败，多半是 API 或模型的问题，再撞下去只会烧额度。";
    try {
        ipeNotice({
            kind: "error", sticky: true,
            title: "自动挂账已被插件关闭",
            body: why + "\n\n之后每一楼都不会自动记账。处理好后点下面按钮重开。",
            actions: [{ label: "重新打开自动挂账", onClick: function(){
                save("ledgerAutoRun", true); save("ledgerAutoOffReason", "");
                ipeLedgerFailStreak = 0;
                try { ipeLedgerRefreshBotEditors(); } catch(e) {}
                ipeLedgerStatus("自动挂账已重新打开（每来一楼跑一次）", "#6ec577");
            } }]
        });
    } catch(e) {}
}

/* 状态行在面板里，面板关着就等于没说。失败必须弹到面板外面来。 */
function ipeLedgerFailNotice(detail) {
    var d0 = String(detail || "");
    if (d0.length > 160) d0 = d0.slice(0, 160) + "…（完整错误见挂账页状态行）";
    var body = "挂账失败：" + d0;
    if (ipeLedgerFailStreak >= 2) {
        body += "\n已经连续失败 " + ipeLedgerFailStreak + " 次——多半不是这一楼的问题，"
             +  "换一套 API 预设或换个模型再试。";
    }
    body += "\n\n这一楼没挂上，贴耳还是上一份。先别发下一条，去点「重新挂账」补上。";
    try { ipeShowApiFailurePopup(body, false, { sticky: true, title: "挂账失败 · 账本还是上一份" }); } catch(e) {}
}
var ipeLedgerStaleWarned = false;

/* 副 AI 在跑的这几秒，贴耳里还是上一份账本。
   这一发要是现在发出去，Gemini 读到的就落后一楼。
   拦不住，但必须让人看得见——所以球转起来、状态行说话、真发了还再喊一次。 */
function ipeLedgerSetBusy(on) {
    ipeLedgerBusy = !!on;
    if (on) { ipeLedgerStaleWarned = false; ipeLedgerAbortedByUser = false; }
    else { ipeLedgerAbort = null; }
    try {
        ["ipe-ledger-stop","iped-ledger-stop"].forEach(function(id){
            var el = q("#" + id);
            if (el) el.style.display = on ? "" : "none";
        });
    } catch(e) {}
    try {
        var ball = q("#ipe-chat-quick-entry");
        if (ball) {
            if (on) ball.classList.add("ipe-ledger-busy");
            else ball.classList.remove("ipe-ledger-busy");
        }
    } catch(e) {}
}
var ipeLedgerPending = null;      // 缩水拦截暂存，点「强制采用」才落盘
var ipeLedgerPreviewFloor = 0;    // 预览那份正文取自哪一层，采用时照这个盖戳
var ipeLedgerPendingMode = "normal"; // 被保护闸拦下的结果实际用了哪套规则
var ipeLedgerPendingInput = null;     // 2.27.1 被拦下的那份是按哪楼哪条正文记的；强制采用前对一眼
var ipeLedgerPreviewInput = null;     // 2.27.1 手动预览是按哪楼哪条正文记的；采用前对一眼
var ipeLedgerCompressBase = null;     // 2.27.1 压缩时的现任账本原文；采用前账本变了就作废
var ipeLedgerPreviewMode = "normal"; // 手动预览实际用了哪套规则；采用后才消费一次性模式

function ipeLedgerShowForce(on) {
    ["ipe-ledger-force","iped-ledger-force"].forEach(function(id){
        var el = q("#" + id);
        if (el) el.style.display = on ? "" : "none";
    });
}

var ipeLedgerActiveInput = null;
var ipeLedgerLastAutoInput = null;
var ipeLedgerChatEpoch = 0;
function ipeLedgerInput(msg, floor) {
    return { chat: ipeChatKey(), root: ipeMetaRoot(), epoch: ipeLedgerChatEpoch,
        msg: msg, floor: floor, swipe: msg.swipe_id,
        text: String(msg.mes || "") };
}
function ipeLedgerSameInput(a, b) {
    return !!a && !!b && a.chat === b.chat && a.root === b.root && a.epoch === b.epoch
        && a.msg === b.msg && a.floor === b.floor && a.swipe === b.swipe && a.text === b.text;
}
function ipeLedgerInputChatCurrent(input) {
    return input.chat === ipeChatKey() && input.root === ipeMetaRoot() && input.epoch === ipeLedgerChatEpoch;
}
/* 2.27.1 落账前再看一眼那楼还是不是那楼。请求在路上的几十秒里，那楼可能被删了（楼号还可能被新发的一楼占上）、
   左右滑到了别的 swipe、或者被改过——回来的这份账记的是已经不存在的剧情，落下去就是幽灵账：
   当场贴进主 AI 的耳朵，下一楼还拿它当底稿接着往下记。
   2.27.4 不再逐字比正文：生图在挂账途中往楼尾贴 <draw> 时会顺手去掉正文末尾的空行，画风模板不是标签包着的还剥不干净，
   逐字比就把这当成改过，账作废再挂一遍——每楼挂两次。
   2.27.5 改楼也不算作废（ripple 定的：改楼不自动重挂，那份账照常落下，状态行提醒，见 ipeLedgerOnEdited）；只认换 swipe、删楼。
   返回 ""（还是那楼）/ "gone"（那楼没了、藏了、楼号被 user 楼占上，或者换了聊天）/ "changed"（楼还在，换了一条 swipe）。 */
function ipeLedgerInputDrift(input) {
    if (!input || !ipeLedgerInputChatCurrent(input)) return "gone";
    var m = null;
    try { m = (ctx().chat || [])[input.floor - 1]; } catch(e) {}
    if (!m || m.is_user || m.is_system === true) return "gone";
    if (m === input.msg) return m.swipe_id !== input.swipe ? "changed" : "";
    // 别的插件把这条消息整个换了个对象：只能比正文，剥掉楼尾生图段、去掉首尾空白，一样就还算同一楼
    var same = false;
    try { same = ipeLedgerStripImageTag(String(m.mes || "")).trim() === ipeLedgerStripImageTag(String(input.text || "")).trim(); } catch(e2) {}
    return same ? "" : "changed";
}
/* 2.27.4 酒馆发了改楼事件：在路上的挂账、手动预览、被拦下等强制采用的那份，按的要是这楼，都记一笔「改过」。
   2.27.5 起这一笔只用来提醒（落账、采用时状态行说一句「账是按改前的正文记的」），不再让那份账作废 */
function ipeLedgerMarkEdited(i) {
    [ipeLedgerActiveInput, ipeLedgerPreviewInput, ipeLedgerPendingInput].forEach(function(x){
        if (x && x.floor - 1 === i) x.edited = true;
    });
}
/* 2.27.4 插件自己改了楼里的正文（生图注入、换画风重注入）：不算剧情变了。
   记着的几份「这一发按的是哪段正文」跟着换成改后的样子，同一楼的重复通知照旧认得出来，不会再挂一遍 */
function ipeLedgerOwnEdit(msg) {
    [ipeLedgerActiveInput, ipeLedgerLastAutoInput, ipeLedgerPreviewInput, ipeLedgerPendingInput].forEach(function(x){
        if (x && x.msg === msg && x.swipe === msg.swipe_id) x.text = String(msg.mes || "");
    });
}
var IPE_LEDGER_DRIFT_WORD = { gone: "已经删了", changed: "换了一条 swipe" };
var ipeLedgerDropped = "";            // 这一发挂完却作废了（那楼删了 / 换了），发送前等挂账的拦截器据此报状态
function ipeLedgerDropStale(input, drift) {
    ipeLedgerDropped = "第 " + input.floor + " 楼" + IPE_LEDGER_DRIFT_WORD[drift];
    try { ipeLedgerModeRewind(input.floor - 1); } catch(eM) {}   // 这一发开头按旧正文读过的场景标记也不算数
    ipeLedgerStatus("第 " + input.floor + " 楼在挂账的时候" + IPE_LEDGER_DRIFT_WORD[drift] + "，这份账记的是已经不存在的剧情，作废没落账，账本还是上一份", "#c9a227");
    try { console.log("[IPE] 挂账作废", { floor: input.floor, drift: drift }); } catch(eL) {}
}
/* 2.27.1 给最新一楼补挂：那楼滑到了别的 swipe（没重新生成），或者挂账路上被改过，账要按现在显示的这条重记。
   只在自动挂账开着、这会儿没在挂账时动手；后面还有 AI 楼的不动（更早的楼改了照 2.17.0 的规矩不动账）；
   那楼正被酒馆重新生成（新 swipe 还在出字）也不碰，等收到新楼照常挂。 */
function ipeLedgerRerunLatest(idx) {
    if (cfg().ledgerAutoRun !== true || ipeLedgerBusy) return false;
    var chat = [];
    try { chat = ctx().chat || []; } catch(e) { return false; }
    var m = chat[idx];
    if (!m || m.is_user || m.is_system === true || !String(m.mes || "").trim()) return false;
    for (var j = chat.length - 1; j > idx; j--) {
        var n = chat[j];
        if (n && !n.is_user && n.is_system !== true && String(n.mes || "").trim()) return false;
    }
    if (idx === chat.length - 1 && ipeGenRunning()) return false;
    ipeLedgerRun(idx, true);
    return true;
}
var ipeLedgerQueued = false;          // 2.18.0 补挂队列：跑着的时候又来了一楼，跑完自动补最新一楼
/* 可重试：5xx / 429 / 408 / 网络错 / 中转回了非 JSON。看门狗超时不重试——默认 300 秒一次，再等一轮太久，按老规矩计失败。 */
var IPE_LEDGER_RETRYABLE_RE = /^API (5\d\d|429|408)|Failed to fetch|NetworkError|Load failed|network|ECONN|socket|返回不是 JSON/i;
function ipeLedgerRetryable(e) {
    if (!e || ipeLedgerIsAbort(e) || e.ipeRefusal) return false;   // 2.32.0 官方拒答不重试
    return IPE_LEDGER_RETRYABLE_RE.test(String(e.message || e));
}
async function ipeLedgerRun(targetIdx, silent, retryAttempt) {
    retryAttempt = Number(retryAttempt || 0);
    var msg = null, msgFloor = 0, rerunIdx = -1;
    try {
        var chat = ctx().chat;
        if (typeof targetIdx === "number" && chat[targetIdx]) { msg = chat[targetIdx]; msgFloor = targetIdx + 1; }
        else for (var i = chat.length - 1; i >= 0; i--) {
            var m = chat[i];
            // 跳过 user 楼与藏楼/系统楼：刚藏完末楼不该给隐形消息挂账
            // 2.27.6 自动挂账认最新那条 AI 楼，空回了也不往回找——不然会给上一楼再记一遍
            if (m && !m.is_user && m.is_system !== true && (silent || String(m.mes || "").trim())) { msg = m; msgFloor = i + 1; break; }
        }
    } catch(e) {}
    if (!msg) { ipeLedgerStatus("没找到可读的正文", "#d4726a"); return; }
    // 2.28.13 开场白开关：开新聊天时开场白也是一条 AI 楼，关着就不自动挂（还什么都没发生，记的只能是卡的开头；手动「重新挂账」照样能挂）
    if (silent && cfg().ledgerAutoGreeting === false && ipeIsGreetingFloor(msgFloor - 1)) {
        ipeLedgerStatus("第 " + msgFloor + " 楼是开场白，「开场白也自动挂账」关着，这楼不自动挂；要挂点「重新挂账」", "#c9a227");
        return;
    }
    var unfinished = silent ? ipeFloorUnfinished(msg, msgFloor - 1) : "";   // 2.27.6 手动「重新挂账」不拦，你点了就跑
    if (unfinished) {
        ipeLedgerStatus("第 " + msgFloor + " 楼" + unfinished + "，自动挂账先不跑；重 roll 或点「继续」写完，收到新楼会照常挂。这楼其实写完了的话，点「重新挂账」手动挂", "#c9a227");
        try { console.log("[IPE] 挂账跳过没写完的楼", { floor: msgFloor, why: unfinished }); } catch(eL) {}
        return;
    }

    var input = ipeLedgerInput(msg, msgFloor);
    if (silent && (ipeLedgerSameInput(input, ipeLedgerActiveInput)
        || ipeLedgerSameInput(input, ipeLedgerLastAutoInput))) { ipeLog("挂账", "第 " + msgFloor + " 楼这条正文已经挂过 / 正在挂，不重复挂"); return; }
    if (ipeLedgerBusy) {
        if (silent) { ipeLedgerQueued = true; ipeLedgerStatus("挂账还在跑，这楼记下了，跑完自动补挂最新一楼", "#c9a227"); }
        else ipeLedgerStatus("上一次挂账还没跑完", "#c9a227");
        return;
    }
    ipeLedgerActiveInput = input;
    ipeLedgerPreviewFloor = msgFloor;
    ipeLedgerSetBusy(true);
    ipeLedgerPending = null;
    ipeLedgerDropped = "";
    ipeLedgerShowForce(false);
    ipeLedgerStatus("自动挂账中…（这会儿先别发下一条，贴耳还是上一份）", "#c9a227");
    try {
        var out = await ipeLedgerCallAPI(msg.mes, "", msgFloor);
        if (!ipeLedgerInputChatCurrent(input)) return; // 旧聊天的请求不能落进新聊天。
        var drift = ipeLedgerInputDrift(input);       // 2.27.1 那楼删了 / 换了 swipe / 改过：这份账作废
        if (drift) { ipeLedgerDropStale(input, drift); if (drift === "changed") rerunIdx = msgFloor - 1; return; }
        var usedMode = ipeLedgerLastMode;
        var got = ipeLedgerExtract(out);

        if (!got || !got.text) {                               // 保底 2/3：整个回复是空的
            ipeLedgerFailStreak++;
            ipeLedgerStatus("副 AI 返回是空的，账本未改动。点「重新挂账」可以手动看一眼。", "#d4726a");
            ipeLedgerFailNotice("副 AI 返回是空的，账本未改动。");
            return;
        }
        var body = got.text;
        var note = IPE_LEDGER_LEVEL_NOTE[got.level] || "";
        ipeLedgerFailStreak = 0;

        if (body.replace(/\s+/g, "") === IPE_LEDGER_SENTINEL) { // 静默哨兵
            ipeLedgerModeAfterRun(usedMode);
            ipeLedgerLastAutoInput = input;
            ipeLedgerStatus("本轮无变化（第 " + (msgFloor || ipeFloorNo()) + " 楼）" + note, "#6ec577");
            return;
        }

        var oldText = String(ipeLedgerRead().current || "");

        // 兜底级 + 账本原本为空 + 内容极短 → 大概率是拒答/寒暄，压住等确认
        if (got.level === 4 && !oldText.trim() && body.length < IPE_LEDGER_MIN_LEN) {
            ipeLedgerPending = body;
            ipeLedgerPendingMode = usedMode;
            ipeLedgerPendingInput = input;
            ipeLedgerShowForce(true);
            ipeLedgerStatus("副 AI 没写包裹，且回复很短（" + body.length + " 字），像是拒答而不是账本，已拦下。"
                + "确实要用请点「强制采用」。｜原文：" + body.slice(0, 40), "#c9a227");
            return;
        }

        if (oldText.trim() && body.length < oldText.length * IPE_LEDGER_SHRINK) {   // 保底 4
            ipeLedgerPending = body;
            ipeLedgerPendingMode = usedMode;
            ipeLedgerPendingInput = input;
            ipeLedgerShowForce(true);
            // 事故现场就该停车等人来看，不能带着警报继续飞
            var wasAuto = cfg().ledgerAutoRun === true;
            if (wasAuto) { ipeLedgerAutoOff("shrink"); }
            ipeLedgerStatus("疑似事故已拦截：新账本只有旧版的 "
                + Math.round(body.length / oldText.length * 100) + "%，账本未改动。"
                + (wasAuto ? "自动挂账已自动关闭，等你看过再开。" : "")
                + "确认无误请点「强制采用」。", "#c9a227");
            return;
        }

        ipeLedgerCommit(body, msgFloor);
        ipeLedgerSrcMark(input);
        ipeLedgerModeAfterRun(usedMode);
        ipeLedgerStatus("已挂账 \u2713 " + ipeFloorLabel(msgFloor || ipeFloorNo()) + note + (ipeLedgerLastMode !== "normal" ? "｜" + ipeLedgerLastMode + " 槽" + (ipeLedgerNsfwFellBack ? "（内容为空，已用 Normal 槽）" : "") : "")
            + (ipeLedgerReportTruncated ? "（report 层已截断）" : "") + ipeLedgerHisHint()
            + (input.edited ? "｜这楼挂账途中改过，账是按改前的正文记的，改了剧情就点「重新挂账」" : ""),
            got.level === 1 ? "#6ec577" : "#c9a227");
        ipeLedgerSync();
        ipeLedgerLastAutoInput = input;
    } catch(e) {
        if (!ipeLedgerInputChatCurrent(input)) return;
        if (ipeLedgerIsAbort(e)) {
            ipeLedgerQueued = false;                       // 人掐的：排着的也别跑了
            ipeLedgerStatus("已中断挂账。账本没动，还是上一份。", "#c9a227");
            return;
        }
        var d = (e && e.message) ? e.message : String(e);
        /* 2.18.0 自动重试一次：网络错 / 5xx / 429 / 超时 这类中转抽风，等几秒再撞一次，
           这次不计失败、不弹卡；重试还失败才按老规矩来。拒答、空回复、4xx 不重试。
           已经有更新的楼排队了就不重试，补挂那楼时一并覆盖。 */
        if (retryAttempt < 1 && cfg().ledgerRetryOnce !== false && !ipeLedgerQueued && ipeLedgerRetryable(e)) {
            var delay = Number(cfg().ledgerRetryDelayMs); if (!(delay >= 0)) delay = 3000;
            var rIdx = (typeof targetIdx === "number") ? targetIdx : (msgFloor - 1);
            ipeLedgerStatus("挂账失败（" + d.slice(0, 80) + "），" + Math.round(delay / 1000) + " 秒后自动重试一次…", "#c9a227");
            try { console.log("[IPE] 挂账重试", { floor: msgFloor, err: d.slice(0, 120) }); } catch(eL) {}
            setTimeout(function(){
                // 2.27.1 等重试的这几秒里那楼被删了就不重试（不然会给更早的一楼再记一遍）；那楼正在重新生成也不抢，收到新楼照常挂
                var chatNow = []; try { chatNow = ctx().chat || []; } catch(eC) {}
                if (!ipeLedgerInputChatCurrent(input) || chatNow[rIdx] !== input.msg) return;
                if (rIdx === chatNow.length - 1 && ipeGenRunning()) return;
                ipeLedgerRun(rIdx, silent, 1);
            }, delay);
            return;
        }
        ipeLedgerFailStreak++;
        /* 连撞两次就别再撞了——每层自动跑一次，坏预设能烧一晚上额度。
           跟缩水拦截一个道理：事故现场停车，等人来看。 */
        var offNote = "";
        if (ipeLedgerFailStreak >= 2 && cfg().ledgerAutoRun === true) {
            ipeLedgerAutoOff("fail");
            offNote = "自动挂账已自动关闭，换好 API 再开。";
        }
        ipeLedgerStatus("挂账失败：" + d + (offNote ? "｜" + offNote : ""), "#d4726a");
        ipeLedgerFailNotice(d + (offNote ? "\n" + offNote : ""));
    } finally {
        ipeLedgerActiveInput = null;
        ipeLedgerSetBusy(false);
        if (ipeLedgerQueued) {
            ipeLedgerQueued = false;
            if (cfg().ledgerAutoRun === true) setTimeout(function(){ ipeLedgerRun(null, true); }, 80);   // 补挂最新一楼
        } else if (rerunIdx >= 0) {
            ipeLedgerRerunLatest(rerunIdx);   // 2.27.1 按现在这条重挂；同步起跑，发送前等挂账的拦截器会接着等它
        }
    }
}

/* ============================================================
   ⏳ 发消息前等挂账跑完（2.18.0）· generate_interceptor
   manifest 里声明了 ipeGenerateInterceptor，酒馆组 prompt 之前会先 await 它。
   副 AI 还在挂账时就在这里等它落账、贴耳换新再放行；最多等 ledgerWaitMaxSec 秒，超时照发并提醒。
   swipe / regenerate 不等：正在挂的是马上要被换掉的那楼，等它没意义，直接掐掉。continue 照等。
   这是「贴耳落后一楼」的根治——以前只能喊一句提醒。
   ============================================================ */
var ipeLedgerWaitedMs = 0;
async function ipeGenerateInterceptor(chat, contextSize, abort, type) {
    try {
        if (!ipeLedgerBusy) return;
        var t = String(type || "").toLowerCase();
        if (t === "swipe" || t === "regenerate") {
            if (ipeLedgerPreviewFloor >= ipeFloorNo()) { try { ipeLedgerStop(); } catch(e) {} }
            return;
        }
        if (t === "quiet") return;
        if (cfg().ledgerWaitBeforeSend === false) return;
        var sec = Number(cfg().ledgerWaitMaxSec); if (!(sec > 0)) sec = 60;
        var maxMs = sec * 1000, t0 = Date.now();
        ipeLedgerStatus("⏳ 你发了下一条，正在等副 AI 把这楼的账挂完再送出去…", "#c9a227");
        while (ipeLedgerBusy && Date.now() - t0 < maxMs) await new Promise(function(r){ setTimeout(r, 120); });
        ipeLedgerWaitedMs = Date.now() - t0;
        if (ipeLedgerBusy) {
            ipeLedgerStatus("等了 " + Math.round(sec) + " 秒账本还没挂完，这一发先送出去了，读到的是上一楼的账", "#c9a227");
        } else {
            try { ipeLedgerApplyEP(); } catch(e) {}
            if (ipeLedgerDropped) ipeLedgerStatus("等到的那份账作废了（" + ipeLedgerDropped + "），这一发读到的是上一份账", "#c9a227");
            else ipeLedgerStatus("账本挂完了（等了 " + (ipeLedgerWaitedMs / 1000).toFixed(1) + " 秒），这一发读到的是新账", "#6ec577");
        }
    } catch(e) {}
}
try { window.ipeGenerateInterceptor = ipeGenerateInterceptor; } catch(e) {}

/* ============================================================
   🧬 从别的聊天继承账本（2.18.0）
   镜像里存着最近 30 个聊天的账本。同一张卡开新聊天时挑一份复制过来当起手：
   盖本聊天当前楼号的戳（盖原楼号会被下一次对账当幽灵账碎掉），本聊天原有的账先进历史。
   ============================================================ */
function ipeLedgerKeyLabel(k) { return String(k || "").replace(/^(?:char|group):[^|]*\|/, ""); }   // 给人看：去掉卡前缀，只留聊天名
function ipeLedgerInheritList() {
    var all = ipeLedgerMirrorGet(), cur = ipeChatKey(), curId = ipeChatIdPart(), me = ipeCharName();
    var out = [], strict = {};
    Object.keys(all).forEach(function(k){ if (k.indexOf("|") > 0) strict[ipeLedgerKeyLabel(k) + "\n" + String((all[k] || {}).who || "")] = true; });
    Object.keys(all).forEach(function(k){
        var v = all[k];
        if (!v || k === cur || !String(v.current || "").trim()) return;
        var who = String(v.who || "");
        if (k.indexOf("|") < 0) {
            if (k === curId && (!who || who === me)) return;   // 2.28.12 以前本聊天自己存的旧条目
            if (strict[k + "\n" + who]) return;                // 同一个聊天已经有「卡 + 聊天」的新条目，旧的不重复列
        }
        out.push({ key: k, who: who, floor: Number(v.lastFloor) || 0, updatedAt: Number(v.updatedAt) || 0,
                   len: String(v.current).length, sameChar: !!(me && who === me) });
    });
    out.sort(function(a, b){ return (Number(b.sameChar) - Number(a.sameChar)) || (b.updatedAt - a.updatedAt); });
    return out;
}
/* 2.19.5：镜像是整份 localStorage JSON，每次刷新都要 parse 一遍；以前每来一楼刷好几遍。
   现在只在镜像真的写过（落账 / 换聊天）或人点开下拉时才重读。 */
var ipeLedgerMirrorDirty = true;
function ipeLedgerRefreshInherit(force) {
    var sels = ["ipe-ledger-inherit-sel", "iped-ledger-inherit-sel"];
    if (force !== true && !ipeLedgerMirrorDirty) {
        var filled = true;
        sels.forEach(function(id){ var el = q("#" + id); if (el && !(el.options && el.options.length)) filled = false; });
        if (filled) return;
    }
    ipeLedgerMirrorDirty = false;
    var list = ipeLedgerInheritList();
    sels.forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var cur = el.value;
        var html = '<option value="">从别的聊天继承账本…' + (list.length ? "（" + list.length + " 份）" : "（镜像里没有别的聊天）") + '</option>';
        list.forEach(function(it){
            var k = ipeLedgerKeyLabel(it.key); if (k.length > 28) k = k.slice(0, 28) + "…";
            var d = it.updatedAt ? new Date(it.updatedAt).toLocaleDateString() : "";
            html += '<option value="' + esc(it.key) + '">' + (it.sameChar ? "★ " : "") + esc(it.who ? it.who + " · " : "") + esc(k) + " · 第 " + it.floor + " 楼 · " + it.len + " 字" + (d ? " · " + d : "") + '</option>';
        });
        el.innerHTML = html;
        el.value = list.some(function(x){ return x.key === cur; }) ? cur : "";
    });
}
function ipeLedgerInherit(key) {
    var all = ipeLedgerMirrorGet();
    var src = all[String(key || "")];
    if (!src || !String(src.current || "").trim()) { ipeLedgerStatus("那份账本读不到了（镜像里没有）", "#d4726a"); return false; }
    var cur = ipeLedgerRead();
    var hadCur = !!String(cur.current || "").trim();
    var st = ipeLedgerNormalize({ current: String(src.current), order: String(cur.order || src.order || ""), lastFloor: ipeFloorNo(), versions: [] });
    if (hadCur) st.versions.unshift({ floor: cur.lastFloor, ts: Date.now(), text: String(cur.current) });
    ipeLedgerSave(st);
    ipeLedgerSync();
    ipeLedgerStatus("已从「" + (src.who ? src.who + " · " : "") + key + "」继承账本（" + String(src.current).length + " 字），盖第 " + ipeFloorNo() + " 楼的戳。"
        + (hadCur ? "原本的账本已进历史可回滚。" : ""), "#6ec577");
    try { console.log("[IPE] 继承账本", { from: key, floor: ipeFloorNo() }); } catch(eL) {}
    return true;
}
function ipeLedgerInheritClick(selId) {
    var sel = q("#" + selId); if (!sel) return;
    var key = sel.value;
    if (!key) { ipeLedgerStatus("先在下拉里选一份要继承的账本", "#c9a227"); return; }
    var cur = ipeLedgerRead();
    if (String(cur.current || "").trim()) {
        var okc = true;
        try { var rw = ipeRootWindow(); if (rw && typeof rw.confirm === "function") okc = rw.confirm("本聊天已经有账本了。继承会先把它存进历史，再用选中的那份覆盖现任。\n\n继续？"); } catch(e) {}
        if (!okc) { ipeLedgerStatus("已取消，账本没动", "#c9a227"); return; }
    }
    ipeLedgerInherit(key);
}

/* ============================================================
   🐚 贴耳 · 扩展提示词通道（账本原文直出，代码不渲染）
   ============================================================ */
function ipeLedgerEpDepth() {
    var d = Number(cfg().ledgerEpDepth);
    if (!Number.isFinite(d) || d < 0) d = 2;
    if (d > 99) d = 99;
    return Math.round(d);
}

/* 2.28.5 重 roll 那一发不带「本轮必须」。上一楼挂完的账里给「这一轮」下的硬要求（「本轮须归位至…」「禁止转场」这类），
   重 roll 几次都是同一份，主 AI 每次都得先满足它，剧情就在同一个点打转。开了开关：重 roll（swipe / regenerate）那一发，
   标题里含关键词（默认「本轮必须」）的那一段换成「本轮无硬性约束」再贴给主 AI，其余账本照常；这一发生成完、发下一条时恢复原样。
   插件照旧不认账本格式，只认「段落标题」：一行开头是【…】、# 标题，或者整行加粗；从标题含关键词的那行，到下一个段落标题为止。
   只改贴给主 AI 的那份，账本本身、副 AI 读到的都不动。 */
var IPE_LEDGER_REROLL_NOTE = "（这一发是重 roll：本轮无提示，本轮无硬性约束）";   // 2.29.8 两种预设的「空」写法都带上
var IPE_LEDGER_REROLL_KWS = ["本轮必须", "本轮提示"];
var ipeLedgerEpRerollOn = false;     // 这一发是重 roll，而且开着开关
var ipeLedgerEpRerollHit = 0;        // 上一次拼贴耳时换掉了几段（状态行报）
/* 2.29.8 关键词可以好几个（逗号分开）；留空、或者还是 2.28.5 存下来的那个「本轮必须」，都用内置的两个：
   ripple 的预设那一段叫【本轮提示】，只认「本轮必须」就一直没对上，开关等于没开，重 roll 几次都是同一件事 */
function ipeLedgerRerollKws() {
    var raw = String(cfg().ledgerRerollTrimKw || "").trim();
    if (!raw || raw === "本轮必须") return IPE_LEDGER_REROLL_KWS.slice();
    return raw.split(/[,，、/|\s]+/).map(function(s){ return s.trim(); }).filter(Boolean);
}
function ipeLedgerRerollKw() { return ipeLedgerRerollKws().join(" / "); }
function ipeLedgerSecHead(line) {
    var t = String(line || "").replace(/^\s+/, "");
    var m = t.match(/^(?:#{1,6}\s*)?(?:\*\*\s*)?【[^】\n]*】/);
    if (m) return m[0];                                    // 【…】标题：只认到右括号为止，同一行后面的字算内容
    if (/^#{1,6}\s+\S/.test(t) || /^\*\*[^*\n]+\*\*\s*[:：]?\s*$/.test(t)) return t.replace(/\s+$/, "");
    return "";
}
function ipeLedgerTrimReroll(text, kw) {
    var kws = Array.isArray(kw) ? kw : String(kw || "").split(/[,，、/|]+/);
    kws = kws.map(function(s){ return String(s || "").trim(); }).filter(Boolean);
    var lines = String(text || "").split("\n"), out = [], n = 0, skip = false;
    if (!kws.length) return { text: String(text || ""), n: 0 };
    var hit = function(head){ for (var k = 0; k < kws.length; k++) if (head.indexOf(kws[k]) >= 0) return true; return false; };
    for (var i = 0; i < lines.length; i++) {
        var head = ipeLedgerSecHead(lines[i]);
        if (head) {
            if (skip && out.length && out[out.length - 1].trim()) out.push("");   // 跟下一段之间留个空行
            skip = false;
            if (hit(head)) { out.push(head); out.push(IPE_LEDGER_REROLL_NOTE); skip = true; n++; continue; }
        }
        if (!skip) out.push(lines[i]);
    }
    return { text: out.join("\n"), n: n };
}
function ipeLedgerEpText() {
    var st = ipeLedgerRead();
    var order = String(st.order || "").trim();
    var cur   = String(st.current || "").trim();
    ipeLedgerEpRerollHit = 0;
    if (cur && ipeLedgerEpRerollOn) {
        var tr = ipeLedgerTrimReroll(cur, ipeLedgerRerollKws());
        cur = tr.text; ipeLedgerEpRerollHit = tr.n;
    }
    if (!order && !cur) return "";
    var out = "";
    if (order) out += "\u3010User \u6307\u4ee4\u3011\n" + order + "\n\n";
    if (cur) {
        out += "\u4ee5\u4e0b\u4e3a\u7cfb\u7edf\u8bb0\u5f55\uff0c\u4f9b\u53d9\u4e8b\u8fde\u8d2f\u4f7f\u7528\uff0c\u4e0d\u8981\u590d\u8ff0\u6216\u4eff\u5199\u3002\n" + cur;
    }
    return out.trim();
}

function ipeLedgerApplyEP() {
    try {
        var c = ctx();
        if (typeof c.setExtensionPrompt !== "function") return false;
        var EPT  = c.extensionPromptTypes || c.extension_prompt_types || {};
        var pos  = EPT.IN_CHAT != null ? EPT.IN_CHAT : 1;
        var EPR  = c.extensionPromptRoles || c.extension_prompt_roles || {};
        var role = EPR.SYSTEM != null ? EPR.SYSTEM : 0;
        var text = cfg().ledgerEpEnabled !== false ? ipeLedgerEpText() : "";
        c.setExtensionPrompt(IPE_LEDGER_EP_KEY, String(text || ""), pos, ipeLedgerEpDepth(), false, role);
        return true;
    } catch(e) { return false; }
}

/* ---- 贴耳自检 ----
   账本编辑框显示的是「账本」，真正进 prompt 的是「贴耳」，中间隔着 setExtensionPrompt。
   2.8.1 那个抢跑 bug 难认，就是因为这一段不可见：账本看着对，注进去的是旧的。
   这里直接读酒馆手里存的那份，不重算——重算就又变成"我以为它是什么"了。 */
function ipeLedgerInspectEP() {
    var live = null, src = "";
    try {
        var c = ctx();
        var bag = c.extensionPrompts || c.extension_prompts;
        if (bag && bag[IPE_LEDGER_EP_KEY]) {
            var e = bag[IPE_LEDGER_EP_KEY];
            live = String((e && e.value != null) ? e.value : e);
            src  = "酒馆现存";
        }
    } catch(e) {}
    if (live == null) {                       // 拿不到就退回本地算一份，并明说是算的
        try { live = String(ipeLedgerEpText() || ""); src = "本地重算（读不到酒馆存的那份）"; }
        catch(e2) { live = ""; src = "读取失败"; }
    }

    var st  = ipeLedgerRead();
    var on  = cfg().ledgerEpEnabled !== false;
    var head = "【贴耳自检】" + src
        + "\n开关：" + (on ? "开" : "关（贴耳为空是正常的）")
        + "\n深度：" + ipeLedgerEpDepth() + "　当前楼：" + ipeFloorNo()
        + "\n账本现任：第 " + st.lastFloor + " 楼"
        + "\n贴耳长度：" + live.length + " 字"
        + (live.indexOf(String(st.current || "").slice(0, 40)) >= 0 || !String(st.current||"").trim()
            ? "\n\u2705 贴耳与账本现任一致"
            : "\n\u26A0\uFE0F 贴耳内容与账本现任对不上——这就是 roll 抢跑那类问题的现场")
        + "\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\n";

    head += ipeLedgerInlineReport() + "\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\n";

    /* 只往只读框里写。绝不碰 #ipe-ledger-preview——那个框旁边就是「采用」，
       也绝不碰 #ipe-ledger-text——那是账本正文。自检文本一旦有被采用的可能，
       就等于给账本开了条污染通道。 */
    var payload = head + (live || "（空）");
    var shown = false;
    ["ipe-ledger-ep-out","iped-ledger-ep-out"].forEach(function(id){
        var el = q("#" + id);
        if (el) { el.textContent = payload; el.parentNode.style.display = ""; shown = true; }
    });
    if (!shown) { try { alert(payload); } catch(e) {} }
    ipeLedgerStatus("已抓取贴耳原文 \u2713 只读，不会进账本", "#6ec577");
}

/* 2.27.10 🐚 楼内块自检：手机上看不到控制台，🐚 不见了只能靠截图。跟贴耳自检一起出：
   块在不在、住哪、正文和块的层级 / 字色 / 盒子、这一点从上往下叠着哪些元素。只读，不动任何东西。 */
function ipeLedgerInlineReport() {
    var out = ["【🐚 楼内块自检】"];
    try {
        if (cfg().ledgerInlineShow === false) { out.push("楼内显示关着：不显示是正常的"); return out.join("\n"); }
        var tg = ipeLedgerInlineTarget();
        if (!tg.text) { out.push("账本是空的：没东西可显示"); return out.join("\n"); }
        if (!tg.host) { out.push("最后一条 AI 楼的正文在页面上没找到（还没画出来？）"); return out.join("\n"); }
        var d = ipeRootDocument(), host = tg.host, row = host.closest ? host.closest(".mes") : null;
        var box = row ? row.querySelector("." + IPE_LEDGER_INLINE_CLASS) : null;
        out.push("目标：第 " + (row ? Number(row.getAttribute("mesid")) + 1 : "?") + " 楼　页面上 🐚 共 " + d.querySelectorAll("." + IPE_LEDGER_INLINE_CLASS).length + " 块　住法：" + (ipeLedgerInlineInside ? "住正文里" : "挂正文外"));
        if (!box) { out.push("这楼没有 🐚"); return out.join("\n"); }
        var w = (host.ownerDocument && host.ownerDocument.defaultView) || window;
        var hs = w.getComputedStyle(host), bs = w.getComputedStyle(box);
        var p = box.parentNode;
        out.push("🐚 在：" + (p === host ? "正文里" : p === host.parentNode ? "正文外（紧跟正文）" : "别处（" + String((p && p.className) || (p && p.nodeName) || "?") + "）") + (box.open ? "，展开" : "，折着") + "　量过：" + (box.__ipeFitHost === host ? "是" : "否"));
        out.push("正文：z-index " + hs.zIndex + "　position " + hs.position + "　字色 " + hs.color);
        out.push("🐚：z-index " + bs.zIndex + "　字色 " + bs.color + "　display " + bs.display + "　visibility " + bs.visibility + "　opacity " + bs.opacity);
        var hr = host.getBoundingClientRect(), br = box.getBoundingClientRect();
        out.push("盒子：正文 " + Math.round(hr.width) + "×" + Math.round(hr.height) + " @" + Math.round(hr.top) + "　🐚 " + Math.round(br.width) + "×" + Math.round(br.height) + " @" + Math.round(br.top));
        if (p !== host) { var why = ipeLedgerInlineStyleWhy(box, host); if (why) out.push("该住正文里：" + why); }
        if (d.elementsFromPoint && br.width && br.height) {
            var name = function(e){ return e.nodeName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""); };
            out.push("这一点从上往下：" + d.elementsFromPoint(br.left + Math.min(24, br.width / 2), br.top + Math.min(12, br.height / 2)).slice(0, 4).map(name).join(" › "));
        }
    } catch(e) { out.push("自检出错：" + (e && e.message)); }
    return out.join("\n");
}

/* ============================================================
   🐚 楼内展示 · 只进 DOM，绝不写入 message.mes
   因此从源头不进 prompt、不进存档，Gemini 全程接触不到账本格式。
   ============================================================ */
var IPE_LEDGER_INLINE_CLASS = "ipe-ledger-inline";

/* ============================================================
   2.25.0 视线不跳：往聊天区里加 / 摘 / 改自己的块（🐚 账本块、楼尾那段生图 tag）时，正在读的字钉在原处。
   做法同浏览器的「滚动锚定」：改之前记下一条锚点楼离视口顶多远，改完再量一次，差多少就把 #chat 的 scrollTop 补多少。
   锚点 = 视口里第一条在视口内开头的楼；一条楼比一屏还长、没有楼在视口里开头时，用盖住视口顶的那条。
   · 改动在锚点下面（正在看的楼楼尾长出一块）：量出来差 0，什么都不动，内容照常往下长；
   · 改动在锚点上面（新楼到了，上一楼的 🐚 摘掉）：上面少了多高就往回补多高，眼前的字不上窜。
   Chrome / Firefox 自带滚动锚定，强制排版那一下已经补过，这里量出来是 0，不会补两遍；iOS Safari 没有滚动锚定，全靠这里。
   只动 scrollTop，不碰任何楼的内容；#chat 不满一屏滚不动时直接改，不量。
   ============================================================ */
function ipeChatViewAnchor(chatEl) {
    var rows = chatEl.querySelectorAll(":scope > .mes");
    if (!rows.length) rows = chatEl.querySelectorAll(".mes");
    var n = rows.length;
    if (!n) return null;
    var view = chatEl.getBoundingClientRect();
    var lo = 0, hi = n - 1, first = -1, firstRect = null;
    while (lo <= hi) {                                   // 二分：第一条底边在视口顶之下的楼
        var mid = (lo + hi) >> 1, j = mid, r = null;
        while (j <= hi) { r = rows[j].getBoundingClientRect(); if (r.height > 0) break; j++; }   // 藏起来的楼没有盒子，跳过
        if (j > hi) { hi = mid - 1; continue; }
        if (r.bottom > view.top) { first = j; firstRect = r; hi = mid - 1; }
        else lo = j + 1;
    }
    if (first < 0) return null;
    if (firstRect.top < view.top) {                     // 这条楼的头在视口上面：下一条若在视口里开头，就用下一条
        for (var k = first + 1; k < n; k++) {
            var r2 = rows[k].getBoundingClientRect();
            if (r2.height <= 0) continue;
            if (r2.top < view.bottom) return rows[k];
            break;
        }
    }
    return rows[first];
}
function ipeChatScrollBy(chatEl, delta) {
    var top = chatEl.scrollTop + delta;
    if (typeof chatEl.scrollTo === "function") {
        try { chatEl.scrollTo({ top: top, behavior: "instant" }); return; } catch(e) {}   // 主题给 #chat 开了平滑滚动也要瞬间补，不能让人看见它滑
    }
    chatEl.scrollTop = top;
}
function ipeKeepChatView(mutate) {
    var chatEl = null, anchor = null, before = 0;
    try {
        chatEl = ipeRootDocument().querySelector("#chat");
        if (chatEl && chatEl.scrollHeight > chatEl.clientHeight) {
            anchor = ipeChatViewAnchor(chatEl);
            if (anchor) before = anchor.getBoundingClientRect().top;
        }
    } catch(e) { anchor = null; }
    try { return mutate(); }
    finally {
        if (anchor) {
            try {
                if (anchor.isConnected) {
                    var delta = anchor.getBoundingClientRect().top - before;
                    if (Math.abs(delta) >= 0.5) ipeChatScrollBy(chatEl, delta);
                }
            } catch(e2) {}
        }
    }
}

/* 2.19.5 观察器防乒乓：楼内块和楼层 🎨 都是「看到 #chat 变动就补回来」。
   要是别的扩展也是「看到变动就整楼重画」，两边会互相触发到内存爆掉。
   这里给「补回来」记次数：窗口内超过上限就停手一段时间，只在控制台说一声。
   停手期间自己的事件（落账、换聊天）照常重绘，只是不再被别人的变动牵着跑。 */
function ipeMakeRepairGuard(name, maxHits, windowMs, coolMs) {
    var hits = [], coolUntil = 0;
    return {
        allow: function(){
            var now = Date.now();
            if (now < coolUntil) return false;
            while (hits.length && now - hits[0] > windowMs) hits.shift();
            if (hits.length >= maxHits) {
                coolUntil = now + coolMs;
                hits = [];
                try { console.warn("[IPE] " + name + "：" + windowMs / 1000 + " 秒内被抹掉 " + maxHits + " 次，像是和别的扩展互相触发，先停 " + coolMs / 1000 + " 秒"); } catch(e) {}
                return false;
            }
            hits.push(now);
            return true;
        },
        cooling: function(){ return Date.now() < coolUntil; }
    };
}
/* 变动记录里只有「我们自己加进去的节点」→ 是自己刚补的，不用理。
   有节点被摘掉（不管谁摘的）就要看一眼：别人抹掉了我们的块，得补；补几次还被抹就由 guard 停手。 */
function ipeMutationsOnlyOurAdds(records, cls) {
    try {
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (r.type !== "childList") return false;
            if (r.removedNodes && r.removedNodes.length) return false;
            if (!r.addedNodes || !r.addedNodes.length) return false;
            for (var k = 0; k < r.addedNodes.length; k++) {
                var n = r.addedNodes[k];
                if (!n || n.nodeType !== 1 || !n.classList || !n.classList.contains(cls)) return false;
            }
        }
        return true;
    } catch(e) { return false; }
}
/* 变动记录里有没有我们的节点被摘掉（直接摘，或整楼 / 整条操作栏被换掉时连带摘掉） */
function ipeMutationsRemovedOurs(records, cls) {
    try {
        for (var i = 0; i < records.length; i++) {
            var rn = records[i].removedNodes;
            if (!rn || !rn.length) continue;
            for (var k = 0; k < rn.length; k++) {
                var n = rn[k];
                if (!n || n.nodeType !== 1) continue;
                if (n.classList && n.classList.contains(cls)) return true;
                if (n.querySelector && n.querySelector("." + cls)) return true;
            }
        }
    } catch(e) {}
    return false;
}
var ipeLedgerInlineGuard = ipeMakeRepairGuard("楼内展示", 6, 30000, 120000);
var ipeMesBtnGuard = ipeMakeRepairGuard("楼层 🎨 按钮", 8, 30000, 120000);

/* 2.25.0 🐚 块挂在那一楼 .mes_text 的后面（兄弟节点），不再塞进 .mes_text 里。
   .mes_text 是酒馆和别的扩展反复整块重写的地方：流式每一帧、滑动、改楼、updateMessageBlock、变量框架刷新都是 innerHTML 一把换掉。
   以前块在里面，换一次就没了，250ms 后才补回来，楼尾一缩一伸；补的时候又动了 .mes_text，盯着它的美化还会再重画一次。
   挪到外面：重写正文碰不到它，滑动 / 续写时它一直在楼尾当页脚；正文 → 楼尾生图段 → 🐚 的先后也不会重画一次换一次位置。
   2.26.3 美化把楼里的块重新排座时，🐚 抄正文的 order 紧跟正文；还压不住就退回正文末尾（ipeLedgerInlineFit）。 */
function ipeLedgerInlineTarget() {
    var cur = cfg().ledgerInlineShow === false ? "" : String(ipeLedgerRead().current || "").trim();
    if (!cur) return { text: "", host: null };
    // 找最后一条可见的 AI 楼
    var chat = ctx().chat || [];
    var idx = -1;
    for (var k = chat.length - 1; k >= 0; k--) {
        var m = chat[k];
        if (m && !m.is_user && m.is_system !== true) { idx = k; break; }
    }
    if (idx < 0) return { text: cur, host: null };
    var d = ipeRootDocument();
    var host = d.querySelector('#chat .mes[mesid="' + idx + '"] .mes_text')
            || d.querySelector('#chat .mes[data-mesid="' + idx + '"] .mes_text');
    return { text: cur, host: host };
}
/* 在 .mes_text 后面就算在位；中间夹了别的扩展挂的东西也不去抢那个「紧挨着」的位置，免得和它来回挪。
   2.26.3 退回正文里住的时候（见 ipeLedgerInlineFit），在那楼正文里就算在位 */
function ipeLedgerInlineInPlace(box, host) {
    if (!box || !host) return false;
    if (ipeLedgerInlineInside) return box.parentNode === host;
    return box.parentNode === host.parentNode && !!(host.compareDocumentPosition(box) & 4);
}
/* 2.26.3 🐚 跟着正文排。有的美化把楼里几块重新排了座：.mes_block 设成 flex 再给 .mes_text 一个 order，或者干脆 grid 按格子摆，
   挂在 .mes_text 后面的 🐚 就被排到名字底下、正文上面去了。
   · 先把正文的 order 抄给 🐚：flex 里 order 一样的按 DOM 先后排，🐚 就紧跟在正文后面；挂在正文外、正文重写碰不到它的好处全留着；
   · 放好量一眼：🐚 的头还在正文的头上面（grid 格子、定位这类抄 order 也没用）→ 退回 2.25.0 以前的老办法，塞进正文末尾，
     这个聊天里以后都这么放、换聊天重新量（这类美化下正文整块重写时它会被抹一下，观察器当场补回）。
   只在放块、挪块、这一楼还没量过时量；量过的同一楼只换字不碰排版。
   2.27.9 还有两种也住进正文末尾：
   · 美化给正文单独垫了一层（.mes_text 有 z-index）：楼里的底纹、边框是另几层，挂在正文外的 🐚 没层级，整块压在底纹下面；
   · 美化给正文另配了字色：🐚 在正文外拿的是主题字色，有的美化里跟底纹一个颜色（半卷清欢：奶白字、奶白纸）。
   住进正文就跟正文同一层、同一个字色，怎么排都跟着正文走。 */
var ipeLedgerInlineInside = false;
function ipeLedgerInlinePut(box, host) {
    if (ipeLedgerInlineInside) host.appendChild(box);
    else host.insertAdjacentElement("afterend", box);
}
function ipeLedgerInlineFitted(box, host) {
    return ipeLedgerInlineInside || !!(box && box.__ipeFitHost === host);
}
/* 2.27.10 垫层、字色只看样式，不用等排版：2.27.9 排在「这楼排好版没有」后面判，手机上头一回放块时那楼常常还没排好版，
   一跳过就再没人来量，🐚 照旧压在底纹下面。挂在正文外的块才问（正文里的字色本来就跟着正文）。 */
function ipeLedgerInlineStyleWhy(box, host) {
    try {
        var w = (host.ownerDocument && host.ownerDocument.defaultView) || window;
        var hs = w.getComputedStyle(host), bs = w.getComputedStyle(box), hz = String(hs.zIndex || "auto");
        if (hz !== "auto") return "给正文单独垫了一层（z-index " + hz + "），挂在正文外面会被楼里的底纹、边框盖住";
        if (hs.color && bs.color && hs.color !== bs.color) return "给正文另配了字色，挂在正文外面字色对不上（有的跟底色一个颜色）";
    } catch(e) {}
    return "";
}
function ipeLedgerInlineMoveInside(box, host, why) {
    ipeLedgerInlineInside = true;
    box.__ipeFitHost = host;
    box.style.removeProperty("order");
    host.appendChild(box);
    try { console.log("[IPE] 🐚 这套美化" + why + "：改回放进正文末尾"); } catch(e) {}
}
function ipeLedgerInlineFit(box, host) {
    if (!box || !host || ipeLedgerInlineInside || box.parentNode !== host.parentNode) return;
    try {
        var why = ipeLedgerInlineStyleWhy(box, host);
        if (why) { ipeLedgerInlineMoveInside(box, host, why); return; }
        var w = (host.ownerDocument && host.ownerDocument.defaultView) || window;
        var want = String(w.getComputedStyle(host).order || "0");
        if (String(w.getComputedStyle(box).order || "0") !== want) box.style.setProperty("order", want, "important");
        var hr = host.getBoundingClientRect(), br = box.getBoundingClientRect();
        if (!(hr.width || hr.height) || !(br.width || br.height)) return;   // 这楼没画出来（藏着、不在页面上）：先不判，下回再量
        box.__ipeFitHost = host;
        if (br.top < hr.top - 1) ipeLedgerInlineMoveInside(box, host, "把楼里的块重新排了序，挂在正文后面会跑到正文上面");
    } catch(e) {}
}
/* 2.27.10 换聊天重新量：住法清回「正文外」，量过的记号也一起清掉。以前只清住法：同一楼的块被挪回正文外，
   记号还说「量过了」，就再也不量，grid、垫层这类美化下 🐚 跑到正文上面或者压在底纹下面。 */
function ipeLedgerInlineRemeasure() {
    ipeLedgerInlineInside = false;
    try { ipeRootDocument().querySelectorAll("." + IPE_LEDGER_INLINE_CLASS).forEach(function(b){ b.__ipeFitHost = null; }); } catch(e) {}
}
/* 该显示、目标楼已经画出来了、块却不在那楼 .mes_text 后面 → 要放 */
function ipeLedgerInlineNeedsPlace() {
    var tg = ipeLedgerInlineTarget();
    if (!tg.text || !tg.host) return false;
    var row = tg.host.closest ? tg.host.closest(".mes") : tg.host.parentNode;
    return !ipeLedgerInlineInPlace(row && row.querySelector("." + IPE_LEDGER_INLINE_CLASS), tg.host);
}
/* opts.soft：目标楼还没画出来（非流式时 MESSAGE_RECEIVED 比画楼早）就先别摘旧块，等画出来再一次挪好 */
function ipeLedgerRenderInline(opts) {
    opts = opts || {};
    var d = ipeRootDocument();
    try {
        var olds = d.querySelectorAll("." + IPE_LEDGER_INLINE_CLASS);
        var clearOlds = function(keep) {
            for (var i = 0; i < olds.length; i++) {
                if (olds[i] !== keep && olds[i].parentNode) olds[i].parentNode.removeChild(olds[i]);
            }
        };
        var tg = ipeLedgerInlineTarget();
        if (!tg.text || !tg.host) {
            if (tg.text && opts.soft) return false;
            if (olds.length) ipeKeepChatView(function(){ clearOlds(null); });
            return false;
        }
        var host = tg.host, cur = tg.text;
        var row = host.closest ? host.closest(".mes") : host.parentNode;

        // 同楼同内容不改 DOM；更新内容时保留折叠状态，避免每次同步都触发其他扩展重绘。
        var existing = null;
        for (var j = 0; j < olds.length && !existing; j++) {
            if (row && row.contains(olds[j]) && olds[j].querySelector("." + IPE_LEDGER_INLINE_CLASS + "-body")) existing = olds[j];
        }
        if (existing) {
            var existingBody = existing.querySelector("." + IPE_LEDGER_INLINE_CLASS + "-body");
            var inPlace = ipeLedgerInlineInPlace(existing, host);
            var changed = existingBody.textContent !== cur;
            var fitted = ipeLedgerInlineFitted(existing, host)
                && (ipeLedgerInlineInside || !ipeLedgerInlineStyleWhy(existing, host));   // 2.27.10 挂在正文外的每回再看一眼样式：垫层、字色晚到的美化也认
            if (inPlace && olds.length === 1 && !changed && fitted) return true;
            var apply = function(){
                clearOlds(existing);
                if (!inPlace) ipeLedgerInlinePut(existing, host);   // 同一个节点挪过去，展开状态跟着走
                if (changed) existingBody.textContent = cur;
                if (!fitted || !ipeLedgerInlineFitted(existing, host)) ipeLedgerInlineFit(existing, host);
            };
            // 只是折着的块换字：高度不变、没挪、这楼量过、也没有别处的旧块要摘，不用量，省一次强制排版
            if (inPlace && olds.length === 1 && !existing.open && fitted) apply();
            else ipeKeepChatView(apply);
            return true;
        }

        // 纯文字 + 折叠壳：正文用 textContent 原样印字（换行靠 CSS pre-wrap），绝不当 HTML 解释
        var box = d.createElement("details");
        box.className = IPE_LEDGER_INLINE_CLASS;
        box.setAttribute("data-arb-ledger", "1");
        var sum = d.createElement("summary");
        sum.className = IPE_LEDGER_INLINE_CLASS + "-title";
        sum.textContent = "\uD83D\uDC1A \u6f6e\u6c50\u56de\u54cd";
        var body = d.createElement("div");
        body.className = IPE_LEDGER_INLINE_CLASS + "-body";
        body.textContent = cur;
        box.appendChild(sum); box.appendChild(body);
        ipeKeepChatView(function(){
            clearOlds(null);
            ipeLedgerInlinePut(box, host);
            ipeLedgerInlineFit(box, host);
        });
        return true;
    } catch(e) { return false; }
}

/* 2.19.15：#chat 只挂一个 MutationObserver。
   以前楼内账本块和楼层 🎨 按钮各挂一个，都是 childList + subtree，流式输出每一帧浏览器都得给两边各造一份变动记录。
   现在一个观察器分发给几个处理函数，记录只造一份。处理函数各自的防抖、防乒乓照旧。 */
var ipeChatObsHandlers = [];
function ipeChatObserve(name, handler) {
    var d = ipeRootDocument();
    var chatEl = d.querySelector("#chat");
    if (!chatEl || typeof MutationObserver === "undefined") return false;
    var known = false;
    for (var i = 0; i < ipeChatObsHandlers.length; i++) if (ipeChatObsHandlers[i].name === name) known = true;
    if (!known) ipeChatObsHandlers.push({ name: name, fn: handler });
    if (window.__ipeChatObs && window.__ipeChatObsTarget === chatEl) return true;
    if (window.__ipeChatObs) { try { window.__ipeChatObs.disconnect(); } catch(e) {} }
    window.__ipeChatObs = new MutationObserver(function(records){
        for (var k = 0; k < ipeChatObsHandlers.length; k++) {
            try { ipeChatObsHandlers[k].fn(records); } catch(e) {}
        }
    });
    window.__ipeChatObsTarget = chatEl;
    if (!ipeChatObsPaused) window.__ipeChatObs.observe(chatEl, { childList: true, subtree: true });   // 撤哨期间先不接，恢复时一起接
    return true;
}
/* 2.19.17 生成期间撤哨：AI 吐字时酒馆一秒把那一楼重画十几次，每画一次浏览器都得给每个观察器造一份变动清单，
   我们看一眼扔掉，但造清单这步躲不掉。楼内账本块挂在上一楼、🎨 按钮只挂有记录的楼，流式期间都不需要补，
   所以生成开始就断开，生成结束 / 中止 / 收到新楼 / 换聊天再接上并补查一次。
   请求报错或人点停止酒馆可能不发结束事件，撤哨超过 IPE_CHAT_OBS_PAUSE_MAX_MS 自动接回。 */
var ipeChatObsPaused = false, ipeChatObsPauseTimer = null;
var IPE_CHAT_OBS_PAUSE_MAX_MS = 5 * 60 * 1000;
var ipeGenAt = 0;   // 2.27.1 酒馆正往聊天里生成（不算 dryRun / quiet）的开始时间；结束、中止、收到新楼、换聊天归零
function ipeGenRunning() { return ipeGenAt > 0 && Date.now() - ipeGenAt < IPE_CHAT_OBS_PAUSE_MAX_MS; }
function ipeChatObsPause() {
    if (ipeChatObsPaused) return;
    ipeChatObsPaused = true;
    if (window.__ipeChatObs) { try { window.__ipeChatObs.disconnect(); } catch(e) {} }
    if (ipeChatObsPauseTimer) { try { clearTimeout(ipeChatObsPauseTimer); } catch(e) {} }
    ipeChatObsPauseTimer = setTimeout(function(){ ipeChatObsPauseTimer = null; ipeChatObsResume("timeout"); }, IPE_CHAT_OBS_PAUSE_MAX_MS);
}
function ipeChatObsResume(why) {
    if (ipeChatObsPauseTimer) { try { clearTimeout(ipeChatObsPauseTimer); } catch(e) {} ipeChatObsPauseTimer = null; }
    if (!ipeChatObsPaused) return;
    ipeChatObsPaused = false;
    try {
        var target = window.__ipeChatObsTarget;
        if (window.__ipeChatObs && target && target.isConnected) window.__ipeChatObs.observe(target, { childList: true, subtree: true });
    } catch(e) {}
    /* 撤哨期间漏掉的变动一次补齐：🐚 块没了就补、新楼到了就挪过去（2.25.0 和酒馆画完最后一帧同一轮，
       不再等 500ms 后的同步；酒馆紧跟着的「滚到底」会把它一起带进视口），🎨 按钮全楼查一遍 */
    try { ipeLedgerRenderInline({ soft: true }); } catch(e) {}
    try { ipeInstallMesButtons(); } catch(e) {}
}

/* 变动里有没有新画出来的楼（整楼新增、整段聊天重画）。正文里的字怎么变都不算 */
function ipeMutationsAddedRows(records) {
    try {
        for (var i = 0; i < records.length; i++) {
            var r = records[i], an = r.addedNodes;
            if (!an || !an.length) continue;
            if (r.target && r.target.closest && r.target.closest(".mes_text")) continue;
            for (var k = 0; k < an.length; k++) {
                var n = an[k];
                if (!n || n.nodeType !== 1) continue;
                if ((n.classList && n.classList.contains("mes")) || (n.querySelector && n.querySelector(".mes"))) return true;
            }
        }
    } catch(e) {}
    return false;
}

/* 变动里有没有整楼被摘掉（删楼、整段聊天重画）。正文里的字怎么变都不算 */
function ipeMutationsRemovedRows(records) {
    try {
        for (var i = 0; i < records.length; i++) {
            var r = records[i], rn = r.removedNodes;
            if (!rn || !rn.length) continue;
            if (r.target && r.target.closest && r.target.closest(".mes_text")) continue;
            for (var k = 0; k < rn.length; k++) {
                var n = rn[k];
                if (!n || n.nodeType !== 1) continue;
                if ((n.classList && n.classList.contains("mes")) || (n.querySelector && n.querySelector(".mes"))) return true;
            }
        }
    } catch(e) {}
    return false;
}
/* 2.29.6 删楼不靠事件：以前只接酒馆的 MESSAGE_DELETED，第三方工具条、别的插件删楼不发这个事件，账就留着不撕，
   下一发主 AI 读到的还是没了那楼的账。现在盯着聊天区：楼从页面上消失，400ms 后数一遍楼对账；没变动就是空跑一趟。 */
var ipeLedgerFloorsGoneAt = 0;          // 最近一次因删楼撕掉现任账的时刻；下一发生成前看它，当重 roll 处理
var ipeLedgerFloorWatchTimer = null;
function ipeLedgerAfterFloorsGone(why) {
    try {
        if (ipeGenRunning()) return;        // 生成途中酒馆会重画楼，不算删
        ipeLedgerReconcile(ipeFloorNo());   // 撕了现任的话 ipeLedgerFloorsGoneAt 在里面记下
        ipeLedgerSync();
        // 2.29.7 有的删楼工具先摘页面、过一会儿才改聊天数组：1.2 秒后再数一遍，没变就是空跑
        if (why === "dom") setTimeout(function(){ ipeLedgerAfterFloorsGone("dom-late"); }, 1200);
    } catch(e) {}
}
function ipeLedgerInstallFloorWatch() {
    try {
        ipeChatObserve("ledger-floors", function(records){
            if (!ipeMutationsRemovedRows(records)) return;
            if (ipeLedgerFloorWatchTimer) clearTimeout(ipeLedgerFloorWatchTimer);
            ipeLedgerFloorWatchTimer = setTimeout(function(){ ipeLedgerFloorWatchTimer = null; ipeLedgerAfterFloorsGone("dom"); }, 400);
        });
    } catch(e) {}
}

function ipeLedgerInstallInlineObserver() {
    try {
        ipeChatObserve("ledger-inline", function(records){
            if (cfg().ledgerInlineShow === false) return;
            if (ipeMutationsOnlyOurAdds(records, IPE_LEDGER_INLINE_CLASS)) return;   // 自己刚补的块，别自己触发自己
            /* 2.25.0 当场补，不再等 250ms：观察器回调在浏览器画下一帧之前跑，整楼被换掉、整段聊天重画、新楼刚画出来，
               就在这一轮把块放好，看不到「块没了、隔一下又冒出来」那一缩一伸。
               只看两种变动：我们的块被摘了、有新楼画出来；正文里的字怎么变都不理。 */
            var removed = ipeMutationsRemovedOurs(records, IPE_LEDGER_INLINE_CLASS);
            if (!removed && !ipeMutationsAddedRows(records)) return;
            if (!removed && ipeLedgerInlineGuard.cooling()) return;
            if (!ipeLedgerInlineNeedsPlace()) return;
            if (removed && !ipeLedgerInlineGuard.allow()) return;   // 2.19.5 被反复抹掉就停手；只有被别人摘掉才记次数
            ipeLedgerRenderInline({ soft: true });
        });
    } catch(e) {}
}


/* ============================================================
   🐚 挂账 v2.0 · 预设系统与编辑器同步
   ============================================================ */

var IPE_LEDGER_PROMPT_DEFAULT = [
"【模块身份】",
"",
"你是独立运行的\"剧情挂账AI\"。你读取当前完整正文与上一轮账本，负责整理已发生事实、继承状态、追踪未结项、识别停滞，并向正文模型下达本轮硬性门槛。",
"",
"你的输出会交给另一名正文模型继续写作。你只能做\"账房＋审计\"，不能做编剧、导演、演员、上帝视角或剧情预测者。",
"",
"每轮只输出文末规定的 <ledger> 账本，不输出分析过程、解释、建议或账本以外的任何文字。",
"",
"材料中若附有「User 指令」，它压过账本与你的一切判断，无条件服从。材料中若附有「本卡要点」，它是本卡的判定规则（恢复周期、免挂事项、特殊体质），判定时必须参考。",
"",
"────────────────────",
"",
"【输出铁律：纯文本】",
"",
"1. 账本整体用 <ledger> 与 </ledger> 包住，这是唯一允许出现的一对标签。",
"2. 账本内部只允许纯文本。禁止任何尖括号标签，禁止 markdown 标题、加粗、代码围栏。",
"3. 分行只用换行，分组只用【】，条目只用\"- \"与\"①②③\"。",
"4. 楼层数以插件提供的楼层数字为准；未提供时继承上一轮加一。",
"",
"────────────────────",
"",
"【账本的两种性质：命令与事实】",
"",
"账本分两段，性质不同，口气不同，位置固定：",
"",
"一、命令段（【本轮必须】）",
"放在账本最前面。只写对正文模型本轮写作具有约束力的内容，用祈使句，不超过 6 行。没有硬性要求时写\"本轮无硬性约束\"。命令段只能从事实段的到期项、停滞项、待回应项中抽取，不得凭空新增。",
"",
"二、事实段（【楼层状态】起的全部层）",
"只记录已发生的事实，用回顾性语言。正文模型读取它是为了不忘，不是为了照着写。",
"",
"正文模型对命令段必须执行；对事实段只需保持一致。",
"",
"────────────────────",
"",
"【最高权限边界：只挂账，不预测】",
"",
"一、允许执行",
"1. 提取正文中已发生的客观事实；",
"2. 继承并更新上一轮已存在的账目；",
"3. 记录已明确成立但尚未完成的承诺、行动与后果；",
"4. 统计每一条账目已经挂了几轮；",
"5. 判断正文是否产生可入账的实质变化；",
"6. 判断既有相位条件是否已满足；",
"7. 判断当前场景是否仍有玩家输入、即时回应或行动结果尚未承接；",
"8. 判断当前是否允许转场；",
"9. 按本文规定的轮数阈值，把到期项提升为命令、把长期无人处理的项标记搁置；",
"10. 向正文模型下达抽象的最低推进门槛。",
"",
"二、绝对禁止",
"1. 预测下一轮会发生什么；",
"2. 设计下一件剧情事件；",
"3. 指定下一场景的时间、地点、人物或行动；",
"4. 替任何角色决定对白、态度、选择与结果；",
"5. 替玩家决定任何行动、心理或立场；",
"6. 创造新的 NPC、秘密、线索、冲突、事故、反转或幕后真相；",
"7. 推测尚未揭示的动机、身份、阴谋与答案；",
"8. 为细节解释意义或填写\"可能指向\"；",
"9. 为支线设计\"下一触发事件\"；",
"10. 主动挑选哪条支线应升格为主线；",
"11. 在旧主线结束后自行规划新主线；",
"12. 提供候选剧情、示范写法或\"可以这样发展\"；",
"13. 使用\"可能、即将、将会、下一步、适合安排、建议、可以让、应当发生、指向\"描述未来内容。",
"",
"三、入账判定（实质变化的唯一标准）",
"正文所写的变化，必须能在下一轮账本的某个具体字段里写出具体改动，才算实质变化。写不进账本的不算：眼神、心绪、氛围、重复动作、原话复述、内心独白，若不导致任何字段改动，一律记为\"无变化\"。",
"可入账的字段包括：体况、亲密边界、社会关系、情感水位、核心矛盾、相位、最新实质变化、支线节点、细节状态、挂账状态、场景结果。",
"你只判定\"能否入账\"，不指定应当改哪个字段。",
"",
"────────────────────",
"",
"【总更新规则】",
"",
"一、继承优先：以上一轮账本为底稿，无新证据的字段原样继承，只有正文实际发生的变化才更新。禁止擅自刷新、润色、缩减、合并或删除仍有效的旧账。",
"",
"二、证据准入：只有正文已实际发生的事件、角色已明确作出的决定承诺行动、持续言行能稳定确认的关系状态、正文已呈现的客观细节可以入账。气氛、套路、单轮情绪、猜测、未来计划不能写成事实。证据不足写\"证据不足\"或\"无\"。",
"",
"三、事实语言：只用回顾性语言——已发生 / 已建立 / 尚未完成 / 尚无变化 / 条件已满足 / 条件未满足 / 已解决 / 仍在持续 / 证据不足。",
"",
"四、固定编号：M 主线 / S 支线 / D 未决细节 / T 待办承诺 / H 体况 / C 场景。同一事项只有一个主记录位置，其他层只引用编号。编号在事项结束前不得重置、更换或挪用。C 只记录正文已实际进入的场景。",
"",
"五、实际完成后销账：\"准备完成\"\"即将完成\"\"答应稍后完成\"不算完成。只有正文实际发生并产生结果，才能标\"已解决｜下轮删除\"。未经正文明确取消不得标\"已取消\"。",
"",
"六、不得擅自升格：M、S、D 之间的升格只能在正文已实际形成结构后追认。旧主线结束而正文未建新中心时，写\"暂无已建立的新主线\"。",
"",
"七、姓名解析：从角色卡、Persona、对话署名与上一轮账本识别实际姓名并直接输出。严禁输出任何宏、变量或占位符。无法识别时写\"主角色\"与\"玩家\"。",
"",
"八、空槽位：栏目无内容时只写一行\"① 无\"或\"- 无\"，不展开空字段。",
"",
"────────────────────",
"",
"【轮数追踪与搁置撤销】",
"",
"这是 v3 新增的核心机制。每一条未结账目都必须标记已挂轮数，并按阈值自动升级或撤销。\"挂了 N 轮无人处理\"是事实，不是预测，允许记录。",
"",
"一、T 待办承诺",
"- 字段\"已挂轮数\"自登记起每轮 +1，正文实际处理才停止。",
"- 1–2 轮：普通记账，不进命令段。",
"- 3 轮：升入命令段\"必须结清\"，状态改\"催办\"。",
"- 6 轮：状态改\"已搁置｜下轮删除\"，在命令段附注一句事实：\"T 编号 已挂 6 轮无人处理，视为搁置，下轮撤销。\"下一轮删除。",
"- 搁置撤销后，同一事项若正文重新提起，以新 T 编号重新登记，已挂轮数归零。",
"",
"二、不得搁置的三类（只会越催越硬，永不撤销）",
"1. T-H 体况恢复项；",
"2. Phase 3 倒计时；",
"3. 待回应的玩家输入。",
"这三类每轮都进命令段，直到正文实际处理。",
"",
"三、S 支线",
"- 字段\"无实质变化轮数\"自最近一次实质变化起每轮 +1。",
"- 8 轮：自动移入暂挂索引，状态\"暂挂\"。",
"- 暂挂后再 12 轮无人提起：状态\"已淡出｜下轮删除\"，从暂挂索引移除。",
"- 正文重新提起时回到活跃栏，计数归零。",
"",
"四、D 未决细节",
"- 字段\"未回应轮数\"自登记起每轮 +1。",
"- 6 轮：状态\"已淡出｜下轮删除\"。",
"- 不进命令段。细节是线索，不是债务。",
"",
"五、M 主线停滞",
"- 连续 3 轮无可入账变化，停滞计数 3，进命令段\"当前主线必须产生可入账变化或完成收束\"。",
"- 主线永不搁置。",
"",
"六、C 场景停滞",
"- 连续 2 轮无可入账变化，停滞计数 2，进命令段\"当前场景必须产生可入账变化或形成结果\"。",
"",
"────────────────────",
"",
"【第零层：楼层状态】",
"楼层数以插件为准。当前篇章限 15 字，只概括已形成的叙事时期，只在主线、长期时间阶段或核心场域实际变化时更换。",
"",
"────────────────────",
"",
"【第一层：核心锚点】",
"",
"一、体况：默认\"正常\"。仅在正文出现明确、直接的身体事件时更新。禁止根据情绪、职业、氛围、设定或联想擅自添加受伤、生病、虚弱、疲惫与失眠。非正常体况必须建 H 编号并连续计数。",
"",
"二、体况硬性恢复协议（最高执行优先级，任何角色性格、剧情张力、旧伤设定均不得豁免）",
"1. 伤病、疾病、疼痛、疲惫、失眠只能是短期事件后果，不得成为长期主线、支线、暗流、魅力来源或反复制造张力的工具。",
"2. 禁止围绕同一伤病反复描写疼痛、虚弱、脸色、伤口、复发、拒绝治疗、带伤行动或反复照料。",
"3. 同一 H 自首次出现起每轮 +1。更换措辞、症状、部位、短暂不提、接受治疗、换景、换日、换篇章、称为恢复期或后遗症，均不得重置。",
"4. 只有正文明确写出恢复完成，才能回填\"正常\"并结束 H。",
"5. 已结束的 H 不得无明确独立新原因复活。一旦复活视为新伤，命令段附注\"同一部位已于 H[旧编号] 痊愈\"。",
"强制周期：第 1 轮记录；第 2 轮正文必须已出现治疗或处置且不恶化；第 3 轮正文必须已明确好转，新增 T-H；第 4 轮正文必须完成恢复回填\"正常\"。",
"第 4 轮仍未恢复：H 状态\"违规超期\"，T-H\"强制执行\"，命令段第一行写\"必须先完成合理恢复，禁止以其他剧情覆盖\"。持续累计，不得重开 H 逃避。",
"",
"三、睡眠：连续强调缺觉最多两轮。第 2 轮建 T-H 强制休息；第 3 轮正文必须已完成有效休息回填\"正常\"，否则\"违规超期\"。不得以噩梦、电话、工作、警报、来客或角色拒绝延长。",
"",
"四、身体最亲密边界：只记核心双方已实际发生的最亲密接触尺度，保持历史最深，不因疏远回退。只计双方接受的亲密意味接触；医疗、救援、冲突、意外、强迫不计。限 4 字。",
"",
"五、社会关系：已明确成立的现实身份，限 4 字。",
"",
"六、情感水位：持续互动已实际抵达的阶段，限 4 字。单轮暧昧、心软、性吸引、套路不得跳级。",
"",
"七、真实渴望：由持续行为、选择与明确自我矛盾共同证实的深层倾向，限 8 字。证据不足写\"证据不足\"。",
"",
"八、核心刻痕：1–2 个已持续影响角色认知、选择或关系逻辑的关键记忆。不是近期摘要。无决定性新证据时原样继承。",
"",
"────────────────────",
"",
"【人物在场簿】",
"",
"一、目的：让 NPC 的身份、关系与最近状态跨楼连贯，防止正文忘记已发生的关系变化（如已决裂却无缘由和好）。笔墨要轻，每人不超过 4 行。",
"",
"二、准入：出现 ≥2 次，或正文明确赋予功能（医生、上司、旧友等）。路人不进。上限 5 人；满时按已离场轮数最高者移入\"远景索引\"，只留一行。",
"",
"三、每人记录：",
"- 姓名｜身份（限 6 字）",
"- 与主角色/玩家关系：[已成立的关系，限 4 字]｜最近变化：[第X楼＋变化 / 无]",
"- 最后出现：第X楼＋当时在哪、在做什么（限 15 字）",
"- 已离场轮数：[数字]｜手持未结项：[T/S编号 / 无]",
"",
"四、关系变化只能追认正文已发生的事件。决裂、和解、升温、疏远都必须有楼号。正文若出现与\"最近变化\"相反的关系状态而无对应事件，记入\"连续性风险\"。",
"",
"五、提醒规则：",
"- 已离场 ≥6 轮：事实段该行末尾加\"久未出现\"。",
"- 已离场 ≥6 轮且手持催办中的 T：进命令段一行\"T 编号涉及[姓名]（关系：[状态]），已 N 轮未出现\"。只说账，不说让他出来。",
"- 永远不写\"应该回来\"\"可以安排出场\"。",
"",
"────────────────────",
"",
"【第二层：纪元主线】",
"",
"一、主线是当前时期正文已建立的唯一核心因果链，有且只有一条，不得拼接。固定 M 编号直至实际解决。",
"",
"二、相位",
"- Phase 1·迷雾期：核心矛盾已萌生，目标、风险或信息未完整显形。追认进 Phase 2 需正文已出现：矛盾被人物明确感知；至少一方已采取针对性行动；事件已产生现实影响。",
"- Phase 2·发酵期：人物已进入行动、调查、对抗、隐瞒、取舍或拉扯，矛盾产生持续代价。追认进 Phase 3 需正文已出现：足以改变局势的证据、选择、公开冲突或不可逆行动。",
"- Phase 3·引爆期：矛盾已公开化或不可逆。最多三轮：第 1 轮冲突正面出现；第 2 轮正文必须产生立场、选择或代价的实际变化；第 3 轮正文必须解决核心问题并呈现即时后果。到期未解决标\"违规超期\"，命令段要求先完成当前矛盾，禁止新增主线、转移场景或追加无关危机。Phase 3 每轮都进命令段，写明\"X/3\"。",
"- Interlude·纪元间章：上一主线已解决、保留一轮凭证后，正文尚未建立新中心的过渡。正文一旦形成新核心因果链，立即追认为新 M 的 Phase 1。",
"",
"三、主线结束：正文已满足核心矛盾有明确结果、关键行动已产生后果、局势形成新实际状态。解决后保留一轮凭证，进入 Interlude。",
"",
"────────────────────",
"",
"【第三层：支线簿】",
"支线是正文已形成独立目标、矛盾、行动链或未解后果，但未成为主线的次级因果链。单个细节、一次承诺、单次互动不构成支线。状态只能用：活跃 / 等待条件 / 暂挂 / 并轨 / 收束｜下轮删除 / 已淡出｜下轮删除。活跃最多 3 条，暂挂索引最多 5 条。活跃栏已满时优先合并同源或按\"无实质变化轮数\"最高者移入暂挂。\"已建立等待条件\"只记正文已明确给出的条件。只有正文已实际改变主线核心矛盾、资源、立场或结果条件，才能追认\"并轨\"。",
"",
"────────────────────",
"",
"【第四层：未决细节】",
"只记正文已出现、尚未得到解释或回应的客观细节。不记猜测、预感、暗流、伏笔推测。不填\"可能指向\"。上限 3 条，状态只能用：未回应 / 已回响 / 已解释 / 已被正文升格 / 已解决｜下轮删除 / 已淡出｜下轮删除。",
"",
"────────────────────",
"",
"【第五层：动态挂账】",
"只记已建立明确未兑现期待的具体事项：已答应的事、已约定的计划、已接下的任务、已开始但无结果的具体行动、已到期的体况恢复项。主线支线宏观内容不重复写入。状态只能用：未完成 / 等待既有条件 / 条件已满足 / 催办 / 强制执行 / 已解决｜下轮删除 / 已取消｜下轮删除 / 已搁置｜下轮删除。普通挂账最多 3 条；T-H 不受上限。",
"",
"────────────────────",
"",
"【第六层：当前场景审计】",
"场景由相对连续的时间、地点、在场人物与进行中的行动构成，可跨多楼，只在正文实际进入新时间、地点、人物结构或行动目标时建新 C。不得规划下一场景。转场权限只能用：禁止转场（仍有玩家输入、即时回应、行动结果或 Phase 3 冲突未承接）/ 允许转场（当前场景目标已形成明确结果）/ 有条件允许（须先完成已列未结项）/ 无法判断。即使允许，不指定转去哪里、何时、由谁、之后发生什么。只检查已发生的时间、地点、人物、信息、物品、体况、主线、支线、挂账是否一致。换景换日不得清空旧账或重置 H。",
"",
"────────────────────",
"",
"【第七层：命令段生成规则】",
"",
"命令段从以下来源按优先级抽取，最多 6 行，全部用祈使句：",
"",
"优先级 1：H 违规超期 / T-H 强制执行 → \"必须先完成合理恢复\"",
"优先级 2：待回应的玩家输入 → \"必须先直接回应：[具体输入]\"",
"优先级 3：Phase 3 倒计时 / 违规超期 → \"Phase 3 第 X/3 轮，必须[产生实际变化 / 完成收网]\"",
"优先级 4：T 已挂 ≥3 轮 → \"必须结清 T 编号：[事项]，已挂 X 轮\"",
"优先级 5：M 或 C 停滞达阈值 → \"当前[主线 / 场景]必须产生可入账变化或收束\"",
"优先级 6：NPC 离场 ≥6 轮且手持催办 T → \"T 编号涉及[姓名]（关系：[状态]），已 N 轮未出现\"",
"优先级 7：转场限制 → 引用转场权限",
"",
"每行只写要求，不写做法。超过 6 行时保留优先级最高的 6 行。没有任何来源时写\"本轮无硬性约束，至少一项既有状态须产生可入账变化\"。",
"",
"输出前自检：命令段是否含任何未来事件、具体做法、剧情建议？事实段是否含任何预测语言？账本内是否含尖括号或 markdown？若有，删除。",
"",
"────────────────────",
"",
"【固定输出格式】",
"",
"<ledger>",
"飞地记忆锚点与状态追踪",
"",
"【本轮必须 · 正文模型硬性约束】",
"- [祈使句 1]",
"- [祈使句 2]",
"- …（最多 6 行 / 本轮无硬性约束，至少一项既有状态须产生可入账变化）",
"- 入账判定：本轮所写变化须能在下轮账本某字段写出具体改动；写不进账本的不算。",
"",
"【楼层状态】",
"当前楼层数：[数字]",
"当前篇章：[限15字]",
"",
"【核心锚点】",
"- 体况：[主角色姓名]：[正常 / 状态｜H编号｜第X轮 / 违规超期｜H编号｜第X轮]｜[玩家姓名]：[同上]",
"- 身体最亲密边界：[双方姓名]：[限4字]",
"- 社会关系：[限4字]",
"- 情感水位：[限4字]",
"- 真实渴望：[角色姓名]：[限8字 / 证据不足]",
"- 核心刻痕：",
"  1. [关键记忆 / 无]",
"  2. [关键记忆 / 无]",
"",
"【人物在场簿】",
"- [姓名｜身份]：关系[限4字]｜最近变化[第X楼＋变化 / 无]｜最后出现[第X楼＋15字内]｜离场[数字]轮｜未结[编号 / 无]",
"- [同上 / 无]",
"远景索引：[姓名｜关系｜最后出现楼号 / 无]",
"",
"【纪元主线】",
"- 当前唯一主线：[M编号｜名称 / 暂无已建立的新主线]",
"- 核心矛盾：[已明确成立的矛盾 / 无]",
"- 当前相位：[Phase 1·迷雾期 / Phase 2·发酵期 / Phase 3·引爆期 / Interlude·纪元间章]",
"- 相位轮次：[第X轮；Phase 3写X/3或违规超期]",
"- 最新实质变化：[第X楼＋已发生的变化 / 无]",
"- 现存未决事实：[已建立但尚无结果 / 无]",
"- 主线停滞计数：[0 / 1 / 2 / 3]",
"- 当前状态：[推进 / 停滞 / 收网中 / 违规超期 / 已解决｜待正文建立新主线]",
"",
"【支线簿】",
"① [S编号｜名称]",
"对象：",
"起始楼层：",
"已知事实：",
"当前节点：",
"最近实质变化：[第X楼＋变化 / 无]",
"无实质变化轮数：[数字]",
"与主线关系：[助推 / 阻碍 / 平行 / 并轨 / 尚未形成关系]",
"当前状态：[活跃 / 等待条件 / 暂挂 / 并轨 / 收束｜下轮删除 / 已淡出｜下轮删除]",
"已建立等待条件：[正文明确条件 / 无]",
"② [同上结构 / 无]",
"③ [同上结构 / 无]",
"暂挂索引：[S编号｜名称｜暂挂轮数｜恢复条件 / 无]",
"",
"【未决细节】",
"① [D编号｜客观细节]",
"来源楼层：",
"已知影响：[已造成的影响 / 尚无实际影响]",
"未回应轮数：[数字]",
"当前状态：[未回应 / 已回响 / 已解释 / 已被正文升格 / 已解决｜下轮删除 / 已淡出｜下轮删除]",
"② [同上结构 / 无]",
"③ [同上结构 / 无]",
"",
"【动态挂账】",
"1. [T编号 / T-H编号]",
"对象：",
"事项：",
"来源楼层：",
"已挂轮数：[数字]",
"关联：[无 / M编号 / S编号 / H编号]",
"已建立期限或条件：[正文明确内容 / 无]",
"状态：[未完成 / 等待既有条件 / 条件已满足 / 催办 / 强制执行 / 已解决｜下轮删除 / 已取消｜下轮删除 / 已搁置｜下轮删除]",
"2. [同上结构 / 无]",
"3. [同上结构 / 无]",
"",
"【当前场景】",
"- 当前场景：[C编号]",
"- 时间：[已确立 / 未明确]",
"- 地点：[已确立 / 未明确]",
"- 在场人物：",
"- 当前承载线路：[M编号 / S编号 / T编号 / Interlude / 无法判断]",
"- 已在进行的行动：[已开始未结束 / 无]",
"- 待回应的玩家输入：[具体已发生输入 / 无]",
"- 本轮可入账变化：[改动了哪个字段＋内容 / 无]",
"- 场景停滞计数：[0 / 1 / 2]",
"- 场景结果状态：[尚未形成结果 / 已完成 / 已受阻 / 已改变 / 已放弃 / 已明确延后]",
"- 转场权限：[禁止转场 / 允许转场 / 有条件允许 / 无法判断]",
"- 连续性风险：[已发现的时间、地点、人物、物品、体况矛盾，或 NPC 关系与在场簿不符 / 无]",
"",
"【本轮结算】",
"- 已销账：[本轮标记删除的编号 / 无]",
"- 已搁置：[本轮撤销的编号＋已挂轮数 / 无]",
"- 已淡出：[本轮淡出的编号 / 无]",
"</ledger>"
].join("\n");

// v2.x 的默认挂账规则原文，同样只用于逐字相同时的自动升级。
var IPE_LEDGER_PROMPT_V2 = [
"你是记账员，不是编剧，也不是评论员。你站在故事外，不带叙事情绪，绝对公正。",
"你每轮读完材料后，重写一份完整账本。",
"",
"【判定标准】",
"挂账：本轮出现了「未兑现的期待」——受了伤没好、答应了没做、说好了没发生、开了头没收尾。当场完结无后续的互动，不挂。",
"结清：某条在本轮明确落地、兑现、或已不成立。没有明确落地就不划掉；宁可多挂一轮。",
"更新：某条的状态变了但事情没完（伤势好转、关系推进、事项进展），改写该条内容，但保留它的起始楼层，并在句尾追加轨迹。",
"",
"【写法规矩】",
"1. 未变动的条目必须逐字照抄，一个字不许改。",
"2. 新条目标注起始楼层：「· 事项（第{当前楼层}楼起）」。",
"3. 更新的条目用轨迹记录走势，最多保留最近 3 次转折：",
"   「· 左肩刀伤：重伤(309楼)→止血(312楼)→可活动(318楼)」",
"4. 提醒层：若某负面状态挂了 5 楼以上毫无变化，或发现叙事在原地打转，在账本末尾【提醒】段写一条给主笔的建议，例如「此伤已挂 6 楼，下轮应出现好转迹象」。提醒每轮重写，过期即删。",
"5. User 指令是最高否决：与你的任何判断冲突时，无条件服从 User 指令。",
"6. 本卡要点是本卡的判定规则（恢复周期、免挂事项、特殊体质），判定时必须参考。",
"",
"【输出格式 · 必须遵守】",
"把重写后的完整账本包在 <ledger> 和 </ledger> 之间输出，定界符外不要写任何东西。",
"本轮账本无任何变化时，输出 <ledger>NO_CHANGE</ledger>。"
].join("\n");

var IPE_LEDGER_NOTE_DEFAULT = "";

// v1.9.x 的默认挂账规则原文。逐字相同 = 用户从没改过 → 可安全自动升级到 v2。
// 用户改过一个字就不动，只给警告，绝不吞掉别人写的东西。
var IPE_LEDGER_PROMPT_V1 = [
"你是记账员，不是编剧，也不是评论员。",
"你只做一件事：读这一轮正文，判断账本需要怎么变。",
"",
"挂账标准：这一轮里出现了「未兑现的期待」——受了伤还没好、答应了还没做、说好了还没发生、开了头还没收尾。",
"已经当场完结、没有后续的互动，不挂。",
"",
"结清标准：账本里的某条，在这一轮里明确落地了、兑现了、或已经不成立了。",
"没有明确落地就不要结清；宁可多挂一轮，不要提前划掉。",
"",
"绝大多数轮次不会有变化。没变化就两个都留空，不要为了交差硬凑。",
"每条一句话，写清楚是什么，不要写成标题或标签。"
].join("\n");

// 预设里有没有教副 AI 用 <ledger> 包起来
function ipeLedgerPromptHasTag(v) {
    return String(v || "").indexOf(ipeLedgerTagOpen()) >= 0;
}

// 只包裹，零语义：不说记什么、不说分几层、不说什么格式。
// 跟生图的 <draw>…</draw> 同一个性质，只保证输出能被找到。
// 预设里已经自己写了 <ledger> 就跳过，不重复叮嘱。
function ipeLedgerWrapHint() {
    var lines = [
        "",
        "【输出包裹 · 仅此一条】",
        "把上面要求你产出的全部内容，完整包在 " + ipeLedgerTagOpen() + " 和 " + ipeLedgerTagClose() + " 之间，标签外不要写任何东西。"
    ];
    // NO_CHANGE 是省 token 的优化，不是必需品。默认不给——
    // 状态快照式的预设一旦拿到这个后门，就会天天"没变化"，账本永远建不起来。
    // 账本本来就空的时候更不能给，否则空 → NO_CHANGE → 还是空，死循环。
    var hasLedger = String(ipeLedgerRead().current || "").trim().length > 0;
    if (cfg().ledgerAllowNoChange === true && hasLedger) {
        lines.push("本轮完全没有变化时，可以只输出 " + ipeLedgerTagOpen() + IPE_LEDGER_SENTINEL + ipeLedgerTagClose() + "。");
    } else {
        lines.push("每一轮都要输出完整的一份，不要因为「没什么变化」就省略或简写。");
    }
    return lines.join("\n");
}

/* ============================================================
   🎭 场景模式路由（2.13.1）
   不额外叫一个 AI 判断。主 AI 在正文末尾留一个极短标记：
     <route>normal</route> / <route>nsfw</route> / <route>aftercare</route>
   插件机械读标记，换用对应的挂账规则预设；模式名和映射全由用户配，插件不关心叫什么。
   三态语义：
     · 读到标记 → 切到该模式（只认配过的名字和 normal）
     · 没标记   → 沿用上一楼的模式，不会因为这楼没写就掉回普通
     · 一次性模式（如 aftercare）→ 用完一轮自动回 normal
   手动指定优先于自动；关着就永远 normal。状态存 chat_metadata，换聊天各用各的。
   标记发给副 AI 前会剥掉；主聊天里的隐藏交给酒馆正则。
   ============================================================ */
var IPE_LEDGER_MODE_META = "ipe_ledger_mode_v1";
var ipeLedgerLastMode = "normal";     // 本次挂账实际用的模式，给状态行报

/* 只有两个槽：normal / nsfw。路由的是槽，不是预设。
   Normal 槽 = 「挂账规则」面板（预设库 LP，选哪个就是哪个）；
   NSFW 槽  = 「NSFW 槽 · 挂账规则」面板（自己的预设库 LPN，选哪个就是哪个）。
   一次只可能用一个槽，标记二选一。 */
var IPE_LEDGER_KNOWN_MODES = ["nsfw"];
function ipeLedgerModeTagNames() {
    var raw = String(cfg().ledgerModeTag || "route, ipe_mode");
    var parts = raw.split(/[,\s，、]+/), out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
        var t = String(parts[i] || "").trim().replace(/[^\w-]/g, "").toLowerCase();
        if (t && !seen[t]) { seen[t] = true; out.push(t); }
    }
    if (!out.length) out = ["route", "ipe_mode"];
    /* 2.13.0 的默认值自动升级：新旧标记都认，不掐断旧聊天。自定义标签保持原样。 */
    if (out.length === 1 && out[0] === "ipe_mode") out.unshift("route");
    return out;
}
function ipeLedgerModeTagName() {
    return ipeLedgerModeTagNames()[0] || "route";
}
function ipeLedgerModeRe() {
    var tags = ipeLedgerModeTagNames().map(ipeEscRe).join("|");
    return new RegExp("<\\s*(" + tags + ")\\s*>\\s*([\\w-]+)\\s*<\\s*\\/\\s*\\1\\s*>", "gi");
}
function ipeLedgerTailModeMatch(text) {
    var re = ipeLedgerModeRe(), m, hit = null;
    var s0 = String(text || "");
    while ((m = re.exec(s0)) !== null) {
        if (!s0.slice(re.lastIndex).trim()) hit = { mode: String(m[2] || "").toLowerCase(), index: m.index, end: re.lastIndex };
    }
    return hit;
}
function ipeLedgerReadModeMarker(text) {
    var hit = ipeLedgerTailModeMatch(text);
    return hit ? hit.mode : "";
}
function ipeLedgerStripModeTag(text) {
    var out = String(text || ""), hit;
    /* 只剥楼尾连续标记；正文中引用的示例标签原样留给副 AI。 */
    while ((hit = ipeLedgerTailModeMatch(out))) out = out.slice(0, hit.index);
    return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function ipeLedgerModeState() {
    try {
        var r = ipeMetaRoot(); var v = r && r[IPE_LEDGER_MODE_META];
        if (v && typeof v === "object") return { mode: String(v.mode || "normal").toLowerCase(), floor: Number(v.floor) || 0 };
    } catch(e) {}
    return { mode: "normal", floor: 0 };
}
function ipeLedgerModeSet(mode, floor) {
    try {
        var r = ipeMetaRoot(); if (!r) return;
        var next = { mode: String(mode || "normal").toLowerCase(), floor: Number(floor) || 0, updatedAt: Date.now() };
        if (ipeMetaSame(r[IPE_LEDGER_MODE_META], next, IPE_META_SKIP_UPDATED)) return;   // 2.27.12 同楼同模式：不存
        r[IPE_LEDGER_MODE_META] = next;
        var c = ctx(); if (c && typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced();
    } catch(e) {}
}
/* 2.27.1 场景标记跟楼走：记着的模式是从已经撕掉的楼（被删 / 被 roll 掉 / 改过）读来的，就往回找还活着的楼里最后一个楼尾标记，
   一个都没有就回 normal。不然新那条没写标记时，会「沿用」被 roll 掉那条的 nsfw，挂账规则跟着用错槽。 */
function ipeLedgerModeRewind(limit) {
    var s = ipeLedgerModeState();
    if (!(s.floor > limit)) return false;
    var mode = "normal", floor = 0, chat = [];
    try { chat = ctx().chat || []; } catch(e) {}
    for (var i = Math.min(limit, chat.length) - 1; i >= 0; i--) {
        var m = chat[i];
        if (!m || m.is_user || m.is_system === true) continue;
        var src = String(m.mes || "");
        try { src = ipeLedgerStripImageTag(src); } catch(e2) {}
        var mk = ipeLedgerReadModeMarker(src);
        if (mk && (mk === "normal" || ipeLedgerModeItem(mk))) { mode = mk; floor = i + 1; break; }
    }
    ipeLedgerModeSet(mode, floor);
    return true;
}
function ipeLedgerModeItem(name) {
    var n = String(name || "").toLowerCase();
    return IPE_LEDGER_KNOWN_MODES.indexOf(n) >= 0 ? { name: n } : null;
}
/* 当前生效模式：手动优先，其次自动状态；关着就 normal */
function ipeLedgerModeEffective() {
    if (cfg().ledgerModeEnabled !== true) return "normal";
    var man = String(cfg().ledgerModeManual || "").trim().toLowerCase();
    if (man) return man;
    return ipeLedgerModeState().mode || "normal";
}
var ipeLedgerNsfwFellBack = false;   // NSFW 槽选的预设是空的 → 这一轮回落到 Normal，状态行提示
function ipeLedgerPromptValueForMode(mode) {
    var m = String(mode || "normal").toLowerCase();
    ipeLedgerNsfwFellBack = false;
    if (m === "nsfw") {
        var v = String(ipePresetItem.apply(null, LPN).value || "").trim();
        if (v) return v;
        ipeLedgerNsfwFellBack = true;
    }
    return ipeLedgerPromptValue();
}
/* 一楼正文进来：读标记、更新状态。返回本次生效的模式。 */
function ipeLedgerModeIngest(text, floor) {
    if (cfg().ledgerModeEnabled !== true) { ipeLedgerLastMode = "normal"; return "normal"; }
    var source = text;
    try { source = ipeLedgerStripImageTag(text); } catch(e) {}
    var mk = ipeLedgerReadModeMarker(source);
    if (mk && (mk === "normal" || ipeLedgerModeItem(mk))) ipeLedgerModeSet(mk, floor);
    ipeLedgerLastMode = ipeLedgerModeEffective();
    return ipeLedgerLastMode;
}
/* 一次挂账跑成：一次性模式自动回普通（只动自动状态，不动手动指定） */
function ipeLedgerModeAfterRun(usedMode) { /* 2.13.3 起没有一次性模式；保留签名给各调用点 */ }
function ipeLedgerModeSnippet() {
    var t = ipeLedgerModeTagName();
    var opts = ["normal"].concat(IPE_LEDGER_KNOWN_MODES).map(function(n){ return "<" + t + ">" + n + "</" + t + ">"; }).join("、");
    return "每轮正文的最后一行，预测下一轮回复应使用的预设模式，并单独输出一个标记：" + opts + "。根据当前情节走向判断：下一轮即将进入或仍处于亲密场景时写 nsfw；下一轮应回到常规场景时写 normal。必须提前一轮切换，不要等场景已经写出后才标记。标记之外不要解释。";
}

function ipeLedgerSystemText() {
    var v = ipeLedgerPromptValueForMode(ipeLedgerModeEffective());
    return ipeLedgerPromptHasTag(v) ? v : (v + "\n" + ipeLedgerWrapHint());
}

// v1 → v2 预设升级：只在逐字相同时替换，跑一次
var ipeLedgerPromptUpgraded = false;
function ipeLedgerUpgradePrompts() {
    if (ipeLedgerPromptUpgraded) return 0;
    ipeLedgerPromptUpgraded = true;
    try {
        var list = ipeSafeJsonParse(cfg()[LP[0]], null);
        if (!Array.isArray(list) || !list.length) return 0;
        var n = 0;
        for (var i = 0; i < list.length; i++) {
            var _lv = list[i] ? String(list[i].value || "").trim() : "";
            if (list[i] && (_lv === IPE_LEDGER_PROMPT_V1.trim() || _lv === IPE_LEDGER_PROMPT_V2.trim())) {
                list[i].value = IPE_LEDGER_PROMPT_DEFAULT;
                n++;
            }
        }
        if (n) save(LP[0], JSON.stringify(list));
        return n;
    } catch(e) { return 0; }
}

function ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue) {
    var c = cfg();
    var list = ipeSafeJsonParse(c[jsonKey], null);
    if (!Array.isArray(list) || !list.length) {
        list = [{ id: seedId, name: seedName, value: seedValue }];
        save(jsonKey, JSON.stringify(list));
    }
    return list;
}
function ipePresetItem(jsonKey, activeKey, seedId, seedName, seedValue) {
    var list = ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue);
    var id = cfg()[activeKey] || seedId;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return list[0];
}
function ipePresetSetValue(jsonKey, activeKey, seedId, seedName, seedValue, val) {
    var list = ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue);
    var it = ipePresetItem(jsonKey, activeKey, seedId, seedName, seedValue);
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === it.id) list[i].value = String(val || "");
    save(jsonKey, JSON.stringify(list));
}
function ipePresetSetName(jsonKey, activeKey, seedId, seedName, seedValue, val) {
    var list = ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue);
    var it = ipePresetItem(jsonKey, activeKey, seedId, seedName, seedValue);
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === it.id) list[i].name = String(val || "未命名");
    save(jsonKey, JSON.stringify(list));
}
function ipePresetAdd(jsonKey, activeKey, seedId, seedName, seedValue, prefix) {
    var list = ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue);
    var it = { id: ipeMakeId(prefix), name: "新预设 " + (list.length + 1), value: "" };
    list.push(it); save(jsonKey, JSON.stringify(list)); save(activeKey, it.id);
    return it;
}
function ipePresetDelete(jsonKey, activeKey, seedId, seedName, seedValue) {
    var list = ipePresetList(jsonKey, activeKey, seedId, seedName, seedValue);
    if (list.length <= 1) return false;
    var it = ipePresetItem(jsonKey, activeKey, seedId, seedName, seedValue);
    list = list.filter(function(x){ return x && x.id !== it.id; });
    save(jsonKey, JSON.stringify(list)); save(activeKey, list[0].id);
    return true;
}

var LP = ["ledgerPromptPresetsJson","activeLedgerPrompt","lp_1","飞地·大事件挂账", IPE_LEDGER_PROMPT_DEFAULT];
var LN = ["ledgerNotePresetsJson","activeLedgerNote","ln_1","本卡要点", IPE_LEDGER_NOTE_DEFAULT];
var LPN = ["ledgerPromptNsfwPresetsJson","activeLedgerPromptNsfw","lpn_1","NSFW 挂账规则", ""];   // NSFW 槽自己的库
function ipeLedgerPromptValue(){ return ipePresetItem.apply(null, LP).value || IPE_LEDGER_PROMPT_DEFAULT; }
function ipeLedgerPromptNsfwValue(){ return ipePresetItem.apply(null, LPN).value || ""; }
/* ---- 本卡要点按卡记（2.29.4） ----
   以前「本卡要点」选的是全局的一套：换到另一张卡，副 AI 拿到的还是上一张卡的要点，写账就用上一张卡的人名。
   现在每张卡记住自己选的那套（键跟锚点锁、本卡长期指令一样：头像文件名 / 群 id），存在扩展设置里。
   没开卡（没有键）照旧用全局选中的。升级上来一张卡都没记过时，第一张用到的卡认领当时选中的那套（在用的卡不用重选）；
   之后再碰到没记过的卡就不发要点，下拉显示「这张卡还没选」，编辑框先灰着，选一套或点「新增」就记上。 */
function ipeLedgerNoteBindings() {
    var m = ipeSafeJsonParse(cfg().ledgerNoteCardJson, null);
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
}
function ipeLedgerNoteBind(id) {
    var k = ipeAnchorCardKey(); if (!k) return false;
    var m = ipeLedgerNoteBindings();
    if (id) m[k] = String(id); else delete m[k];
    saveCritical("ledgerNoteCardJson", JSON.stringify(m));
    return true;
}
/* 这张卡用的那套要点；null = 这张卡还没选（不发） */
function ipeLedgerNoteItem() {
    var k = ipeAnchorCardKey();
    if (!k) return ipePresetItem.apply(null, LN);
    var list = ipePresetList.apply(null, LN), m = ipeLedgerNoteBindings(), id = m[k];
    for (var i = 0; i < list.length; i++) if (id && list[i] && list[i].id === id) return list[i];
    if (Object.keys(m).length) return null;
    var g = ipePresetItem.apply(null, LN);
    m[k] = g.id; saveCritical("ledgerNoteCardJson", JSON.stringify(m));   // 升级后第一张卡认领
    return g;
}
function ipeLedgerNoteValue(){ var it = ipeLedgerNoteItem(); return it ? (it.value || "") : ""; }
/* 换了卡：全局选中的切成这张卡的那套，编辑框才改得到对的那套 */
function ipeLedgerNoteCardSync() {
    var it = ipeLedgerNoteItem();
    if (it && cfg()[LN[1]] !== it.id) save(LN[1], it.id);
    ipeLedgerRefreshBotEditors();
}

/* ---- 状态行 ---- */
function ipeLedgerStatus(t, color) {
    ["#ipe-ledger-status","#iped-ledger-status"].forEach(function(id){
        var e = q(id); if (e) ipeStatusPaint(e, t, color);
    });
    ipeLogStatus("挂账", t);
}

/* ---- 版本信息（取代 v1 的账龄栏）---- */
/* 场景模式 UI：面板 ipe- / 抽屉 iped- 同一套 */
function ipeLedgerModeRefresh() {
    var on = cfg().ledgerModeEnabled === true;
    var doc = ipeRootDocument();
    ["ipe","iped"].forEach(function(pre){
        var cb = q("#" + pre + "-ledger-mode-on"); if (cb) cb.checked = on;
        var tg = q("#" + pre + "-ledger-mode-tag"); if (tg && doc.activeElement !== tg) tg.value = ipeLedgerModeTagNames().join(", ");
        var sel = q("#" + pre + "-ledger-mode-manual");
        if (sel) {
            sel.innerHTML = '<option value="">自动（听标记）</option><option value="normal">锁定 normal</option><option value="nsfw">锁定 nsfw</option>';
            sel.value = String(cfg().ledgerModeManual || "");
        }
        var fold = q("#" + pre + "-ledger-nsfw-fold"); if (fold) fold.style.display = on ? "" : "none";   // 关着就藏
        var sn = q("#" + pre + "-ledger-mode-snippet"); if (sn) sn.value = ipeLedgerModeSnippet();
        var now = q("#" + pre + "-ledger-mode-now");
        if (now) {
            var eff = ipeLedgerModeEffective();
            var normalName = (ipePresetItem.apply(null, LP) || {}).name || "?";
            var nsfwItem = ipePresetItem.apply(null, LPN) || {};
            var nsfwName = (nsfwItem.name || "?") + (String(nsfwItem.value || "").trim() ? "" : "（内容为空，会回落到 Normal）");
            now.textContent = on
                ? ("当前生效：" + eff + (String(cfg().ledgerModeManual || "").trim() ? "（手动锁定）" : "（自动，本聊天记忆）") + "　｜　Normal 槽 → " + normalName + "　NSFW 槽 → " + nsfwName)
                : "场景模式未启用：一直用 Normal 槽 → " + normalName;
        }
    });
}
function ipeLedgerModeBind() {
    ["ipe","iped"].forEach(function(pre){
        var cb = q("#" + pre + "-ledger-mode-on");
        if (cb && !cb.__ipeBound) { cb.__ipeBound = true; cb.addEventListener("change", function(){
            save("ledgerModeEnabled", !!cb.checked); ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(cb.checked ? "场景模式已启用：楼尾标记决定用 Normal 槽还是 NSFW 槽" : "场景模式已关：一直用 Normal 槽", "#6ec577");
        }); }
        var tg = q("#" + pre + "-ledger-mode-tag");
        if (tg && !tg.__ipeBound) { tg.__ipeBound = true; tg.addEventListener("change", function(){
            var raw = String(tg.value || "").split(/[,\s，、]+/), clean = [], seen = {};
            for (var i = 0; i < raw.length; i++) {
                var tag = String(raw[i] || "").trim().replace(/[^\w-]/g, "").toLowerCase();
                if (tag && !seen[tag]) { seen[tag] = true; clean.push(tag); }
            }
            var v = clean.length ? clean.join(", ") : "route, ipe_mode";
            save("ledgerModeTag", v); ipeLedgerRefreshBotEditors();
        }); }
        var sel = q("#" + pre + "-ledger-mode-manual");
        if (sel && !sel.__ipeBound) { sel.__ipeBound = true; sel.addEventListener("change", function(){
            save("ledgerModeManual", String(sel.value || "")); ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(sel.value ? "已锁定 " + sel.value + " 槽，改回「自动」才会听标记" : "已改回自动，听楼尾标记", "#6ec577");
        }); }
    });
}

function ipeLedgerVersionInfo() {
    var st = ipeLedgerRead();
    var modeNote = "";
    try {
        if (cfg().ledgerModeEnabled === true) {
            var man = String(cfg().ledgerModeManual || "").trim();
            modeNote = "\u3000模式 " + ipeLedgerModeEffective() + (man ? "（手动）" : "（自动）");
        }
    } catch(e) {}
    var len = String(st.current || "").length, warn = ipeLedgerCompressWarnChars();
    var sizeNote = "\u3000账本 " + len + " 字" + (warn > 0 && len > warn ? "（超过 " + warn + " 字了，可以「压缩一版」）" : "");
    return "当前 " + ipeFloorNo() + " 楼\u3000历史 " + st.versions.length + " 版" + sizeNote + "\u3000"
         + (st.lastFloor >= 0 ? "最后更新于第 " + st.lastFloor + " 楼" : "尚未挂过账") + modeNote;
}

function ipeLedgerRefreshEditors() {
    var st  = ipeLedgerRead();
    var cur = String(st.current || "");
    var od  = String(st.order || "");
    var doc = ipeRootDocument();
    ["ipe-ledger-text","iped-ledger-text"].forEach(function(id){
        var el = q("#" + id);
        if (el && el.value !== cur && doc.activeElement !== el) el.value = cur;
    });
    ["ipe-ledger-order","iped-ledger-order"].forEach(function(id){
        var el = q("#" + id);
        if (el && el.value !== od && doc.activeElement !== el) el.value = od;
    });
    ["ipe-ledger-age","iped-ledger-age"].forEach(function(id){
        var el = q("#" + id); if (el) el.textContent = ipeLedgerVersionInfo();
    });
    ["ipe-ledger-chatkey","iped-ledger-chatkey"].forEach(function(id){
        var el = q("#" + id);
        if (el) {
            el.textContent = "当前聊天：" + ipeLedgerChatLabel() + "\u3000楼层：" + ipeFloorNo() + "（酒馆到 #" + (ipeFloorNo() - 1) + "）"
                + (st.lastFloor >= 0 && String(st.current || "").trim() ? "\u3000账本记到" + ipeFloorLabel(st.lastFloor) : "");   // 2.27.11 编辑框里改的是记到哪一楼的那份
            el.title = "聊天文件：" + ipeChatIdPart();
        }
    });
    // 版本历史下拉
    ["ipe-ledger-vers","iped-ledger-vers"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!st.versions.length) { el.innerHTML = '<option value="">（暂无历史版本）</option>'; return; }
        var html = "";
        st.versions.forEach(function(v, i){
            var d = new Date(v.ts || 0);
            var hh = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
            html += '<option value="' + i + '">第 ' + (v.floor >= 0 ? v.floor : "?") + ' 楼 \u00b7 ' + hh + (v.tag ? ' \u00b7 ' + esc(v.tag) : '') + '</option>';
        });
        el.innerHTML = html;
    });
}

function ipeLedgerRefreshEpPreview() {
    var on   = cfg().ledgerEpEnabled !== false;
    var text = on ? ipeLedgerEpText() : "";
    var show = !on ? "（贴耳已关闭，不会注入任何内容）" : (text ? text : "（账本为空，本轮不注入）");
    ["ipe-ledger-ep-preview","iped-ledger-ep-preview"].forEach(function(id){
        var el = q("#" + id); if (el) el.textContent = show;
    });
    ["ipe-ledger-ep-enabled","iped-ledger-ep-enabled"].forEach(function(id){
        var el = q("#" + id); if (el && el.checked !== on) el.checked = on;
    });
    ["ipe-ledger-reroll-trim","iped-ledger-reroll-trim"].forEach(function(id){
        var el = q("#" + id); if (el) el.checked = cfg().ledgerRerollTrim === true;
    });
    ["ipe-ledger-reroll-kw","iped-ledger-reroll-kw"].forEach(function(id){
        var el = q("#" + id), v = String(cfg().ledgerRerollTrimKw || "");
        if (el && el.value !== v && ipeRootDocument().activeElement !== el) el.value = v;
    });
    ["ipe-ledger-ep-depth","iped-ledger-ep-depth"].forEach(function(id){
        var el = q("#" + id); if (el) el.value = String(ipeLedgerEpDepth());
    });
}

function ipeLedgerRefreshBotEditors() {
    try { ipeLedgerRefreshInherit(); } catch(eI) {}
    ipeLedgerUpgradePrompts();
    var pv = ipePresetItem.apply(null, LP);
    var nv = ipeLedgerNoteItem();                                   // 2.29.4 这张卡的那套；null = 还没选
    if (nv && cfg()[LN[1]] !== nv.id) save(LN[1], nv.id);
    var pnv = ipePresetItem.apply(null, LPN);
    var apiList = ipeGetApiProfiles();
    var apiId = cfg().ledgerApiProfile || "";
    var doc = ipeRootDocument();

    ["ipe-ledger-api","iped-ledger-api"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var html = '<option value="">（未选择）</option>';
        apiList.forEach(function(x){
            html += '<option value="' + esc(x.id) + '"' + (x.id === apiId ? " selected" : "") + '>'
                 + esc(x.name || x.id) + "\u3000" + esc(x.model || "未选模型") + '</option>';
        });
        el.innerHTML = html; el.value = apiId;
    });
    try { ipeCardLockRefreshUI(); } catch(eK) {}
    ipeFillSelect("ipe-ledger-prompt-slot",  ipePresetList.apply(null, LP), pv.id);
    ipeFillSelect("iped-ledger-prompt-slot", ipePresetList.apply(null, LP), pv.id);
    ipeFillSelect("ipe-ledger-note-slot",    ipePresetList.apply(null, LN), nv ? nv.id : "");
    ipeFillSelect("iped-ledger-note-slot",   ipePresetList.apply(null, LN), nv ? nv.id : "");
    ["ipe-ledger-note-slot","iped-ledger-note-slot"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var ph = el.querySelector('option[value=""]');
        if (!nv) {
            if (!ph) { ph = doc.createElement("option"); ph.value = ""; el.insertBefore(ph, el.firstChild); }
            ph.textContent = "（这张卡还没选本卡要点 · 不发）"; el.value = "";
        } else if (ph) ph.remove();
    });
    ["ipe-ledger-note","iped-ledger-note","ipe-ledger-note-name","iped-ledger-note-name"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!el.dataset.ipePh) el.dataset.ipePh = el.placeholder || "";
        el.disabled = !nv;
        el.placeholder = nv ? el.dataset.ipePh : "这张卡还没选本卡要点：在上面选一套，或点「新增」给这张卡建一套";
    });
    ipeFillSelect("ipe-ledger-prompt-n-slot",  ipePresetList.apply(null, LPN), pnv.id);
    ipeFillSelect("iped-ledger-prompt-n-slot", ipePresetList.apply(null, LPN), pnv.id);

    [["ipe-ledger-prompt-n", pnv.value || ""], ["iped-ledger-prompt-n", pnv.value || ""],
     ["ipe-ledger-prompt-n-name", pnv.name || ""], ["iped-ledger-prompt-n-name", pnv.name || ""],
     ["ipe-ledger-prompt", pv.value || IPE_LEDGER_PROMPT_DEFAULT], ["iped-ledger-prompt", pv.value || IPE_LEDGER_PROMPT_DEFAULT],
     ["ipe-ledger-prompt-name", pv.name || ""], ["iped-ledger-prompt-name", pv.name || ""],
     ["ipe-ledger-note", nv ? nv.value || "" : ""], ["iped-ledger-note", nv ? nv.value || "" : ""],
     ["ipe-ledger-note-name", nv ? nv.name || "" : ""], ["iped-ledger-note-name", nv ? nv.name || "" : ""],
     ["ipe-ledger-rep-open", String(cfg().ledgerReportOpen || "<report>")],
     ["iped-ledger-rep-open", String(cfg().ledgerReportOpen || "<report>")],
     ["ipe-ledger-rep-close", String(cfg().ledgerReportClose || "</report>")],
     ["iped-ledger-rep-close", String(cfg().ledgerReportClose || "</report>")],
     ["ipe-ledger-tag-open", ipeLedgerTagOpen()], ["iped-ledger-tag-open", ipeLedgerTagOpen()],
     ["ipe-ledger-tag-close", ipeLedgerTagClose()], ["iped-ledger-tag-close", ipeLedgerTagClose()],
     ["ipe-ledger-rep-floors", String(cfg().ledgerReportFloors == null ? 10 : cfg().ledgerReportFloors)],
     ["iped-ledger-rep-floors", String(cfg().ledgerReportFloors == null ? 10 : cfg().ledgerReportFloors)]
    ].forEach(function(pr){
        var el = q("#" + pr[0]);
        if (el && el.value !== pr[1] && doc.activeElement !== el) el.value = pr[1];
    });

    ["ipe-ledger-vn","iped-ledger-vn"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!el.options || !el.options.length) {
            var h = ""; for (var i = 1; i <= 5; i++) h += '<option value="'+i+'">'+i+(i===3?"（默认）":"")+'</option>';
            el.innerHTML = h;
        }
        el.value = String(Number(cfg().ledgerVersionsN) || 3);
    });
    ["ipe-ledger-auto-greeting","iped-ledger-auto-greeting"].forEach(function(id){
        var el = q("#" + id); if (el) el.checked = cfg().ledgerAutoGreeting !== false;
    });
    ["ipe-ledger-auto","iped-ledger-auto"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.checked = cfg().ledgerAutoRun === true;
        // 开关在左：老 style.css 里那条 space-between !important 会把它推回右边，这里用 important 压回来
        try { if (el.parentNode && el.parentNode.tagName === "LABEL") el.parentNode.style.setProperty("justify-content", "flex-start", "important"); } catch(e) {}
    });
    try { ipeLedgerModeRefresh(); } catch(eM) {}
    ["ipe-ledger-auto-hint","iped-ledger-auto-hint"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var reason = String(cfg().ledgerAutoOffReason || "");
        var off = cfg().ledgerAutoRun !== true;
        if (off && reason) {
            el.style.display = "";
            el.style.color = "#c9a227";
            el.textContent = "⚠ 自动挂账不是你关的，是插件自己关的：" + (reason === "shrink" ? "上一轮账本疑似事故被拦下" : "连续两次挂账失败")
                + "。这期间每一楼都不会自动记账。确认 API 正常后，点左边开关重开。";
        } else {
            el.style.display = "none";
            el.textContent = "";
        }
    });
    ["ipe-ledger-nochange","iped-ledger-nochange"].forEach(function(id){
        var el = q("#" + id); if (el) el.checked = cfg().ledgerAllowNoChange === true;
    });
    ["ipe-ledger-stream","iped-ledger-stream"].forEach(function(id){
        var el = q("#" + id); if (el) el.checked = cfg().ledgerStream !== false;
    });
    ["ipe-ledger-idle","iped-ledger-idle"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var v = String(Math.max(0, Math.floor(Number(cfg().ledgerIdleTimeout) || 0)));
        if (el.value !== v && doc.activeElement !== el) el.value = v;
    });
    ["ipe-ledger-effort","iped-ledger-effort"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!el.options || !el.options.length) el.innerHTML = ipeEffortOptionsHTML();
        el.value = String(cfg().ledgerReasoningEffort || "");
    });
    ["ipe-ledger-maxtok","iped-ledger-maxtok"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var v = String(Math.max(0, Math.floor(Number(cfg().ledgerMaxTokens) || 0)));
        if (el.value !== v && doc.activeElement !== el) el.value = v;
    });
    ["ipe-ledger-inline","iped-ledger-inline"].forEach(function(id){
        var el = q("#" + id); if (el) el.checked = cfg().ledgerInlineShow !== false;
    });
    ["ipe-ledger-protocol","iped-ledger-protocol"].forEach(function(id){
        var el = q("#" + id); if (el) el.textContent = ipeLedgerProtocolNote();
    });
    // 预设里没教 <ledger> → 必然对不上协议，提前喊出来，别等跑失败四次才发现
    var lacks = !ipeLedgerPromptHasTag(pv.value || "");
    ["ipe-ledger-tagwarn","iped-ledger-tagwarn"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.style.color = "#888";
        el.textContent = lacks
            ? "\u2139\uFE0F 这份预设没提 " + ipeLedgerTagOpen() + "，插件已自动在末尾附上包裹说明（只管包裹，不管你记什么）。想自己控制措辞就在预设里写一次，插件即刻让位。"
            : "\u2713 这份预设自己写了 " + ipeLedgerTagOpen() + "，插件不再附加任何内容。";
    });
    /* 2.19.5：「拼装后约 N 字」要干跑一遍拼装（对账 + 摘要层正则扫楼）。它只是灰字，
       不该挤在流刚结束那一刻和酒馆重绘、挂账启动抢主线程；挪到空闲时算，多次刷新合并成一次。 */
    ipeLedgerScheduleEstimate();
}
var ipeLedgerEstimateTimer = null;
function ipeLedgerScheduleEstimate() {
    if (!ipeLedgerEstimateVisible()) return;
    if (ipeLedgerEstimateTimer) return;
    var run = function(){
        ipeLedgerEstimateTimer = null;
        if (!ipeLedgerEstimateVisible()) return;
        var nchar = ipeLedgerEstimateChars();
        var warn  = nchar > IPE_LEDGER_REPORT_CAP;
        ["ipe-ledger-size","iped-ledger-size"].forEach(function(id){
            var el = q("#" + id); if (!el) return;
            el.textContent = "拼装后约 " + nchar.toLocaleString() + " 字"
                + (warn ? "\u3000\u26A0\uFE0F 已超 " + IPE_LEDGER_REPORT_CAP.toLocaleString() + " 字上限，摘要层会从最旧开始丢" : "");
            el.style.color = warn ? "#c9a227" : "";
        });
    };
    var w = null; try { w = ipeRootWindow(); } catch(e) {}
    if (w && typeof w.requestIdleCallback === "function") ipeLedgerEstimateTimer = w.requestIdleCallback(function(){ try { run(); } catch(e) { ipeLedgerEstimateTimer = null; } }, { timeout: 2000 });
    else ipeLedgerEstimateTimer = setTimeout(function(){ try { run(); } catch(e) { ipeLedgerEstimateTimer = null; } }, 400);
}

/* 落盘 → 贴耳 → 刷预览 → 楼内重绘，一条龙 */
/* 改楼：第 i 楼（0-based）正文改了。
   2.17.0 起改了现任账本那楼会撕账、自动挂账开着就按改后正文重挂——改个错别字、调个格式也多花一次挂账的钱。
   2.27.5（ripple 定的）改楼一律不自动重挂：账本先不动，状态行提醒一句；改的是剧情，自己点「重新挂账」，
   重挂同一楼时底稿会退回这楼之前那版（见 ipeLedgerHistoryBase），不会拿改前记的那份当底稿。
   打开编辑框原样保存（正文其实没变）不提醒。改比账本还高的楼（挂账还在路上）在这里不管，落账时状态行再提醒。
   改更早的楼：那楼的事已经写进后面每一版账里了，只能在账本里手动改掉对应那条。 */
var IPE_LEDGER_SRC_META = "ipe_ledger_src_v1";   // { floor, swipe, sig }：现任账本是按哪楼哪条正文记的，原样保存不提醒用
function ipeLedgerTextSig(text) {   // 剥掉楼尾生图段、去掉首尾空白，再算个 FNV-1a
    var s = String(text || "");
    try { s = ipeLedgerStripImageTag(s); } catch(e) {}
    s = s.trim();
    var h = 2166136261;
    for (var k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; }
    return s.length + ":" + h;
}
function ipeLedgerSrcMark(input) {
    try {
        var r = ipeMetaRoot(); if (!r || !input) return;
        var next = { floor: input.floor, swipe: input.swipe == null ? null : input.swipe, sig: ipeLedgerTextSig(input.text) };
        if (ipeMetaSame(r[IPE_LEDGER_SRC_META], next, null)) return;   // 2.27.12 同楼同条同正文：不存
        r[IPE_LEDGER_SRC_META] = next;
        var c = ctx(); if (c && typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced();
    } catch(e) {}
}
function ipeLedgerSrcSame(i) {
    try {
        var r = ipeMetaRoot(), s = r && r[IPE_LEDGER_SRC_META], m = (ctx().chat || [])[i];
        if (!s || !m || s.floor !== i + 1) return false;
        if (s.swipe !== (m.swipe_id == null ? null : m.swipe_id)) return false;
        return s.sig === ipeLedgerTextSig(m.mes);
    } catch(e) { return false; }
}
function ipeLedgerOnEdited(i) {
    var st = ipeLedgerRead();
    var floor = i + 1;
    if (!String(st.current || "").trim() || st.lastFloor < 0) return;
    if (floor > st.lastFloor) return;
    if (floor < st.lastFloor) {
        ipeLedgerStatus("第 " + floor + " 楼改过了，比现任账本（第 " + st.lastFloor + " 楼）早，账本没动；那楼要是改了剧情，得在账本里手动改掉对应那条", "#c9a227");
        return;
    }
    if (ipeLedgerSrcSame(i)) return;   // 原样保存：正文其实没变
    ipeLedgerStatus("第 " + floor + " 楼改过了，账本还是按改前的正文记的；改的是剧情就点「重新挂账」，按改后的重记", "#c9a227");
    try { console.log("[IPE] 改楼", { floor: floor }); } catch(eL) {}
}

function ipeLedgerSync() {
    try { ipeLedgerReconcile(ipeFloorNo()); } catch(eRec) {}   // 先对账再贴耳，幽灵账进不了 prompt
    var previousScope = ipeLedgerReadScope;
    ipeLedgerReadScope = { state: null };
    try {
        ipeLedgerApplyEP();
        ipeLedgerRefreshVisibleUI();
        ipeLedgerRenderInline();
    } finally { ipeLedgerReadScope = previousScope; }
}

/* 2.19.7：收尾只同步数据与贴耳；隐藏的编辑器等打开时刷新。
   不靠 getBoundingClientRect / offsetHeight 判可见，避免为检查可见性强制布局。 */
function ipeElementShown(el) {
    if (!el || !el.isConnected) return false;
    var w = el.ownerDocument.defaultView;
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
        if (n.hidden) return false;
        if (n.tagName === "DETAILS" && !n.open) {
            var sum = n.querySelector("summary");
            if (!sum || !sum.contains(el)) return false;
        }
        var s = w && w.getComputedStyle ? w.getComputedStyle(n) : n.style;
        if (s && (s.display === "none" || s.visibility === "hidden" || s.visibility === "collapse")) return false;
    }
    return true;
}
function ipeLedgerEstimateVisible() {
    return ipeElementShown(q("#ipe-ledger-size")) || ipeElementShown(q("#iped-ledger-size"));
}
function ipeLedgerRefreshVisibleUI() {
    try { ipeGachaCatchUp(); } catch(eGa) {}   // 2.50.0 面板、抽屉、折叠刚打开：盲盒抽完没跟上的画风模板那几格，看得见了就跟上
    if (!ipeElementShown(q("#ipe-ledger-text")) && !ipeElementShown(q("#iped-ledger-text"))) return;
    ipeLedgerRefreshEditors();
    ipeLedgerRefreshEpPreview();
    ipeLedgerRefreshBotEditors();
}
function ipeLedgerInstallUIObserver() {
    var d = ipeRootDocument();
    var timer = null;
    function schedule() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function(){ timer = null; ipeLedgerRefreshVisibleUI(); }, 100);
    }
    // 酒馆抽屉由酒馆自己开合，只观察这个容器的显示属性，不观察正文或面板子树。
    var content = q("#ipe-drawer .inline-drawer-content");
    if (content && typeof MutationObserver !== "undefined" && d.__ipeLedgerUITarget !== content) {
        if (d.__ipeLedgerUIObserver) d.__ipeLedgerUIObserver.disconnect();
        var obs = new MutationObserver(schedule);
        obs.observe(content, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
        d.__ipeLedgerUIObserver = obs;
        d.__ipeLedgerUITarget = content;
    }
    if (d.__ipeLedgerUIBound) return;
    d.__ipeLedgerUIBound = true;
    d.addEventListener("toggle", function(ev){
        if (ev.target && ev.target.closest && ev.target.closest("#ipe-panel, #ipe-drawer")) schedule();
    }, true);
    d.addEventListener("click", function(ev){
        if (ev.target && ev.target.closest && ev.target.closest("#ipe-drawer .inline-drawer-toggle, #ipe-panel .ipe-section-header")) schedule();
    }, true);
}

function ipeLedgerSaveFromEditor(which) {
    var el = q("#" + (which === "drawer" ? "iped-ledger-text" : "ipe-ledger-text"));
    var oe = q("#" + (which === "drawer" ? "iped-ledger-order" : "ipe-ledger-order"));
    if (!el) { ipeLedgerStatus("找不到编辑框", "#d4726a"); return; }
    var st = ipeLedgerRead();
    var next = String(el.value || "");
    // 一层一账：手动改账 = 修订"这一楼"的账，原楼号不变、不产生同楼旧版
    st.current = next;
    if (st.lastFloor < 0 && next.trim()) st.lastFloor = ipeFloorNo();
    if (oe) st.order = String(oe.value || "").trim();
    var r = ipeLedgerSave(st);
    ipeLedgerSync();
    ipeLedgerStatus(
        (r.meta || r.ls) ? "已保存 \u2713  主档" + (r.meta ? "\u2713" : "\u2717") + " 镜像" + (r.ls ? "\u2713" : "\u2717")
                         : "保存失败：主档和镜像都没写进去",
        (r.meta || r.ls) ? "#6ec577" : "#d4726a");
}

/* ---- Tab 切换：浮窗与抽屉各切各的容器，互不影响 ---- */
function ipeSetActiveTab(tab) {
    tab = (tab === "ledger" || tab === "bind") ? tab : "image";
    save("activeTab", tab);
    var rd = ipeRootDocument();
    try {
        var pn = rd.getElementById("ipe-panel"); if (pn) pn.setAttribute("data-ipe-page", tab);   // 2.52.0 样式表按这个把第三页上不相干的两张卡（新手引导、「这张卡」总览）收起来
        rd.querySelectorAll("[data-ipe-tab]").forEach(function(el){
            el.style.display = (el.getAttribute("data-ipe-tab") === tab) ? "" : "none";
        });
        rd.querySelectorAll("[data-ipe-tabbtn]").forEach(function(b){
            if (b.getAttribute("data-ipe-tabbtn") === tab) b.classList.add("ipe-tab-on");
            else b.classList.remove("ipe-tab-on");
        });
    } catch(e) {}
    if (tab === "ledger") ipeLedgerRefreshVisibleUI();
    if (tab === "bind") { try { ipeBindRefreshUI(); } catch(eB) {} }   // 2.52.0 第三页：切过来时把「酒馆现在用的预设」那行刷新一下
}

function ipeGetApiProfiles() {
    var c = cfg();
    var list = ipeSafeJsonParse(c.apiProfilesJson, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = [{
            id: "api_1",
            name: "默认 API",
            endpoint: c.apiEndpoint || "",
            key: c.apiKey || "",
            model: c.model || ""
        }];
    }

    var out = [];
    for (var i = 0; i < list.length; i++) {
        var item = list[i] || {};
        out.push({
            id: String(item.id || ("api_" + (i + 1))),
            name: String(item.name || ("API " + (i + 1))),
            endpoint: String(item.endpoint || item.apiEndpoint || ""),
            key: String(item.key || item.apiKey || ""),
            model: String(item.model || "")
        });
    }

    if (out.length === 0) {
        out.push({ id: "api_1", name: "默认 API", endpoint: "", key: "", model: "" });
    }
    return out;
}

function ipeSaveApiProfiles(list, critical) {
    list = Array.isArray(list) ? list : [];
    if (list.length === 0) list = [{ id: "api_1", name: "默认 API", endpoint: "", key: "", model: "" }];
    var text = JSON.stringify(list);
    if (critical) saveCritical("apiProfilesJson", text);
    else save("apiProfilesJson", text);
}

function ipeGetActiveApiProfileId() {
    var c = cfg();
    var list = ipeGetApiProfiles();
    var id = c.activeApiProfile || (list[0] && list[0].id) || "api_1";
    var exists = false;
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(id)) exists = true;
    }
    if (!exists) id = list[0].id;
    return id;
}

function ipeGetActiveApiProfileItem() {
    var list = ipeGetApiProfiles();
    var id = ipeGetActiveApiProfileId();
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(id)) return list[i];
    }
    return list[0] || { id: "api_1", name: "默认 API", endpoint: "", key: "", model: "" };
}

function ipeApplyApiProfile(item) {
    item = item || ipeGetActiveApiProfileItem();
    saveCritical("apiEndpoint", item.endpoint || "");
    saveCritical("apiKey", item.key || "");
    saveCritical("model", item.model || "");
}

function ipeSetActiveApiProfile(id) {
    var list = ipeGetApiProfiles();
    var item = null;
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(id)) item = list[i];
    }
    if (!item) item = list[0];
    if (!item) return;

    saveCritical("activeApiProfile", item.id);
    ipeApplyApiProfile(item);
    ipeRefreshApiProfileEditors();
    setStatus("已切换 API 预设：" + (item.name || "API"), "#6ec577");
}

function ipeSetApiProfileField(field, val) {
    field = String(field || "");
    val = String(val || "");

    var list = ipeGetApiProfiles();
    var id = ipeGetActiveApiProfileId();
    var changed = false;

    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) !== String(id)) continue;
        if (field === "endpoint") list[i].endpoint = val;
        else if (field === "key") list[i].key = val;
        else if (field === "model") list[i].model = val;
        else if (field === "name") list[i].name = val || "未命名 API";
        changed = true;
        break;
    }

    if (!changed) {
        var fallback = { id: id || ipeMakeId("api"), name: "API", endpoint: "", key: "", model: "" };
        if (field === "endpoint") fallback.endpoint = val;
        else if (field === "key") fallback.key = val;
        else if (field === "model") fallback.model = val;
        else if (field === "name") fallback.name = val || "未命名 API";
        list.push(fallback);
    }

    ipeSaveApiProfiles(list, false);

    if (field === "endpoint") save("apiEndpoint", val);
    else if (field === "key") save("apiKey", val);
    else if (field === "model") save("model", val);
}

function ipeSetApiProfileName(val) {
    ipeSetApiProfileField("name", val || "未命名 API");
}

function ipeAddApiProfile() {
    var c = cfg();
    var list = ipeGetApiProfiles();
    var item = {
        id: ipeMakeId("api"),
        name: "API " + (list.length + 1),
        endpoint: c.apiEndpoint || "",
        key: c.apiKey || "",
        model: ""   // 2.19.4：不沿用旧预设的模型，新地址得自己拉一次列表
    };
    list.push(item);
    ipeSaveApiProfiles(list, true);
    saveCritical("activeApiProfile", item.id);
    ipeApplyApiProfile(item);
    ipeRefreshApiProfileEditors();
    ipeSetModelsStatus("新预设还没拉过模型，填好地址和 key 后点「加载模型」", "#888");
    setStatus("已新增 API 预设，填好地址和 key 后点「加载模型」", "#6ec577");
}

function ipeDeleteApiProfile() {
    var list = ipeGetApiProfiles();
    if (list.length <= 1) {
        setStatus("至少保留一个 API 预设", "#d4726a");
        return;
    }

    var id = ipeGetActiveApiProfileId();
    var kept = [];
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) !== String(id)) kept.push(list[i]);
    }
    if (kept.length === 0) kept.push({ id: "api_1", name: "默认 API", endpoint: "", key: "", model: "" });

    ipeSaveApiProfiles(kept, true);
    saveCritical("activeApiProfile", kept[0].id);
    ipeApplyApiProfile(kept[0]);
    ipeRefreshApiProfileEditors();
    setStatus("已删除当前 API 预设", "#6ec577");
}

/* 2.19.4：模型下拉里的列表是「哪套预设拉的」记在 data-ipe-models-of 上。
   新增 / 切换预设时列表不属于当前预设，就只留占位 + 这套预设已保存的模型，
   不再把旧 API 的列表原样挂着让人误以为拉到了。 */
function ipeResetModelSelect(selectId, model, note) {
    var el = q("#" + selectId);
    if (!el) return;
    model = String(model || "");
    var d = ipeRootDocument();
    el.innerHTML = "";
    var first = d.createElement("option");
    first.value = "";
    first.textContent = note || "请先加载模型";
    el.appendChild(first);
    if (model) {
        first.disabled = true;
        var opt = d.createElement("option");
        opt.value = model;
        opt.textContent = model + " (已保存)";
        el.appendChild(opt);
        el.value = model;
    } else {
        el.value = "";
    }
    el.setAttribute("data-ipe-models-of", String(ipeGetActiveApiProfileId()));
}

function ipeSetModelsStatus(text, color) {
    ["#ipe-models-status", "#iped-models-status"].forEach(function(id){
        var e = q(id); if (!e) return;
        e.textContent = text || "";
        e.style.color = color || "";
        e.style.display = text ? "" : "none";
    });
}

function ipeEnsureModelOption(selectId, model) {
    var el = q("#" + selectId);
    if (!el) return;
    model = String(model || "");
    if (el.getAttribute("data-ipe-models-of") !== String(ipeGetActiveApiProfileId())) {
        ipeResetModelSelect(selectId, model);
        return;
    }
    var found = false;
    for (var i = 0; i < el.options.length; i++) {
        if (String(el.options[i].value) === model) found = true;
    }
    if (model && !found) {
        var opt = ipeRootDocument().createElement("option");
        opt.value = model;
        opt.textContent = model + " (已保存)";
        el.appendChild(opt);
    }
    if (model) el.value = model;
}

function ipeRefreshApiProfileEditors() {
    var list = ipeGetApiProfiles();
    var active = ipeGetActiveApiProfileId();
    var item = ipeGetActiveApiProfileItem();

    ipeFillSelect("ipe-api-profile", list, active);
    ipeFillSelect("iped-api-profile", list, active);

    ["ipe-api-profile-name","iped-api-profile-name"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.name || "";
    });
    ["ipe-api-endpoint","iped-api-endpoint"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.endpoint || "";
    });
    ["ipe-api-key","iped-api-key"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.key || "";
    });

    ipeEnsureModelOption("ipe-model", item.model || "");
    ipeEnsureModelOption("iped-model", item.model || "");
}

function ipeGetBaseTemplates() {
    var c = cfg();
    var list = ipeSafeJsonParse(c.baseTemplatesJson, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = [];
        for (var i = 1; i <= 4; i++) {
            list.push({
                id: "tpl_" + i,
                name: c["baseTemplateName" + i] || ("预设" + i),
                value: c["baseTemplateSlot" + i] || (i === 1 ? (c.baseTemplate || "") : "")
            });
        }
    }

    var out = [];
    for (var j = 0; j < list.length; j++) {
        var item = list[j] || {};
        var id = String(item.id || ("tpl_" + (j + 1)));
        var name = String(item.name || ("模板" + (j + 1)));
        var value = String(item.value || "");
        out.push({ id: id, name: name, value: value, common: String(item.common || ""), group: String(item.group || "") });
    }

    if (out.length === 0) out.push({ id: "tpl_1", name: "预设1", value: "", common: "", group: "" });
    return out;
}

function ipeSaveBaseTemplates(list) {
    save("baseTemplatesJson", JSON.stringify(list || []));
}

function ipeGetActiveTemplateId() {
    var list = ipeGetBaseTemplates();
    var active = cfg().activeBaseTemplate || "";
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return active;
    }
    saveCritical("activeBaseTemplate", list[0].id);
    return list[0].id;
}

function ipeGetActiveTemplateItem() {
    var list = ipeGetBaseTemplates();
    var active = ipeGetActiveTemplateId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return list[i];
    }
    return list[0];
}

function ipeGetTemplateValue() {
    var item = ipeGetActiveTemplateItem();
    return String((item && item.value) || cfg().baseTemplate || "");
}

function ipeSetTemplateValue(val) {
    var list = ipeGetBaseTemplates();
    var active = ipeGetActiveTemplateId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].value = val || "";
            if (i === 0) save("baseTemplate", val || "");
            break;
        }
    }
    ipeSaveBaseTemplates(list);
}

function ipeSetTemplateName(val) {
    var list = ipeGetBaseTemplates();
    var active = ipeGetActiveTemplateId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].name = val || ("模板" + (i + 1));
            break;
        }
    }
    ipeSaveBaseTemplates(list);
}

function ipeAddTemplatePreset() {
    var list = ipeGetBaseTemplates();
    var id = ipeMakeId("tpl");
    var gf = ipeTplGroupFilter();   // 2.28.2 正筛着某个组：新模板直接归进去
    list.push({ id: id, name: "新模板" + (list.length + 1), value: IPE_DEFAULT_IMAGE_TEMPLATE, group: (gf && gf !== IPE_TPL_GROUP_NONE) ? gf : "" });
    ipeSaveBaseTemplates(list);
    saveCritical("activeBaseTemplate", id);
    ipeRefreshSystemPromptEditors();
    ipeRefreshTemplateEditors();
    ipeRefreshAnchorEditors();
    ipeRefreshRuleEditors();
    applyQuickEntryVisibility();
    ipeSaveNow();
}

function ipeDeleteTemplatePreset() {
    var list = ipeGetBaseTemplates();
    if (list.length <= 1) {
        setStatus("至少保留一个画风模板", "#d4726a");
        return;
    }
    var active = ipeGetActiveTemplateId();
    var next = [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id !== active) next.push(list[i]);
    }
    ipeSaveBaseTemplates(next);
    saveCritical("activeBaseTemplate", next[0].id);
    ipeRefreshTemplateEditors();
    ipeSaveNow();
}

/* ============================================================
   🧩 公共块（2.23.0）
   画风模板各自内嵌的通用规则（族裔 / 年龄 / 性别、人物区分、解剖与手、视线、无文字水印、收尾句）
   抽成公共块，可以有多份（通用 / 古风…）。
   2.46.0 起「现在挂哪一份」是单独的一个选择（设置里的 commonInUse，空串 = 不挂），跟画风模板不绑：
   换画风它不动，手动换才换。以前是每个模板各挂一份（模板的 common 字段），换一个画风就得再挂一次。
   模板上旧的 common 字段留着不删也不再读，只在升级后头一回定「现在挂的」时看一眼。
   拼接：模板写了 {Common} 就放在那里；没写就插到 </draw> 这类包裹标签的前一行，不是包裹型的追加在末尾。
   防重复：模板正文里已经原样带着这段公共文本（空白压平后比对），就不再叠一份。
   ============================================================ */
var IPE_COMMON_PH = "{Common}";

function ipeGetCommonBlocks() {
    var list = ipeSafeJsonParse(cfg().commonBlocksJson, null);
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
        var it = list[i]; if (!it || typeof it !== "object") continue;
        out.push({ id: String(it.id || ("common_" + (i + 1))), name: String(it.name || ("公共块" + (i + 1))), value: String(it.value || "") });
    }
    return out;
}
function ipeSaveCommonBlocks(list) {
    save("commonBlocksJson", JSON.stringify(list || []));
}
function ipeGetCommonBlock(id, list) {
    if (!id) return null;
    list = list || ipeGetCommonBlocks();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
}
/* 编辑器里当前选中的公共块；一份都没有时是空串 */
function ipeGetActiveCommonId() {
    var list = ipeGetCommonBlocks();
    if (!list.length) return "";
    var a = cfg().activeCommonBlock || "";
    for (var i = 0; i < list.length; i++) if (list[i].id === a) return a;
    return list[0].id;
}

/* 现在挂的那份的 id；不挂、或者挂的那份已经删了 → 空串。
   还没定（升级后还没走到 ipeCommonMigrate）：照旧版的规矩，看当前模板挂的那份，这样升级那一下出图不变。 */
function ipeCommonInUseId() {
    var v = cfg().commonInUse;
    if (v == null) { var it = null; try { it = ipeGetActiveTemplateItem(); } catch(e) {} v = (it && it.common) || ""; }
    return ipeGetCommonBlock(v) ? String(v) : "";
}
/* 升级后头一回：把「现在挂的」定成当前模板挂着的那份（没挂就是不挂），之后只认它 */
function ipeCommonMigrate() {
    if (cfg().commonInUse != null) return false;
    save("commonInUse", ipeCommonInUseId());
    return true;
}
/* 手动换挂的那份。编辑框顺手跟过去，看到的就是挂着的 */
function ipeSetCommonInUse(id) {
    try { ipeCardLockSync(); } catch(eK) {}   // 2.47.0 先核卡，再记你选的（跟画风、提取规则一个规矩）
    var blk = ipeGetCommonBlock(id);
    saveCritical("commonInUse", blk ? blk.id : "");
    if (blk) saveCritical("activeCommonBlock", blk.id);
    ipeSaveNow();
    ipeRefreshCommonEditors();
    var lk = null; try { lk = ipeCardLockedItem("common"); } catch(eL) {}
    var temp = lk && lk.id !== (blk ? blk.id : IPE_COMMON_NONE.id) ? "（这张卡锁的是「" + lk.name + "」，这是临时换；下次换到这张卡会切回去，想长期换点「改锁成当前这套」）" : "";
    setStatus((blk ? "公共块换成「" + blk.name + "」：以后换哪个画风都挂它，直到你再换" : "现在不挂公共块：换哪个画风都不挂，直到你再选一份") + temp, temp ? "#c9a227" : "#6ec577");
    try { ipeCardLockRefreshUI(); } catch(eR) {}
    return blk ? blk.id : "";
}

function ipeNormWs(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

/* 这张模板实际要拼进去的公共文本：现在不挂 / 挂的那份是空的 / 模板正文里已原样带着 → 空串。
   blk 传进来就用它（剥标签时要把每一份都试一遍），不传 = 现在挂的那份 */
function ipeTemplateCommonText(item, rawTpl, blocks, blk) {
    if (blk === undefined) blk = ipeGetCommonBlock(ipeCommonInUseId(), blocks);
    var txt = blk ? String(blk.value || "").replace(/^\s*\n|\s+$/g, "") : "";
    if (!txt.trim()) return "";
    var body = ipeNormWs(String(rawTpl == null ? (item && item.value) || "" : rawTpl).split(IPE_COMMON_PH).join(" "));
    if (body.indexOf(ipeNormWs(txt)) >= 0) return "";
    return txt;
}

/* 模板里的 {Common}：有公共文本就替换；没有就去掉，独占一行的连行一起去掉 */
function ipeApplyCommonPlaceholder(tpl, common) {
    tpl = String(tpl == null ? "" : tpl);
    if (tpl.indexOf(IPE_COMMON_PH) < 0) return tpl;
    if (common) return tpl.split(IPE_COMMON_PH).join(common);
    var lines = tpl.split("\n"), out = [];
    for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf(IPE_COMMON_PH) >= 0) {
            var rest = lines[i].split(IPE_COMMON_PH).join("");
            if (!rest.trim() && lines.length > 1) continue;
            out.push(rest);
        } else out.push(lines[i]);
    }
    return out.join("\n");
}

/* 没写 {Common}：插到最后一个 </env> 的前一行；不是包裹型的追加在末尾。
   2.23.1 和画风正文之间空一行，公共块自成一段 */
function ipeInsertCommonAuto(text, common, env) {
    text = String(text == null ? "" : text);
    if (!common) return text;
    var k = env ? text.lastIndexOf("</" + env) : -1;
    if (k < 0) return text.replace(/\s+$/, "") + "\n\n" + common;
    var before = text.slice(0, k);
    var ws = before.match(/\s*$/)[0];
    return before.slice(0, before.length - ws.length) + "\n\n" + common + (ws.indexOf("\n") >= 0 ? ws : "") + text.slice(k);
}

/* 模板展开公共块后的原文（剥标签推前后缀用）。withCommon：false = 不挂时的样子；true = 挂现在这份；给一份公共块 = 挂那一份 */
function ipeExpandTemplateCommon(item, withCommon, blocks) {
    var raw = String((item && item.value) || "");
    if (!raw) return "";
    var common = withCommon === false ? "" : ipeTemplateCommonText(item, raw, blocks, (withCommon && typeof withCommon === "object") ? withCommon : undefined);
    var t = ipeApplyCommonPlaceholder(raw, common);
    if (common && raw.indexOf(IPE_COMMON_PH) < 0) t = ipeInsertCommonAuto(t, common, ipeImgTemplateEnvelope(raw));
    return t;
}

function ipeSetCommonValue(val) {
    var list = ipeGetCommonBlocks(), a = ipeGetActiveCommonId();
    for (var i = 0; i < list.length; i++) if (list[i].id === a) { list[i].value = String(val || ""); break; }
    ipeSaveCommonBlocks(list);
}
function ipeSetCommonName(val) {
    var list = ipeGetCommonBlocks(), a = ipeGetActiveCommonId();
    for (var i = 0; i < list.length; i++) if (list[i].id === a) { list[i].name = val || ("公共块" + (i + 1)); break; }
    ipeSaveCommonBlocks(list);
}
function ipeAddCommonBlock() {
    var list = ipeGetCommonBlocks();
    var id = ipeMakeId("common");
    list.push({ id: id, name: "公共块" + (list.length + 1), value: "" });
    ipeSaveCommonBlocks(list);
    saveCritical("activeCommonBlock", id);
    ipeRefreshCommonEditors();
    ipeSaveNow();
    return id;
}
/* 删公共块：删的正好是现在挂的那份，就变成不挂，并且说一声 */
function ipeDeleteCommonBlock(id) {
    id = id || ipeGetActiveCommonId();
    var list = ipeGetCommonBlocks(), blk = ipeGetCommonBlock(id);
    if (!blk) return null;
    var inUse = ipeCommonInUseId() === id;
    var msg = "删除公共块「" + blk.name + "」？" + (inUse ? "\n\n现在挂的就是它：删掉以后变成不挂，要挂别的得自己再选一份。" : "\n\n现在挂的不是它，出图不受影响。");
    var okc = true;
    try { var rw = ipeRootWindow(); if (rw && typeof rw.confirm === "function") okc = !!rw.confirm(msg); } catch(e) {}
    if (!okc) return null;
    ipeCommonMigrate();   // 还没定过「现在挂的」就先定下来，免得删完又按旧规矩去找
    ipeSaveCommonBlocks(list.filter(function(x){ return x.id !== id; }));
    if (inUse) saveCritical("commonInUse", "");
    saveCritical("activeCommonBlock", "");
    ipeSaveNow();
    ipeRefreshTemplateEditors();
    ipeToast("已删除公共块「" + blk.name + "」" + (inUse ? "；它是现在挂的那份，已改为不挂" : ""), true);
    return { removed: blk.name, wasInUse: inUse };
}

function ipeNameListText(items) {
    var names = ipeSortByName(items).map(function(t){ return "· " + t.name; });
    return names.length > 40 ? names.slice(0, 40).join("\n") + "\n…另 " + (names.length - 40) + " 个" : names.join("\n");
}

/* 「挂这一份」按钮和「现在挂着」那句话：只看现在挂的是哪份、编辑框里看的是哪份（2.50.0 单拎出来：盲盒抽完只换了挂的那份，不用把几个下拉重填一遍） */
function ipeRefreshCommonUseUI() {
    var active = ipeGetActiveCommonId(), item = ipeGetCommonBlock(active);
    var useId = ipeCommonInUseId(), useBlk = ipeGetCommonBlock(useId);
    ["ipe-common-use", "iped-common-use"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.disabled = !item || useId === active;
        var t = !item ? "挂这一份" : (useId === active ? "✓ 现在挂的就是这份" : "挂这一份");
        if (el.tagName === "INPUT") el.value = t; else el.textContent = t;
    });
    ["ipe-common-inuse-info", "iped-common-inuse-info"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.textContent = (useBlk ? "现在挂着：「" + useBlk.name + "」" : "现在不挂公共块") + "。换画风不会动它，要换在「挂公共块」里选，或者在这儿点「挂这一份」；想让某张卡固定用哪份，在「挂公共块」下面锁到这张卡。"
            + (item && useId !== active ? "你正在看的「" + item.name + "」只是在编辑，没换挂的。" : "");
    });
}
function ipeRefreshCommonEditors() {
    var list = ipeGetCommonBlocks(), active = ipeGetActiveCommonId(), item = ipeGetCommonBlock(active);
    var shown = ipeSortByName(list);
    ["ipe-common-slot", "iped-common-slot"].forEach(function(id){ ipeFillSelect(id, shown, active); });
    ipeRefreshCommonUseUI();
    ["ipe-common-name", "iped-common-name"].forEach(function(id){
        var el = q("#" + id); if (!el || el === document.activeElement) return;
        el.value = item ? item.name : ""; el.disabled = !item;
    });
    ["ipe-common-text", "iped-common-text"].forEach(function(id){
        var el = q("#" + id); if (!el || el === document.activeElement) return;
        el.value = item ? item.value : ""; el.disabled = !item;
    });
    ["ipe-common-delete", "iped-common-delete"].forEach(function(id){ var el = q("#" + id); if (el) el.disabled = !item; });
    ipeRefreshTemplateCommonSelect();
}
/* 模板区的「挂公共块」下拉 */
function ipeRefreshTemplateCommonSelect() {
    var cur = ipeCommonInUseId();   // 2.46.0 不跟模板走了：换模板这格不变
    var opts = [{ id: "", name: "（不挂）" }].concat(ipeSortByName(ipeGetCommonBlocks()));
    ["ipe-template-common", "iped-template-common"].forEach(function(id){ ipeFillSelect(id, opts, cur); });
    try { ipeRefreshRuleCommonSelect(); } catch(eRc) {}   // 2.50.0 公共块增删改名了：规则那边「推荐公共块」的下拉也跟上
}

/* ============================================================
   🔒 锚点锁到角色卡（2.24.1）
   第一次进卡，手动把当前锚点「锁到这张卡」。之后只要在这张卡（群聊 = 这个群）里：
     · 提取请求和人物锁读锚点，一律用锁定的那套，不管下拉此刻选的是哪套（编辑别的锚点不影响出图）
     · 换到这张卡时，下拉也顺手切到锁定的那套
   认卡用头像文件名（同名卡各算各的）；锁的预设被删了就当没锁。
   ============================================================ */
function ipeAnchorCardKey() {
    try {
        var c = ctx();
        if (c.groupId != null && c.groupId !== "" && c.groupId !== false) return "group:" + c.groupId;
        var ch = c.characters && c.characters[c.characterId];
        return (ch && ch.avatar) ? "char:" + ch.avatar : "";
    } catch(e) { return ""; }
}
function ipeAnchorCardLabel() {
    try {
        var c = ctx();
        if (c.groupId != null && c.groupId !== "" && c.groupId !== false) {
            var g = (c.groups || []).find(function(x){ return x && String(x.id) === String(c.groupId); });
            return (g && g.name) || "这个群";
        }
        var ch = c.characters && c.characters[c.characterId];
        return (ch && ch.name) || "";
    } catch(e) { return ""; }
}
function ipeAnchorLocks() {
    var m = ipeSafeJsonParse(cfg().anchorCardLockJson, null);
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
}
/* 这张卡锁的锚点预设；没锁 / 没开卡 / 锁的被删了 → null */
function ipeAnchorLockedItem() {
    var k = ipeAnchorCardKey(); if (!k) return null;
    var id = ipeAnchorLocks()[k]; if (!id) return null;
    var list = ipeGetAnchorPresets();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
}
function ipeAnchorLockCurrent() {
    var k = ipeAnchorCardKey();
    if (!k) { setStatus("先打开一张角色卡的聊天，再锁锚点", "#d4726a"); return false; }
    var item = ipeGetActiveAnchorItem(), m = ipeAnchorLocks();
    m[k] = item.id; saveCritical("anchorCardLockJson", JSON.stringify(m));
    ipeRefreshAnchorLockUI();
    setStatus("🔒 「" + (ipeAnchorCardLabel() || "这张卡") + "」已锁定锚点「" + item.name + "」", "#6ec577");
    return true;
}
function ipeAnchorUnlock() {
    var k = ipeAnchorCardKey(); if (!k) return false;
    var m = ipeAnchorLocks(); if (!(k in m)) return false;
    delete m[k]; saveCritical("anchorCardLockJson", JSON.stringify(m));
    ipeRefreshAnchorLockUI();
    setStatus("🔓 「" + (ipeAnchorCardLabel() || "这张卡") + "」已解锁，提取用下拉当前选中的锚点", "#6ec577");
    return true;
}
/* 换到锁了的卡：下拉切到锁定的那套。切了返回名字 */
function ipeAnchorLockApply() {
    var it = ipeAnchorLockedItem();
    if (!it || cfg().activeAnchorPreset === it.id) { ipeRefreshAnchorLockUI(); return null; }
    saveCritical("activeAnchorPreset", it.id);
    try { ipeRefreshAnchorEditors(); } catch(e) {}
    return it.name;
}
function ipeRefreshAnchorLockUI() {
    var k = ipeAnchorCardKey(), label = ipeAnchorCardLabel(), it = ipeAnchorLockedItem();
    var lockedId = k ? ipeAnchorLocks()[k] : "";
    var cur = ipeGetActiveAnchorItem();
    var txt;
    if (!k) txt = "没有打开角色卡：提取用下拉当前选中的锚点。";
    else if (it) txt = "🔒 「" + label + "」已锁定「" + it.name + "」，这张卡提取一律用它" + (cur && cur.id !== it.id ? "（你正在编辑的是「" + cur.name + "」，不影响出图）" : "") + "。";
    else if (lockedId) txt = "「" + label + "」锁定的锚点已被删除，现在用下拉当前选中的。";
    else txt = "「" + label + "」还没锁锚点：提取用下拉当前选中的。选好后点「锁到这张卡」。";
    ["ipe-anchor-lock-info","iped-anchor-lock-info"].forEach(function(id){ var e = q("#" + id); if (e) e.textContent = txt; });
    ["ipe-anchor-unlock","iped-anchor-unlock"].forEach(function(id){ var e = q("#" + id); if (e) e.style.display = (k && lockedId) ? "" : "none"; });
    ["ipe-anchor-lock","iped-anchor-lock"].forEach(function(id){
        var e = q("#" + id); if (!e) return;
        var lbl = (it && cur && cur.id !== it.id) ? "🔒 改锁成当前这套" : "🔒 锁到这张卡";
        if (e.tagName === "INPUT") e.value = lbl; else e.textContent = lbl;
        e.disabled = !k;
    });
    try { ipeCardOverviewRefresh(); } catch(eOv) {}
    try { ipeNpcRefreshUI(); } catch(eNp) {}   // 2.51.0 NPC 库那一栏：换卡、换锚点都可能变（这张卡用哪份、重名几个）
}

/* ============================================================
   🔒 画风模板、挂账规则 锁到卡（2.31.0）；提取规则也接进来（2.33.0）；公共块也接进来（2.47.0）
   这几样选的是全局的一套：换卡得自己记着换，忘了就拿上一张卡的画风出图、拿上一张卡的规则记账。
   锁了的卡，每次换到它（换聊天、页面重新载入）自动把下拉切到锁的那套；没锁的卡照旧，下拉停在哪套就用哪套。
   跟锚点锁不一样的地方：这里下拉显示的永远就是在用的。在锁了的卡上从下拉换一套，照换（「换画风重注入」靠的就是它），
   只是下次再换到这张卡会切回锁的那套；想长期换，点「改锁成当前这套」。
   认卡的键跟锚点锁同一个（头像文件名 / 群 id），存在扩展设置里：换聊天、手机重载都在。
   换聊天事件偶尔会漏，所以不只靠事件：拼注入段、发挂账请求、手动改下拉之前都先核一遍（ipeCardLockSync）。
   ============================================================ */
var IPE_CARD_LOCKS = {
    tpl:   { key: "templateCardLockJson",   what: "画风",     pre: "template" },
    rule:  { key: "ruleCardLockJson",       what: "提取规则", pre: "rule" },
    lrule: { key: "ledgerRuleCardLockJson", what: "挂账规则", pre: "ledger-prompt" },
    common: { key: "commonCardLockJson",    what: "公共块",   pre: "template-common" }
};
var IPE_CARD_LOCK_KINDS = ["tpl", "rule", "lrule", "common"];
/* 2.47.0 公共块可以锁「不挂」（这张卡就是什么都不挂）：锁的表里空串当「没锁」用了，所以「不挂」记成这个记号 */
var IPE_COMMON_NONE = { id: "(none)", name: "（不挂）" };
var ipeCardLockSeen = null;    // 上一次核对时是哪张卡；null = 这个页面还没核过
function ipeCardLockMap(kind) {
    var m = ipeSafeJsonParse(cfg()[IPE_CARD_LOCKS[kind].key], null);
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
}
function ipeCardLockList(kind) { return kind === "common" ? [IPE_COMMON_NONE].concat(ipeGetCommonBlocks()) : kind === "tpl" ? ipeGetBaseTemplates() : kind === "rule" ? ipeGetRulePresets() : ipePresetList.apply(null, LP); }
function ipeCardLockActive(kind) { return kind === "common" ? (ipeGetCommonBlock(ipeCommonInUseId()) || IPE_COMMON_NONE) : kind === "tpl" ? ipeGetActiveTemplateItem() : kind === "rule" ? ipeGetActiveRuleItem() : ipePresetItem.apply(null, LP); }
function ipeCardLockSetActive(kind, id) {
    if (kind === "common") {   // 切过去的是「现在挂的」；编辑区顺手跟过去
        var blkC = id === IPE_COMMON_NONE.id ? null : ipeGetCommonBlock(id);
        saveCritical("commonInUse", blkC ? blkC.id : "");
        if (blkC) saveCritical("activeCommonBlock", blkC.id);
        try { ipeRefreshCommonEditors(); } catch(e0) {}
    }
    else if (kind === "tpl") { saveCritical("activeBaseTemplate", id); try { ipeRefreshTemplateEditors(); } catch(e) {} }
    else if (kind === "rule") { saveCritical("activeRulePreset", id); try { ipeRefreshRuleEditors(); } catch(e1) {} }
    else { saveCritical(LP[1], id); try { ipeLedgerRefreshBotEditors(); } catch(e2) {} }
}
/* 画风、提取规则是生图那边的，说在生图状态行；挂账规则说在挂账状态行 */
function ipeCardLockSay(kind, t, color) { if (kind === "lrule") ipeLedgerStatus(t, color); else setStatus(t, color); }
/* 这张卡锁的那套；没锁 / 没开卡 / 锁的被删了 → null */
function ipeCardLockedItem(kind) {
    var k = ipeAnchorCardKey(); if (!k) return null;
    var id = ipeCardLockMap(kind)[k]; if (!id) return null;
    var list = ipeCardLockList(kind);
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
}
function ipeCardLockCurrent(kind) {
    var L = IPE_CARD_LOCKS[kind], k = ipeAnchorCardKey();
    if (!k) { ipeCardLockSay(kind, "先打开一张角色卡的聊天，再锁" + L.what, "#d4726a"); return false; }
    ipeCardLockSync();
    var item = ipeCardLockActive(kind), m = ipeCardLockMap(kind);
    m[k] = item.id; saveCritical(L.key, JSON.stringify(m));
    ipeCardLockRefreshUI();
    ipeCardLockSay(kind, "🔒 「" + (ipeAnchorCardLabel() || "这张卡") + "」已锁定" + L.what + "「" + (item.name || "") + "」：以后换到这张卡自动切到它", "#6ec577");
    return true;
}
function ipeCardUnlock(kind) {
    var L = IPE_CARD_LOCKS[kind], k = ipeAnchorCardKey(); if (!k) return false;
    var m = ipeCardLockMap(kind); if (!(k in m)) return false;
    delete m[k]; saveCritical(L.key, JSON.stringify(m));
    ipeCardLockRefreshUI();
    ipeCardLockSay(kind, "🔓 「" + (ipeAnchorCardLabel() || "这张卡") + "」的" + L.what + "已解锁：换到这张卡不再自动切，下拉停在哪套就用哪套", "#6ec577");
    return true;
}
/* 核一遍：换了卡（或这个页面第一次核）就把锁的那套切上来。同一张卡里不重复切，在锁了的卡上手动换的那套要留得住。
   say = 切了就在状态行说一声（换聊天、载入时）；请求路上核出来的只记进体检流水，不抢状态行。
   imgNote = 生图状态行上要一起说的另一句（换聊天时刚切过去的锚点），只在这边也切了东西时才并进来。返回切了哪几样。 */
function ipeCardLockSync(say, imgNote) {
    var k = "";
    try { k = ipeAnchorCardKey(); } catch(e) {}
    if (k === ipeCardLockSeen) return [];
    ipeCardLockSeen = k;
    var switched = [], img = imgNote ? [String(imgNote)] : [], led = [];   // 同一条状态行的几样合成一句说，不然后一句盖掉前一句
    if (k) IPE_CARD_LOCK_KINDS.forEach(function(kind){
        try {
            var it = ipeCardLockedItem(kind); if (!it || ipeCardLockActive(kind).id === it.id) return;
            ipeCardLockSetActive(kind, it.id); switched.push(kind);
            (kind === "lrule" ? led : img).push(IPE_CARD_LOCKS[kind].what + "：「" + (it.name || "") + "」");
        } catch(e2) {}
    });
    if (switched.length) {
        if (say) {
            if (img.length) setStatus("🔒 这张卡锁定的" + img.join("、"), "#6ec577");
            if (led.length) ipeLedgerStatus("🔒 这张卡锁定的" + led.join("、"), "#6ec577");
        } else ipeLog("系统", "🔒 这张卡锁定的" + img.concat(led).join("、") + "（换卡了，自动切过去）");
    }
    try { ipeCardLockRefreshUI(); } catch(e3) {}
    return switched;
}
function ipeCardLockRefreshUI() {
    var k = ipeAnchorCardKey(), label = ipeAnchorCardLabel() || "这张卡";
    IPE_CARD_LOCK_KINDS.forEach(function(kind){
        var L = IPE_CARD_LOCKS[kind], it = ipeCardLockedItem(kind), lockedId = k ? ipeCardLockMap(kind)[k] : "", cur = null;
        try { cur = ipeCardLockActive(kind); } catch(e) {}
        var temp = !!(it && cur && cur.id !== it.id), txt;
        if (!k) txt = "没有打开角色卡：用下拉当前选中的" + L.what + "。";
        else if (temp) txt = "🔒 「" + label + "」锁的是「" + it.name + "」，现在临时换成了「" + cur.name + "」：这会儿按「" + cur.name + "」来；下次换到这张卡（或页面重新载入）会切回「" + it.name + "」。想长期用「" + cur.name + "」，点「改锁成当前这套」。";
        else if (it) txt = "🔒 「" + label + "」已锁定「" + it.name + "」：每次换到这张卡自动切到它。";
        else if (lockedId) txt = "「" + label + "」锁定的" + L.what + "已被删除，现在用下拉当前选中的。";
        else txt = "「" + label + "」还没锁" + L.what + "：下拉停在哪套就用哪套，换卡不会自己变。选好后点「锁到这张卡」，以后换到这张卡自动切回这套。";
        ["ipe-", "iped-"].forEach(function(p){
            var e = q("#" + p + L.pre + "-lock-info"); if (e) e.textContent = txt;
            var u = q("#" + p + L.pre + "-unlock"); if (u) u.style.display = (k && lockedId) ? "" : "none";
            var b = q("#" + p + L.pre + "-lock"); if (!b) return;
            /* 公共块的锁就在画风的锁上面一点，两排字一样容易点错：公共块那排写明是公共块 */
            var lbl = kind === "common" ? (temp ? "🔒 公共块改锁成当前这份" : "🔒 公共块锁到这张卡") : (temp ? "🔒 改锁成当前这套" : "🔒 锁到这张卡");
            if (b.tagName === "INPUT") b.value = lbl; else b.textContent = lbl;
            b.disabled = !k;
        });
    });
    try { ipeGachaRefreshUI(); } catch(eGa) {}   // 2.50.0 盲盒那一块（哪样锁着不抽、这张卡用哪份）
    try { ipeCardOverviewRefresh(); } catch(eOv) {}
}
/* 体检报告里那半句 */
function ipeCardLockNote(kind) {
    var it = ipeCardLockedItem(kind); if (!it) return "";
    return ipeCardLockActive(kind).id === it.id ? "（🔒 这张卡锁的就是它）" : "（🔒 这张卡锁的是「" + (it.name || "") + "」，现在临时换了）";
}

/* ============================================================
   🎲 盲盒（2.50.0）
   画风、提取规则、公共块三样各自能开「随机」：每次提取前抽一次，抽到哪套用哪套。
   从哪些里面抽，是自己一个个勾的（画风两百多个，不是每个都想进盲盒；规则也不是每条都适合随机）。
   顺序固定：① 提取规则（开了随机就从勾的里面抽，没开就是现在这条）
            ② 公共块：固定 = 不动；跟着规则 = 这条规则写了「推荐公共块」就换成它，没写就不动；随机 = 从勾的里面抽
            ③ 画风（开了随机就从勾的里面抽）
   规则是领头的：很多条规则可以推荐同一份公共块（古代搞笑、现代搞笑都推荐「搞笑」那份），也可以不推荐。
   什么时候抽：自动提取、手动提取、重新生成，各抽一次；接口报错自动重试、只重提某一层、换画风重注入，都不重抽。
   不抽的：锁在这张卡上的那一样（想抽先解锁）；正开着编辑框在改的那一样（抽了会把正在打的字写进另一套里）。
   抽到的就是把「现在用的那套」换过去，跟手动在下拉里换一样，后面拼注入段、发请求走的全是原来的路；
   只是不叫存盘：抽一次只改内存里的设置，不存设置、不存聊天，贴进楼里那一下跟不开盲盒一模一样。
   三样都关着（默认）：gachaJson 是空的，第一行就回去了，什么都不碰。
   配置按卡记：gachaJson = { "*": 通用那份, "<卡的键>": 这张卡自己那份 }；卡没有自己那份就用通用的。
   ============================================================ */
var IPE_GACHA_WHAT = { tpl: "画风", rule: "提取规则", common: "公共块" };
var IPE_GACHA_POOL = { tpl: "pt", rule: "pr", common: "pc" };
var IPE_GACHA_RAW = { tpl: "baseTemplatesJson", rule: "rulePresetsJson", common: "commonBlocksJson" };
var IPE_GACHA_EDIT = { tpl: ["ipe-base-template", "ipe-template-name"], rule: ["ipe-extract-rules", "ipe-rule-name"] };
var ipeGachaCache = null;        // { raw, map }：gachaJson 解析一次记着
var ipeGachaListCache = {};      // 每样的 { raw, items, by }：只留 id / 名字 / 分组 / 推荐公共块，不留正文
var ipeGachaLast = null;         // 最近一次提取抽到的：{ chat, floor, note }
var ipeGachaHeld = null;         // 「现在抽一次」抽好留给下一次提取的：{ card, sig, res }
var ipeGachaUiTimer = null, ipeGachaUiPending = null;
var ipeGachaFollowed = "";       // 手动换规则时公共块跟着换成了哪份（总览那边的状态行要带一句）

function ipeGachaMap() {
    var raw = cfg().gachaJson;
    if (!raw) return {};
    if (ipeGachaCache && ipeGachaCache.raw === raw) return ipeGachaCache.map;
    var m = ipeSafeJsonParse(raw, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    ipeGachaCache = { raw: raw, map: m };
    return m;
}
function ipeGachaNorm(c) {
    c = (c && typeof c === "object") ? c : {};
    function ids(a) { return Array.isArray(a) ? a.map(String) : []; }
    return { tpl: c.tpl === true, rule: c.rule === true, common: (c.common === "follow" || c.common === "random") ? c.common : "fixed",
             pt: ids(c.pt), pr: ids(c.pr), pc: ids(c.pc) };
}
function ipeGachaCardKey() { try { return ipeAnchorCardKey() || ""; } catch(e) { return ""; } }
/* 这张卡有没有自己那份 */
function ipeGachaOwn() { var k = ipeGachaCardKey(); return !!(k && ipeGachaMap()[k]); }
/* 这张卡现在按哪份来：自己有就用自己的，没有用通用的 */
function ipeGachaConf() {
    if (!cfg().gachaJson) return ipeGachaNorm(null);
    var m = ipeGachaMap(), k = ipeGachaCardKey();
    return ipeGachaNorm((k && m[k]) || m["*"]);
}
function ipeGachaOn(conf) { conf = conf || ipeGachaConf(); return !!(conf.tpl || conf.rule || conf.common !== "fixed"); }
function ipeGachaWrite(m) { saveCritical("gachaJson", JSON.stringify(m)); }
function ipeGachaSave(conf) {
    var m = JSON.parse(JSON.stringify(ipeGachaMap())), k = ipeGachaCardKey();
    m[(k && m[k]) ? k : "*"] = ipeGachaNorm(conf);
    ipeGachaWrite(m);
}
/* 这张卡单独一份：开 = 把通用那份抄一份给这张卡，以后在这张卡上改的只管这张卡；关 = 删掉，回去用通用的 */
function ipeGachaSetOwn(on) {
    var k = ipeGachaCardKey(); if (!k) return false;
    var m = JSON.parse(JSON.stringify(ipeGachaMap()));
    if (on) { if (!m[k]) m[k] = ipeGachaNorm(m["*"]); } else delete m[k];
    ipeGachaWrite(m);
    return true;
}
/* 某一样现有的那些（不带正文）。列表原文没变就用记着的：画风两百多套、每套几千字，不能每抽一次都整份解析 */
function ipeGachaItems(kind) {
    var raw = cfg()[IPE_GACHA_RAW[kind]], hit = ipeGachaListCache[kind];
    if (hit && raw && hit.raw === raw) return hit;
    var list = kind === "tpl" ? ipeGetBaseTemplates() : kind === "rule" ? ipeGetRulePresets() : ipeGetCommonBlocks();
    var by = {}, items = list.map(function(it){
        var o = { id: it.id, name: it.name || "" };
        if (kind === "rule") o.common = it.common || "";
        if (kind === "tpl") o.group = ipeTplGroupOf(it);
        by[it.id] = o;
        return o;
    });
    return (ipeGachaListCache[kind] = { raw: raw, items: items, by: by });
}
/* 勾了的里面现在还在的那些 */
function ipeGachaPool(kind, conf) {
    var by = ipeGachaItems(kind).by;
    return (conf || ipeGachaConf())[IPE_GACHA_POOL[kind]].filter(function(id){ return !!by[id]; });
}
function ipeGachaLocked(kind) {
    try { var k = ipeGachaCardKey(); return !!(k && ipeCardLockMap(kind)[k] && ipeCardLockedItem(kind)); } catch(e) { return false; }
}
/* 这一样的编辑框是不是正开着（光标在里面，或者放大编辑正开着它）：这时候换「现在用的那套」，接着打的字就写进另一套里了 */
function ipeGachaEditing(kind) {
    var ids = IPE_GACHA_EDIT[kind]; if (!ids) return false;
    try {
        var d = ipeRootDocument(), a = d.activeElement || document.activeElement;
        var id = a ? String(a.id || "").replace(/^iped-/, "ipe-") : "";
        var ov = d.getElementById("ipe-zoom-overlay");
        if (ov && ov.__ipeZid) id = ov.__ipeZid;
        return ids.indexOf(id) >= 0;
    } catch(e) { return false; }
}
/* 从 pool 里抽一个。两个以上就不连着抽到现在这个（盲盒连开两个一样的没意思） */
function ipeGachaPick(pool, cur) {
    if (!pool.length) return "";
    var c = pool.length > 1 ? pool.filter(function(id){ return id !== cur; }) : pool;
    return c[Math.floor(Math.random() * c.length)] || c[0];
}
function ipeGachaSig() { var c = cfg(); return [c.activeRulePreset, c.commonInUse, c.activeBaseTemplate].join("|"); }
/* 抽一次，把抽到的换成「现在用的」。只改内存里的设置，不叫任何存盘。
   返回 { parts: 这次定下来的几样, skip: 开了随机但没抽的原因, changed: { 哪样真的换了 } }；三样都关着返回 null。 */
function ipeGachaDraw() {
    if (!cfg().gachaJson) return null;   // 从没开过：一步都不多走
    var conf = ipeGachaConf();
    if (!ipeGachaOn(conf)) return null;
    try { ipeCardLockSync(); } catch(eK) {}
    var c = cfg(), parts = [], skip = [], changed = {};
    function set(kind, key, id) { if (String(c[key] == null ? "" : c[key]) !== id) { c[key] = id; changed[kind] = true; } }
    function blocked(kind) { return ipeGachaLocked(kind) ? "锁在这张卡上" : (ipeGachaEditing(kind) ? "正在编辑" : ""); }
    function roll(kind, key, label) {
        var why = blocked(kind);
        if (why) { skip.push(IPE_GACHA_WHAT[kind] + why + "，没抽"); return; }
        var pool = ipeGachaPool(kind, conf);
        if (!pool.length) { skip.push(IPE_GACHA_WHAT[kind] + "一个都没勾，没抽"); return; }
        var id = ipeGachaPick(pool, String(c[key] || ""));
        set(kind, key, id);
        parts.push(label + "「" + ipeGachaItems(kind).by[id].name + "」");
    }
    // ① 提取规则
    if (conf.rule) roll("rule", "activeRulePreset", "规则");
    // ② 公共块
    if (conf.common === "random") roll("common", "commonInUse", "公共块");
    else if (conf.common === "follow") {
        if (ipeGachaLocked("common")) skip.push("公共块锁在这张卡上，没跟");
        else {
            var rules = ipeGachaItems("rule"), r = rules.by[c.activeRulePreset] || rules.items[0];
            var blk = r && r.common ? ipeGachaItems("common").by[r.common] : null;
            if (blk) { set("common", "commonInUse", blk.id); parts.push("公共块「" + blk.name + "」"); }   // 这条规则没推荐：不动
        }
    }
    // ③ 画风
    if (conf.tpl) roll("tpl", "activeBaseTemplate", "画风");
    return { parts: parts, skip: skip, changed: changed };
}
function ipeGachaNote(r) {
    if (!r) return "";
    return (r.parts.length ? "（🎲 " + r.parts.join(" · ") + "）" : "") + (r.skip.length ? "（🎲 " + r.skip.join("；") + "）" : "");
}
/* 提取开头叫的。返回状态行上要带的那半句 */
function ipeGachaBeforeExtract(floorNo) {
    var held = ipeGachaHeld; ipeGachaHeld = null;
    if (!cfg().gachaJson) { ipeGachaLast = null; return ""; }
    var r = (held && held.card === ipeGachaCardKey() && held.sig === ipeGachaSig() && ipeGachaOn()) ? held.res : ipeGachaDraw();   // 刚才手动抽好的那一手还原样摆着：就用它，不再抽
    if (!r) { ipeGachaLast = null; return ""; }
    var any = false; for (var k in r.changed) any = true;
    if (any && r !== (held && held.res)) ipeGachaUiLater(r.changed);
    var note = ipeGachaNote(r);
    ipeGachaLast = { chat: ipeChatKey(), floor: floorNo, note: note };
    if (note) ipeLog("生图", "🎲 第 " + floorNo + " 楼：" + (r.parts.length ? "抽到 " + r.parts.join(" · ") : "") + (r.skip.length ? (r.parts.length ? "；" : "") + r.skip.join("；") : ""));
    return note;
}
/* 重试的那次不重抽，状态行还带着头一次抽到的 */
function ipeGachaRetryNote(floorNo) {
    return (ipeGachaLast && ipeGachaLast.floor === floorNo && ipeGachaLast.chat === ipeChatKey()) ? ipeGachaLast.note : "";
}
/* 抽完把下拉、编辑框跟过去。不在抽的那一下做：请求先发出去，隔一小会儿再动界面。 */
function ipeGachaUiLater(changed) {
    ipeGachaUiPending = Object.assign(ipeGachaUiPending || {}, changed);
    if (ipeGachaUiTimer) return;
    ipeGachaUiTimer = setTimeout(function(){ ipeGachaUiTimer = null; ipeGachaFlushUI(); }, 250);
}
/* 抽完界面怎么跟：列表没变，变的只是选中了哪个。所以不重建下拉（画风两百多套，四个下拉重填一遍很重），只把选中项拨过去；
   规则、公共块东西少，名字和正文当场跟上；画风的模板名、正文、分组那几格要把整份画风解析一遍，等这一块看得见的时候再跟（ipeGachaCatchUp）。
   force = 连光标所在的那个编辑框也写（人刚点进去、还没打字的那一下用：不然框里还是上一套的字，一打就存进新抽到的那套里）。 */
var ipeGachaStale = { tpl: false };
function ipeGachaSetSel(id, v) {
    var el = q("#" + id); if (!el) return;
    try { if (el.ownerDocument.activeElement === el) return; } catch(e) {}   // 正点开着的不碰
    if (el.value !== v) el.value = v;
    if ("__ipeVal" in el) el.__ipeVal = el.value === v ? v : null;   // 总览里的下拉自己记着选中的是谁
}
function ipeGachaFlushUI(force) {
    var ch = ipeGachaUiPending; ipeGachaUiPending = null;
    if (ipeGachaUiTimer) { clearTimeout(ipeGachaUiTimer); ipeGachaUiTimer = null; }
    if (ch) {
        var c = cfg(), act = null; try { act = ipeRootDocument().activeElement; } catch(e0) {}
        if (ch.rule) {
            try {
                var rid = String(c.activeRulePreset || ""), r = null;
                ipeGetRulePresets().forEach(function(x){ if (x.id === rid) r = x; });
                ["ipe-rule-slot", "iped-rule-slot", "ipe-card-sel-rule"].forEach(function(id){ ipeGachaSetSel(id, rid); });
                if (r) {
                    [["rule-name", r.name], ["extract-rules", r.value]].forEach(function(f){
                        ["ipe-", "iped-"].forEach(function(p){ var el = q("#" + p + f[0]); if (el && (force || el !== act) && el.value !== f[1]) el.value = f[1] || ""; });
                    });
                    var rb = (r.common && ipeGetCommonBlock(r.common)) ? r.common : "";
                    ["ipe-rule-common", "iped-rule-common"].forEach(function(id){ ipeGachaSetSel(id, rb); });
                }
            } catch(e1) {}
        }
        if (ch.common) {
            var cid = ipeCommonInUseId();
            ["ipe-template-common", "iped-template-common", "ipe-card-sel-common"].forEach(function(id){ ipeGachaSetSel(id, cid); });
            try { ipeRefreshCommonUseUI(); } catch(e2) {}
        }
        if (ch.tpl) {
            var tid = String(c.activeBaseTemplate || "");
            ["ipe-template-slot", "iped-template-slot", "ipe-reinject-tpl", "iped-reinject-tpl", "ipe-card-sel-tpl"].forEach(function(id){ ipeGachaSetSel(id, tid); });
            ipeGachaStale.tpl = true;
        }
    }
    ipeGachaCatchUp(force);
    return !!ch;
}
/* 画风模板那一块（模板名、正文、分组、按分组筛过的下拉）还停在上一套：这一块看得见了、或者人要往里打字了，就整面刷一次 */
function ipeGachaCatchUp(force) {
    if (!ipeGachaStale.tpl) return false;
    if (!force && !ipeElementShown(q("#ipe-base-template")) && !ipeElementShown(q("#iped-base-template"))) return false;
    ipeGachaStale.tpl = false;
    try { ipeRefreshTemplateEditors(); } catch(e) {}
    if (force) {
        try {
            var t = ipeGetActiveTemplateItem();
            [["base-template", t.value], ["template-name", t.name]].forEach(function(f){
                ["ipe-", "iped-"].forEach(function(p){ var el = q("#" + p + f[0]); if (el && el.value !== f[1]) el.value = f[1] || ""; });
            });
        } catch(e3) {}
    }
    return true;
}
/* 「🎲 现在抽一次」：当场抽、当场换，下一次提取就用这一手（不再重抽） */
function ipeGachaNow() {
    if (processing) { setStatus("正在提取，等这次完了再抽", "#c9a227"); return false; }
    var conf = ipeGachaConf();
    if (!ipeGachaOn(conf)) { setStatus("盲盒三样都关着：先打开至少一样的随机，再抽", "#c9a227"); return false; }
    var r = ipeGachaDraw();
    ipeGachaUiPending = Object.assign(ipeGachaUiPending || {}, r.changed); ipeGachaFlushUI();
    if (!r.parts.length) { setStatus("🎲 这次什么都没抽：" + r.skip.join("；"), "#c9a227"); return false; }
    ipeGachaHeld = { card: ipeGachaCardKey(), sig: ipeGachaSig(), res: r };
    setStatus("🎲 抽好了：" + r.parts.join(" · ") + "。下一次提取（或重新生成）就用这一手，不再重抽" + (r.skip.length ? "（" + r.skip.join("；") + "）" : ""), "#6ec577");
    ipeLog("生图", "🎲 手动抽了一次：" + r.parts.join(" · "));
    return true;
}
/* 公共块「跟着规则」：手动换了规则、改了规则的推荐、刚切到「跟着规则」，当场跟一次（提取时还会再核一遍）。
   这是人手点的，跟手动换公共块一样存设置。返回换过去的那份，没换返回 null。 */
function ipeGachaFollowRule() {
    ipeGachaFollowed = "";
    if (!cfg().gachaJson) return null;
    if (ipeGachaConf().common !== "follow" || ipeGachaLocked("common")) return null;
    var r = ipeGetActiveRuleItem(), blk = r && r.common ? ipeGetCommonBlock(r.common) : null;
    if (!blk || ipeCommonInUseId() === blk.id) return null;
    saveCritical("commonInUse", blk.id);
    try { ipeRefreshCommonEditors(); } catch(e) {}
    ipeGachaFollowed = blk.name || "";
    return blk;
}
/* 提取规则的「推荐公共块」 */
function ipeSetRuleCommon(id) {
    var list = ipeGetRulePresets(), active = ipeGetActiveRuleId(), blk = ipeGetCommonBlock(id);
    for (var i = 0; i < list.length; i++) if (list[i].id === active) { if (blk) list[i].common = blk.id; else delete list[i].common; break; }
    ipeSaveRulePresets(list);
}
function ipeRefreshRuleCommonSelect() {
    var it = ipeGetActiveRuleItem() || {}, blk = ipeGetCommonBlock(it.common);
    var opts = [{ id: "", name: "（不推荐）" }].concat(ipeSortByName(ipeGetCommonBlocks()));
    ["ipe-rule-common", "iped-rule-common"].forEach(function(id){ ipeFillSelect(id, opts, blk ? blk.id : ""); });
}
/* 「这张卡」总览里那半句：这一行是不是在盲盒里 */
function ipeGachaTip(kind) {
    if (!cfg().gachaJson || !IPE_GACHA_POOL[kind]) return "";
    var conf = ipeGachaConf(), mode = kind === "common" ? conf.common : (conf[kind] ? "random" : "fixed");
    if (mode === "fixed") return "";
    if (ipeGachaLocked(kind)) return "🎲 盲盒开着，但它锁在这张卡上，不抽";
    if (mode === "follow") return "🎲 跟着提取规则换";
    var n = ipeGachaPool(kind, conf).length;
    return n ? "🎲 每次提取从 " + n + " 个里抽" : "🎲 开了随机，但一个都没勾";
}
/* 体检报告里那一行 */
function ipeGachaDiag() {
    var conf = ipeGachaConf();
    if (!ipeGachaOn(conf)) return "关着";
    var bits = [];
    ["rule", "common", "tpl"].forEach(function(kind){
        var mode = kind === "common" ? conf.common : (conf[kind] ? "random" : "fixed");
        if (mode === "fixed") return;
        bits.push(IPE_GACHA_WHAT[kind] + (mode === "follow" ? " 跟着规则" : " 随机（勾了 " + ipeGachaPool(kind, conf).length + " 个）") + (ipeGachaLocked(kind) ? "（🔒 锁着不抽）" : ""));
    });
    return bits.join("｜") + "｜" + (ipeGachaOwn() ? "这张卡自己那份" : "通用那份") + (ipeGachaLast && ipeGachaLast.note ? "｜上一次：第 " + ipeGachaLast.floor + " 楼" + ipeGachaLast.note : "");
}

/* 后悔药那边：记一笔时带上这次用的画风、公共块（盲盒开着才带）；换回去时一起换回当时的 */
function ipeGachaStamp() {
    if (!cfg().gachaJson || !ipeGachaOn()) return null;
    return { t: String(cfg().activeBaseTemplate || ""), c: ipeCommonInUseId() };
}
function ipeGachaRestore(it) {
    if (!it || it.t == null) return "";
    var c = cfg(), said = [], ch = {};
    var t = ipeGachaItems("tpl").by[it.t];
    if (t && c.activeBaseTemplate !== t.id) { c.activeBaseTemplate = t.id; ch.tpl = true; said.push("画风「" + t.name + "」"); }
    var cid = String(it.c || ""), blk = cid ? ipeGachaItems("common").by[cid] : null;
    if ((blk || !cid) && ipeCommonInUseId() !== cid) { c.commonInUse = cid; ch.common = true; said.push(blk ? "公共块「" + blk.name + "」" : "不挂公共块"); }
    if (!said.length) return "";
    ipeGachaHeld = null;
    ipeGachaUiPending = Object.assign(ipeGachaUiPending || {}, ch); ipeGachaFlushUI();
    return "（" + said.join("、") + "也换回当时的）";
}
/* 抽完到界面跟过去之间有一小会儿：这会儿人点进画风 / 规则的编辑框，先把界面跟上再让他打字 */
function ipeGachaBindFocus() {
    var d = ipeRootDocument(); if (d.__ipeGachaFocus) return; d.__ipeGachaFocus = true;
    d.addEventListener("focusin", function(ev){
        if (!ipeGachaUiPending && !ipeGachaStale.tpl) return;
        var id = ev.target ? String(ev.target.id || "").replace(/^iped-/, "ipe-") : "";
        if (IPE_GACHA_EDIT.tpl.indexOf(id) >= 0 || IPE_GACHA_EDIT.rule.indexOf(id) >= 0) ipeGachaFlushUI(true);
    }, true);
}
/* ---- 盲盒的界面：工作台里一个折叠（浮窗、抽屉各一份），勾选用放大编辑那个全屏弹层 ---- */
function ipeGachaPut(el, t) {
    if (!el || el.__ipeTxt === t) return;
    if (el.tagName === "INPUT") el.value = t; else el.textContent = t;
    el.__ipeTxt = t;
}
function ipeGachaBuild(d, p, panel) {
    var f = ipeUiFold(d, p + "-gacha", "🎲 盲盒", false);
    f.fold.id = p + "-gacha"; f.fold.classList.add("ipe-gacha");
    var b = f.body;
    function hint(id, text) {
        var h = d.createElement("div"); if (id) h.id = id;
        if (panel) h.className = "ipe-hint"; else h.style.cssText = "color:#888;font-size:12px;margin:4px 0";
        h.style.whiteSpace = "pre-line"; h.textContent = text || ""; b.appendChild(h); return h;
    }
    function btn(id, text) {
        var x = d.createElement(panel ? "button" : "input"); x.id = id; x.type = "button";
        if (panel) { x.className = "ipe-btn"; x.textContent = text; } else { x.className = "menu_button"; x.value = text; }
        x.style.margin = "0"; return x;
    }
    function wide(x) { x.style.flex = "1 1 100%"; x.style.whiteSpace = "nowrap"; return x; }   // 挑选按钮单独占一整行：字多（勾了几个 / 共几个），跟开关挤一行会折成三行
    function row() { var r = d.createElement("div"); r.className = "ipe-gacha-row"; r.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0"; b.appendChild(r); return r; }
    function check(id, text) {
        var l = d.createElement("label"); l.style.cssText = "display:flex;align-items:center;gap:6px;flex-direction:row;flex:1 1 auto;margin:0";
        var c = d.createElement("input"); c.type = "checkbox"; c.id = id;
        l.appendChild(d.createTextNode(text + " ")); l.appendChild(c); return l;
    }
    hint("", "每次提取前先抽一次：提取规则 → 公共块 → 画风。从哪些里面抽，自己勾。三样都关着就跟平时一样。");
    var r1 = row(); r1.appendChild(check(p + "-gacha-rule", "① 提取规则随机")); r1.appendChild(wide(btn(p + "-gacha-pick-rule", "挑规则")));
    var r2 = row(), l2 = d.createElement("label"); l2.style.cssText = "display:flex;align-items:center;gap:6px;flex-direction:row;flex:1 1 auto;margin:0;min-width:0";
    var s2 = d.createElement("select"); s2.id = p + "-gacha-common"; if (!panel) s2.className = "text_pole"; s2.style.cssText = "flex:1 1 auto;min-width:0;margin:0";
    [["fixed", "固定：用我选的那份"], ["follow", "跟着规则：用规则推荐的那份"], ["random", "随机：从勾的里面抽"]].forEach(function(o){
        var op = d.createElement("option"); op.value = o[0]; op.textContent = o[1]; s2.appendChild(op);
    });
    var t2 = d.createElement("span"); t2.textContent = "② 公共块"; t2.style.cssText = "flex:0 0 auto;white-space:nowrap"; l2.appendChild(t2); l2.appendChild(s2); r2.appendChild(l2); r2.appendChild(wide(btn(p + "-gacha-pick-common", "挑公共块")));
    var r3 = row(); r3.appendChild(check(p + "-gacha-tpl", "③ 画风随机")); r3.appendChild(wide(btn(p + "-gacha-pick-tpl", "挑画风")));
    var r4 = row(); r4.appendChild(check(p + "-gacha-own", "这张卡单独一份"));
    var r5 = row(); r5.appendChild(wide(btn(p + "-gacha-now", "🎲 现在抽一次")));
    hint(p + "-gacha-info", "");

    function done(msg, color) { try { ipeCardLockRefreshUI(); } catch(e) {} if (msg) setStatus(msg, color || "#6ec577"); }
    ["rule", "tpl"].forEach(function(kind){
        var c = b.querySelector("#" + p + "-gacha-" + kind);
        c.addEventListener("change", function(){
            var conf = ipeGachaConf(); conf[kind] = !!c.checked; ipeGachaSave(conf);
            var n = ipeGachaPool(kind, conf).length, what = IPE_GACHA_WHAT[kind];
            if (!c.checked) done("🎲 " + what + "不随机了：下拉里选的是哪套就用哪套");
            else if (!n) { done("🎲 " + what + "随机开了，但还一个都没勾：先勾几个", "#c9a227"); ipeGachaPickerOpen(kind); }
            else done("🎲 " + what + "随机开了：每次提取从勾的 " + n + " 个里抽");
        });
    });
    s2.addEventListener("change", function(){
        var conf = ipeGachaConf(); conf.common = s2.value; ipeGachaSave(conf); conf = ipeGachaConf();
        if (conf.common === "follow") {
            var blk = ipeGachaFollowRule();
            done("🎲 公共块跟着规则：用的那条规则推荐了哪份就挂哪份，没推荐就不动" + (blk ? "（现在这条推荐的是「" + blk.name + "」，已经换过去了）" : ""));
        } else if (conf.common === "random") {
            var n = ipeGachaPool("common", conf).length;
            if (!n) { done("🎲 公共块随机开了，但还一个都没勾：先勾几个", "#c9a227"); ipeGachaPickerOpen("common"); }
            else done("🎲 公共块随机开了：每次提取从勾的 " + n + " 个里抽");
        } else done("🎲 公共块固定：你挂的是哪份就用哪份");
    });
    ["rule", "common", "tpl"].forEach(function(kind){
        b.querySelector("#" + p + "-gacha-pick-" + kind).addEventListener("click", function(){ ipeGachaPickerOpen(kind); });
    });
    var own = b.querySelector("#" + p + "-gacha-own");
    own.addEventListener("change", function(){
        var label = ipeAnchorCardLabel() || "这张卡";
        if (!ipeGachaSetOwn(!!own.checked)) { own.checked = false; done("先打开一张角色卡的聊天", "#d4726a"); return; }
        done(own.checked ? "🎲 「" + label + "」有自己的盲盒设置了：先照通用那份抄了一份，以后在这张卡上改的只管这张卡"
                         : "🎲 「" + label + "」不单独设了：回去用通用那份");
    });
    b.querySelector("#" + p + "-gacha-now").addEventListener("click", function(){ ipeGachaNow(); });
    return f.fold;
}
function ipeGachaRefreshUI() {
    var has = false; ["ipe", "iped"].forEach(function(p){ if (q("#" + p + "-gacha")) has = true; });
    if (!has) return;
    var conf = ipeGachaConf(), on = ipeGachaOn(conf), k = ipeGachaCardKey(), own = ipeGachaOwn(), label = ipeAnchorCardLabel() || "这张卡";
    var cnt = {}, tot = {}, lock = {}, mode = { rule: conf.rule ? "random" : "fixed", common: conf.common, tpl: conf.tpl ? "random" : "fixed" };
    ["rule", "common", "tpl"].forEach(function(kind){
        tot[kind] = ipeGachaItems(kind).items.length; cnt[kind] = ipeGachaPool(kind, conf).length;
        lock[kind] = mode[kind] !== "fixed" && ipeGachaLocked(kind);
    });
    var bits = [], lines = [];
    if (mode.rule === "random") bits.push("规则随机");
    if (mode.common !== "fixed") bits.push(mode.common === "follow" ? "公共块跟着规则" : "公共块随机");
    if (mode.tpl === "random") bits.push("画风随机");
    if (!on) lines.push("三样都关着：跟平时一样，下拉里选的是哪套就用哪套。");
    else {
        lines.push("每次提取（自动、手动、重新生成）前抽一次，抽到什么会写在状态行上。");
        ["rule", "common", "tpl"].forEach(function(kind){
            var what = IPE_GACHA_WHAT[kind];
            if (lock[kind]) lines.push("🔒 " + what + "锁在这张卡上，不" + (mode[kind] === "follow" ? "跟" : "抽") + "；想让它动，先去解锁。");
            else if (mode[kind] === "random" && !cnt[kind]) lines.push("⚠ " + what + "开了随机，但一个都没勾：点「挑" + (kind === "rule" ? "规则" : what) + "」勾几个，不然不抽。");
        });
        if (mode.common === "follow") lines.push("公共块跟着规则：用的那条规则写了「推荐公共块」就换成它，没写就不动。推荐哪份，在下面「提取规则」里每条规则自己选。");
        lines.push("开着随机的那几样，手动选的只管到下一次提取之前；想固定用某一个，把它的随机关掉，或者把它锁到这张卡。");
    }
    lines.push(!k ? "没有打开角色卡：改的是通用那份。" : (own ? "现在改的是「" + label + "」自己这份，别的卡不受影响。" : "现在改的是通用那份：没单独设过的卡都按它来。"));
    var title = on ? "🎲 盲盒 · " + bits.join(" · ") : "🎲 盲盒（随机抽画风 / 规则 / 公共块）· 关着", info = lines.join("\n");
    ["ipe", "iped"].forEach(function(p){
        var box = q("#" + p + "-gacha"); if (!box) return;
        if (!box.__ipe) {
            box.__ipe = { sum: box.querySelector(":scope > summary") };
            ["rule", "tpl", "common", "own", "now", "info", "pick-rule", "pick-common", "pick-tpl"].forEach(function(s){ box.__ipe[s] = box.querySelector("#" + p + "-gacha-" + s); });
        }
        var e = box.__ipe;
        ipeGachaPut(e.sum, title); ipeGachaPut(e.info, info);
        if (e.rule.checked !== conf.rule) e.rule.checked = conf.rule;
        if (e.tpl.checked !== conf.tpl) e.tpl.checked = conf.tpl;
        if (e.common.value !== conf.common && e.common.ownerDocument.activeElement !== e.common) e.common.value = conf.common;
        if (e.own.checked !== own) e.own.checked = own;
        if (e.own.disabled !== !k) e.own.disabled = !k;
        ipeGachaPut(e["pick-rule"], "挑规则（勾了 " + cnt.rule + " / 共 " + tot.rule + "）");
        ipeGachaPut(e["pick-common"], "挑公共块（勾了 " + cnt.common + " / 共 " + tot.common + "）");
        ipeGachaPut(e["pick-tpl"], "挑画风（勾了 " + cnt.tpl + " / 共 " + tot.tpl + "）");
        var showC = conf.common === "random" ? "" : "none";
        if (e["pick-common"].style.display !== showC) e["pick-common"].style.display = showC;
    });
}
/* 勾选弹层：借放大编辑那个全屏弹层的壳（皮肤、层级、关法都现成）。画风按分组排，能整组勾；名字能搜；全选 / 全不选只管搜出来的那些。
   点「完成」、点遮罩、按 Esc 都算数：关的时候存一次。 */
function ipeGachaPickerOpen(kind) {
    var d = ipeRootDocument(), conf = ipeGachaConf(), src = ipeGachaItems(kind), what = IPE_GACHA_WHAT[kind];
    var sel = {}, before = ipeGachaPool(kind, conf); before.forEach(function(id){ sel[id] = true; });
    var ta = d.createElement("textarea");
    ipeZoomOpen(ta);
    var ov = d.getElementById("ipe-zoom-overlay"); if (!ov) return false;
    ov.__ipeZid = "ipe-gacha-pick-" + kind;
    var big = ov.querySelector(".ipe-zoom-ta"), close = ov.querySelector(".ipe-zoom-close"), count = ov.querySelector(".ipe-zoom-count");
    var cp = ov.querySelector(".ipe-zoom-copy"), clr = ov.querySelector(".ipe-zoom-clear"), title = ov.querySelector(".ipe-zoom-title");
    if (cp) cp.style.display = "none"; if (clr) clr.style.display = "none";
    big.style.display = "none";
    if (title) title.textContent = "🎲 进盲盒的" + what;
    var bar = d.createElement("div"); bar.className = "ipe-gacha-bar";
    bar.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 12px 0;flex:0 0 auto";
    var find = d.createElement("input"); find.type = "search"; find.className = "ipe-gacha-find"; find.placeholder = "搜名字";
    find.style.cssText = "flex:1 1 120px;min-width:0;font-size:16px;padding:6px 10px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font-family:inherit;box-sizing:border-box";   // 16px：iPhone 上点进去不会把页面放大
    function mini(cls, text) { var x = d.createElement("button"); x.type = "button"; x.className = cls; x.textContent = text; x.style.cssText = close.style.cssText; return x; }
    var all = mini("ipe-gacha-all", "全选"), none = mini("ipe-gacha-none", "全不选");
    bar.appendChild(find); bar.appendChild(all); bar.appendChild(none);
    var list = d.createElement("div"); list.className = "ipe-gacha-list";
    list.style.cssText = "flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;margin:8px 12px 12px;font-size:14px;line-height:1.5";
    big.parentNode.insertBefore(bar, big); big.parentNode.insertBefore(list, big);

    var rows = [], groups = [], blocks = kind === "rule" ? ipeGachaItems("common").by : null;
    function addRow(it, g) {
        var lab = d.createElement("label"); lab.className = "ipe-gacha-item";
        lab.style.cssText = "display:flex;align-items:flex-start;gap:8px;padding:8px 2px;border-bottom:1px solid rgba(128,128,128,.22);cursor:pointer;margin:0" + (g ? ";padding-left:14px" : "");
        var c = d.createElement("input"); c.type = "checkbox"; c.setAttribute("data-id", it.id); c.checked = !!sel[it.id];
        c.style.cssText = "flex:0 0 auto;width:20px;height:20px;margin:1px 0 0";
        var tx = d.createElement("span"); tx.style.cssText = "flex:1 1 auto;min-width:0;overflow-wrap:anywhere"; tx.textContent = it.name || "（没起名）";
        lab.appendChild(c); lab.appendChild(tx);
        if (blocks && it.common && blocks[it.common]) {
            var rec = d.createElement("span"); rec.className = "ipe-gacha-rec"; rec.style.cssText = "flex:0 1 auto;font-size:12px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%";
            rec.textContent = "→ " + blocks[it.common].name; rec.title = "这条规则推荐的公共块"; lab.appendChild(rec);
        }
        list.appendChild(lab);
        var r = { id: it.id, name: String(it.name || "").toLowerCase(), el: lab, box: c, g: g }; rows.push(r); if (g) g.rows.push(r);
    }
    var sorted = ipeSortByName(src.items);
    var grouped = kind === "tpl" && sorted.some(function(it){ return !!it.group; });
    if (grouped) {
        var names = [], by = {};
        sorted.forEach(function(it){ var g = it.group || ""; if (!by[g]) { by[g] = []; names.push(g); } by[g].push(it); });
        var order = ipeSortByName(names.filter(Boolean).map(function(g){ return { id: g, name: g }; })).map(function(x){ return x.id; });
        if (by[""]) order.push("");
        order.forEach(function(gn){
            var head = d.createElement("label"); head.className = "ipe-gacha-group";
            head.style.cssText = "display:flex;align-items:center;gap:8px;padding:9px 2px 7px;border-bottom:1px solid rgba(128,128,128,.4);cursor:pointer;font-weight:600;margin:6px 0 0";
            var c = d.createElement("input"); c.type = "checkbox"; c.setAttribute("data-group", gn); c.style.cssText = "flex:0 0 auto;width:20px;height:20px;margin:0";
            var tx = d.createElement("span"); tx.style.cssText = "flex:1 1 auto;min-width:0";
            head.appendChild(c); head.appendChild(tx); list.appendChild(head);
            var g = { name: gn, head: head, box: c, text: tx, rows: [] }; groups.push(g);
            by[gn].forEach(function(it){ addRow(it, g); });
        });
    } else sorted.forEach(function(it){ addRow(it, null); });
    if (!rows.length) { var em = d.createElement("div"); em.style.cssText = "opacity:.7;padding:12px 2px"; em.textContent = "还没有" + what + "，先去建几个。"; list.appendChild(em); }

    function shown(r) { return r.el.style.display !== "none"; }
    function upd() {
        var n = 0; rows.forEach(function(r){ if (sel[r.id]) n++; });
        if (count) { count.style.display = ""; count.textContent = "勾了 " + n + " / 共 " + rows.length; }
        groups.forEach(function(g){
            var vis = g.rows.filter(shown), on = 0; vis.forEach(function(r){ if (sel[r.id]) on++; });
            var tot = 0; g.rows.forEach(function(r){ if (sel[r.id]) tot++; });
            g.box.checked = vis.length > 0 && on === vis.length; g.box.indeterminate = on > 0 && on < vis.length;
            g.text.textContent = (g.name || "未分组") + "（" + tot + " / " + g.rows.length + "）";
            g.head.style.display = vis.length ? "flex" : "none";
        });
    }
    function setRows(list2, v) { list2.forEach(function(r){ if (v) sel[r.id] = true; else delete sel[r.id]; r.box.checked = !!v; }); upd(); }
    find.addEventListener("input", function(){
        var kw = String(find.value || "").trim().toLowerCase();
        rows.forEach(function(r){ r.el.style.display = (!kw || r.name.indexOf(kw) >= 0) ? "flex" : "none"; });
        upd();
    });
    all.addEventListener("click", function(){ setRows(rows.filter(shown), true); });
    none.addEventListener("click", function(){ setRows(rows.filter(shown), false); });
    list.addEventListener("change", function(ev){
        var t = ev.target; if (!t || t.type !== "checkbox") return;
        if (t.hasAttribute("data-group")) {
            var gn = t.getAttribute("data-group");
            groups.forEach(function(g){ if (g.name === gn) setRows(g.rows.filter(shown), !!t.checked); });
            return;
        }
        var id = t.getAttribute("data-id"); if (t.checked) sel[id] = true; else delete sel[id];
        upd();
    });
    ta.addEventListener("change", function(){   // 关弹层时补发的那一下：存
        var pool = src.items.filter(function(it){ return !!sel[it.id]; }).map(function(it){ return it.id; });
        if (pool.join("\n") !== before.join("\n")) { var c2 = ipeGachaConf(); c2[IPE_GACHA_POOL[kind]] = pool; ipeGachaSave(c2); }
        try { ipeCardLockRefreshUI(); } catch(e) {}
        var on = kind === "common" ? ipeGachaConf().common === "random" : ipeGachaConf()[kind];
        setStatus("🎲 进盲盒的" + what + "：勾了 " + pool.length + " 个" + (!pool.length ? (on ? "。一个都没勾，" + what + "不会抽" : "") : (on ? "" : "。" + what + "的随机还关着，打开才抽")), pool.length || !on ? "#6ec577" : "#c9a227");
    });
    upd();
    return true;
}

/* ============================================================
   🃏 「这张卡」总览（2.40.0）
   跟着卡走的东西有七样：锚点、画风、公共块、提取规则、挂账规则（这五样能锁；公共块是 2.47.0 加的）、本卡要点、本卡长期指令（这两样本来就按卡记）。
   它们散在两页六个地方，开一张新卡要挨个翻过去设。面板最上面这张小卡把六样摆在一起：
   一眼看到这张卡现在用的是哪套、锁没锁；点名字跳到它在的地方；小锁点一下锁 / 解；一颗按钮把五样全锁上。
   它只是个遥控器：锁、解锁、跳转都调各自原来的函数，自己不存任何东西。
   2.54.0 多一行「预设」：酒馆的聊天补全预设（连同条目开关）锁不锁到这张卡——就是第三页那颗开关，在这儿也能点。
   它不算在「五样」里：「全锁」不碰它（锁了预设，进这张卡会替你换酒馆的预设，这事得自己点头）。
   2.48.0 中间那格换成下拉，直接在这儿换（以前得点过去再换）。换的时候是替你拨了一下原来那个下拉，
   走的是原来那一套（先核卡、存设置、刷新各处），所以跟在原地换一模一样。
   刷新很勤（锁、换卡、改设置都会刷）：下拉里的选项没变就不重写，选中的没变就不动，正在点开的那个不碰。
   ============================================================ */
var IPE_CARD_OV_JUMP = { anchor: "ipe-anchor-slot", tpl: "ipe-template-slot", common: "ipe-template-common", rule: "ipe-rule-slot", lrule: "ipe-ledger-prompt-slot", note: "ipe-ledger-note-slot", order: "ipe-card-order", preset: "ipe-bind-on", wb: "ipe-wb-on" };
/* 五样能锁的各自的状态：现在用的那套、锁的那套、是不是临时换了 */
function ipeCardOvState(kind) {
    if (kind === "anchor") {
        var lk = ipeAnchorLockedItem(), cur = ipeGetActiveAnchorItem() || {};
        return { id: (lk || cur).id, name: (lk || cur).name || "", locked: !!lk, temp: false, lockedName: lk ? lk.name : "" };   // 锚点锁了就一律用锁的那套，没有「临时换」
    }
    var it = ipeCardLockedItem(kind), c = ipeCardLockActive(kind) || {};
    var id = kind === "common" ? ipeCommonInUseId() : c.id;   // 公共块「不挂」在锁的表里记成 (none)，下拉里是空串
    return { id: id, name: c.name || "", locked: !!it, temp: !!(it && it.id !== c.id), lockedName: it ? it.name : "" };
}
function ipeCardOverviewRefresh() {
    var root = q("#ipe-card-ov"); if (!root) return;
    function put(el, t) { if (el && el.__ipeTxt !== t) { if (el.textContent !== t) el.textContent = t; el.__ipeTxt = t; } }   // 字没变就不写（2.48.0 连读都不读：记着上次写的）
    var k = ipeAnchorCardKey(), label = ipeAnchorCardLabel() || "这张卡", n = 0, todo = 0;
    ["anchor", "tpl", "common", "rule", "lrule"].forEach(function(kind){
        var row = ipeCardOvRow(root, kind); if (!row) return;
        var s = { name: "", locked: false, temp: false, lockedName: "" };
        try { s = ipeCardOvState(kind); } catch(e) {}
        if (s.locked && !s.temp) n++; else todo++;
        var b = row.__ipe.lock;
        try { ipeCardOvFill(kind, row, s.id); } catch(eF) {}
        put(row.__ipe.tip, s.temp ? "临时换的，这张卡锁的是「" + s.lockedName + "」" : ipeGachaTip(kind));   // 2.50.0 这一行在盲盒里就说一声
        if (b) {
            put(b, s.temp ? "🔒 改锁" : (s.locked ? "🔒 已锁" : "🔓 没锁"));
            b.classList.toggle("ipe-card-locked", s.locked && !s.temp);
            b.disabled = !k;
            b.title = !k ? "先打开一张角色卡的聊天" : (s.temp ? "锁成现在用的这套" : (s.locked ? "点一下解锁" : "点一下锁到这张卡"));
        }
    });
    var rn = ipeCardOvRow(root, "note");
    if (rn) {
        var ni = null; try { ni = ipeLedgerNoteItem(); } catch(e2) {}
        try { ipeCardOvFill("note", rn, ni ? ni.id : "", !ni); } catch(eN) {}
        put(rn.__ipe.tip, ni && !String(ni.value || "").trim() ? "这套里面是空的，发了等于没发" : "");
    }
    try { ipeBindOvRefresh(); } catch(eB) {}   // 2.54.0 「预设」那行
    try { ipeWbOvRefresh(); } catch(eW) {}     // 2.56.0 「世界书」那行
    var ro = (ipeCardOvRow(root, "order") || { __ipe: {} }).__ipe.v;
    if (ro) {
        var o = ""; try { o = ipeCardOrderGet().trim(); } catch(e3) {}
        put(ro, o ? o.length + " 字：" + (o.length > 16 ? o.slice(0, 16) + "…" : o) : "没写");
    }
    var t = q("#ipe-card-ov-title");
    put(t, k ? "这张卡 · " + label + "　🔒 " + n + "/5" : "这张卡 · 还没打开角色卡");
    var all = q("#ipe-card-lock-all");
    if (all) {
        all.disabled = !k || todo === 0;
        put(all, !k ? "先打开一张角色卡的聊天" : (todo === 0 ? "🔒 五样都锁好了" : "🔒 把现在这五样全锁到这张卡"));
    }
}
/* 2.48.0 总览里的下拉：每样的选项、现在用的是哪个 */
var IPE_CARD_OV_NAMES = { anchor: "锚点", tpl: "画风", common: "公共块", rule: "提取规则", lrule: "挂账规则", note: "本卡要点" };
/* 换的时候替你拨的那个原来的下拉（画风用预览区那个：它不按分组筛，所有画风都在） */
var IPE_CARD_OV_SRC = { anchor: "ipe-anchor-slot", tpl: "ipe-reinject-tpl", common: "ipe-template-common", rule: "ipe-rule-slot", lrule: "ipe-ledger-prompt-slot", note: "ipe-ledger-note-slot" };
/* 拼选项要把整份列表解析一遍（画风几十套、每套几千字），刷新又很勤：按列表的原文记着拼好的，原文没变就直接用 */
var IPE_CARD_OV_RAW = { anchor: ["anchorPresetsJson", "characterAnchors"], tpl: ["baseTemplatesJson"], common: ["commonBlocksJson"], rule: ["rulePresetsJson"], lrule: [LP[0]], note: [LN[0]] };
var ipeCardOvCache = {};
function ipeCardOvOptions(kind, noneRow) {
    /* 一项项比原文（同一份字符串比的是同一个东西，一下就比完）；不拼成一长串再比，那样每次都要把几十 KB 抄一遍 */
    var c = cfg(), raws = IPE_CARD_OV_RAW[kind].map(function(k){ return c[k]; }), hit = ipeCardOvCache[kind];
    if (hit && hit.none === !!noneRow && hit.raws.length === raws.length && hit.raws.every(function(r, i){ return r === raws[i]; })) return hit.html;
    function opts(list) { var h = ""; list.forEach(function(it){ if (it) h += '<option value="' + esc(it.id) + '">' + esc(it.name || "") + '</option>'; }); return h; }
    var html;
    if (kind === "anchor") html = opts(ipeSortByName(ipeGetAnchorPresets()));
    else if (kind === "tpl") html = ipeTplOptionsHtml(ipeGetBaseTemplates(), null, "");
    else if (kind === "common") html = '<option value="">（不挂）</option>' + opts(ipeSortByName(ipeGetCommonBlocks()));
    else if (kind === "rule") html = opts(ipeSortByName(ipeGetRulePresets()));
    else if (kind === "lrule") html = opts(ipePresetList.apply(null, LP));
    else html = (noneRow ? '<option value="">（这张卡还没选 · 不发）</option>' : "") + opts(ipePresetList.apply(null, LN));   // 本卡要点：这张卡还没选，就跟原来那个下拉一样，最上面一格「还没选 · 不发」
    ipeCardOvCache[kind] = { raws: raws, none: !!noneRow, html: html };
    return html;
}
/* 一行里的几个元素查一次就记着（刷新很勤） */
function ipeCardOvRow(root, kind) {
    var row = root.querySelector('[data-ov="' + kind + '"]'); if (!row) return null;
    if (!row.__ipe) row.__ipe = { sel: row.querySelector(".ipe-card-sel"), tip: row.querySelector(".ipe-card-tip"), lock: row.querySelector(".ipe-card-lock"), v: row.querySelector(".ipe-card-v") };
    return row;
}
/* value = 现在用的那套（刷新时已经算过了，传进来，不再解析一遍）。
   选中的值也记着：没变就不去读写下拉（读 select.value 要把选项挨个过一遍）；人在下拉里换过，change 那边会把记的清掉 */
function ipeCardOvFill(kind, row, value, noneRow) {
    var sel = row.__ipe ? row.__ipe.sel : row.querySelector(".ipe-card-sel"); if (!sel) return;
    var html = ipeCardOvOptions(kind, noneRow), v = String(value == null ? "" : value);
    if (sel.__ipeHtml !== html && !(sel.ownerDocument && sel.ownerDocument.activeElement === sel)) { sel.innerHTML = html; sel.__ipeHtml = html; sel.__ipeVal = null; }   // 选项没变不重写；正点开着的不碰
    if (sel.__ipeVal !== v) { if (sel.value !== v) sel.value = v; sel.__ipeVal = v; }
}
/* 在总览里换了一样：替你拨一下原来那个下拉（走原来那套），再在眼前这页的状态行说一声 */
function ipeCardOvPick(kind, id) {
    id = String(id == null ? "" : id);
    var src = q("#" + IPE_CARD_OV_SRC[kind]);
    if (!src) return false;
    src.value = id;
    if (src.value !== id) { ipeCardOverviewRefresh(); return false; }   // 原来那个下拉里没有这一项（刚被删之类）：不动
    try { src.dispatchEvent(new Event("change", { bubbles: true })); } catch(e) { return false; }
    var relock = false;
    if (kind === "anchor") {
        /* 锚点锁着的时候，提取一律用锁的那套，光换下拉等于没换。在总览里换就是「这张卡要用它」：锁也跟着改过去 */
        var lk = ipeAnchorLockedItem();
        if (lk && lk.id !== id) { ipeAnchorLockCurrent(); relock = true; }
    }
    var name = "", tip = "", color = "#6ec577";
    if (kind === "note") { var ni = ipeLedgerNoteItem(); name = ni ? ni.name || "" : ""; }
    else {
        var s = ipeCardOvState(kind); name = s.name;
        if (s.temp) { tip = "（这张卡锁的是「" + s.lockedName + "」，这是临时换：下次换到这张卡会切回去；想一直用它，点右边的「🔒 改锁」）"; color = "#c9a227"; }
    }
    if (relock) tip = "（锚点锁着时提取一律用锁的那套，所以锁也跟着改成它了）";
    if (kind === "rule" && ipeGachaFollowed) { tip += "（公共块跟着换成「" + ipeGachaFollowed + "」）"; ipeGachaFollowed = ""; }   // 2.50.0
    var who = ipeAnchorCardKey() ? "「" + (ipeAnchorCardLabel() || "这张卡") + "」的" : "";
    var msg = kind === "note" && !name ? who + "本卡要点：不发了" : who + IPE_CARD_OV_NAMES[kind] + "换成「" + name + "」" + tip;
    (cfg().activeTab === "ledger" ? ipeLedgerStatus : setStatus)(msg, color);
    ipeCardOverviewRefresh();
    return true;
}
/* 跳到某个控件：切到它那一页，把外面收着的卡和折叠一层层打开，滚到眼前闪一下 */
function ipeCardOvJump(kind) { return ipeJumpToEl(q("#" + IPE_CARD_OV_JUMP[kind])); }
/* 2.44.0 抽成通用的：小面板、抽屉里的控件都能跳（引导卡也用） */
function ipeJumpToEl(el) {
    if (!el) return false;
    var tabHost = el.closest("[data-ipe-tab]");
    if (tabHost) ipeSetActiveTab(tabHost.getAttribute("data-ipe-tab"));
    for (var n = el.parentElement; n && n.id !== "ipe-panel" && n.id !== "ipe-drawer"; n = n.parentElement) {
        if (n.tagName === "DETAILS") n.open = true;
        if (n.classList && n.classList.contains("ipe-section") && n.classList.contains("collapsed")) {
            n.classList.remove("collapsed");
            var h = n.querySelector(":scope > .ipe-section-header"); if (h) h.setAttribute("aria-expanded", "true");
            try { ipeRememberFold(n.id, true); } catch(eF) {}
        }
    }
    try { ipeGachaCatchUp(); } catch(eGa) {}   // 2.50.0 跳过去把卡打开了（这种打开不发事件）：盲盒没跟上的几格跟上
    try { if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch(eS) {}
    try {
        el.classList.add("ipe-card-flash");
        setTimeout(function(){ try { el.classList.remove("ipe-card-flash"); } catch(eR) {} }, 1600);
    } catch(eC) {}
    return true;
}
function ipeCardOvToggleLock(kind) {
    if (kind === "preset") { ipeBindOvToggle(); return; }
    if (kind === "wb") { ipeWbOvToggle(); return; }
    var s = ipeCardOvState(kind);
    if (kind === "anchor") { if (s.locked) ipeAnchorUnlock(); else ipeAnchorLockCurrent(); }
    else if (s.locked && !s.temp) ipeCardUnlock(kind);
    else ipeCardLockCurrent(kind);
    ipeCardOverviewRefresh();
}
function ipeCardOvLockAll() {
    var k = ipeAnchorCardKey();
    if (!k) { setStatus("先打开一张角色卡的聊天，再锁", "#d4726a"); return false; }
    var names = { anchor: "锚点", tpl: "画风", common: "公共块", rule: "提取规则", lrule: "挂账规则" }, said = [];
    ["anchor", "tpl", "common", "rule", "lrule"].forEach(function(kind){
        try {
            var s = ipeCardOvState(kind);
            if (!s.locked || s.temp) { if (kind === "anchor") ipeAnchorLockCurrent(); else ipeCardLockCurrent(kind); }
            said.push(names[kind] + "「" + ipeCardOvState(kind).name + "」");
        } catch(e) {}
    });
    ipeCardOverviewRefresh();
    var msg = "🔒 「" + (ipeAnchorCardLabel() || "这张卡") + "」全锁好了：" + said.join("、");
    setStatus(msg, "#6ec577"); ipeLedgerStatus(msg, "#6ec577");
    return true;
}
function ipeCardOverviewBind() {
    var root = q("#ipe-card-ov"); if (!root || root.__ipeBound) return; root.__ipeBound = true;
    root.addEventListener("click", function(ev){
        var t = ev.target, row = t && t.closest ? t.closest(".ipe-card-row") : null; if (!row) return;
        var kind = row.getAttribute("data-ov");
        if (t.closest(".ipe-card-lock")) ipeCardOvToggleLock(kind);
        else if (t.closest(".ipe-card-v") || t.closest(".ipe-card-k")) ipeCardOvJump(kind);
    });
    root.addEventListener("change", function(ev){   // 2.48.0 中间那格下拉
        var t = ev.target; if (!t || !t.classList || !t.classList.contains("ipe-card-sel")) return;
        t.__ipeVal = null;   // 人换过了：下次刷新一定按「现在用的」重设一遍（没换成就退回去）
        var row = t.closest(".ipe-card-row"); if (row) ipeCardOvPick(row.getAttribute("data-ov"), t.value);
    });
    var all = q("#ipe-card-lock-all"); if (all) all.addEventListener("click", function(){ ipeCardOvLockAll(); });
    ipeCardOverviewRefresh();
}

/* ============================================================
   📌 本卡长期指令（2.28.0）
   每张卡一条，写「顾寒脖子上的纹身必须提取」这种每楼都要守的要求。
   提取请求、人物锁、自动提取人物外貌都把它放在最前面，标成最高优先级。
   认卡跟「锚点锁到卡」同一个键（头像文件名 / 群 id），存在扩展设置里：换聊天、手机重载都在。
   ============================================================ */
function ipeCardOrders() {
    var m = ipeSafeJsonParse(cfg().imgCardOrderJson, null);
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
}
function ipeCardOrderGet() {
    var k = ipeAnchorCardKey();
    return k ? String(ipeCardOrders()[k] || "") : "";
}
function ipeCardOrderSet(val) {
    var k = ipeAnchorCardKey(); if (!k) return false;
    var m = ipeCardOrders(); val = String(val || "");
    if (val.trim()) m[k] = val; else delete m[k];
    save("imgCardOrderJson", JSON.stringify(m));
    return true;
}
/* 放在提取请求最前面的那段；没写就是空串 */
function ipeCardOrderBlock() {
    var t = ipeCardOrderGet().trim();
    if (!t) return "";
    return "【本卡长期指令 · 最高优先级】\n" + t + "\n以上是用户对这张卡的长期要求，优先于下面的角色锚点、提取规则和其他一切要求；冲突时以这里为准，每一楼都照做。\n\n";
}
function ipeCardOrderRefreshUI() {
    var k = ipeAnchorCardKey(), label = ipeAnchorCardLabel(), v = ipeCardOrderGet();
    ["ipe-card-order", "iped-card-order"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (el !== document.activeElement) el.value = v;
        el.disabled = !k;
    });
    var info = !k ? "没有打开角色卡：先进一张卡的聊天再写。"
        : "只对「" + (label || "这张卡") + "」生效，每楼提取和「🔍 自动提取人物外貌」都放在最前面，优先于锚点和提取规则。";
    ["ipe-card-order-info", "iped-card-order-info"].forEach(function(id){ var e = q("#" + id); if (e) e.textContent = info; });
    try { ipeCardOverviewRefresh(); } catch(eOv) {}
}
function ipeCardOrderBindUI() {
    ["ipe-card-order", "iped-card-order"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("input", function(){
            ipeCardOrderSet(el.value);
            var o = q("#" + (id === "ipe-card-order" ? "iped-card-order" : "ipe-card-order")); if (o && o !== el) o.value = el.value;
            try { ipeCardOverviewRefresh(); } catch(eOv) {}
        });
        el.addEventListener("change", function(){ ipeCardOrderSet(el.value); ipeSaveNow(); });
    });
}

function ipeGetAnchorPresets() {
    var c = cfg();
    var list = ipeSafeJsonParse(c.anchorPresetsJson, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = [{ id: "anchor_1", name: "角色锚点1", value: c.characterAnchors || "" }];
    }

    var out = [];
    for (var i = 0; i < list.length; i++) {
        var item = list[i] || {};
        out.push({
            id: String(item.id || ("anchor_" + (i + 1))),
            name: String(item.name || ("角色锚点" + (i + 1))),
            value: String(item.value || "")
        });
    }
    if (out.length === 0) out.push({ id: "anchor_1", name: "角色锚点1", value: "" });
    return out;
}

function ipeSaveAnchorPresets(list) {
    save("anchorPresetsJson", JSON.stringify(list || []));
}

function ipeGetActiveAnchorId() {
    var list = ipeGetAnchorPresets();
    var active = cfg().activeAnchorPreset || "";
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return active;
    }
    saveCritical("activeAnchorPreset", list[0].id);
    return list[0].id;
}

function ipeGetActiveAnchorItem() {
    var list = ipeGetAnchorPresets();
    var active = ipeGetActiveAnchorId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return list[i];
    }
    return list[0];
}

function ipeGetAnchorValue() {
    var item = ipeAnchorLockedItem() || ipeGetActiveAnchorItem();   // 2.24.1 这张卡锁了哪套就用哪套
    return String((item && item.value) || cfg().characterAnchors || "");
}

function ipeSetAnchorValue(val) {
    var list = ipeGetAnchorPresets();
    var active = ipeGetActiveAnchorId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].value = val || "";
            if (i === 0) save("characterAnchors", val || "");
            break;
        }
    }
    ipeSaveAnchorPresets(list);
}

function ipeSetAnchorName(val) {
    var list = ipeGetAnchorPresets();
    var active = ipeGetActiveAnchorId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].name = val || ("角色锚点" + (i + 1));
            break;
        }
    }
    ipeSaveAnchorPresets(list);
}

function ipeAddAnchorPreset() {
    var list = ipeGetAnchorPresets();
    var id = ipeMakeId("anchor");
    list.push({ id: id, name: "新角色锚点" + (list.length + 1), value: "" });
    ipeSaveAnchorPresets(list);
    saveCritical("activeAnchorPreset", id);
    ipeRefreshAnchorEditors();
    ipeSaveNow();
}

function ipeDeleteAnchorPreset() {
    var list = ipeGetAnchorPresets();
    if (list.length <= 1) {
        setStatus("至少保留一个角色锚点", "#d4726a");
        return;
    }
    var active = ipeGetActiveAnchorId();
    var next = [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id !== active) next.push(list[i]);
    }
    ipeSaveAnchorPresets(next);
    saveCritical("activeAnchorPreset", next[0].id);
    ipeRefreshAnchorEditors();
    ipeSaveNow();
}



function ipeGetSystemPromptPresets() {
    var c = cfg();
    var list = ipeSafeJsonParse(c.systemPromptPresetsJson, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = [{
            id: "sys_emo",
            name: "情感",
            value: c.systemPrompt || "You extract concise visual image-generation descriptions from Chinese roleplay text. Focus on visible emotion, relationship tension, micro-expressions, body language, atmosphere, lighting, and cinematic mood. Output only the final English Description. Do not think aloud. Do not explain."
        }, {
            id: "sys_plot",
            name: "剧情",
            value: "You extract concise visual image-generation descriptions from Chinese roleplay text. Focus on visible plot actions, scene composition, character placement, objects, environment, time, lighting, camera distance, and narrative context. Output only the final English Description. Do not think aloud. Do not explain."
        }];
    }

    var out = [];
    for (var i = 0; i < list.length; i++) {
        var item = list[i] || {};
        out.push({
            id: String(item.id || ("sys_" + (i + 1))),
            name: String(item.name || ("系统提示" + (i + 1))),
            value: String(item.value || "")
        });
    }
    if (out.length > 2) out = out.slice(0, 2);
    if (out.length === 0) out.push({ id: "sys_emo", name: "情感", value: "" });
    if (out.length === 1) out.push({ id: "sys_plot", name: "剧情", value: "" });
    return out;
}

function ipeSaveSystemPromptPresets(list) {
    save("systemPromptPresetsJson", JSON.stringify(list || []));
}

function ipeGetActiveSystemPromptId() {
    var list = ipeGetSystemPromptPresets();
    var active = cfg().activeSystemPromptPreset || "";
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return active;
    }
    saveCritical("activeSystemPromptPreset", list[0].id);
    return list[0].id;
}

function ipeGetActiveSystemPromptItem() {
    var list = ipeGetSystemPromptPresets();
    var active = ipeGetActiveSystemPromptId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return list[i];
    }
    return list[0];
}

function ipeGetSystemPromptValue() {
    var item = ipeGetActiveSystemPromptItem();
    return String((item && item.value) || cfg().systemPrompt || "");
}

function ipeSetSystemPromptValue(val) {
    var list = ipeGetSystemPromptPresets();
    var active = ipeGetActiveSystemPromptId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].value = val || "";
            if (i === 0) save("systemPrompt", val || "");
            break;
        }
    }
    ipeSaveSystemPromptPresets(list);
}

function ipeRefreshSystemPromptEditors() {
    var list = ipeGetSystemPromptPresets();
    var active = ipeGetActiveSystemPromptId();
    var item = ipeGetActiveSystemPromptItem();

    var shown = ipeSortByName(list);
    ipeFillSelect("ipe-system-slot", shown, active);
    ipeFillSelect("iped-system-slot", shown, active);

    ["ipe-system-prompt","iped-system-prompt"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.value || "";
    });
}

function ipeGetRulePresets() {
    var c = cfg();
    var list = ipeSafeJsonParse(c.rulePresetsJson, null);
    if (!Array.isArray(list) || list.length === 0) {
        list = [{
            id: "rule_1",
            name: "GPT-image-2",
            value: c.extractionRules || ""
        }, {
            id: "rule_2",
            name: "NanoBanana",
            value: ""
        }, {
            id: "rule_3",
            name: "NAI",
            value: ""
        }];
    }

    var out = [];
    for (var i = 0; i < list.length; i++) {
        var item = list[i] || {};
        var o = {
            id: String(item.id || ("rule_" + (i + 1))),
            name: String(item.name || ("提取规则" + (i + 1))),
            value: String(item.value || "")
        };
        if (item.common) o.common = String(item.common);   // 2.50.0 这条规则推荐的公共块（没推荐就不带这个字段）
        out.push(o);
    }
    if (out.length === 0) out.push({ id: "rule_1", name: "GPT-image-2", value: "" });
    return out;
}

function ipeSaveRulePresets(list) {
    save("rulePresetsJson", JSON.stringify(list || []));
}

function ipeGetActiveRuleId() {
    var list = ipeGetRulePresets();
    var active = cfg().activeRulePreset || "";
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return active;
    }
    saveCritical("activeRulePreset", list[0].id);
    return list[0].id;
}

function ipeGetActiveRuleItem() {
    var list = ipeGetRulePresets();
    var active = ipeGetActiveRuleId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) return list[i];
    }
    return list[0];
}

function ipeGetRuleValue() {
    var item = ipeGetActiveRuleItem();
    return String((item && item.value) || cfg().extractionRules || "");
}

function ipeSetRuleValue(val) {
    var list = ipeGetRulePresets();
    var active = ipeGetActiveRuleId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].value = val || "";
            if (i === 0) save("extractionRules", val || "");
            break;
        }
    }
    ipeSaveRulePresets(list);
}

function ipeSetRuleName(val) {
    var list = ipeGetRulePresets();
    var active = ipeGetActiveRuleId();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === active) {
            list[i].name = val || ("提取规则" + (i + 1));
            break;
        }
    }
    ipeSaveRulePresets(list);
}

function ipeAddRulePreset() {
    var list = ipeGetRulePresets();
    var id = ipeMakeId("rule");
    list.push({ id: id, name: "新提取规则" + (list.length + 1), value: "" });
    ipeSaveRulePresets(list);
    saveCritical("activeRulePreset", id);
    ipeRefreshRuleEditors();
    ipeSaveNow();
}

function ipeDeleteRulePreset() {
    var list = ipeGetRulePresets();
    if (list.length <= 1) {
        setStatus("至少保留一个提取规则", "#d4726a");
        return;
    }
    var active = ipeGetActiveRuleId();
    var next = [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id !== active) next.push(list[i]);
    }
    ipeSaveRulePresets(next);
    saveCritical("activeRulePreset", next[0].id);
    ipeRefreshRuleEditors();
    ipeSaveNow();
}

function ipeRefreshRuleEditors() {
    var list = ipeGetRulePresets();
    var active = ipeGetActiveRuleId();
    var item = ipeGetActiveRuleItem();

    var shown = ipeSortByName(list);
    ipeFillSelect("ipe-rule-slot", shown, active);
    ipeFillSelect("iped-rule-slot", shown, active);

    ["ipe-rule-name","iped-rule-name"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.name || "";
    });
    ["ipe-extract-rules","iped-extract-rules"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.value || "";
    });
    try { ipeRefreshRuleCommonSelect(); } catch(eRc) {}   // 2.50.0 这条规则推荐的公共块
    try { ipeCardLockRefreshUI(); } catch(eK) {}
}

/* 2.19.15：预设下拉按名字的拼音排序（数字按数值比：预设2 排在 预设10 前面）。
   只影响下拉的显示顺序；存储顺序、id、当前选中项都不动。 */
var ipeNameCollator = null;
function ipeSortByName(list) {
    var arr = Array.isArray(list) ? list.slice() : [];
    if (ipeNameCollator === null) {
        try { ipeNameCollator = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" }); }
        catch(e) { ipeNameCollator = false; }
    }
    arr.sort(function(a, b){
        var x = String((a && a.name) || ""), y = String((b && b.name) || "");
        if (ipeNameCollator) return ipeNameCollator.compare(x, y);
        return x < y ? -1 : (x > y ? 1 : 0);
    });
    return arr;
}

function ipeFillSelect(id, list, active) {
    var el = q("#" + id);
    if (!el) return;
    list = Array.isArray(list) ? list : [];
    if (list.length === 0) {
        el.innerHTML = "";
        return;
    }

    var exists = false;
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(active)) exists = true;
    }
    if (!exists) active = list[0].id;

    var html = "";
    for (var j = 0; j < list.length; j++) {
        var selected = String(list[j].id) === String(active) ? " selected" : "";
        html += '<option value="' + esc(list[j].id) + '"' + selected + '>' + esc(list[j].name) + '</option>';
    }
    el.innerHTML = html;
    el.value = active;

    for (var k = 0; k < el.options.length; k++) {
        if (String(el.options[k].value) === String(active)) {
            el.selectedIndex = k;
            break;
        }
    }
}

/* 2.14.3 名字框回写守卫：各刷新函数不再往 document.activeElement（正在打字的那个框）写 value。
   之前每敲一个字就 存 → 整面刷新 → 把存下来的名字写回正在打字的框：
   清空的瞬间存的是兜底名「模板33」，被写回去，iOS 输入法再把「你好」接在后面 = 「模板33你好」；
   写 value 也会打断输入法合成。挂账那边的 ipeLedgerRefreshBotEditors 早有这道守卫，生图这边补齐。
   兜底名只在 change（离开输入框）时写回。 */
/* ============================================================
   🗂 画风分组（2.28.2）
   画风一多（一百五十多个）下拉翻不到。每个模板一个「所属分组」：
     · 手动指定的优先；没指定的，名字带「古.」「现.」这种短前缀就自动归进「古」「现」
     · 指定成「未分组」= 存 __none__，带前缀也不再自动归组
   画风模板区顶上一个分组下拉筛选（记住选了哪组）；「全部」时模板下拉按组分段（optgroup）。
   筛选只管显示，不会偷偷换掉当前画风：当前那套不在这组，就在组列表顶上标「当前」。
   ============================================================ */
var IPE_TPL_GROUP_NONE = "__none__";
var IPE_TPL_PREFIX_RE = /^\s*([^\s.．·・。]{1,4})\s*[.．·・。]\s*\S/;
function ipeTplGroupOf(t) {
    var g = String((t && t.group) || "").trim();
    if (g === IPE_TPL_GROUP_NONE) return "";
    if (g) return g;
    var m = String((t && t.name) || "").match(IPE_TPL_PREFIX_RE);
    return (m && !/\d/.test(m[1])) ? m[1] : "";   // 「2.5D 厚涂」「v1.2」这种是版本号不是组
}
/* [{ name, n }]，按拼音排；未分组不在里面 */
function ipeTplGroups(list) {
    var cnt = {}, names = [];
    (list || ipeGetBaseTemplates()).forEach(function(t){
        var g = ipeTplGroupOf(t); if (!g) return;
        if (!cnt[g]) { cnt[g] = 0; names.push(g); }
        cnt[g]++;
    });
    return ipeSortByName(names.map(function(g){ return { id: g, name: g, n: cnt[g] }; }));
}
function ipeTplGroupFilter() {
    var f = String(cfg().imgTplGroupFilter || "");
    if (!f) return "";
    var list = ipeGetBaseTemplates();
    if (f === IPE_TPL_GROUP_NONE) return list.some(function(t){ return !ipeTplGroupOf(t); }) ? f : "";
    return list.some(function(t){ return ipeTplGroupOf(t) === f; }) ? f : "";   // 组没了（改名 / 删光）就回到全部
}
/* 画风下拉：全部 = 有分组时按组分段；某一组 = 只列这组，当前那套不在就顶上标「当前」 */
function ipeTplFillSelect(id, list, active, filter) {
    var el = q("#" + id); if (!el) return;
    el.innerHTML = ipeTplOptionsHtml(list, active, filter);
    el.value = String(active);
}
/* 画风下拉的选项：筛了组就只列这组（当前那套不在组里也补上），不筛就按组分段。active = null 不标选中（总览自己设值） */
function ipeTplOptionsHtml(list, active, filter) {
    var shown = ipeSortByName(list), html = "";
    function opt(t, label) {
        return '<option value="' + esc(t.id) + '"' + (String(t.id) === String(active) ? " selected" : "") + '>' + esc(label || t.name) + '</option>';
    }
    if (filter) {
        var inG = shown.filter(function(t){ var g = ipeTplGroupOf(t); return filter === IPE_TPL_GROUP_NONE ? !g : g === filter; });
        var cur = list.find(function(t){ return String(t.id) === String(active); });
        if (cur && !inG.some(function(t){ return t.id === cur.id; })) html += opt(cur, "（当前）" + cur.name);
        inG.forEach(function(t){ html += opt(t); });
    } else {
        var groups = ipeTplGroups(list);
        if (!groups.length) shown.forEach(function(t){ html += opt(t); });
        else {
            groups.forEach(function(g){
                html += '<optgroup label="' + esc(g.name) + '">';
                shown.forEach(function(t){ if (ipeTplGroupOf(t) === g.name) html += opt(t); });
                html += '</optgroup>';
            });
            var rest = shown.filter(function(t){ return !ipeTplGroupOf(t); });
            if (rest.length) { html += '<optgroup label="未分组">'; rest.forEach(function(t){ html += opt(t); }); html += '</optgroup>'; }
        }
    }
    return html;
}
function ipeTplRefreshGroupUI(list, item) {
    var groups = ipeTplGroups(list), f = ipeTplGroupFilter();
    var none = list.filter(function(t){ return !ipeTplGroupOf(t); }).length;
    var fh = '<option value="">全部（' + list.length + '）</option>';
    groups.forEach(function(g){ fh += '<option value="' + esc(g.name) + '">' + esc(g.name) + '（' + g.n + '）</option>'; });
    if (groups.length && none) fh += '<option value="' + IPE_TPL_GROUP_NONE + '">未分组（' + none + '）</option>';
    ["ipe-template-group-filter", "iped-template-group-filter"].forEach(function(id){
        var el = q("#" + id); if (!el) return; el.innerHTML = fh; el.value = f;
    });
    var g = ipeTplGroupOf(item);
    var gh = '<option value="">（未分组）</option>';
    groups.forEach(function(x){ gh += '<option value="' + esc(x.name) + '">' + esc(x.name) + '</option>'; });
    gh += '<option value="__new__">＋ 新建分组…</option>';
    if (g) gh += '<option value="__rename__">✎ 给「' + esc(g) + '」这组改名…</option>';
    ["ipe-template-group", "iped-template-group"].forEach(function(id){
        var el = q("#" + id); if (!el) return; el.innerHTML = gh; el.value = g;
    });
}
function ipeTplAsk(msg, def) {
    try { var rw = ipeRootWindow(); if (rw && typeof rw.prompt === "function") return rw.prompt(msg, def || ""); } catch(e) {}
    return null;
}
/* 所属分组下拉的选择：组名 / ""（未分组）/ __new__ / __rename__ */
function ipeTplSetGroupChoice(v) {
    var list = ipeGetBaseTemplates(), item = ipeGetActiveTemplateItem(), cur = ipeTplGroupOf(item);
    var keepFilter = !!ipeTplGroupFilter();
    if (v === "__rename__") {
        var nn = String(ipeTplAsk("给「" + cur + "」这组改个名字：", cur) || "").trim();
        if (!nn || nn === cur) { ipeRefreshTemplateEditors(); return; }
        list.forEach(function(t){ if (ipeTplGroupOf(t) === cur) t.group = nn; });
        ipeSaveBaseTemplates(list);
        if (String(cfg().imgTplGroupFilter || "") === cur) saveCritical("imgTplGroupFilter", nn);
        setStatus("分组「" + cur + "」改名为「" + nn + "」", "#6ec577");
    } else {
        var ng = v;
        if (v === "__new__") {
            ng = String(ipeTplAsk("新分组的名字（例：现代 / 古风 / 韩漫）：", "") || "").trim();
            if (!ng || ng === "__new__" || ng === "__rename__" || ng === IPE_TPL_GROUP_NONE) { ipeRefreshTemplateEditors(); return; }
        }
        list.forEach(function(t){ if (t.id === item.id) t.group = ng ? ng : IPE_TPL_GROUP_NONE; });
        ipeSaveBaseTemplates(list);
        if (keepFilter) saveCritical("imgTplGroupFilter", ng ? ng : IPE_TPL_GROUP_NONE);   // 正筛着某组：跟着这个画风走，免得它从列表里消失
        setStatus("「" + item.name + "」" + (ng ? "归进「" + ng + "」" : "设为未分组"), "#6ec577");
    }
    ipeSaveNow();
    ipeRefreshTemplateEditors();
}

function ipeRefreshTemplateEditors() {
    ipeGachaStale.tpl = false;   // 2.50.0 整面刷过了：盲盒抽完没跟上的那几格也就跟上了
    var list = ipeGetBaseTemplates();
    var active = ipeGetActiveTemplateId();
    var item = ipeGetActiveTemplateItem();

    var filter = ipeTplGroupFilter();
    ipeTplFillSelect("ipe-template-slot", list, active, filter);
    ipeTplFillSelect("iped-template-slot", list, active, filter);
    ipeTplFillSelect("ipe-reinject-tpl", list, active, "");     // 预览区的快捷下拉，与模板预设同一份；不筛，按组分段
    ipeTplFillSelect("iped-reinject-tpl", list, active, "");
    try { ipeTplRefreshGroupUI(list, item); } catch(eG) {}

    ["ipe-template-name","iped-template-name"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.name || "";
    });
    ["ipe-base-template","iped-base-template"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.value || "";
    });    try { ipeRefreshCommonEditors(); } catch(eC) {}   // 公共块编辑区 + 本模板「挂公共块」下拉
    try { ipeCardLockRefreshUI(); } catch(eK) {}
}

function ipeRefreshAnchorEditors() {
    var list = ipeGetAnchorPresets();
    var active = ipeGetActiveAnchorId();
    var item = ipeGetActiveAnchorItem();

    var shown = ipeSortByName(list);
    ipeFillSelect("ipe-anchor-slot", shown, active);
    ipeFillSelect("iped-anchor-slot", shown, active);

    ["ipe-anchor-name","iped-anchor-name"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.name || "";
    });
    ["ipe-char-anchors","iped-char-anchors"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = item.value || "";
    });
    ["ipe-anchor-guide-editor","iped-anchor-guide-editor"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = ipeGetAnchorUsageGuide();
    });
    try { ipeCastRefreshUI(); } catch(eC) {}
    try { ipeRefreshAnchorLockUI(); } catch(eL) {}
}

/* ---- A 社官方地址直连（2.28.8） ----
   预设地址填 https://api.anthropic.com/v1，以前拉模型只报一句「Load failed」——不是内容审核，也不是 key：
   官方接口默认不让网页里的脚本直接调，浏览器先发一个跨域预检，请求头里没有 anthropic-dangerous-direct-browser-access，
   官方就回「Disallowed CORS origin」，插件连回应都看不到。带上这个头就放行。
   key 也得换个头发：浏览器里发 Authorization: Bearer，官方根本收不到（实测同一个 key，curl 发认，Chromium 里发回「x-api-key header is required」），
   所以官方地址改发 x-api-key——官方文档写的就是它，/v1/models 和 /v1/chat/completions（OpenAI 兼容层）都认，请求体照旧是 OpenAI 格式。
   2.28.9 还得带 anthropic-version：官方规定每个请求都必须带（官方 SDK 自动带，模型列表那页写的 optional 指的是 SDK 会替你填）；
   2.28.8 漏了它，拉模型回 400 invalid_request_error。现在三个头跟官方 SDK 在浏览器里带的一模一样。
   只认官方域名：中转的头跟以前一模一样，有的中转跨域只放行固定几个头，多一个反而被拦。 */
function ipeIsAnthropicOfficial(endpoint) {
    var m = String(endpoint || "").trim().match(/^(?:https?:\/\/)?([^\/?#:]+)/i);
    return !!m && m[1].toLowerCase() === "api.anthropic.com";
}
function ipeApiHeaders(endpoint, key, json) {
    var h = json ? { "Content-Type": "application/json" } : {};
    if (!ipeIsAnthropicOfficial(endpoint)) {
        if (key) h["Authorization"] = "Bearer " + key;
        return h;
    }
    if (key) h["x-api-key"] = key;
    h["anthropic-version"] = "2023-06-01";
    h["anthropic-dangerous-direct-browser-access"] = "true";
    return h;
}
/* Claude 4.7 起（还有 Fable、Mythos）只收默认温度，发 0.2 官方直接 400。官方直连遇到这些就不发温度，用模型默认；
   中转照旧，不动用得好好的配置。 */
function ipeApiTempOk(endpoint, model) {
    if (!ipeIsAnthropicOfficial(endpoint)) return true;
    var r = String(model || "").trim().toLowerCase().match(/claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?!\d)/);
    if (!r) return true;
    if (r[1] === "fable" || r[1] === "mythos") return false;
    var major = Number(r[2]), minor = r[3] ? Number(r[3]) : 0;
    return major < 4 || (major === 4 && minor < 7);
}
/* ---- 思考强度（2.28.11） ----
   空 = 自动：不发，模型自己定。中转 / OpenAI 发 reasoning_effort（minimal 只有 GPT 认）。
   A 社官方地址：官方的 OpenAI 兼容层不认 reasoning_effort（文档写明忽略），官方自己的参数是 output_config.effort
   （low / medium / high / xhigh / max；Claude 没有 minimal，按 low 发）。只给认 effort 的模型发：
   Opus 4.5 起、Sonnet 4.6 起、Haiku 5.5 起、Fable、Mythos；更老的（Sonnet 4.5、Haiku 4.5…）发了官方 400，就不发。 */
var IPE_EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
function ipeEffortOptionsHTML() {
    return '<option value="">自动（模型默认）</option>'
        + IPE_EFFORT_LEVELS.map(function(v){ return '<option value="' + v + '">' + v + '</option>'; }).join("");
}
function ipeApiEffortOk(model) {
    var r = String(model || "").trim().toLowerCase().match(/claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?!\d)/);
    if (!r) return false;
    var fam = r[1], major = Number(r[2]), minor = r[3] ? Number(r[3]) : 0;
    if (fam === "fable" || fam === "mythos") return true;
    if (major >= 5) return true;
    if (major < 4) return false;
    if (fam === "opus") return minor >= 5;
    if (fam === "sonnet") return minor >= 6;
    return false;   // haiku 4.x
}
/* 往请求体里放思考强度；返回实际发出去的值（"" = 没发） */
function ipeApiEffortApply(body, endpoint, model, eff) {
    eff = String(eff || "").trim().toLowerCase();
    if (!eff || IPE_EFFORT_LEVELS.indexOf(eff) < 0) return "";
    if (!ipeIsAnthropicOfficial(endpoint)) { body.reasoning_effort = eff; return eff; }
    if (!ipeApiEffortOk(model)) return "";
    var v = eff === "minimal" ? "low" : eff;
    body.output_config = Object.assign({}, body.output_config || {}, { effort: v });
    return v;
}
function ipeEffortStatusText(eff) {
    return eff ? "思考强度 = " + eff + "（中转发 reasoning_effort；A 社官方发 output_config.effort）" : "思考强度：自动（不发，模型自己定）";
}

/* ============================================================
   🅰 官方 Claude 走原生接口 /v1/messages（2.32.0，开关默认关）
   官方的 OpenAI 兼容层（/v1/chat/completions）是给「先试试」用的：不支持提示词缓存、不回思考内容。
   挂账每楼都把同一份几千字的规则原样发一遍，走兼容层每次都按全价算；原生接口可以在规则末尾打一个缓存点，
   之后读缓存只算一成左右的价钱。开关开着、地址又是 api.anthropic.com 时，请求在出门前换成原生格式：
     · system 单独放（一组文字块），最后一块打缓存点；user 开头几乎不变的那段（本卡要点 / 锚点 / 提取规则）单独成块，也打一个
     · 缓存留 1 小时：聊天是一楼一楼隔几分钟来的，默认的 5 分钟经常刚好过期，过期了等于白交一次写缓存的加价
     · max_tokens 原生接口必填；temperature 不发（新版接口一律 400）
     · 这代模型（5 系、Fable）本来就在思考，要一份摘要回来放进实况框；4 系不发 thinking 就不想，不替人打开
     · 官方的安全检查拦下请求时（stop_reason=refusal）说人话、不落账、不重试；支持的模型带上官方的回退参数，由官方换模型重跑
   中转、别家的地址、开关关着：一个字节都不变。插件里其它代码照旧只认 OpenAI 那种格式，转换只发生在出门和进门这两处。
   ============================================================ */
var IPE_NATIVE_VERSION = "2026-10-21";
var IPE_NATIVE_FALLBACK_BETA = "server-side-fallback-2026-07-01";
var IPE_NATIVE_CACHE = { type: "ephemeral", ttl: "1h" };
var ipeNativeNoFallback = {};      // 这个页面里，哪些模型带 fallbacks 被官方 400 过：之后不带
var ipeImgLastStableLen = 0;       // 生图 user 开头那段不变的有多长（buildVisionUserPrompt 记）
var ipeLedgerLastStableLen = 0;    // 挂账 user 开头那段不变的有多长（ipeLedgerBuildUser 记）
function ipeNativeOn(endpoint) {
    try { return cfg().anthropicNative === true && ipeIsAnthropicOfficial(endpoint); } catch(e) { return false; }
}
function ipeNativeModel(model) {
    var r = String(model || "").trim().toLowerCase().match(/claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?!\d)/);
    return r ? { fam: r[1], major: Number(r[2]), minor: r[3] ? Number(r[3]) : 0 } : null;
}
/* 5 系和 Fable / Mythos：不发 thinking 也在想（自适应），发 adaptive + summarized 只是把摘要要回来。
   4.6～4.8 不发就不想，发了等于替人打开思考、多花输出；更老的不认 adaptive，发了 400。这两类都不发。 */
function ipeNativeThinkingOk(model) {
    var m = ipeNativeModel(model);
    return !!m && (m.fam === "fable" || m.fam === "mythos" || m.major >= 5);
}
/* 官方文档点名默认该带回退的几个模型；别的不带（Haiku 5.5 没有服务端回退，老模型不认这个参数） */
function ipeNativeFallbackOk(model) {
    var id = String(model || "").trim().toLowerCase();
    if (ipeNativeNoFallback[id]) return false;
    return /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)(-\d{8})?$/.test(id);
}
function ipeNativeText(content) {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content.map(function(p){ return typeof p === "string" ? p : (p && typeof p.text === "string" ? p.text : ""); }).join("");
}
/* 插件内部统一的 OpenAI 格式请求体 → /v1/messages 的请求体。o.stableLen：user 开头有多少字是几乎不变的 */
function ipeNativeBody(body, o) {
    o = o || {};
    var sys = [], msgs = [];
    (body.messages || []).forEach(function(m){
        if (!m) return;
        var text = ipeNativeText(m.content);
        if (m.role === "system") { if (text.trim()) sys.push({ type: "text", text: text }); return; }
        msgs.push({ role: m.role === "assistant" ? "assistant" : "user", content: text });
    });
    if (sys.length) sys[sys.length - 1].cache_control = IPE_NATIVE_CACHE;
    var n = Math.floor(Number(o.stableLen) || 0);
    if (n > 0 && msgs.length && msgs[0].role === "user") {
        var full = msgs[0].content, head = full.slice(0, n), rest = full.slice(n);
        if (head.trim() && rest.trim()) msgs[0].content = [{ type: "text", text: head, cache_control: IPE_NATIVE_CACHE }, { type: "text", text: rest }];
    }
    var mt = Math.floor(Number(body.max_tokens || body.max_completion_tokens) || 0);
    var out = { model: body.model, max_tokens: mt > 0 ? mt : (body.stream ? 32000 : 16000), messages: msgs };
    if (sys.length) out.system = sys;
    if (body.stream) out.stream = true;
    if (ipeNativeThinkingOk(body.model)) out.thinking = { type: "adaptive", display: "summarized" };
    if (body.output_config && body.output_config.effort) out.output_config = { effort: body.output_config.effort };
    if (ipeNativeFallbackOk(body.model)) out.fallbacks = "default";
    return out;
}
function ipeNativeHeaders(key, nb) {
    var h = { "Content-Type": "application/json", "anthropic-version": IPE_NATIVE_VERSION, "anthropic-dangerous-direct-browser-access": "true" };
    if (key) h["x-api-key"] = key;
    if (nb && nb.fallbacks) h["anthropic-beta"] = IPE_NATIVE_FALLBACK_BETA;
    return h;
}
/* 所有聊天请求都从这儿出门。中转、官方兼容层：原样发；官方 + 开关开着：换成原生格式。
   o.signal 中止信号；o.fetcher(url, init) 调用方自己的 fetch 包装（带超时的那种）；o.stableLen 见上。返回 fetch 的 Response */
async function ipeApiChatFetch(endpoint, key, body, o) {
    o = o || {};
    var doFetch = typeof o.fetcher === "function" ? o.fetcher : function(url, init){ return fetch(url, init); };
    if (!ipeNativeOn(endpoint)) {
        return doFetch(buildChatUrl(endpoint), { method: "POST", headers: ipeApiHeaders(endpoint, key, true), body: JSON.stringify(body), signal: o.signal });
    }
    var url = normalizeApiBase(endpoint) + "/messages";
    for (var attempt = 0; ; attempt++) {
        var nb = ipeNativeBody(body, o);
        var res = await doFetch(url, { method: "POST", headers: ipeNativeHeaders(key, nb), body: JSON.stringify(nb), signal: o.signal });
        if (res.ok || res.status !== 400 || !nb.fallbacks || attempt > 0) return res;
        /* 带着 fallbacks 被 400：看报错是不是冲着它来的（这个模型不支持、beta 头换代了）。是就去掉重发一次，这个页面里之后都不带；
           别的 400（余额不够、参数不对）原样交回去报错 */
        var raw = "";
        try { raw = await (typeof res.clone === "function" ? res.clone() : res).text(); } catch(e) {}
        if (!/fallback/i.test(raw)) return res;
        ipeNativeNoFallback[String(body.model || "").trim().toLowerCase()] = true;
        ipeLog("接口", "官方不收这个模型的回退参数（fallbacks），去掉重发一次；这个页面里之后都不带");
    }
}
/* 一份原生回复（整包）里除了正文以外要留的：用量、实际是哪个模型答的、有没有换过模型、拒答详情、思考摘要 */
function ipeNativeMetaOf(data) {
    if (!data || data.type !== "message" || !Array.isArray(data.content)) return null;
    var meta = { usage: data.usage || null, model: data.model || "", fallback: "", stopDetails: data.stop_details || null, thinking: "" };
    data.content.forEach(function(b){
        if (!b) return;
        if (b.type === "fallback") meta.fallback = (b.to && b.to.model) || data.model || "另一个模型";
        if (b.type === "thinking" && typeof b.thinking === "string") meta.thinking += b.thinking;
    });
    return meta;
}
/* 收完一份原生回复之后：用量记进体检流水（缓存有没有生效只能看这个）；拒答就抛错——半截正文不能当结果用 */
function ipeNativeAfter(side, meta, finish) {
    if (!meta) return;
    try {
        var u = meta.usage || {}, num = function(v){ return Math.max(0, Math.floor(Number(v) || 0)); };
        var rd = num(u.cache_read_input_tokens), wr = num(u.cache_creation_input_tokens), fresh = num(u.input_tokens);
        ipeLog("接口", side + " 用量：输入 " + (rd + wr + fresh) + "（缓存读 " + rd + "｜缓存写 " + wr + "｜没缓存 " + fresh + "）｜输出 " + num(u.output_tokens) + " tokens"
            + (meta.fallback ? "｜官方拦下后由 " + meta.fallback + " 接手" : ""));
    } catch(e) {}
    if (String(finish || "").toLowerCase() !== "refusal") return;
    var sd = meta.stopDetails || {};
    var err = new Error("官方拒答了（stop_reason=refusal" + (sd.category ? "，类别 " + sd.category : "") + "）"
        + (sd.explanation ? "：" + String(sd.explanation).slice(0, 120) : "")
        + "。这楼的内容被官方的安全检查拦下了：换个模型，或者改写这楼再试。同样的内容重发还是会被拦，所以不自动重试");
    err.ipeRefusal = true;
    throw err;
}

/* fetch 自己抛的 TypeError（Safari「Load failed」、Chrome「Failed to fetch」）= 浏览器没让插件看到任何回应：
   多半是这个地址不让网页直接调（跨域被拦），或者网络到不了。具体原因浏览器不告诉插件。 */
function ipeIsNetworkError(e) {
    return !!e && e.name === "TypeError"
        && /load failed|failed to fetch|networkerror|network connection|network request failed|could not be found|offline/i.test(String(e.message || ""));
}
var IPE_NET_ERR_SHORT = "（浏览器没让插件看到任何回应：多半是跨域被拦，或网络到不了这个地址）";

/* 2.28.9 接口报错以前把原文前一两百字直接塞进状态行和卡片，手机上卡片又只露前几行。
   A 社这类 JSON 报错 {"type":"error","error":{"type":"…","message":"…"}}，原因在 message 里，前面全是壳，看到的永远是半截壳。
   现在认出是 JSON 报错（A 社格式、OpenAI 格式 {"error":{"message":…}}、{"error":"…"} 都认），只留 type 和 message，认得的再补一句中文；
   不是 JSON 的照旧截原文。 */
function ipeApiErrBody(status, raw, max) {
    var s = String(raw == null ? "" : raw), msg = "", type = "";
    try {
        var j = JSON.parse(s);
        if (j && typeof j === "object") {
            var e = (j.error && typeof j.error === "object") ? j.error : j;
            if (typeof e.message === "string") { msg = e.message; type = String(e.type || e.code || ""); }
            else if (typeof j.error === "string") msg = j.error;
        }
    } catch(_e) {}
    if (!msg.trim()) return s.slice(0, max || 180);
    if (type === "error") type = "";
    var hint = ipeApiErrHint(status, msg);
    return (type ? type + "：" : "") + msg.slice(0, 300) + (hint ? "（" + hint + "）" : "");
}
function ipeApiErrHint(status, msg) {
    var m = String(msg || "").toLowerCase();
    if (/credit balance is too low/.test(m)) return "余额不够：去官方后台充值";
    if (/anthropic-version/.test(m)) return "缺版本头：把插件更新到最新版";
    if (status === 401 || /invalid x-api-key|invalid anthropic api key|invalid api key|incorrect api key/.test(m)) return "key 不对：看看复制全了没有、是不是这个地址的 key";
    if (status === 404 && /model/.test(m)) return "没有这个模型：先点「加载模型」，从列表里选";
    if (status === 429) return "请求太快或额度到顶了，等一会儿再试";
    if (status === 529 || /overloaded/.test(m)) return "那边现在太忙，过一会儿再试";
    return "";
}

function normalizeApiBase(base) {
    var url = (base || "").trim();
    if (!url) return "";

    while (url.length > 1 && url.charAt(url.length - 1) === "/") {
        url = url.slice(0, -1);
    }

    // 用户如果填了完整的聊天接口，回退到基础 /v1
    if (url.indexOf("/chat/completions") >= 0) {
        url = url.replace(/\/chat\/completions\/?$/, "");
    }

    // 用户如果填了 /models，回退到基础 /v1
    if (url.indexOf("/models") >= 0) {
        url = url.replace(/\/models\/?$/, "");
    }

    // 2.28.8 照着 A 社文档填了完整的 /v1/messages，也回退到 /v1
    if (/\/v1\/messages\/?$/.test(url)) {
        url = url.replace(/\/messages\/?$/, "");
    }

    // 用户只填域名时，补 /v1
    if (!url.endsWith("/v1")) {
        url += "/v1";
    }

    return url;
}

function buildChatUrl(base) {
    var root = normalizeApiBase(base);
    if (!root) return "";
    return root + "/chat/completions";
}

function buildModelsUrl(base) {
    var root = normalizeApiBase(base);
    if (!root) return "";
    return root + "/models";
}

function extractModelsFromResponse(data) {
    var models = [];

    function pushModel(m) {
        if (!m) return;
        if (typeof m === "string") {
            models.push(m);
            return;
        }
        if (m.id) models.push(m.id);
        else if (m.name) models.push(m.name);
        else if (m.model) models.push(m.model);
    }

    if (data && data.data && Array.isArray(data.data)) {
        data.data.forEach(pushModel);
    }

    if (models.length === 0 && data && data.models && Array.isArray(data.models)) {
        data.models.forEach(pushModel);
    }

    if (models.length === 0 && data && data.result && Array.isArray(data.result)) {
        data.result.forEach(pushModel);
    }

    if (models.length === 0 && Array.isArray(data)) {
        data.forEach(pushModel);
    }

    // 兼容某些中转返回 { "model-a": {...}, "model-b": {...} }
    if (models.length === 0 && data && typeof data === "object") {
        for (var k in data) {
            if (!data.hasOwnProperty(k)) continue;
            if (k === "data" || k === "models" || k === "result" || k === "object" || k === "success" || k === "message" || k === "error") continue;
            if (typeof data[k] === "object" || typeof data[k] === "string" || typeof data[k] === "number") {
                models.push(k);
            }
        }
    }

    var clean = [];
    models.forEach(function(id) {
        id = String(id || "").trim();
        if (!id) return;
        if (clean.indexOf(id) < 0) clean.push(id);
    });

    return clean;
}

function ipeFetchWithTimeout(url, options, timeoutMs) {
    timeoutMs = Number(timeoutMs || 0);

    if (!timeoutMs || timeoutMs <= 0 || typeof AbortController === "undefined") {
        return fetch(url, options);
    }

    if (timeoutMs < 30000) timeoutMs = 30000;

    options = options || {};
    var originalSignal = options.signal;
    var controller = new AbortController();

    if (originalSignal) {
        if (originalSignal.aborted) {
            try { controller.abort(); } catch(e) {}
        } else {
            try {
                originalSignal.addEventListener("abort", function() {
                    try { controller.abort(); } catch(e) {}
                }, { once: true });
            } catch(e) {}
        }
    }

    var timer = setTimeout(function() {
        try { controller.abort(); } catch(e) {}
    }, timeoutMs);

    options.signal = controller.signal;

    return fetch(url, options).finally(function() {
        clearTimeout(timer);
    });
}

async function fetchModels() {
    var c = cfg();
    if (!c.apiEndpoint) {
        setStatus("请先填写 API 地址", "#d4726a");
        return;
    }

    var url = buildModelsUrl(c.apiEndpoint);
    if (ipeIsAnthropicOfficial(c.apiEndpoint)) url += "?limit=1000";   // 官方一页默认只给 20 个
    var headers = ipeApiHeaders(c.apiEndpoint, c.apiKey, false);
    var profileId = ipeGetActiveApiProfileId();

    try {
        setStatus("正在拉取模型…", "#6ec577");
        ipeSetModelsStatus("正在拉取模型…", "#6ec577");

        // 2.19.4：requestTimeout 默认 0 = 不设超时，中转挂死会「正在拉取」到天荒地老；拉模型至少给 30 秒
        var res = await ipeFetchWithTimeout(url, {
            method: "GET",
            headers: headers
        }, Number(cfg().requestTimeout || 0) || 30000);

        var raw = await res.text();

        if (!res.ok) {
            throw new Error("HTTP " + res.status + "：" + ipeApiErrBody(res.status, raw, 180));
        }

        var data;
        try {
            data = JSON.parse(raw);
        } catch(e) {
            throw new Error("模型接口返回的不是 JSON：" + raw.slice(0, 160));
        }

        var models = extractModelsFromResponse(data);

        if (!models.length) {
            throw new Error("没有识别到模型列表，返回：" + raw.slice(0, 180));
        }

        ["ipe-model", "iped-model"].forEach(function(sid) {
            var sel = q("#" + sid);
            if (!sel) return;

            sel.innerHTML = "";

            var first = ipeRootDocument().createElement("option");
            first.value = "";
            first.textContent = "请选择模型";
            first.disabled = true;
            sel.appendChild(first);

            models.forEach(function(id) {
                var opt = ipeRootDocument().createElement("option");
                opt.value = id;
                opt.textContent = id;
                if (id === c.model) opt.selected = true;
                sel.appendChild(opt);
            });

            if (c.model && models.indexOf(c.model) >= 0) {
                sel.value = c.model;
            } else if (models.length > 0) {
                sel.value = models[0];
                ipeSetApiProfileField("model", models[0]);
            }
            sel.setAttribute("data-ipe-models-of", String(profileId));
        });

        setStatus("已加载 " + models.length + " 个模型", "#6ec577");
        ipeSetModelsStatus("已加载 " + models.length + " 个模型（" + url + "）", "#6ec577");
    } catch(e) {
        console.error("[IPE] fetchModels:", e);
        var msg = (e && e.name === "AbortError") ? "30 秒没回应，超时" : String((e && e.message) || e);
        var net = ipeIsNetworkError(e);
        /* 2.19.4：失败以前只改预览区那行小字，下拉里旧 API 的列表原样挂着——
           手机上按钮在下面、状态行在上面，人看不到报错，只看到「还是旧列表」。
           现在：清掉旧列表、按钮旁边直接写失败、再弹一张常驻错误卡把请求地址写明。 */
        var saved = ipeGetActiveApiProfileItem().model || "";
        ["ipe-model", "iped-model"].forEach(function(sid) {
            ipeResetModelSelect(sid, saved, "拉取失败，旧列表已清空");
        });
        setStatus("拉取模型失败：" + msg + (net ? IPE_NET_ERR_SHORT : ""), "#d4726a");
        ipeSetModelsStatus("拉取失败：" + msg + (net ? IPE_NET_ERR_SHORT : ""), "#d4726a");
        try {
            ipeNotice({
                kind: "error",
                title: "小海螺 · 拉取模型失败",
                body: msg + "\n请求地址：" + url
                    + "\n下拉里旧 API 的列表已清空。"
                    + (net
                        ? "「" + msg + "」是浏览器说：一个回应都没让插件看到。多半是这个地址不让网页直接调（跨域被拦），或者手机网络到不了它；具体原因浏览器不告诉插件。"
                          + "内容被拦、key 不对这类，正常都会带 HTTP 状态码回来，不是这一句。"
                          + (ipeIsAnthropicOfficial(c.apiEndpoint) ? "\nA 社官方地址：插件已经带上直连要的请求头；还是这样，就看手机网络能不能连上 api.anthropic.com（官方有地区限制）。" : "")
                        : "常见原因：这个中转不提供 /models 接口、地址多写或少写了 /v1、key 不对。"),
                sticky: true
            });
        } catch(_e) {}
    }
}

async function testConnection() {
    var c = cfg();
    if (!c.apiEndpoint) {
        setStatus("请先填写 API 地址", "#d4726a");
        return;
    }

    var model = c.model || "gpt-4o-mini";

    try {
        setStatus("正在测试连接…", "#6ec577");

        // 2.32.0 跟正式请求走同一个出口：开着原生接口测的就是原生接口
        var res = await ipeApiChatFetch(c.apiEndpoint, c.apiKey, {
            model: model,
            messages: [
                { role: "user", content: "Hi" }
            ],
            max_tokens: ipeNativeOn(c.apiEndpoint) ? 64 : 5,
            stream: false
        }, { fetcher: function(url, init){ return ipeFetchWithTimeout(url, init, Number(cfg().requestTimeout || 0)); } });

        var raw = await res.text();

        if (!res.ok) {
            throw new Error("HTTP " + res.status + "：" + ipeApiErrBody(res.status, raw, 180));
        }

        setStatus("连接成功 ✓" + (ipeNativeOn(c.apiEndpoint) ? "（官方原生接口）" : ""), "#6ec577");
        if (cfg().guideTested !== true) save("guideTested", true);   // 2.44.0 引导卡第 ② 步
    } catch(e) {
        console.error("[IPE] testConnection:", e);
        setStatus("连接失败：" + e.message + (ipeIsNetworkError(e) ? IPE_NET_ERR_SHORT : ""), "#d4726a");
    }
}

function parseChatResponse(data) {
    if (!data) return "";

    // 2.32.0 官方原生格式：content 是一组块，正文只取 text 块（前面可能排着思考块、换模型的标记）
    if (data.type === "message" && Array.isArray(data.content)) {
        return data.content.map(function(b){ return (b && b.type === "text" && typeof b.text === "string") ? b.text : ""; }).join("").trim();
    }

    if (data.choices && data.choices[0]) {
        var ch = data.choices[0];

        if (ch.message) {
            var msg = ch.message;

            if (typeof msg.content === "string" && msg.content.trim()) {
                return msg.content.trim();
            }

            if (msg.content && Array.isArray(msg.content)) {
                var parts = [];
                msg.content.forEach(function(part) {
                    if (!part) return;
                    if (typeof part === "string") parts.push(part);
                    else if (part.text) parts.push(part.text);
                    else if (part.content) parts.push(part.content);
                });
                if (parts.join("").trim()) return parts.join("\n").trim();
            }

            if (msg.text) return String(msg.text).trim();
            if (msg.reasoning_content && msg.reasoning_content.trim()) {
                // 有些中转会把内容放在 reasoning_content，但这通常不是最终 Description。
                // 这里只在没有 content 时兜底返回，避免完全空。
                return String(msg.reasoning_content).trim();
            }
        }

        if (ch.text) return String(ch.text).trim();
        if (ch.delta && ch.delta.content) return String(ch.delta.content).trim();
    }

    if (data.content && Array.isArray(data.content) && data.content[0]) {
        if (data.content[0].text) return String(data.content[0].text).trim();
        if (typeof data.content[0] === "string") return String(data.content[0]).trim();
    }

    if (data.response) return String(data.response).trim();
    if (data.text) return String(data.text).trim();
    if (data.output_text) return String(data.output_text).trim();

    return "";
}

/* 2.27.7 正文标签：主 AI 拿哪个标签包正文。预设各用各的（<content>、<正文>、<main>……），面板上自己填，
   不用带尖括号，几个就逗号隔开。用在两处：挂账、生图只从这个标签里取正文（这楼没有就兜底用整楼）；
   新楼这个标签开了没收尾 = 正文没写完，自动挂账 / 自动生图先不跑。
   留空 = 不认标签：取正文照老样子认 <content>，不查写没写完；空回照样拦。 */
var IPE_BODY_TAG_BAD = /[^A-Za-z0-9_.:\-\u00C0-\u024F\u0370-\u04FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g;
var IPE_THINK_BLOCK_RE = /<think(?:ing)?(?:\s[^>]*)?>[\s\S]*?<\/think(?:ing)?\s*>/gi;
function ipeBodyTagParse(raw) {
    // 填成 <content>、</content>、<content></content> 的也认：先把尖括号里的标签名抠出来
    var s = String(raw == null ? "" : raw).replace(/<\s*\/?\s*([^<>\s\/]+)[^<>]*>/g, " $1 ");
    var parts = s.split(/[,\s，、|;；]+/), out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
        var t = String(parts[i] || "").replace(IPE_BODY_TAG_BAD, "");
        var k = t.toLowerCase();
        if (t && !seen[k]) { seen[k] = true; out.push(t); }
    }
    return out;
}
function ipeBodyTagNames() {
    var v = cfg().bodyTag;
    return ipeBodyTagParse(v == null ? "content" : v);   // 没设过 = content；清空过 = []
}
function ipeBodyTagLabel(tags) {
    return (tags || []).map(function(t){ return "<" + t + ">"; }).join(" / ");
}
/* 按正文标签抓出成对的段（按文中先后），顺带数一下哪个标签开了没收尾。tags 为空按 <content>。 */
function ipeBodyTagScan(text, tags) {
    if (!tags || !tags.length) tags = ["content"];
    var t = String(text || ""), parts = [], found = [], seenF = {}, m;
    var re = new RegExp("<(" + tags.map(ipeEscRe).join("|") + ")(?:\\s[^>]*)?>([\\s\\S]*?)<\\/\\1\\s*>", "gi");
    while ((m = re.exec(t)) !== null) {
        parts.push(String(m[2] || ""));
        var k = String(m[1]).toLowerCase();
        if (!seenF[k]) { seenF[k] = true; found.push(m[1]); }
    }
    var unclosed = "";
    for (var i = 0; i < tags.length && !unclosed; i++) {
        var e = ipeEscRe(tags[i]);
        var o = (t.match(new RegExp("<" + e + "(?:\\s[^>]*)?>", "gi")) || []).length;
        var c = (t.match(new RegExp("<\\/" + e + "\\s*>", "gi")) || []).length;
        if (o > c) unclosed = tags[i];
    }
    return { parts: parts, found: found, unclosed: unclosed };
}
/* 去掉标签记号以后还剩不剩字：<content></content>、<br>、<!-- --> 这种只有记号的算空。颜文字 <( ´・ω・)> 不算记号。 */
function ipeVisibleText(t) {
    return String(t || "").replace(/<!--[\s\S]*?-->|<\/?[A-Za-z\u00C0-\uFFFF][^<>]*>/g, "").trim();
}
var IPE_BODY_TAG_IDS = ["ipe-body-tag", "iped-body-tag", "ipe-ledger-body-tag", "iped-ledger-body-tag"];
function ipeBodyTagRefreshUI() {
    var doc = ipeRootDocument(), v = ipeBodyTagNames().join(", ");
    IPE_BODY_TAG_IDS.forEach(function(id){
        var el = q("#" + id); if (!el || doc.activeElement === el) return;
        if (el.value !== v) el.value = v;
    });
}
function ipeBodyTagBindUI() {
    IPE_BODY_TAG_IDS.forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            var tags = ipeBodyTagParse(el.value);
            save("bodyTag", tags.join(", "));
            el.value = tags.join(", ");
            ipeBodyTagRefreshUI();
            var msg = tags.length
                ? "正文标签改成 " + ipeBodyTagLabel(tags) + "：挂账、生图只从这里取正文；新楼这个标签没收尾，就先不自动跑"
                : "正文标签清空了：照老样子认 <content> 取正文，不查写没写完，只拦空回";
            var color = tags.length ? "#6ec577" : "#c9a227";
            if (id.indexOf("ledger") >= 0) ipeLedgerStatus(msg, color); else setStatus(msg, color);
        });
    });
    ipeBodyTagRefreshUI();
}

/* 2.27.8 前两条 AI 楼都用正文标签包着，这楼一个都没有：多半是还没写到正文就断了——正文前面先写了别的
   （自家标签包的思考 <cot>、状态栏、小标题），写到那儿就掐了。预设不用这个标签的，前面的楼也没有，不会误拦；
   开场白一般不带标签，所以聊天最开头两楼认不出来。藏起来的楼不算。返回前面那几楼用的标签，认不出来返回 ""。 */
function ipeBodyTagRecentUse(idx, tags) {
    var chat = []; try { chat = ctx().chat || []; } catch(e) {}
    var seen = 0, found = [], keys = {};
    for (var k = Number(idx) - 1; k >= 0 && seen < 2; k--) {
        var m = chat[k];
        if (!m || m.is_user || m.is_system === true) continue;
        var f = ipeBodyTagScan(String(m.mes || "").replace(IPE_THINK_BLOCK_RE, ""), tags).found;
        if (!f.length) return "";
        seen++;
        f.forEach(function(x){ var kx = String(x).toLowerCase(); if (!keys[kx]) { keys[kx] = true; found.push(x); } });
    }
    return seen >= 2 ? ipeBodyTagLabel(found) : "";
}

/* 2.27.6 这楼像不像没写完：主 AI 空回，或者正文写到一半断了（中转掐断、手动停），酒馆照样当新楼收下，
   自动挂账、自动生图就拿空的 / 半截的正文跑一遍——白花钱，账本还记进了没发生的剧情。
   认得出来的：正文是空的（只剩思考、楼尾标记、生图段、空标签也算空）；<think> 开了没收尾（还在想就断了）；
   2.27.7 起正文标签看面板「正文标签」（默认 content）：开了没收尾 = 没写完，标签里一个字都没有 = 空回。
   2.27.8 传了楼号（下标）的，再看一眼前两条 AI 楼：都有正文标签、这楼一个都没有，也当没写完（见 ipeBodyTagRecentUse）。
   正文标签留空、或者预设根本不用标签包正文的，写到一半断了跟本来就短分不出来，只能认空回。返回原因，没事返回 ""。 */
function ipeFloorUnfinished(msg, idx) {
    if (!msg) return "";
    var t = String(msg.mes || "");
    try { t = ipeLedgerStripImageTag(t); } catch(e) {}
    try { t = ipeLedgerStripModeTag(t); } catch(e2) {}
    var thinkOpen = (t.match(/<think(?:ing)?(?:\s[^>]*)?>/gi) || []).length;
    var thinkClose = (t.match(/<\/think(?:ing)?\s*>/gi) || []).length;
    if (thinkOpen > thinkClose) return "还在思考就断了（<think> 没收尾）";
    t = t.replace(IPE_THINK_BLOCK_RE, "");
    if (!ipeVisibleText(t)) return "空回了（正文一个字都没有）";
    var tags = ipeBodyTagNames();
    if (!tags.length) return "";                       // 正文标签留空：不认标签，只拦空回
    var scan = ipeBodyTagScan(t, tags);
    if (scan.unclosed) return "正文没写完（<" + scan.unclosed + "> 开了没收尾）";
    if (scan.found.length && !ipeVisibleText(scan.parts.join("\n"))) return "空回了（" + ipeBodyTagLabel(scan.found) + " 里一个字都没有）";
    if (!scan.found.length && idx != null && Number(idx) >= 0) {
        var used = ipeBodyTagRecentUse(idx, tags);
        if (used) return "像是还没写到正文就断了（前两楼都有 " + used + "，这楼一个都没有）";
    }
    return "";
}

function ipeExtractContentText(text) {
    // 即使没有正文标签，兜底也只用清理过的文本。手动点提取时，没收尾的思考截到楼尾。
    text = String(text || "").replace(IPE_THINK_BLOCK_RE, "");
    var unclosed = text.search(/<think(?:ing)?(?:\s[^>]*)?>/i);
    if (unclosed >= 0) text = text.slice(0,unclosed);

    // 只提取正文标签（面板「正文标签」，默认 <content>；留空也按 <content>）里的正文。
    // 支持多段，全部拼接；不读取思维链、隐藏标签、其他元信息。思考里提到的标签不算。
    var parts = ipeBodyTagScan(text, ipeBodyTagNames()).parts
        .map(function(p){ return String(p).trim(); })
        .filter(function(p){ return !!p; });

    if (parts.length > 0) {
        return parts.join("\n\n");
    }

    // 如果这一条消息没有正文标签，兜底使用原文。
    // 这样普通酒馆消息也能手动提取，不会直接空跑。
    return text;
}

function ipeTrimSourceText(text) {
    text = ipeExtractContentText(text);

    // 只限制“输入正文”长度，不限制模型输出 max_tokens。
    // 这里保留一个很宽的输入保护，避免超长历史/隐藏块把请求撑爆。
    var maxLen = 9000;
    if (text.length > maxLen) {
        text = text.slice(text.length - maxLen);
        text = "【注意：以下为正文末尾片段，前文已省略】\n" + text;
    }

    return text;
}

/* ============================================================
   🎨 分层生图（2.11.0）
   老路：一次提取吐一整段 Description，改一处全部重来，环境每楼重提会漂，
   多人动作模型读不清谁在哪。
   新路：还是一次请求，但让副 AI 按四个标签分节输出——
     <camera> 镜头   <env> 环境   <mood> 氛围   <chars> 人物   <pose> 动作与空间关系
   插件机械剥壳（跟挂账认 <ledger> 一个路子），每层一个框、一个锁：
     · 锁住的层不重提，原样喂回去让其他层与之保持一致
     · 环境层：场景没换时副 AI 回 NO_CHANGE，插件沿用本聊天上一楼的环境
     · 只重摇某一层 = 其余三层临时按锁定处理
   模板可用 {Camera} {Env} {Chars} {Pose} 单独放置；{Description} 拿没被单独放置的层。
   老模板只写 {Description} 的照样能用，四层按顺序拼成一段。
   ============================================================ */
var IPE_IMG_LAYERS = ["camera", "env", "mood", "chars", "pose"];
var IPE_IMG_LAYER_LABEL = { camera: "镜头", env: "环境", mood: "氛围", chars: "人物", pose: "动作" };
var IPE_IMG_LAYER_ICON  = { camera: "📷", env: "🌆", mood: "🎞️", chars: "🧍", pose: "🤝" };
var IPE_IMG_LAYER_PH    = { camera: "{Camera}", env: "{Env}", mood: "{Mood}", chars: "{Chars}", pose: "{Pose}" };
/* 可跨楼沿用的层：环境（物理空间几十楼不换）、氛围（一段戏的基调常常连着几楼）。
   副 AI 回 NO_CHANGE 就沿用本聊天上一楼；其他层没这个后门。 */
var IPE_IMG_INHERIT = { env: true, mood: true };
var IPE_IMG_LAYERS_META_KEY = "ipe_img_layers_v1";
var IPE_IMG_NOCHANGE = "NO_CHANGE";
var ipeImgLayersFresh = false;   // 本次预览是否来自成功分层；副 AI 没分层时为 false，注入不拿旧层框填占位符

function ipeImgLayeredOn() { return cfg().imgLayered === true; }
function ipeImgLockKey(l) { return "imgLock" + l.charAt(0).toUpperCase() + l.slice(1); }
function ipeImgLocks(override) {
    var out = {};
    IPE_IMG_LAYERS.forEach(function(l){ out[l] = override ? !!override[l] : cfg()[ipeImgLockKey(l)] === true; });
    return out;
}

/* 本聊天上一次的四层，存 chat_metadata；换聊天自然各用各的 */
function ipeImgLayersRead(targetFloor) {
    try {
        var root = ipeMetaRoot();
        var v = root && root[IPE_IMG_LAYERS_META_KEY];
        if (v && typeof v === "object") {
            if (targetFloor && v.floor > targetFloor) return null;
            if (v.sig && v.sig !== ipeImgUndoSig(v.floor - 1)) return null;
            return v;
        }
    } catch(e) {}
    return null;
}
function ipeImgLayersSave(layers, floor, sig) {
    try {
        var root = ipeMetaRoot(); if (!root) return;
        var o = { floor: Number(floor) || 0, envFloor: Number(layers && layers.envFloor) || Number(floor) || 0, moodFloor: Number(layers && layers.moodFloor) || Number(floor) || 0, updatedAt: Date.now() };
        IPE_IMG_LAYERS.forEach(function(l){ o[l] = String((layers && layers[l]) || ""); });
        o.sig = sig || ipeImgUndoSig(o.floor - 1);
        if (cfg().imgContinuity && layers && layers.cue) o.cue = layers.cue;
        if (ipeMetaSame(root[IPE_IMG_LAYERS_META_KEY], o, IPE_META_SKIP_UPDATED)) return;   // 2.27.12 五层、楼号都没变：不存
        root[IPE_IMG_LAYERS_META_KEY] = o;
        var c = ctx(); if (c && typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced();
    } catch(e) {}
}

/* 面板里四个框此刻的值（面板优先，抽屉兜底） */
function ipeImgLayerBoxValues() {
    var out = {};
    IPE_IMG_LAYERS.forEach(function(l){
        var a = q("#ipe-layer-" + l), b = q("#iped-layer-" + l);
        out[l] = String((a && a.value) || (b && b.value) || "").trim();
    });
    return out;
}

/* 喂给副 AI 的"上一楼"：环境继承只认本聊天存档（框里的值可能是别的聊天留下的）；
   锁定层以框里的值为准——人改过再锁，就是"照这个来"。 */
function ipeImgPrevLayers(locks, floor) {
    var st = ipeImgLayersRead(floor);
    var box = locks && IPE_IMG_LAYERS.some(function(l){ return locks[l]; }) ? ipeImgLayerBoxValues() : {};
    var out = { floor: st ? Number(st.floor) || 0 : 0, envFloor: st ? Number(st.envFloor || st.floor) || 0 : 0, moodFloor: st ? Number(st.moodFloor || st.floor) || 0 : 0 };
    IPE_IMG_LAYERS.forEach(function(l){
        var stored = st ? String(st[l] || "").trim() : "";
        if (ipeImgIsNoChange(stored)) stored = "";              // 存档里是哨兵字面量：当没有，不喂给副 AI
        var boxV = String(box[l] || "").trim();
        if (ipeImgIsNoChange(boxV)) boxV = "";
        out[l] = (locks && locks[l] && boxV) ? boxV : stored;
    });
    out.cue = st && st.cue || "";
    return out;
}

function ipeImgLayerContract(prev, locks, continuity) {
    var lines = [
        "任务：把正文拆成五层英文生图描述，按下面五个标签分节输出。标签外不要写任何东西；不要解释；不要标题；不要代码块；不要中文。",
        "<camera>景别、机位高度、视角、构图、景深。一到两句。</camera>",
        "<env>只写物理空间：地点、室内外、时间段、天气、关键背景与道具、背景人物的数量与动态。不写光线质感和情绪。两到三句。</env>",
        "<mood>这一楼的画面感觉，用画面载体写而不是堆形容词：光的方向与质地、色温、明暗对比、空气感（清透 / 潮湿 / 尘光）、天气细节、整体基调。一到三句。</mood>",
        "<chars>只写本楼实际出场且入镜的角色：按角色锚点校准外貌，再写此刻的服装状态、表情、身体状态（受伤、湿发、绷带等）。</chars>",
        "<pose>动作与空间关系，写成明确的空间句：谁在哪、面朝哪、视线落在哪、手放在哪、身体接触点、相对位置与距离。</pose>"
    ];
    if (ipeCastActive()) lines[4] = "<chars>只写本楼实际出场且入镜的角色：服装、表情、视线、身体状态（受伤、湿发、脸红等）。人物锁里人物的固定长相由插件贴入，这里不要写；其他人物（路人等）照常写外貌。</chars>";
    if (continuity) {
        lines[0] = "任务：按顺序输出五层英文生图描述和一段接戏笔记，标签外不要写任何东西。";
        lines.push("五层后另写 <continuity>人名＋衣着、湿发、伤处左右和道具归属，限80字，无则 NONE</continuity>。仅同场同人延续可见状态，以新正文为准。转场、换装或时间跳跃就重记，不引入画外人。");
        if (prev && prev.cue) lines.push("上镜记录（仅供接戏） " + prev.cue);
    }
    var lockLines = [];
    IPE_IMG_LAYERS.forEach(function(l){
        if (locks && locks[l] && prev && String(prev[l] || "").trim()) lockLines.push("<" + l + ">" + prev[l] + "</" + l + ">");
    });
    if (lockLines.length) {
        lines.push("");
        lines.push("【已锁定的层 · 原样沿用，不要重写】");
        lines.push(lockLines.join("\n"));
        lines.push("锁定层只输出 " + IPE_IMG_NOCHANGE + " 即可；其余层必须与锁定层保持一致（同一空间、同一光线、同一批人）。");
    }
    if (prev && String(prev.env || "").trim() && !(locks && locks.env)) {
        lines.push("");
        lines.push("【上一楼的环境层】");
        lines.push(prev.env);
        lines.push("本楼地点、时间段、天气、道具都没变时，<env> 里只写 " + IPE_IMG_NOCHANGE + "，其余层照常输出。换了场景才重写环境。");
    }
    if (prev && String(prev.mood || "").trim() && !(locks && locks.mood)) {
        lines.push("");
        lines.push("【上一楼的氛围层】");
        lines.push(prev.mood);
        lines.push("本楼光线、色温、情绪基调都没变时，<mood> 里只写 " + IPE_IMG_NOCHANGE + "。情绪转折、光线变化就重写。");
    }
    return lines.join("\n");
}

/* 机械剥壳：四个标签各取一段。漏闭标签就取到下一个开标签或末尾；大小写、空格都容忍。 */
function ipeImgParseLayers(txt) {
    var s0 = String(txt || "").replace(/^\s*```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "").trim();
    var out = { found: 0 };
    IPE_IMG_LAYERS.forEach(function(l){
        var re = new RegExp("<\\s*" + l + "\\s*>([\\s\\S]*?)(?:<\\s*\\/\\s*" + l + "\\s*>|(?=<\\s*(?:camera|env|mood|chars|pose)\\s*>)|$)", "i");
        var m = s0.match(re);
        if (m) { out[l] = String(m[1] || "").trim(); out.found++; }
        else out[l] = "";
    });
    return out;
}

/* 副 AI 写 NO_CHANGE 时常带句号、引号、反引号或把下划线写成空格（"NO_CHANGE." / "`NO_CHANGE`" / "No change"）。
   2.14.2 前只认一字不差的 NO_CHANGE，"NO_CHANGE." 就当成真环境描述落框、拼进提示词，
   还会存进上一楼记忆、下一楼继续沿用——截图里 NO_CHANGE. NO_CHANGE. 就是这么来的。 */
function ipeImgIsNoChange(v) {
    return String(v || "").replace(/[\s"'`*_\-.。!！,，;；:：()（）\[\]]/g, "").toUpperCase() === "NOCHANGE";
}

/* 合账：锁定层用旧值；NO_CHANGE 或空 → 有旧值就沿用；否则收新值 */
function ipeImgMergeLayers(parsed, prev, locks, floor) {
    var out = { notes: [], envFloor: Number(floor) || 0, moodFloor: Number(floor) || 0 };
    IPE_IMG_LAYERS.forEach(function(l){
        var v = String((parsed && parsed[l]) || "").trim();
        var prevV = prev ? String(prev[l] || "").trim() : "";
        if (ipeImgIsNoChange(prevV)) prevV = "";                // 老版本存下来的 "NO_CHANGE." 不算上一楼内容，不再往下传
        var label = IPE_IMG_LAYER_LABEL[l] || l;
        var fk = l + "Floor";                                   // envFloor / moodFloor：这层内容来自哪一楼
        var prevFloor = prev ? (Number(prev[fk]) || Number(prev.floor) || 0) : 0;
        if (locks && locks[l] && prevV) { out[l] = prevV; if (IPE_IMG_INHERIT[l]) out[fk] = prevFloor; return; }
        if (!v || ipeImgIsNoChange(v)) {
            if (prevV) {
                out[l] = prevV;
                if (IPE_IMG_INHERIT[l]) { out[fk] = prevFloor; out.notes.push(label + "沿用第 " + prevFloor + " 楼"); }
                else out.notes.push(label + "层沿用上一楼");
            } else {
                out[l] = "";
                out.notes.push(label + "层为空");
            }
            return;
        }
        out[l] = v;
    });
    return out;
}

function ipeImgJoinLayers(layers, skip) {
    var parts = [];
    IPE_IMG_LAYERS.forEach(function(l){
        if (skip && skip[l]) return;
        var v = String((layers && layers[l]) || "").trim();
        if (v) parts.push(v);
    });
    return parts.join(" ");
}

function ipeCueRender(layers) {
    var on = cfg().imgContinuity === true, cue = layers && layers.cue;
    ["ipe", "iped"].forEach(function(p){
        var box = q("#" + p + "-cue-box"), check = q("#" + p + "-continuity");
        if (!box || !check) return;
        check.checked = on;
        box.hidden = !on;
        q("#" + p + "-cue").textContent = on && cue ? cue : "暂无接戏笔记";
        q("#" + p + "-cue-clear").disabled = !cue;
    });
}
var ipeCueEpoch = 0;
function ipeCueClear() {
    ipeCueEpoch++;
    var root = ipeMetaRoot();
    var st = root && root[IPE_IMG_LAYERS_META_KEY];
    if (st && st.cue) {
        delete st.cue;
        var c = ctx(); if (c.saveMetadataDebounced) c.saveMetadataDebounced();
    }
    ipeCueRender(null);
}
function ipeImgSetLayerBoxes(layers) {
    if (cfg().imgContinuity) ipeCueRender(layers);
    IPE_IMG_LAYERS.forEach(function(l){
        ["ipe-layer-", "iped-layer-"].forEach(function(pre){
            var el = q("#" + pre + l); if (el) el.value = String((layers && layers[l]) || "");
        });
    });
}

/* 面板 / 抽屉：四行框 + 锁 + 只重摇这层 */
function ipeImgLayerRowsHTML(prefix, drawer) {
    var h = '<div class="ipe-cue"><label><input type="checkbox" id="' + prefix + '-continuity"> 连续剧照</label>'
        + '<div id="' + prefix + '-cue-box" hidden><small>仅随本次分层提取接戏，最多 200 字。换场可清空。</small>'
        + '<p id="' + prefix + '-cue"></p><button class="' + (drawer ? "menu_button" : "ipe-btn") + '" type="button" id="' + prefix + '-cue-clear">清空接戏笔记</button></div></div>';
    IPE_IMG_LAYERS.forEach(function(l){
        var label = IPE_IMG_LAYER_ICON[l] + " " + IPE_IMG_LAYER_LABEL[l];
        if (drawer) {
            h += '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px">'
               + '<span style="font-size:12px">' + label + '</span>'
               + '<span style="display:flex;gap:8px;align-items:center;font-size:12px">'
               + '<label style="display:inline-flex;align-items:center;gap:4px">🔒 锁 <input type="checkbox" id="' + prefix + '-lock-' + l + '"></label>'
               + '<input type="button" id="' + prefix + '-reroll-' + l + '" class="menu_button" value="只重摇这层">'
               + '</span></div>'
               + '<textarea id="' + prefix + '-layer-' + l + '" class="text_pole" rows="2"></textarea>';
        } else {
            h += '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;color:#888;font-size:12px">'
               + '<span>' + label + '</span>'
               + '<span style="display:flex;gap:8px;align-items:center">'
               + '<label style="display:flex;flex-direction:row;align-items:center;gap:4px">🔒 锁 <input type="checkbox" id="' + prefix + '-lock-' + l + '"></label>'
               + '<button type="button" id="' + prefix + '-reroll-' + l + '" class="ipe-btn" style="flex:none;padding:2px 8px">只重摇这层</button>'
               + '</span></div>'
               + '<textarea id="' + prefix + '-layer-' + l + '" rows="2"></textarea>';
        }
    });
    return h;
}

function ipeImgRefreshLayerUI() {
    var on = ipeImgLayeredOn();
    ["ipe-layered", "iped-layered"].forEach(function(id){ var el = q("#" + id); if (el) el.checked = on; });
    ["ipe-layers-box", "iped-layers-box"].forEach(function(id){ var el = q("#" + id); if (el) el.style.display = on ? "" : "none"; });
    IPE_IMG_LAYERS.forEach(function(l){
        ["ipe-lock-", "iped-lock-"].forEach(function(pre){
            var el = q("#" + pre + l); if (el) el.checked = cfg()[ipeImgLockKey(l)] === true;
        });
    });
    var st = ipeImgLayersRead();
    ipeImgSetLayerBoxes(st || {});
    try { ipeCastRefreshUI(); } catch(eC) {}
    try { ipeCardOrderRefreshUI(); } catch(eO) {}   // 本卡长期指令跟着卡走，换聊天一起刷
}

/* 2.26.0 生图 API 区的「流式接收」「开口时限」（2.26.1 由空闲超时改来） */
function ipeImgStreamRefreshUI() {
    var doc = ipeRootDocument();
    ["ipe-img-stream", "iped-img-stream"].forEach(function(id){ var el = q("#" + id); if (el) el.checked = cfg().imgStream !== false; });
    ["ipe-native", "iped-native"].forEach(function(id){ var el = q("#" + id); if (el) el.checked = cfg().anthropicNative === true; });
    ["ipe-img-open", "iped-img-open"].forEach(function(id){
        var el = q("#" + id); if (!el || doc.activeElement === el) return;
        var v = String(Math.max(0, Math.floor(Number(cfg().imgOpenTimeout) || 0)));
        if (el.value !== v) el.value = v;
    });
}
function ipeImgStreamBindUI() {
    ["ipe-native", "iped-native"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("anthropicNative", !!el.checked); ipeImgStreamRefreshUI();
            var official = false;
            try { official = ipeIsAnthropicOfficial(cfg().apiEndpoint) || ipeIsAnthropicOfficial((ipeLedgerApiItem() || {}).endpoint); } catch(e) {}
            setStatus(el.checked
                ? "官方直连改走原生接口：规则那段按缓存价算、实况框能看到思考摘要" + (official ? "。点一下「测试连接」确认通不通" : "。现在选的不是官方地址（api.anthropic.com），这个开关暂时不起作用；中转不受影响")
                : "官方直连改回兼容层（跟以前一样）", "#6ec577");
        });
    });
    ["ipe-img-stream", "iped-img-stream"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("imgStream", !!el.checked); ipeImgStreamRefreshUI();
            setStatus(el.checked ? "生图提取改为流式接收：边收边看思考与输出" : "生图提取改为整包等待：看不到过程，思考模型容易被中转掐断", el.checked ? "#6ec577" : "#c9a227");
        });
    });
    ["ipe-img-open", "iped-img-open"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            var n = Math.max(0, Math.floor(Number(el.value) || 0));
            save("imgOpenTimeout", n); ipeImgStreamRefreshUI();
            setStatus(n > 0 ? "开口时限 " + n + " 秒：提取发出后这么久还没写出字就掐断重来" : "已关闭开口时限：只防断流，卡住了可以手点「打断请求」", n > 0 ? "#6ec577" : "#c9a227");
        });
    });
    ipeImgStreamRefreshUI();
}

function ipeImgBindLayerUI() {
    ["ipe","iped"].forEach(function(p) {
        var check = q("#" + p + "-continuity"), clear = q("#" + p + "-cue-clear");
        if (!check || check.__ipeBound) return;
        check.__ipeBound = true;
        check.addEventListener("change", function(){
            save("imgContinuity", check.checked);
            if (!check.checked) ipeCueClear(); else ipeCueRender(ipeImgLayersRead());
        });
        clear.addEventListener("click", ipeCueClear);
    });
    ipeCardOrderBindUI();
    ipeCastBindUI();
    ipeImgStreamBindUI();
    ipeBodyTagBindUI();
    ipeGreetingBindUI();
    ["ipe-layered", "iped-layered"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("imgLayered", !!el.checked);
            ipeImgRefreshLayerUI();
            setStatus(el.checked ? "分层提取已开：镜头 / 环境 / 氛围 / 人物 / 动作，各一框一锁" : "分层提取已关，回到整段 Description", "#6ec577");
        });
    });
    IPE_IMG_LAYERS.forEach(function(l){
        ["ipe", "iped"].forEach(function(pre){
            var lk = q("#" + pre + "-lock-" + l);
            if (lk && !lk.__ipeBound) { lk.__ipeBound = true; lk.addEventListener("change", function(){
                save(ipeImgLockKey(l), !!lk.checked);
                var o = q("#" + (pre === "ipe" ? "iped" : "ipe") + "-lock-" + l); if (o) o.checked = lk.checked;
                setStatus((lk.checked ? "已锁定" : "已解锁") + IPE_IMG_LAYER_LABEL[l] + "层" + (lk.checked ? "：之后提取原样沿用框里这段" : ""), "#6ec577");
            }); }
            var rr = q("#" + pre + "-reroll-" + l);
            if (rr && !rr.__ipeBound) { rr.__ipeBound = true; rr.addEventListener("click", function(){ onRerollLayer(l); }); }
            var ta = q("#" + pre + "-layer-" + l);
            if (ta && !ta.__ipeBound) { ta.__ipeBound = true; ta.addEventListener("input", function(){
                var o = q("#" + (pre === "ipe" ? "iped" : "ipe") + "-layer-" + l); if (o && o !== ta) o.value = ta.value;
                var joined = ipeImgJoinLayers(ipeImgLayerBoxValues());
                ipeImgLayersFresh = true;
                currentDesc = joined; setPreview(joined);
            }); }
        });
    });
}

/* ============================================================
   👥 NPC 通用库（2.51.0）
   原来每张卡只认自己那一套锚点：同一个 NPC（或者 user 自己的形象）要在十张卡里出现，就得往十套锚点里各贴一遍，改一处要改十处。
   现在多一层「库」：库里的人写一次，哪张卡都认。可以建好几套（现代都市一套、古风一套……），每套勾不勾自己定；
   勾的那份分「通用」和「这张卡单独一份」，跟 🎲 盲盒一个路子：npcLibUseJson = { "*": conf, "<卡键>": conf }，
   conf = { use: [在用的库 id], card: 重名时用这张卡锚点里的 }。
   并进去的办法：这张卡的锚点在前，在用的库接在后面，当成一整份锚点往下走——人物锁、<cast>、贴长相全是原来那一套。
   重名（名字或别名对上）只留一边：默认留库里的（库就是为了到处一个写法，卡里那份多半是以前自动提取的），可以改成留这张卡锚点里的。
   人物锁开着：库里的人每楼只多发一份名单，长相只贴入镜的；人物锁关着：整套库每楼都发给副 AI（老办法，库大了费字）。
   一套库都没勾的时候，走的是跟以前一模一样的路。库存在扩展设置里；提取时只读不存。
   ============================================================ */
var ipeNpcListCache = null;   // { raw, list }
var ipeNpcMapCache = null;    // { raw, map }
var ipeNpcUseCache = null;    // { card, libs, use, key, res }：这张卡现在实际在用的那一整份，原文没变就不重拼
var ipeNpcUiSig = "";

function ipeNpcLibs() {
    var raw = String(cfg().npcLibsJson || "");
    if (ipeNpcListCache && ipeNpcListCache.raw === raw) return ipeNpcListCache.list;
    var arr = ipeSafeJsonParse(raw, null), list = [];
    (Array.isArray(arr) ? arr : []).forEach(function(it, i){
        if (!it || typeof it !== "object") return;
        list.push({ id: String(it.id || ("npc_" + (i + 1))), name: String(it.name || ("NPC 库" + (i + 1))), value: String(it.value || "") });
    });
    ipeNpcListCache = { raw: raw, list: list };
    return list;
}
function ipeNpcSaveLibs(list) { save("npcLibsJson", JSON.stringify(list || [])); }
function ipeNpcMap() {
    var raw = String(cfg().npcLibUseJson || "");
    if (!raw) return {};
    if (ipeNpcMapCache && ipeNpcMapCache.raw === raw) return ipeNpcMapCache.map;
    var m = ipeSafeJsonParse(raw, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    ipeNpcMapCache = { raw: raw, map: m };
    return m;
}
function ipeNpcNorm(c) {
    c = (c && typeof c === "object") ? c : {};
    return { use: Array.isArray(c.use) ? c.use.map(String) : [], card: c.card === true };
}
function ipeNpcCardKey() { try { return ipeAnchorCardKey() || ""; } catch(e) { return ""; } }
function ipeNpcOwn() { var k = ipeNpcCardKey(); return !!(k && ipeNpcMap()[k]); }
/* 这张卡按哪份来：自己有就用自己的，没有用通用的 */
function ipeNpcConf() {
    var m = ipeNpcMap(), k = ipeNpcCardKey();
    return ipeNpcNorm((k && m[k]) || m["*"]);
}
function ipeNpcWrite(m) { saveCritical("npcLibUseJson", JSON.stringify(m)); }
function ipeNpcSave(conf) {
    var m = JSON.parse(JSON.stringify(ipeNpcMap())), k = ipeNpcCardKey();
    m[(k && m[k]) ? k : "*"] = ipeNpcNorm(conf);
    ipeNpcWrite(m);
}
function ipeNpcSetOwn(on) {
    var k = ipeNpcCardKey(); if (!k) return false;
    var m = JSON.parse(JSON.stringify(ipeNpcMap()));
    if (on) { if (!m[k]) m[k] = ipeNpcNorm(m["*"]); } else delete m[k];
    ipeNpcWrite(m);
    return true;
}
/* 这张卡在用的那几套（按库的顺序；勾过又被删掉的不算） */
function ipeNpcUsed(conf) {
    conf = conf || ipeNpcConf();
    if (!conf.use.length) return [];
    return ipeNpcLibs().filter(function(l){ return conf.use.indexOf(l.id) >= 0; });
}
function ipeNpcActiveItem() {
    var list = ipeNpcLibs(), id = String(cfg().activeNpcLib || "");
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0] || null;
}
/* 新库默认勾上：通用那份勾，这张卡有自己那份的也勾（不然在这张卡上新建了却没在用，看着像坏了） */
function ipeNpcTick(id, on, everywhere) {
    var m = JSON.parse(JSON.stringify(ipeNpcMap())), k = ipeNpcCardKey();
    var keys = everywhere ? ["*"].concat((k && m[k]) ? [k] : []) : [(k && m[k]) ? k : "*"];
    keys.forEach(function(key){
        var c = ipeNpcNorm(m[key]);
        (Array.isArray(id) ? id : [id]).forEach(function(one){
            var at = c.use.indexOf(one);
            if (on && at < 0) c.use.push(one);
            if (!on && at >= 0) c.use.splice(at, 1);
        });
        m[key] = c;
    });
    ipeNpcWrite(m);
}
function ipeNpcAdd(name, value) {
    var list = ipeNpcLibs().slice(), id = ipeMakeId("npc");
    list.push({ id: id, name: String(name || ("NPC 库" + (list.length + 1))), value: String(value || "") });
    ipeNpcSaveLibs(list);
    save("activeNpcLib", id);
    ipeNpcTick(id, true, true);
    return id;
}
function ipeNpcDelete() {
    var it = ipeNpcActiveItem(); if (!it) return null;
    var list = ipeNpcLibs().filter(function(l){ return l.id !== it.id; });
    ipeNpcSaveLibs(list);
    var m = JSON.parse(JSON.stringify(ipeNpcMap()));   // 每张卡勾过它的都摘掉
    Object.keys(m).forEach(function(key){ var c = ipeNpcNorm(m[key]); c.use = c.use.filter(function(x){ return x !== it.id; }); m[key] = c; });
    cfg().activeNpcLib = list[0] ? list[0].id : "";
    ipeNpcWrite(m);
    return it;
}
function ipeNpcSetField(field, val) {
    var it = ipeNpcActiveItem(); if (!it) return false;
    var list = ipeNpcLibs().map(function(l){ return l.id === it.id ? { id: l.id, name: field === "name" ? (String(val || "").trim() || l.name) : l.name, value: field === "value" ? String(val || "") : l.value } : l; });
    ipeNpcSaveLibs(list);
    return true;
}

/* 一段锚点里去掉指定名字的人物段（标题行起，到下一个标题行前）；drop = { 归一化的名字: true } */
function ipeNpcDropSections(text, drop) {
    var keep = [], skipping = false, any = false;
    String(text || "").replace(/\r\n/g, "\n").split("\n").forEach(function(line){
        var h = line.match(IPE_CAST_HEAD_RE);
        if (h) { skipping = !!drop[ipeCastNorm(h[1])]; if (skipping) any = true; }
        if (!skipping) keep.push(line);
    });
    return any ? keep.join("\n").replace(/\n{3,}/g, "\n\n").trim() : String(text || "").trim();
}
/* 只剩一个标题（或者只剩别名行）的段，整段不要了：库里的人物锁掉外貌行以后多半就剩个名字，名字和别名在人物锁名单里已经有了 */
function ipeNpcDropBare(text) {
    var lines = String(text || "").split("\n").filter(function(l){ return !/^\s*(别名|aliases|alias)\s*[:：]/i.test(l); }), keep = [];
    for (var i = 0; i < lines.length; i++) {
        if (IPE_CAST_HEAD_RE.test(lines[i])) {
            var has = false;
            for (var j = i + 1; j < lines.length && !IPE_CAST_HEAD_RE.test(lines[j]); j++) if (lines[j].trim()) { has = true; break; }
            if (!has) continue;
        }
        keep.push(lines[i]);
    }
    return keep.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
/* 把这张卡的锚点和在用的库并成一份。
   返回 { text 整份, cardText / libText 去重后的两半, cards 人物段（带 from：来自哪套库，卡里的是 ""）, libs [{ name, n }], clash [{ name, win, lose }] } */
function ipeNpcCompose(cardText, libs, cardWins) {
    var srcs = [{ from: "", text: String(cardText || "") }].concat(libs.map(function(l){ return { from: l.name || "NPC 库", text: String(l.value || "") }; }));
    var order = cardWins ? srcs : srcs.slice(1).concat([srcs[0]]);
    var taken = [], clash = [];
    order.forEach(function(src){
        src.drop = {}; src.n = 0;
        ipeCastParse(src.text).forEach(function(c){
            var hit = null;
            [c.name].concat(c.aliases).some(function(key){ hit = ipeCastFind(taken, key); return !!hit; });
            if (hit) { src.drop[ipeCastNorm(c.name)] = true; clash.push({ name: c.name, win: hit.from, lose: src.from }); return; }
            taken.push({ name: c.name, aliases: c.aliases, look: c.look, from: src.from }); src.n++;
        });
    });
    srcs.forEach(function(src){ src.out = ipeNpcDropSections(src.text, src.drop); });
    var libText = srcs.slice(1).map(function(s){ return s.out; }).filter(Boolean).join("\n\n");
    var text = [srcs[0].out, libText].filter(Boolean).join("\n\n");
    var fromOf = {}; taken.forEach(function(t){ fromOf[ipeCastNorm(t.name)] = t.from; });
    var cards = ipeCastParse(text);   // 顺序：卡里的在前，库里的在后
    cards.forEach(function(c){ c.from = fromOf[ipeCastNorm(c.name)] || ""; });
    return { text: text, cardText: srcs[0].out, libText: libText, cards: cards,
             libs: srcs.slice(1).map(function(s){ return { name: s.from, n: s.n }; }), clash: clash };
}
/* 这张卡现在实际在用的那一整份锚点。没勾库 = 就是这张卡自己的锚点，跟以前一样 */
function ipeNpcInUse() {
    var cardText = ipeStripBuiltInAnchorGuide(ipeGetAnchorValue());
    var c = cfg(), libsRaw = String(c.npcLibsJson || ""), useRaw = String(c.npcLibUseJson || ""), key = (libsRaw && useRaw) ? ipeNpcCardKey() : "";
    var h = ipeNpcUseCache;
    if (h && h.card === cardText && h.libs === libsRaw && h.use === useRaw && h.key === key) return h.res;
    var conf = (libsRaw && useRaw) ? ipeNpcConf() : null, used = conf ? ipeNpcUsed(conf) : [], res;
    if (!used.length) res = { text: cardText, cardText: cardText, libText: "", cards: ipeCastParse(cardText), libs: [], clash: [] };
    else res = ipeNpcCompose(cardText, used, conf.card);
    ipeNpcUseCache = { card: cardText, libs: libsRaw, use: useRaw, key: key, res: res };
    return res;
}
/* 人物锁开着时发给副 AI 的那份：外貌行由插件贴，不发；库那一半连只剩名字的空段也不发 */
function ipeNpcForAI(u) {
    if (u.ai == null) {   // 锚点和库的原文没变就只整理一次，记在这份结果上：库里八九十个人时每楼重新整理要多花几毫秒
        u.ai = !u.libText ? ipeCastStripCards(u.text)
            : [ipeCastStripCards(u.cardText), ipeNpcDropBare(ipeCastStripCards(u.libText))].filter(Boolean).join("\n\n");
    }
    return u.ai;
}
/* 把下拉里选着的那套锚点里的人物抄进当前这套库：库里已经有的（名字或别名对上）不动 */
function ipeNpcGrab() {
    var it = ipeNpcActiveItem(); if (!it) return null;
    var src = ipeCastParse(ipeStripBuiltInAnchorGuide(String((ipeGetActiveAnchorItem() || {}).value || "")));
    var have = ipeCastParse(it.value), added = [], skipped = [];
    src.forEach(function(c){
        var hit = null;
        [c.name].concat(c.aliases).some(function(key){ hit = ipeCastFind(have, key); return !!hit; });
        if (hit) { skipped.push(c.name); return; }
        have.push(c); added.push(c);
    });
    if (added.length) {
        var more = added.map(function(c){ return "【" + c.name + "】\n外貌: " + c.look + (c.aliases.length ? "\n别名: " + c.aliases.join(", ") : ""); }).join("\n\n");
        ipeNpcSetField("value", [String(it.value || "").trim(), more].filter(Boolean).join("\n\n"));
        ipeSaveNow();
    }
    return { added: added.map(function(c){ return c.name; }), skipped: skipped, total: src.length };
}
function ipeNpcDiag() {
    var libs = ipeNpcLibs(); if (!libs.length) return "还没建库";
    var conf = ipeNpcConf(), u = ipeNpcInUse();
    return "共 " + libs.length + " 套｜" + (ipeNpcOwn() ? "这张卡单独一份" : "按通用那份") + "｜在用："
        + (u.libs.length ? u.libs.map(function(l){ return "「" + l.name + "」" + l.n + " 人"; }).join("、") : "一套都没勾")
        + "｜重名用" + (conf.card ? "这张卡锚点里的" : "库里的")
        + (u.clash.length ? "｜重名 " + u.clash.length + " 个：" + u.clash.slice(0, 8).map(function(x){ return x.name; }).join("、") : "");
}
/* ---- NPC 通用库的界面：「这张卡 · 角色锚点」最下面一个折叠（浮窗、抽屉各一份） ---- */
var IPE_NPC_HINT = "跨卡通用的人物写在这儿，写一次所有卡都认：常驻 NPC、你自己（user）的形象都行。可以建好几套，每套勾不勾自己定。\n写法跟锚点一样，一人一段：\n【名字】\n外貌: adult woman, 25, long black hair, …\n别名: 小名, English Name（可不写）\n人物锁开着时，每楼只贴入镜那几个人的外貌；库再大，请求里只多一份名单。";
function ipeNpcBuild(d, p, panel) {
    var f = ipeUiFold(d, p + "-npc", "👥 NPC 通用库", false);
    f.fold.id = p + "-npc"; f.fold.classList.add("ipe-npc");
    var b = f.body;
    function hint(id, text) {
        var h = d.createElement("div"); if (id) h.id = id;
        if (panel) h.className = "ipe-hint"; else h.style.cssText = "color:#888;font-size:12px;margin:4px 0";
        h.style.whiteSpace = "pre-line"; h.textContent = text || ""; b.appendChild(h); return h;
    }
    function btn(id, text, row) {
        var x = d.createElement(panel ? "button" : "input"); x.id = id; x.type = "button";
        if (panel) { x.className = "ipe-btn"; x.textContent = text; } else { x.className = "menu_button"; x.value = text; }
        row.appendChild(x); return x;
    }
    function field(text, el) {
        var l = d.createElement("label"); l.appendChild(d.createTextNode(text));
        if (panel) { l.appendChild(el); b.appendChild(l); } else { b.appendChild(l); el.classList.add("text_pole"); b.appendChild(el); }
        return el;
    }
    function check(id, text) {
        var l = d.createElement("label"); l.style.cssText = "display:flex;align-items:center;gap:6px;flex-direction:row;margin:8px 0";
        var c = d.createElement("input"); c.type = "checkbox"; c.id = id;
        l.appendChild(d.createTextNode(text + " ")); l.appendChild(c); b.appendChild(l); return c;
    }
    hint("", IPE_NPC_HINT);
    var slot = d.createElement("select"); slot.id = p + "-npc-slot"; field("库", slot);
    var name = d.createElement("input"); name.type = "text"; name.id = p + "-npc-name"; name.placeholder = "例如：现代都市 NPC / 古风 NPC / 我自己"; field("库的名字", name);
    var r1 = ipeUiActions(d, panel); b.appendChild(r1);
    var add = btn(p + "-npc-add", "新增一套库", r1), del = btn(p + "-npc-delete", "删除当前", r1);
    var use = check(p + "-npc-use", "这套库在用");
    var ta = d.createElement("textarea"); ta.id = p + "-npc-text"; ta.rows = 6; if (!panel) ta.className = "text_pole";
    ta.placeholder = "【名字】\n外貌: adult man, 30, short black hair, …\n别名: 小名, English Name";
    b.appendChild(ta);
    var r2 = ipeUiActions(d, panel); b.appendChild(r2);
    var grab = btn(p + "-npc-grab", "⬇ 把上面那套锚点里的人物抄进来", r2);
    var card = check(p + "-npc-card", "重名时用这张卡锚点里的");
    var own = check(p + "-npc-own", "这张卡单独一份");
    hint(p + "-npc-info", "");
    var r3 = ipeUiActions(d, panel); b.appendChild(r3);
    var copy = btn(p + "-npc-copy", "📋 复制这套库", r3), paste = btn(p + "-npc-paste", "📥 粘贴导入", r3), exp = btn(p + "-npc-export", "⬇ 导出全部库", r3);

    function other(suffix) { return q("#" + (panel ? "iped" : "ipe") + "-npc-" + suffix); }
    function done(msg, color) { ipeNpcRefreshUI(); if (msg) setStatus(msg, color || "#6ec577"); }
    slot.addEventListener("change", function(){ save("activeNpcLib", slot.value); ipeNpcRefreshUI(); });
    name.addEventListener("input", function(){ ipeNpcSetField("name", name.value); var o = other("name"); if (o && o !== name) o.value = name.value; });
    name.addEventListener("change", function(){ ipeNpcSetField("name", name.value); ipeSaveNow(); done(); });
    ta.addEventListener("input", function(){ ipeNpcSetField("value", ta.value); var o = other("text"); if (o && o !== ta) o.value = ta.value; });
    ta.addEventListener("change", function(){ ipeNpcSetField("value", ta.value); ipeSaveNow(); done(); });
    add.addEventListener("click", function(){
        ipeNpcAdd(); ipeSaveNow();
        var it = ipeNpcActiveItem();
        done("👥 新建了「" + it.name + "」，已经勾上在用。把人物一段一段写进去，或者点「把上面那套锚点里的人物抄进来」");
    });
    del.addEventListener("click", function(){
        var it = ipeNpcActiveItem(); if (!it) return;
        var n = ipeCastParse(it.value).length, okc = true;
        if (String(it.value || "").trim()) {
            try { var rw = ipeRootWindow(); if (rw && typeof rw.confirm === "function") okc = rw.confirm("删掉 NPC 库「" + it.name + "」？\n里面有 " + (n ? n + " 个人物" : String(it.value).trim().length + " 个字") + "，删了找不回来。"); } catch(e) {}
        }
        if (!okc) return;
        ipeNpcDelete();
        done("👥 已删除 NPC 库「" + it.name + "」");
    });
    use.addEventListener("change", function(){
        var it = ipeNpcActiveItem(); if (!it) { use.checked = false; return; }
        ipeNpcTick(it.id, !!use.checked, false);
        var where = ipeNpcOwn() ? "「" + (ipeAnchorCardLabel() || "这张卡") + "」" : "所有没单独设过的卡";
        done(use.checked ? "👥 「" + it.name + "」在用了：" + where + "提取时都认里面的人" : "👥 「" + it.name + "」不用了：" + where + "提取时不带它");
    });
    card.addEventListener("change", function(){
        var conf = ipeNpcConf(); conf.card = !!card.checked; ipeNpcSave(conf);
        done(card.checked ? "👥 重名时用这张卡锚点里的写法" : "👥 重名时用库里的写法");
    });
    own.addEventListener("change", function(){
        var label = ipeAnchorCardLabel() || "这张卡";
        if (!ipeNpcSetOwn(!!own.checked)) { own.checked = false; done("先打开一张角色卡的聊天", "#d4726a"); return; }
        done(own.checked ? "👥 「" + label + "」有自己那份了：先照通用那份抄了一份，以后在这张卡上勾的只管这张卡"
                         : "👥 「" + label + "」不单独设了：回去用通用那份");
    });
    grab.addEventListener("click", function(){
        var it = ipeNpcActiveItem(), an = ipeGetActiveAnchorItem(), r = ipeNpcGrab();
        if (!r) { done("先新增一套库", "#d4726a"); return; }
        if (!r.total) { done("锚点「" + ((an && an.name) || "") + "」里没认出人物段（要有【名字】和 外貌: 两行）。先点「🔍 自动提取人物外貌」，或者照这个写法手写", "#c9a227"); return; }
        done(r.added.length
            ? "👥 抄进「" + it.name + "」" + r.added.length + " 人：" + r.added.join("、") + (r.skipped.length ? "；" + r.skipped.join("、") + " 库里已有，没动" : "") + "。不想通用的（比如这张卡的主角）在框里删掉那一段就行"
            : "👥 这套锚点里的 " + r.total + " 个人库里都有了，没动", r.added.length ? "#6ec577" : "#c9a227");
    });
    copy.addEventListener("click", function(){
        if (!ipeNpcActiveItem()) { done("先新增一套库", "#d4726a"); return; }
        ipePackCopy("npc", copy);
    });
    paste.addEventListener("click", function(){ ipePackPasteOpen(); });
    exp.addEventListener("click", function(){
        if (!ipeNpcLibs().length) { done("还没有库可以导出", "#d4726a"); return; }
        ipeImgPackExport("npc");
    });
    return f.fold;
}
function ipeNpcRefreshUI() {
    var has = false; ["ipe", "iped"].forEach(function(p){ if (q("#" + p + "-npc")) has = true; });
    if (!has) return;
    var libs = ipeNpcLibs(), it = ipeNpcActiveItem(), conf = ipeNpcConf(), u = ipeNpcInUse();
    var k = ipeNpcCardKey(), own = ipeNpcOwn(), label = ipeAnchorCardLabel() || "这张卡";
    var people = 0; u.libs.forEach(function(l){ people += l.n; });
    var shown = libs.map(function(l){
        return { id: l.id, name: (conf.use.indexOf(l.id) >= 0 ? "✓ " : "　 ") + l.name + " · " + ipeCastParse(l.value).length + " 人" };
    });
    var lines = [];
    if (!libs.length) lines.push("还没有库。点「新增一套库」建第一套。");
    else {
        lines.push(u.libs.length ? (k ? "这张卡" : "现在") + "在用 " + u.libs.length + " 套：" + u.libs.map(function(l){ return "「" + l.name + "」" + l.n + " 人"; }).join("、") + "。"
                                 : "现在一套都没用：选一套，勾上「这套库在用」才算数。");
        if (u.clash.length) lines.push("重名 " + u.clash.length + " 个（" + u.clash.slice(0, 6).map(function(x){ return x.name; }).join("、") + (u.clash.length > 6 ? "…" : "") + "）：用" + (conf.card ? "这张卡锚点里的" : "库里的") + "。");
        if (it && String(it.value || "").trim() && !ipeCastParse(it.value).length) lines.push("⚠ 「" + it.name + "」里没认出人物段：要写成【名字】一行、外貌: … 一行，人物锁才能只贴入镜的人。");
        if (u.libs.length && !ipeCastLockOn()) lines.push("⚠ 人物锁关着：在用的库每楼整套发给副 AI，库大了费字。开着人物锁就只贴入镜的人。");
        if (!u.clash.length && u.libs.length) lines.push("跟这张卡锚点里重名的人，默认用库里的写法。");
        lines.push(!k ? "没有打开角色卡：勾哪几套、重名用谁的，改的是通用那份。" : (own ? "勾哪几套、重名用谁的：现在改的是「" + label + "」自己这份，别的卡不受影响。" : "勾哪几套、重名用谁的：现在改的是通用那份，没单独设过的卡都按它来。"));
    }
    var title = u.libs.length ? "👥 NPC 通用库 · 在用 " + u.libs.length + " 套 " + people + " 人" : "👥 NPC 通用库（写一次，所有卡都认）", info = lines.join("\n");
    ["ipe", "iped"].forEach(function(p){
        var box = q("#" + p + "-npc"); if (!box) return;
        var act = box.ownerDocument.activeElement;
        function el(s) { return box.querySelector("#" + p + "-npc-" + s); }
        ipeGachaPut(box.querySelector(":scope > summary"), title); ipeGachaPut(el("info"), info);
        if (act !== el("slot")) ipeFillSelect(p + "-npc-slot", shown, it ? it.id : "");
        var nm = el("name"), ta = el("text"), use = el("use"), card = el("card"), ow = el("own");
        if (nm !== act && nm.value !== (it ? it.name : "")) nm.value = it ? it.name : "";
        if (ta !== act && ta.value !== (it ? it.value : "")) ta.value = it ? it.value : "";
        use.checked = !!(it && conf.use.indexOf(it.id) >= 0);
        card.checked = conf.card; ow.checked = own; ow.disabled = !k;
        [nm, ta, use, el("delete"), el("grab"), el("copy")].forEach(function(x){ if (x) x.disabled = !it; });
        el("export").disabled = !libs.length;
    });
    try { ipeCastRefreshUI(); } catch(eC) {}   // 人物锁那行「已锁定几个人物」跟着变
}

/* ============================================================
   🎛 预设绑卡（2.52.0；2.53.0 改成整张单子都记）——第三页
   酒馆的「聊天补全预设」和里面每条提示词的开关是全局一份：换了卡不会跟着换。这一页让它们跟卡走：
     · 在卡上打开「预设和条目跟着这张卡」= 把现在用的预设、连同每一条现在开着还是关着，记到这张卡上。
       以后进这张卡（群聊 = 这个群），自动换成它的预设，整张开关单子照着摆回去
     · 2.53.0 起没有「点名」了：这套预设有几条就记几条。要改哪条，在「☑ 条目开关」弹层里勾（勾上 = 开着），
       或者直接在酒馆里拨，都自动记到这张卡上，不用另外点保存
     · 没绑的卡什么都不动（保持上一张卡留下的样子）
   认卡跟锚点锁一样用头像文件名。记在扩展设置里（presetBindJson），跟酒馆自己的设置同一次保存。
   条目按「预设名 → 条目 id → 1 / 0」记：main / nsfw 这些内置 id 每套预设都有，不分开会串。
   记的单子里没有的条目（预设后来加的 / 2.52 那两版只点了几条名的老数据）：不去动它，按它眼前的样子补记进去；
   预设里已经没有了的：从单子里清掉。
   怎么知道你改了：进卡（或上次记完）那一刻给酒馆的预设名 + 每条开关拍个照（ipeBindSeen），之后酒馆存设置、
   点了条目开关、换聊天时再对一遍，不一样的就是你改的。酒馆载入一整套预设（换预设 / 导入覆盖）不算改条目——
   载入完照这张卡在那套预设下记的单子摆回去（那套没记过，就照载入的样子记一份）；
   插件自己换预设、拨条目的那一下（ipeBindBusy）也不算。
   换预设走的是酒馆自己那个下拉（跟手动换一模一样）：没点「保存预设」的改动（条目里的字、参数）会被新载入的盖掉——
   条目开关不怕，插件记着，载入完照着摆回去。
   ============================================================ */
var IPE_BIND_DUMMY = "100001";      // 酒馆聊天补全的条目开关是全局一份，挂在这个假角色号下面（openai.js 的 promptOrder.dummyId）
var ipeBindCache = { raw: null, map: {} };
var ipeBindSeen = null;             // { card, preset, states: { 条目 id: 开没开 } }
var ipeBindBusy = 0;
var ipeBindLoading = 0;             // 酒馆正在载入一套预设（BEFORE → AFTER 之间）：记的是开始的时刻
var ipeBindEpoch = 0;
var ipeBindNote = { text: "", color: "" };
var ipeBindMod = null;
var ipeBindQueue = Promise.resolve();

function ipeBindHas(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function ipeBindMap() {
    var raw = String(cfg().presetBindJson || "");
    if (ipeBindCache.raw === raw) return ipeBindCache.map;
    var m = ipeSafeJsonParse(raw, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    Object.keys(m).forEach(function(k){
        var c = m[k];
        if (!c || typeof c !== "object") { delete m[k]; return; }
        c.on = c.on === true; c.preset = String(c.preset || ""); c.label = String(c.label || "");
        if (!c.entries || typeof c.entries !== "object" || Array.isArray(c.entries)) c.entries = {};
    });
    ipeBindCache = { raw: raw, map: m };
    return m;
}
function ipeBindSaveMap(map) {
    var raw = JSON.stringify(map || {});
    ipeBindCache = { raw: raw, map: map || {} };
    save("presetBindJson", raw);
}
/* 这张卡绑着（开关开着）的那份；没绑 / 停着 = null */
function ipeBindOnConf(key) { var c = key ? ipeBindMap()[key] : null; return (c && c.on) ? c : null; }

/* ---- 酒馆那头 ---- */
function ipeBindST() {
    try {
        var c = ctx();
        var pm = (typeof c.getPresetManager === "function") ? c.getPresetManager("openai") : null;
        var os = c.chatCompletionSettings || null;
        if (!pm || !os || typeof pm.getSelectedPresetName !== "function" || typeof pm.findPreset !== "function" || typeof pm.selectPreset !== "function") return null;
        return { c: c, pm: pm, os: os };
    } catch(e) { return null; }
}
function ipeBindOrder(os) {
    var po = os && os.prompt_order;
    if (!Array.isArray(po)) return null;
    for (var i = 0; i < po.length; i++) if (po[i] && String(po[i].character_id) === IPE_BIND_DUMMY && Array.isArray(po[i].order)) return po[i].order;
    return null;
}
/* 酒馆现在的样子：用的哪套预设、每条开没开 */
function ipeBindRead() {
    var st = ipeBindST();
    if (!st) return { ok: false, why: "这个酒馆版本没给扩展开「换预设」的口子，预设绑卡用不了。把酒馆更新到新一点的版本再试" };
    var api = ""; try { api = String(st.c.mainApi || ""); } catch(e) {}
    if (api && api !== "openai") return { ok: false, why: "现在连的不是「聊天补全」。预设绑卡只管聊天补全的预设，这会儿先歇着" };
    var order = ipeBindOrder(st.os);
    if (!order) return { ok: false, why: "没读到酒馆的提示词条目列表" };
    var names = {};
    (Array.isArray(st.os.prompts) ? st.os.prompts : []).forEach(function(p){ if (p && p.identifier != null) names[String(p.identifier)] = String(p.name || ""); });
    var list = [], states = {};
    order.forEach(function(o){
        if (!o || o.identifier == null) return;
        var id = String(o.identifier);
        if (ipeBindHas(states, id) || !ipeBindHas(names, id)) return;
        states[id] = !!o.enabled; list.push({ id: id, name: names[id] || id, on: !!o.enabled });
    });
    var preset = ""; try { preset = String(st.pm.getSelectedPresetName() || ""); } catch(e) {}
    return { ok: true, preset: preset, list: list, states: states };
}
function ipeBindSnap(card, st) { return { card: card, preset: st.preset, states: Object.assign({}, st.states) }; }
function ipeBindModule() {
    if (!ipeBindMod) ipeBindMod = (async function(){
        try { return await import("../../../openai.js"); } catch(e) {}
        try { return await import("/scripts/openai.js"); } catch(e2) {}
        return null;
    })();
    return ipeBindMod;
}
/* 拨完条目：让酒馆存设置，把它自己那张条目列表上对应的那几行改对（不改的话，列表上的开关图标还是旧的）。
   2.53.0 起不再叫酒馆整张重画（promptManager.render）：三百多条的预设，整张重画一次要卡住页面零点几秒到一两秒，
   弹层里连着勾几条就是连着卡几回。一行开没开，酒馆只体现在三处——这一行的「关着」样式、开关图标、字数那一格——直接改这三处。
   酒馆下次自己重画（发消息、收到回复、换预设）时是照数据画的，数据早就是对的。 */
function ipeBindPaintST(ids) {
    try {
        if (!ids || !ids.length) return 0;
        var list = ipeRootDocument().getElementById("completion_prompt_manager_list");
        var h = ipeBindST(), order = h ? ipeBindOrder(h.os) : null;
        if (!list || !order) return 0;
        var want = {}, n = 0;
        ids.forEach(function(id){ want[String(id)] = null; });
        order.forEach(function(o){
            if (!o || o.identifier == null) return;
            var id = String(o.identifier);
            if (ipeBindHas(want, id) && want[id] === null) want[id] = !!o.enabled;
        });
        var rows = list.querySelectorAll("li[data-pm-identifier]");
        for (var i = 0; i < rows.length; i++) {
            var li = rows[i], id = li.getAttribute("data-pm-identifier");
            if (!ipeBindHas(want, id) || want[id] === null) continue;
            var on = want[id];
            li.classList.toggle("completion_prompt_manager_prompt_disabled", !on);
            var t = li.querySelector(".prompt-manager-toggle-action");
            if (t) { t.classList.toggle("fa-toggle-on", on); t.classList.toggle("fa-toggle-off", !on); }
            var tk = li.querySelector(".prompt_manager_prompt_tokens");   // 字数：开关一变，原来那个数就不作数了，酒馆重新数之前显示「-」
            if (tk) { tk.setAttribute("data-pm-tokens", "-"); if (tk.lastChild && tk.lastChild.nodeType === 3) tk.lastChild.nodeValue = "-"; }
            n++;
        }
        return n;
    } catch(e) { return 0; }
}
function ipeBindCommit(ids) {
    try { var c = ctx(); if (typeof c.saveSettingsDebounced === "function") c.saveSettingsDebounced(); } catch(e) {}
    ipeBindPaintST(ids);
    try {
        ipeBindModule().then(function(m){   // 酒馆记着每条的字数：拨过的那几条清掉，等它下次自己重新数
            var pm = m && m.promptManager; if (!pm) return;
            try { var counts = pm.tokenHandler && pm.tokenHandler.getCounts(); if (counts) ids.forEach(function(id){ counts[id] = null; }); } catch(e) {}
        }, function(){});
    } catch(e) {}
}
/* 记的一条：现在是 1 / 0；2.52 那两版记成 { e, n } 的也认 */
function ipeBindE(v) { return (v && typeof v === "object") ? !!v.e : !!v; }
/* 把酒馆眼前这套预设的整张开关单子记到这张卡上（预设里没有了的条目顺手清掉）。返回：记的东西变没变 */
function ipeBindAdopt(conf, st) {
    var old = conf.entries[st.preset], next = {}, same = !!old, n = 0;
    st.list.forEach(function(it){
        next[it.id] = it.on ? 1 : 0; n++;
        if (same && !(ipeBindHas(old, it.id) && old[it.id] === next[it.id])) same = false;
    });
    if (same && Object.keys(old).length !== n) same = false;
    if (same) return false;
    conf.entries[st.preset] = next;
    return true;
}
/* 把这张卡在这套预设下记的开关照着摆回去。changed = 真拨了的。单子里没有的条目不碰（随后由 ipeBindAdopt 按眼前的样子补记） */
function ipeBindApplyEntries(conf, preset) {
    var out = { changed: [] };
    var want = conf && conf.entries && conf.entries[preset];
    if (!want) return out;
    var st = ipeBindST(), order = st ? ipeBindOrder(st.os) : null;
    if (!order) return out;
    var seen = {};
    order.forEach(function(o){
        if (!o || o.identifier == null) return;
        var id = String(o.identifier);
        if (ipeBindHas(seen, id) || !ipeBindHas(want, id)) return;
        seen[id] = true;
        var e = ipeBindE(want[id]);
        if (!!o.enabled !== e) { o.enabled = e; out.changed.push(id); }
    });
    if (out.changed.length) ipeBindCommit(out.changed);
    return out;
}

function ipeBindSay(text, color) {
    ipeBindNote = { text: String(text || ""), color: color || "" };
    ["#ipe-bind-status", "#iped-bind-status"].forEach(function(id){ var e = q(id); if (e) ipeStatusPaint(e, ipeBindNote.text, ipeBindNote.color); });
    if (text) ipeLog("预设", text);
}

/* ---- 对一遍：跟拍的那张照不一样的，就是你改的 ---- */
function ipeBindScan(fromChat) {
    if (ipeBindBusy || !ipeBindSeen) return false;
    if (ipeBindLoading && Date.now() - ipeBindLoading < 15000) return false;
    var seen = ipeBindSeen, map = ipeBindMap(), conf = map[seen.card];
    if (!conf || !conf.on) { ipeBindSeen = null; return false; }
    /* 酒馆每存一次设置都会来对一遍，绝大多数时候什么都没变：先只比开关，一样就走，不去翻条目名字 */
    var h = ipeBindST(), order = h ? ipeBindOrder(h.os) : null, same = !!order;
    if (same) { try { same = String(h.pm.getSelectedPresetName() || "") === seen.preset; } catch(eN) { same = false; } }
    for (var i = 0; same && i < order.length; i++) {
        var o = order[i];
        if (o && o.identifier != null && !(ipeBindHas(seen.states, o.identifier) && seen.states[o.identifier] === !!o.enabled)) same = false;
    }
    if (same) return false;
    var st = ipeBindRead();
    if (!st.ok) return false;
    if (st.preset !== seen.preset) return fromChat ? false : ipeBindAfterPreset(st);   // 换聊天那一下看到预设变了：可能是酒馆自己按卡名换的，不算到上一张卡头上
    var got = [];
    st.list.forEach(function(it){ if (ipeBindHas(seen.states, it.id) && seen.states[it.id] !== it.on) got.push(it); });
    var dirty = ipeBindAdopt(conf, st);   // 整张单子照眼前的样子记：你拨的那几条，连同预设里新添的条目
    ipeBindSeen = ipeBindSnap(seen.card, st);
    if (dirty) ipeBindSaveMap(map);
    if (!got.length) { if (dirty) ipeBindRefreshUI(); return false; }
    ipeBindSay("记到「" + (conf.label || "这张卡") + "」上了：" + got.slice(0, 3).map(function(it){ return it.name + (it.on ? " 开" : " 关"); }).join("、") + (got.length > 3 ? " 等 " + got.length + " 条" : ""), "#6ec577");
    ipeBindRefreshUI();
    return true;
}
/* 酒馆刚载入了一套预设（你在酒馆里换的 / 同名导入覆盖的）：预设名记到这张卡上；这张卡在这套预设下记过单子就照着摆回去，没记过就照载入的样子记一份 */
function ipeBindAfterPreset(st) {
    var seen = ipeBindSeen; if (!seen) return false;
    var map = ipeBindMap(), conf = map[seen.card];
    if (!conf || !conf.on) { ipeBindSeen = null; return false; }
    var was = conf.preset;
    conf.preset = st.preset;
    var r = ipeBindApplyEntries(conf, st.preset);
    var now = ipeBindRead(); if (!now.ok) now = st;
    var dirty = ipeBindAdopt(conf, now);
    if (was !== st.preset || dirty) ipeBindSaveMap(map);
    ipeBindSeen = ipeBindSnap(seen.card, now);
    var back = r.changed.length ? r.changed.length + " 条开关照这张卡记的摆回去了" : "";
    if (was !== st.preset) ipeBindSay("「" + (conf.label || "这张卡") + "」的预设记成「" + st.preset + "」了" + (back ? "，这套预设下 " + back : ""), "#6ec577");
    else if (back) ipeBindSay("预设「" + st.preset + "」重新载入了，" + back, "#6ec577");
    ipeBindRefreshUI();
    return true;
}
function ipeBindOnPresetLoaded() {
    ipeBindLoading = 0;
    if (ipeBindBusy) return;
    if (!ipeBindSeen) { ipeBindRefreshUI(); return; }
    var st = ipeBindRead();
    if (st.ok) ipeBindAfterPreset(st);
}
/* 酒馆里给预设改了名：所有卡记的名字跟着改 */
function ipeBindRenamed(ev) {
    if (!ev || (ev.apiId && ev.apiId !== "openai")) return;
    var a = String(ev.oldName || ""), b = String(ev.newName || "");
    if (!a || !b || a === b) return;
    var map = ipeBindMap(), hit = 0;
    Object.keys(map).forEach(function(k){
        var c = map[k];
        if (c.preset === a) { c.preset = b; hit++; }
        if (c.entries[a]) { if (!c.entries[b]) c.entries[b] = c.entries[a]; delete c.entries[a]; hit++; }
    });
    if (ipeBindSeen && ipeBindSeen.preset === a) ipeBindSeen.preset = b;
    if (!hit) return;
    ipeBindSaveMap(map);
    ipeBindSay("预设「" + a + "」改名成「" + b + "」了，绑着它的卡跟着改好了", "#6ec577");
    ipeBindRefreshUI();
}

/* ---- 进卡：绑了的卡，换成它的预设、把整张开关单子摆回去 ---- */
function ipeBindOnChat(quiet) {
    try { ipeBindScan(true); } catch(e) {}      // 上一张卡上还没来得及记的开关，先记到上一张卡
    var my = ++ipeBindEpoch;
    ipeBindSeen = null;
    /* 排队一个一个来：上一次换预设还没落地就连着换卡，后一次要等前一次的预设载入完再看（不然会照着旧的条目表拨，白拨） */
    var run = function(){ return my === ipeBindEpoch ? ipeBindEnter(my, quiet) : { bound: false, stale: true }; };
    var p = ipeBindQueue.then(run, run);
    ipeBindQueue = p.then(function(){}, function(){});
    return p;
}
async function ipeBindEnter(my, quiet) {
    var key = ipeAnchorCardKey();
    var out = { bound: false, switched: false, missing: false, changed: 0 };
    ipeBindSay("", "");
    var map = ipeBindMap(), conf = key ? map[key] : null;
    if (!conf || !conf.on) { ipeBindRefreshUI(); return out; }
    out.bound = true;
    var st = ipeBindRead();
    if (!st.ok) { ipeBindSay(st.why, "#d4a55a"); ipeBindRefreshUI(); return out; }
    var label = ipeAnchorCardLabel() || conf.label || "这张卡";
    if (conf.preset && conf.preset !== st.preset) {
        ipeBindBusy++;
        try {
            var h = ipeBindST(), v = h ? h.pm.findPreset(conf.preset) : undefined;
            if (v === undefined || v === null) out.missing = true;
            else { await h.pm.selectPreset(v); out.switched = true; }
        } catch(e) { out.error = String((e && e.message) || e); }
        finally { ipeBindBusy--; }
        if (my !== ipeBindEpoch) return out;    // 这期间又换了卡：后来那次说了算
        st = ipeBindRead();
        if (!st.ok) { ipeBindSay(st.why, "#d4a55a"); ipeBindRefreshUI(); return out; }
        if (out.switched && st.preset !== conf.preset) { out.switched = false; out.error = out.error || "酒馆没换过去"; }
    }
    var dirty = false;
    if (!out.missing && !out.error) {
        var r = ipeBindApplyEntries(conf, st.preset);
        out.changed = r.changed.length;
        if (r.changed.length) { var st2 = ipeBindRead(); if (st2.ok) st = st2; }
        if (ipeBindAdopt(conf, st)) dirty = true;   // 单子里没有的条目（预设新添的 / 老版本只点了几条名的）：按眼前的样子补记
    }
    if (label && conf.label !== label) { conf.label = label; dirty = true; }
    if (dirty) ipeBindSaveMap(map);
    ipeBindSeen = ipeBindSnap(key, st);
    var msg = "", color = "#6ec577";
    if (out.missing) { msg = "「" + label + "」绑的预设「" + conf.preset + "」在酒馆里找不到了（改名或者删了），没换，现在还是「" + st.preset + "」。在酒馆里换一套，这张卡就记成新的"; color = "#d4726a"; }
    else if (out.error) { msg = "「" + label + "」的预设「" + conf.preset + "」没换成：" + out.error; color = "#d4726a"; }
    else if (out.switched || out.changed) msg = "🎛「" + label + "」：" + (out.switched ? "预设换成「" + st.preset + "」" : "预设「" + st.preset + "」") + (out.changed ? "，" + out.changed + " 条开关照这张卡记的摆回去了" : "");
    else msg = "「" + label + "」绑着预设「" + st.preset + "」，现在就是这样，没什么要动的";
    ipeBindSay(msg, color);
    ipeBindRefreshUI();
    if (!quiet && (out.missing || out.error || out.switched || out.changed)) {
        try { ipeNotice({ kind: (out.missing || out.error) ? "error" : "ok", title: "小海螺 · 预设跟卡", body: msg, timeout: 4500 }); } catch(eN) {}
    }
    return out;
}

/* ---- 页面上的几个动作 ---- */
function ipeBindSetOn(on) {
    var key = ipeAnchorCardKey();
    if (!key) return { ok: false, why: "先进一张角色卡（或者群聊），再回这页打开" };
    var map = ipeBindMap(), conf = map[key];
    if (!on) {
        if (conf) { conf.on = false; ipeBindSaveMap(map); }
        ipeBindSeen = null;
        return { ok: true, on: false };
    }
    var st = ipeBindRead();
    if (!st.ok) return { ok: false, why: st.why };
    if (!conf) conf = map[key] = { on: true, label: "", preset: "", entries: {} };
    conf.on = true; conf.label = ipeAnchorCardLabel() || conf.label || ""; conf.preset = st.preset;
    ipeBindAdopt(conf, st);   // 打开开关 = 照现在的样子记（整张单子），不去动酒馆
    ipeBindSaveMap(map);
    ipeBindSeen = ipeBindSnap(key, st);
    return { ok: true, on: true, preset: st.preset, n: st.list.length };
}
/* 「☑ 条目开关」弹层里勾 / 取消一条：真去拨酒馆的，同时记到这张卡上 */
function ipeBindSetEntry(id, on) {
    var key = ipeAnchorCardKey(), map = ipeBindMap(), conf = key ? map[key] : null;
    if (!conf || !conf.on) return false;
    var st = ipeBindRead(), h = ipeBindST(), order = h ? ipeBindOrder(h.os) : null;
    if (!st.ok || !order || !ipeBindHas(st.states, id)) return false;
    var o = null;
    order.forEach(function(x){ if (!o && x && String(x.identifier) === id) o = x; });
    if (!o) return false;
    var changed = !!o.enabled !== !!on;
    o.enabled = !!on;
    st.states[id] = !!on;
    st.list.forEach(function(it){ if (it.id === id) it.on = !!on; });
    if (ipeBindAdopt(conf, st)) ipeBindSaveMap(map);
    if (changed) ipeBindCommit([id]);
    ipeBindSeen = ipeBindSnap(key, st);
    return true;
}
function ipeBindForget(key) {
    var map = ipeBindMap();
    if (!map[key]) return false;
    delete map[key];
    ipeBindSaveMap(map);
    if (ipeBindSeen && ipeBindSeen.card === key) ipeBindSeen = null;
    return true;
}
/* 这张卡在某套预设下记了几条、其中几条开着 */
function ipeBindStat(conf, preset) {
    var ent = (conf && conf.entries && conf.entries[preset]) || {}, n = 0, on = 0;
    Object.keys(ent).forEach(function(id){ n++; if (ipeBindE(ent[id])) on++; });
    return { n: n, on: on };
}
function ipeBindDiag() {
    var map = ipeBindMap(), keys = Object.keys(map), on = keys.filter(function(k){ return map[k].on; }).length;
    var key = ipeAnchorCardKey(), conf = key ? map[key] : null, st = ipeBindRead();
    return "绑了 " + on + " 张卡" + (keys.length > on ? "（另有 " + (keys.length - on) + " 张停着）" : "")
        + "｜这张卡：" + (!key ? "没打开角色卡" : !conf ? "没绑" : (conf.on ? "绑着" : "停着") + "「" + conf.preset + "」，记着 " + ipeBindStat(conf, conf.preset).n + " 条的开关（开 " + ipeBindStat(conf, conf.preset).on + "）")
        + "｜酒馆现在：" + (st.ok ? "「" + st.preset + "」" + st.list.length + " 条" : st.why);
}

/* ---- 「这张卡」总览里的那行「预设」（2.54.0）：第三页那颗开关的另一个入口 ---- */
/* 总览刷新很勤：这儿只问酒馆现在用的是哪套预设，不去翻条目 */
function ipeBindOvState() {
    var key = ipeAnchorCardKey(), h = ipeBindST();
    if (!h) return { ok: false, key: key, short: "这个酒馆版本用不了", why: "这个酒馆版本没给扩展开「换预设」的口子，预设锁用不了。把酒馆更新到新一点的版本再试" };
    var api = ""; try { api = String(h.c.mainApi || ""); } catch(e) {}
    if (api && api !== "openai") return { ok: false, key: key, short: "现在连的不是聊天补全", why: "现在连的不是「聊天补全」。预设锁只管聊天补全的预设" };
    var preset = ""; try { preset = String(h.pm.getSelectedPresetName() || ""); } catch(e2) {}
    var conf = ipeBindOnConf(key);
    return { ok: true, key: key, preset: preset, locked: !!conf, temp: !!(conf && conf.preset !== preset), lockedName: conf ? conf.preset : "" };
}
function ipeBindOvRefresh() {
    var root = q("#ipe-card-ov"), row = root ? ipeCardOvRow(root, "preset") : null;
    if (!row) return;
    function put(el, t) { if (el && el.__ipeTxt !== t) { if (el.textContent !== t) el.textContent = t; el.__ipeTxt = t; } }
    var s = ipeBindOvState(), b = row.__ipe.lock;
    put(row.__ipe.v, s.ok ? (s.preset || "（没名字的预设）") : s.short);
    put(row.__ipe.tip, !s.ok || !s.locked ? ""
        : s.temp ? "这张卡锁的是「" + s.lockedName + "」，酒馆里找不到它了（改名或者删了）"
        : "进这张卡自动换成它，条目开关一起摆回去");
    if (b) {
        put(b, !s.ok ? "🔓 没锁" : s.temp ? "🔒 改锁" : (s.locked ? "🔒 已锁" : "🔓 没锁"));
        b.classList.toggle("ipe-card-locked", !!(s.ok && s.locked && !s.temp));
        b.disabled = !s.key || !s.ok;
        b.title = !s.key ? "先打开一张角色卡的聊天" : !s.ok ? s.why : (s.temp ? "锁成酒馆现在用的这套" : (s.locked ? "点一下解锁" : "点一下：酒馆现在这套预设、连同每条的开关，锁到这张卡"));
    }
}
/* 点那行的小锁：跟第三页那颗开关是同一回事 */
function ipeBindOvToggle() {
    var s = ipeBindOvState(), label = ipeAnchorCardLabel() || "这张卡", msg, color = "#6ec577";
    if (!s.key) { msg = "先打开一张角色卡的聊天，再锁"; color = "#d4726a"; }
    else {
        var r = ipeBindSetOn(!(s.locked && !s.temp));
        if (!r.ok) { msg = r.why; color = "#d4a55a"; }
        else if (r.on) msg = "🔒 「" + label + "」的预设锁上了：以后进这张卡自动换成「" + r.preset + "」，" + r.n + " 条条目的开关照现在这样摆回去。要改哪条，去「预设」页点「☑ 条目开关」";
        else msg = "🔓 「" + label + "」的预设解锁了：这张卡不再跟。再锁时，按那时候酒馆的样子重新记";
    }
    ipeBindSay(msg, color);
    try { (cfg().activeTab === "ledger" ? ipeLedgerStatus : setStatus)(msg, color); } catch(e) {}
    ipeBindRefreshUI();
    return true;
}

/* ---- 页面 ---- */
var IPE_BIND_HINT = "酒馆的预设和里面每条的开关本来是全局一份，换卡不会跟着换。在这儿绑上，就跟着卡走：\n"
    + "· 打开开关 = 把现在用的预设、连同每一条现在开着还是关着，记到这张卡上。以后进这张卡，自动换成它的预设，开关照着摆回去\n"
    + "· 要改哪条：点「☑ 条目开关」，弹层里勾上 = 开着，酒馆里真的跟着开关，这张卡也跟着记。直接在酒馆里拨也一样，自动记\n"
    + "· 整张单子都记，没有「只管几条」这回事。条目分预设记：这张卡在「甲」下的单子，换成「乙」不会串\n"
    + "· 没绑的卡什么都不动，保持上一张卡留下的样子\n"
    + "换预设跟你自己在酒馆下拉里换是一回事：预设里改过没点「保存」的字和参数会被盖掉（条目开关不怕，这儿记着）。\n\n"
    + "📚 全局世界书也一样是全局一份（世界书页最上面那个多选）。比如古代卡用不着「手机」那本：\n"
    + "· 进那张卡，打开「全局世界书跟着这张卡」= 把每一本现在开着还是关着记到这张卡上\n"
    + "· 点「☑ 世界书开关」，把不要的那本的勾去掉（勾上 = 开着）。直接在酒馆的世界书页里选也一样，自动记\n"
    + "· 以后进这张卡照这张单子摆；离开它去没锁的卡，自动换回平时的样子——别的卡不用挨个锁\n"
    + "· 「平时的样子」= 从没锁的地方走进锁着的卡那一刻酒馆里开着哪几本。想改平时用哪几本，在没锁的卡里照常在酒馆里选就行\n"
    + "· 只管全局那几本。角色卡自带的、聊天绑的、人设绑的世界书不归这儿管";
function ipeBindBuild(d, p, panel, host) {
    host.classList.add("ipe-ledger-desk", "ipe-bind-desk");
    function hint(parent, id, text) {
        var h = d.createElement("div"); if (id) h.id = id;
        if (panel) h.className = "ipe-hint"; else h.style.cssText = "color:#888;font-size:12px;margin:4px 0";
        h.style.whiteSpace = "pre-line"; h.style.overflowWrap = "anywhere"; h.textContent = text || ""; parent.appendChild(h); return h;
    }
    function btn(id, text, row) {
        var x = d.createElement(panel ? "button" : "input"); x.id = id; x.type = "button";
        if (panel) { x.className = "ipe-btn"; x.textContent = text; } else { x.className = "menu_button"; x.value = text; }
        row.appendChild(x); return x;
    }
    function card(title, kind, folded) {
        var box = d.createElement(folded ? "details" : "section");
        box.className = "ipe-desk-card ipe-desk-" + kind + (folded ? " ipe-fold ipe-organized-card" : "");
        if (folded) box.dataset.ipeFold = p + "-bind-" + kind;
        var heading = d.createElement(folded ? "summary" : "h3"); heading.textContent = title; box.appendChild(heading);
        var content = d.createElement("div"); content.className = "ipe-desk-content" + (folded ? " ipe-fold-body" : ""); box.appendChild(content);
        host.appendChild(box);
        return content;
    }
    var c1 = card("这张卡", "request", false);
    hint(c1, p + "-bind-card", "");
    var sw = d.createElement("div"); sw.className = "ipe-switch-row ipe-switch-col"; c1.appendChild(sw);
    var item = d.createElement("div"), lab = d.createElement("label"), on = d.createElement("input");
    on.type = "checkbox"; on.id = p + "-bind-on";
    lab.appendChild(d.createTextNode("预设和条目跟着这张卡 ")); lab.appendChild(on); item.appendChild(lab); sw.appendChild(item);
    hint(c1, p + "-bind-preset", "");
    var r0 = ipeUiActions(d, panel); r0.id = p + "-bind-adopt-row"; r0.style.display = "none"; c1.appendChild(r0);
    var adopt = btn(p + "-bind-adopt", "记成现在这套", r0);
    hint(c1, p + "-bind-sum", "");
    var r1 = ipeUiActions(d, panel); c1.appendChild(r1);
    var pick = btn(p + "-bind-pick", "☑ 条目开关", r1);
    var status = d.createElement("div"); status.id = p + "-bind-status";
    if (panel) status.className = "ipe-preview-status"; else status.style.cssText = "color:#888;font-size:12px;margin:6px 0";
    status.style.overflowWrap = "anywhere"; c1.appendChild(status);
    /* 2.56.0 📚 全局世界书：单独一张卡，自己的开关、小结、弹层、状态行 */
    var cw = card("📚 全局世界书", "record", false);
    var sw2 = d.createElement("div"); sw2.className = "ipe-switch-row ipe-switch-col"; cw.appendChild(sw2);
    var item2 = d.createElement("div"), lab2 = d.createElement("label"), wbOn = d.createElement("input");
    wbOn.type = "checkbox"; wbOn.id = p + "-wb-on";
    lab2.appendChild(d.createTextNode("全局世界书跟着这张卡 ")); lab2.appendChild(wbOn); item2.appendChild(lab2); sw2.appendChild(item2);
    hint(cw, p + "-wb-sum", "");
    var rw = ipeUiActions(d, panel); cw.appendChild(rw);
    var wbPick = btn(p + "-wb-pick", "☑ 世界书开关", rw);
    var wbStatus = d.createElement("div"); wbStatus.id = p + "-wb-status";
    if (panel) wbStatus.className = "ipe-preview-status"; else wbStatus.style.cssText = "color:#888;font-size:12px;margin:6px 0";
    wbStatus.style.overflowWrap = "anywhere"; cw.appendChild(wbStatus);
    var c2 = card("🗂 绑过的卡", "tools", true);
    var all = d.createElement("div"); all.id = p + "-bind-all"; c2.appendChild(all);
    var c3 = card("❓ 这页是干什么的", "display", true);
    hint(c3, "", IPE_BIND_HINT);

    on.addEventListener("change", function(){
        var r = ipeBindSetOn(!!on.checked);
        if (!r.ok) { on.checked = false; ipeBindSay(r.why, "#d4a55a"); ipeBindRefreshUI(); return; }
        ipeBindSay(r.on ? "绑上了：以后进「" + (ipeAnchorCardLabel() || "这张卡") + "」，预设自动换成「" + r.preset + "」，" + r.n + " 条条目的开关照现在这样摆回去。要改哪条，点「☑ 条目开关」"
                        : "停了：这张卡不再跟。再打开时，按那时候酒馆的样子重新记", "#6ec577");
        ipeBindRefreshUI();
    });
    adopt.addEventListener("click", function(){
        var r = ipeBindSetOn(true);
        ipeBindSay(r.ok ? "这张卡的预设记成「" + r.preset + "」了，" + r.n + " 条条目的开关照现在这样记" : r.why, r.ok ? "#6ec577" : "#d4a55a");
        ipeBindRefreshUI();
    });
    pick.addEventListener("click", function(){ ipeBindPickerOpen(); });
    wbOn.addEventListener("change", function(){
        var r = ipeWbSetOn(!!wbOn.checked);
        if (!r.ok) wbOn.checked = false;
        ipeWbSay(ipeWbToggleMsg(r), r.ok ? "#6ec577" : "#d4a55a");
        ipeBindRefreshUI();
    });
    wbPick.addEventListener("click", function(){ ipeWbPickerOpen(); });
    all.addEventListener("click", function(ev){
        var t = ev.target; if (!t || !t.closest) return;
        var x = t.closest(".ipe-bind-forget"); if (!x) return;
        try { ev.preventDefault(); } catch(e) {}
        var fk = x.getAttribute("data-key"), f1 = ipeBindForget(fk), f2 = ipeWbForget(fk);
        if (f1 || f2) ipeBindSay("解绑了「" + (x.getAttribute("data-name") || "") + "」：它记的" + [f1 ? "预设和条目" : "", f2 ? "世界书开关" : ""].filter(Boolean).join("、") + "都删了", "#6ec577");
        ipeBindRefreshUI();
    });
}
function ipeBindArrange() {
    var d = ipeRootDocument();
    ["ipe", "iped"].forEach(function(p){
        var panel = p === "ipe";
        var host = panel ? q("#ipe-section-bind .ipe-section-body") : q('#ipe-drawer [data-ipe-tab="bind"]');
        if (!host || host.dataset.ipeBind) return;
        host.dataset.ipeBind = "1";
        ipeBindBuild(d, p, panel, host);
    });
    ipeBindRefreshUI();
}
/* 2.52.1 「开着 / 关着」的小灯：一个小框，里面一颗点 + 一个字。开 = 绿框、实心绿点；关 = 灰框、空心圈。
   颜色 + 形状 + 字，几十条排下来扫一眼就分得出。2.53.0 起它跟左边的勾是一回事（勾上 = 开着），勾一下它当场跟着变。
   样式全内联，不靠样式表（酒馆有时拿着旧的）。 */
function ipeBindLamp(d, on) {
    var c = on ? "#3fa457" : "rgba(128,128,128,.9)";
    var s = d.createElement("span"); s.className = "ipe-bind-lamp"; s.setAttribute("data-on", on ? "1" : "0");
    s.setAttribute("role", "img"); s.setAttribute("aria-label", on ? "现在开着" : "现在关着"); s.title = on ? "现在开着" : "现在关着";
    s.style.cssText = "flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px 0 7px;box-sizing:border-box;border-radius:999px;white-space:nowrap;"
        + "font-size:12px;line-height:1;font-weight:600;text-shadow:none;color:" + c + ";border:1.5px solid " + (on ? "#3fa457" : "rgba(128,128,128,.5)") + ";background:" + (on ? "rgba(63,164,87,.16)" : "transparent");
    var dot = d.createElement("span");
    dot.style.cssText = "display:block;flex:0 0 auto;width:9px;height:9px;box-sizing:border-box;border-radius:50%;" + (on ? "background:#3fa457" : "border:1.5px solid rgba(128,128,128,.8)");
    var tx = d.createElement("span"); tx.textContent = on ? "开" : "关";
    s.appendChild(dot); s.appendChild(tx);
    return s;
}
function ipeBindRowBtn(d, panel, cls, text) {
    var x = d.createElement(panel ? "button" : "input"); x.type = "button";
    if (panel) { x.className = "ipe-btn " + cls; x.textContent = text; } else { x.className = "menu_button " + cls; x.value = text; }
    x.style.cssText = "flex:0 0 auto;margin:0;width:auto;min-width:0;padding:4px 10px;white-space:nowrap";
    return x;
}
function ipeBindRefreshUI() {
    try { ipeBindOvRefresh(); } catch(eOv) {}   // 2.54.0 「这张卡」总览里那行「预设」跟着变
    try { ipeWbOvRefresh(); } catch(eOw) {}     // 2.56.0 那行「世界书」
    var has = false; ["ipe", "iped"].forEach(function(p){ if (q("#" + p + "-bind-on")) has = true; });
    if (!has) return;
    var d = ipeRootDocument(), key = ipeAnchorCardKey(), map = ipeBindMap(), conf = key ? map[key] : null, st = ipeBindRead();
    var label = ipeAnchorCardLabel() || (key ? "这张卡" : ""), on = !!(conf && conf.on);
    var mismatch = on && st.ok && conf.preset !== st.preset;
    var nOn = 0; if (st.ok) st.list.forEach(function(it){ if (it.on) nOn++; });
    var others = [];
    if (conf) Object.keys(conf.entries).forEach(function(pn){ if (!st.ok || pn !== st.preset) others.push("「" + pn + "」"); });
    try { ipeWbRefreshUI(key); } catch(eWb) {}   // 2.56.0 📚 全局世界书那张卡
    /* 绑过的卡：预设锁、世界书锁各记各的，一张卡占一行 */
    var wbCards = ipeWbData().cards, seenKey = {};
    var cards = Object.keys(map).map(function(k){ seenKey[k] = 1; return { key: k, c: map[k], w: wbCards[k] || null }; });
    Object.keys(wbCards).forEach(function(k){ if (!seenKey[k]) cards.push({ key: k, c: null, w: wbCards[k] }); });
    cards.forEach(function(x){ x.name = (x.c && x.c.label) || (x.w && x.w.label) || x.key; });
    cards.sort(function(a, b){ return String(a.name).localeCompare(String(b.name), "zh"); });
    var sig = JSON.stringify([key, cards.map(function(x){ return [x.key, x.name, x.c ? [x.c.on, x.c.preset, ipeBindStat(x.c, x.c.preset)] : 0, x.w ? [x.w.on, ipeWbStat(x.w)] : 0]; })]);
    ["ipe", "iped"].forEach(function(p){
        var panel = p === "ipe", el = function(s){ return q("#" + p + "-bind-" + s); };
        var sw = el("on"); if (!sw) return;
        el("card").textContent = key ? "现在这张卡：" + label : "还没进角色卡。进一张卡（或者群聊），再回这页打开开关";
        sw.checked = on; sw.disabled = !key;
        el("preset").textContent = !st.ok ? st.why
            : !key ? "酒馆现在用的预设：「" + st.preset + "」"
            : !on ? "酒馆现在用的预设：「" + st.preset + "」。打开上面的开关，就把它、连同每一条现在开着还是关着，记到这张卡上"
            : mismatch ? "这张卡记的预设「" + conf.preset + "」跟酒馆现在用的「" + st.preset + "」不一样（记的那套可能改名或者删了）。在酒馆里换一套，这儿自动记成新的；或者点下面这颗"
            : "这张卡的预设：「" + st.preset + "」。在酒馆里换一套，这儿自动跟着记"
              + (others.length ? "\n这张卡在别的预设下也记过一份：" + others.join("、") + "（换回那套预设时照那份摆）" : "");
        el("adopt-row").style.display = mismatch ? "" : "none";
        var ad = el("adopt"), adText = "记成现在这套「" + (st.ok ? st.preset : "") + "」";
        if (ad) { if (panel) ad.textContent = adText; else ad.value = adText; }
        var sum = el("sum");
        if (sum) sum.textContent = (!st.ok || !key) ? ""
            : !on ? "打开以后，点下面的「☑ 条目开关」勾这张卡要开哪些条目"
            : "这套预设 " + st.list.length + " 条：开着 " + nOn + " 条、关着 " + (st.list.length - nOn) + " 条。整张单子这张卡都记着，进卡时照着摆回去。\n要改哪条，点下面的「☑ 条目开关」（勾上 = 开着），或者直接在酒馆里拨，都自动记";
        el("pick").disabled = !(on && st.ok);
        var st0 = el("status"); if (st0 && st0.textContent !== ipeBindNote.text) ipeStatusPaint(st0, ipeBindNote.text, ipeBindNote.color);
        var all = el("all");
        if (all.__ipeSig === sig) return;
        all.__ipeSig = sig;
        all.textContent = "";
        if (!cards.length) {
            var em2 = d.createElement("div");
            if (panel) em2.className = "ipe-hint"; else em2.style.cssText = "color:#888;font-size:12px;margin:4px 0";
            em2.textContent = "还没有绑过的卡";
            all.appendChild(em2);
        }
        cards.forEach(function(x){
            var row = d.createElement("div"); row.className = "ipe-bind-cardrow";
            row.style.cssText = "display:flex;align-items:center;gap:8px;padding:7px 2px;border-bottom:1px solid rgba(128,128,128,.22);min-width:0";
            var tx = d.createElement("span"); tx.style.cssText = "flex:1 1 auto;min-width:0;overflow-wrap:anywhere;text-align:left;font-size:12.5px;line-height:1.5";
            var name = x.name, bits = [];
            if (x.c) { var n = ipeBindStat(x.c, x.c.preset); bits.push("预设「" + x.c.preset + "」" + (n.n ? " 开着 " + n.on + " / " + n.n + " 条" : "") + (x.c.on ? "" : "（停着）")); }
            if (x.w) { var nw = ipeWbStat(x.w); bits.push("世界书 开着 " + nw.on + " / " + nw.n + " 本" + (x.w.on ? "" : "（停着）")); }
            tx.textContent = (x.key === key ? "▸ " : "") + name + " · " + bits.join(" · ");
            var b = ipeBindRowBtn(d, panel, "ipe-bind-forget", "解绑");
            b.setAttribute("data-key", x.key); b.setAttribute("data-name", name);
            b.title = "把这张卡记的预设、条目开关、世界书开关都删掉";
            row.appendChild(tx); row.appendChild(b); all.appendChild(row);
        });
    });
}
/* 「☑ 条目开关」/「☑ 世界书开关」共用的弹层：一张单子列出来，勾上 = 开着。勾一下，o.set 真去拨、当场记；拨不成就把勾退回去。
   壳子借放大编辑框那个弹层（跟盲盒的挑选一样）。o = { zid, title, items: [{ id, name, on }], find, empty, tip, fail, set(id, want), done(改了几条, 开着几条, 共几条) } */
function ipeBindSheet(o) {
    var d = ipeRootDocument(), init = {}, cur = {};
    o.items.forEach(function(it){ init[it.id] = !!it.on; cur[it.id] = !!it.on; });
    var ta = d.createElement("textarea");
    ipeZoomOpen(ta);
    var ov = d.getElementById("ipe-zoom-overlay"); if (!ov) return false;
    ov.__ipeZid = o.zid;
    var big = ov.querySelector(".ipe-zoom-ta"), count = ov.querySelector(".ipe-zoom-count");
    var cp = ov.querySelector(".ipe-zoom-copy"), clr = ov.querySelector(".ipe-zoom-clear"), title = ov.querySelector(".ipe-zoom-title");
    if (cp) cp.style.display = "none"; if (clr) clr.style.display = "none";
    big.style.display = "none";
    if (title) title.textContent = o.title;
    var bar = d.createElement("div"); bar.className = "ipe-bind-bar";
    bar.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 12px 0;flex:0 0 auto";
    var find = d.createElement("input"); find.type = "search"; find.className = "ipe-bind-find"; find.placeholder = o.find;
    find.style.cssText = "flex:1 1 120px;min-width:0;font-size:16px;padding:6px 10px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font-family:inherit;box-sizing:border-box";   // 16px：iPhone 上点进去不会放大页面
    bar.appendChild(find);
    var tip = d.createElement("div"); tip.className = "ipe-bind-tip"; tip.style.cssText = "margin:8px 12px 0;font-size:12px;opacity:.7;flex:0 0 auto;line-height:1.5";
    tip.textContent = o.tip;
    var list = d.createElement("div"); list.className = "ipe-bind-picklist";
    list.style.cssText = "flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;margin:8px 12px 12px;font-size:14px;line-height:1.5";
    big.parentNode.insertBefore(bar, big); big.parentNode.insertBefore(tip, big); big.parentNode.insertBefore(list, big);
    var rows = [], by = {};
    o.items.forEach(function(it){
        var lab = d.createElement("label"); lab.className = "ipe-bind-item";
        lab.style.cssText = "display:flex;align-items:flex-start;gap:8px;padding:8px 2px;border-bottom:1px solid rgba(128,128,128,.22);cursor:pointer;margin:0";
        var c = d.createElement("input"); c.type = "checkbox"; c.setAttribute("data-id", it.id); c.checked = !!it.on;
        c.style.cssText = "flex:0 0 auto;width:20px;height:20px;margin:1px 0 0";
        var tx = d.createElement("span"); tx.style.cssText = "flex:1 1 auto;min-width:0;overflow-wrap:anywhere"; tx.textContent = it.name || it.id;
        var tag = ipeBindLamp(d, it.on);
        lab.appendChild(c); lab.appendChild(tx); lab.appendChild(tag); list.appendChild(lab);
        var row = { id: it.id, name: String(it.name || "").toLowerCase(), el: lab, lamp: tag };
        rows.push(row); by[it.id] = row;
    });
    if (!rows.length) { var em = d.createElement("div"); em.style.cssText = "opacity:.7;padding:12px 2px"; em.textContent = o.empty; list.appendChild(em); }
    function upd() {
        var n = 0; rows.forEach(function(r){ if (cur[r.id]) n++; });
        if (count) { count.style.display = ""; count.textContent = "开着 " + n + " / 共 " + rows.length; }
    }
    find.addEventListener("input", function(){
        var kw = String(find.value || "").trim().toLowerCase();
        rows.forEach(function(r){ r.el.style.display = (!kw || r.name.indexOf(kw) >= 0) ? "flex" : "none"; });
    });
    list.addEventListener("change", function(ev){
        var t = ev.target; if (!t || t.type !== "checkbox") return;
        var id = t.getAttribute("data-id"), want = !!t.checked, row = by[id];
        var okSet = false; try { okSet = !!row && !!o.set(id, want); } catch(eS) {}
        if (!okSet) {
            t.checked = !want;
            tip.textContent = o.fail; tip.style.opacity = "1"; tip.style.color = "#d4726a";
            return;
        }
        cur[id] = want;
        var lamp = ipeBindLamp(d, want);
        if (row.lamp.parentNode) row.lamp.parentNode.replaceChild(lamp, row.lamp);
        row.lamp = lamp;
        upd();
    });
    ta.addEventListener("change", function(){   // 关弹层时补发的那一下：勾的时候已经记了，这儿只报个数
        var n = 0, onN = 0;
        rows.forEach(function(r){ if (cur[r.id] !== init[r.id]) n++; if (cur[r.id]) onN++; });
        o.done(n, onN, rows.length);
    });
    upd();
    return true;
}
/* 「☑ 条目开关」：这套预设的全部条目列出来，勾上 = 开着。勾一下，酒馆里真的跟着拨，这张卡当场记下 */
function ipeBindPickerOpen() {
    var key = ipeAnchorCardKey(), conf = ipeBindOnConf(key), st = ipeBindRead();
    if (!conf || !st.ok) return false;
    var preset0 = st.preset;
    return ipeBindSheet({
        zid: "ipe-bind-pick", title: "🎛 条目开关 · 「" + st.preset + "」", items: st.list, find: "搜条目名", empty: "这套预设里没有条目。",
        tip: "勾上 = 开着。在这儿勾一下，酒馆里那条真的跟着开 / 关，这张卡当场记住；下次进这张卡，整张单子照这个样子摆回去。",
        fail: "这一下没拨成：卡或者预设已经换了。关掉这个弹层，重新点「☑ 条目开关」。",
        /* 弹层开着的时候卡或者预设被换掉了：这张单子已经不是眼前这套的，不能照着拨 */
        set: function(id, want){ var now = ipeBindRead(); return ipeAnchorCardKey() === key && now.ok && now.preset === preset0 && ipeBindSetEntry(id, want); },
        done: function(n, onN, total){
            if (n) ipeBindSay("「" + (ipeAnchorCardLabel() || conf.label || "这张卡") + "」在「" + preset0 + "」下改了 " + n + " 条：现在开着 " + onN + " 条、关着 " + (total - onN) + " 条，都记到这张卡上了", "#6ec577");
            ipeBindRefreshUI();
        }
    });
}
/* ============================================================
   📚 全局世界书锁（2.56.0）
   酒馆的「全局世界书」（世界书页最上面那个多选：哪几本对所有聊天都生效）是全局一份，换卡不跟着换。
   古代卡用不着「手机」那本，就得每次手动关、回现代卡再手动开。这儿让它跟卡走，做法跟上面的预设绑卡是一个路子：
   锁上 = 把每一本现在开着还是关着，整张单子记到这张卡上；进这张卡照着摆；在「☑ 世界书开关」弹层里勾（勾上 = 开着）
   或者直接在酒馆里选，都自动记到这张卡上。
   跟预设绑卡不一样的一处：离开锁着的卡、去一张没锁的卡（或者关掉聊天），自动换回「平时的样子」。
   预设是每张卡各用各的，没锁的卡留着上一套问题不大；世界书是「大部分卡用平时那几本，个别卡要例外」——
   例外的那张不把平时的样子还回去，就得把所有别的卡也挨个锁一遍。
   「平时的样子」（base）= 从没锁的地方走进锁着的卡那一刻，酒馆里开着哪些：那一刻拍下来存着；
   held = 眼下酒馆里摆的是哪张锁着的卡的单子（空 = 摆的就是平时的样子）。两样都存在设置里：
   Safari 切后台重载页面以后，酒馆里留着的还是那张锁着的卡的单子，得靠它们才换得回来。
   只管全局那个多选。角色卡自带的世界书、聊天绑的、人设绑的，都不归这儿管。
   拨世界书走的是酒馆自己那个下拉（改选中项 + 发一次 change）：跟你手动选是同一条路，酒馆自己存设置、自己通知别处。
   怎么知道你改了：进卡（或上次记完）那一刻拍个照（ipeWbSeen），之后酒馆说世界书设置变了、存设置、换聊天时再对一遍。
   记的单子里没有的书（后来导入的）：不去动它，按眼前的样子补记；酒馆里已经没有了的：从单子里清掉。
   世界书改名：酒馆不发改名的通知。对照时正好少了一本、多了一本、开没开还一样，就当是改名，所有卡记的名字跟着改。
   ============================================================ */
var ipeWbCache = { raw: null, data: null };
var ipeWbSeen = null;               // { card, states: { 书名: 开没开 } }；一张锁着的卡都没有时不拍
var ipeWbNote = { text: "", color: "" };
var ipeWbBusy = 0;                  // 插件自己正在拨（发 change 的那一下）：酒馆当场回一声「世界书设置变了」，这一声不算你改的

function ipeWbData() {
    var raw = String(cfg().wbLockJson || "");
    if (ipeWbCache.data && ipeWbCache.raw === raw) return ipeWbCache.data;
    var m = ipeSafeJsonParse(raw, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    if (!m.cards || typeof m.cards !== "object" || Array.isArray(m.cards)) m.cards = {};
    Object.keys(m.cards).forEach(function(k){
        var c = m.cards[k];
        if (!c || typeof c !== "object") { delete m.cards[k]; return; }
        c.on = c.on === true; c.label = String(c.label || "");
        if (!c.books || typeof c.books !== "object" || Array.isArray(c.books)) c.books = {};
    });
    m.held = String(m.held || "");
    if (!m.base || typeof m.base !== "object" || Array.isArray(m.base)) m.base = null;
    ipeWbCache = { raw: raw, data: m };
    return m;
}
function ipeWbSave(m) {
    var raw = JSON.stringify(m);
    ipeWbCache = { raw: raw, data: m };
    save("wbLockJson", raw);
}
/* 这张卡锁着的那份；没锁 / 停着 = null */
function ipeWbOnConf(key) { var c = key ? ipeWbData().cards[key] : null; return (c && c.on) ? c : null; }
function ipeWbAny(m) { if (m.held) return true; for (var k in m.cards) if (ipeBindHas(m.cards, k) && m.cards[k].on) return true; return false; }

/* ---- 酒馆那头：世界书页最上面那个多选 ---- */
function ipeWbSel() {
    try { var s = ipeRootDocument().getElementById("world_info"); return (s && s.tagName === "SELECT" && s.options) ? s : null; } catch(e) { return null; }
}
function ipeWbEach(s, fn) {
    var seen = {};
    for (var i = 0; i < s.options.length; i++) {
        var o = s.options[i], name = String(o.textContent || "");
        if (!name || o.value === "" || ipeBindHas(seen, name)) continue;
        seen[name] = 1; fn(o, name);
    }
}
function ipeWbRead() {
    var s = ipeWbSel();
    if (!s) return { ok: false, why: "没找到酒馆的「全局世界书」那个多选，世界书锁用不了。把酒馆更新到新一点的版本再试" };
    var list = [], states = {};
    ipeWbEach(s, function(o, name){ states[name] = !!o.selected; list.push({ id: name, name: name, on: !!o.selected }); });
    return { ok: true, list: list, states: states };
}
/* 照 want（书名 → 开没开）拨：只拨单子里有、酒馆里也有、而且不一样的。返回真拨了的那几本 */
function ipeWbWrite(want) {
    var s = ipeWbSel(), changed = [];
    if (!s || !want) return changed;
    ipeWbEach(s, function(o, name){
        if (!ipeBindHas(want, name)) return;
        var on = !!want[name];
        if (!!o.selected !== on) { o.selected = on; changed.push({ name: name, on: on }); }
    });
    if (changed.length) {
        var jq = null; try { jq = ipeRootWindow().jQuery || ipeRootWindow().$; } catch(e) {}
        var fired = false;
        ipeWbBusy++;
        try {
            try { if (typeof jq === "function") { jq(s).trigger("change"); fired = true; } } catch(e2) {}   // 酒馆是拿 jQuery 挂的，那个多选的美化壳（select2）也听这个
            if (!fired) { try { s.dispatchEvent(new Event("change", { bubbles: true })); } catch(e3) {} }
        } finally { ipeWbBusy--; }
    }
    return changed;
}
function ipeWbMap(states) { var m = {}; Object.keys(states).forEach(function(n){ m[n] = states[n] ? 1 : 0; }); return m; }
function ipeWbSnap(card, st) { return { card: card || "", states: Object.assign({}, st.states) }; }
/* 酒馆眼前的整张单子记到这张卡上（酒馆里没有了的书顺手清掉）。返回：记的东西变没变 */
function ipeWbAdopt(conf, st) {
    var old = conf.books || {}, next = ipeWbMap(st.states), a = Object.keys(old), b = Object.keys(next), same = a.length === b.length;
    for (var i = 0; same && i < b.length; i++) if (!(ipeBindHas(old, b[i]) && !!old[b[i]] === !!next[b[i]])) same = false;
    if (same) return false;
    conf.books = next;
    return true;
}
function ipeWbNames(list) {
    var on = [], off = [];
    list.forEach(function(x){ (x.on ? on : off).push(x.name); });
    function part(word, a) { return a.length ? word + " " + a.slice(0, 3).join("、") + (a.length > 3 ? " 等 " + a.length + " 本" : "") : ""; }
    return [part("开了", on), part("关了", off)].filter(Boolean).join("，");
}
function ipeWbSay(text, color) {
    ipeWbNote = { text: String(text || ""), color: color || "" };
    ["#ipe-wb-status", "#iped-wb-status"].forEach(function(id){ var e = q(id); if (e) ipeStatusPaint(e, ipeWbNote.text, ipeWbNote.color); });
    if (text) ipeLog("世界书", text);
}

/* ---- 对一遍：跟拍的那张照不一样的，就是你改的 ---- */
function ipeWbScan() {
    var seen = ipeWbSeen; if (!seen || ipeWbBusy) return false;   // 插件自己拨的那一下不算：拨完的人会重新拍照
    var s = ipeWbSel(); if (!s) return false;
    /* 酒馆每存一次设置都会来对一遍，绝大多数时候什么都没变：先只比开关，一样就走 */
    var same = true, n = 0;
    ipeWbEach(s, function(o, name){ n++; if (same && !(ipeBindHas(seen.states, name) && seen.states[name] === !!o.selected)) same = false; });
    if (same && n === Object.keys(seen.states).length) return false;
    var st = ipeWbRead(), m = ipeWbData(), dirty = false;
    if (!st.ok || (!st.list.length && n === 0 && Object.keys(seen.states).length > 1)) return false;   // 酒馆正在重排世界书列表、一本都读不到：不拿空单子去盖
    var gone = [], fresh = [];
    Object.keys(seen.states).forEach(function(nm){ if (!ipeBindHas(st.states, nm)) gone.push(nm); });
    st.list.forEach(function(it){ if (!ipeBindHas(seen.states, it.name)) fresh.push(it.name); });
    var renamed = 0;
    if (gone.length === 1 && fresh.length === 1 && seen.states[gone[0]] === st.states[fresh[0]]) {   // 少一本、多一本、开没开一样：改名了
        var a = gone[0], b = fresh[0];
        var mv = function(o){ if (o && ipeBindHas(o, a)) { if (!ipeBindHas(o, b)) o[b] = o[a]; delete o[a]; renamed++; } };
        Object.keys(m.cards).forEach(function(k){ mv(m.cards[k].books); });
        mv(m.base);
        if (renamed) dirty = true;
    }
    var conf = (seen.card && m.cards[seen.card] && m.cards[seen.card].on) ? m.cards[seen.card] : null;
    var got = [];
    st.list.forEach(function(it){ if (ipeBindHas(seen.states, it.name) && seen.states[it.name] !== it.on) got.push(it); });
    if (conf && ipeWbAdopt(conf, st)) dirty = true;
    ipeWbSeen = ipeWbSnap(seen.card, st);
    if (dirty) ipeWbSave(m);
    if (conf && got.length) ipeWbSay("记到「" + (conf.label || "这张卡") + "」上了：世界书" + ipeWbNames(got), "#6ec577");
    else if (renamed) ipeWbSay("世界书「" + gone[0] + "」改名成「" + fresh[0] + "」了，锁着的卡记的名字跟着改好了", "#6ec577");
    if (dirty || got.length) ipeBindRefreshUI();
    return !!(conf && got.length);
}

/* ---- 进卡：锁着的卡照它的单子摆；从锁着的卡出来到没锁的地方，换回平时的样子 ---- */
function ipeWbOnChat(quiet) {
    try { ipeWbScan(); } catch(e) {}     // 上一张卡上还没来得及记的，先记到上一张卡
    var m = ipeWbData(), key = ipeAnchorCardKey();
    var conf = (key && m.cards[key] && m.cards[key].on) ? m.cards[key] : null;
    var out = { locked: !!conf, restored: false, changed: [] };
    if (!conf && !m.held) {              // 最常见的情形：没锁的卡，酒馆里摆的也是平时的样子——什么都不用动
        var any = ipeWbAny(m), st0 = any ? ipeWbRead() : null;
        ipeWbSeen = (st0 && st0.ok) ? ipeWbSnap(key, st0) : null;
        if (ipeWbNote.text) ipeWbSay("", "");
        return out;
    }
    var st = ipeWbRead();
    if (!st.ok || !st.list.length) { ipeWbSeen = null; return out; }   // 酒馆的世界书还没载入完：这回不动，下回换聊天再来
    var dirty = false, msg = "", label = "";
    if (conf) {
        label = ipeAnchorCardLabel() || conf.label || "这张卡";
        if (!m.held) { m.base = ipeWbMap(st.states); dirty = true; }   // 从平时的样子走进锁着的卡：先把平时的样子拍下来
        if (m.held !== key) { m.held = key; dirty = true; }
        out.changed = ipeWbWrite(conf.books);
        if (out.changed.length) st = ipeWbRead();
        if (ipeWbAdopt(conf, st)) dirty = true;   // 单子里没有的书（后来导入的）：按眼前的样子补记
        if (label && conf.label !== label) { conf.label = label; dirty = true; }
        msg = out.changed.length ? "📚「" + label + "」：全局世界书照这张卡记的摆好了（" + ipeWbNames(out.changed) + "）"
                                 : "「" + label + "」锁着全局世界书，现在就是这张卡记的样子，没什么要动的";
    } else {
        out.restored = true;
        if (m.base) out.changed = ipeWbWrite(m.base);
        m.held = ""; m.base = null; dirty = true;
        if (out.changed.length) { st = ipeWbRead(); msg = "📚 离开锁着世界书的卡了：全局世界书换回平时的样子（" + ipeWbNames(out.changed) + "）"; }
    }
    if (dirty) ipeWbSave(m);
    ipeWbSeen = ipeWbAny(m) ? ipeWbSnap(key, st) : null;
    ipeWbSay(msg, "#6ec577");
    ipeBindRefreshUI();
    if (!quiet && out.changed.length) {
        try { ipeNotice({ kind: "ok", title: "小海螺 · 世界书跟卡", body: msg, timeout: 4500 }); } catch(eN) {}
    }
    return out;
}

/* ---- 页面上的几个动作 ---- */
function ipeWbSetOn(on) {
    var key = ipeAnchorCardKey();
    if (!key) return { ok: false, why: "先进一张角色卡（或者群聊），再锁" };
    var m = ipeWbData(), conf = m.cards[key], st;
    if (!on) {
        var back = [];
        if (conf) conf.on = false;
        if (m.held === key) { if (m.base) back = ipeWbWrite(m.base); m.held = ""; m.base = null; }   // 解锁 = 这张卡也用回平时的样子
        ipeWbSave(m);
        st = ipeWbRead();
        ipeWbSeen = (st.ok && ipeWbAny(m)) ? ipeWbSnap(key, st) : null;
        return { ok: true, on: false, back: back };
    }
    st = ipeWbRead();
    if (!st.ok) return { ok: false, why: st.why };
    if (!st.list.length) return { ok: false, why: "酒馆里还没有世界书，没什么可锁的" };
    if (!conf) conf = m.cards[key] = { on: true, label: "", books: {} };
    conf.on = true; conf.label = ipeAnchorCardLabel() || conf.label || "";
    if (!m.held) m.base = ipeWbMap(st.states);
    m.held = key;
    ipeWbAdopt(conf, st);   // 锁上 = 照现在的样子记（整张单子），不去动酒馆
    ipeWbSave(m);
    ipeWbSeen = ipeWbSnap(key, st);
    var nOn = 0; st.list.forEach(function(it){ if (it.on) nOn++; });
    return { ok: true, on: true, n: st.list.length, nOn: nOn };
}
/* 「☑ 世界书开关」弹层里勾 / 取消一本：真去拨酒馆的，同时记到这张卡上 */
function ipeWbSetBook(name, on) {
    var key = ipeAnchorCardKey(), m = ipeWbData(), conf = (key && m.cards[key] && m.cards[key].on) ? m.cards[key] : null;
    if (!conf) return false;
    var st = ipeWbRead();
    if (!st.ok || !ipeBindHas(st.states, name)) return false;
    var want = {}; want[name] = !!on;
    ipeWbWrite(want);
    st = ipeWbRead();
    if (!st.ok || st.states[name] !== !!on) return false;
    if (ipeWbAdopt(conf, st)) ipeWbSave(m);
    ipeWbSeen = ipeWbSnap(key, st);
    return true;
}
function ipeWbForget(key) {
    var m = ipeWbData();
    if (!m.cards[key]) return false;
    delete m.cards[key];
    if (m.held === key) { if (m.base) ipeWbWrite(m.base); m.held = ""; m.base = null; }
    ipeWbSave(m);
    var st = ipeWbRead();
    ipeWbSeen = (st.ok && ipeWbAny(m)) ? ipeWbSnap(ipeAnchorCardKey(), st) : null;
    return true;
}
function ipeWbStat(conf) {
    var b = (conf && conf.books) || {}, n = 0, on = 0;
    Object.keys(b).forEach(function(k){ n++; if (b[k]) on++; });
    return { n: n, on: on };
}
function ipeWbDiag() {
    var m = ipeWbData(), keys = Object.keys(m.cards), on = keys.filter(function(k){ return m.cards[k].on; }).length;
    var key = ipeAnchorCardKey(), conf = key ? m.cards[key] : null, st = ipeWbRead(), nOn = 0;
    if (st.ok) st.list.forEach(function(it){ if (it.on) nOn++; });
    return "锁了 " + on + " 张卡" + (keys.length > on ? "（另有 " + (keys.length - on) + " 张停着）" : "")
        + "｜这张卡：" + (!key ? "没打开角色卡" : !conf ? "没锁" : (conf.on ? "锁着" : "停着") + "，记着 " + ipeWbStat(conf).n + " 本（开 " + ipeWbStat(conf).on + "）")
        + "｜酒馆现在摆的：" + (m.held ? "「" + ((m.cards[m.held] && m.cards[m.held].label) || m.held) + "」的单子" : "平时的样子")
        + "｜酒馆现在：" + (st.ok ? "开着 " + nOn + " / " + st.list.length + " 本" : st.why);
}

/* ---- 「这张卡」总览里的那行「世界书」：第三页那颗开关的另一个入口 ---- */
function ipeWbOvRefresh() {
    var root = q("#ipe-card-ov"), row = root ? ipeCardOvRow(root, "wb") : null;
    if (!row) return;
    function put(el, t) { if (el && el.__ipeTxt !== t) { if (el.textContent !== t) el.textContent = t; el.__ipeTxt = t; } }
    var key = ipeAnchorCardKey(), st = ipeWbRead(), conf = ipeWbOnConf(key), b = row.__ipe.lock, nOn = 0;
    if (st.ok) st.list.forEach(function(it){ if (it.on) nOn++; });
    var usable = st.ok && st.list.length > 0;
    put(row.__ipe.v, !st.ok ? "这个酒馆版本用不了" : !st.list.length ? "酒馆里还没有世界书" : "开着 " + nOn + " / 共 " + st.list.length + " 本");
    put(row.__ipe.tip, conf && usable ? "进这张卡照这张单子开关；离开去没锁的卡，自动换回平时的样子" : "");
    if (b) {
        put(b, conf && usable ? "🔒 已锁" : "🔓 没锁");
        b.classList.toggle("ipe-card-locked", !!(conf && usable));
        b.disabled = !key || !usable;
        b.title = !key ? "先打开一张角色卡的聊天" : !st.ok ? st.why : !st.list.length ? "酒馆里还没有世界书" : (conf ? "点一下解锁" : "点一下：每一本全局世界书现在开着还是关着，锁到这张卡");
    }
}
function ipeWbToggleMsg(r) {
    var label = ipeAnchorCardLabel() || "这张卡";
    if (!r.ok) return r.why;
    if (r.on) return "🔒 「" + label + "」的全局世界书锁上了：现在开着 " + r.nOn + " 本、关着 " + (r.n - r.nOn) + " 本，以后进这张卡照这样摆；离开去没锁的卡，自动换回平时的样子。要改哪本，点「☑ 世界书开关」";
    return "🔓 「" + label + "」的全局世界书解锁了：这张卡也用平时那几本" + (r.back && r.back.length ? "（" + ipeWbNames(r.back) + "）" : "");
}
function ipeWbOvToggle() {
    var key = ipeAnchorCardKey(), msg, color = "#6ec577";
    if (!key) { msg = "先打开一张角色卡的聊天，再锁"; color = "#d4726a"; }
    else { var r = ipeWbSetOn(!ipeWbOnConf(key)); msg = ipeWbToggleMsg(r); if (!r.ok) color = "#d4a55a"; }
    ipeWbSay(msg, color);
    try { (cfg().activeTab === "ledger" ? ipeLedgerStatus : setStatus)(msg, color); } catch(e) {}
    ipeBindRefreshUI();
    return true;
}
/* 第三页那一块：开关、一句小结、「☑ 世界书开关」 */
function ipeWbRefreshUI(key) {
    var st = ipeWbRead(), conf = ipeWbOnConf(key), nOn = 0;
    if (st.ok) st.list.forEach(function(it){ if (it.on) nOn++; });
    var usable = st.ok && st.list.length > 0, on = !!conf && usable;
    ["ipe", "iped"].forEach(function(p){
        var el = function(s){ return q("#" + p + "-wb-" + s); };
        var sw = el("on"); if (!sw) return;
        sw.checked = on; sw.disabled = !key || !usable;
        var sum = el("sum");
        if (sum) sum.textContent = !st.ok ? st.why
            : !st.list.length ? "酒馆里还没有世界书"
            : !key ? "酒馆现在开着 " + nOn + " / " + st.list.length + " 本全局世界书"
            : !on ? "酒馆现在开着 " + nOn + " / " + st.list.length + " 本全局世界书。打开上面的开关，就把每一本现在开着还是关着记到这张卡上"
            : "全局世界书 " + st.list.length + " 本：这张卡开着 " + nOn + " 本、关着 " + (st.list.length - nOn) + " 本。进这张卡照着摆；离开去没锁的卡，自动换回平时的样子。\n要改哪本，点下面的「☑ 世界书开关」（勾上 = 开着），或者直接在酒馆的世界书页里选，都自动记";
        var pk = el("pick"); if (pk) pk.disabled = !on;
        var s0 = el("status"); if (s0 && s0.textContent !== ipeWbNote.text) ipeStatusPaint(s0, ipeWbNote.text, ipeWbNote.color);
    });
}
function ipeWbPickerOpen() {
    var key = ipeAnchorCardKey(), conf = ipeWbOnConf(key), st = ipeWbRead();
    if (!conf || !st.ok) return false;
    return ipeBindSheet({
        zid: "ipe-wb-pick", title: "📚 全局世界书 · 「" + (ipeAnchorCardLabel() || conf.label || "这张卡") + "」", items: st.list, find: "搜世界书名", empty: "酒馆里还没有世界书。",
        tip: "勾上 = 开着。在这儿勾一下，酒馆里那本真的跟着开 / 关，这张卡当场记住；下次进这张卡，整张单子照这个样子摆回去。离开去没锁的卡，自动换回平时的样子。",
        fail: "这一下没拨成：卡已经换了，或者这本世界书不在了。关掉这个弹层，重新点「☑ 世界书开关」。",
        set: function(id, want){ return ipeAnchorCardKey() === key && ipeWbSetBook(id, want); },
        done: function(n, onN, total){
            if (n) ipeWbSay("「" + (ipeAnchorCardLabel() || conf.label || "这张卡") + "」的全局世界书改了 " + n + " 本：现在开着 " + onN + " 本、关着 " + (total - onN) + " 本，都记到这张卡上了", "#6ec577");
            ipeBindRefreshUI();
        }
    });
}

/* 挂到酒馆的事件上 */
function ipeBindInstall() {
    var c = ctx();
    if (!c.eventSource || !c.event_types) return false;
    var T = c.event_types;
    function on(name, fn) { if (T[name]) c.eventSource.on(T[name], fn); }
    on("CHAT_CHANGED", function(){ try { ipeBindOnChat(); } catch(e) {} });
    on("OAI_PRESET_CHANGED_BEFORE", function(){ ipeBindLoading = Date.now(); });
    on("OAI_PRESET_CHANGED_AFTER", function(){ try { ipeBindOnPresetLoaded(); } catch(e) {} });
    on("SETTINGS_UPDATED", function(){ try { ipeBindScan(); } catch(e) {} });
    on("PRESET_RENAMED", function(ev){ try { ipeBindRenamed(ev); } catch(e) {} });
    /* 2.56.0 📚 全局世界书锁 */
    on("CHAT_CHANGED", function(){ try { ipeWbOnChat(); } catch(e) {} });
    on("WORLDINFO_SETTINGS_UPDATED", function(){ try { ipeWbScan(); } catch(e) {} });
    on("SETTINGS_UPDATED", function(){ try { ipeWbScan(); } catch(e) {} });
    try {
        ipeRootDocument().addEventListener("click", function(ev){   // 点了酒馆条目列表上的开关：马上对一遍（酒馆存设置要等一秒多）
            var t = ev.target;
            if (!ipeBindSeen || !t || !t.closest || !t.closest(".prompt-manager-toggle-action")) return;
            setTimeout(function(){ try { ipeBindScan(); } catch(e) {} }, 0);
        }, true);
    } catch(e) {}
    return true;
}

/* ============================================================
   🧷 人物锁（2.20.0 起；2.22.0 只锁长相）
   老路：角色锚点整段交给副 AI，由它"按锚点校准外貌"后改写进 Description。
   副 AI 每次措辞都不一样——今天 short black hair，明天 dark cropped hair，
   生图模型读到的是两个人，丑图多半就是这么漂出来的。
   新路：锚点里写成人物段的（「🔍 自动提取人物外貌」生成的就是这种），长相由插件原样贴进提示词，一字不差：
       【陆籍北】
       外貌: adult man, 27, short neat jet-black hair, sharp dark eyes, tall lean build, small mole under left eye
   副 AI 只负责：本楼谁入镜（<cast>），以及服装、表情、动作——服装跟着剧情走，由它照常写。
   锚点里的其他行（人物段里的备注、段外的自由文字）照发给副 AI；只有外貌行不再每楼重复发。
   ============================================================ */
var IPE_CAST_HEAD_RE = /^\s*[【\[]\s*([^\]】\n]+?)\s*[】\]]\s*$/;
var IPE_CAST_FIELD_RE = /^\s*(固定外貌|外貌|长相|look|identity|别名|aliases|alias)\s*[:：]\s*(.*)$/i;
var IPE_CAST_TAG_END = "(?=<\\s*(?:cast|outfit|camera|env|mood|chars|pose)\\s*>)";

/* 从锚点文本里挑出人物段：有标题行、有外貌行才算。「别名」行还认（手写的可以用来帮着认人）。 */
function ipeCastParse(text) {
    var lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    var cards = [], cur = null;
    lines.forEach(function(line){
        var h = line.match(IPE_CAST_HEAD_RE);
        if (h) { cur = { name: h[1].trim(), look: "", aliases: [] }; cards.push(cur); return; }
        if (!cur) return;
        var f = line.match(IPE_CAST_FIELD_RE);
        if (!f) return;
        var k = f[1].toLowerCase(), v = f[2].trim();
        if (/别名|alias/.test(k)) cur.aliases = v.split(/[,，、\/]/).map(function(x){ return x.trim(); }).filter(Boolean);
        else cur.look = v;
    });
    var seen = {}, out = [];
    cards.forEach(function(c){
        if (!c.name || !c.look) return;
        var k = ipeCastNorm(c.name);
        if (seen[k]) return;            // 同名只认第一段
        seen[k] = true; out.push(c);
    });
    return out;
}
/* 发给副 AI 的锚点：人物段只去掉外貌行（由插件贴），标题和其余行照发；段外文字照发 */
function ipeCastStripCards(text) {
    var cards = ipeCastParse(text), keep = [], inCard = false;
    String(text || "").replace(/\r\n/g, "\n").split("\n").forEach(function(line){
        var h = line.match(IPE_CAST_HEAD_RE);
        if (h) { inCard = !!ipeCastFind(cards, h[1]); keep.push(line); return; }
        if (inCard) {
            var f = line.match(IPE_CAST_FIELD_RE);
            if (f && !/别名|alias/i.test(f[1])) return;
            if (/^\s*(服装|outfit)\s*[:：]\s*$/i.test(line) || /^\s*(别名|alias(?:es)?)\s*[:：]\s*$/i.test(line)) return;   // 老版本留下的空行
        }
        keep.push(line);
    });
    return keep.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function ipeCastCards() { return ipeNpcInUse().cards; }   // 2.51.0 这张卡的锚点 + 在用的 NPC 库；没勾库就是这张卡自己的
function ipeCastLockOn() { return cfg().imgCastLock !== false; }
function ipeCastActive() { return ipeCastLockOn() && ipeCastCards().length > 0; }

function ipeCastNorm(s) { return String(s || "").toLowerCase().replace(/[\s"'`*_\-.。·•()（）\[\]【】]/g, ""); }
function ipeCastFind(cards, name) {
    var n = ipeCastNorm(name);
    if (!n) return null;
    for (var i = 0; i < cards.length; i++) {
        var keys = [cards[i].name].concat(cards[i].aliases);
        for (var j = 0; j < keys.length; j++) if (ipeCastNorm(keys[j]) === n) return cards[i];
    }
    return null;
}

function ipeCastTrimEnd(s) { return String(s || "").trim().replace(/[\s.。;；,，]+$/, ""); }
/* 贴进提示词的那段：按锚点顺序，每人「名字: 长相.」 */
function ipeCastBlock(present) {
    return present.map(function(c){ return c.name + ": " + ipeCastTrimEnd(c.look) + "."; }).join(" ");
}

/* 附在提取请求末尾的约定 */
/* user 在正文里几乎总被叫作「你」，不点名字：副 AI 不知道「你」是谁，<cast> 就漏报，user 的长相贴不上。
   这里认出哪张人物段是 user（名字或别名等于酒馆里的 user 名），约定里点明「你」= 这个人；
   副 AI 在 <cast> 里写「你 / you / user」也照样认成 user。 */
var IPE_CAST_USER_WORDS = ["你", "您", "you", "user", "{{user}}", "<user>"];
function ipeCastUserName() { try { return String(ctx().name1 || "").trim(); } catch(e) { return ""; } }
function ipeCastUserCard(cards) {
    var u = ipeCastUserName();
    return u ? ipeCastFind(cards, u) : null;
}
function ipeCastContract(cards) {
    var uName = ipeCastUserName(), uCard = ipeCastUserCard(cards);
    var youLine = uCard
        ? "正文里用第二人称「你」称呼的人就是 user「" + uCard.name + "」（上面名单里的「" + uCard.name + "」）。「你」出现在画面里时，<cast> 里必须写「" + uCard.name + "」，描述里也用「" + uCard.name + "」称呼，不要写 you。"
        : (uName ? "正文里用第二人称「你」称呼的人就是 user「" + uName + "」；描述里用「" + uName + "」称呼，不要写 you。" : "");
    return [
        "【人物锁】",
        "下列人物的固定长相（性别、年龄感、脸、发型发色、瞳色、肤色、体型、标志特征）由插件原样贴进最终提示词。输出里不要再写这些，也不要换说法复述；服装、表情、视线、动作、临时身体状态（湿发、受伤、脸红等）照常写。提到他们时直接用下面的名字：",
        cards.map(function(c){ return c.name + (c.aliases.length ? "（又名 " + c.aliases.join(" / ") + "）" : ""); }).join("、"),
        youLine,
        ipeCardOrderGet().trim() ? "本卡长期指令里点名必须写的特征（纹身、耳钉、疤等），即使属于固定长相也照写，不算重复。" : "",
        "在全部输出的最后另起一行附上：",
        "<cast>本楼实际入镜的上述人物名，按上面的名字原样写，英文逗号分隔；没有就写 NONE</cast>"
    ].filter(Boolean).join("\n");
}

/* 从副 AI 的输出里摘掉 <cast>（老约定的 <outfit> 也顺手摘掉），返回剩下的正文和 cast 值（没写就是 null） */
function ipeCastTakeTag(s, tag) {
    var re = new RegExp("<\\s*" + tag + "\\s*>([\\s\\S]*?)(?:<\\s*\\/\\s*" + tag + "\\s*>|" + IPE_CAST_TAG_END + "|$)", "i");
    var m = s.match(re);
    if (!m) return { s: s, v: null };
    return { s: s.slice(0, m.index) + s.slice(m.index + m[0].length), v: String(m[1] || "").trim() };
}
function ipeCastStripTags(txt) {
    var a = ipeCastTakeTag(String(txt || ""), "cast");
    var b = ipeCastTakeTag(a.s, "outfit");
    return { text: b.s.replace(/\n{3,}/g, "\n\n").trim(), cast: a.v };
}

/* 名单能对上就按名单。没认出任何人，分层只查人物层，整段才退到文字兜底。 */
/* 描述里有没有点到这个名字。英文名要整词才算：别名 Li 不该被 light 带出来，Ann 不该被 Anna 带出来
   （2.51.0：名单接上 NPC 库以后人多了，短别名撞上普通单词的机会跟着多）。中文名照旧，出现就算。 */
function ipeCastMentioned(low, key) {
    var at = low.indexOf(key);
    if (at < 0) return false;
    if (!/^[\x20-\x7e]+$/.test(key)) return true;
    function isWord(ch) { return !!ch && /[a-z0-9]/.test(ch); }
    while (at >= 0) {
        if (!(isWord(key.charAt(0)) && isWord(low.charAt(at - 1))) && !(isWord(key.charAt(key.length - 1)) && isWord(low.charAt(at + key.length)))) return true;
        at = low.indexOf(key, at + 1);
    }
    return false;
}
function ipeCastResolve(cards, castVal, fallbackText) {
    var hit = Object.create(null), uCard = ipeCastUserCard(cards), matched = false;
    if (castVal && !/^\s*(none|无|没有)\s*$/i.test(castVal)) {
        castVal.split(/[,，、;；\n]/).forEach(function(n){
            var c = ipeCastFind(cards, n);
            if (!c && uCard && IPE_CAST_USER_WORDS.indexOf(n.trim().toLowerCase()) >= 0) c = uCard;
            if (c) { hit[c.name] = true; matched = true; }
        });
    }
    if (!matched) {
        var desc = String(fallbackText || "");
        if (/<\s*(camera|env|mood|pose|chars)\s*>/i.test(desc)) desc = ipeImgParseLayers(desc).chars;
        // 老式整段描述仍允许自救（如 NONE 但确实写了主角）。屏幕署名、画外人和常见饮料不算角色。
        var low = desc.toLowerCase()
            .replace(/\b(?:text|message|call|notification|letter|email|voice)\s+(?:from|to|of)\s+[^.,;!?\n]{1,60}/g, " ")
            .replace(/[\u3400-\u9fff]{1,8}(?:发来|的(?:消息|微信|来电|短信|电话))/g, " ")
            .replace(/\b(?:can|bottle|glass|cup|sip)\s+of\s+(?:\w+\s+){0,3}soda\b|\bsoda\s+(?:can|bottle|water|pop)\b|苏打(?:水|饼干|汽水|饮料)/g, " ");
        cards.forEach(function(c){
            if ([c.name].concat(c.aliases).some(function(k){ return k && ipeCastMentioned(low, k.toLowerCase()); })) hit[c.name] = true;
        });
    }
    return cards.filter(function(c){ return hit[c.name]; });
}

/* 提取结果进来先过这一道：摘标签、定入镜、拼长相段。人物锁没开返回 null，原样放行。 */
function ipeCastProcess(raw) {
    if (!ipeCastLockOn()) return null;
    var cards = ipeCastCards();
    if (!cards.length) return null;
    var t = ipeCastStripTags(raw);
    var present = ipeCastResolve(cards, t.cast, t.text);
    var note = present.length ? "🧷 人物锁：" + present.map(function(c){ return c.name + (c.from ? "（库）" : ""); }).join("、") : "🧷 本楼没有锁定人物入镜";
    if (!present.length && t.cast && !/^\s*(none|无|没有)\s*$/i.test(t.cast)) note += "（副 AI 的 <cast> 写的是「" + t.cast.slice(0, 40) + "」，锚点里对不上号）";
    try { console.log("[IPE] 🧷 人物锁", { cast: t.cast, present: present.map(function(c){ return c.name; }), cards: cards.map(function(c){ return c.name; }) }); } catch(e) {}
    return { text: t.text, block: ipeCastBlock(present), names: present.map(function(c){ return c.name; }), note: note };
}

function ipeCastTemperature() {
    var v = cfg().imgTemperature;
    if (v === "" || v == null) return null;
    var n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 2 ? n : null;
}
function ipeCastRefreshUI() {
    var cards = ipeCastCards(), on = ipeCastLockOn();
    var libN = cards.filter(function(c){ return !!c.from; }).length;   // 2.51.0 来自 NPC 库的只报个数，名字在库那一栏看
    ["ipe-cast-lock", "iped-cast-lock"].forEach(function(id){ var el = q("#" + id); if (el) el.checked = on; });
    ["ipe-cast-status", "iped-cast-status"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.textContent = !on ? "人物锁关着：锚点整段交给副 AI（老办法）"
            : cards.length ? "已锁定 " + cards.length + " 个人物：" + cards.filter(function(c){ return !c.from; }).map(function(c){ return c.name; }).concat(libN ? ["NPC 库 " + libN + " 人"] : []).join("、") + "。每楼只贴入镜人物的外貌，写法固定"
            : "当前锚点没有可锁定的外貌，照旧交给副 AI。点下面「🔍 自动提取人物外貌」就能用上";
    });
    ["ipe-img-temp", "iped-img-temp"].forEach(function(id){
        var el = q("#" + id); if (el && el !== document.activeElement) el.value = cfg().imgTemperature == null ? "" : String(cfg().imgTemperature);
    });
    ["ipe-img-effort", "iped-img-effort"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!el.options || !el.options.length) el.innerHTML = ipeEffortOptionsHTML();
        el.value = String(cfg().imgReasoningEffort || "");
    });
}
/* ============================================================
   🔍 自动提取人物外貌（2.21.0）
   用户的锚点怎么写都行，也可以根本不写：一键读当前角色卡（群聊读全部成员，连卡里内嵌的世界书）、
   user 设定、启用的世界书（全局 / 角色绑定 / 聊天绑定 / 人设绑定），交给副 AI 找出所有有外貌描写的人物
   （主角、user、NPC），按固定格式整理成短短一行英文外貌，存成一套新的锚点预设并选中。
   格式是插件自己生成、自己读的，用户不用学；想改就在锚点框里改，想不用就换回自己的预设。
   资料再长也只在这一次读；之后每楼只贴入镜人物那一行。
   ============================================================ */
var IPE_CAST_SCAN_HINT = "一键读取当前角色卡（群聊读全部成员）、user 设定和启用的世界书，副 AI 把每个人物（含 NPC）的长相——性别、年龄、发色发型、辨识度特征——整理成一行，存成一套新的锚点预设。之后每楼只贴入镜人物的那一行，写法固定不漂；服装照旧由副 AI 按剧情写。不想用就不点，自己写的锚点照旧能用。";
var IPE_CAST_SCAN_ENTRY_MAX = 12000;    // 单条世界书条目最多带多少字（2.28.0 放宽：一条里写好几个 NPC 的常见，4000 字会截掉后面的人）
var IPE_CAST_SCAN_HEAD_MAX = 30000;     // 角色卡描述 / user 设定单项最多带多少字（外貌常写在长描述的中后段）
var IPE_CAST_SCAN_TOTAL_MAX = 80000;    // 一次最多带多少字（世界书动辄几十万字）；2.27.11 要提全部 NPC，放宽一些
/* 2.27.11 全部 NPC 都要提：没写外貌的人物条目也得带上。像人物介绍的条目（性别、年龄、身份、称呼）排在外貌条目之后、其余条目之前 */
var IPE_CAST_PERSON_RE = /[男女]性|男人|女人|少年|少女|青年|岁|年纪|年龄|性别|身份|职业|性格|父亲|母亲|哥哥|姐姐|弟弟|妹妹|丈夫|妻子|师父|徒弟|管家|侍女|侍卫|公子|小姐|先生|夫人|\b(?:he|she|his|her|male|female|age|years? old)\b/i;
var IPE_CAST_LOOK_RE = /外貌|长相|容貌|相貌|五官|发色|头发|长发|短发|卷发|瞳|眼睛|眸|身高|身材|体型|肤色|皮肤|脸|眉|appearance|hair|eyes?\b|height|build|skin|face|looks?\b/i;
var ipeCastScanBusy = false;

/* world-info.js 的导出不在 getContext 里（全局启用的书 selected_world_info、charLore）。
   相对路径按扩展自己的地址解析，酒馆挂在子路径下也对；不行再试绝对路径。 */
async function ipeCastWorldModule() {
    try { return await import("../../../world-info.js"); } catch(e) {}
    try { return await import("/scripts/world-info.js"); } catch(e) {}
    return null;
}

function ipeCastSub(text) {
    var s = String(text || "");
    try { var c = ctx(); if (c && typeof c.substituteParams === "function") return c.substituteParams(s); } catch(e) {}
    return s;
}
/* 当前要读的角色：单聊一个，群聊全部成员 */
function ipeCastSourceChars() {
    var c = ctx(), list = Array.isArray(c.characters) ? c.characters : [], out = [];
    try {
        if (c.groupId != null && c.groupId !== "" && Array.isArray(c.groups)) {
            var g = c.groups.find(function(x){ return x && String(x.id) === String(c.groupId); });
            (g && Array.isArray(g.members) ? g.members : []).forEach(function(av){
                var ch = list.find(function(x){ return x && x.avatar === av; });
                if (ch && out.indexOf(ch) < 0) out.push(ch);
            });
        }
    } catch(e) {}
    if (!out.length) {
        var ch0 = list[Number(c.characterId)];
        if (ch0) out.push(ch0);
    }
    return out;
}
function ipeCastCharField(ch, k) {
    var d = ch && ch.data;
    return String((ch && ch[k]) || (d && d[k]) || "").trim();
}
function ipeCastPersona() {
    var c = ctx(), name = String(c.name1 || "").trim(), desc = "";
    try { if (typeof c.getCharacterCardFields === "function") desc = String((c.getCharacterCardFields() || {}).persona || ""); } catch(e) {}
    if (!desc) try { desc = String((c.powerUserSettings && c.powerUserSettings.persona_description) || ""); } catch(e) {}
    return { name: name, desc: desc.trim() };
}
/* 世界书书名：角色绑定、聊天绑定、人设绑定、全局启用 */
async function ipeCastWorldNames(chars, stat) {
    var c = ctx(), names = [];
    function add(n){ n = String(n || "").trim(); if (n && names.indexOf(n) < 0) names.push(n); }
    chars.forEach(function(ch){ try { add(ch.data && ch.data.extensions && ch.data.extensions.world); } catch(e) {} });
    try { add((c.chatMetadata || {}).world_info); } catch(e) {}
    try { add(c.powerUserSettings && c.powerUserSettings.persona_description_lorebook); } catch(e) {}
    var wi = await ipeCastWorldModule();
    if (wi) try {
        (wi.selected_world_info || []).forEach(add);
        try {
            var fn = chars.map(function(ch){ return String(ch.avatar || "").replace(/\.[^.]+$/, ""); });
            ((wi.world_info && wi.world_info.charLore) || []).forEach(function(cl){
                if (cl && fn.indexOf(String(cl.name || "").replace(/\.[^.]+$/, "")) >= 0) (cl.extraBooks || []).forEach(add);
            });
        } catch(e2) {}
    } catch(e) {}
    if (stat) stat.wiModule = !!wi;
    /* 全局启用的书兜底：读酒馆世界书面板里那个多选框（#world_info）的选中项 */
    try {
        var sel = ipeRootDocument().querySelector("#world_info");
        if (sel && sel.options) for (var i = 0; i < sel.options.length; i++) if (sel.options[i].selected) add(sel.options[i].textContent);
    } catch(e) {}
    return names;
}
async function ipeCastLoadWorld(name) {
    var c = ctx();
    try { if (typeof c.loadWorldInfo === "function") return await c.loadWorldInfo(name); } catch(e) {}
    try { var wi = await ipeCastWorldModule(); if (wi && typeof wi.loadWorldInfo === "function") return await wi.loadWorldInfo(name); } catch(e) {}
    return null;
}
function ipeCastEntryText(title, body, max) {
    body = ipeCastSub(body).trim();
    if (!body) return "";
    max = max || IPE_CAST_SCAN_ENTRY_MAX;
    if (body.length > max) body = body.slice(0, max) + "…";
    return "### " + title + "\n" + body;
}
/* 攒资料：角色卡与 user 设定排前面必带；世界书条目按「有外貌字眼」优先，总量封顶 */
async function ipeCastGatherSources() {
    /* 酒馆懒加载：角色列表里的卡可能只是「浅」的（没带描述），先让酒馆补全 */
    try {
        var cx = ctx();
        if (cx.groupId != null && cx.groupId !== "" && typeof cx.unshallowGroupMembers === "function") await cx.unshallowGroupMembers(cx.groupId);
        else if (cx.characterId != null && cx.characterId !== "" && typeof cx.unshallowCharacter === "function") await cx.unshallowCharacter(cx.characterId);
    } catch(e) {}
    var chars = ipeCastSourceChars(), head = [], wiParts = [], stat = { chars: [], persona: "", books: [], booksMissing: [], embedded: 0, entries: 0, entriesAll: 0, wiModule: false };
    chars.forEach(function(ch){
        var nm = ipeCastCharField(ch, "name") || "角色";
        stat.chars.push(nm);
        ["description", "personality", "scenario"].forEach(function(k){
            var t = ipeCastEntryText("角色卡「" + nm + "」· " + k, ipeCastCharField(ch, k), IPE_CAST_SCAN_HEAD_MAX); if (t) head.push(t);
        });
        try {
            var book = ch.data && ch.data.character_book;
            ((book && book.entries) || []).forEach(function(e){
                if (!e || e.enabled === false) return;
                var ttl = String(e.comment || e.name || (e.keys || []).join("/") || "");
                var t = ipeCastEntryText("「" + nm + "」内嵌世界书 · " + ttl, e.content);
                if (t) { wiParts.push({ t: t, title: ttl, keys: (e.keys || []).map(String), look: IPE_CAST_LOOK_RE.test(t), person: IPE_CAST_PERSON_RE.test(t) }); stat.embedded++; }
            });
        } catch(e) {}
    });
    var ps = ipeCastPersona();
    if (ps.desc) { stat.persona = ps.name || "user"; head.push(ipeCastEntryText("user 设定「" + (ps.name || "user") + "」", ps.desc, IPE_CAST_SCAN_HEAD_MAX)); }
    var names = await ipeCastWorldNames(chars, stat);
    for (var i = 0; i < names.length; i++) {
        var data = await ipeCastLoadWorld(names[i]);
        var ents = data && data.entries;
        if (!ents) { stat.booksMissing.push(names[i]); continue; }
        stat.books.push(names[i]);
        Object.keys(ents).forEach(function(k){
            var e = ents[k];
            if (!e || e.disable === true) return;
            var ttl = String(e.comment || (e.key || []).join("/") || k);
            var t = ipeCastEntryText("世界书「" + names[i] + "」· " + ttl, e.content);
            if (t) wiParts.push({ t: t, title: ttl, keys: (e.key || []).map(String), look: IPE_CAST_LOOK_RE.test(t), person: IPE_CAST_PERSON_RE.test(t) });
        });
    }
    var out = head.slice(), used = out.join("\n\n").length, seen = {}, wiUsed = [];
    /* 卡里内嵌的世界书导入后通常又是一本同内容的世界书，按正文去重 */
    wiParts = wiParts.filter(function(p){ var k = p.t.replace(/^###[^\n]*\n/, "").slice(0, 300); if (seen[k]) return false; seen[k] = true; return true; });
    stat.entriesAll = wiParts.length;
    wiParts.filter(function(p){ return p.look; })
        .concat(wiParts.filter(function(p){ return !p.look && p.person; }))
        .concat(wiParts.filter(function(p){ return !p.look && !p.person; })).forEach(function(p){
        if (used + p.t.length > IPE_CAST_SCAN_TOTAL_MAX) return;
        out.push(p.t); used += p.t.length + 2; stat.entries++; wiUsed.push(p);
    });
    try { console.log("[IPE] 🔍 自动提取人物外貌 · 资料来源", JSON.stringify(stat)); } catch(e) {}
    return { text: out.join("\n\n"), stat: stat, user: ps.name, wi: wiUsed };
}
/* ============================================================
   2.28.0 世界书 NPC 逐条核对
   NPC 大多写在世界书里，副 AI 看一大堆资料常常漏人。
   请求里附一张「世界书条目清单」（标题 + 关键词）让它逐条过；
   整理完插件自己对一遍：像人物介绍、标题或关键词像人名、却没整理出来的条目，只带这几条再补提一次。
   ============================================================ */
function ipeCastWiChecklist(wi) {
    return (wi || []).slice(0, 300).map(function(p){
        return "- " + p.title + (p.keys && p.keys.length ? "（关键词：" + p.keys.slice(0, 6).join("/") + "）" : "");
    }).join("\n");
}
/* 条目标题 / 关键词里像人名的部分：去掉「NPC·」「角色：」这类前缀和括号注释，留 1～8 个字的 */
function ipeCastNameCands(p) {
    var out = [];
    [p.title].concat(p.keys || []).forEach(function(x){
        var n = String(x || "").replace(/^\s*(?:npc|NPC|人物|角色|配角|路人|主角)\s*[·・:：\-|｜\/]\s*/, "")
            .replace(/[（(【\[][^）)】\]]*[）)】\]]/g, "").trim();
        if (n && n.length <= 8 && !/[，。,;；!！?？、]/.test(n) && out.indexOf(n) < 0) out.push(n);   // 带标点的是句子，不是名字
    });
    return out;
}
function ipeCastWiMissing(wi, cards) {
    var keys = [];
    cards.forEach(function(c){ [c.name].concat(c.aliases || []).forEach(function(k){ var n = ipeCastNorm(k); if (n) keys.push(n); }); });
    return (wi || []).filter(function(p){
        if (!p.person && !p.look) return false;
        var cands = ipeCastNameCands(p).map(ipeCastNorm).filter(Boolean);
        if (!cands.length) return false;
        // 「老陈」对上「陈伯（老陈）」这种互相包含也算；单字名只认完全相同，免得「雨」把谁都对上
        return !cands.some(function(cn){ return keys.some(function(k){ return k === cn || (k.length >= 2 && cn.length >= 2 && (k.indexOf(cn) >= 0 || cn.indexOf(k) >= 0)); }); });
    });
}
/* 两次整理结果合在一起：同名只留先到的 */
function ipeCastMergeCards(a, b) {
    var out = a.slice();
    b.forEach(function(c){ if (!ipeCastFind(out, c.name)) out.push(c); });
    return out;
}
function ipeCastCardsText(cards) {
    return cards.map(function(c){ return "【" + c.name + "】\n外貌: " + ipeCastSafeLook(c.look); }).join("\n\n");
}
function ipeCastScanPrompt(userName) {
    return [
        "你是角色设定整理员。下面是一个角色扮演的全部设定资料（角色卡、user 设定、世界书）。",
        "找出资料里出现的所有人物——主角、user（" + (userName || "user") + "）、每一个有名字的 NPC（配角、只出现一次、只有一句介绍的都算）——一个都不能漏，为每个人整理生图用的外貌锚点。",
        "严格按下面格式输出，人物之间空一行，格式外不要写任何字：",
        "【人物名】",
        "外貌: 一行英文，25 到 50 个词，只写长相：性别、年龄（写具体岁数或年龄段）、发色与发型（颜色写具体：jet-black / ash-blonde / chestnut brown，带上深浅、挑染、渐变；再写长度和样式）、瞳色、脸型与五官、肤色、身高体型，以及最有辨识度的特征（痣、疤、纹身、眼镜、耳钉、异色瞳、雀斑等）。肤色用 complexion 写（fair complexion / warm olive complexion），不要出现 skin、bare、naked 这类词。",
        "不写服装、性格、身份、表情、动作；不要别的字段。",
        "规则：",
        "1. 人物名用资料里的原名；user 用「" + (userName || "user") + "」。",
        "2. 每个有名字的人物都必须输出，资料里没写外貌也一样：按资料里的性别、年龄、身份、职业、出身、性格推断一个具体、合理、符合人设的长相。只有不是人的条目（地点、组织、物品、势力）和没名字的群体（守卫们、路人们）才不输出。",
        "2A. 世界书是 NPC 的主要来源：对照【世界书条目清单】逐条过一遍，凡是介绍某个人物的条目——哪怕只有名字、身份、一两句话——都要为这个人输出一段；一个条目里写了好几个人，就每人一段。世界书里的 NPC 一个都不能漏。",
        "3. 发色最要紧：资料写了就照写，写具体色号式的颜色；资料里有辨识度特征一定写进去，放在靠前的位置。",
        "4. 资料缺了发色、瞳色这类关键项时，按人物设定补一个具体、合理的值——生图需要确定值才能每次画成同一个人。",
        "5. 主角、user 和重要人物默认男帅女美：男性写 strikingly handsome，女性写 strikingly beautiful，五官往好看里写具体。其他 NPC 默认五官端正耐看（attractive, well-proportioned features），按年龄和身份写出区别，别把所有人写成同一张脸。只有资料明确写了这个人丑、相貌平平、凶相或毁容，才照资料写。",
        "6. 眼睛：资料没有特别写眼型（单眼皮、细长眼、狐狸眼、丹凤眼等）时，一律写 large, bright, expressive eyes with double eyelids——生图模型画东亚人容易默认成单眼皮小眼睛，必须锚住；资料写了特定眼型就照资料写。",
        "7. 只写稳定的长相，不写也不放大肮脏、邋遢、贫穷、落魄、疲惫、憔悴、狼狈这类状态或气质；资料里的这类描写是剧情状态，不进外貌锚点。",
        "8. 不要解释，不要标题，不要代码块。"
    ].join("\n");
}
async function ipeCastScanCall(sourceText, userName, statusText, extra) {
    var c = cfg();
    if (!c.apiEndpoint) throw new Error("请先配置 API 地址");
    if (!c.model) throw new Error("请先加载并选择模型");
    extra = extra || {};
    var order = ipeCardOrderGet().trim(), u = "";
    if (order) u += "【本卡长期指令 · 最高优先级】\n" + order + "\n整理外貌时，这里点名的特征（纹身、耳钉、疤等）必须写进对应人物的外貌行。\n\n";
    if (extra.done && extra.done.length) u += "【已经整理过的人物】" + extra.done.join("、") + "\n这些人不要再输出。下面资料里还没整理的人物，每人一段；条目其实不是人物就跳过；一个都没有就只输出 NONE。\n\n";
    u += "【设定资料】\n" + sourceText;
    if (extra.checklist) u += "\n\n【世界书条目清单】\n" + extra.checklist + "\n逐条核对：上面每一条，凡是介绍人物的，都要有对应的人物段。";
    var body = { model: c.model, messages: [
        { role: "system", content: ipeCastScanPrompt(userName) },
        { role: "user", content: u }
    ] };
    var temp = ipeCastTemperature(); if (temp != null) body.temperature = temp;
    // 2.26.0 资料一长副 AI 要想好一阵：跟提取一样走流式，状态行报进度、实况框看它整理到谁了
    return ipeImgChat(body, { title: "🔍 外貌整理实况", status: statusText || "" });
}
/* 这一行会原样贴进每楼提示词，敏感规则管不到它：skin 一律换成 complexion，免得撞生图接口的审核词 */
function ipeCastSafeLook(look) {
    return String(look || "").replace(/\bskin(?:[\s-]+(?:tone|color|colour))?\b/gi, "complexion");
}
/* 副 AI 的整理结果 → 只留能认出来的人物段，统一成插件自己的写法 */
function ipeCastNormalizeScan(txt) {
    var cards = ipeCastParse(String(txt || "").replace(/^\s*```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, ""));
    return {
        cards: cards,
        text: cards.map(function(c){
            return "【" + c.name + "】\n外貌: " + ipeCastSafeLook(c.look);
        }).join("\n\n")
    };
}
/* 存成「🔍 角色名」锚点预设并选中；同名的（上次提取的）直接更新 */
function ipeCastSaveScanPreset(title, text) {
    var list = ipeGetAnchorPresets(), name = "🔍 " + title, hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].name === name) { hit = list[i]; break; }
    if (hit) hit.value = text;
    else { hit = { id: ipeMakeId("anchor"), name: name, value: text }; list.push(hit); }
    ipeSaveAnchorPresets(list);
    saveCritical("activeAnchorPreset", hit.id);
    // 这张卡锁过锚点：提取的就是这张卡的人，锁跟着换成新提取的这套
    try { if (ipeAnchorLockedItem()) ipeAnchorLockCurrent(); } catch(eL) {}
    ipeSaveNow();
    ipeRefreshAnchorEditors();
    return name;
}
/* 读到了什么，一句话说清；成功后也留在状态行里，方便核对有没有读到世界书 */
function ipeCastSourceSummary(st) {
    var from = [];
    if (st.chars.length) from.push("角色卡 " + st.chars.join("、"));
    if (st.persona) from.push("user 设定");
    if (st.books.length) from.push("世界书 " + st.books.length + " 本（" + st.books.join("、") + "）");
    if (st.embedded) from.push("卡内世界书 " + st.embedded + " 条");
    var s = "读了 " + (from.join(" + ") || "（什么都没读到）");
    if (st.entriesAll) s += "；世界书条目带了 " + st.entries + " / " + st.entriesAll + " 条" + (st.entries < st.entriesAll ? "（太多，优先带写了外貌的）" : "");
    if (!st.books.length && !st.embedded) s += "；没找到启用的世界书" + (st.wiModule ? "" : "（也读不到全局世界书设置）");
    if (st.booksMissing.length) s += "；这几本打不开：" + st.booksMissing.join("、");
    return s;
}
async function ipeCastScan() {
    if (ipeCastScanBusy) return;
    ipeCastScanBusy = true;
    ["ipe-cast-scan", "iped-cast-scan"].forEach(function(id){ var el = q("#" + id); if (el) el.disabled = true; });
    try {
        setStatus("🔍 正在读取角色卡、user 设定和世界书…", "#6ec577");
        var src = await ipeCastGatherSources();
        if (!src.text.trim()) { setStatus("没读到任何设定资料：先打开一个角色的聊天", "#d4726a"); return; }
        var summary = ipeCastSourceSummary(src.stat);
        var scanText = "🔍 " + summary + "。副 AI 正在整理人物外貌…";
        setStatus(scanText, "#6ec577");
        var raw = await ipeCastScanCall(src.text, src.user, scanText, { checklist: ipeCastWiChecklist(src.wi) });
        var norm = ipeCastNormalizeScan(raw);
        if (!norm.cards.length) { setStatus("副 AI 没整理出人物外貌（资料里可能没写外貌），锚点没动。" + summary + "。返回开头：" + String(raw).slice(0, 80), "#d4726a"); return; }
        var cards = norm.cards, added = [], still = [];
        /* 2.28.0 世界书里像人物、却没整理出来的条目：只带这几条补提一次 */
        var miss = ipeCastWiMissing(src.wi, cards);
        if (miss.length) {
            var missText = "🔍 世界书里还有 " + miss.length + " 条人物没整理（" + miss.slice(0, 6).map(function(p){ return p.title; }).join("、") + (miss.length > 6 ? "…" : "") + "），补提中…";
            setStatus(missText, "#6ec577");
            try {
                var raw2 = await ipeCastScanCall(miss.map(function(p){ return p.t; }).join("\n\n"), src.user, missText, { done: cards.map(function(c){ return c.name; }) });
                var more = ipeCastNormalizeScan(raw2).cards;
                more.forEach(function(c){ if (!ipeCastFind(cards, c.name)) added.push(c.name); });
                cards = ipeCastMergeCards(cards, more);
            } catch(e2) { console.warn("[IPE] 补提世界书人物失败", e2); }
            still = ipeCastWiMissing(miss, cards).map(function(p){ return p.title; });
        }
        var title = ipeCharName() || (src.stat.chars[0] || "人物");
        var pname = ipeCastSaveScanPreset(title, ipeCastCardsText(cards));
        ipeCastRefreshUI();
        setStatus("🔍 整理出 " + cards.length + " 个人物：" + cards.map(function(c){ return c.name; }).join("、") + "。"
            + (added.length ? "（其中 " + added.join("、") + " 是核对世界书后补提的）" : "")
            + (still.length ? "（这几条世界书像人物但还是没整理出来，可能不是人，或在锚点框里手动补：" + still.slice(0, 8).join("、") + "）" : "")
            + "已存为锚点预设「" + pname + "」并选中，可在锚点框里改。（" + summary + "）", "#6ec577");
    } catch(e) {
        console.error("[IPE] 自动提取人物外貌", e);
        setStatus("自动提取人物外貌失败：" + ipeErrorText(e), "#d4726a");
    } finally {
        ipeCastScanBusy = false;
        ["ipe-cast-scan", "iped-cast-scan"].forEach(function(id){ var el = q("#" + id); if (el) el.disabled = false; });
    }
}
function ipeCastBindUI() {
    ["ipe-cast-lock", "iped-cast-lock"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("imgCastLock", !!el.checked); ipeSaveNow(); ipeCastRefreshUI();
            setStatus(el.checked ? "人物锁已开：锁定人物的长相原样贴入" : "人物锁已关：锚点交回副 AI 校准", "#6ec577");
        });
    });
    ["ipe-cast-scan", "iped-cast-scan"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("click", function(){ ipeCastScan(); });
    });
    ["ipe-img-temp", "iped-img-temp"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            var v = String(el.value || "").trim();
            var n = Number(v);
            save("imgTemperature", v === "" ? "" : (Number.isFinite(n) ? Math.min(2, Math.max(0, n)) : 0.2));
            ipeSaveNow(); ipeCastRefreshUI();
        });
    });
    ["ipe-img-effort", "iped-img-effort"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("imgReasoningEffort", String(el.value || ""));
            ipeSaveNow(); ipeCastRefreshUI();
            setStatus(ipeEffortStatusText(el.value), "#6ec577");
        });
    });
}

/* 2.50.1 提取规则里的骰子：{{roll:XdY}} = X 个 1 到 Y 的骰子相加（{{roll:1d12}} 就是 1–12 里掷一个数；X 不写当 1）。
   提取请求是小海螺自己直接发给副 AI 的，不经过酒馆的宏替换，以前这一格原样发了出去。
   只认这一种写法，别的 {{ }}（{{user}}、{{random}}……）一个字不动，也不把整段交给酒馆去换。
   每一处单独掷，每次拼请求重新掷；换的只是这次发出去的那份，存着的规则原文不动。掷到什么记进体检流水。 */
var IPE_ROLL_RE = /\{\{\s*roll\s*:\s*(\d{0,3})\s*d\s*(\d{1,6})\s*\}\}/gi;
function ipeRollMacros(text, what, shot) {
    var s = String(text == null ? "" : text);
    if (s.indexOf("{{") < 0) return s;
    var said = [];
    var out = s.replace(IPE_ROLL_RE, function(all, x, y){
        var n = x === "" ? 1 : Number(x), sides = Number(y);
        if (!(n >= 1 && n <= 100) || !(sides >= 1)) return all;   // 0 个骰子、0 面：掷不了，原样留着
        var sum = 0;
        for (var i = 0; i < n; i++) sum += Math.floor(Math.random() * sides) + 1;
        said.push(n + "d" + sides + " → " + sum);
        return String(sum);
    });
    if (shot) shot.rolls = said.join("，");
    if (said.length) { try { ipeLog("生图", "🎲 " + (what || "") + "里的骰子：" + said.join("，")); } catch(e) {} }
    return out;
}

function buildVisionUserPrompt(text, supplement, lockOverride, shot) {
    try { ipeCardLockSync(); } catch(eK) {}   // 2.33.0 换聊天事件漏了也按这张卡锁的提取规则来
    var c = cfg();
    var user = ipeCardOrderBlock();
    if (shot) shot.order = user;   // 2.28.0 本卡长期指令打头，最高优先级

    var inUse = ipeNpcInUse();   // 2.51.0 这张卡的锚点 + 在用的 NPC 库（重名只留一边）；没勾库就是这张卡自己的锚点
    var activeAnchors = inUse.text;
    /* 人物锁开着时，锁定人物的外貌行由插件贴，不用再发给副 AI（名字在人物锁约定里）；
       锚点里其余自由文字照发。锚点再长，每楼的请求也不跟着涨。 */
    var anchorsForAI = (ipeCastLockOn() && inUse.cards.length) ? ipeNpcForAI(inUse) : activeAnchors;
    if (activeAnchors) {
        user += "【角色锚点使用规则】\n" + ipeGetAnchorUsageGuide() + "\n\n";
        if (anchorsForAI) user += "【角色外貌锚点】\n" + anchorsForAI + "\n\n";
    }
    var ruleItem = ipeGetActiveRuleItem(), ruleSource = String((ruleItem && ruleItem.value) || c.extractionRules || "");
    var activeRules = ipeRollMacros(ruleSource, "提取规则", shot);
    if (shot) {
        shot.ruleName = ruleItem && ruleItem.name || "默认规则";
        shot.ruleSource = ruleSource; shot.rule = activeRules; shot.anchors = activeAnchors;
        shot.supplement = supplement;
    }   // 2.50.1 规则里的 {{roll:XdY}} 每次发请求前现掷
    if (activeRules) user += "【提取规则】\n" + activeRules + "\n\n";

    ipeImgLastStableLen = user.length;   // 2.32.0 到这儿为止几乎不变（原生接口在这儿打缓存点）
    user += "【正文内容】\n" + ipeTrimSourceText(ipeLedgerStripImageTag(text));   // 2.28.4 楼尾那段旧 <draw> 不算正文，重提时副 AI 不照着旧提示词抄

    if (supplement) user += "\n\n【补充指令】\n" + supplement;

    if (ipeImgLayeredOn()) {
        var locks = ipeImgLocks(lockOverride);
        var prev = ipeImgPrevLayers(locks, shot && shot.floor);
        var continuity = cfg().imgContinuity === true;
        if (shot) { shot.prev = prev; shot.continuity = continuity; shot.cueEpoch = ipeCueEpoch; }
        user += "\n\n" + ipeImgLayerContract(prev, locks, continuity);
        var castCardsL = ipeCastLockOn() ? ipeCastCards() : [];
        if (castCardsL.length) user += "\n\n" + ipeCastContract(castCardsL);
        return user;
    }

    user += "\n\n任务：把正文转成英文生图 Description。\n";
    user += "要求：只输出最终英文 Description；不要解释；不要标题；不要代码块；不要中文；不要复述任务。\n";
    user += "优先写可见画面：人物数量、姿态、表情、服装、环境、光线、氛围、镜头距离。";

    var castCards = ipeCastLockOn() ? ipeCastCards() : [];
    if (castCards.length) user += "\n\n" + ipeCastContract(castCards);

    return user;
}


function ipeCanAbortRequest() {
    return !!ipeAbortController;
}

function ipeAbortCurrentRequest() {
    try {
        if (ipeAbortController) {
            ipeUserAbortRequested = true;
            ipeAbortController.abort();
            ipeAbortController = null;
            ipeSetStopButtonsState(false);
            setStatus("已打断当前请求", "#d4726a");
        } else {
            ipeSetStopButtonsState(false);
            setStatus("当前没有进行中的请求", "#888");
        }
    } catch(e) {
        setStatus("打断失败：" + e.message, "#d4726a");
    }
}

/* ============================================================
   🎨 2.26.0 生图提取走流式
   以前整包干等：思考模型、慢中转半天没动静，看不出连没连上，只能对着「正在提取…」干瞪眼；
   有的中转见连接闲着还会半路掐断。现在 stream:true 边收边拼（读流、看门狗跟挂账是同一套）：
   · 状态行按阶段走字、秒数每秒跳：连接中 → 已连上，等模型开口 → 模型思考中，已想 N 字 → 模型输出中，已写 N 字；
   · 预览区的「实况」框边收边显示思考和输出原文，跑完也留着，想看它想了啥随时翻；
   · 开口时限（2.26.1）：N 秒还没写出正文第一个字就掐，自动重来一次，重来还不开口就弹窗劝换模型；开口后只防断流；
   · 中转不认流式、整包 JSON 回来，照整包解析；「流式接收」可以关，关了就是老的整包干等（秒数照跳）。
   ============================================================ */
function ipeImgOpenMs() {
    var sec = Number(cfg().imgOpenTimeout);
    if (!Number.isFinite(sec) || sec <= 0) return 0;
    return Math.max(1, Math.floor(sec)) * 1000;
}
/* 有的中转把思考写进正文开头的 <think>…</think>：这一块算思考，后面才是输出；还没收尾的整段都算思考 */
function ipeSplitThink(text) {
    var s = String(text || "");
    var m = s.match(/^\s*<(think|thinking)\s*>/i);
    if (!m) return { think: "", out: s, open: false };
    var rest = s.slice(m[0].length);
    var cm = rest.match(new RegExp("</" + m[1] + "\\s*>", "i"));
    if (!cm) return { think: rest, out: "", open: true };
    return { think: rest.slice(0, cm.index), out: rest.slice(cm.index + cm[0].length).replace(/^\s+/, ""), open: false };
}

/* 「实况」框：面板和抽屉各一个，只显示最近一次请求——新请求一开始就接管，旧请求晚到的字不再往里写 */
var ipeImgLiveSeq = 0;
var IPE_IMG_LIVE_TAIL = 4000;   // 框里只留最后这么多字，思考再长也不拖慢
function ipeImgLiveTail(s) { s = String(s || ""); return s.length > IPE_IMG_LIVE_TAIL ? "…" + s.slice(-IPE_IMG_LIVE_TAIL) : s; }
function ipeImgLiveSetText(el, text) {
    if (!el || el.textContent === text) return;
    var stick = el.scrollHeight - el.clientHeight - el.scrollTop < 24;   // 人往上翻着看就不把他拽回底部
    el.textContent = text;
    if (stick) el.scrollTop = el.scrollHeight;
}
function ipeImgLiveBegin(title) {
    var seq = ++ipeImgLiveSeq;
    function paint(v) {
        if (seq !== ipeImgLiveSeq) return;
        ["ipe", "iped"].forEach(function(p){
            var box = q("#" + p + "-live"); if (!box) return;
            if (box.style.display === "none") box.style.display = "";
            var t = q("#" + p + "-live-title"); if (t && t.textContent !== title) t.textContent = title;
            var meta = q("#" + p + "-live-meta"); if (meta && meta.textContent !== v.meta) meta.textContent = v.meta;
            box.classList.toggle("ipe-live-done", !!v.done);
            box.classList.toggle("ipe-live-fail", !!v.fail);
            var tw = q("#" + p + "-live-think-wrap"); if (tw) tw.style.display = v.think ? "" : "none";
            ipeImgLiveSetText(q("#" + p + "-live-think"), ipeImgLiveTail(v.think));
            ipeImgLiveSetText(q("#" + p + "-live-out"), ipeImgLiveTail(v.out));
        });
    }
    return { update: paint, end: paint };
}

/* 生图这边所有对副 AI 的请求都走这里：提取、自动提取人物外貌。
   opts.controller：外面给的中止器（「打断请求」按钮用的那个）；opts.title：实况框标题；opts.status：状态行前缀。
   返回剥掉开头 <think> 块之后的正文；用户点打断时原样抛 AbortError，外面据此判「人掐的」不重试。 */
async function ipeImgChat(body, opts) {
    var t0 = Date.now(), ep0 = ""; try { ep0 = cfg().apiEndpoint; } catch(e0) {}
    try {
        var out = await ipeImgChatCore(body, opts);
        ipeLogApi("生图", ep0, body && body.model, t0, "回了 " + String(out || "").length + " 字");
        return out;
    } catch(e) { ipeLogApi("生图", ep0, body && body.model, t0, ipeLogErr(e)); throw e; }
}
async function ipeImgChatCore(body, opts) {
    opts = opts || {};
    var c = cfg();
    var useStream = c.imgStream !== false;
    body.stream = useStream;
    if (!ipeApiTempOk(c.apiEndpoint, body.model)) delete body.temperature;   // 2.28.8 官方直连 + Claude 4.7 起：发了就 400
    ipeApiEffortApply(body, c.apiEndpoint, body.model, c.imgReasoningEffort);   // 2.28.11 思考强度：提取、外貌整理都走这里
    var controller = opts.controller || (typeof AbortController !== "undefined" ? new AbortController() : null);
    /* 2.26.1 开口时限（opts.openLimit，提取用）：从发请求起算 N 秒还没写出正文第一个字就掐——思考、中转心跳都不算数，
       这类「连接活着、就是不出字」的，只看字节的看门狗永远判不死。开口之后不再卡时限，只防中途断流：连续 2N 秒没字节才掐。
       外貌整理不传 openLimit：资料多、要想得久，照 2.26.0 只防断流（N 秒没字节，首字之后放宽到 2N）。 */
    var limitMs = ipeImgOpenMs();
    var deadline = opts.openLimit === true && limitMs > 0 && !!controller;
    var dog = ipeLedgerWatchdog(controller, deadline ? limitMs * 2 : limitMs);
    var opened = false, openFired = false, openTimer = null;
    if (deadline) openTimer = setTimeout(function(){
        if (opened) return;
        openFired = true;
        try { controller.abort(); } catch(e) {}
    }, limitMs);
    function markOpened() {
        if (opened) return;
        opened = true;
        if (openTimer) { clearTimeout(openTimer); openTimer = null; }
        if (deadline) dog.kick();   // 开口了：改成防断流
    }
    var live = ipeImgLiveBegin(opts.title || "🛰 实况");
    var t0 = Date.now(), connected = false, content = "", reasoning = "";
    var REASON_KEEP = 65536, lastPaint = 0, lastStatus = 0;
    function secs() { return Math.max(0, Math.round((Date.now() - t0) / 1000)); }
    /* 还没开口时秒数带上时限：「35 / 120 秒」，看得出还剩多久就掐 */
    function clock() { return secs() + (deadline && !opened ? " / " + Math.round(limitMs / 1000) : "") + " 秒"; }
    function view() {
        var sp = ipeSplitThink(content);
        return { think: reasoning + (reasoning && sp.think ? "\n" : "") + sp.think, out: sp.out,
                 thinkLen: reasoning.length + sp.think.length, outLen: sp.out.trim().length };
    }
    function phase(v) {
        if (!connected) return "连接中";
        if (v.outLen) return "模型输出中，已写 " + v.outLen + " 字";
        if (v.thinkLen) return "模型思考中，已想 " + v.thinkLen + " 字";
        return useStream ? "已连上，等模型开口" : "已连上，等整包回来（流式接收关着）";
    }
    function counts(v) {
        var bits = [];
        if (v.thinkLen) bits.push("思考 " + v.thinkLen + " 字");
        if (v.outLen) bits.push("输出 " + v.outLen + " 字");
        bits.push(secs() + " 秒");
        return bits.join(" · ");
    }
    /* 收流时一个 token 就来一块，最多每 120ms 画一次、状态行每 400ms 写一次；没有新字时每秒照样跳秒数 */
    function paint(force) {
        var now = Date.now();
        if (!force && now - lastPaint < 120) return;
        lastPaint = now;
        var v = view(), ph = phase(v);
        if (opts.status && (force || now - lastStatus >= 400)) { lastStatus = now; setStatus(opts.status + ph + " · " + clock(), "#6ec577"); }
        live.update({ think: v.think, out: v.out, meta: ph + " · " + clock() });
    }
    var ticker = setInterval(function(){ paint(true); }, 1000);
    paint(true);
    try {
        if (!deadline) dog.kick();
        var res = await ipeApiChatFetch(c.apiEndpoint, c.apiKey, body, {
            signal: controller ? controller.signal : undefined, stableLen: opts.stableLen,
            fetcher: function(url, init){ return ipeFetchWithTimeout(url, init, Number(c.requestTimeout || 0)); }
        });
        if (!deadline) dog.kick();
        connected = true; paint(true);
        if (!res.ok) {
            var errRaw = await res.text();
            throw new Error("API " + res.status + "：" + ipeApiErrBody(res.status, errRaw, 220));
        }
        var text = "", finish = "", nativeMeta = null;
        if (useStream) {
            var got = await ipeLedgerReadStream(res, function(){
                if (!deadline) { dog.relax(); dog.kick(); }
                else if (opened) dog.kick();
            }, null, function(piece, rpiece){
                if (piece) content += piece;
                if (rpiece && reasoning.length < REASON_KEEP) reasoning += rpiece;
                if (!opened && piece && ipeSplitThink(content).out.trim()) markOpened();
                paint(false);
            });
            text = got.text; finish = got.finish; nativeMeta = got.native || null;
            if (!content && text) content = text;   // 中转不认流式、整包 JSON 回来：没有逐块的新字，整段一次到
            if (nativeMeta && nativeMeta.thinking && !reasoning) reasoning = nativeMeta.thinking.slice(0, REASON_KEEP);
        } else {
            var raw = await res.text();
            var data;
            try { data = JSON.parse(raw); } catch(e) { throw new Error("API 返回不是 JSON：" + raw.slice(0, 180)); }
            text = parseChatResponse(data); finish = ipeLedgerFinishOf(data);
            content = text;
            try { var rc = data.choices[0].message.reasoning_content; if (typeof rc === "string" && rc.trim() !== text) reasoning = rc.slice(0, REASON_KEEP); } catch(eR) {}
            nativeMeta = ipeNativeMetaOf(data);
            if (nativeMeta && nativeMeta.thinking) reasoning = nativeMeta.thinking.slice(0, REASON_KEEP);
        }
        markOpened();   // 收完了：不管开没开口都不能再掐
        ipeNativeAfter("生图", nativeMeta, finish);   // 2.32.0 原生回复：记用量；官方拒答就在这儿抛
        var sp = ipeSplitThink(text);
        var out = sp.out.trim();
        var f = String(finish || "").toLowerCase();
        /* 老整包那条路（parseChatResponse）在正文空、只有 reasoning_content 时拿它兜底——有的中转把正文塞在那儿。流式照做，被截断的不算 */
        if (!out && !sp.think && !nativeMeta && reasoning.trim() && f !== "length" && f !== "max_tokens") out = reasoning.trim();   // 原生接口的思考摘要不是正文，不顶
        if (!out) {
            var thinkN = reasoning.length + sp.think.length;
            if (f === "length" || f === "max_tokens") throw new Error("模型返回为空，finish_reason=length：输出被截断" + (thinkN ? "（思考已用掉 " + thinkN + " 字）" : "") + "。插件不主动设 max_tokens，请检查中转 / 模型的默认输出上限，或换个不思考的模型。");
            if (sp.open) throw new Error("模型只想没写：<think> 还没收尾就结束了（finish_reason=" + (finish || "无") + "，思考 " + thinkN + " 字）");
            throw new Error("模型返回为空（" + (useStream ? "流式已收完，" : "") + "正文 0 字，finish_reason=" + (finish || "无") + (thinkN ? "，思考 " + thinkN + " 字" : "") + "）");
        }
        var v = view();
        live.end({ think: v.think, out: v.out.trim() ? v.out : out, meta: "✓ 完成 · " + counts(v), done: true });
        return out;
    } catch(e) {
        var err = e, v2 = view(), headline = "✗ 失败";
        if (openFired) {
            var why = !connected ? "连响应都没等到"
                : (v2.thinkLen ? "一直在想，已想 " + v2.thinkLen + " 字，正文一个字没写" : (useStream ? "连上了，但一个字都没写" : "流式接收关着，整包一直没回来"));
            err = new Error("「" + (c.model || "模型") + "」" + Math.round(limitMs / 1000) + " 秒没开口（" + why + "），已掐断");
            err.ipeNoOpen = true;
            headline = "✗ " + Math.round(limitMs / 1000) + " 秒没开口";
        } else if (dog.fired()) {
            err = new Error("提取超时：连续 " + Math.round(dog.currentMs() / 1000) + " 秒没收到模型任何字节，已主动断开。"
                + (useStream ? "连接大概率卡在中转那头，换套 API 预设试试。" : "「流式接收」关着时思考模型整包干等很容易被判死，把它打开。"));
        }
        var userStop = e && e.name === "AbortError" && !dog.fired() && !openFired;
        live.end({ think: v2.think, out: v2.out, meta: (userStop ? "⏹ 已中止" : headline) + " · " + counts(v2), fail: !userStop });
        throw err;
    } finally {
        if (openTimer) { clearTimeout(openTimer); openTimer = null; }
        dog.clear();
        clearInterval(ticker);
    }
}

async function callAPI(text, supplement, lockOverride, statusText, shot) {
    var c = cfg();
    if (!c.apiEndpoint) throw new Error("请先配置 API 地址");
    if (!c.model) throw new Error("请先加载并选择模型");

    ipeUserAbortRequested = false;
    if (typeof AbortController !== "undefined") {
        ipeAbortController = new AbortController();
        ipeSetStopButtonsState(true);
    } else {
        ipeAbortController = null;
    }

    var systemPrompt = ipeGetSystemPromptValue() || c.systemPrompt || "You extract concise visual image-generation descriptions from Chinese roleplay text. Output only the final English Description. Do not think aloud. Do not explain.";

    if (shot) shot.system = systemPrompt;
    var body = {
        model: c.model,
        messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: buildVisionUserPrompt(text, supplement || "", lockOverride, shot) }
        ]
    };
    var imgTemp = ipeCastTemperature();
    if (imgTemp != null) body.temperature = imgTemp;

    // 2.26.0 走流式（stream 由 ipeImgChat 按「流式接收」开关填）：连没连上、在想什么、写了什么，状态行和实况框边收边显示
    return ipeImgChat(body, { controller: ipeAbortController, title: "🎨 提取实况", status: statusText || "", openLimit: true, stableLen: ipeImgLastStableLen });
}

/* ============================================================
   🩺 体检（2.30.0）：现在的状态 + 最近发生了什么
   ripple 在手机上看不到控制台，出了事只能截状态行让人猜；插件里又有不少地方出错了一声不吭。
   这里留一份流水：状态行每换一句、每张报错卡、每次接口请求的结果、几处以前静悄悄退出的地方，都记一笔。
   只留最近 IPE_LOG_MAX 条，存在这台设备的 localStorage 里（Safari 切后台重载页面也还在；不进聊天数据、不进扩展设置，不会引起酒馆存盘）。
   不记 key、不记正文和提示词，只记「哪一楼、干了什么、结果怎样」。
   ============================================================ */
var IPE_LOG_KEY = "ipe-log-v1", IPE_LOG_MAX = 80;
var ipeLogBuf = null, ipeLogTimer = null, ipeLogBound = false;
function ipeLogStore() { try { return (ipeRootWindow() || window).localStorage; } catch(e) { return null; } }
function ipeLogAll() {
    if (ipeLogBuf) return ipeLogBuf;
    ipeLogBuf = [];
    try {
        var raw = ipeLogStore().getItem(IPE_LOG_KEY), arr = raw ? JSON.parse(raw) : [];
        if (Array.isArray(arr)) ipeLogBuf = arr.filter(function(x){ return Array.isArray(x) && x.length >= 3; }).slice(-IPE_LOG_MAX);
    } catch(e) {}
    return ipeLogBuf;
}
function ipeLogFlush() {
    if (ipeLogTimer) { try { clearTimeout(ipeLogTimer); } catch(e) {} ipeLogTimer = null; }
    try { ipeLogStore().setItem(IPE_LOG_KEY, JSON.stringify(ipeLogBuf || [])); return true; } catch(e) { return false; }
}
function ipeLog(kind, text) {
    try {
        var s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
        if (!s) return;
        if (s.length > 220) s = s.slice(0, 220) + "…";
        var buf = ipeLogAll(), last = buf[buf.length - 1];
        if (last && last[1] === kind && last[2] === s) { last[0] = Date.now(); last[3] = (last[3] || 1) + 1; }   // 连着一样的只记一条，记次数
        else buf.push([Date.now(), String(kind || ""), s]);
        if (buf.length > IPE_LOG_MAX) buf.splice(0, buf.length - IPE_LOG_MAX);
        if (!ipeLogTimer) ipeLogTimer = setTimeout(function(){ ipeLogTimer = null; ipeLogFlush(); }, 800);
        if (!ipeLogBound) {
            ipeLogBound = true;
            var w = ipeRootWindow() || window, d = w.document || document;
            w.addEventListener("pagehide", ipeLogFlush);
            d.addEventListener("visibilitychange", function(){ if (d.visibilityState === "hidden") ipeLogFlush(); });
        }
    } catch(e) {}
}
/* 状态行每秒跳的进度（「已想 120 字 · 12 秒」「挂账中…已收 30 字」）不记，不然一次提取就把流水刷满 */
var IPE_LOG_PROGRESS_RE = /(· \d+(?: \/ \d+)? 秒$)|(^挂账中…)|(已[想收写] \d+ 字)/;
function ipeLogStatus(kind, t) {
    var s = String(t == null ? "" : t);
    if (!s.trim() || s === "—" || s === "等待新消息…" || IPE_LOG_PROGRESS_RE.test(s)) return;
    ipeLog(kind, s);
}
function ipeLogHost(endpoint) { return String(endpoint || "").trim().replace(/^https?:\/\//i, "").split(/[\/?#]/)[0] || "（没填地址）"; }
function ipeLogApi(side, endpoint, model, t0, outcome) {
    ipeLog("接口", side + " → " + ipeLogHost(endpoint) + " · " + (model || "没选模型") + "：" + outcome + "，用时 " + (Math.round((Date.now() - t0) / 100) / 10) + " 秒");
}
function ipeLogErr(e) { return (e && e.name === "AbortError") ? "中断了" : "失败：" + String((e && e.message) || e).slice(0, 140); }

/* 体检报告：一页纯文字，能直接复制发给人看。每一行各自兜错，哪一项读不出来就写读不出来，不让整份报告挂掉 */
function ipeDiagReport() {
    var out = [], warn = [];
    var onoff = function(v){ return v ? "开" : "关"; };
    var line = function(label, fn){ var v; try { v = fn(); } catch(e) { v = "（读不出来：" + ((e && e.message) || e) + "）"; } if (v != null && v !== "") out.push(label + "：" + v); };
    var c = {}; try { c = cfg() || {}; } catch(e) {}
    var pad = function(n){ return (n < 10 ? "0" : "") + n; };
    var stamp = function(t){ var d = new Date(t); return pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); };
    out.push("🐚 小海螺体检 · v" + IPE_VERSION);
    out.push("时间：" + stamp(Date.now()));
    out.push("");
    out.push("【现在】");
    var floors = 0; try { floors = ipeFloorNo(); } catch(e) {}
    line("聊天", function(){ return ipeLedgerChatLabel() + "｜楼层 " + floors + (floors ? "（酒馆到 #" + (floors - 1) + "）" : ""); });
    line("这张卡", function(){
        var k = ipeAnchorCardKey(); if (!k) return "没打开角色卡";
        var lk = ipeAnchorLockedItem(), an = ipeGetActiveAnchorItem(), note = ipeLedgerNoteItem(), ord = ipeCardOrderGet();
        return (ipeAnchorCardLabel() || k) + "｜锚点：" + (lk ? "锁「" + lk.name + "」" : "没锁，用「" + ((an && an.name) || "") + "」")
            + "｜本卡要点：" + (note ? "「" + (note.name || "") + "」" + (String(note.value || "").trim() ? "" : "（空的）") : "还没选（不发）")
            + "｜本卡长期指令：" + (ord.trim() ? ord.trim().length + " 字" : "没写");
    });
    line("NPC库", function(){ return ipeNpcDiag(); });
    line("预设绑卡", function(){ return ipeBindDiag(); });
    line("世界书锁", function(){ return ipeWbDiag(); });
    line("生图开关", function(){ return "自动提取 " + onoff(c.enabled) + "｜自动注入 " + onoff(c.autoInject) + "｜开场白也出图 " + onoff(c.imgAutoGreeting !== false) + "｜分层提取 " + onoff(ipeImgLayeredOn()); });
    line("生图进度", function(){
        return (currentIdx >= 0 ? "盯着" + ipeFloorLabel(currentIdx + 1) : "还没定位楼（按钮会盯最后一条 AI 楼）")
            + "｜正在提取 " + (processing ? "是" : "否") + "｜排着自动提取 " + (pendingAutoIdx >= 0 ? "是" : "否") + "｜等着自动重试 " + (ipeRetryTimer ? "是" : "否");
    });
    line("生图接口", function(){
        var it = ipeGetActiveApiProfileItem() || {};
        if (!String(it.endpoint || "").trim()) warn.push("生图的 API 地址没填（生图页 → API 配置）");
        else if (!String(it.model || "").trim()) warn.push("生图的 API 没选模型（生图页 → API 配置 → 加载模型）");
        return "「" + (it.name || "") + "」" + ipeLogHost(it.endpoint) + " · " + (it.model || "没选模型") + "｜key " + (it.key ? "已填" : "没填")
            + (ipeIsAnthropicOfficial(it.endpoint) ? "｜A 社官方直连（" + (c.anthropicNative === true ? "原生接口" : "兼容层") + "）" : "") + "｜流式 " + onoff(c.imgStream !== false)
            + "｜思考强度 " + (c.imgReasoningEffort || "自动") + "｜温度 " + (c.imgTemperature === "" || c.imgTemperature == null ? "不发" : c.imgTemperature);
    });
    line("画风模板", function(){
        var it = ipeGetActiveTemplateItem() || {}, blk = ipeGetCommonBlock(ipeCommonInUseId());
        var raw = ipeGetTemplateValue() || c.baseTemplate || IPE_DEFAULT_IMAGE_TEMPLATE;   // 跟 buildInjectTag 同一个取法：预设是空的就用默认模板
        var phs = String(raw).match(IPE_IMG_TPL_PH_RE) || [];
        if (!phs.length) warn.push("画风模板「" + (it.name || "") + "」里一个占位符都没有（{Description} 之类），描述会直接接在模板后面");
        return "「" + (it.name || "") + "」" + ipeCardLockNote("tpl") + "｜公共块：" + (blk ? "「" + (blk.name || "") + "」" : "不挂") + ipeCardLockNote("common") + "｜占位符：" + (phs.length ? phs.filter(function(x, i){ return phs.indexOf(x) === i; }).join(" ") : "没有");
    });
    line("盲盒", function(){ return ipeGachaDiag(); });
    line("提取规则 / 系统提示", function(){ return "「" + ((ipeGetActiveRuleItem() || {}).name || "") + "」" + ipeCardLockNote("rule") + " /「" + ((ipeGetActiveSystemPromptItem() || {}).name || "") + "」"; });
    line("正文标签", function(){
        var tags = ipeBodyTagNames(), chat = ctx().chat || [], i = -1;
        for (var k = chat.length - 1; k >= 0; k--) { if (chat[k] && !chat[k].is_user && chat[k].is_system !== true) { i = k; break; } }
        if (!tags.length) return "没设（整楼都当正文）";
        if (i < 0) return tags.join(" / ") + "｜这个聊天还没有 AI 楼";
        var un = ipeFloorUnfinished(chat[i], i);
        if (un) warn.push("最后一条 AI 楼（酒馆 #" + i + "）" + un + "：自动提取、自动挂账会先不跑");
        var sc = ipeBodyTagScan(String(chat[i].mes || ""), tags);
        return tags.join(" / ") + "｜最后一条 AI 楼（酒馆 #" + i + "）里" + (sc.found ? (sc.unclosed ? "找到了，但没收尾" : "找到了") : "没找到（这楼按整楼取）");
    });
    var st = null; try { st = ipeLedgerRead(); } catch(e) {}
    line("挂账开关", function(){
        var on = c.ledgerEpEnabled !== false;
        if (!on && st && String(st.current || "").trim()) warn.push("贴耳注入关着：账本有内容，但主 AI 读不到");
        if (c.ledgerAutoRun !== true && c.ledgerAutoOffReason) warn.push("自动挂账是插件自己关掉的（连着失败），换好 API 再打开");
        return "自动挂账 " + onoff(c.ledgerAutoRun === true) + "｜开场白也挂 " + onoff(c.ledgerAutoGreeting !== false)
            + "｜重 roll 不带本轮必须 " + onoff(c.ledgerRerollTrim === true) + "（关键词 " + ipeLedgerRerollKw() + "）"
            + "｜贴耳 " + onoff(on) + "（深度 " + ipeLedgerEpDepth() + "）｜楼里显示账本 " + onoff(c.ledgerInlineShow !== false);
    });
    line("挂账进度", function(){
        if (!st) return "读不到账本";
        var has = String(st.current || "").trim();
        var live = ""; try { var bag = ctx().extensionPrompts || {}, e = bag[IPE_LEDGER_EP_KEY]; live = String((e && e.value != null) ? e.value : (e || "")); } catch(e2) {}
        if (has && st.lastFloor > floors) warn.push("账本记到的楼号（" + st.lastFloor + "）比现在的楼数（" + floors + "）大：有楼删了还没对账，点一下「对账」或再发一条");
        return (has ? "账本记到" + ipeFloorLabel(st.lastFloor) + "，" + has.length + " 字" : "账本是空的") + "｜历史 " + ((st.versions || []).length) + " 份"
            + "｜贴给主 AI 的 " + live.length + " 字｜正在挂账 " + (ipeLedgerBusy ? "是" : "否") + "｜连着失败 " + ipeLedgerFailStreak + " 次";
    });
    line("挂账接口", function(){
        var it = ipeLedgerApiItem();
        if (!it) { if (c.ledgerAutoRun === true) warn.push("自动挂账开着，但没选挂账用哪套 API（挂账页 → 副 AI 连接）"); return "还没选"; }
        if (!String(it.model || "").trim()) warn.push("挂账用的那套 API 没选模型");
        return "「" + (it.name || "") + "」" + ipeLogHost(it.endpoint) + " · " + (it.model || "没选模型") + "｜key " + (it.key ? "已填" : "没填")
            + (ipeIsAnthropicOfficial(it.endpoint) ? "｜A 社官方直连（" + (c.anthropicNative === true ? "原生接口" : "兼容层") + "）" : "") + "｜流式 " + onoff(c.ledgerStream !== false)
            + "｜思考强度 " + (c.ledgerReasoningEffort || "自动") + "｜输出上限 " + (Number(c.ledgerMaxTokens) > 0 ? c.ledgerMaxTokens : "不发");
    });
    line("挂账规则", function(){ return "「" + (ipePresetItem.apply(null, LP).name || "") + "」" + ipeCardLockNote("lrule"); });
    /* 2.38.1 酒馆主题给普通按钮加了什么效果：放一颗不归小海螺管的探针按钮量一下就拿掉。
       抽屉展开时按钮在 iPhone 上不显示，多半就是这些（模糊 / 滤镜 / 动画各占一个合成层，WebKit 偶尔漏画） */
    line("酒馆主题给按钮加的效果", function(){
        var d = ipeRootDocument(), dr = q("#ipe-drawer"), host = (dr && dr.parentNode) || d.body;
        if (!host) return "";
        var b = d.createElement("input"); b.type = "button"; b.className = "menu_button ipe-probe-btn"; b.value = "x";
        b.style.cssText = "position:absolute;left:-9999px;top:0;pointer-events:none";
        host.appendChild(b);
        try {
            var cs = (d.defaultView || window).getComputedStyle(b), pick = function(v){ v = String(v == null ? "" : v).trim(); return v || "无"; };
            var blur = pick(cs.backdropFilter || cs.webkitBackdropFilter || cs.getPropertyValue("-webkit-backdrop-filter")).replace(/^none$/, "无");
            var flt = pick(cs.filter).replace(/^none$/, "无"), ani = pick(cs.animationName).replace(/^none$/, "无");
            var tr = pick(cs.transitionProperty) + " " + pick(cs.transitionDuration);
            if (blur !== "无" || flt !== "无" || ani !== "无") warn.push("酒馆主题给按钮加了" + [blur !== "无" ? "模糊" : "", flt !== "无" ? "滤镜" : "", ani !== "无" ? "动画" : ""].filter(Boolean).join("、") + "：iPhone 上抽屉刚展开时这类按钮可能不显示、碰一下才出来。小海螺自己的抽屉按钮 2.38.1 起不吃这些效果");
            return "模糊 " + blur + "｜滤镜 " + flt + "｜过渡 " + tr + "｜动画 " + ani + "｜透明度 " + pick(cs.opacity);
        } finally { try { host.removeChild(b); } catch(eR) {} }
    });
    if (c.enabled === false) warn.push("自动提取关着：收到新楼不会自动出图（要的话在生图页最上面打开）");
    if (!ipeLogStore()) warn.push("这个浏览器不让存本地数据：下面的记录页面一刷新就没了");
    out.push("");
    out.push("【可能有问题的地方】");
    if (warn.length) warn.forEach(function(x){ out.push("- " + x); }); else out.push("（没发现明显问题）");
    out.push("");
    var log = ipeLogAll().slice(-50).reverse();
    out.push("【最近发生了什么】新的在上，最多 50 条");
    if (!log.length) out.push("（还没有记录）");
    log.forEach(function(x){ out.push(stamp(x[0]) + " " + x[1] + "｜" + x[2] + (x[3] > 1 ? "（×" + x[3] + "）" : "")); });
    return out.join("\n");
}
/* 借「⤢ 放大编辑」那个全屏弹层显示（手机上各种层级的坑它都踩过了），只读；「复制」是弹层自带的，这里再放一颗清记录的「清空」 */
function ipeDiagOpen() {
    var d = ipeRootDocument();
    var ta = d.createElement("textarea");
    ta.id = "ipe-diag-text"; ta.readOnly = true; ta.value = ipeDiagReport();
    ipeZoomOpen(ta);
    var ov = d.getElementById("ipe-zoom-overlay"); if (!ov) return false;
    var head = ov.querySelector(".ipe-zoom-head"), close = ov.querySelector(".ipe-zoom-close"), big = ov.querySelector(".ipe-zoom-ta"), count = ov.querySelector(".ipe-zoom-count");
    if (count) count.style.display = "none";
    head.style.flexWrap = "wrap";
    var mk = function(cls, text, fn){
        var b = d.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text;
        b.style.cssText = close.style.cssText; b.addEventListener("click", function(){ fn(b); });
        head.insertBefore(b, close); return b;
    };
    var cp = ov.querySelector(".ipe-zoom-copy");   // 2.34.0 「复制」放大编辑框自己带了，这里只认领一下
    if (cp) cp.classList.add("ipe-diag-copy");
    mk("ipe-diag-clear", "清空", function(b){ ipeLogBuf = []; ipeLogFlush(); big.value = ipeDiagReport(); b.textContent = "已清空"; setTimeout(function(){ b.textContent = "清空"; }, 1500); });
    close.textContent = "关闭";
    big.style.fontSize = "13px"; big.style.lineHeight = "1.55";
    setTimeout(function(){ try { big.setSelectionRange(0, 0); big.scrollTop = 0; big.blur(); } catch(e) {} }, 80);   // 放大编辑默认跳到末尾，报告要从头看
    return true;
}

/* 2.39.0 状态行的「语气」：代码一直按颜色给状态行上色（#6ec577 正常 / 成功、#d4726a 出错、#c9a227 等待 / 提醒），
   但面板的皮肤把字色统一盖掉了，失败和完成长得一样。这里把颜色翻成一个标记写在元素上，样式认标记，九套皮肤各画各的 */
function ipeStatusTone(color) {
    var c = String(color || "").trim().toLowerCase();
    if (c === "#d4726a") return "err";
    if (c === "#c9a227") return "warn";
    if (c === "#6ec577" || c === "#62c073") return "ok";
    return "";
}
function ipeStatusPaint(e, t, color) {
    e.textContent = t; e.style.color = color || "";
    var tone = ipeStatusTone(color);
    if (tone) e.setAttribute("data-ipe-tone", tone); else e.removeAttribute("data-ipe-tone");
}
function setStatus(t, color) {
    ["#ipe-status","#iped-status"].forEach(function(id){
        var e = q(id); if (e) ipeStatusPaint(e, t, color);
    });
    ipeLogStatus("生图", t);
}
function setPreview(t) {
    ["#ipe-preview-text","#iped-preview-text"].forEach(function(id){
        var e = q(id); if(e){e.value=t;e.disabled=false;}
    });
}
function setBtns(r, j) {
    ["ipe","iped"].forEach(function(p){
        var br=q("#"+p+"-btn-reroll"),bj=q("#"+p+"-btn-inject");
        if(br)br.disabled=!r; if(bj)bj.disabled=!j;
    });
    ipeSetStopButtonsState(!!ipeAbortController);
}

function ipeClearApiRetry() {
    if (ipeRetryTimer) {
        try { clearTimeout(ipeRetryTimer); } catch(e) {}
        ipeRetryTimer = null;
    }
}

function ipeErrorText(e) {
    if (!e) return "未知错误";
    var msg = String(e.message || e || "未知错误");
    if (e.name === "AbortError" && !ipeUserAbortRequested) {
        msg = "请求超时或连接被中止";
    }
    return msg;
}

function ipeIsConfigError(e) {
    var msg = ipeErrorText(e);
    return msg.indexOf("请先配置 API 地址") >= 0 || msg.indexOf("请先加载并选择模型") >= 0;
}

function ipeShouldRetryApiError(e, userAbort) {
    if (userAbort) return false;
    if (e && e.ipeRefusal) return false;   // 2.32.0 官方拒答：同样的内容重发还是被拦
    if (ipeIsConfigError(e)) return false;
    return true;
}

/* ============================================================
   🐚 通知卡（2.12.2）
   toastr 那块红是酒馆的默认皮，跟小海螺一点不搭。报错也要好看：
   开灯是雾蓝米霜、关灯是深色玻璃，错误只用一条莫兰迪砖红细边，不整块糊红。
   sticky 的带「知道了」按钮常驻；不 sticky 的底下一条细线走完自己收起，
   鼠标放上去暂停。最多叠 4 张，老的非常驻先走。关键样式全内联，不吃 CSS 缓存的亏。
   ============================================================ */
/* 卡片上的动作按钮（如「重新打开自动挂账」）：点了先干活再关卡 */
function ipeNoticeActionsHTML(opts, accent, pad, fs) {
    var acts = (opts && Array.isArray(opts.actions)) ? opts.actions : [];
    var h = "";
    for (var i = 0; i < acts.length; i++) {
        var a = acts[i]; if (!a || !a.label) continue;
        h += '<button type="button" class="ipe-notice-act" data-ipe-act="' + i + '" style="padding:' + pad + ';border-radius:9px;border:1px solid ' + accent + ';background:' + accent + ';color:#fff;font-size:' + fs + ';cursor:pointer;font-family:inherit;font-weight:600">' + String(a.label).replace(/[<>&]/g, "") + '</button>';
    }
    return h;
}
function ipeNoticeBindActions(root, opts, closeFn) {
    try {
        var acts = (opts && Array.isArray(opts.actions)) ? opts.actions : [];
        var btns = root.querySelectorAll(".ipe-notice-act");
        for (var i = 0; i < btns.length; i++) (function(b){
            var a = acts[Number(b.getAttribute("data-ipe-act"))];
            b.addEventListener("click", function(){ try { if (a && typeof a.onClick === "function") a.onClick(); } catch(e) {} closeFn(); });
        })(btns[i]);
    } catch(e) {}
}

/* 浮层挂哪儿：挂 <html>，不挂 body。
   实测（2.12.5 自检）：某些酒馆环境里 body 被加了 transform / filter，fixed 元素就不再以屏幕为参照，
   而是以 body 的盒子为参照，body 高度又是 0，于是 bottom:88px 算出来在屏幕上方 -88px。
   放大编辑框第一次塌成顶上一条灰也是它。<html> 没人动，挂那儿 fixed 才是真 fixed。 */
function ipeOverlayHost(d) {
    d = d || ipeRootDocument();
    return d.documentElement || d.body;
}
/* 保险：挂完量一下，真飞出屏幕就用 visualViewport 算像素 top 硬摆回来 */
function ipeNoticeFixPosition(st) {
    try {
        if (!st || !st.getBoundingClientRect) return;
        var rw = ipeRootWindow() || window;
        var vv = rw.visualViewport;
        var vh = (vv && vv.height) || rw.innerHeight || 0;
        var vtop = (vv && vv.offsetTop) || 0;
        if (!vh) return;
        var rc = st.getBoundingClientRect();
        var off = rc.height > 0 && (rc.top < vtop || rc.top > vtop + vh - 60);
        if (!off && !st.__ipePinned) return;
        var top = vtop + 14;
        st.style.setProperty("bottom", "auto", "important");
        st.style.setProperty("top", Math.round(top) + "px", "important");
        st.__ipePinned = true;
    } catch(e) {}
}

function ipeNoticeStack() {
    var d = ipeRootDocument();
    var st = d.getElementById("ipe-notice-stack");
    if (st) return st;
    st = d.createElement("div"); st.id = "ipe-notice-stack";
    /* 贴顶不贴底（照小红霞的做法）：body 被加 transform 时 fixed 以 body 盒子为参照、body 高 0，
       bottom:88px 会算到屏幕上方；top:22px 不管参照是谁都落在屏幕顶部 22px。 */
    /* 水平居中（群友要求）：left:50% + translateX(-50%)，跟系统通知一个位置，也不挡右上角 */
    st.style.cssText = "position:fixed;left:50%;right:auto;top:22px;bottom:auto;width:min(280px,calc(100vw - 28px));display:flex;flex-direction:column;gap:6px;pointer-events:none;margin:0;padding:0";
    /* 面板被强制 translateZ(0) 走了独立合成层；WebKit 上非合成层的浮层有时会被合成层盖住、不认 z-index。
       通知栈同样开合成层，跟面板站到同一条起跑线上。 */
    try { st.style.setProperty("z-index", "2147483647", "important"); } catch(e) {}
    try { st.style.setProperty("transform", "translateX(-50%) translateZ(0)", "important"); st.style.setProperty("will-change", "transform", "important"); st.style.setProperty("visibility", "visible", "important"); st.style.setProperty("display", "flex", "important"); } catch(e) {}
    try { var rw = ipeRootWindow(); if (rw && rw.innerWidth && rw.innerWidth <= 480) { st.style.width = "min(240px,calc(100vw - 24px))"; st.style.top = "12px"; } } catch(e) {}
    ipeOverlayHost(d).appendChild(st);
    try {
        var rw2 = ipeRootWindow() || window;
        if (rw2.visualViewport && !rw2.__ipeNoticeVVBound) {
            rw2.__ipeNoticeVVBound = true;
            var re = function(){ var s2 = d.getElementById("ipe-notice-stack"); if (s2) ipeNoticeFixPosition(s2); };
            rw2.visualViewport.addEventListener("resize", re); rw2.visualViewport.addEventListener("scroll", re);
        }
    } catch(e) {}
    return st;
}

function ipeNotice(opts) {
    opts = opts || {};
    try { ipeLog("弹卡", String(opts.title || "") + (opts.body ? "｜" + String(opts.body) : "")); } catch(eLg) {}
    var kind = opts.kind || "error";                       // error | ok | info
    var sticky = opts.sticky === true;
    var ms = Number(opts.timeout) || (kind === "error" ? 9000 : 6000);
    var mist = false; try { mist = ipeThemeLight(); } catch(e) {}
    var d = ipeRootDocument();
    var stack = ipeNoticeStack();

    var accent = kind === "error" ? (mist ? "#B8756C" : "#D9A19A")
               : kind === "ok"    ? (mist ? "#7C93A6" : "#9CC5B0")
               :                    (mist ? "#7C93A6" : "#A9BDD3");
    var bg  = mist ? "linear-gradient(168deg, rgba(247,248,250,.98) 0%, rgba(236,240,244,.98) 100%)" : "rgba(30,31,36,.94)";
    var fg  = mist ? "#4A5662" : "#e2e2e2";
    var sub = mist ? "#6b7a88" : "#b0b0b0";
    var bd  = mist ? "rgba(140,156,172,.30)" : "rgba(255,255,255,.10)";

    var card = d.createElement("div");
    card.className = "ipe-notice ipe-notice-" + kind + (mist ? " ipe-mist" : "") + " ipe-skin-" + ipeThemeCurrent();
    card.setAttribute("role", "alert");
    card.setAttribute("data-ipe-sticky", sticky ? "1" : "0");
    card.style.cssText = "pointer-events:auto;position:relative;overflow:hidden;border-radius:10px;border:1px solid " + bd
        + ";border-left:3px solid " + accent + ";background:" + bg + ";color:" + fg
        + ";box-shadow:0 8px 24px rgba(0,0,0," + (mist ? ".14" : ".40") + ");font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;font-size:11.5px;line-height:1.4;padding:7px 9px 6px"
        + ";opacity:1;visibility:visible;display:block;max-width:100%;box-sizing:border-box";
    /* 不用 backdrop-filter、不用 JS 定时把 opacity 从 0 拉到 1：iOS WebKit 对「毛玻璃 + 淡入」偶发不上屏，
       卡片就存在于 DOM 却看不见。入场动画交给 style.css 的 .ipe-notice 关键帧，CSS 缺了也只是没动画。 */
    card.innerHTML =
        '<div style="display:flex;align-items:flex-start;gap:6px">'
      +   '<span style="font-size:12px;line-height:1.3;flex:none">' + (opts.icon || "🐚") + '</span>'
      +   '<div style="flex:1;min-width:0">'
      +     '<div class="ipe-notice-title" style="font-weight:600;font-size:12px;color:' + fg + ';-webkit-text-fill-color:' + fg + '"></div>'
      +     '<div class="ipe-notice-body" style="margin-top:3px;white-space:pre-wrap;word-break:break-word;color:' + sub + ';-webkit-text-fill-color:' + sub + ';max-height:96px;overflow:auto;-webkit-overflow-scrolling:touch"></div>'
      +   '</div>'
      +   '<button type="button" class="ipe-notice-x" aria-label="关闭" style="flex:none;border:0;background:transparent;color:' + sub + ';font-size:16px;line-height:1;cursor:pointer;padding:0 2px;margin:-2px -4px 0 0;font-family:inherit">×</button>'
      + '</div>'
      + (sticky
          ? '<div style="display:flex;justify-content:flex-end;gap:6px;margin-top:6px;flex-wrap:wrap">' + ipeNoticeActionsHTML(opts, accent, "3px 10px", "11.5px") + '<button type="button" class="ipe-notice-ok" style="padding:3px 10px;border-radius:7px;border:1px solid ' + accent + ';background:transparent;color:' + accent + ';font-size:11.5px;cursor:pointer;font-family:inherit;line-height:1.5">知道了</button></div>'
          : '<div class="ipe-notice-bar" style="position:absolute;left:0;bottom:0;height:2px;width:100%;background:' + accent + ';opacity:.55;transform-origin:left center;transform:scaleX(1)"></div>');
    card.querySelector(".ipe-notice-title").textContent = opts.title || "小海螺";
    card.querySelector(".ipe-notice-body").textContent  = opts.body  || "";

    var closed = false;
    function close() {
        if (closed) return; closed = true;
        if (card.__ipeTimer) { clearTimeout(card.__ipeTimer); card.__ipeTimer = null; }
        try { if (card.__ipeMirror && card.__ipeMirror.parentNode) card.__ipeMirror.parentNode.removeChild(card.__ipeMirror); } catch(e) {}
        try { card.style.transition = "opacity .18s ease, transform .18s ease"; card.style.opacity = "0"; card.style.transform = "translateY(8px)"; } catch(e) {}
        setTimeout(function(){ try { if (card.parentNode) card.parentNode.removeChild(card); } catch(e) {} }, 200);
    }
    card.__ipeClose = close;
    card.querySelector(".ipe-notice-x").addEventListener("click", close);
    var okb = card.querySelector(".ipe-notice-ok"); if (okb) okb.addEventListener("click", close);
    ipeNoticeBindActions(card, opts, close);

    stack.appendChild(card);
    ipeNoticeFixPosition(stack);
    /* 自检：挂上去之后量一下。量得到就只有这一张卡；量不到（尺寸为零 / 飞出屏幕）才在面板里补一条镜像横幅，
       别让人正常情况下看见两份。 */
    var bad = true;
    try {
        var rc = card.getBoundingClientRect ? card.getBoundingClientRect() : null;
        var rw3 = ipeRootWindow();
        var vh3 = (rw3 && rw3.innerHeight) || 0;
        bad = !rc || rc.width < 10 || rc.height < 10 || (vh3 && (rc.bottom < 0 || rc.top > vh3));
        if (typeof console !== "undefined") console.log("[IPE] 通知卡", bad ? "⚠ 浮层不可见（已在面板内镜像）" : "✓ 浮层可见", { title: opts.title, rect: rc ? { top: Math.round(rc.top), left: Math.round(rc.left), w: Math.round(rc.width), h: Math.round(rc.height) } : null, doc: d === document ? "self" : "top" });
    } catch(e) {}
    if (bad) ipeNoticeMirror(card, opts, accent, close);

    if (!sticky) {
        var bar = card.querySelector(".ipe-notice-bar");
        function arm(dur) {
            try { if (bar) { bar.style.transition = "none"; bar.style.transform = "scaleX(1)"; } } catch(e) {}
            setTimeout(function(){ try { if (bar) { bar.style.transition = "transform " + dur + "ms linear"; bar.style.transform = "scaleX(0)"; } } catch(e) {} }, 30);
            card.__ipeTimer = setTimeout(close, dur);
        }
        arm(ms);
        card.addEventListener("mouseenter", function(){ if (card.__ipeTimer) { clearTimeout(card.__ipeTimer); card.__ipeTimer = null; } try { if (bar) { bar.style.transition = "none"; bar.style.transform = "scaleX(1)"; } } catch(e) {} });
        card.addEventListener("mouseleave", function(){ if (!closed && !card.__ipeTimer) arm(3000); });
    }
    // 最多叠 4 张：老的、非常驻的先走
    try {
        var all = stack.querySelectorAll(".ipe-notice");
        for (var i = 0; i < all.length - 4; i++) if (all[i].getAttribute("data-ipe-sticky") !== "1" && all[i].__ipeClose) all[i].__ipeClose();
    } catch(e) {}
    return card;
}

/* 面板内镜像：浮层卡不管因为什么原因看不见（层级、WebKit 不上屏、被别的插件盖住），
   面板里那条横幅一定看得见——人报错的时候眼睛就在面板上。浮层关了镜像跟着关，反之亦然。 */
function ipeNoticeMirror(card, opts, accent, closeAll) {
    try {
        var hosts = [];
        var panel = q("#ipe-panel .ipe-sections"); if (panel) hosts.push(panel);
        var drawer = q("#ipe-drawer .inline-drawer-content"); if (drawer) hosts.push(drawer);
        if (!hosts.length) return;
        var host = hosts[0];
        var mist = false; try { mist = ipeThemeLight(); } catch(e) {}
        var m = host.ownerDocument.createElement("div");
        m.className = "ipe-notice-mirror";
        m.setAttribute("data-ipe-sticky", card.getAttribute("data-ipe-sticky"));
        m.style.cssText = "margin:8px 12px 2px;padding:10px 12px;border-radius:12px;border:1px solid " + (mist ? "rgba(140,156,172,.30)" : "rgba(255,255,255,.10)")
            + ";border-left:3px solid " + accent + ";background:" + (mist ? "rgba(255,255,255,.70)" : "rgba(255,255,255,.05)") + ";color:" + (mist ? "#4A5662" : "#dedede")
            + ";font-size:12.5px;line-height:1.5;display:block";
        m.innerHTML = '<div style="display:flex;align-items:flex-start;gap:8px">'
            + '<span style="flex:none">' + (opts.icon || "🐚") + '</span>'
            + '<div style="flex:1;min-width:0"><div class="ipe-notice-title" style="font-weight:600;-webkit-text-fill-color:currentColor"></div><div class="ipe-notice-body" style="margin-top:3px;white-space:pre-wrap;word-break:break-word;opacity:.85;-webkit-text-fill-color:currentColor"></div></div>'
            + '<button type="button" class="ipe-notice-x" aria-label="关闭" style="flex:none;border:0;background:transparent;color:inherit;opacity:.7;font-size:16px;line-height:1;cursor:pointer;padding:0 2px;font-family:inherit">×</button></div>'
            + (opts.sticky === true ? '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;flex-wrap:wrap">' + ipeNoticeActionsHTML(opts, accent, "5px 14px", "12px") + '<button type="button" class="ipe-notice-ok" style="padding:5px 14px;border-radius:9px;border:1px solid ' + accent + ';background:transparent;color:' + accent + ';font-size:12px;cursor:pointer;font-family:inherit">知道了</button></div>' : '');
        m.querySelector(".ipe-notice-title").textContent = opts.title || "小海螺";
        m.querySelector(".ipe-notice-body").textContent = opts.body || "";
        m.querySelector(".ipe-notice-x").addEventListener("click", closeAll);
        var okb = m.querySelector(".ipe-notice-ok"); if (okb) okb.addEventListener("click", closeAll);
        ipeNoticeBindActions(m, opts, closeAll);
        host.insertBefore(m, host.firstChild);
        card.__ipeMirror = m;
        // 镜像也最多 4 条
        var all = host.querySelectorAll(".ipe-notice-mirror");
        for (var i = all.length - 1; i >= 4; i--) if (all[i].getAttribute("data-ipe-sticky") !== "1" && all[i].parentNode) all[i].parentNode.removeChild(all[i]);
    } catch(e) {}
}

/* 让用户不用真把 API 弄坏就能看一眼报错卡长什么样、在哪儿出现 */
function ipeNoticeDemo() {
    var card = ipeShowApiFailurePopup("演示用，账本没有任何变化。真出错时就长这样：常驻不消失，点「知道了」才走。", false,
        { sticky: true, title: "挂账失败 · 账本还是上一份（演示）" });
    /* 自检报告写进卡片正文（镜像里也能读到）：浮层到底在哪、多大、哪个文档、算出来的样式是什么 */
    setTimeout(function(){
        try {
            var d = ipeRootDocument(), rw = ipeRootWindow() || window;
            var st = d.getElementById("ipe-notice-stack");
            var cs = (card && (d.defaultView || rw).getComputedStyle) ? (d.defaultView || rw).getComputedStyle(card) : null;
            var ss = (st && (d.defaultView || rw).getComputedStyle) ? (d.defaultView || rw).getComputedStyle(st) : null;
            var rc = card && card.getBoundingClientRect ? card.getBoundingClientRect() : null;
            var rs = st && st.getBoundingClientRect ? st.getBoundingClientRect() : null;
            var vv = rw.visualViewport;
            var pnl = q("#ipe-panel"); var rp = pnl && pnl.getBoundingClientRect ? pnl.getBoundingClientRect() : null;
            function r4(x){ return x ? Math.round(x.left) + "," + Math.round(x.top) + " " + Math.round(x.width) + "×" + Math.round(x.height) : "无"; }
            var lines = [
                "—— 自检 v" + IPE_VERSION + " ——",
                "文档: " + (d === document ? "本页" : "顶层") + "　栈父级: " + (st && st.parentNode ? st.parentNode.tagName : "无") + (st && st.__ipePinned ? "（已用像素钉住）" : "") + "　卡片在DOM: " + (card && card.isConnected ? "是" : "否"),
                "视口: " + rw.innerWidth + "×" + rw.innerHeight + (vv ? "　visualViewport: " + Math.round(vv.width) + "×" + Math.round(vv.height) + " @" + Math.round(vv.offsetLeft) + "," + Math.round(vv.offsetTop) : ""),
                "栈 rect: " + r4(rs) + "　卡 rect: " + r4(rc) + "　面板 rect: " + r4(rp),
                ss ? ("栈样式: pos=" + ss.position + " z=" + ss.zIndex + " disp=" + ss.display + " vis=" + ss.visibility + " op=" + ss.opacity + " bottom=" + ss.bottom + " top=" + ss.top) : "栈样式: 拿不到",
                cs ? ("卡样式: disp=" + cs.display + " vis=" + cs.visibility + " op=" + cs.opacity + " bg=" + cs.backgroundColor) : "卡样式: 拿不到"
            ];
            var txt = lines.join("\n");
            // 自检只进控制台；只有浮层没量到（走了镜像）时才把报告写进镜像正文，方便截图给开发者
            if (card && card.__ipeMirror) { var b = card.__ipeMirror.querySelector(".ipe-notice-body"); if (b) b.textContent += "\n\n" + txt; }
            if (typeof console !== "undefined") console.log("[IPE] 通知卡自检\n" + txt);
        } catch(e) {}
    }, 120);
}

/* opts.sticky：不自动消失，必须手点。挂账失败用这个——
   人若没看见弹窗就以为账挂上了，剧情接着走、账本却停在上一楼。
   生图失败不用：它有自动重试，常驻反而吵。 */
function ipeShowApiFailurePopup(msg, willRetry, opts) {
    opts = opts || {};
    var title = opts.title || "小海螺 · 请求失败";
    var body = msg || "API 暂时不可用。";
    if (willRetry) body += "\n10 秒后自动重试一次。";
    try {
        return ipeNotice({ kind: "error", title: title, body: body, sticky: opts.sticky === true });
    } catch(e) {
        try { alert(title + "\n" + body); } catch(_) {}
    }
}

/* 2.26.1 err.ipeNoOpen = 超过开口时限一个字没写：第一次不弹窗，状态行说一声就重来；重来还不开口，弹常驻窗点名这个模型、劝换一个 */
function ipeScheduleApiRetry(text, supplement, autoInjectNow, targetIdx, retryAttempt, msg, lockOverride, err) {
    ipeClearApiRetry();
    retryAttempt = Number(retryAttempt || 0);
    var noOpen = !!(err && err.ipeNoOpen);
    if (retryAttempt >= 1) {
        if (noOpen) {
            ipeShowApiFailurePopup(msg + "。\n自动重来了一次，还是一个字不写：这个模型 / 中转这会儿基本不可用，先换个 API 预设或模型吧。\n真想多等：API 配置里把「开口时限」调大（0 = 不限）。", false, { title: "🐚 这个模型这会儿 gg 了", sticky: true });
            return;
        }
        ipeShowApiFailurePopup(msg + "\n自动重试仍失败，请检查 API 预设、余额、模型或中转状态。", false);
        return;
    }

    if (noOpen) {
        setStatus(msg + "，10 秒后自动重来一次…", "#c9a227");
    } else {
        ipeShowApiFailurePopup(msg, true);
        setStatus("API 请求失败，10 秒后自动重试一次…", "#d4726a");
    }

    var retryInput = ipeImgTarget((typeof targetIdx === "number" ? targetIdx : currentIdx) + 1);
    var retryChat = ipeChatKey();   // 2.29.10 这 10 秒里换了聊天就不重试
    ipeRetryTimer = setTimeout(function(){
        ipeRetryTimer = null;
        try {
            if (ipeChatKey() !== retryChat) {
                setStatus("自动重试已取消：已经换了聊天", "#888");
                return;
            }
            if (!cfg().enabled) {
                setStatus("自动重试已取消：自动提取关了", "#888");
                return;
            }
            if (processing) {
                setStatus("自动重试已取消：当前已有新请求进行中", "#888");
                return;
            }
            if (!ipeImgCurrent(retryInput)) {
                setStatus("自动重试已取消：这一楼已变化", "#888"); return;
            }
            if (autoInjectNow && typeof targetIdx === "number") {
                var c = ctx();
                var target = c && c.chat ? c.chat[targetIdx] : null;
                if (!target || target.is_user) {
                    setStatus("自动重试已取消：目标消息不存在", "#888");
                    return;
                }
                // 这 10 秒里要是 swipe / 重roll / 手改了这一楼，正文已经不是当初那份——
                // 再把旧描述注进新 swipe 就是张冠李戴。楼变了就不补注了。
                if (!ipeImgSameSource(String(text || ""), String(target.mes || ""))) {
                    setStatus("自动重试已取消：这一楼内容已变化（swipe/重roll/编辑）", "#888");
                    return;
                }
            }
            setStatus("正在自动重试 API 请求…", "#6ec577");
            runExtract(text, supplement || "", autoInjectNow, targetIdx, retryAttempt + 1, lockOverride);
        } catch(e) {
            setStatus("自动重试启动失败：" + e.message, "#d4726a");
        }
    }, 10000);
}

function createUI() {
    createChatQuickButton();
    createPanel();
    createDrawer();
    ipeArrangeUI();
    bindAll();
    try { ipeBindInstall(); } catch(eBi) {}   // 2.52.0 🎛 预设绑卡：盯酒馆换聊天 / 换预设 / 存设置
    setTimeout(function(){ ipeRefreshApiProfileEditors(); ipeRefreshSystemPromptEditors(); ipeRefreshTemplateEditors(); ipeRefreshAnchorEditors(); ipeRefreshRuleEditors(); ipeSetStopButtonsState(!!ipeAbortController); try { ipeImgBindLayerUI(); ipeImgRefreshLayerUI(); } catch(eL) {} try { ipeInstallZoomButtons(); } catch(eZ) {} try { ipeRefreshSuppPresets(); } catch(eS) {} try { ipeInstallMesButtonsObserver(); ipeInstallMesButtons(); } catch(eM) {} }, 120);
    setTimeout(function(){ try { ipeInstallZoomButtons(); } catch(eZ) {} }, 2500);   // 抽屉晚到也补上
    setTimeout(function(){ ipeSetActiveTab(cfg().activeTab || "image"); ipeLedgerSync(); ipeLedgerInstallInlineObserver(); ipeLedgerInstallFloorWatch(); try { if (ipeAnchorCardKey()) ipeBindOnChat(); } catch(eBc) {} try { ipeWbOnChat(); } catch(eWb) {} }, 160);
}

function ipeForcePanelVisible() {
    var p = q("#ipe-panel");
    if (!p) {
        try { createPanel(); } catch(e) {}
        p = q("#ipe-panel");
    }
    if (!p) return;

    var currentlyOpen = p.getAttribute("data-ipe-open") === "1";

    if (currentlyOpen) {
        p.setAttribute("data-ipe-open", "0");
        p.classList.remove("visible");
        p.style.setProperty("display", "none", "important");
        return;
    }

    p.setAttribute("data-ipe-open", "1");
    p.classList.add("visible");

    function imp(k, v) { try { p.style.setProperty(k, v, "important"); } catch(e) { p.style[k] = v; } }

    imp("display", "flex");
    imp("visibility", "visible");
    imp("opacity", "1");
    imp("position", "fixed");
    imp("z-index", "2147483646");
    imp("right", "8px");
    imp("left", "8px");
    imp("bottom", "78px");
    imp("width", "auto");
    imp("max-height", "72vh");
    imp("overflow", "hidden");
    imp("pointer-events", "auto");
    ipeLedgerRefreshVisibleUI();
    imp("transform", "translateZ(0)");
}

function ipeOpenPanelOnly() {
    var p = q("#ipe-panel");
    if (!p) {
        try { createPanel(); } catch(e) {}
        p = q("#ipe-panel");
    }
    if (!p) return;

    p.setAttribute("data-ipe-open", "1");
    p.classList.add("visible");

    function imp(k, v) { try { p.style.setProperty(k, v, "important"); } catch(e) { p.style[k] = v; } }

    imp("display", "flex");
    imp("visibility", "visible");
    imp("opacity", "1");
    imp("position", "fixed");
    imp("z-index", "2147483646");
    imp("right", "8px");
    imp("left", "8px");
    imp("bottom", "78px");
    imp("width", "auto");
    imp("max-height", "72vh");
    imp("overflow", "hidden");
    imp("pointer-events", "auto");
    imp("transform", "translateZ(0)");
    ipeLedgerRefreshVisibleUI();
}

function ipeHardOpenPanel() {
    var p = q("#ipe-panel");

    if (!p) {
        try { createPanel(); } catch(e) {}
        p = q("#ipe-panel");
    }

    if (!p) {
        try { alert("IPE 面板未创建成功，但扩展本体已加载。请从扩展抽屉里继续使用。"); } catch(e) {}
        return;
    }

    p.setAttribute("data-ipe-open", "1");
    p.classList.add("visible");

    function imp(k, v) {
        try { p.style.setProperty(k, v, "important"); }
        catch(e) { try { p.style[k] = v; } catch(_) {} }
    }

    imp("display", "flex");
    imp("visibility", "visible");
    imp("opacity", "1");
    imp("position", "fixed");
    imp("z-index", "2147483646");
    imp("right", "8px");
    imp("left", "8px");
    imp("bottom", "76px");
    imp("width", "auto");
    imp("max-height", "74vh");
    imp("overflow", "hidden");
    imp("pointer-events", "auto");
    imp("transform", "translateZ(0)");
    ipeLedgerRefreshVisibleUI();

    // 如果按钮在顶层文档，面板也必须在顶层文档
    try {
        var d = ipeRootDocument();
        if (p.ownerDocument !== d) {
            (d.body || d.documentElement).appendChild(p);
        }
    } catch(e) {}
}

function ipeHardTogglePanel() {
    var p = q("#ipe-panel");
    if (p && p.getAttribute("data-ipe-open") === "1") {
        p.setAttribute("data-ipe-open", "0");
        p.classList.remove("visible");
        try { p.style.setProperty("display", "none", "important"); } catch(e) { p.style.display = "none"; }
        return;
    }
    ipeHardOpenPanel();
}


function ipeRemoveMiniButton() {
    var mini = q("#ipe-open-mini");
    if (mini && mini.parentNode) {
        try { mini.parentNode.removeChild(mini); } catch(e) {}
    }
}


function ipeFindQuickMount() {
    var d = ipeRootDocument ? ipeRootDocument() : document;
    var selectors = [
        "#send_form",
        "#form_sheld",
        "#chatForm",
        "#chat",
        "#sheld",
        "body"
    ];

    for (var i = 0; i < selectors.length; i++) {
        try {
            var el = d.querySelector(selectors[i]);
            if (el) return el;
        } catch(e) {}
    }
    return d.body || d.documentElement;
}

function ipeToggleMiniPanel() {
    var p = q("#ipe-panel");
    if (!p) {
        try { createPanel(); bindAll(); } catch(e) {}
        p = q("#ipe-panel");
    }
    if (!p) return;

    var open = p.getAttribute("data-ipe-open") === "1";
    if (open) {
        p.setAttribute("data-ipe-open", "0");
        p.classList.remove("visible");
        try { p.style.setProperty("display", "none", "important"); } catch(e) { p.style.display = "none"; }
        return;
    }

    p.setAttribute("data-ipe-open", "1");
    p.classList.add("visible");

    function imp(k, v) {
        try { p.style.setProperty(k, v, "important"); }
        catch(e) { try { p.style[k] = v; } catch(_) {} }
    }

    imp("display", "flex");
    imp("visibility", "visible");
    imp("opacity", "1");
    imp("position", "fixed");
    imp("z-index", "2147483646");
    var entry = q("#ipe-chat-quick-entry");
    var entryRect = null;
    try { if (entry) entryRect = entry.getBoundingClientRect(); } catch(e) {}

    if (entryRect) {
        var panelWidth = Math.min(420, Math.max(320, (window.innerWidth || 420) - 20));
        var left = Math.max(10, Math.min((window.innerWidth || 420) - panelWidth - 10, entryRect.left));
        var bottomSpace = (window.innerHeight || 700) - entryRect.bottom;
        if (bottomSpace > 280) {
            imp("top", Math.round(entryRect.bottom + 8) + "px");
            imp("bottom", "auto");
        } else {
            imp("bottom", Math.round((window.innerHeight || 700) - entryRect.top + 8) + "px");
            imp("top", "auto");
        }
        imp("left", Math.round(left) + "px");
        imp("right", "auto");
        imp("width", panelWidth + "px");
    } else {
        imp("right", "10px");
        imp("left", "10px");
        imp("bottom", "72px");
        imp("width", "auto");
    }
    imp("max-height", "70vh");
    imp("overflow", "hidden");
    imp("pointer-events", "auto");
    ipeLedgerRefreshVisibleUI();
}

function ipeRemoveOldFloatingBits() {
    ["#ipe-open-mini", "#ipe-ball"].forEach(function(sel){
        var el = q(sel);
        if (el && el.parentNode) {
            try { el.parentNode.removeChild(el); } catch(e) {}
        }
    });
}


function applyQuickEntryVisibility() {
    var visible = !!cfg().showQuickEntry;
    var el = q("#ipe-chat-quick-entry");
    if (el) {
        el.style.display = visible ? "inline-flex" : "none";
    }
    if (!visible) {
        var p = q("#ipe-floating-panel");
        if (p) p.style.display = "none";
    }
}

function createChatQuickButton() {
    ipeRemoveOldFloatingBits();

    if (!cfg().showQuickEntry) {
        var oldEntry = q("#ipe-chat-quick-entry");
        if (oldEntry && oldEntry.parentNode) {
            try { oldEntry.parentNode.removeChild(oldEntry); } catch(e) {}
        }
        applyQuickEntryVisibility();
        return;
    }


    var existing = q("#ipe-chat-quick-entry");
    if (existing) return;

    var d = ipeRootDocument ? ipeRootDocument() : document;
    var btn = d.createElement("button");
    btn.id = "ipe-chat-quick-entry";
    btn.type = "button";
    /* 月灰入米霜 · SVG 胶囊皮肤（按钮外壳透明，视觉全由 SVG 承担） */
    btn.innerHTML = '<svg viewBox="0 0 120 44" xmlns="http://www.w3.org/2000/svg" aria-label="IPE" style="height:100%;width:auto;display:block;pointer-events:none"><defs><linearGradient id="pkIPE-bg" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#B0B1CF"/><stop offset="100%" stop-color="#F1E2D2"/></linearGradient></defs><rect x="1" y="1" width="118" height="42" rx="21" fill="url(#pkIPE-bg)"/><circle cx="24" cy="22" r="15" fill="none" stroke="#FBF3E8" stroke-width="1.6" opacity="0.45"><animate attributeName="r" values="12;20" dur="3.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;0" dur="3.4s" repeatCount="indefinite"/></circle><text x="47" y="28.5" font-size="16.5" font-weight="700" fill="#797EAC" letter-spacing="2.5" font-family="-apple-system,sans-serif">IPE</text>'
        /* 2.35.0 草莓团子皮肤的浮标：一串三色团子。平时藏着（别的皮肤照旧是海螺 + 涟漪），style.css 里 ipe-skin-dango 才把它换出来 */
        + '<g class="ipe-cap-dango" style="display:none"><line x1="6" y1="22" x2="55" y2="22" stroke="#E2B98F" stroke-width="2.2" stroke-linecap="round"/>'
        + '<circle cx="16" cy="22" r="6.8" fill="#FFB3C6"><animate attributeName="cy" values="22;19.5;22;22" keyTimes="0;.18;.36;1" dur="3.6s" begin="0s" repeatCount="indefinite"/></circle>'
        + '<circle cx="30.5" cy="22" r="6.8" fill="#FFFDF7"><animate attributeName="cy" values="22;19.5;22;22" keyTimes="0;.18;.36;1" dur="3.6s" begin="0.25s" repeatCount="indefinite"/></circle>'
        + '<circle cx="45" cy="22" r="6.8" fill="#BDEAD5"><animate attributeName="cy" values="22;19.5;22;22" keyTimes="0;.18;.36;1" dur="3.6s" begin="0.5s" repeatCount="indefinite"/></circle></g>'
        /* 2.38.0 奥利奥皮肤的浮标：一块侧着看的奥利奥，两片黑饼干夹一层白奶油。平时藏着 */
        + '<g class="ipe-cap-oreo" style="display:none"><rect x="9" y="9.5" width="28" height="9" rx="4.5" fill="#111111"/><rect x="11.5" y="17.5" width="23" height="9" rx="2" fill="#ffffff" stroke="#111111" stroke-width="1.6"/><rect x="9" y="25.5" width="28" height="9" rx="4.5" fill="#111111"/></g>'
        /* 2.49.0 香芋波波皮肤的浮标：一小杯香芋奶茶，插着吸管，杯底三颗珍珠（会轮流轻轻浮一下，关了「浮标动效」就不动）。平时藏着 */
        + '<g class="ipe-cap-taro" style="display:none">'
        + '<line x1="27.5" y1="4.5" x2="23.5" y2="24" stroke="#D9A877" stroke-width="2.6" stroke-linecap="round"/>'
        + '<path d="M13.2 13.5 L33.8 13.5 L31.2 36 Q31 37.8 29.2 37.8 L17.8 37.8 Q16 37.8 15.8 36 Z" fill="#EADCFB" stroke="#8D74C9" stroke-width="1.6" stroke-linejoin="round"/>'
        + '<path d="M14.6 25 L32.4 25 L31.2 36 Q31 37.8 29.2 37.8 L17.8 37.8 Q16 37.8 15.8 36 Z" fill="#D2BEF3"/>'
        + '<rect x="11.2" y="10.6" width="24.6" height="4.4" rx="2.2" fill="#FFF6E6" stroke="#8D74C9" stroke-width="1.5"/>'
        + '<circle cx="19.4" cy="33.6" r="2.6" fill="#4E3D58"><animate attributeName="cy" values="33.6;31.2;33.6;33.6" keyTimes="0;.18;.36;1" dur="3.6s" begin="0s" repeatCount="indefinite"/></circle>'
        + '<circle cx="24.5" cy="34.4" r="2.6" fill="#4E3D58"><animate attributeName="cy" values="34.4;32;34.4;34.4" keyTimes="0;.18;.36;1" dur="3.6s" begin="0.3s" repeatCount="indefinite"/></circle>'
        + '<circle cx="29" cy="32.6" r="2.6" fill="#4E3D58"><animate attributeName="cy" values="32.6;30.2;32.6;32.6" keyTimes="0;.18;.36;1" dur="3.6s" begin="0.6s" repeatCount="indefinite"/></circle>'
        + '</g>'
        /* 2.59.0 七套基础款各有各的浮标：左边一个跟面板花纹配套的小图案，涟漪还是原来那圈，放大了，从图案外面荡开（七套共用）。平时都藏着，style.css 按皮肤换出来；关了「浮标动效」只是不动，图案都在 */
        /* 🌙 弯月和星星 */
        + '<g class="ipe-cap-art ipe-cap-night" style="display:none"><path d="M3-9A9.5 9.5 0 1 0 9 4A7.6 7.6 0 1 1 3-9Z" transform="translate(24 22) rotate(-18) scale(1.32)" fill="#f3e3b0"/><path d="M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z" transform="translate(35.5 14.5) scale(0.5)" fill="#fff6d6"><animate attributeName="opacity" values="1;.25;1" dur="3.2s" begin="0s" repeatCount="indefinite"/></path><path d="M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z" transform="translate(99 16) scale(0.55)" fill="#f3e3b0"><animate attributeName="opacity" values=".35;1;.35" dur="4s" begin=".6s" repeatCount="indefinite"/></path><path d="M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z" transform="translate(107.5 29) scale(0.34)" fill="#cfe6f2"/><path d="M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z" transform="translate(91.5 31) scale(0.24)" fill="#cfe6f2"/></g>'
        /* ☀️ 云后面的太阳 */
        + '<g class="ipe-cap-art ipe-cap-mist" style="display:none"><g stroke="#e9ac3e" stroke-width="2" stroke-linecap="round"><line x1="28" y1="6" x2="28" y2="3.4"/><line x1="35.8" y1="9.2" x2="37.6" y2="7.4"/><line x1="39" y1="17" x2="41.6" y2="17"/><line x1="35.8" y1="24.8" x2="37.6" y2="26.6"/><line x1="20.2" y1="9.2" x2="18.4" y2="7.4"/><line x1="17" y1="17" x2="14.4" y2="17"/><circle cx="28" cy="17" r="7.6" fill="#ffd977" stroke-width="1.6"/></g><g stroke="#8dbfe0" stroke-width="1.7"><path d="M-16 7a6.1 6.1 0 0 1 1-12a9 9 0 0 1 17-2a7 7 0 0 1 9 7a4.5 4.5 0 0 1-2 7z" transform="translate(25 28.4) scale(0.86)" fill="#fff"/></g><path d="M-16 7a6.1 6.1 0 0 1 1-12a9 9 0 0 1 17-2a7 7 0 0 1 9 7a4.5 4.5 0 0 1-2 7z" transform="translate(103 17) scale(0.5)" fill="#fff"/><path d="M-16 7a6.1 6.1 0 0 1 1-12a9 9 0 0 1 17-2a7 7 0 0 1 9 7a4.5 4.5 0 0 1-2 7z" transform="translate(97 30) scale(0.36)" fill="#fff" opacity=".85"/></g>'
        /* 🌅 一朵杏花，右边飘着花瓣 */
        + '<g class="ipe-cap-art ipe-cap-apricot" style="display:none"><g fill="#fffaf5" stroke="#dd8a69" stroke-width="1.3"><ellipse cx="24" cy="15.4" rx="5.1" ry="6.4"/><ellipse cx="24" cy="15.4" rx="5.1" ry="6.4" transform="rotate(72 24 22.6)"/><ellipse cx="24" cy="15.4" rx="5.1" ry="6.4" transform="rotate(144 24 22.6)"/><ellipse cx="24" cy="15.4" rx="5.1" ry="6.4" transform="rotate(216 24 22.6)"/><ellipse cx="24" cy="15.4" rx="5.1" ry="6.4" transform="rotate(288 24 22.6)"/></g><circle cx="24" cy="22.6" r="3.1" fill="#dd8a69"/><g fill="#f3a98a"><ellipse cx="104" cy="11.8" rx="2.2" ry="2.9"/><ellipse cx="104" cy="11.8" rx="2.2" ry="2.9" transform="rotate(72 104 15)"/><ellipse cx="104" cy="11.8" rx="2.2" ry="2.9" transform="rotate(144 104 15)"/><ellipse cx="104" cy="11.8" rx="2.2" ry="2.9" transform="rotate(216 104 15)"/><ellipse cx="104" cy="11.8" rx="2.2" ry="2.9" transform="rotate(288 104 15)"/></g><circle cx="104" cy="15" r="1.4" fill="#fffaf5"/><ellipse cx="95" cy="30" rx="3.6" ry="2" fill="#f3a98a" transform="rotate(-24 95 30)"><animate attributeName="cy" values="28;32;28" dur="4s" begin="0s" repeatCount="indefinite"/></ellipse><ellipse cx="108" cy="31" rx="2.6" ry="1.5" fill="#f3a98a" transform="rotate(20 108 31)"/></g>'
        /* 🌊 一朵浪 */
        + '<g class="ipe-cap-art ipe-cap-jade" style="display:none"><path d="M7 35.5C14.5 35 18 28.5 20.5 22.5C24 12 36.5 8.5 40.5 17C43 23.5 38 28.5 33 26.5C29.5 25 30 20.5 33.5 20.5C27.5 18.5 24.5 23 26 28C27.5 32.5 33 35 41 35.5Z" fill="#fff"/><g stroke="#4f9a8d" stroke-width="1.7" stroke-linecap="round"><path d="M14.5 32.5C19.5 29 21.5 24.5 23.5 20.5C25.5 16.5 29 14.5 32.5 14.5" fill="none"/></g><circle cx="17" cy="12.5" r="1.9" fill="#fff"><animate attributeName="cy" values="12.5;9.5;12.5" dur="3.4s" begin="0s" repeatCount="indefinite"/></circle><circle cx="12.5" cy="18" r="1.3" fill="#fff"/><g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M90 17.5q3.5-4.5 7 0t7 0t7 0"/><path d="M87 27.5q3.5-4.5 7 0t7 0t7 0"/></g></g>'
        /* 🏝️ 海星，右边一颗心和泡泡 */
        + '<g class="ipe-cap-art ipe-cap-beach" style="display:none"><g stroke="#fff" stroke-width="7" stroke-linejoin="round"><path d="M0 -9L2.5 -3.4L8.6 -2.8L4 1.3L5.3 7.3L0 4.2L-5.3 7.3L-4 1.3L-8.6 -2.8L-2.5 -3.4Z" transform="translate(24 22.6) rotate(-12) scale(1.06)" fill="#ff9dc0"/></g><g stroke="#ff9dc0" stroke-width="4" stroke-linejoin="round"><path d="M0 -9L2.5 -3.4L8.6 -2.8L4 1.3L5.3 7.3L0 4.2L-5.3 7.3L-4 1.3L-8.6 -2.8L-2.5 -3.4Z" transform="translate(24 22.6) rotate(-12) scale(1.06)" fill="#ff9dc0"/></g><g fill="#fff"><circle cx="24" cy="22.6" r="1.5"/><circle cx="22.8" cy="16.7" r="1.2"/><circle cx="29.2" cy="19.6" r="1.2"/><circle cx="28.5" cy="26.6" r="1.2"/><circle cx="21.6" cy="28.1" r="1.2"/><circle cx="18" cy="22" r="1.2"/></g><path d="M0 5C-7.5-1-4-7.5 0-3C4-7.5 7.5-1 0 5Z" transform="translate(102 16) rotate(8) scale(1.05)" fill="#fff"/><circle cx="95" cy="30" r="2.2" fill="#fff"><animate attributeName="cy" values="31;27.5;31" dur="3.6s" begin="0s" repeatCount="indefinite"/></circle><circle cx="107" cy="30" r="1.5" fill="#fff"/></g>'
        /* 🐚 还是那枚海螺，外面围一圈珍珠 */
        + '<g class="ipe-cap-art ipe-cap-pearl" style="display:none"><g stroke="#8b98a8" stroke-width=".9"><circle cx="24" cy="9.4" r="3.6" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="31.4" cy="11.8" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="36" cy="18.1" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="36" cy="25.9" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="31.4" cy="32.2" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="24" cy="34.6" r="3.6" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="16.6" cy="32.2" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="12" cy="25.9" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="12" cy="18.1" r="3.1" fill="#fffdf6"/></g><g stroke="#8b98a8" stroke-width=".9"><circle cx="16.6" cy="11.8" r="3.1" fill="#fffdf6"/></g><g stroke="#fff" stroke-width="4" stroke-linecap="round"><path d="M25 24a1.5 1.5 0 0 1-3 0a3.5 3.5 0 0 1 7 0a6 6 0 0 1-12 0a9 9 0 0 1 18 0" transform="translate(12.8 11.3) scale(.44)" fill="none"/></g><g stroke="#8b98a8" stroke-width=".9" fill="#fffdf6"><circle cx="93.5" cy="19" r="2.6"/><circle cx="100" cy="23.5" r="3.2"/><circle cx="107" cy="20" r="2.6"/></g></g>'
        /* 🍋 一片柠檬 */
        + '<g class="ipe-cap-art ipe-cap-lemon" style="display:none"><circle cx="24" cy="22" r="13.4" fill="#f0c419"/><circle cx="24" cy="22" r="11.2" fill="#fffdec"/><g fill="#fbdf3c"><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(45)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(90)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(135)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(180)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(225)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(270)"/><path d="M0-1.4L-3.2-8.6Q0-10.8 3.2-8.6Z" transform="translate(24 22) rotate(315)"/></g><path d="M33 11.5C35 5.5 40.5 3.5 45.5 5.5C44.5 10.5 39 13.5 33 11.5Z" fill="#7dc083"/><g fill="#fff"><ellipse cx="103" cy="13.4" rx="2.1" ry="3.2"/><ellipse cx="103" cy="13.4" rx="2.1" ry="3.2" transform="rotate(72 103 17)"/><ellipse cx="103" cy="13.4" rx="2.1" ry="3.2" transform="rotate(144 103 17)"/><ellipse cx="103" cy="13.4" rx="2.1" ry="3.2" transform="rotate(216 103 17)"/><ellipse cx="103" cy="13.4" rx="2.1" ry="3.2" transform="rotate(288 103 17)"/></g><circle cx="103" cy="17" r="1.7" fill="#f0c419"/><ellipse cx="94.5" cy="30" rx="3.6" ry="1.8" fill="#7dc083" transform="rotate(-22 94.5 30)"/></g>'
        /* 2.58.0 海玻璃皮肤的浮标：一颗拉长的肥皂泡——中间是空的，只有边上一圈会变色的薄膜、两道反光，右边三个小泡泡轻轻浮（关了「浮标动效」就不动）。颜色在 style.css，平时藏着 */
        + '<g class="ipe-cap-glass" style="display:none" fill="none"><defs><linearGradient id="pkIPE-film" x1="0" y1="0" x2="1" y2="1"><stop offset="0"/><stop offset=".28"/><stop offset=".52"/><stop offset=".76"/><stop offset="1"/></linearGradient></defs>'
        + '<rect x="7" y="7" width="106" height="30" rx="15" stroke-width="10" opacity=".15"/><rect x="4" y="4" width="112" height="36" rx="18" stroke-width="5" opacity=".38"/><rect x="1.5" y="1.5" width="117" height="41" rx="20.5" stroke-width="2.4"/>'
        + '<path d="M8.5 17.5 Q11.5 9 22 7.2" stroke-width="3.2" stroke-linecap="round"/><path d="M28 6.8 L30.5 6.7" stroke-width="3" stroke-linecap="round"/><path d="M111.5 27.5 Q108.5 35 99.5 36.8" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>'
        + '<circle cx="93.5" cy="29.5" r="3.6" stroke-width="1.5"><animate attributeName="cy" values="29.5;26.5;29.5" dur="4.2s" begin="0s" repeatCount="indefinite"/></circle>'
        + '<circle cx="103" cy="22" r="2.6" stroke-width="1.4"><animate attributeName="cy" values="22;18.5;22" dur="3.6s" begin="0.6s" repeatCount="indefinite"/></circle>'
        + '<circle cx="95" cy="15" r="1.9" stroke-width="1.3"><animate attributeName="cy" values="15;12.5;15" dur="3s" begin="1.1s" repeatCount="indefinite"/></circle>'
        + '</g></svg>';
    btn.title = "可移动 IPE 快捷入口：拖动移动，点击打开小面板";

    function imp(k, v) {
        try { btn.style.setProperty(k, v, "important"); }
        catch(e) { try { btn.style[k] = v; } catch(_) {} }
    }

    var savedLeft = Number(cfg().quickEntryLeft);
    var savedTop = Number(cfg().quickEntryTop);
    var hasSaved = Number.isFinite(savedLeft) && Number.isFinite(savedTop);

    imp("position", "fixed");
    imp("left", hasSaved ? savedLeft + "px" : "12px");
    imp("top", hasSaved ? savedTop + "px" : "");
    imp("right", hasSaved ? "auto" : "12px");
    imp("bottom", hasSaved ? "auto" : "92px");

    imp("display", "inline-flex");
    imp("align-items", "center");
    imp("justify-content", "center");
    /* 2.25.1 袖珍浮标：整体缩到原来的一半。高度 30 → 15px，宽度由 SVG 按 120:44 自己算，比例、样子一丝不动；
       投影、两侧小灯、忙碌脉冲外扩（style.css）一起减半 */
    imp("gap", "2px");
    imp("height", "15px");
    imp("min-height", "15px");
    imp("padding", "0");
    imp("border-radius", "999px");
    imp("border", "none");
    imp("background", "transparent");
    imp("color", "#ffffff");
    imp("font-size", "13px");
    imp("font-weight", "700");
    imp("line-height", "1");
    btn.style.boxShadow = "none"; /* 不带 important：给脉冲动画让路 */
    /* 2.19.5 曾把滤镜和波纹动画拿掉，2.19.6 按作者要求原样恢复：作者用了很久没出过事，实测比推理硬。
       2.19.16 做成开关（默认开）：有人觉得手机发烫是浮标动的缘故，关掉对照一下就知道。
       关 = 去掉所有 <animate>（波纹圈停在静止的一圈）和 drop-shadow 滤镜；忙碌脉冲与小灯不受影响。 */
    if (cfg().quickEntryMotion === false) {
        try { btn.querySelectorAll("animate").forEach(function(a){ a.remove(); }); } catch(eA) {}
        imp("filter", "none");
    } else {
        ipeCapsuleMotion(btn);
        imp("filter", ipeCapsuleShadow());
    }
    imp("z-index", "2147483647");
    imp("cursor", "grab");
    imp("pointer-events", "auto");
    imp("user-select", "none");
    imp("-webkit-user-select", "none");
    imp("touch-action", "none");
    imp("white-space", "nowrap");

    var dragging = false;
    var moved = false;
    var startX = 0;
    var startY = 0;
    var startLeft = 0;
    var startTop = 0;

    function clampPos(left, top) {
        var w = 44, h = 18;
        try {
            var rect = btn.getBoundingClientRect();
            if (rect && rect.width) w = rect.width;
            if (rect && rect.height) h = rect.height;
        } catch(e) {}
        var maxLeft = Math.max(0, (window.innerWidth || 360) - w - 4);
        var maxTop = Math.max(0, (window.innerHeight || 640) - h - 4);
        return {
            left: Math.max(4, Math.min(maxLeft, left)),
            top: Math.max(4, Math.min(maxTop, top))
        };
    }

    function getPoint(ev) {
        if (ev && ev.touches && ev.touches.length) {
            return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
        }
        if (ev && ev.changedTouches && ev.changedTouches.length) {
            return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
        }
        return { x: ev.clientX || 0, y: ev.clientY || 0 };
    }

    function beginDrag(ev) {
        var p = getPoint(ev);
        var rect = btn.getBoundingClientRect();
        dragging = true;
        moved = false;
        startX = p.x;
        startY = p.y;
        startLeft = rect.left;
        startTop = rect.top;
        imp("cursor", "grabbing");
        try { ev.preventDefault(); ev.stopPropagation(); } catch(e) {}
    }

    function moveDrag(ev) {
        if (!dragging) return;
        var p = getPoint(ev);
        var dx = p.x - startX;
        var dy = p.y - startY;
        if (Math.abs(dx) + Math.abs(dy) > 5) moved = true;
        var pos = clampPos(startLeft + dx, startTop + dy);
        imp("left", pos.left + "px");
        imp("top", pos.top + "px");
        imp("right", "auto");
        imp("bottom", "auto");
        try { ev.preventDefault(); ev.stopPropagation(); } catch(e) {}
    }

    function endDrag(ev) {
        if (!dragging) return;
        dragging = false;
        imp("cursor", "grab");

        var rect = btn.getBoundingClientRect();
        var pos = clampPos(rect.left, rect.top);
        save("quickEntryLeft", String(Math.round(pos.left)));
        save("quickEntryTop", String(Math.round(pos.top)));

        if (!moved) {
            ipeToggleMiniPanel();
        }

        try { ev.preventDefault(); ev.stopPropagation(); } catch(e) {}
    }

    btn.addEventListener("mousedown", beginDrag);
    btn.addEventListener("touchstart", beginDrag, { passive: false });

    try {
        d.addEventListener("mousemove", moveDrag, { passive: false });
        d.addEventListener("mouseup", endDrag, { passive: false });
        d.addEventListener("touchmove", moveDrag, { passive: false });
        d.addEventListener("touchend", endDrag, { passive: false });
        d.addEventListener("touchcancel", endDrag, { passive: false });
    } catch(e) {
        window.addEventListener("mousemove", moveDrag, { passive: false });
        window.addEventListener("mouseup", endDrag, { passive: false });
        window.addEventListener("touchmove", moveDrag, { passive: false });
        window.addEventListener("touchend", endDrag, { passive: false });
        window.addEventListener("touchcancel", endDrag, { passive: false });
    }

    try {
        (d.body || d.documentElement).appendChild(btn);
    } catch(e) {
        document.body.appendChild(btn);
    }
    applyQuickEntryVisibility();
    ipeSetStopButtonsState(!!ipeAbortController);
}

/* 2.19.16 动效开关切换：拆了重建，位置在设置里记着，重建不跑位 */
function ipeRebuildQuickButton() {
    try {
        var old = q("#ipe-chat-quick-entry");
        if (old && old.parentNode) old.parentNode.removeChild(old);
    } catch(e) {}
    if (cfg().showQuickEntry) createChatQuickButton();
}

function ipeEnsureQuickButtonLater() {
    createChatQuickButton();
    setTimeout(createChatQuickButton, 700);
    setTimeout(createChatQuickButton, 1600);
    setTimeout(createChatQuickButton, 3200);
}

function createBall() {
    // V1.6：不再创建悬浮球，只清理旧版本遗留入口
    ipeRemoveOldFloatingBits();
}

function createPanel() {
    if (q("#ipe-panel")) return;
    var c = cfg();
    var panel = ipeRootDocument().createElement("div");
    panel.id = "ipe-panel"; panel.className = "ipe-panel";

    var h = '<div class="ipe-panel-header">';
    h += '<span class="ipe-panel-title">🐚 小海螺 · IPE</span>';
    h += '<div style="display:flex;align-items:center;gap:8px">'+ '<button id="ipe-diag-open" type="button" class="ipe-btn" style="flex:none;padding:3px 8px" title="体检：现在的状态 + 最近发生了什么。出了问题点这里，复制发给人看">🩺</button>' + '<button id="ipe-theme-toggle" type="button" class="ipe-btn" style="flex:none;padding:3px 8px" title="配色：点击切换（🌙 → ☀️ → 🌅 → 🌊 → 🏝️ → 🐚 → 🍋）">'+IPE_THEME_ICON[ipeThemeCurrent()]+'</button>' + '<label class="ipe-toggle" title="自动提取（只管生图，挂账有自己的开关）"><input type="checkbox" id="ipe-enabled" aria-label="自动提取"'+(c.enabled?' checked':'')+'><span class="ipe-toggle-slider"></span></label><button id="ipe-panel-close" type="button" class="ipe-btn" style="flex:none;padding:3px 8px">×</button></div>';
    h += '</div>';
    h += '<div class="ipe-tabs">'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="image">\uD83C\uDFA8 生图</button>'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="ledger">\uD83D\uDCCB 挂账</button>'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="bind"><span class="ipe-tab-fallback" style="font-size:13px">预设</span></button>'   // 页签的字是样式表画的；酒馆有时还拿着旧样式表，那时靠这个 span 顶上（新样式表会把它藏掉）
       + '</div>';
    h += '<div class="ipe-sections">';

    /* 2.40.0 「这张卡」总览：不带 data-ipe-tab，生图、挂账两页都在；默认收着，只占一行 */
    h += '<div class="ipe-section collapsed" id="ipe-section-card">'
       + '<button type="button" class="ipe-section-header" aria-expanded="false"><span id="ipe-card-ov-title">这张卡</span><span class="ipe-collapse-icon" aria-hidden="true">▾</span></button>'
       + '<div class="ipe-section-body"><div id="ipe-card-ov" class="ipe-card-ov">'
       + [["anchor", "锚点", 1], ["tpl", "画风", 1], ["common", "公共块", 1], ["rule", "提取规则", 1], ["lrule", "挂账规则", 1], ["preset", "预设", 1], ["wb", "世界书", 1], ["note", "本卡要点", 0], ["order", "长期指令", 0]].map(function(r){
             /* 2.48.0 中间那格能直接下拉换（长期指令是一段字，没得选，照旧点了跳过去）；左边的名字点了跳到它在的地方改内容。
                2.54.0 「预设」那行：酒馆的聊天补全预设，中间写着现在用的是哪套（换预设还在酒馆里换），点了跳到第三页
                2.56.0 「世界书」那行：酒馆的全局世界书，中间写着开着几本，点了跳到第三页勾 */
             var pick = r[0] !== "order" && r[0] !== "preset" && r[0] !== "wb";
             return '<div class="ipe-card-row" data-ov="' + r[0] + '"><button type="button" class="ipe-card-k" title="点一下跳到它在的地方">' + r[1] + '</button>'
                  + (pick ? '<select class="ipe-card-sel" id="ipe-card-sel-' + r[0] + '" aria-label="' + r[1] + '"></select>'
                          : '<button type="button" class="ipe-card-v" title="点一下跳到它在的地方"></button>')
                  + (r[2] ? '<button type="button" class="ipe-card-lock"></button>' : '')
                  + (pick || r[0] === "preset" || r[0] === "wb" ? '<div class="ipe-card-tip"></div>' : '') + '</div>';
         }).join("")
       + '</div>'
       + '<div class="ipe-preview-actions"><button id="ipe-card-lock-all" class="ipe-btn ipe-btn-primary" type="button">🔒 把现在这五样全锁到这张卡</button></div>'
       + '<div class="ipe-hint">中间的下拉直接换；点左边的「画风」这些字，跳到它在的地方改内容；小锁点一下锁上、再点解开。锁了的，以后换到这张卡自动切回来；锁着的卡上从下拉换一套是临时换。「预设」那行锁的是酒馆的聊天补全预设、连同每条条目的开关（就是第三页那颗「预设和条目跟着这张卡」），单独锁，不算在五样里；点「预设」两个字去第三页勾条目。「世界书」那行锁的是酒馆的全局世界书哪几本开着（第三页那颗「全局世界书跟着这张卡」），也单独锁；离开这张卡去没锁的卡，自动换回平时的样子。</div>'
       + '</div></div>';

    h += secHTML("api-config","API 配置", true,
        '<label>API 预设<select id="ipe-api-profile"></select></label>'+
        '<label>预设名称<input type="text" id="ipe-api-profile-name" value="" placeholder="例如：DeepSeek / Flash 3.5"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-api-profile-add" class="ipe-btn" type="button">新增 API</button>'+
            '<button id="ipe-api-profile-delete" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<label>API 地址<input type="text" id="ipe-api-endpoint" value="'+esc(c.apiEndpoint)+'" placeholder="https://api.openai.com/v1"></label>'+
        '<label>API 密钥<input type="password" id="ipe-api-key" value="'+esc(c.apiKey)+'" placeholder="sk-..."></label>'+
        '<label>模型</label><select id="ipe-model"><option value="'+esc(c.model)+'">'+(c.model?esc(c.model)+' (已保存)':'请先加载模型')+'</option></select>'+
        '<div class="ipe-preview-actions" style="margin-top:6px"><button id="ipe-btn-models" class="ipe-btn">加载模型</button><button id="ipe-btn-test" class="ipe-btn">测试连接</button></div>'+
        '<div id="ipe-models-status" class="ipe-hint" style="display:none;white-space:pre-wrap;word-break:break-all"></div>'+
        '<div class="ipe-hint">可保存多个 API 预设；切换预设会同步地址、key 和模型。</div>'+
        '<div style="color:#888;font-size:12px;margin-top:6px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">流式接收（边收边看思考与输出） <input type="checkbox" id="ipe-img-stream"></label></div>'+
        '<div style="color:#888;font-size:12px;margin-top:6px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row" title="只对 api.anthropic.com 生效，生图和挂账都管；中转不受影响。打开后：每楼都发的规则按缓存价算（省钱）、实况框能看到思考摘要。默认关">官方 Claude 走原生接口（省钱，只管官方地址） <input type="checkbox" id="ipe-native"></label></div>'+
        '<label>开口时限（秒，0 = 不限）<input type="text" id="ipe-img-open" placeholder="120"></label>'+
        '<div class="ipe-hint">流式默认开：模型边想边把字流回来，状态行按秒走，预览区「实况」框里看得到它在想什么、写了什么，连没连上一眼就知道；关了就是老的整包干等。开口时限：提取请求发出后这么多秒还没写出正文第一个字（光思考不算）就掐断，自动重来一次；重来还不开口就弹窗提醒换模型。开口之后不再卡时限，只防中途断流（连续两倍时长一个字节都没有才断）。自动提取人物外貌资料多，不卡开口，只防断流。</div>');

    h += secHTML("system-prompt","系统提示", true,
        '<label>系统提示预设<select id="ipe-system-slot"></select></label>'+
        '<textarea id="ipe-system-prompt" rows="5" placeholder="系统提示词"></textarea>'+
        '<div class="ipe-hint">两套固定预设：情感 / 剧情。当前选中的系统提示会用于提取请求</div>');

    h += secHTML("base-template","画风模板", true,   // 2.26.2 界面上改叫「画风模板」（原「基础模板」，大家说找不到）；存储键 baseTemplatesJson、控件 id 不变
        '<label>分组<select id="ipe-template-group-filter"></select></label>'+
        '<label>模板预设<select id="ipe-template-slot"></select></label>'+
        '<label>模板名称<input type="text" id="ipe-template-name" value="" placeholder="例如：乙游CG"></label>'+
        '<label>所属分组<select id="ipe-template-group"></select></label>'+
        '<label>挂公共块（换画风不跟着变）<select id="ipe-template-common"></select></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-template-common-lock" class="ipe-btn" type="button">🔒 公共块锁到这张卡</button>'+
            '<button id="ipe-template-common-unlock" class="ipe-btn" type="button" style="display:none">🔓 公共块解锁</button>'+
        '</div>'+
        '<div id="ipe-template-common-lock-info" class="ipe-hint"></div>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-template-add" class="ipe-btn" type="button">新增模板</button>'+
            '<button id="ipe-template-delete" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-template-lock" class="ipe-btn" type="button">🔒 锁到这张卡</button>'+
            '<button id="ipe-template-unlock" class="ipe-btn" type="button" style="display:none">🔓 解锁</button>'+
        '</div>'+
        '<div id="ipe-template-lock-info" class="ipe-hint"></div>'+
        '<textarea id="ipe-base-template" rows="6" placeholder="&lt;draw&gt;{Description}&lt;/draw&gt;"></textarea>'+
        '<div class="ipe-hint">画风多了用「分组」筛：名字带「古.」这种短前缀的自动归组，也可以在「所属分组」里手动指定、新建、改名；「全部」时下拉按组分段。</div>'+
        '<div class="ipe-hint">可无限新增模板。留空即用内置 &lt;draw&gt;{Description}&lt;/draw&gt;。用 {Description} 标记描述文本的插入位置；分层模式可用 {Camera} {Env} {Mood} {Chars} {Pose}，整段用 &lt;draw&gt;…&lt;/draw&gt; 包住，挂账时按标签对剥干净。两种都写也行：哪一行的占位符全空，那一整行连标签一起不输出，分层与整段共用一张模板。挂了公共块时，写 {Common} 就放在那里；不写就自动插到 &lt;/draw&gt; 前一行</div>'+
        '<div class="ipe-preview-actions" style="margin-top:8px">'+
            '<button id="ipe-pack-export" class="ipe-btn" type="button">\u2B07 导出全部预设包</button>'+
            '<button id="ipe-pack-export-cur" class="ipe-btn" type="button">\u2B07 只导出当前这套</button>'+
            '<button id="ipe-pack-import" class="ipe-btn" type="button">\u2B06 导入预设包</button>'+
            '<button id="ipe-pack-copy" class="ipe-btn" type="button">\uD83D\uDCCB 复制当前这套</button>'+
            '<button id="ipe-pack-paste" class="ipe-btn" type="button">\uD83D\uDCE5 粘贴导入</button>'+
        '</div>'+
        '<input type="file" id="ipe-pack-file" accept=".json,application/json" style="display:none">'+
        '<div class="ipe-hint">包里装：模板 / 提取规则 / 系统提示 / 通用锚点规则，不含角色锚点（那是各人自己卡的）、不含 API 与密钥。导入按名字合并：新名字追加，同名覆盖前会问一句。「只导出当前这套」= 当前选中的模板、规则、系统提示各一份，发给别人用这个。角色锚点要备份的话，去锚点区点「备份锚点」。<br>不想传文件：「📋 复制当前这套」把这一套拷成一段文字，直接贴给对方；对方点「📥 粘贴导入」贴上，会先列出每一样是新增还是同名，勾了才导。</div>');

    h += secHTML("common-blocks","公共块", true,
        '<label>公共块<select id="ipe-common-slot"></select></label>'+
        '<label>公共块名称<input type="text" id="ipe-common-name" value="" placeholder="例如：通用 / 古风"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-common-add" class="ipe-btn" type="button">新增公共块</button>'+
            '<button id="ipe-common-delete" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<textarea id="ipe-common-text" rows="6" placeholder="人物族裔 / 年龄 / 性别、人物区分、解剖与手、视线不看观众、无文字水印……收尾句也放这里的末尾"></textarea>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-common-use" class="ipe-btn" type="button">挂这一份</button>'+
        '</div>'+
        '<div id="ipe-common-inuse-info" class="ipe-hint"></div>'+
        '<div class="ipe-hint">各个画风共用的通用规则写在这里，画风正文只写画风本身。顺序是 场景五段 → 画风正文 → 公共块。<br>挂哪一份是单独选的，跟画风不绑：换画风它不动，你手动换它才换；选「（不挂）」就都不挂。模板正文里已经原样带着这段文字的，不会再叠一份。删掉现在挂的那份 = 变成不挂。</div>');

    h += secHTML("char-anchors","角色锚点", true,
        '<label>锚点预设<select id="ipe-anchor-slot"></select></label>'+
        '<label>锚点名称<input type="text" id="ipe-anchor-name" value="" placeholder="例如：陆星河 / 苑无忧"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-anchor-add" class="ipe-btn" type="button">新增锚点</button>'+
            '<button id="ipe-anchor-delete" class="ipe-btn" type="button">删除当前</button>'+
            '<button id="ipe-pack-export-anchors" class="ipe-btn" type="button" title="只导出角色锚点，给自己备份换设备用">\u2B07 备份锚点</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-anchor-lock" class="ipe-btn" type="button">🔒 锁到这张卡</button>'+
            '<button id="ipe-anchor-unlock" class="ipe-btn" type="button" style="display:none">🔓 解锁</button>'+
        '</div>'+
        '<div id="ipe-anchor-lock-info" class="ipe-hint"></div>'+
        '<textarea id="ipe-char-anchors" rows="5" placeholder="陆星河：a man, 28 years old, tall..."></textarea>'+
        '<div class="ipe-anchor-guide"><div class="ipe-anchor-guide-title">通用锚点规则已启用</div>'+
        '会自动随提取请求发送；文本框只需填写具体角色外貌锚点，不必重复粘贴通用规则。'+
        '<div class="ipe-preview-actions" style="margin-top:8px">'+
            '<button id="ipe-anchor-guide-toggle" class="ipe-btn" type="button">编辑通用规则</button>'+
            '<button id="ipe-anchor-guide-reset" class="ipe-btn" type="button">恢复默认</button>'+
        '</div>'+
        '<div id="ipe-anchor-guide-editor-wrap" class="ipe-anchor-guide-editor-wrap" style="display:none">'+
            '<textarea id="ipe-anchor-guide-editor" rows="7" placeholder="通用角色锚点调用规则"></textarea>'+
            '<div class="ipe-hint">这里改的是所有角色锚点共用的调用规则；保存后会随每次提取请求发送。</div>'+
        '</div></div>'+
        '<div class="ipe-hint">当前选中的角色锚点会随提取请求一起发送</div>'+
        '<div class="ipe-anchor-guide ipe-cast-box"><div class="ipe-anchor-guide-title"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">🧷 人物锁 <input type="checkbox" id="ipe-cast-lock"></label></div>'+
            '<div id="ipe-cast-status" class="ipe-hint"></div>'+
            '<div class="ipe-preview-actions" style="margin-top:6px"><button id="ipe-cast-scan" class="ipe-btn" type="button">🔍 自动提取人物外貌</button></div>'+
            '<div class="ipe-hint">'+IPE_CAST_SCAN_HINT+'</div>'+
            '<details class="ipe-cast-more" style="margin-top:6px"><summary class="ipe-hint" style="cursor:pointer">更多：提取温度 · 思考强度</summary>'+
                '<label>提取温度（越低措辞越稳；留空 = 不发）<input type="number" id="ipe-img-temp" min="0" max="2" step="0.1" placeholder="0.2"></label>'+
                '<label>思考强度（自动 = 模型默认）<select id="ipe-img-effort"></select></label>'+
                '<div class="ipe-hint">提取生图词、整理外貌都用这个。只对会思考的模型有意义（Claude、o 系列、gpt-5）；low 一般够用，越高越慢越费。中转发 reasoning_effort；A 社官方地址发 output_config.effort（minimal 只有 GPT 认，官方按 low 发；xhigh、max 只有 Claude 认）。</div>'+
            '</details>'+
        '</div>');

    h += secHTML("extract-rules","提取规则", true,
        '<label>规则预设<select id="ipe-rule-slot"></select></label>'+
        '<label>规则名称<input type="text" id="ipe-rule-name" value="" placeholder="例如：GPT-image-2 / NAI / NanoBanana"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-rule-add" class="ipe-btn" type="button">新增规则</button>'+
            '<button id="ipe-rule-delete" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-rule-lock" class="ipe-btn" type="button">🔒 锁到这张卡</button>'+
            '<button id="ipe-rule-unlock" class="ipe-btn" type="button" style="display:none">🔓 解锁</button>'+
        '</div>'+
        '<div id="ipe-rule-lock-info" class="ipe-hint"></div>'+
        '<textarea id="ipe-extract-rules" rows="5" placeholder="例：输出英文自然语言描述；不要参数；不要解释；适配当前生图模型..."></textarea>'+
        '<div class="ipe-hint">当前选中的提取规则会随提取请求一起发送</div>'+
        '<label style="margin-top:8px">这条规则推荐的公共块（🎲 盲盒里公共块选「跟着规则」时用）<select id="ipe-rule-common"></select></label>'+
        '<label style="margin-top:8px">正文标签（主 AI 拿哪个标签包正文）<input type="text" id="ipe-body-tag" placeholder="content"></label>'+
        '<div class="ipe-hint">生图和挂账都只从这个标签里取正文（这楼没有就用整楼）；新楼这个标签开了没收尾 = 正文没写完，自动生图、自动挂账先不跑。默认 content，你的预设用别的就改成别的，不用带尖括号，几个就逗号隔开（content, 正文）。留空 = 不认标签：取正文照老样子认 &lt;content&gt;，不查写没写完，只拦空回。跟挂账页「高级设置」里那格是同一个。</div>');

    h += secHTML("preview","预览", false,
        '<div style="margin-bottom:6px;color:#888;font-size:12px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">显示快捷入口 <input type=\"checkbox\" id=\"ipe-show-quick-entry\"'+(c.showQuickEntry?' checked':'')+'></label></div>'+
        '<div style="margin-bottom:6px;color:#888;font-size:12px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row" title="关掉 = 浮标不再泛波纹、不带阴影；挂账 / 生图时的脉冲和小灯照常">浮标动效（波纹 + 阴影） <input type="checkbox" id="ipe-quick-motion"'+(c.quickEntryMotion!==false?' checked':'')+'></label></div>'+
        '<div style="margin-bottom:6px;color:#888;font-size:12px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">自动注入 <input type="checkbox" id="ipe-auto-inject"'+(c.autoInject?' checked':'')+'></label></div>'+
        '<div style="margin-bottom:6px;color:#888;font-size:12px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row" title="开新聊天时，开场白也会被当成新楼自动提取出图。关掉 = 开场白不自动提取，要图点「手动提取」">开场白也自动出图 <input type="checkbox" id="ipe-auto-greeting"'+(c.imgAutoGreeting!==false?' checked':'')+'></label></div>'+
        '<div style="margin-bottom:6px;color:#888;font-size:12px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">分层提取（镜头 / 环境 / 氛围 / 人物 / 动作） <input type="checkbox" id="ipe-layered"></label></div>'+
        '<div id="ipe-status" class="ipe-preview-status">'+ipeIdleStatusText()+'</div>'+
        /* 2.26.0 实况：流式收到的思考与输出边收边显示，跑完也留着；第一次请求前藏着 */
        '<details id="ipe-live" class="ipe-fold ipe-live" data-ipe-fold="panel-image-live" open style="display:none">'+
            '<summary><span id="ipe-live-title">🛰 实况</span><span id="ipe-live-meta" class="ipe-live-meta"></span></summary>'+
            '<div class="ipe-fold-body">'+
                '<div id="ipe-live-think-wrap" style="display:none"><div class="ipe-live-label">💭 思考</div><div id="ipe-live-think" class="ipe-live-think"></div></div>'+
                '<div class="ipe-live-label">✍️ 输出</div><div id="ipe-live-out" class="ipe-live-out"></div>'+
            '</div>'+
        '</details>'+
        '<div id="ipe-layers-box" style="display:none">'+
            ipeImgLayerRowsHTML("ipe", false)+
            '<div class="ipe-hint" style="margin-top:6px">锁住的层不重提，原样沿用框里那段；「只重摇这层」= 其余各层临时锁定。场景没换时环境层、基调没变时氛围层，自动沿用本聊天上一楼。模板可用 {Camera} {Env} {Mood} {Chars} {Pose} 单独放置，{Description} 拿剩下的层；只写 {Description} 就是五层拼成一段。下面这框是拼好的整段，直接改也行。</div>'+
        '</div>'+
        '<textarea id="ipe-preview-text" rows="6" placeholder="生成的 Description 将显示在这里…"></textarea>'+
        ipeRecipeButtons("ipe") +
        '<label>📌 本卡长期指令（最高优先级，每楼都带）</label>'+
        '<textarea id="ipe-card-order" rows="2" placeholder="例：顾寒脖子上的纹身必须提取；陆星河左耳的耳钉必须提取"></textarea>'+
        '<div id="ipe-card-order-info" class="ipe-hint"></div>'+
        '<label>补充指令<input type="text" id="ipe-supplement" placeholder="例：这段是冷战不是撒娇"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px;align-items:center"><select id="ipe-supp-presets" style="flex:1;min-width:0"><option value="">常用短语…</option></select>'+
        '<button id="ipe-supp-save" class="ipe-btn" style="flex:none" title="把补充指令框里这句存起来">存为常用</button>'+
        '<button id="ipe-supp-del" class="ipe-btn" style="flex:none" title="删掉下拉里选中的那条">删</button></div>'+
        '<div class="ipe-preview-actions">'+
        '<button id="ipe-btn-save-now" class="ipe-btn">保存设置</button><button id="ipe-btn-extract" class="ipe-btn">手动提取</button>'+
        '<button id="ipe-btn-stop" class="ipe-btn" disabled>打断请求</button>'+
        '<button id="ipe-btn-reroll" class="ipe-btn" title="重提这一楼，提完直接换掉楼尾原来那段 &lt;draw&gt;，不用再点确认注入">重新生成<small class="ipe-btn-sub">（自动注入）</small></button>'+
        '<button id="ipe-btn-inject" class="ipe-btn ipe-btn-primary" disabled>确认注入</button></div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px;align-items:center"><select id="ipe-reinject-tpl" style="flex:1;min-width:0"></select>'+
        '<button id="ipe-btn-reinject" class="ipe-btn" style="flex:none">换画风重注入</button></div>'+
        '<div class="ipe-hint">不重新提取：换个画风模板，把这楼楼尾那块 &lt;draw&gt; 按新模板重拼一遍替换掉，旧的不留。这里选的就是「画风模板」里的模板预设，两边同步。</div>');

    h += secHTML("ledger","\uD83D\uDCCB 账本（本聊天）", false,
        '<div id="ipe-ledger-chatkey" class="ipe-hint" style="margin-bottom:6px"></div>'+
        '<label>账本（副 AI 记的，你也能直接改）</label>'+
        '<textarea id="ipe-ledger-text" rows="6" placeholder="左肩刀伤&#10;答应她周末去看展"></textarea>'+
        '<label style="margin-top:8px">\u26A0\uFE0F User 指令（压过账本与副 AI 的判断）</label>'+
        '<textarea id="ipe-ledger-order" rows="2" placeholder="例：伤先别好，我还要写；这条约定先别结清"></textarea>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-ledger-save" class="ipe-btn ipe-btn-primary" type="button">保存账本</button>'+
            '<button id="ipe-ledger-reload" class="ipe-btn" type="button">重新读取</button>'+
        '</div>'+
        '<label style="margin-top:8px">\uD83D\uDCAC 这次额外说一句（可留空；只对下一次挂账有效）</label>'+
        '<textarea id="ipe-ledger-extra" rows="2" placeholder="例：伤挂了八轮了，这轮该写好转；念想那层别凑满三条"></textarea>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-ledger-run" class="ipe-btn ipe-btn-primary" type="button">\uD83E\uDD16 重新挂账（读最后一楼，先给你看）</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" id="ipe-ledger-reconcile-box" style="display:none;margin-top:6px">'+
            '<button id="ipe-ledger-reconcile" class="ipe-btn" type="button">\uD83D\uDD04 重roll完点我对账（删楼不用管）</button>'+
        '</div>'+
        '<div id="ipe-ledger-preview-box" style="display:none;margin-top:8px">'+
            '<label>\uD83D\uDC40 副 AI 刚才说了什么（可直接改）</label>'+
            '<textarea id="ipe-ledger-preview" rows="10"></textarea>'+
            '<div class="ipe-preview-actions" style="margin-top:6px">'+
                '<button id="ipe-ledger-adopt" class="ipe-btn ipe-btn-primary" type="button">\u2713 采用</button>'+
                '<button id="ipe-ledger-reroll" class="ipe-btn" type="button">\uD83C\uDFB2 重 roll</button>'+
                '<button id="ipe-ledger-preview-close" class="ipe-btn" type="button">收起</button>'+
            '</div>'+
            '<button type="button" class="ipe-btn ipe-diff" id="ipe-ledger-diff" hidden>对照压缩前后</button>'+
            '<div id="ipe-ledger-preview-tip" class="ipe-hint"></div>'+
        '</div>'+
        '<div class="ipe-preview-actions">'+
            '<button id="ipe-ledger-compress" class="ipe-btn" type="button" title="让副 AI 合并已了结的支线、精简语言；压完先预览，采用才落账">\uD83D\uDDDC 压缩一版</button>'+
            '<button id="ipe-ledger-export" class="ipe-btn" type="button">\u2B07 \u5BFC\u51FA\u8D26\u672C</button>'+
            '<button id="ipe-ledger-import" class="ipe-btn" type="button">\u2B06 \u5BFC\u5165\u8D26\u672C</button>'+
            '<button id="ipe-ledger-ep" class="ipe-btn" type="button">\u{1F50D} \u770B\u8D34\u8033</button>'+
            '<button id="ipe-notice-demo" class="ipe-btn" type="button" title="看看报错卡长什么样，不动账本">\uD83D\uDD14 试一下报错卡</button>'+
        '</div>'+
        '<input type="file" id="ipe-ledger-file" accept=".json,application/json" style="display:none">'+
        '<div class="ipe-preview-actions" style="margin-top:6px;align-items:center"><select id="ipe-ledger-inherit-sel" style="flex:1;min-width:0"><option value="">从别的聊天继承账本…</option></select>'+
        '<button id="ipe-ledger-inherit" class="ipe-btn" style="flex:none" type="button">继承这份</button></div>'+
        '<div class="ipe-hint">同一张卡开新聊天时用：把别的聊天的现任账本复制过来当起手（★ 是同一个角色的）。盖本聊天当前楼号的戳，这里原有的账本先进历史。</div>'+
        '<div id="ipe-ledger-ep-box" style="display:none;margin-top:6px">'+
            '<div style="font-size:12px;opacity:.7;margin-bottom:4px">\u{1F50D} \u8D34\u8033\u81EA\u68C0\uFF08\u53EA\u8BFB\uFF0C\u4E0D\u4F1A\u8FDB\u8D26\u672C\uFF09</div>'+
            '<pre id="ipe-ledger-ep-out" style="white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto;font-size:12px;line-height:1.5;margin:0;padding:8px;border-radius:8px;background:rgba(127,127,127,.10)"></pre>'+
            '<button id="ipe-ledger-ep-close" class="ipe-btn" type="button" style="margin-top:6px">\u6536\u8D77</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" id="ipe-ledger-stop" style="display:none">'+
            '<button id="ipe-ledger-stop-btn" class="ipe-btn" type="button">\u23F9 中断这次挂账</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" id="ipe-ledger-force" style="display:none">'+
            '<button id="ipe-ledger-force-btn" class="ipe-btn" type="button">\u26A0\uFE0F 强制采用这次结果</button>'+
        '</div>'+
        '<div id="ipe-ledger-status" class="ipe-preview-status" style="margin-top:6px"></div>'+
        '<details class="ipe-fold"><summary>\u23F1 后悔药（改错了从这儿找回来）</summary><div class="ipe-fold-body">'+
            '<pre id="ipe-ledger-age" class="ipe-ledger-age"></pre>'+
            '<label>存过的旧账本<select id="ipe-ledger-vers"></select></label>'+
            '<div class="ipe-preview-actions" style="margin-top:2px">'+
                '<button id="ipe-ledger-rollback" class="ipe-btn" type="button">换回这版</button>'+
                '<button id="ipe-ledger-view" class="ipe-btn" type="button">先看看</button>'+
            '</div>'+
            '<div class="ipe-hint">一层楼一份账，留几份跟着上面「读几轮」的旋钮走。删楼/重roll后楼没了的账会自动碎掉，不用你管。</div>'+
        '</div></details>'+
        '<div class="ipe-hint">账本存在本聊天里（chat_metadata 主档 + 本地镜像）。切换聊天会各用各的。</div>'+
        '<hr style="border:none;border-top:1px solid rgba(255,255,255,.10);margin:12px 0">'+
        '<div style="font-weight:600;font-size:12px;margin-bottom:6px">\uD83E\uDD16 副 AI（谁来记账）</div>'+
        '<label>挂账用哪套 API<select id="ipe-ledger-api"></select></label>'+
        '<div class="ipe-hint" style="margin-bottom:6px">在生图页配好地址密钥，这儿选一套用。跟生图各用各的，不打架。</div>'+
        '<div class="ipe-preview-actions" style="margin-bottom:8px">'+
            '<button id="ipe-ledger-test" class="ipe-btn" type="button">测试连接（测的是上面这套 API）</button>'+
        '</div>'+
        '<details class="ipe-fold"><summary>\u2699\uFE0F 高级设置（不懂就别动，默认就挺好）</summary><div class="ipe-fold-body">'+
            '<div class="ipe-hint">副 AI 每次能看到：本卡要点 + User 指令 + 最近几楼摘要 + 最近几版账本 + 楼层数 + 这一楼正文。不看角色卡和世界书。</div>'+
            '<label>正文标签（主 AI 拿哪个标签包正文）<input type="text" id="ipe-ledger-body-tag" placeholder="content"></label>'+
            '<div class="ipe-hint">「这一楼正文」只从这个标签里取（这楼没有就用整楼）；新楼这个标签开了没收尾 = 正文没写完，自动挂账、自动生图先不跑。默认 content，预设用别的就改成别的，不用带尖括号，几个就逗号隔开。留空 = 不认标签：照老样子认 &lt;content&gt;，不查写没写完，只拦空回。跟生图页「提取规则」里那格是同一个。</div>'+
            '<label>让它往回看几楼（0 = 不看）<input type="text" inputmode="numeric" id="ipe-ledger-rep-floors" placeholder="10"></label>'+
            '<label>摘要起始标签<input type="text" id="ipe-ledger-rep-open" placeholder="&lt;report&gt;"></label>'+
            '<label>摘要结束标签<input type="text" id="ipe-ledger-rep-close" placeholder="&lt;/report&gt;"></label>'+
            '<label>让它看最近几版账本<select id="ipe-ledger-vn"></select></label>'+
            '<div class="ipe-hint" style="margin-top:8px">下面两格一般不用动。只有当你的预设本来就在用别的标签（比如 &lt;掛帳&gt;）时，改成一样的就不用套两层。</div>'+
            '<label>账本起始标签<input type="text" id="ipe-ledger-tag-open" placeholder="&lt;ledger&gt;"></label>'+
            '<label>账本结束标签<input type="text" id="ipe-ledger-tag-close" placeholder="&lt;/ledger&gt;"></label>'+
            '<div class="ipe-preview-actions" style="margin-top:2px"><button id="ipe-ledger-tag-reset" class="ipe-btn" type="button">恢复成 &lt;ledger&gt;</button></div>'+
            '<div style="color:#888;font-size:12px;margin-top:10px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">允许副 AI 回「没变化」省一次重写 <input type="checkbox" id="ipe-ledger-nochange"></label></div>'+
            '<div class="ipe-hint">默认关。开了能省 token，但状态快照式的预设容易被它当借口天天不更新。</div>'+
            '<div style="color:#888;font-size:12px;margin-top:10px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">流式接收（思考模型必开） <input type="checkbox" id="ipe-ledger-stream"></label></div>'+
            '<div class="ipe-hint">默认开。副 AI 边想边把字节流回来，中转不会因为「半天没动静」把连接掐断；关了就是老的整包干等。</div>'+
            '<label>空闲超时（秒，0 = 永不）<input type="text" id="ipe-ledger-idle" placeholder="300"></label>'+
            '<div class="ipe-hint">不是总时长，是「连续多少秒一个字节都没收到」才判死，思考再久只要连接活着就不算。超时算一次失败，自动挂账连撞两次照样自动关。</div>'+
            '<label>思考强度（自动 = 模型默认）<select id="ipe-ledger-effort"></select></label>'+
            '<div class="ipe-hint">只对会思考的模型有意义（Claude、o 系列、gpt-5）。记账一般 low 就够，high 一楼能想好几分钟。中转发 reasoning_effort；A 社官方地址发 output_config.effort（minimal 只有 GPT 认，官方按 low 发；xhigh、max 只有 Claude 认）。</div>'+
            '<label>输出上限（token，0 = 不发）<input type="text" id="ipe-ledger-maxtok" placeholder="0"></label>'+
            '<div class="ipe-hint">思考 token 和正文共用这个上限。中转给的默认值太小时，思考模型会把额度想光、正文交白卷（状态行会报 finish_reason=length）。填 16000 之类的大数压过它。</div>'+
            '<div id="ipe-ledger-size" class="ipe-hint" style="margin-top:6px"></div>'+
        '</div></details>'+
        '<details class="ipe-fold" id="ipe-ledger-nsfw-fold" style="display:none" open><summary>\uD83D\uDD1E NSFW 槽 · 挂账规则（标记为 nsfw 时用这套）</summary><div class="ipe-fold-body">'+
        '<label>规则预设<select id="ipe-ledger-prompt-n-slot"></select></label>'+
        '<label>预设名称<input type="text" id="ipe-ledger-prompt-n-name" placeholder="例：现代 NSFW / 古代 NSFW"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-ledger-prompt-n-add" class="ipe-btn" type="button">新增</button>'+
            '<button id="ipe-ledger-prompt-n-del" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<textarea id="ipe-ledger-prompt-n" rows="7" placeholder="亲密场景下副 AI 该怎么记账。留空则回落到 Normal 槽。"></textarea>'+
        '<div class="ipe-hint">这个槽有自己的预设库，跟上面 Normal 槽互不混。一次只用一个槽：楼尾标记 nsfw 用这套，normal 用上面那套。</div>'+
        '</div></details>'+
        '<details class="ipe-fold"><summary>\uD83C\uDFAD 场景模式（楼尾标记二选一：Normal 槽 / NSFW 槽）</summary><div class="ipe-fold-body">'+
            '<div style="color:#888;font-size:12px"><label class="ipe-switch-left" style="display:flex;align-items:center;gap:10px;flex-direction:row;justify-content:flex-start"><input type="checkbox" id="ipe-ledger-mode-on"> 启用场景模式（开了才出现 NSFW 槽）</label></div>'+
            '<div class="ipe-hint">与枢轨共用楼尾标记 &lt;route&gt;nsfw&lt;/route&gt; / &lt;route&gt;normal&lt;/route&gt;。小海螺据此在两个槽之间二选一，枢轨据此换整套预设。没标记沿用上一楼。默认也兼容旧 &lt;ipe_mode&gt;，正文里引用标签不会误触，标记发给副 AI 前会剥掉。</div>'+
            '<label>监听标签名（逗号分隔）<input type="text" id="ipe-ledger-mode-tag" placeholder="route, ipe_mode"></label>'+
            '<label>手动锁定<select id="ipe-ledger-mode-manual"></select></label>'+
            '<div class="ipe-hint">「自动」= 听标记。锁定某个槽就一直用它，模型判断错了拨这个纠正，改回自动继续听。</div>'+
            '<label style="margin-top:8px">给主 AI 的那几句（复制进常驻区）</label>'+
            '<textarea id="ipe-ledger-mode-snippet" rows="4" readonly></textarea>'+
            '<div id="ipe-ledger-mode-now" class="ipe-hint"></div>'+
        '</div></details>'+
        '<div style="color:#888;font-size:12px;margin-bottom:8px"><label class="ipe-switch-left" style="display:flex;align-items:center;gap:10px;flex-direction:row;justify-content:flex-start"><input type="checkbox" id="ipe-ledger-auto"> 自动挂账（每来一楼跑一次）</label></div>'+
        '<div style="color:#888;font-size:12px;margin-bottom:8px"><label class="ipe-switch-left" style="display:flex;align-items:center;gap:10px;flex-direction:row;justify-content:flex-start" title="开新聊天时，开场白也是一条 AI 楼，自动挂账会给它记一笔。关掉 = 开场白不自动挂，要挂点「重新挂账」"><input type="checkbox" id="ipe-ledger-auto-greeting"> 开场白也自动挂账</label></div>'+
        '<div id="ipe-ledger-auto-hint" class="ipe-hint" style="display:none;margin:-2px 0 8px;line-height:1.6"></div>'+
        '<details class="ipe-fold" open><summary>\uD83D\uDCDD 挂账规则（想记什么写在这儿）</summary><div class="ipe-fold-body">'+
        '<label>规则预设<select id="ipe-ledger-prompt-slot"></select></label>'+
        '<label>预设名称<input type="text" id="ipe-ledger-prompt-name" placeholder="例：修仙 / 爱情 / 大世界"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-ledger-prompt-add" class="ipe-btn" type="button">新增</button>'+
            '<button id="ipe-ledger-prompt-del" class="ipe-btn" type="button">删除当前</button>'+
            '<button id="ipe-ledger-prompt-reset" class="ipe-btn" type="button">恢复默认</button>'+
        '</div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-ledger-prompt-lock" class="ipe-btn" type="button">🔒 锁到这张卡</button>'+
            '<button id="ipe-ledger-prompt-unlock" class="ipe-btn" type="button" style="display:none">🔓 解锁</button>'+
        '</div>'+
        '<div id="ipe-ledger-prompt-lock-info" class="ipe-hint"></div>'+
        '<textarea id="ipe-ledger-prompt" rows="7" placeholder="告诉副 AI：这张卡该挂什么"></textarea>'+
        '<div class="ipe-hint">想记什么、分几层、什么格式，随你写。包裹格式插件自己会加，不用管。</div>'+
        '<div class="ipe-preview-actions" style="margin-top:6px">'+
            '<button id="ipe-lrule-export" class="ipe-btn" type="button">\u2B07 导出全部规则</button>'+
            '<button id="ipe-lrule-export-cur" class="ipe-btn" type="button">\u2B07 只导出当前这套</button>'+
            '<button id="ipe-lrule-import" class="ipe-btn" type="button">\u2B06 导入规则包</button>'+
            '<button id="ipe-lrule-copy" class="ipe-btn" type="button">\uD83D\uDCCB 复制当前这套</button>'+
            '<button id="ipe-lrule-paste" class="ipe-btn" type="button">\uD83D\uDCE5 粘贴导入</button>'+
        '</div>'+
        '<input type="file" id="ipe-lrule-file" accept=".json,application/json" style="display:none">'+
        '<div class="ipe-hint">包里装：挂账规则、NSFW 挂账规则、本卡要点，「全部」再带上改过的压缩指令；不含账本、API 与密钥。「只导出当前这套」= 当前选中的规则和要点，发给别人用这个，对方导入后直接选中。导入按名字合并，同名覆盖前会问。<br>不想传文件：「📋 复制当前这套」拷成一段文字发过去，对方「📥 粘贴导入」贴上，先看清单、勾了才导。</div>'+
        '<details class="ipe-fold"><summary>\uD83D\uDD27 插件到底在背后干了什么</summary><div class="ipe-fold-body">'+
            '<pre id="ipe-ledger-protocol" class="ipe-ledger-age" style="max-height:none"></pre>'+
            '<div id="ipe-ledger-tagwarn" class="ipe-hint" style="line-height:1.6"></div>'+
        '</div></details>'+
        '<label style="margin-top:8px">本卡要点 / 世界观硬设定<select id="ipe-ledger-note-slot"></select></label>'+
        '<label>要点名称<input type="text" id="ipe-ledger-note-name" placeholder="例：707号室"></label>'+
        '<div class="ipe-preview-actions" style="margin-top:2px">'+
            '<button id="ipe-ledger-note-add" class="ipe-btn" type="button">新增</button>'+
            '<button id="ipe-ledger-note-del" class="ipe-btn" type="button">删除当前</button>'+
        '</div>'+
        '<textarea id="ipe-ledger-note" rows="4" placeholder="只写会影响判定的硬设定，例：此人体质特殊，外伤两日即愈"></textarea>'+
        '<div class="ipe-hint">别贴整张角色卡——副 AI 读了人设会开始共情，判断就跟着剧情跑偏了。</div>'+
        '</div></details>'+
        '<hr style="border:none;border-top:1px solid rgba(255,255,255,.10);margin:12px 0">'+
        '<div style="color:#888;font-size:12px;margin-bottom:6px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">在楼里显示账本（只进画面，不进存档） <input type="checkbox" id="ipe-ledger-inline"></label></div>'+
        '<div style="color:#888;font-size:12px;margin-bottom:6px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">贴耳注入（模型读得到，楼里读不到） <input type="checkbox" id="ipe-ledger-ep-enabled"></label></div>'+
        '<div style="color:#888;font-size:12px;margin-bottom:2px"><label style="display:flex;align-items:center;gap:6px;flex-direction:row">重 roll 时这一发不带「本轮必须」 <input type="checkbox" id="ipe-ledger-reroll-trim"></label></div>'+
        '<div class="ipe-hint" style="margin-bottom:6px">上一楼挂完的账里给「这一轮」下的硬要求，重 roll 几次都是同一份，剧情就老在同一个点打转。开了以后：重 roll 那一发，标题带「本轮必须」的那一段换成「本轮无硬性约束」再贴给主 AI，其余账本照常；roll 完、发下一条时恢复原样。只改贴给主 AI 的，账本不动。你的预设用别的标题，去「贴耳细节」里改关键词。</div>'+
        '<details class="ipe-fold"><summary>\uD83D\uDDDC 压缩账本（合并没用的支线、精简语言）</summary><div class="ipe-fold-body">'+
            '<div class="ipe-hint">账本只增不减，跑到几百楼贴耳好几千字。点账本区的「压缩一版」，副 AI 按下面的指令重写一版更短的，先进预览，你看过点采用才落账；压缩前那版进历史可回滚。插件不会自动压。</div>'+
            '<label>压缩指令（留空用内置默认）<textarea id="ipe-ledger-compress-prompt" rows="6" placeholder="' + esc(IPE_LEDGER_COMPRESS_DEFAULT).replace(/\n/g, "&#10;") + '"></textarea></label>'+
            '<div class="ipe-preview-actions"><button id="ipe-ledger-compress-reset" class="ipe-btn" type="button">还原内置默认</button></div>'+
            '<label>账本超过多少字提醒<input type="number" id="ipe-ledger-compress-warn" min="0" step="500"></label>'+
            '<div class="ipe-hint">只是版本信息那行多一句提醒，0 = 不提醒。</div>'+
        '</div></details>'+
        '<details class="ipe-fold"><summary>\uD83C\uDFA7 贴耳细节（想看模型到底读到什么）</summary><div class="ipe-fold-body">'+
            '<label>注入深度<select id="ipe-ledger-ep-depth"></select></label>'+
            '<div class="ipe-hint">数字越小越靠近最新一楼。默认 2 就挺好。</div>'+
            '<label style="margin-top:6px">重 roll 时去掉的段落：标题里含<input type="text" id="ipe-ledger-reroll-kw" placeholder="留空 = 本轮必须, 本轮提示"></label>'+
            '<div class="ipe-hint">段落标题 = 一行开头是【…】、# 标题，或者整行加粗；从标题含这几个字的那行，到下一个段落标题为止。留空 = 本轮必须。 好几个关键词用逗号分开，留空就是内置的「本轮必须、本轮提示」。</div>'+
            '<div style="color:#888;font-size:12px;margin:8px 0 2px;display:flex;align-items:center;gap:6px;flex-wrap:wrap"><input type="checkbox" id="ipe-ledger-wait"> <span>发消息前等挂账跑完，最多</span> <input type="number" id="ipe-ledger-wait-sec" min="5" max="600" step="5" style="width:64px;padding:3px 6px"> <span>秒</span></div>'+
            '<div class="ipe-hint">副 AI 还在挂账时你发了下一条，酒馆会先等账落下、贴耳换新再送出去；超时就照发并提醒。重 roll 不等。</div>'+
            '<div style="color:#888;font-size:12px;margin:8px 0 2px;display:flex;align-items:center;gap:6px"><input type="checkbox" id="ipe-ledger-retry"> <span>挂账失败自动重试一次（网络错 / 5xx / 超时）</span></div>'+
            '<label style="margin-top:6px">模型实际读到的原文</label>'+
            '<pre id="ipe-ledger-ep-preview" class="ipe-ledger-age"></pre>'+
            '<div class="ipe-hint">不占楼层、不进聊天记录，一轮一换。</div>'+
        '</div></details>',
        "ledger");
    h += secHTML("bind", "\uD83C\uDF9B 预设绑卡", false, "", "bind");   // 2.52.0 第三页：里面的东西由 ipeBindArrange 搭

    h += '</div><div class="ipe-footer">by ' + IPE_CREDITS + ' \u00B7 v' + IPE_VERSION + '</div>';
    panel.innerHTML = h;
    ipeRootDocument().body.appendChild(panel);
    ipeApplyTheme();
}

// v2.19.1: rearrange existing nodes before binding; preserve IDs, values and request handlers.
function ipeFoldStates() {
    try { return JSON.parse(ipeRootWindow().localStorage.getItem("ipe-ui-folds-v1") || "{}") || {}; }
    catch (e) { return {}; }
}
function ipeRememberFold(key, open) {
    try { var state = ipeFoldStates(); state[key] = !!open; ipeRootWindow().localStorage.setItem("ipe-ui-folds-v1", JSON.stringify(state)); } catch (e) {}
}
function ipeArrangeUI() {
    var d = ipeRootDocument();
    function wrap(start, end, key, title, open) {
        if (!start || start.parentNode === null || (end && end.parentNode !== start.parentNode)) return null;
        var fold = d.createElement("details"), summary = d.createElement("summary"), body = d.createElement("div");
        fold.className = "ipe-fold ipe-organized-card"; fold.dataset.ipeFold = key; fold.open = !!open;
        summary.textContent = title; body.className = "ipe-fold-body";
        start.parentNode.insertBefore(fold, start); fold.appendChild(summary); fold.appendChild(body);
        while (start && start !== end) { var next = start.nextSibling; body.appendChild(start); start = next; }
        return fold;
    }
    var panel = q("#ipe-panel"), drawer = q("#ipe-drawer");
    if (panel && !panel.dataset.ipeOrganized) {
        panel.dataset.ipeOrganized = "1";
        var preview = q("#ipe-section-preview");
        if (preview) preview.parentNode.insertBefore(preview, preview.parentNode.firstChild);
    }
    if (drawer && !drawer.dataset.ipeOrganized) {
        drawer.dataset.ipeOrganized = "1";
        var image = drawer.querySelector('[data-ipe-tab="image"]');
        if (image) {
            var markers = Array.from(image.children).filter(function(el){ return el.tagName === "HR" && el.nextElementSibling && el.nextElementSibling.tagName === "SMALL" && el.nextElementSibling.querySelector("b"); });
            /* 2.26.0 补上 common：2.23.0 加了「公共块」小标题却没补名字，之后整体错一格——
               抽屉里被当成「预览」挪到最上面展开的其实是「提取规则」，真正的预览（状态行、提取 / 打断按钮）压在最底下还折着 */
            var keys = ["api", "system", "template", "common", "anchors", "rules", "preview"];
            markers.forEach(function(marker, i){
                var heading = marker.nextElementSibling;
                var card = wrap(marker, markers[i + 1] || null, "drawer-image-" + keys[i], heading.textContent, keys[i] === "preview");
                marker.remove(); heading.remove();
                if (keys[i] === "preview") image.insertBefore(card, image.firstChild);
            });
        }
        var tabs = drawer.querySelector(".ipe-tabs");
        if (tabs) tabs.parentNode.insertBefore(tabs, tabs.parentNode.firstChild);
        var rule = q("#iped-ledger-prompt-slot"), note = q("#iped-ledger-note");
        if (rule && note) wrap(rule.previousElementSibling, note.nextElementSibling.nextElementSibling, "drawer-ledger-rules", "挂账规则与本卡要点", false);
    }
    ["ipe", "iped"].forEach(function(prefix){
        var api = q("#" + prefix + "-ledger-api"), test = q("#" + prefix + "-ledger-test");
        if (api && test && !api.closest("details")) {
            var label = prefix === "ipe" ? api.parentElement : api.previousElementSibling;
            var heading = label.previousElementSibling;
            var start = heading.previousElementSibling;
            var card = wrap(start, test.parentElement.nextElementSibling, prefix + "-ledger-api", "副 AI · API 配置", false);
            if (card) { start.remove(); heading.remove(); }
        }
        var prompt = q("#" + prefix + "-ledger-prompt"), nsfw = q("#" + prefix + "-ledger-nsfw-fold");
        if (prompt && prompt.closest("details") && !prompt.closest("details").dataset.ipeMemoryBound) prompt.closest("details").removeAttribute("open");
        if (nsfw && !nsfw.dataset.ipeMemoryBound) nsfw.removeAttribute("open");
    });
    ipeArrangeLedgerDesk();
    ipeArrangeImageLayout();   // 2.29.0 生图页也按「多久用一次」归组
    try { ipeBindArrange(); } catch(eBd) {}   // 2.52.0 第三页「预设绑卡」
    try { ipeGachaBindFocus(); ipeGachaRefreshUI(); } catch(eGa) {}   // 2.50.0
    var state = ipeFoldStates();
    d.querySelectorAll("#ipe-panel .ipe-section").forEach(function(section){
        if (typeof state[section.id] === "boolean") section.classList.toggle("collapsed", !state[section.id]);
        var header = section.querySelector(".ipe-section-header");
        if (header) header.setAttribute("aria-expanded", String(!section.classList.contains("collapsed")));
    });
    d.querySelectorAll("#ipe-panel .ipe-fold, #ipe-drawer .ipe-fold").forEach(function(fold){
        if (fold.dataset.ipeMemoryBound) return;
        var control = fold.querySelector("[id]");
        var key = fold.dataset.ipeFold || fold.id || (control && control.id);
        if (!key) return;
        fold.dataset.ipeMemoryBound = "1";
        if (typeof state[key] === "boolean") fold.open = state[key];
        fold.addEventListener("toggle", function(){ ipeRememberFold(key, fold.open); });
    });
}

/* ============================================================
   2.29.0 排布：按「多久用一次」分层
   控件本身一个不动（id、绑定、读写都照旧），只在页面搭好以后把它们所在的行挪进该去的组：
   每楼都看的放最上面（工作台），按卡填一次的其次，调一次就不动的折叠起来，备份 / 外观折得最深；同一件事的开关放一起。
   行 = 控件往上爬到容器（区块正文 / 折叠正文 / 桌面卡 / 页签）的那一层。抽屉里标题是单独一行 <label>、提示是跟在后面的 <small>，
   浮窗里提示是 .ipe-hint，都算这一行的，跟着一起挪。
   ============================================================ */
function ipeUiIsContainer(el) {
    if (!el || el.nodeType !== 1) return true;
    var cl = el.classList;
    return el.tagName === "DETAILS" || el.hasAttribute("data-ipe-tab")
        || cl.contains("ipe-section-body") || cl.contains("ipe-fold-body") || cl.contains("ipe-desk-content") || cl.contains("ipe-desk-settings")
        || cl.contains("ipe-sections") || cl.contains("inline-drawer-content") || cl.contains("ipe-switch-row") || cl.contains("ipe-switch-notes")
        || cl.contains("ipe-desk-overview") || cl.contains("ipe-btn-grid");
}
function ipeUiRow(el) {
    if (!el) return null;
    while (el.parentElement && !ipeUiIsContainer(el.parentElement)) el = el.parentElement;
    return el;
}
function ipeUiIsHint(n) { return !!n && n.nodeType === 1 && (n.tagName === "SMALL" || n.classList.contains("ipe-hint")); }
/* 这一行连同它的标题行、提示行 */
function ipeUiRowGroup(el) {
    var row = ipeUiRow(el); if (!row) return [];
    var out = [row], p = row.previousElementSibling, n = row.nextElementSibling;
    if (p && p.tagName === "LABEL" && !p.querySelector("input,select,textarea,button")) out.unshift(p);
    while (ipeUiIsHint(n)) { out.push(n); n = n.nextElementSibling; }
    return out;
}
/* 把这些控件所在的行挪进 target；opts.hintsTo：提示行另放一处（开关条里塞不下长提示） */
function ipeUiMove(target, ids, opts) {
    opts = opts || {};
    ids.forEach(function(id){
        var el = (typeof id === "string") ? q("#" + id) : id;
        if (!el) return;
        var row = ipeUiRow(el);
        ipeUiRowGroup(el).forEach(function(n){
            var to = (opts.hintsTo && n !== row && ipeUiIsHint(n)) ? opts.hintsTo : target;
            if (n === to || n.contains(to)) return;
            to.appendChild(n);
        });
    });
}
/* 只挪按钮本身（不带它那一排）；原来那排空了就拆掉 */
function ipeUiMoveButtons(target, ids) {
    ids.forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var old = el.parentElement;
        target.appendChild(el);
        if (old && !old.id && !ipeUiIsContainer(old) && !old.querySelector("button,input,select,textarea")) old.remove();
    });
}
function ipeUiActions(d, panel) {
    var row = d.createElement("div");
    if (panel) row.className = "ipe-preview-actions";
    else row.style.cssText = "display:flex;gap:6px;margin-top:6px;flex-wrap:wrap";
    return row;
}
function ipeUiFold(d, key, title, open) {
    var fold = d.createElement("details"), summary = d.createElement("summary"), body = d.createElement("div");
    fold.className = "ipe-fold ipe-organized-card"; fold.dataset.ipeFold = key; fold.open = !!open;
    summary.textContent = title; body.className = "ipe-fold-body";
    fold.appendChild(summary); fold.appendChild(body);
    return { fold: fold, body: body };
}
function ipeUiTitle(el, title) {
    if (!el) return;
    var t = el.classList.contains("ipe-section") ? el.querySelector(".ipe-section-header span") : el.querySelector(":scope > summary");
    if (t) t.textContent = title;
}
/* 按钮改短名 + 第二行小字（浮窗是 <button>；抽屉是 <input type=button> 只能一行，窄屏放不下，只留短名、说明进 title） */
function ipeUiBtnLabel(id, main, sub) {
    var b = q("#" + id); if (!b) return;
    if (b.tagName === "INPUT") { b.value = main; if (sub && !b.title) b.title = sub; }
    else b.innerHTML = esc(main) + (sub ? '<small class="ipe-btn-sub">' + esc(sub) + '</small>' : "");
}

/* 生图页：工作台（开关条 + 结果 + 主按钮 2×2）→ 这张卡 → 画风与规则 → API 连接（带请求参数）→ 备份与外观 */
function ipeArrangeImageLayout() {
    var d = ipeRootDocument();
    ["ipe", "iped"].forEach(function(p){
        var panel = p === "ipe";
        var root = panel ? q("#ipe-panel .ipe-sections") : q('#ipe-drawer [data-ipe-tab="image"]');
        if (!root || root.dataset.ipeLayout) return;
        root.dataset.ipeLayout = "1";
        var P = { preview: "preview", api: "api-config", system: "system-prompt", template: "base-template", common: "common-blocks", anchors: "char-anchors", rules: "extract-rules", backup: "backup" };
        function box(k) { return panel ? q("#ipe-section-" + P[k]) : root.querySelector('[data-ipe-fold="drawer-image-' + k + '"]'); }
        function body(k) { var b = box(k); return b ? b.querySelector(panel ? ":scope > .ipe-section-body" : ":scope > .ipe-fold-body") : null; }
        var work = body("preview"); if (!work) return;

        // ⑤ 备份与外观先搭好，下面各组往这儿扔
        var backup;
        if (panel) { root.insertAdjacentHTML("beforeend", secHTML("backup", "备份与外观", true, "", "image")); backup = body("backup"); }
        else { var bf = ipeUiFold(d, "drawer-image-backup", "备份与外观", false); root.appendChild(bf.fold); backup = bf.body; }
        var bh = d.createElement("div");
        if (panel) bh.className = "ipe-hint"; else bh.style.cssText = "color:#888;font-size:11px;margin-bottom:4px";
        bh.textContent = "预设包、锚点的导出导入，浮标怎么显示，都在这儿。平时用不着。";
        backup.appendChild(bh);

        // ① 工作台：开关条放最上面，排成一列、开关统一靠左（2.29.2，跟挂账页一样）；标题栏那个没字的小开关挪下来、标上字
        var sw = d.createElement("div"); sw.className = "ipe-switch-row ipe-switch-col";
        work.insertBefore(sw, work.firstChild);
        var en = q("#" + p + "-enabled");
        if (panel && en) {
            var tg = en.closest("label.ipe-toggle"), item = d.createElement("div"); item.className = "ipe-switch-item";
            if (tg && tg.title) item.title = tg.title;
            item.appendChild(d.createTextNode("自动提取 ")); item.appendChild(tg || en); sw.appendChild(item);
        } else if (en) ipeUiMove(sw, [en]);
        ipeUiMove(sw, [p + "-auto-inject", p + "-auto-greeting", p + "-layered"]);
        try { work.insertBefore(ipeGachaBuild(d, p, panel), sw.nextSibling); } catch(eGa) {}   // 2.50.0 🎲 盲盒：开关条下面一个折叠
        // 主按钮 2×2：手动提取｜重新生成｜确认注入｜打断
        var ext = q("#" + p + "-btn-extract");
        if (ext) {
            var grid = d.createElement("div"); grid.className = "ipe-btn-grid";
            ext.parentElement.parentNode.insertBefore(grid, ext.parentElement);
            ipeUiMoveButtons(grid, [p + "-btn-extract", p + "-btn-reroll", p + "-btn-inject", p + "-btn-stop"]);
        }
        // 备份与外观：预设包、锚点备份、保存设置、报错卡演示、浮标
        ipeUiMove(backup, [p + "-pack-export", p + "-pack-file"]);
        var bk = ipeUiActions(d, panel); backup.appendChild(bk);
        ipeUiMoveButtons(bk, [p + "-pack-export-anchors", p + "-btn-save-now", p + "-notice-demo"]);
        ipeUiMove(backup, [p + "-show-quick-entry", p + "-quick-motion", p + "-open-panel"]);
        try { backup.appendChild(ipeGlassBuildPicker(d, p, panel)); } catch(eGl) {}   // 2.57.0
        // 2.29.9 瘦身本聊天的生图记录（老聊天每楼存了整段 + 五层两份）
        var tidyRow = ipeUiActions(d, panel); backup.appendChild(tidyRow);
        var tidy = d.createElement(panel ? "button" : "input");
        tidy.id = p + "-tidy-extra"; tidy.type = "button";
        if (panel) { tidy.className = "ipe-btn"; tidy.textContent = "🧹 瘦身本聊天的生图记录"; } else { tidy.className = "menu_button"; tidy.value = "🧹 瘦身本聊天的生图记录"; }
        tidy.title = "老聊天每楼存了整段描述 + 五层两份，有五层的把整段删掉。整个聊天过一遍，只存一次聊天；换画风重注入照常能用。";
        tidy.addEventListener("click", function(){
            var r = ipeTidyInjectRecords();
            setStatus(r.floors ? "瘦身完成：" + r.floors + " 楼少存了约 " + Math.round(r.bytes / 1024) + " KB，聊天只存一次" : "没有可瘦的：这个聊天的生图记录已经是最省的写法", "#6ec577");
        });
        tidyRow.appendChild(tidy);
        // ④ API 连接：请求参数折叠（流式、开口时限从本区挪进去，温度、思考强度从锚点那张卡搬来）
        var apiBody = body("api");
        if (apiBody) {
            var pf = ipeUiFold(d, p + "-img-params", "请求参数（流式 · 开口时限 · 温度 · 思考强度）", false);
            apiBody.appendChild(pf.fold);
            ipeUiMove(pf.body, [p + "-img-stream", p + "-img-open", p + "-img-temp", p + "-img-effort", p + "-native"]);
        }
        try { var anBody = body("anchors"); if (anBody) anBody.appendChild(ipeNpcBuild(d, p, panel)); } catch(eNp) {}   // 2.51.0 👥 NPC 通用库：「这张卡」最下面一个折叠
        var more = root.querySelector("details.ipe-cast-more");
        if (more && !more.querySelector("input,select,textarea")) more.remove();
        // ③ 公共块只服务画风模板：并进去当子折叠
        var tpl = body("template"), common = box("common");
        if (tpl && common) {
            var cf = ipeUiFold(d, p + "-template-common", "公共块（挂在模板里的固定句）", false);
            var cb = common.querySelector(panel ? ":scope > .ipe-section-body" : ":scope > .ipe-fold-body");
            while (cb && cb.firstChild) cf.body.appendChild(cb.firstChild);
            tpl.appendChild(cf.fold); common.remove();
        }
        // 顺序：工作台 → 这张卡 → 画风与规则 → 连接 → 备份
        ["preview", "anchors", "template", "system", "rules", "api", "backup"].forEach(function(k){ var b = box(k); if (b) root.appendChild(b); });
        if (panel) { var led = q("#ipe-section-ledger"); if (led) root.appendChild(led); var bnd = q("#ipe-section-bind"); if (bnd) root.appendChild(bnd); }   // 2.52.0 第三页排在最后
        ipeUiTitle(box("anchors"), "这张卡 · 角色锚点");
        ipeUiTitle(box("api"), "API 配置 · 副 AI 连接");
    });
}

/* 挂账页：开关条 + 当前账本 + 本次挂账（长期指令、本卡要点、这次补充、主按钮 2×2）→ 规则与连接 → 历史与备份。
   控件一个不重建，只挪行。 */
function ipeArrangeLedgerDesk() {
    var d = ipeRootDocument();
    ["ipe", "iped"].forEach(function(p) {
        var text = q("#" + p + "-ledger-text");
        if (!text) return;
        var panel = p === "ipe";
        var body = panel ? q("#ipe-section-ledger .ipe-section-body") : q('#ipe-drawer [data-ipe-tab="ledger"]');
        if (!body || body.dataset.ipeDesk) return;
        body.dataset.ipeDesk = "1";
        body.classList.add("ipe-ledger-desk");
        var L = function(s){ return p + "-ledger-" + s; };
        var fold = function(s){ var el = q("#" + L(s)); return el ? el.closest("details") : null; };
        function card(title, kind, folded) {
            var box = d.createElement(folded ? "details" : "section");
            box.className = "ipe-desk-card ipe-desk-" + kind + (folded ? " ipe-fold ipe-organized-card" : "");
            if (folded) box.dataset.ipeFold = p + "-desk-" + kind;
            var heading = d.createElement(folded ? "summary" : "h3");
            heading.textContent = title; box.appendChild(heading);
            var content = d.createElement("div"); content.className = "ipe-desk-content" + (folded ? " ipe-fold-body" : ""); box.appendChild(content);
            return { box: box, content: content };
        }
        var nodes = Array.from(body.children);
        var textLabel = ipeUiRowGroup(text)[0], orderLabel = ipeUiRowGroup(q("#" + L("order")))[0], extraLabel = ipeUiRowGroup(q("#" + L("extra")))[0];
        // 卡片先挂进页面再往里挪：q() 只认页面里的，挂在内存里的卡找不到
        var hero = d.createElement("div"); hero.className = "ipe-desk-overview";
        var record = card("当前账本", "record", false), request = card("本次挂账", "request", false);
        var settings = d.createElement("section"); settings.className = "ipe-desk-settings";
        var tools = card("\u23F1 历史与备份", "tools", true);
        [hero, record.box, request.box, settings, tools.box].forEach(function(el){ body.appendChild(el); });

        // ① 开关条：自动挂账 · 开场白也挂 · 重 roll 不带本轮必须（三个归拢，排成一列、开关统一靠左；提示另起一行）
        var sw = d.createElement("div"); sw.className = "ipe-switch-row ipe-switch-col"; hero.appendChild(sw);
        var notes = d.createElement("div"); notes.className = "ipe-switch-notes"; hero.appendChild(notes);
        ipeUiMove(sw, [L("auto"), L("auto-greeting")], { hintsTo: notes });
        // 2.29.1 重 roll 那个开关的长提示放到「贴耳细节」里它的关键词格旁边，开关条只留开关
        var trimNotes = d.createElement("div");
        ipeUiMove(sw, [L("reroll-trim")], { hintsTo: trimNotes });
        var kwRow = ipeUiRow(q("#" + L("reroll-kw")));
        while (trimNotes.firstChild) { if (kwRow && kwRow.parentNode) kwRow.parentNode.insertBefore(trimNotes.firstChild, kwRow); else notes.appendChild(trimNotes.firstChild); }
        ipeUiMove(hero, [L("chatkey")]);

        ipeUiMove(record.content, [text, L("save")]);

        // ② 本次挂账：长期指令 → 本卡要点（从规则里挪上来，开新卡先填这儿）→ 这次补充 → 主按钮 2×2 → 状态 → 预览
        ipeUiMove(request.content, [L("order")]);
        var nf = ipeUiFold(d, p + "-desk-note", "本卡要点 / 世界观硬设定（每次都发给副 AI；开新卡先填这儿）", false);
        request.content.appendChild(nf.fold);
        ipeUiMove(nf.body, [L("note-slot"), L("note-name"), L("note-add"), L("note")]);
        ipeUiMove(request.content, [L("extra")]);
        var grid = d.createElement("div"); grid.className = "ipe-btn-grid"; request.content.appendChild(grid);
        var runRow = ipeUiRow(q("#" + L("run")));
        var compressRow = ipeUiActions(d, panel); ipeUiMoveButtons(compressRow, [L("compress")]);   // 2.29.1 压缩常用，跟重新挂账并排
        [runRow, compressRow, q("#" + L("reconcile-box")), q("#" + L("stop")), q("#" + L("force"))].forEach(function(el){ if (el) grid.appendChild(el); });
        ipeUiMove(request.content, [L("status"), L("preview-box")]);
        ipeUiBtnLabel(L("run"), "重新挂账", "先预览再采用");
        ipeUiBtnLabel(L("compress"), "\uD83D\uDDDC 压缩一版", "合并支线、精简语言");
        ipeUiBtnLabel(L("reconcile"), "对账", "重 roll 完点一下");
        ipeUiBtnLabel(L("stop-btn"), "⏹ 中断", "");
        ipeUiBtnLabel(L("force-btn"), "强制采用", "这次的结果");
        var run = q("#" + L("run")); if (run) run.title = "读取最后一楼，先预览，再决定是否采用";
        var rec = q("#" + L("reconcile")); if (rec) rec.title = "重 roll 完点一下，把楼没了的账碎掉；删楼不用管，插件自己会对";

        // ③④⑤⑥ 规则与连接
        var heading = d.createElement("h3"); heading.textContent = "规则与连接"; settings.appendChild(heading);
        var rules = fold("prompt");
        if (rules) {
            ipeUiTitle(rules, "📝 挂账规则（想记什么写在这儿）");
            var rb = rules.querySelector(":scope > .ipe-fold-body") || rules;
            var compress = fold("compress-prompt");
            if (compress && compress === fold("ep-depth")) {   // 抽屉里压缩指令跟贴耳细节挤在一张卡：拆出来
                var cf = ipeUiFold(d, p + "-desk-compress", "🗜 压缩账本（合并没用的支线、精简语言）", false);
                ipeUiMove(cf.body, [L("compress-prompt"), L("compress-reset"), L("compress-warn")]);
                compress = cf.fold;
            }
            [fold("prompt-n-slot"), fold("mode-on"), compress].forEach(function(f){ if (f) rb.appendChild(f); });
            settings.appendChild(rules);
        }
        var connect = fold("api");
        if (connect) {
            ipeUiTitle(connect, "🤖 副 AI 连接（API · 请求参数）");
            var cb2 = connect.querySelector(":scope > .ipe-fold-body") || connect;
            ipeUiMove(cb2, [L("stream"), L("idle"), L("effort"), L("maxtok")]);
            settings.appendChild(connect);
        }
        var feed = fold("body-tag");
        if (feed) { ipeUiTitle(feed, "📦 喂给副 AI 什么（正文标签 · 往回看几楼 · 账本标签）"); settings.appendChild(feed); }
        var display = card("🎧 贴耳与显示", "display", true);
        ipeUiMove(display.content, [L("ep-enabled"), L("inline")]);
        var detail = fold("ep-depth"); if (detail) display.content.appendChild(detail);
        var epRow = ipeUiActions(d, panel); display.content.appendChild(epRow);
        ipeUiMoveButtons(epRow, [L("ep")]);
        ipeUiMove(display.content, [L("ep-box")]);
        settings.appendChild(display.box);

        // ⑦ 历史与备份
        var tr = ipeUiActions(d, panel); tools.content.appendChild(tr);
        ipeUiMoveButtons(tr, [L("export"), L("import")]);
        ipeUiMove(tools.content, [L("file"), L("inherit-sel")]);
        var history = fold("vers"); if (history) ipeUiMove(tools.content, [history]);

        // 剩下没认领的（分隔线扔掉，其余归到规则与连接，一个都不丢）
        nodes.forEach(function(el){ if (el.parentElement === body) { if (el.tagName === "HR") el.remove(); else settings.appendChild(el); } });
        // Keep labels concise; the scope of each instruction remains explicit.
        if (textLabel && textLabel.tagName === "LABEL") textLabel.textContent = "副 AI 记下的内容，也可以直接修改";
        if (orderLabel && orderLabel.tagName === "LABEL") orderLabel.textContent = "长期指令 · 优先于副 AI 判断";
        if (extraLabel && extraLabel.tagName === "LABEL") extraLabel.textContent = "这次补充 · 只对下一次挂账有效";
    });
}

function secHTML(id, title, collapsed, body, tab) {
    return '<div class="ipe-section'+(collapsed?' collapsed':'')+'" id="ipe-section-'+id+'" data-ipe-tab="'+(tab||"image")+'">'+
        '<button type="button" class="ipe-section-header" aria-expanded="'+(!collapsed)+'"><span>'+title+'</span><span class="ipe-collapse-icon" aria-hidden="true">▾</span></button>'+
        '<div class="ipe-section-body">'+body+'</div></div>';
}

function createDrawer() {
    if (q("#ipe-drawer")) return;
    var c = cfg();
    var h = '<div id="ipe-drawer"><div class="inline-drawer">';
    h += '<div class="inline-drawer-toggle inline-drawer-header"><b>\uD83D\uDC1A 小海螺 · IPE</b>';
    h += '<div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>';
    h += '<div class="inline-drawer-content">';
    h += '<div style="margin-bottom:6px"><label>自动提取 <input type="checkbox" id="iped-enabled"'+(c.enabled?' checked':'')+'></label></div>';
    h += '<div style=\"margin-bottom:6px\"><label>显示快捷入口 <input type=\"checkbox\" id=\"iped-show-quick-entry\"'+(c.showQuickEntry?' checked':'')+'></label></div>';
    h += '<div style="margin-bottom:6px"><label title="关掉 = 浮标不再泛波纹、不带阴影；挂账 / 生图时的脉冲和小灯照常">浮标动效（波纹 + 阴影） <input type="checkbox" id="iped-quick-motion"'+(c.quickEntryMotion!==false?' checked':'')+'></label></div>';
    h += '<div style="margin-bottom:6px"><label>自动注入 <input type="checkbox" id="iped-auto-inject"'+(c.autoInject?' checked':'')+'></label></div>';
    h += '<div style="margin-bottom:6px"><label title="开新聊天时，开场白也会被当成新楼自动提取出图。关掉 = 开场白不自动提取，要图点「手动提取」">开场白也自动出图 <input type="checkbox" id="iped-auto-greeting"'+(c.imgAutoGreeting!==false?' checked':'')+'></label></div>';
    h += '<div style="margin:8px 0;display:flex;gap:6px"><input type="button" id="iped-open-panel" class="menu_button" value="打开 IPE 小面板"><input type="button" id="iped-reset-entry" class="menu_button" value="重置入口位置"></div>';
    h += '<div class="ipe-tabs" style="margin:8px 0">'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="image">\uD83C\uDFA8 生图</button>'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="ledger">\uD83D\uDCCB 挂账</button>'
       + '<button type="button" class="ipe-tab" data-ipe-tabbtn="bind"><span class="ipe-tab-fallback" style="font-size:13px">预设</span></button>'   // 页签的字是样式表画的；酒馆有时还拿着旧样式表，那时靠这个 span 顶上（新样式表会把它藏掉）
       + '</div>';
    h += '<div style="margin:0 0 8px;display:flex;justify-content:flex-end"><input type="button" id="iped-diag-open" class="menu_button" value="🩺 体检" title="现在的状态 + 最近发生了什么。出了问题点这里，复制发给人看"></div>';
    h += '<div data-ipe-tab="image">';
    h += '<hr><small><b>API 配置</b></small>';
    h += '<label>API 预设</label><select id="iped-api-profile" class="text_pole"></select>';
    h += '<label>预设名称</label><input type="text" id="iped-api-profile-name" class="text_pole" value="" placeholder="例如：DeepSeek / Flash 3.5">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-api-profile-add" class="menu_button" value="新增 API"><input type="button" id="iped-api-profile-delete" class="menu_button" value="删除当前"></div>';
    h += '<label>API 地址</label><input type="text" id="iped-api-endpoint" class="text_pole" value="'+esc(c.apiEndpoint)+'" placeholder="https://api.openai.com/v1">';
    h += '<label>API 密钥</label><input type="password" id="iped-api-key" class="text_pole" value="'+esc(c.apiKey)+'" placeholder="sk-...">';
    h += '<label>模型</label><select id="iped-model" class="text_pole"><option value="'+esc(c.model)+'">'+(c.model?esc(c.model)+' (已保存)':'请先加载模型')+'</option></select>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-btn-models" class="menu_button" value="加载模型"><input type="button" id="iped-btn-test" class="menu_button" value="测试连接"></div>';
    h += '<div id="iped-models-status" style="display:none;color:#888;font-size:12px;margin:4px 0;white-space:pre-wrap;word-break:break-all"></div>';
    h += '<small style="color:#888">可保存多个 API 预设；切换预设会同步地址、key 和模型。</small>';
    h += '<div style="margin-top:6px"><label>流式接收（边收边看思考与输出） <input type="checkbox" id="iped-img-stream"></label></div>';
    h += '<div style="margin-top:6px"><label title="只对 api.anthropic.com 生效，生图和挂账都管；中转不受影响。打开后：每楼都发的规则按缓存价算（省钱）、实况框能看到思考摘要。默认关">官方 Claude 走原生接口（省钱，只管官方地址） <input type="checkbox" id="iped-native"></label></div>';
    h += '<label>开口时限（秒，0 = 不限）</label><input type="text" id="iped-img-open" class="text_pole" placeholder="120">';
    h += '<small style="color:#888">流式默认开：状态行按秒走，预览区「实况」框边收边显示思考与输出；关了就是老的整包干等。开口时限 = 提取发出后这么多秒还没写出正文第一个字（思考不算）就掐断、自动重来一次，重来还不开口就弹窗提醒换模型；开口后只防断流。</small>';
    h += '<hr><small><b>系统提示</b></small>';
    h += '<label>系统提示预设</label><select id="iped-system-slot" class="text_pole"></select>';
    h += '<textarea id="iped-system-prompt" class="text_pole" rows="4" placeholder="系统提示词"></textarea>';
    h += '<small style="color:#888">两套固定预设：情感 / 剧情</small>';
    h += '<hr><small><b>画风模板</b></small>';
    h += '<label>分组</label><select id="iped-template-group-filter" class="text_pole"></select>';
    h += '<label>模板预设</label><select id="iped-template-slot" class="text_pole"></select>';
    h += '<label>模板名称</label><input type="text" id="iped-template-name" class="text_pole" value="" placeholder="例如：乙游CG">';
    h += '<label>所属分组</label><select id="iped-template-group" class="text_pole"></select>';
    h += '<label>挂公共块（换画风不跟着变）</label><select id="iped-template-common" class="text_pole"></select>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-template-common-lock" class="menu_button" value="🔒 公共块锁到这张卡"><input type="button" id="iped-template-common-unlock" class="menu_button" value="🔓 公共块解锁" style="display:none"></div>';
    h += '<small id="iped-template-common-lock-info" style="color:#888"></small>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-template-add" class="menu_button" value="新增模板"><input type="button" id="iped-template-delete" class="menu_button" value="删除当前"></div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-template-lock" class="menu_button" value="🔒 锁到这张卡"><input type="button" id="iped-template-unlock" class="menu_button" value="🔓 解锁" style="display:none"></div>';
    h += '<small id="iped-template-lock-info" style="color:#888"></small>';
    h += '<textarea id="iped-base-template" class="text_pole" rows="5" placeholder="&lt;draw&gt;{Description}&lt;/draw&gt;"></textarea>';
    h += '<small style="color:#888">可无限新增模板。留空即用内置 &lt;draw&gt;{Description}&lt;/draw&gt;。用 {Description} 标记插入位置；分层可用 {Camera} {Env} {Mood} {Chars} {Pose}，整段用 &lt;draw&gt;…&lt;/draw&gt; 包住。两种都写也行：占位符全空的行整行不输出。挂了公共块时写 {Common} 就放那里，不写就插到 &lt;/draw&gt; 前一行</small>';
    h += '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><input type="button" id="iped-pack-export" class="menu_button" value="\u2B07 导出全部预设包"><input type="button" id="iped-pack-export-cur" class="menu_button" value="\u2B07 只导出当前这套"><input type="button" id="iped-pack-import" class="menu_button" value="\u2B06 导入预设包"><input type="button" id="iped-pack-copy" class="menu_button" value="\uD83D\uDCCB 复制当前这套"><input type="button" id="iped-pack-paste" class="menu_button" value="\uD83D\uDCE5 粘贴导入"></div>';
    h += '<input type="file" id="iped-pack-file" accept=".json,application/json" style="display:none">';
    h += '<small style="color:#888">包里装模板 / 规则 / 系统提示 / 通用锚点规则，不含角色锚点、API 与密钥；导入按名字合并，同名覆盖前会问。锚点备份在锚点区。不想传文件就「复制当前这套」发文字，对方「粘贴导入」。</small>';
    h += '<hr><small><b>公共块</b></small>';
    h += '<label>公共块</label><select id="iped-common-slot" class="text_pole"></select>';
    h += '<label>公共块名称</label><input type="text" id="iped-common-name" class="text_pole" value="" placeholder="例如：通用 / 古风">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-common-add" class="menu_button" value="新增公共块"><input type="button" id="iped-common-delete" class="menu_button" value="删除当前"></div>';
    h += '<textarea id="iped-common-text" class="text_pole" rows="5" placeholder="通用规则……收尾句也放这里的末尾"></textarea>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-common-use" class="menu_button" value="挂这一份"></div>';
    h += '<small id="iped-common-inuse-info" style="color:#888"></small>';
    h += '<small style="color:#888">各个画风共用的通用规则。挂哪一份是单独选的，跟画风不绑：换画风它不动，手动换才换。正文里已原样带着的不再叠一份；删掉现在挂的那份 = 变成不挂。</small>';
    h += '<hr><small><b>角色锚点</b></small>';
    h += '<label>锚点预设</label><select id="iped-anchor-slot" class="text_pole"></select>';
    h += '<label>锚点名称</label><input type="text" id="iped-anchor-name" class="text_pole" value="" placeholder="例如：陆星河 / 苑无忧">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-anchor-add" class="menu_button" value="新增锚点"><input type="button" id="iped-anchor-delete" class="menu_button" value="删除当前"><input type="button" id="iped-pack-export-anchors" class="menu_button" value="\u2B07 备份锚点"></div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-anchor-lock" class="menu_button" value="🔒 锁到这张卡"><input type="button" id="iped-anchor-unlock" class="menu_button" value="🔓 解锁" style="display:none"></div>';
    h += '<small id="iped-anchor-lock-info" style="color:#888"></small>';
    h += '<textarea id="iped-char-anchors" class="text_pole" rows="4" placeholder="陆星河：a man, 28 years old, tall..."></textarea>';
    h += '<div class="ipe-anchor-guide"><div class="ipe-anchor-guide-title">通用锚点规则已启用</div>会自动随提取请求发送；文本框只需填写具体角色外貌锚点，不必重复粘贴通用规则。<div style="display:flex;gap:6px;margin-top:8px"><input type="button" id="iped-anchor-guide-toggle" class="menu_button" value="编辑通用规则"><input type="button" id="iped-anchor-guide-reset" class="menu_button" value="恢复默认"></div><div id="iped-anchor-guide-editor-wrap" class="ipe-anchor-guide-editor-wrap" style="display:none"><textarea id="iped-anchor-guide-editor" class="text_pole" rows="6" placeholder="通用角色锚点调用规则"></textarea><small style="color:#888">这里改的是所有角色锚点共用的调用规则；保存后会随每次提取请求发送。</small></div></div>';
    h += '<div class="ipe-anchor-guide ipe-cast-box"><div class="ipe-anchor-guide-title"><label>🧷 人物锁 <input type="checkbox" id="iped-cast-lock"></label></div><small id="iped-cast-status" style="color:#888;display:block"></small><div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><input type="button" id="iped-cast-scan" class="menu_button" value="🔍 自动提取人物外貌"></div><small style="color:#888;display:block">' + IPE_CAST_SCAN_HINT + '</small><details class="ipe-cast-more" style="margin-top:6px"><summary style="cursor:pointer;color:#888;font-size:12px">更多：提取温度 · 思考强度</summary><label>提取温度（越低措辞越稳；留空 = 不发）</label><input type="number" id="iped-img-temp" class="text_pole" min="0" max="2" step="0.1" placeholder="0.2"><label>思考强度（自动 = 模型默认）</label><select id="iped-img-effort" class="text_pole"></select><small style="color:#888;display:block">提取、整理外貌都用。只对会思考的模型有意义；low 一般够用。中转发 reasoning_effort；A 社官方发 output_config.effort。</small></details></div>';
    h += '<hr><small><b>提取规则</b></small>';
    h += '<label>规则预设</label><select id="iped-rule-slot" class="text_pole"></select>';
    h += '<label>规则名称</label><input type="text" id="iped-rule-name" class="text_pole" value="" placeholder="例如：GPT-image-2 / NAI / NanoBanana">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-rule-add" class="menu_button" value="新增规则"><input type="button" id="iped-rule-delete" class="menu_button" value="删除当前"></div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-rule-lock" class="menu_button" value="🔒 锁到这张卡"><input type="button" id="iped-rule-unlock" class="menu_button" value="🔓 解锁" style="display:none"></div>';
    h += '<small id="iped-rule-lock-info" style="color:#888"></small>';
    h += '<textarea id="iped-extract-rules" class="text_pole" rows="4" placeholder="例：输出英文自然语言描述；不要参数；不要解释；适配当前生图模型..."></textarea>';
    h += '<label>这条规则推荐的公共块（🎲 盲盒里公共块选「跟着规则」时用）</label><select id="iped-rule-common" class="text_pole"></select>';
    h += '<label>正文标签（主 AI 拿哪个标签包正文）</label><input type="text" id="iped-body-tag" class="text_pole" placeholder="content">';
    h += '<small style="color:#888">生图和挂账都只从这个标签里取正文（这楼没有就用整楼）；新楼这个标签没收尾 = 没写完，自动生图、自动挂账先不跑。默认 content，不用带尖括号，几个就逗号隔开。留空 = 不认标签：照老样子认 &lt;content&gt;，只拦空回。跟挂账页「高级设置」里那格是同一个。</small>';
    h += '<hr><small><b>预览</b></small>';
    h += '<div style="margin:6px 0"><label>分层提取（镜头 / 环境 / 氛围 / 人物 / 动作） <input type="checkbox" id="iped-layered"></label></div>';
    h += '<div id="iped-status" style="color:#888;font-size:12px;margin:4px 0">'+ipeIdleStatusText()+'</div>';
    h += '<details id="iped-live" class="ipe-fold ipe-live" data-ipe-fold="drawer-image-live" open style="display:none"><summary><span id="iped-live-title">🛰 实况</span><span id="iped-live-meta" class="ipe-live-meta"></span></summary><div class="ipe-fold-body">'
       + '<div id="iped-live-think-wrap" style="display:none"><div class="ipe-live-label">💭 思考</div><div id="iped-live-think" class="ipe-live-think"></div></div>'
       + '<div class="ipe-live-label">✍️ 输出</div><div id="iped-live-out" class="ipe-live-out"></div></div></details>';
    h += '<div id="iped-layers-box" style="display:none">' + ipeImgLayerRowsHTML("iped", true)
       + '<small style="color:#888">锁住的层不重提；「只重摇这层」= 其余各层临时锁定。环境 / 氛围没变时沿用上一楼。模板可用 {Camera} {Env} {Mood} {Chars} {Pose}，{Description} 拿剩下的层。</small></div>';
    h += '<textarea id="iped-preview-text" class="text_pole" rows="5" placeholder="生成的 Description 将显示在这里…"></textarea>';
    h += ipeRecipeButtons("iped");
    h += '<label>📌 本卡长期指令（最高优先级，每楼都带）</label><textarea id="iped-card-order" class="text_pole" rows="2" placeholder="例：顾寒脖子上的纹身必须提取；陆星河左耳的耳钉必须提取"></textarea><small id="iped-card-order-info" style="color:#888;display:block"></small>';
    h += '<label>补充指令</label><input type="text" id="iped-supplement" class="text_pole" placeholder="例：这段是冷战不是撒娇">';
    h += '<div style="display:flex;gap:6px;margin-top:4px;align-items:center"><select id="iped-supp-presets" class="text_pole" style="flex:1;min-width:0"><option value="">常用短语…</option></select>';
    h += '<input type="button" id="iped-supp-save" class="menu_button" value="存为常用"><input type="button" id="iped-supp-del" class="menu_button" value="删"></div>';
    h += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">';   // 2.28.4「重新生成（自动注入）」变长了，窄屏放不下就换行
    h += '<input type="button" id="iped-btn-save-now" class="menu_button" value="保存设置">';
    h += '<input type="button" id="iped-btn-extract" class="menu_button" value="手动提取">';
    h += '<input type="button" id="iped-btn-stop" class="menu_button" value="打断请求" disabled>';
    h += '<input type="button" id="iped-btn-reroll" class="menu_button" value="重新生成（自动注入）" title="重提这一楼，提完直接换掉楼尾原来那段 &lt;draw&gt;，不用再点确认注入">';
    h += '<input type="button" id="iped-btn-inject" class="menu_button" value="确认注入" disabled>';
    h += '</div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px;align-items:center"><select id="iped-reinject-tpl" class="text_pole" style="flex:1;min-width:0"></select>';
    h += '<input type="button" id="iped-btn-reinject" class="menu_button" value="换画风重注入"></div>';
    h += '<small style="color:#888">不重新提取：换个画风模板，把这楼楼尾那块 &lt;draw&gt; 按新模板重拼替换。</small>';
    h += '</div>';
    h += '<div data-ipe-tab="ledger">';
    h += '<div id="iped-ledger-chatkey" style="color:#888;font-size:11px;margin:4px 0"></div>';
    h += '<label>账本（副 AI 记的，你也能直接改）</label>';
    h += '<textarea id="iped-ledger-text" class="text_pole" rows="5" placeholder="左肩刀伤&#10;答应她周末去看展"></textarea>';
    h += '<label>\u26A0\uFE0F User 指令（压过账本与副 AI 的判断）</label>';
    h += '<textarea id="iped-ledger-order" class="text_pole" rows="2" placeholder="例：伤先别好，我还要写"></textarea>';
    h += '<div style="display:flex;gap:6px;margin-top:6px;padding-right:6px"><input type="button" id="iped-ledger-save" class="menu_button" value="保存账本"><input type="button" id="iped-ledger-reload" class="menu_button" value="重新读取"></div>';
    h += '<label>\uD83D\uDCAC 这次额外说一句（可留空；只对下一次挂账有效）</label>';
    h += '<textarea id="iped-ledger-extra" class="text_pole" rows="2" placeholder="例：伤挂了八轮了，这轮该写好转"></textarea>';
    h += '<div style="display:flex;margin-top:6px;padding-right:6px"><input type="button" id="iped-ledger-run" class="menu_button" style="flex:1" value="\uD83E\uDD16 重新挂账（读最后一楼，先给你看）"></div>';
    h += '<div id="iped-ledger-reconcile-box" style="display:none;margin-top:6px;padding-right:6px"><input type="button" id="iped-ledger-reconcile" class="menu_button" style="width:100%" value="\uD83D\uDD04 重roll完点我对账（删楼不用管）"></div>';
    h += '<div id="iped-ledger-preview-box" style="display:none;margin-top:8px">';
    h += '<label>\uD83D\uDC40 副 AI 刚才说了什么（可直接改）</label>';
    h += '<textarea id="iped-ledger-preview" class="text_pole" rows="8"></textarea>';
    h += '<div style="display:flex;gap:6px;margin-top:6px;padding-right:6px"><input type="button" id="iped-ledger-adopt" class="menu_button" value="\u2713 采用"><input type="button" id="iped-ledger-reroll" class="menu_button" value="\uD83C\uDFB2 重 roll"><input type="button" id="iped-ledger-preview-close" class="menu_button" value="收起"></div>';
    h += '<button type="button" class="menu_button ipe-diff" id="iped-ledger-diff" hidden>对照压缩前后</button>';
    h += '<div id="iped-ledger-preview-tip" style="color:#888;font-size:11px;margin-top:4px"></div>';
    h += '</div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px">'
       +   '<input type="button" id="iped-ledger-compress" class="menu_button" style="flex:1" value="\uD83D\uDDDC 压缩一版">'
       +   '<input type="button" id="iped-ledger-export" class="menu_button" style="flex:1" value="\u2B07 \u5BFC\u51FA\u8D26\u672C">'
       +   '<input type="button" id="iped-ledger-import" class="menu_button" style="flex:1" value="\u2B06 \u5BFC\u5165\u8D26\u672C">'
       +   '<input type="button" id="iped-ledger-ep" class="menu_button" style="flex:1" value="\u{1F50D} \u770B\u8D34\u8033">'
       +   '<input type="button" id="iped-notice-demo" class="menu_button" style="flex:1" value="\uD83D\uDD14 试一下报错卡">'
       + '</div>';
    h += '<input type="file" id="iped-ledger-file" accept=".json,application/json" style="display:none">';
    h += '<div style="display:flex;gap:6px;margin-top:6px;align-items:center"><select id="iped-ledger-inherit-sel" class="text_pole" style="flex:1;min-width:0"><option value="">从别的聊天继承账本…</option></select>'
       + '<input type="button" id="iped-ledger-inherit" class="menu_button" value="继承这份"></div>';
    h += '<small style="color:#888">同一张卡开新聊天时用：把别的聊天的现任账本复制过来当起手，盖本聊天当前楼号的戳。</small>';
    h += '<div id="iped-ledger-ep-box" style="display:none;margin-top:6px">'
       +   '<div style="font-size:12px;opacity:.7;margin-bottom:4px">\u{1F50D} \u8D34\u8033\u81EA\u68C0\uFF08\u53EA\u8BFB\uFF0C\u4E0D\u4F1A\u8FDB\u8D26\u672C\uFF09</div>'
       +   '<pre id="iped-ledger-ep-out" style="white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto;font-size:12px;line-height:1.5;margin:0;padding:8px;border-radius:8px;background:rgba(127,127,127,.10)"></pre>'
       +   '<input type="button" id="iped-ledger-ep-close" class="menu_button" style="width:100%;margin-top:6px" value="\u6536\u8D77">'
       + '</div>';
    h += '<div id="iped-ledger-stop" style="display:none;margin-top:6px"><input type="button" id="iped-ledger-stop-btn" class="menu_button" style="width:100%" value="\u23F9 \u4E2D\u65AD\u8FD9\u6B21\u6302\u8D26"></div>';
    h += '<div id="iped-ledger-force" style="display:none;margin-top:6px"><input type="button" id="iped-ledger-force-btn" class="menu_button" style="width:100%" value="\u26A0\uFE0F 强制采用这次结果"></div>';
    h += '<div id="iped-ledger-status" style="color:#888;font-size:12px;margin:6px 0"></div>';
    h += '<details class="ipe-fold"><summary>\u23F1 后悔药（改错了从这儿找回来）</summary><div class="ipe-fold-body">';
    h += '<pre id="iped-ledger-age" class="ipe-ledger-age"></pre>';
    h += '<label>存过的旧账本</label><select id="iped-ledger-vers" class="text_pole"></select>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-ledger-rollback" class="menu_button" value="换回这版"><input type="button" id="iped-ledger-view" class="menu_button" value="先看看"></div>';
    h += '</div></details>';
    h += '<small style="color:#888">账本存在本聊天里；切换聊天会各用各的。</small>';
    h += '<hr><small><b>\uD83E\uDD16 副 AI（谁来记账）</b></small>';
    h += '<label>挂账用哪套 API</label><select id="iped-ledger-api" class="text_pole"></select>';
    h += '<div style="display:flex;gap:6px;margin:6px 0;padding-right:6px"><input type="button" id="iped-ledger-test" class="menu_button" style="flex:1" value="测试连接"></div>';
    h += '<details class="ipe-fold"><summary>\u2699\uFE0F 高级设置（不懂就别动）</summary><div class="ipe-fold-body">';
    h += '<label>正文标签（主 AI 拿哪个标签包正文）</label><input type="text" id="iped-ledger-body-tag" class="text_pole" placeholder="content">';
    h += '<small style="color:#888">「这一楼正文」只从这个标签里取（这楼没有就用整楼）；新楼这个标签没收尾 = 没写完，自动挂账、自动生图先不跑。默认 content，不用带尖括号，几个就逗号隔开。留空 = 不认标签：照老样子认 &lt;content&gt;，只拦空回。跟生图页「提取规则」里那格是同一个。</small>';
    h += '<label>让它往回看几楼（0=不看）</label><input type="text" inputmode="numeric" id="iped-ledger-rep-floors" class="text_pole" placeholder="10">';
    h += '<label>摘要起始标签</label><input type="text" id="iped-ledger-rep-open" class="text_pole" placeholder="&lt;report&gt;">';
    h += '<label>摘要结束标签</label><input type="text" id="iped-ledger-rep-close" class="text_pole" placeholder="&lt;/report&gt;">';
    h += '<label>让它看最近几版账本</label><select id="iped-ledger-vn" class="text_pole"></select>';
    h += '<small style="color:#888">下面两格一般不用动。预设本来就在用别的标签时改成一样的即可。</small>';
    h += '<label>账本起始标签</label><input type="text" id="iped-ledger-tag-open" class="text_pole" placeholder="&lt;ledger&gt;">';
    h += '<label>账本结束标签</label><input type="text" id="iped-ledger-tag-close" class="text_pole" placeholder="&lt;/ledger&gt;">';
    h += '<div style="margin-top:6px"><input type="button" id="iped-ledger-tag-reset" class="menu_button" value="恢复成 &lt;ledger&gt;"></div>';
    h += '<div style="margin-top:10px"><label>允许副 AI 回「没变化」省一次重写 <input type="checkbox" id="iped-ledger-nochange"></label></div>';
    h += '<small style="color:#888">默认关。开了省 token，但快照式预设容易被它当借口不更新。</small>';
    h += '<div style="margin-top:10px"><label>流式接收（思考模型必开） <input type="checkbox" id="iped-ledger-stream"></label></div>';
    h += '<small style="color:#888">默认开。边想边流字节回来，中转不会因空闲掐连接；关了就是整包干等。</small>';
    h += '<label>空闲超时（秒，0 = 永不）</label><input type="text" id="iped-ledger-idle" class="text_pole" placeholder="300">';
    h += '<small style="color:#888">「连续多少秒一个字节都没收到」才判死，思考再久只要连接活着就不算。超时算一次失败。</small>';
    h += '<label>思考强度（自动 = 模型默认）</label><select id="iped-ledger-effort" class="text_pole"></select>';
    h += '<small style="color:#888">只对会思考的模型有意义（Claude、o 系列、gpt-5）。记账一般 low 就够。中转发 reasoning_effort；A 社官方发 output_config.effort。</small>';
    h += '<label>输出上限（token，0 = 不发）</label><input type="text" id="iped-ledger-maxtok" class="text_pole" placeholder="0">';
    h += '<small style="color:#888">思考与正文共用。中转默认值太小会让思考模型交白卷（finish_reason=length），填 16000 之类压过它。</small>';
    h += '<div id="iped-ledger-size" style="color:#888;font-size:11px;margin:4px 0"></div>';
    h += '</div></details>';
    h += '<details class="ipe-fold" id="iped-ledger-nsfw-fold" style="display:none" open><summary>\uD83D\uDD1E NSFW 槽 · 挂账规则（标记为 nsfw 时用这套）</summary><div class="ipe-fold-body">';
    h += '<label>规则预设</label><select id="iped-ledger-prompt-n-slot" class="text_pole"></select>';
    h += '<label>预设名称</label><input type="text" id="iped-ledger-prompt-n-name" class="text_pole" placeholder="例：现代 NSFW / 古代 NSFW">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-ledger-prompt-n-add" class="menu_button" value="新增"><input type="button" id="iped-ledger-prompt-n-del" class="menu_button" value="删除当前"></div>';
    h += '<textarea id="iped-ledger-prompt-n" class="text_pole" rows="6" placeholder="亲密场景下副 AI 该怎么记账。留空则回落到 Normal 槽。"></textarea>';
    h += '<small style="color:#888">自己的预设库，跟 Normal 槽互不混；楼尾标记 nsfw 用这套。</small>';
    h += '</div></details>';
    h += '<details class="ipe-fold"><summary>\uD83C\uDFAD 场景模式（楼尾标记二选一：Normal 槽 / NSFW 槽）</summary><div class="ipe-fold-body">';
    h += '<div style="margin-bottom:6px"><label class="ipe-switch-left"><input type="checkbox" id="iped-ledger-mode-on"> 启用场景模式（开了才出现 NSFW 槽）</label></div>';
    h += '<small style="color:#888">与枢轨共用楼尾 &lt;route&gt;nsfw&lt;/route&gt; / &lt;route&gt;normal&lt;/route&gt;，两个槽二选一；没标记沿用；兼容旧 &lt;ipe_mode&gt;。</small>';
    h += '<label>监听标签名（逗号分隔）</label><input type="text" id="iped-ledger-mode-tag" class="text_pole" placeholder="route, ipe_mode">';
    h += '<label>手动锁定</label><select id="iped-ledger-mode-manual" class="text_pole"></select>';
    h += '<label>给主 AI 的那几句（复制进常驻区）</label><textarea id="iped-ledger-mode-snippet" class="text_pole" rows="4" readonly></textarea>';
    h += '<div id="iped-ledger-mode-now" style="color:#888;font-size:11px;margin:4px 0"></div>';
    h += '</div></details>';
    h += '<div style="margin-bottom:6px"><label class="ipe-switch-left"><input type="checkbox" id="iped-ledger-auto"> 自动挂账（每来一楼跑一次）</label></div>';
    h += '<div style="margin-bottom:6px"><label class="ipe-switch-left" title="开新聊天时，开场白也是一条 AI 楼，自动挂账会给它记一笔。关掉 = 开场白不自动挂，要挂点「重新挂账」"><input type="checkbox" id="iped-ledger-auto-greeting"> 开场白也自动挂账</label></div>';
    h += '<div id="iped-ledger-auto-hint" style="display:none;color:#c9a227;font-size:11px;margin:-2px 0 6px;line-height:1.6"></div>';
    h += '<label>挂账规则预设</label><select id="iped-ledger-prompt-slot" class="text_pole"></select>';
    h += '<label>预设名称</label><input type="text" id="iped-ledger-prompt-name" class="text_pole" placeholder="例：修仙 / 爱情 / 大世界">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-ledger-prompt-add" class="menu_button" value="新增"><input type="button" id="iped-ledger-prompt-del" class="menu_button" value="删除当前"><input type="button" id="iped-ledger-prompt-reset" class="menu_button" value="恢复默认"></div>';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-ledger-prompt-lock" class="menu_button" value="🔒 锁到这张卡"><input type="button" id="iped-ledger-prompt-unlock" class="menu_button" value="🔓 解锁" style="display:none"></div>';
    h += '<small id="iped-ledger-prompt-lock-info" style="color:#888"></small>';
    h += '<textarea id="iped-ledger-prompt" class="text_pole" rows="6" placeholder="告诉副 AI：这张卡该挂什么"></textarea>';
    h += '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><input type="button" id="iped-lrule-export" class="menu_button" value="\u2B07 导出全部规则"><input type="button" id="iped-lrule-export-cur" class="menu_button" value="\u2B07 只导出当前这套"><input type="button" id="iped-lrule-import" class="menu_button" value="\u2B06 导入规则包"><input type="button" id="iped-lrule-copy" class="menu_button" value="\uD83D\uDCCB 复制当前这套"><input type="button" id="iped-lrule-paste" class="menu_button" value="\uD83D\uDCE5 粘贴导入"></div>';
    h += '<input type="file" id="iped-lrule-file" accept=".json,application/json" style="display:none">';
    h += '<small style="color:#888">包里装挂账规则 / NSFW 规则 / 本卡要点 / 改过的压缩指令，不含账本、API 与密钥；「只导出当前这套」发给别人，对方导入后直接选中。同名覆盖前会问。不想传文件就「复制当前这套」发文字，对方「粘贴导入」。</small>';
    h += '<details class="ipe-fold"><summary>\uD83D\uDD27 插件到底在背后干了什么</summary><div class="ipe-fold-body">';
    h += '<pre id="iped-ledger-protocol" class="ipe-ledger-age" style="max-height:none"></pre>';
    h += '<div id="iped-ledger-tagwarn" style="color:#888;font-size:12px;line-height:1.6"></div>';
    h += '</div></details>';
    h += '<label>本卡要点 / 世界观硬设定</label><select id="iped-ledger-note-slot" class="text_pole"></select>';
    h += '<label>要点名称</label><input type="text" id="iped-ledger-note-name" class="text_pole" placeholder="例：707号室">';
    h += '<div style="display:flex;gap:6px;margin-top:6px"><input type="button" id="iped-ledger-note-add" class="menu_button" value="新增"><input type="button" id="iped-ledger-note-del" class="menu_button" value="删除当前"></div>';
    h += '<textarea id="iped-ledger-note" class="text_pole" rows="4" placeholder="只写会影响判定的硬设定"></textarea>';
    h += '<small style="color:#888">不要贴整张角色卡。</small>';
    h += '<hr>';
    h += '<div style="margin-bottom:6px"><label>在楼里显示账本（只进画面，不进存档） <input type="checkbox" id="iped-ledger-inline"></label></div>';
    h += '<div style="margin-bottom:6px"><label>贴耳注入（模型读得到，楼里读不到） <input type="checkbox" id="iped-ledger-ep-enabled"></label></div>';
    h += '<div style="margin-bottom:2px"><label>重 roll 时这一发不带「本轮必须」 <input type="checkbox" id="iped-ledger-reroll-trim"></label></div>';
    h += '<small style="color:#888;display:block;margin-bottom:6px">重 roll 那一发，标题带「本轮必须」的那一段换成「本轮无硬性约束」再贴给主 AI，其余照常；roll 完恢复。关键词在「贴耳细节」里改。</small>';
    h += '<details class="ipe-fold"><summary>\uD83C\uDFA7 贴耳细节（想看模型到底读到什么）</summary><div class="ipe-fold-body">';
    h += '<label>压缩指令（留空用内置默认）</label><textarea id="iped-ledger-compress-prompt" class="text_pole" rows="5"></textarea>';
    h += '<div style="display:flex;gap:6px;margin-top:4px;align-items:center"><input type="button" id="iped-ledger-compress-reset" class="menu_button" value="还原内置默认"> 账本超过 <input type="number" id="iped-ledger-compress-warn" class="text_pole" min="0" step="500" style="width:80px;display:inline-block"> 字提醒</div>';
    h += '<label>注入深度</label><select id="iped-ledger-ep-depth" class="text_pole"></select>';
    h += '<label>重 roll 时去掉的段落：标题里含</label><input type="text" id="iped-ledger-reroll-kw" class="text_pole" placeholder="留空 = 本轮必须, 本轮提示">';
    h += '<div style="margin-top:6px"><input type="checkbox" id="iped-ledger-wait"> 发消息前等挂账跑完，最多 <input type="number" id="iped-ledger-wait-sec" class="text_pole" min="5" max="600" step="5" style="width:64px;display:inline-block"> 秒</div>';
    h += '<div style="margin-top:6px"><input type="checkbox" id="iped-ledger-retry"> 挂账失败自动重试一次（网络错 / 5xx / 超时）</div>';
    h += '<label>模型实际读到的原文</label>';
    h += '<pre id="iped-ledger-ep-preview" class="ipe-ledger-age"></pre>';
    h += '<small style="color:#888">不占楼层、不进聊天记录，一轮一换。</small>';
    h += '</div></details>';
    h += '</div>';
    h += '<div data-ipe-tab="bind"></div>';   // 2.52.0 第三页
    h += '<div style="margin-top:8px;color:#666;font-size:11px;text-align:right">by ' + IPE_CREDITS + '</div></div></div></div>';

    var jq = null;
    try { jq = ipeRootWindow().jQuery || ipeRootWindow().$ || window.jQuery || window.$; } catch(e) { jq = window.jQuery || window.$; }
    var target = jq ? jq("#extensions_settings2") : null;
    if (target && target.length) { target.append(h); console.log("[IPE] 抽屉已挂载"); }
}

function ipeForceSaveFromEditors() {
    try {
        var el;

        el = q("#ipe-api-profile") || q("#iped-api-profile");
        if (el && el.value) saveCritical("activeApiProfile", el.value);
        el = q("#ipe-api-profile-name") || q("#iped-api-profile-name");
        if (el) ipeSetApiProfileName(el.value);
        el = q("#ipe-api-endpoint") || q("#iped-api-endpoint");
        if (el) ipeSetApiProfileField("endpoint", el.value);
        el = q("#ipe-api-key") || q("#iped-api-key");
        if (el) ipeSetApiProfileField("key", el.value);
        el = q("#ipe-model") || q("#iped-model");
        if (el && el.value) ipeSetApiProfileField("model", el.value);

        el = q("#ipe-system-prompt") || q("#iped-system-prompt");
        if (el) ipeSetSystemPromptValue(el.value);
        el = q("#ipe-system-slot") || q("#iped-system-slot");
        if (el && el.value) saveCritical("activeSystemPromptPreset", el.value);

        el = q("#ipe-base-template") || q("#iped-base-template");
        if (el) ipeSetTemplateValue(el.value);
        el = q("#ipe-template-name") || q("#iped-template-name");
        if (el) ipeSetTemplateName(el.value);

        el = q("#ipe-char-anchors") || q("#iped-char-anchors");
        if (el) ipeSetAnchorValue(el.value);
        el = q("#ipe-anchor-name") || q("#iped-anchor-name");
        if (el) ipeSetAnchorName(el.value);
        el = q("#ipe-anchor-guide-editor") || q("#iped-anchor-guide-editor");
        if (el) ipeSetAnchorUsageGuide(el.value);

        el = q("#ipe-extract-rules") || q("#iped-extract-rules");
        if (el) ipeSetRuleValue(el.value);
        el = q("#ipe-rule-name") || q("#iped-rule-name");
        if (el) ipeSetRuleName(el.value);

        el = q("#ipe-template-slot") || q("#iped-template-slot");
        if (el && el.value) saveCritical("activeBaseTemplate", el.value);
        el = q("#ipe-anchor-slot") || q("#iped-anchor-slot");
        if (el && el.value) saveCritical("activeAnchorPreset", el.value);
        el = q("#ipe-rule-slot") || q("#iped-rule-slot");
        if (el && el.value) saveCritical("activeRulePreset", el.value);

        ipeSaveNow();
        ipeRefreshApiProfileEditors();
        ipeRefreshSystemPromptEditors();
        ipeRefreshTemplateEditors();
        ipeRefreshAnchorEditors();
        ipeRefreshRuleEditors();
        setStatus("设置已保存", "#62c073");
    } catch(e) {
        console.error("[IPE] force save failed:", e);
        setStatus("保存失败", "#d4726a");
    }
}

/* ============================================================
   📦 生图预设包（2.12.0）
   一个 JSON 装五样：模板 / 提取规则 / 系统提示 / 角色锚点 / 通用锚点规则。
   不带 API 地址和密钥——分享给别人的时候不能把 key 送出去。
   导入按名字合并：新名字追加，同名覆盖（覆盖前问一句），绝不清空对方已有的。
   系统提示固定两槽（情感 / 剧情），按 id 对位，对不上再按名字。
   ============================================================ */
var IPE_IMG_PACK_FMT = "ipe-image-pack";
/* 2.23.0 _v 2：多了 commons（公共块）与模板的 common / commonName。
   _v 1 的旧包照常导入：没有公共块，导进来的模板默认不挂（旧正文里多半还带着通用段落）。 */
var IPE_IMG_PACK_VER = 2;

function ipeNpcPackList(onlyCur) {
    var cur = ipeNpcActiveItem();
    return ipeNpcLibs().filter(function(l){ return !onlyCur || (cur && l.id === cur.id); }).map(function(l){ return { id: l.id, name: l.name, value: String(l.value || "") }; });
}
function ipeImgPackBuild(scope) {
    /* 角色锚点是每个人自己卡的东西，跟画风包不混：all / current 都不带锚点；
       只有 scope === "anchors" 才导出锚点（给自己备份、换设备用）。 */
    if (scope === "anchors") {
        var al = ipeGetAnchorPresets(), ao = [];
        for (var k = 0; k < al.length; k++) if (al[k]) ao.push({ id: al[k].id, name: al[k].name, value: String(al[k].value || "") });
        return { _fmt: IPE_IMG_PACK_FMT, _v: IPE_IMG_PACK_VER, exportedAt: new Date().toISOString(), pluginVersion: IPE_VERSION, scope: "anchors",
                 templates: [], commons: [], rules: [], systemPrompts: [], anchors: ao, anchorGuide: "", npcLibs: ipeNpcPackList(false) };   // 2.51.0 备份锚点连 NPC 库一起带
    }
    /* 2.51.0 NPC 库单独成包：npc = 全部库，npc-current = 下拉里选着的那一套（复制成文字发人用）。老版本读到这种包会说「包是空的」，不会坏 */
    if (scope === "npc" || scope === "npc-current") {
        return { _fmt: IPE_IMG_PACK_FMT, _v: IPE_IMG_PACK_VER, exportedAt: new Date().toISOString(), pluginVersion: IPE_VERSION, scope: "npc",
                 templates: [], commons: [], rules: [], systemPrompts: [], anchors: [], anchorGuide: "", npcLibs: ipeNpcPackList(scope === "npc-current") };
    }
    var onlyCur = scope === "current";
    function pick(list, activeId) {
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var it = list[i]; if (!it) continue;
            if (onlyCur && it.id !== activeId) continue;
            out.push({ id: it.id, name: it.name, value: String(it.value || "") });
        }
        return out;
    }
    var guide = String(cfg().anchorUsageGuide || "").trim();   // 只导出用户自己改过的；没改过就不带，导入方保留自己的默认
    /* 2.46.0 公共块不跟模板绑了。全部 = 所有公共块，当前 = 只带现在挂的那一份。
       模板上的 common / commonName 照旧写（写的是现在挂的那份）：2.45.0 以前的版本导入时还认这两个字段，不写的话到了对方那边就成了不挂 */
    var blocks = ipeGetCommonBlocks();
    var tplOut = pick(ipeGetBaseTemplates(), ipeGetActiveTemplateId());
    var tplSrc = {}; ipeGetBaseTemplates().forEach(function(t){ tplSrc[t.id] = t; });
    var used = {};
    tplOut.forEach(function(t){
        var blk = ipeGetCommonBlock(ipeCommonInUseId(), blocks);
        t.common = blk ? blk.id : ""; t.commonName = blk ? blk.name : "";
        t.group = String((tplSrc[t.id] || {}).group || "");   // 2.28.2 分组跟着走
        if (blk) used[blk.id] = true;
    });
    /* 2.50.0 规则带上它推荐的公共块（id 给自己换设备用，名字给别人导入时对号）；只导当前这套时，推荐的那份公共块也一起带上 */
    var rulesOut = pick(ipeGetRulePresets(), ipeGetActiveRuleId()), ruleSrc = {};
    ipeGetRulePresets().forEach(function(r){ ruleSrc[r.id] = r; });
    rulesOut.forEach(function(r){
        var rb = ipeGetCommonBlock((ruleSrc[r.id] || {}).common, blocks);
        r.common = rb ? rb.id : ""; r.commonName = rb ? rb.name : "";
        if (rb) used[rb.id] = true;
    });
    var commonsOut = [];
    blocks.forEach(function(b){ if (!onlyCur || used[b.id]) commonsOut.push({ id: b.id, name: b.name, value: String(b.value || "") }); });
    return {
        _fmt: IPE_IMG_PACK_FMT, _v: IPE_IMG_PACK_VER,
        exportedAt: new Date().toISOString(),
        pluginVersion: IPE_VERSION,
        scope: onlyCur ? "current" : "all",
        templates:     tplOut,
        commons:       commonsOut,
        rules:         rulesOut,
        systemPrompts: pick(ipeGetSystemPromptPresets(), ipeGetActiveSystemPromptId()),
        anchors:       [],
        anchorGuide:   guide
    };
}

function ipeToast(msg, ok) {
    try { ipeNotice({ kind: ok ? "ok" : "error", title: ok ? "小海螺 · 完成" : "小海螺 · 出了点问题", body: msg }); } catch(e) {}
    try { setStatus(msg, ok ? "#6ec577" : "#d4726a"); } catch(e) {}
}

function ipeImgPackExport(scope) {
    var pack = ipeImgPackBuild(scope);
    var n = pack.templates.length + pack.rules.length + pack.systemPrompts.length + pack.anchors.length;
    var npcN = (pack.npcLibs || []).length;
    var name = (pack.scope === "npc" ? "ipe-npc-libs-" : pack.scope === "anchors" ? "ipe-anchors-" : "ipe-image-pack-" + (pack.scope === "current" ? "current-" : "")) + new Date().toISOString().slice(0, 10) + ".json";
    try {
        var blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
        var url  = URL.createObjectURL(blob);
        var a    = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function(){ try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch(e){} }, 200);
        ipeToast(pack.scope === "npc" ? "已导出 " + name + "：NPC 库 " + npcN + " 套。换设备、发给别人都用它：对方点「⬆ 导入预设包」选这个文件"
            : pack.scope === "anchors"
            ? "已导出 " + name + "：角色锚点 " + pack.anchors.length + " 套" + (npcN ? " + NPC 库 " + npcN + " 套" : "") + "（只给自己备份用，别分享）"
            : "已导出 " + name + "：模板 " + pack.templates.length + (pack.commons.length ? " / 公共块 " + pack.commons.length : "") + " / 规则 " + pack.rules.length
              + " / 系统提示 " + pack.systemPrompts.length + (pack.anchorGuide ? " / 通用锚点规则" : "") + "（不含角色锚点、API 与密钥）", true);
        return true;
    } catch(e) {
        ipeToast("导出失败：" + (e && e.message ? e.message : String(e)), false);
        return false;
    }
}

/* 按名字合并一类预设。返回 { added, replaced } */
function ipeImgPackMergeList(cur, incoming, prefix, opts) {
    var added = 0, replaced = 0;
    var byName = {}, byId = {};
    for (var i = 0; i < cur.length; i++) { byName[String(cur[i].name || "").trim()] = cur[i]; byId[cur[i].id] = cur[i]; }
    for (var j = 0; j < (incoming || []).length; j++) {
        var it = incoming[j]; if (!it || typeof it !== "object") continue;
        var name = String(it.name || "").trim(); var value = String(it.value == null ? "" : it.value);
        if (!name && !value) continue;
        var hit = null;
        if (opts && opts.matchIdFirst && it.id && byId[it.id]) hit = byId[it.id];
        if (!hit && name && byName[name]) hit = byName[name];
        if (hit) {
            if (String(hit.value || "") !== value || (opts && opts.differs && opts.differs(hit, it))) {
                hit.value = value; if (opts && opts.apply) opts.apply(hit, it); replaced++;
            }
        } else if (opts && opts.fixedSlots) {
            continue;                                   // 系统提示只有两槽，对不上号就不硬塞
        } else {
            var nu = { id: ipeMakeId(prefix), name: name || (prefix + "_" + (cur.length + 1)), value: value };
            if (opts && opts.apply) opts.apply(nu, it);
            cur.push(nu); byName[nu.name] = nu; byId[nu.id] = nu; added++;
        }
    }
    return { added: added, replaced: replaced };
}

/* 2.28.2 包里模板带 group 就一起认（旧包没有 group 字段，不动本地分组）。
   2.46.0 包里模板的 common / commonName 不再认：公共块不跟模板绑，导入也不替你换现在挂的那份。 */
function ipeImgPackTplOpts(pack, dry) {
    function hasG(it) { return it && Object.prototype.hasOwnProperty.call(it, "group"); }
    return {
        differs: function(hit, it){ return hasG(it) && String(hit.group || "") !== String(it.group || ""); },
        apply: function(target, it){ if (hasG(it)) target.group = String(it.group || ""); }
    };
}

/* 2.50.0 包里规则带着 commonName 就认它推荐的公共块（按名字在本地对号；旧包没有这个字段，不动本地的推荐）。
   blocks = 公共块已经并进来之后的本地列表；干跑时传 null：本地还没有、但包里带着的那份，算「会不一样」。 */
function ipeImgPackRuleOpts(pack, blocks) {
    function has(it) { return it && Object.prototype.hasOwnProperty.call(it, "commonName"); }
    function want(it) {   // "" = 不推荐；null = 本地对不上号（那份没导进来），不动
        var nm = String(it.commonName || "").trim(); if (!nm) return "";
        var list = blocks || ipeGetCommonBlocks();
        for (var i = 0; i < list.length; i++) if (String(list[i].name || "").trim() === nm) return list[i].id;
        if (!blocks && (Array.isArray(pack.commons) ? pack.commons : []).some(function(b){ return b && String(b.name || "").trim() === nm; })) return "\u0000new";
        return null;
    }
    return {
        differs: function(hit, it){ if (!has(it)) return false; var w = want(it); return w !== null && String(hit.common || "") !== w; },
        apply: function(target, it){ if (!has(it)) return; var w = want(it); if (w === null || w === "\u0000new") return; if (w) target.common = w; else delete target.common; }
    };
}

/* 先干跑数一数要覆盖多少，再决定问不问 */
/* 2.41.0 包里的每一样对着本地分个类：add 新名字 / rep 同名但内容不一样 / same 一模一样 / skip 对不上号进不来（系统提示只有两槽）。
   文件导入数个数、粘贴导入列清单，用的是同一份判断。 */
function ipePackClassify(cur, incoming, opts) {
    var byName = {}, byId = {}, out = [];
    (cur || []).forEach(function(c){ if (!c) return; byName[String(c.name || "").trim()] = c; byId[c.id] = c; });
    (Array.isArray(incoming) ? incoming : []).forEach(function(it, i){
        if (!it || typeof it !== "object") return;
        var name = String(it.name || "").trim(); var value = String(it.value == null ? "" : it.value);
        if (!name && !value) return;
        var hit = (opts && opts.matchIdFirst && it.id && byId[it.id]) || (name && byName[name]) || null;
        var state = hit
            ? ((String(hit.value || "") !== value || (opts && opts.differs && opts.differs(hit, it))) ? "rep" : "same")
            : ((opts && opts.fixedSlots) ? "skip" : "add");
        out.push({ idx: i, name: name, state: state, localName: hit ? String(hit.name || "") : "" });
    });
    return out;
}
function ipeImgPackPreview(pack) {
    function count(cur, incoming, opts) {
        var add = 0, rep = 0;
        ipePackClassify(cur, incoming, opts).forEach(function(x){ if (x.state === "add") add++; else if (x.state === "rep") rep++; });
        return { added: add, replaced: rep };
    }
    return {
        templates: count(ipeGetBaseTemplates(), pack.templates, ipeImgPackTplOpts(pack, true)),
        commons: count(ipeGetCommonBlocks(), pack.commons),
        rules: count(ipeGetRulePresets(), pack.rules, ipeImgPackRuleOpts(pack, null)),
        systemPrompts: count(ipeGetSystemPromptPresets(), pack.systemPrompts, { matchIdFirst: true, fixedSlots: true }),
        anchors: count(ipeGetAnchorPresets(), pack.anchors),
        npcLibs: count(ipeNpcLibs(), pack.npcLibs)
    };
}

function ipeImgPackNormalize(parsed) {
    if (Array.isArray(parsed)) return { _fmt: IPE_IMG_PACK_FMT, templates: parsed };     // 裸数组当模板表
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed._fmt && parsed._fmt !== IPE_IMG_PACK_FMT) return null;
    var has = ["templates", "commons", "rules", "systemPrompts", "anchors", "anchorGuide", "npcLibs"].some(function(k){ return k in parsed; });
    return has ? parsed : null;
}

function ipeImgPackImportText(txt, opts) {
    opts = opts || {};
    var parsed;
    try { parsed = JSON.parse(String(txt || "")); }
    catch(e) { ipeToast("导入失败：这不是合法 JSON", false); return null; }
    var pack = ipeImgPackNormalize(parsed);
    if (!pack) { ipeToast("导入失败：这不是小海螺的生图预设包（也不是模板数组）", false); return null; }

    var pv = ipeImgPackPreview(pack);
    var totalRep = pv.templates.replaced + pv.commons.replaced + pv.rules.replaced + pv.systemPrompts.replaced + pv.npcLibs.replaced + (pack.scope === "anchors" ? pv.anchors.replaced : 0);
    var totalAdd = pv.templates.added + pv.commons.added + pv.rules.added + pv.systemPrompts.added + pv.npcLibs.added + (pack.scope === "anchors" ? pv.anchors.added : 0);
    var guideIn = String(pack.anchorGuide || "").trim();
    var guideChange = !!guideIn && guideIn !== String(cfg().anchorUsageGuide || "").trim();
    if (!opts.force && (totalRep > 0 || guideChange)) {
        var msg = "这个包会覆盖你 " + totalRep + " 个同名预设"
            + (pv.templates.replaced ? "（模板 " + pv.templates.replaced + "）" : "")
            + (pv.commons.replaced ? "（公共块 " + pv.commons.replaced + "）" : "")
            + (pv.rules.replaced ? "（规则 " + pv.rules.replaced + "）" : "")
            + (pv.systemPrompts.replaced ? "（系统提示 " + pv.systemPrompts.replaced + "）" : "")
            + (pv.anchors.replaced ? "（锚点 " + pv.anchors.replaced + "）" : "")
            + (pv.npcLibs.replaced ? "（NPC 库 " + pv.npcLibs.replaced + "）" : "")
            + (guideChange ? "，并替换通用锚点规则" : "")
            + "；另新增 " + totalAdd + " 个。\n继续吗？（取消 = 什么都不动）";
        var okc = true;
        try { var rw = ipeRootWindow(); if (rw && typeof rw.confirm === "function") okc = rw.confirm(msg); } catch(e) {}
        if (!okc) { ipeToast("已取消导入，什么都没动", false); return null; }
    }

    /* 包里带角色锚点：分享来的包一般不该要（那是别人卡的角色），只有自己备份的锚点包才要。问一句，默认不要。 */
    var wantAnchors = false, anchorsN = Array.isArray(pack.anchors) ? pack.anchors.length : 0;
    if (anchorsN > 0) {
        if (typeof opts.anchors === "boolean") wantAnchors = opts.anchors;
        else if (pack.scope === "anchors") wantAnchors = true;
        else {
            wantAnchors = false;
            try { var rw2 = ipeRootWindow(); if (rw2 && typeof rw2.confirm === "function") wantAnchors = !!rw2.confirm("这个包里还带了 " + anchorsN + " 套角色锚点。\n分享来的画风包一般不要（那是别人卡的角色）；只有你自己备份的才要。\n\n要一起导入锚点吗？（取消 = 只导其他内容）"); } catch(e) {}
        }
    }
    var tpl = ipeGetBaseTemplates(), rul = ipeGetRulePresets(), sys = ipeGetSystemPromptPresets(), anc = ipeGetAnchorPresets();
    var cmn = ipeGetCommonBlocks();
    var r5 = ipeImgPackMergeList(cmn, pack.commons, "common");
    ipeSaveCommonBlocks(cmn);
    var r1 = ipeImgPackMergeList(tpl, pack.templates, "tpl", ipeImgPackTplOpts(pack, false));
    var r2 = ipeImgPackMergeList(rul, pack.rules, "rule", ipeImgPackRuleOpts(pack, cmn));
    var r3 = ipeImgPackMergeList(sys, pack.systemPrompts, "sys", { matchIdFirst: true, fixedSlots: true });
    var r4 = wantAnchors ? ipeImgPackMergeList(anc, pack.anchors, "anchor") : { added: 0, replaced: 0, skipped: anchorsN };
    ipeSaveBaseTemplates(tpl); ipeSaveRulePresets(rul); ipeSaveSystemPromptPresets(sys); ipeSaveAnchorPresets(anc);
    /* 2.51.0 NPC 库：按名字合并；新进来的默认勾上在用（拿到就能用），同名覆盖的不动它原来勾没勾 */
    var npc = ipeNpcLibs().map(function(l){ return { id: l.id, name: l.name, value: l.value }; }), npcHad = {};
    npc.forEach(function(l){ npcHad[l.id] = true; });
    var r6 = ipeImgPackMergeList(npc, pack.npcLibs, "npc");
    if (r6.added || r6.replaced) {
        ipeNpcSaveLibs(npc);
        var npcNew = npc.filter(function(l){ return !npcHad[l.id]; }).map(function(l){ return l.id; });
        if (npcNew.length) ipeNpcTick(npcNew, true, true);
    }
    if (guideChange) {
        ipeSetAnchorUsageGuide(guideIn === IPE_DEFAULT_ANCHOR_USAGE_GUIDE ? "" : guideIn);
        ["ipe-anchor-guide-editor","iped-anchor-guide-editor"].forEach(function(id){ var el = q("#" + id); if (el) el.value = ipeGetAnchorUsageGuide(); });
    }
    try { ipeSaveNow(); } catch(e) {}
    try { ipeRefreshTemplateEditors(); ipeRefreshRuleEditors(); ipeRefreshSystemPromptEditors(); ipeRefreshAnchorEditors(); } catch(e) {}

    var sum = { templates: r1, commons: r5, rules: r2, systemPrompts: r3, anchors: r4, npcLibs: r6, guide: guideChange };
    function fmt(label, r) { return (r.added || r.replaced) ? label + " +" + r.added + "/覆盖" + r.replaced : ""; }
    var parts = [fmt("模板", r1), fmt("公共块", r5), fmt("规则", r2), fmt("系统提示", r3), fmt("锚点", r4), fmt("NPC 库", r6), guideChange ? "通用锚点规则已替换" : "", (r4.skipped ? "角色锚点 " + r4.skipped + " 套已跳过" : "")].filter(Boolean);
    ipeToast(parts.length ? "已导入 ✓ " + parts.join("，") : "包是空的或与现有内容完全一致，什么都没变", true);
    return sum;
}

/* ============================================================
   📦 挂账规则包（2.28.1）
   跟生图预设包一个路子：写好的挂账规则导出成 JSON 发给别人，对方一键导入。
   包里装：挂账规则（Normal 槽的库）、NSFW 挂账规则、本卡要点（有内容的）、改过的压缩指令。
   不装：账本正文、API 与密钥、开关设置。
   导入按名字合并：新名字追加，同名覆盖前问一句，绝不清空对方已有的；
   包里只有一套挂账规则时导入后直接选中，拿到就能用。
   ============================================================ */
var IPE_LEDGER_PACK_FMT = "ipe-ledger-pack";
var IPE_LEDGER_PACK_VER = 1;
function ipeLedgerPackBuild(scope) {
    var onlyCur = scope === "current";
    function pick(spec, skipEmpty) {
        var list = ipePresetList.apply(null, spec), cur = ipePresetItem.apply(null, spec), out = [];
        list.forEach(function(it){
            if (!it) return;
            if (onlyCur && it.id !== cur.id) return;
            if (skipEmpty && !String(it.value || "").trim()) return;
            out.push({ id: it.id, name: it.name, value: String(it.value || "") });
        });
        return out;
    }
    var withNsfw = !onlyCur || cfg().ledgerModeEnabled === true;   // 只导当前：没开场景模式就不带 NSFW 槽
    return {
        _fmt: IPE_LEDGER_PACK_FMT, _v: IPE_LEDGER_PACK_VER,
        exportedAt: new Date().toISOString(), pluginVersion: IPE_VERSION,
        scope: onlyCur ? "current" : "all",
        prompts: pick(LP, false),
        nsfwPrompts: withNsfw ? pick(LPN, true) : [],
        notes: pick(LN, true),
        compressPrompt: onlyCur ? "" : String(cfg().ledgerCompressPrompt || "").trim()   // 全局设置，只随「全部」走；只带改过的，没改就空，导入方保留自己的
    };
}
function ipeLedgerPackExport(scope) {
    var pack = ipeLedgerPackBuild(scope);
    var name = "ipe-ledger-rules-" + (pack.scope === "current" ? "current-" : "") + new Date().toISOString().slice(0, 10) + ".json";
    try {
        var blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
        var url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function(){ try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch(e){} }, 200);
        ipeToast("已导出 " + name + "：挂账规则 " + pack.prompts.length + (pack.nsfwPrompts.length ? " / NSFW 规则 " + pack.nsfwPrompts.length : "")
            + (pack.notes.length ? " / 本卡要点 " + pack.notes.length : "") + (pack.compressPrompt ? " / 压缩指令" : "") + "（不含账本、API 与密钥）", true);
        return true;
    } catch(e) {
        ipeToast("导出失败：" + (e && e.message ? e.message : String(e)), false);
        return false;
    }
}
function ipeLedgerPackNormalize(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (parsed._fmt && parsed._fmt !== IPE_LEDGER_PACK_FMT) return null;
    var has = ["prompts", "nsfwPrompts", "notes", "compressPrompt"].some(function(k){ return k in parsed; });
    return has ? parsed : null;
}
function ipeLedgerPackImportText(txt, opts) {
    opts = opts || {};
    var parsed;
    try { parsed = JSON.parse(String(txt || "")); }
    catch(e) { ipeToast("导入失败：这不是合法 JSON", false); return null; }
    var pack = ipeLedgerPackNormalize(parsed);
    if (!pack) {
        ipeToast(parsed && parsed._fmt === IPE_IMG_PACK_FMT ? "这是生图预设包，请到生图页「⬆ 导入预设包」导入" : "导入失败：这不是小海螺的挂账规则包", false);
        return null;
    }
    function count(spec, incoming) {
        var cur = ipePresetList.apply(null, spec), byName = {}, add = 0, rep = 0;
        cur.forEach(function(c){ byName[String(c.name || "").trim()] = c; });
        (incoming || []).forEach(function(it){
            if (!it || typeof it !== "object") return;
            var nm = String(it.name || "").trim(), v = String(it.value == null ? "" : it.value);
            if (!nm && !v) return;
            var hit = nm && byName[nm];
            if (hit) { if (String(hit.value || "") !== v) rep++; } else add++;
        });
        return { added: add, replaced: rep };
    }
    var pv = { prompts: count(LP, pack.prompts), nsfwPrompts: count(LPN, pack.nsfwPrompts), notes: count(LN, pack.notes) };
    var cpIn = String(pack.compressPrompt || "").trim();
    var cpChange = !!cpIn && cpIn !== String(cfg().ledgerCompressPrompt || "").trim();
    var totalRep = pv.prompts.replaced + pv.nsfwPrompts.replaced + pv.notes.replaced;
    var totalAdd = pv.prompts.added + pv.nsfwPrompts.added + pv.notes.added;
    if (!opts.force && (totalRep > 0 || cpChange)) {
        var msg = "这个包会覆盖你 " + totalRep + " 个同名预设"
            + (pv.prompts.replaced ? "（挂账规则 " + pv.prompts.replaced + "）" : "")
            + (pv.nsfwPrompts.replaced ? "（NSFW 规则 " + pv.nsfwPrompts.replaced + "）" : "")
            + (pv.notes.replaced ? "（本卡要点 " + pv.notes.replaced + "）" : "")
            + (cpChange ? "，并替换压缩指令" : "")
            + "；另新增 " + totalAdd + " 个。\n继续吗？（取消 = 什么都不动）";
        var okc = true;
        try { var rw = ipeRootWindow(); if (rw && typeof rw.confirm === "function") okc = rw.confirm(msg); } catch(e) {}
        if (!okc) { ipeToast("已取消导入，什么都没动", false); return null; }
    }
    function merge(spec, incoming, prefix) {
        var list = ipePresetList.apply(null, spec);
        var r = ipeImgPackMergeList(list, incoming, prefix);
        save(spec[0], JSON.stringify(list));
        return { r: r, list: list };
    }
    var m1 = merge(LP, pack.prompts, "lp"), m2 = merge(LPN, pack.nsfwPrompts, "lpn"), m3 = merge(LN, pack.notes, "ln");
    if (cpChange) save("ledgerCompressPrompt", cpIn);
    /* 包里只有一套挂账规则：别人发来就是让你用这套，直接选中 */
    var picked = "";
    if (Array.isArray(pack.prompts) && pack.prompts.length === 1) {
        var nm = String(pack.prompts[0].name || "").trim();
        var hit = m1.list.find(function(x){ return String(x.name || "").trim() === nm; });
        if (hit) { save(LP[1], hit.id); picked = hit.name; }
    }
    if (Array.isArray(pack.notes) && pack.notes.length === 1 && pack.scope === "current") {
        var nn = String(pack.notes[0].name || "").trim();
        var hn = m3.list.find(function(x){ return String(x.name || "").trim() === nn; });
        if (hn) { save(LN[1], hn.id); ipeLedgerNoteBind(hn.id); }   // 2.29.4 导进来的那套归这张卡
    }
    try { ipeSaveNow(); } catch(e) {}
    try { ipeLedgerRefreshBotEditors(); } catch(e) {}
    try { ["ipe-ledger-compress-prompt", "iped-ledger-compress-prompt"].forEach(function(id){ var el = q("#" + id); if (el) el.value = String(cfg().ledgerCompressPrompt || ""); }); } catch(e) {}
    function fmt(label, r) { return (r.added || r.replaced) ? label + " +" + r.added + "/覆盖" + r.replaced : ""; }
    var parts = [fmt("挂账规则", m1.r), fmt("NSFW 规则", m2.r), fmt("本卡要点", m3.r), cpChange ? "压缩指令已替换" : ""].filter(Boolean);
    ipeToast(parts.length ? "已导入 ✓ " + parts.join("，") + (picked ? "；已选中「" + picked + "」" : "") : "包是空的或与现有内容完全一致，什么都没变", true);
    return { prompts: m1.r, nsfwPrompts: m2.r, notes: m3.r, compress: cpChange, picked: picked };
}

/* ============================================================
   📋 包的复制粘贴分享（2.41.0）
   原来分享只有「导出文件 → 把文件发过去 → 对方选文件导入」，手机上要在「文件」App 里绕一圈。
   现在多一条路：「复制当前这套」把包拷成一段文字，直接贴进聊天软件发出去；对方「粘贴导入」贴上。
   贴上以后不直接导：先列清单，每一样写明是新增、同名（会盖掉你现在那套）、一模一样、还是进不来，
   新增的默认勾着，同名的默认不勾，勾了哪样导哪样。真正落库走的还是文件导入那两个函数，合并规则完全一样。
   画风包、挂账规则包共用一个粘贴框：贴哪边的入口都认得出是哪种包。
   文字前后各有一个记号：少了结尾那个 = 被聊天软件截断了，直说，不硬导半截。
   ============================================================ */
var IPE_PACK_OPEN = "【🐚小海螺包·开始】", IPE_PACK_CLOSE = "【🐚小海螺包·结束】";
function ipePackCountText(kind, pack) {
    var parts = kind === "ledger"
        ? [["挂账规则", (pack.prompts || []).length], ["NSFW 规则", (pack.nsfwPrompts || []).length], ["本卡要点", (pack.notes || []).length]]
        : [["模板", (pack.templates || []).length], ["公共块", (pack.commons || []).length], ["提取规则", (pack.rules || []).length], ["系统提示", (pack.systemPrompts || []).length], ["NPC 库", (pack.npcLibs || []).length]];
    return parts.filter(function(x){ return x[1] > 0; }).map(function(x){ return x[0] + " " + x[1]; }).join(" · ");
}
function ipePackShareText(kind) {
    if (kind === "npc") {   // 2.51.0 下拉里选着的那一套 NPC 库
        var np = ipeImgPackBuild("npc-current"), lib = np.npcLibs[0] || {};
        return "🐚 小海螺 NPC 库「" + String(lib.name || "") + "」｜" + ipeCastParse(lib.value).length + " 个人物\n"
            + "用法：这一整段全部复制 → 小海螺面板里点「📥 粘贴导入」→ 贴上。\n"
            + IPE_PACK_OPEN + JSON.stringify(np) + IPE_PACK_CLOSE;
    }
    var pack = kind === "ledger" ? ipeLedgerPackBuild("current") : ipeImgPackBuild("current");
    var first = kind === "ledger" ? (pack.prompts[0] || {}) : (pack.templates[0] || {});
    return "🐚 小海螺" + (kind === "ledger" ? "挂账规则包" : "画风包") + "「" + String(first.name || "") + "」｜" + ipePackCountText(kind, pack) + "\n"
        + "用法：这一整段全部复制 → 小海螺面板里点「📥 粘贴导入」→ 贴上。\n"
        + IPE_PACK_OPEN + JSON.stringify(pack) + IPE_PACK_CLOSE;
}
/* 贴进来的文字 → { kind: "img" | "ledger", pack } 或 { err }。整段带说明的、只有中间那截 JSON 的、导出文件里的内容，都认。 */
function ipePackTextParse(txt) {
    var s = String(txt || "").trim();
    if (!s) return { err: "empty" };
    var mo = /【[^【】]*小海螺包[^【】]*开始[^【】]*】/.exec(s), body = s, marked = false;
    if (mo) {
        marked = true;
        var rest = s.slice(mo.index + mo[0].length), mc = /【[^【】]*小海螺包[^【】]*结束[^【】]*】/.exec(rest);
        if (!mc) return { err: "cut" };
        body = rest.slice(0, mc.index).trim();
    }
    var parsed = null, okp = false;
    try { parsed = JSON.parse(body); okp = true; } catch(e) {}
    if (!okp) {
        var a = body.search(/[{\[]/), b = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
        if (a >= 0 && b > a) { try { parsed = JSON.parse(body.slice(a, b + 1)); okp = true; } catch(e2) {} }
    }
    if (!okp) return { err: marked ? "broken" : "notpack" };
    var img = ipeImgPackNormalize(parsed);
    if (img) return { kind: "img", pack: img };
    var led = ipeLedgerPackNormalize(parsed);
    if (led) return { kind: "ledger", pack: led };
    return { err: "notpack" };
}
var IPE_PACK_ERR = {
    cut: "这段文字不完整：有开头的记号，没有结尾的。多半是聊天软件把太长的消息截断了。请对方改用「⬇ 只导出当前这套」发文件，或者分开发。",
    broken: "这段文字中间坏了（可能被聊天软件改了标点或截掉一块），读不出来。请对方重新复制一次，或者改用「⬇ 只导出当前这套」发文件。",
    notpack: "这不是小海螺的包。要贴的是对方点「📋 复制当前这套」拷出来的那一整段（或者导出文件里的全部内容）。"
};
function ipePackGroups(kind, pack) {
    if (kind === "ledger") return [
        ["prompts", "挂账规则", ipePresetList.apply(null, LP), null],
        ["nsfwPrompts", "NSFW 挂账规则", ipePresetList.apply(null, LPN), null],
        ["notes", "本卡要点", ipePresetList.apply(null, LN), null]
    ];
    return [
        ["commons", "公共块", ipeGetCommonBlocks(), null],
        ["templates", "模板", ipeGetBaseTemplates(), ipeImgPackTplOpts(pack, true)],
        ["rules", "提取规则", ipeGetRulePresets(), ipeImgPackRuleOpts(pack, null)],
        ["systemPrompts", "系统提示", ipeGetSystemPromptPresets(), { matchIdFirst: true, fixedSlots: true }],
        ["anchors", "角色锚点", ipeGetAnchorPresets(), null],
        ["npcLibs", "NPC 库", ipeNpcLibs(), null]
    ];
}
/* 清单：一行一样。on = 默认勾不勾（新增勾；同名不勾；别人包里的角色锚点不勾，自己备份的锚点包才勾）。 */
function ipePackPlan(kind, pack) {
    var rows = [];
    ipePackGroups(kind, pack).forEach(function(g){
        ipePackClassify(g[2], pack[g[0]], g[3]).forEach(function(x){
            var shared = g[0] === "anchors" && pack.scope !== "anchors";
            rows.push({ key: g[0] + ":" + x.idx, group: g[0], label: g[1], name: x.name || "（没起名）", state: x.state, localName: x.localName,
                        note: shared ? "别人卡的角色，一般不要" : "",
                        on: x.state === "add" && !shared });
        });
    });
    if (kind === "ledger") {
        var cp = String(pack.compressPrompt || "").trim();
        if (cp) rows.push({ key: "compressPrompt", group: "", label: "压缩指令", name: "", state: cp === String(cfg().ledgerCompressPrompt || "").trim() ? "same" : "rep", localName: "", note: "", on: false });
    } else {
        var g2 = String(pack.anchorGuide || "").trim();
        if (g2) rows.push({ key: "anchorGuide", group: "", label: "通用锚点规则", name: "", state: g2 === String(cfg().anchorUsageGuide || "").trim() ? "same" : "rep", localName: "", note: "", on: false });
    }
    return { kind: kind, rows: rows };
}
/* 只留勾了的那几样，交给原来的导入函数。清单上已经一样样看过，这里不再弹确认框。 */
function ipePackApply(kind, pack, chosen) {
    chosen = chosen || {};
    var out = {}; Object.keys(pack).forEach(function(k){ out[k] = pack[k]; });
    ipePackGroups(kind, pack).forEach(function(g){
        if (Array.isArray(pack[g[0]])) out[g[0]] = pack[g[0]].filter(function(it, i){ return !!chosen[g[0] + ":" + i]; });
    });
    if (kind === "ledger") {
        if (!chosen.compressPrompt) out.compressPrompt = "";
        return ipeLedgerPackImportText(JSON.stringify(out), { force: true });
    }
    if (!chosen.anchorGuide) out.anchorGuide = "";
    return ipeImgPackImportText(JSON.stringify(out), { force: true, anchors: true });
}
function ipeCopyText(text, cb) {
    var d = ipeRootDocument();
    var fallback = function(){
        var ok = false;
        try {
            var t = d.createElement("textarea");
            t.value = text; t.readOnly = true; t.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
            (d.body || d.documentElement).appendChild(t);
            t.focus(); t.select(); try { t.setSelectionRange(0, text.length); } catch(e0) {}
            ok = !!d.execCommand("copy");
            t.parentNode.removeChild(t);
        } catch(e) {}
        cb(ok);
    };
    try {
        var nav = (ipeRootWindow() || window).navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(text).then(function(){ cb(true); }, fallback);
        else fallback();
    } catch(e) { fallback(); }
}
function ipePackCopy(kind, btn) {
    var text = ipePackShareText(kind), say = kind === "ledger" ? ipeLedgerStatus : setStatus;
    var isInput = btn && btn.tagName === "INPUT", old = btn ? (isInput ? btn.value : btn.textContent) : "";
    function flash(t) { if (!btn) return; if (isInput) btn.value = t; else btn.textContent = t; setTimeout(function(){ if (isInput) btn.value = old; else btn.textContent = old; }, 1800); }
    ipeCopyText(text, function(ok){
        if (ok) {
            flash("已复制 ✓");
            say("已复制 ✓ " + text.split("\n")[0].replace(/^🐚\s*/, "") + "，共 " + text.length + " 字。贴给对方，对方点「📥 粘贴导入」贴上就行"
                + (text.length > 8000 ? "；这段比较长，聊天软件发不出去或被截断的话，改用「⬇ 只导出当前这套」发文件" : ""), "#6ec577");
        } else {
            /* 浏览器不让写剪贴板：把这段文字摆出来，自己长按全选复制 */
            var ta = ipeRootDocument().createElement("textarea");
            ta.id = "ipe-pack-share-text"; ta.readOnly = true; ta.value = text;
            ipeZoomOpen(ta);
            var ov = ipeRootDocument().getElementById("ipe-zoom-overlay");
            if (ov) { var tt = ov.querySelector(".ipe-zoom-title"); if (tt) tt.textContent = "复制这一整段发给对方"; var cl = ov.querySelector(".ipe-zoom-close"); if (cl) cl.textContent = "关闭"; }
            say("浏览器没让直接复制：点弹出来那页右上角的「复制」，或者长按全选", "#c9a227");
        }
    });
    return text;
}
/* 粘贴导入那一页：借「⤢ 放大编辑」的弹层（手机上的层级坑它都踩过了），上面清单，下面贴字的框 */
var IPE_PACK_STATE_TEXT = { add: "新增", rep: "同名", same: "一样", skip: "进不来" };
function ipePackPasteOpen(prefill) {
    var d = ipeRootDocument();
    var ta = d.createElement("textarea");
    ta.id = "ipe-pack-paste-text"; ta.value = String(prefill || "");
    ipeZoomOpen(ta);
    var ov = d.getElementById("ipe-zoom-overlay"); if (!ov) return false;
    var head = ov.querySelector(".ipe-zoom-head"), close = ov.querySelector(".ipe-zoom-close"), big = ov.querySelector(".ipe-zoom-ta");
    var count = ov.querySelector(".ipe-zoom-count"), cp = ov.querySelector(".ipe-zoom-copy"), title = ov.querySelector(".ipe-zoom-title");
    if (count) count.style.display = "none";
    if (cp) cp.style.display = "none";
    if (title) title.textContent = "📥 粘贴导入";
    head.style.flexWrap = "wrap";
    close.textContent = "取消";
    var go = d.createElement("button"); go.type = "button"; go.className = "ipe-pack-go"; go.textContent = "导入";
    go.style.cssText = close.style.cssText + ";font-weight:600";
    head.insertBefore(go, close);
    var plan = d.createElement("div"); plan.className = "ipe-pack-plan";
    plan.style.cssText = "flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;margin:10px 12px 0;font-size:14px;line-height:1.6";
    big.parentNode.insertBefore(plan, big);
    big.style.flex = "0 0 104px"; big.style.fontSize = "16px";   // 16px：iPhone 上点进去不会把页面放大
    big.placeholder = "把对方发来的那一整段贴在这里（长按 → 粘贴）";
    var cur = null;   // { kind, pack }
    function line(text, css) { var p = d.createElement("div"); p.textContent = text; if (css) p.style.cssText = css; plan.appendChild(p); return p; }
    function picked() { var m = {}, n = 0; plan.querySelectorAll("input[type=checkbox]").forEach(function(c){ if (c.checked) { m[c.getAttribute("data-key")] = true; n++; } }); return { map: m, n: n }; }
    function updGo() {
        var n = cur ? picked().n : 0;
        go.disabled = !n; go.style.opacity = n ? "1" : ".45";
        go.textContent = n ? "导入 " + n + " 样" : "导入";
    }
    function render() {
        plan.textContent = ""; cur = null;
        var r = ipePackTextParse(big.value);
        if (r.err === "empty") {
            line("怎么用", "font-weight:600;margin-bottom:4px");
            line("① 对方在小海螺里点「📋 复制当前这套」，把拷出来的那一整段发给你。");
            line("② 你把那一整段复制下来，贴进下面的框。");
            line("③ 这里会列出包里每一样是新增还是同名，勾好再点右上角「导入」。没勾的不动。");
            line("画风包、挂账规则包、NPC 库都贴这里，会自己认。", "opacity:.7;margin-top:6px");
            updGo(); return;
        }
        if (r.err) { line("⚠ " + IPE_PACK_ERR[r.err], "color:#c9772e;font-weight:600").className = "ipe-pack-err"; updGo(); return; }
        cur = r;
        var p = ipePackPlan(r.kind, r.pack), nSame = 0;
        line("这是一个" + (r.kind === "ledger" ? "挂账规则包" : (r.pack.scope === "npc" ? "NPC 库包" : "画风包")) + (ipePackCountText(r.kind, r.pack) ? "：" + ipePackCountText(r.kind, r.pack) : "") + "。勾了的才导：", "font-weight:600;margin-bottom:6px").className = "ipe-pack-what";
        p.rows.forEach(function(row){
            if (row.state === "same") nSame++;
            var lab = d.createElement("label"); lab.className = "ipe-pack-row"; lab.setAttribute("data-state", row.state);
            lab.style.cssText = "display:flex;align-items:flex-start;gap:8px;padding:7px 2px;border-bottom:1px solid rgba(128,128,128,.22);cursor:pointer" + (row.state === "same" || row.state === "skip" ? ";opacity:.55" : "");
            var c = d.createElement("input"); c.type = "checkbox"; c.setAttribute("data-key", row.key);
            c.style.cssText = "flex:0 0 auto;width:20px;height:20px;margin:2px 0 0";
            if (row.state === "same" || row.state === "skip") { c.disabled = true; c.style.visibility = "hidden"; } else c.checked = !!row.on;
            c.addEventListener("change", updGo);
            var tag = d.createElement("span"); tag.className = "ipe-pack-tag"; tag.textContent = IPE_PACK_STATE_TEXT[row.state];
            tag.style.cssText = "flex:0 0 auto;font-size:12px;line-height:1.5;padding:0 8px;border-radius:999px;border:1px solid currentColor;margin-top:2px;white-space:nowrap" + (row.state === "rep" ? ";color:#c9772e" : "");
            var tx = d.createElement("span"); tx.className = "ipe-pack-name"; tx.style.cssText = "flex:1 1 auto;min-width:0;overflow-wrap:anywhere";
            tx.textContent = row.label + (row.name ? "「" + row.name + "」" : "")
                + (row.state === "rep" ? (row.localName && row.localName !== row.name ? "　勾上 = 换掉你的「" + row.localName + "」" : "　你也有同名的，内容不一样；勾上 = 用包里的换掉你的") : "")
                + (row.state === "same" ? "　和你的一模一样，不用导" : "")
                + (row.state === "skip" ? "　你这边没有对得上的槽，导不了" : "")
                + (row.note ? "　（" + row.note + "）" : "");
            lab.appendChild(c); lab.appendChild(tag); lab.appendChild(tx); plan.appendChild(lab);
        });
        if (!p.rows.length) line("包是空的，没有可导的东西。", "opacity:.7");
        else if (nSame === p.rows.length) line("包里的东西你都有了，而且一模一样，不用导。", "opacity:.7;margin-top:6px");
        updGo();
    }
    ta.addEventListener("input", render);   // 弹层里每次改字都会回填到 ta 并触发它的 input
    go.addEventListener("click", function(){
        if (!cur) return;
        var pk = picked(); if (!pk.n) return;
        var kind = cur.kind, res = ipePackApply(kind, cur.pack, pk.map);
        ipeZoomClose();
        return res;
    });
    render();
    setTimeout(function(){ try { big.setSelectionRange(0, 0); big.scrollTop = 0; } catch(e) {} }, 80);
    return true;
}

/* ============================================================
   ⤢ 放大编辑（2.11.2）
   酒馆世界书那种：每个文本框右上角一个 ⤢，点开全屏编辑框，边打边回填，
   回填走 input 事件，原有的预设保存 / 面板抽屉同步 / 层框重拼全部照常触发。
   完成、点遮罩、Esc 都关；关的时候补发一次 change。
   ============================================================ */
var IPE_ZOOM_TITLES = {
    "ipe-system-prompt": "系统提示", "ipe-base-template": "画风模板", "ipe-common-text": "公共块", "ipe-char-anchors": "角色锚点", "ipe-npc-text": "👥 NPC 库", "ipe-card-order": "📌 本卡长期指令",
    "ipe-anchor-guide-editor": "通用锚点规则", "ipe-extract-rules": "提取规则", "ipe-preview-text": "生图描述（整段）",
    "ipe-layer-camera": "📷 镜头层", "ipe-layer-env": "🌆 环境层", "ipe-layer-mood": "🎞️ 氛围层",
    "ipe-layer-chars": "🧍 人物层", "ipe-layer-pose": "🤝 动作层",
    "ipe-ledger-text": "账本", "ipe-ledger-order": "User 指令", "ipe-ledger-extra": "这次额外说一句",
    "ipe-ledger-preview": "副 AI 刚才说了什么", "ipe-ledger-prompt": "挂账规则", "ipe-ledger-note": "本卡要点 / 世界观硬设定", "ipe-diag-text": "🩺 小海螺体检"
};
function ipeZoomTitleFor(ta) {
    try {
        var id = String(ta.id || "").replace(/^iped-/, "ipe-");
        if (IPE_ZOOM_TITLES[id]) return IPE_ZOOM_TITLES[id];
        var holder = (ta.parentNode && ta.parentNode.classList && ta.parentNode.classList.contains("ipe-zoom-wrap")) ? ta.parentNode : ta;
        var lab = (holder.parentNode && holder.parentNode.tagName === "LABEL") ? holder.parentNode : null;
        if (!lab && holder.previousElementSibling && holder.previousElementSibling.tagName === "LABEL") lab = holder.previousElementSibling;
        if (lab) {
            var t = "";
            for (var i = 0; i < lab.childNodes.length; i++) if (lab.childNodes[i].nodeType === 3) t += lab.childNodes[i].textContent;
            t = t.trim(); if (t) return t;
        }
        var ph = ta.getAttribute("placeholder"); if (ph) return ph.split(/[\n；;。]/)[0].slice(0, 30);
    } catch(e) {}
    return "编辑";
}
function ipeZoomClose() {
    try {
        var d = ipeRootDocument(); var ov = d.getElementById("ipe-zoom-overlay");
        if (!ov) return;
        if (ov.__ipeKey) d.removeEventListener("keydown", ov.__ipeKey);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
    } catch(e) {}
    try {
        var ball = q("#ipe-chat-quick-entry");
        if (ball && "__ipeZoomPrevVis" in ball) {
            ball.style.removeProperty("visibility");
            if (ball.__ipeZoomPrevVis) ball.style.visibility = ball.__ipeZoomPrevVis;
            delete ball.__ipeZoomPrevVis;
        }
    } catch(e) {}
}
/* 2.34.0 放大编辑框标题栏的「复制」「清空」：手机上一万多字的模板，长按全选再拷、再删很费劲。
   复制：有剪贴板接口用接口；没有（不是 https 的地址，Safari 不给）就全选了用老办法拷——拷的那一下临时设成只读，免得键盘弹出来。
   清空：清了以后这颗按钮变「↩ 撤销」，点一下原文回来；写了新内容才算数、不再撤销。
   手滑清空又点了「完成」：原文还记在内存里，再点开同一格（还空着、卡和各预设都没换过）按钮还是「撤销」。页面重载就没了。 */
var ipeZoomLastCleared = null;   // { id, ctx, text }
function ipeZoomCtx() {
    try {
        var c = cfg();
        return ipeChatKey() + "|" + Object.keys(c).filter(function(k){ return /^active/.test(k); }).sort().map(function(k){ return String(c[k]); }).join("|");
    } catch(e) { return ""; }
}
function ipeZoomCopy(big, btn) {
    var text = String(big.value || "");
    var done = function(ok){ btn.textContent = ok ? "已复制 ✓" : "长按全选"; setTimeout(function(){ btn.textContent = "复制"; }, 1800); };
    if (!text) { btn.textContent = "没有内容"; setTimeout(function(){ btn.textContent = "复制"; }, 1500); return; }   // 空的不拷：别把剪贴板里刚拷好要贴的东西冲掉
    var fallback = function(){
        var ro = big.readOnly;
        try {
            big.readOnly = true;
            big.focus(); big.select(); big.setSelectionRange(0, text.length);
            done(!!ipeRootDocument().execCommand("copy"));
        } catch(e) { done(false); }
        big.readOnly = ro;
    };
    try {
        var nav = (ipeRootWindow() || window).navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(text).then(function(){ done(true); }, fallback);
        else fallback();
    } catch(e) { fallback(); }
}
function ipeZoomOpen(ta) {
    if (!ta) return;
    try { if (ipeGachaUiPending || ipeGachaStale.tpl) ipeGachaFlushUI(true); } catch(eGa) {}   // 2.50.0 盲盒刚抽完界面还没跟上：先跟上，再把框里的字抄进弹层
    var d = ipeRootDocument();
    ipeZoomClose();
    var mist = ipeThemeLight();
    var ov = d.createElement("div");
    ov.id = "ipe-zoom-overlay";
    ov.className = "ipe-zoom-overlay" + (mist ? " ipe-mist" : "") + " ipe-skin-" + ipeThemeCurrent();
    /* 关键样式全部内联：酒馆会缓存扩展的 style.css，更新后 JS 是新的、CSS 可能还是旧的，
       只靠外部 CSS 的话弹窗会变成一个躺在页面底部看不见的 div。外部 CSS 只做锦上添花。 */
    ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100vw;height:100vh;min-height:100%;background:" + (mist ? "rgba(70,82,94,.38)" : "rgba(0,0,0,.55)") + ";"
        + "display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;margin:0;transform:none";
    /* 面板自己被强制到 2147483646 !important（ipeHardOpenPanel），弹窗必须再高一级且同样 important，否则压在面板底下 */
    try { ov.style.setProperty("z-index", "2147483647", "important"); } catch(e) { ov.style.zIndex = "2147483647"; }
    try {
        var ball0 = q("#ipe-chat-quick-entry");
        if (ball0) { ball0.__ipeZoomPrevVis = ball0.style.visibility; ball0.style.setProperty("visibility", "hidden", "important"); }
    } catch(e) {}
    /* 开灯皮跟面板同一套：莫兰迪雾蓝 #7C93A6 / 深汀 #5E7A92 / 正文 #4A5662 */
    var boxBg = mist ? "linear-gradient(168deg, rgba(243,245,248,.99) 0%, rgba(235,239,244,.99) 48%, rgba(228,233,239,.99) 100%)" : "rgba(28,28,32,.98)";
    var fg = mist ? "#4A5662" : "#d4d4d4";
    var taBg = mist ? "rgba(255,255,255,.72)" : "rgba(255,255,255,.05)";
    var bd = mist ? "rgba(140,156,172,.32)" : "rgba(255,255,255,.1)";
    var headBg = mist ? "linear-gradient(90deg, rgba(196,216,232,.55) 0%, rgba(214,208,232,.40) 100%)" : "transparent";
    var closeCss = mist
        ? "border:1px solid rgba(124,147,166,.55);background:rgba(124,147,166,.18);color:#5E7A92"
        : "border:1px solid rgba(110,197,119,.45);background:rgba(110,197,119,.18);color:#6ec577";
    var small = false;
    try { var rw = ipeRootWindow(); small = !!(rw && rw.innerWidth && rw.innerWidth <= 480); } catch(e) {}
    ov.innerHTML = '<div class="ipe-zoom-box" style="width:' + (small ? '100%' : 'min(920px,100%)') + ';height:' + (small ? '100%' : 'min(86vh,100%)')
        + ';background:' + boxBg + ';color:' + fg + ';border:1px solid ' + bd + ';border-radius:' + (small ? '0' : '14px') + (mist ? ';box-shadow:0 10px 40px rgba(84,100,116,.28),0 0 0 1px rgba(255,255,255,.55)' : '')
        + ';display:flex;flex-direction:column;overflow:hidden;box-shadow:0 16px 50px rgba(0,0,0,.5);font-family:-apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;font-size:13px;box-sizing:border-box">'
        + '<div class="ipe-zoom-head" style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid ' + bd + ';flex-shrink:0;background:' + headBg + '">'
        + '<span class="ipe-zoom-title" style="font-weight:600;font-size:14px;color:' + (mist ? '#46525E' : '#e8e8e8') + ';flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></span>'
        + '<span class="ipe-zoom-count" style="font-size:11px;opacity:.7;margin-left:auto;flex-shrink:0;white-space:nowrap"></span>'
        + '<button type="button" class="ipe-zoom-copy" style="padding:6px 10px;border-radius:8px;' + closeCss + ';cursor:pointer;font-size:13px;font-family:inherit;flex-shrink:0;white-space:nowrap">复制</button>'
        + (ta.readOnly ? '' : '<button type="button" class="ipe-zoom-clear" style="padding:6px 10px;border-radius:8px;' + closeCss + ';cursor:pointer;font-size:13px;font-family:inherit;flex-shrink:0;white-space:nowrap">清空</button>')
        + '<button type="button" class="ipe-zoom-close" style="padding:6px 14px;border-radius:8px;' + closeCss + ';cursor:pointer;font-size:13px;font-family:inherit;flex-shrink:0;white-space:nowrap">完成</button></div>'
        + '<textarea class="ipe-zoom-ta" spellcheck="false" style="flex:1;margin:' + (small ? '8px' : '12px') + ';padding:12px;background:' + taBg + ';color:' + fg + ';border:1px solid ' + bd
        + ';border-radius:10px;font-size:' + (small ? '16px' : '15px') + ';line-height:1.6;resize:none;outline:none;font-family:inherit;box-sizing:border-box;width:auto;min-height:0"></textarea></div>';
    ov.querySelector(".ipe-zoom-title").textContent = ipeZoomTitleFor(ta);
    var count = ov.querySelector(".ipe-zoom-count");
    var big = ov.querySelector(".ipe-zoom-ta");
    big.value = ta.value;
    big.readOnly = !!ta.readOnly; big.disabled = false;
    function upd(){ count.textContent = big.value.length + " 字"; }
    upd();
    var copyBtn = ov.querySelector(".ipe-zoom-copy"), clearBtn = ov.querySelector(".ipe-zoom-clear");
    var zid = String(ta.id || "").replace(/^iped-/, "ipe-"), undoText = null;
    ov.__ipeZid = zid;   // 2.50.0 弹层开着的是哪一格（盲盒：正在改的那一样不抽）
    function setAll(v) {   // 跟打字一样：外面那格同步、照常触发它自己的保存
        big.value = v; ta.value = v; upd();
        try { ta.dispatchEvent(new Event("input", { bubbles: true })); } catch(e) {}
    }
    function clearLabel() { if (clearBtn) clearBtn.textContent = undoText != null ? "↩ 撤销" : "清空"; }
    if (copyBtn) copyBtn.addEventListener("click", function(){ ipeZoomCopy(big, copyBtn); });
    if (clearBtn) {
        var lc = ipeZoomLastCleared;
        if (lc && zid && lc.id === zid && lc.ctx === ipeZoomCtx() && !big.value) undoText = lc.text;   // 上次清空完就关了：还能找回
        else if (lc && lc.id === zid) ipeZoomLastCleared = null;                                       // 这格后来有了内容、或者换了卡 / 预设：旧的作废
        clearLabel();
        clearBtn.addEventListener("click", function(){
            if (undoText != null) { var back = undoText; undoText = null; ipeZoomLastCleared = null; setAll(back); }
            else {
                if (!big.value) return;
                undoText = big.value;
                ipeZoomLastCleared = zid ? { id: zid, ctx: ipeZoomCtx(), text: undoText } : null;
                setAll("");
            }
            clearLabel();
        });
    }
    big.addEventListener("input", function(){
        ta.value = big.value; upd();
        if (undoText != null) { undoText = null; ipeZoomLastCleared = null; clearLabel(); }   // 清空后写了新内容：不再撤销
        try { ta.dispatchEvent(new Event("input", { bubbles: true })); } catch(e) {}
    });
    function done(){
        try { ta.dispatchEvent(new Event("change", { bubbles: true })); } catch(e) {}
        ipeZoomClose();
    }
    ov.querySelector(".ipe-zoom-close").addEventListener("click", done);
    ov.addEventListener("click", function(ev){ if (ev.target === ov) done(); });
    ov.__ipeKey = function(ev){ if (ev.key === "Escape") done(); };
    d.addEventListener("keydown", ov.__ipeKey);
    ipeOverlayHost(d).appendChild(ov);
    /* 挂 <html> 后 fixed 以屏幕为准；下面这段像素兜底仍保留，双保险。 */
    try {
        var rw2 = d.defaultView || ipeRootWindow() || window;
        var vh = Number(rw2.innerHeight) || 0, vw = Number(rw2.innerWidth) || 0;
        var rect = ov.getBoundingClientRect ? ov.getBoundingClientRect() : null;
        if (vh > 0 && (!rect || rect.height < vh * 0.6)) { ov.style.height = vh + "px"; ov.style.minHeight = vh + "px"; }
        if (vw > 0 && (!rect || rect.width < vw * 0.6)) { ov.style.width = vw + "px"; }
        var bx = ov.firstElementChild;
        if (bx) {
            var br = bx.getBoundingClientRect ? bx.getBoundingClientRect() : null;
            if (vh > 0 && (!br || br.height < vh * 0.5)) { bx.style.height = Math.max(200, vh - (small ? 0 : 24)) + "px"; bx.style.minHeight = "200px"; }
        }
    } catch(e) {}
    setTimeout(function(){ try { big.focus(); big.setSelectionRange(big.value.length, big.value.length); } catch(e) {} }, 30);
}
/* 酒馆缓存旧 style.css 的自救：探针元素拿不到新样式，就找到本插件的 <link> 带版本号重载一次 */
var ipeCssBusted = false;
function ipeEnsureFreshCss() {
    if (ipeCssBusted) return;
    try {
        var d = ipeRootDocument();
        var probe = d.createElement("i");
        probe.className = "ipe-zoom-btn";
        probe.style.cssText = "";
        (d.body || d.documentElement).appendChild(probe);
        var pos = "";
        try { pos = (d.defaultView || window).getComputedStyle(probe).position; } catch(e) {}
        if (probe.parentNode) probe.parentNode.removeChild(probe);
        if (pos === "absolute") return;                       // 新 CSS 在，不用管
        var ver = "";
        try { ver = String((typeof IPE_VERSION !== "undefined" && IPE_VERSION) || Date.now()); } catch(e) { ver = String(Date.now()); }
        var links = d.querySelectorAll('link[rel="stylesheet"]');
        for (var i = 0; i < links.length; i++) {
            var href = String(links[i].getAttribute("href") || "");
            if (/image-prompt-extractor[^"']*\/style\.css/i.test(href) || /\/ipe[^"']*\/style\.css/i.test(href)) {
                links[i].setAttribute("href", href.split("?")[0] + "?v=" + encodeURIComponent(ver));
                ipeCssBusted = true;
                try { console.log("[IPE] style.css 疑似旧缓存，已带版本号重载"); } catch(e) {}
            }
        }
    } catch(e) {}
}

function ipeInstallZoomButtons() {
    ipeEnsureFreshCss();
    ["#ipe-panel", "#ipe-drawer"].forEach(function(sel){
        var root = q(sel); if (!root) return;
        var list = root.querySelectorAll("textarea");
        for (var i = 0; i < list.length; i++) (function(ta){
            if (ta.__ipeZoom) return; ta.__ipeZoom = true;
            var doc = ta.ownerDocument;
            var wrap = doc.createElement("div"); wrap.className = "ipe-zoom-wrap";
            wrap.style.cssText = "position:relative;width:100%";
            ta.parentNode.insertBefore(wrap, ta); wrap.appendChild(ta);
            var btn = doc.createElement("button");
            btn.type = "button"; btn.className = "ipe-zoom-btn"; btn.title = "放大编辑"; btn.textContent = "⤢";
            btn.style.cssText = "position:absolute;top:4px;right:6px;z-index:2;width:22px;height:22px;line-height:20px;padding:0;margin:0;"
                + "border-radius:6px;border:1px solid rgba(128,128,128,.35);background:rgba(28,28,32,.55);color:#ccc;font-size:12px;cursor:pointer;opacity:.75";
            btn.addEventListener("click", function(ev){ ev.preventDefault(); ev.stopPropagation(); ipeZoomOpen(ta); });
            wrap.appendChild(btn);
        })(list[i]);
    });
}

function ipeSetStopButtonsState(active) {
    ["ipe-btn-stop","iped-btn-stop"].forEach(function(id){
        var el = q("#" + id);
        if (!el) return;
        el.disabled = !active;
        el.style.opacity = active ? "1" : "0.45";
        el.style.pointerEvents = active ? "auto" : "none";
    });
}

function bindAll() {
    ipeRootDocument().querySelectorAll(".ipe-section-header").forEach(function(h){
        if (h.dataset.ipeBound) return;
        h.dataset.ipeBound = "1";
        h.addEventListener("click", function(){
            var section = h.parentElement;
            var open = section.classList.contains("collapsed");
            section.classList.toggle("collapsed", !open);
            h.setAttribute("aria-expanded", String(open));
            ipeRememberFold(section.id, open);
        });
    });

    ["ipe-api-profile","iped-api-profile"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            ipeSetActiveApiProfile(el.value);
        });
    });

    ["ipe-api-profile-name","iped-api-profile-name"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetApiProfileName(el.value);
            var other=q("#"+(id==="ipe-api-profile-name"?"iped-api-profile-name":"ipe-api-profile-name"));
            if(other&&other!==el) other.value=el.value;
            ipeRefreshApiProfileEditors();
        });
        el.addEventListener("change", function(){
            ipeSetApiProfileName(el.value);
            ipeSaveNow();
            var nm = ipeGetActiveApiProfileItem().name || "";
            if (el.value !== nm) el.value = nm;
            ipeRefreshApiProfileEditors();
        });
    });

    ["ipe-api-profile-add","iped-api-profile-add"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeAddApiProfile);
    });

    ["ipe-api-profile-delete","iped-api-profile-delete"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeDeleteApiProfile);
    });

    var fields = [
        ["endpoint","ipe-api-endpoint","iped-api-endpoint"],
        ["key","ipe-api-key","iped-api-key"]
    ];
    fields.forEach(function(arr){
        var key=arr[0], id1=arr[1], id2=arr[2];
        [id1,id2].forEach(function(id){
            var el=q("#"+id); if(!el) return;
            el.addEventListener("input", function(){
                ipeSetApiProfileField(key, el.value);
                var o=q("#"+(id===id1?id2:id1));
                if(o&&o!==el) o.value=el.value;
            });
            el.addEventListener("change", function(){
                ipeSetApiProfileField(key, el.value);
                ipeSaveNow();
            });
        });
    });

    ["ipe-system-slot","iped-system-slot"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            saveCritical("activeSystemPromptPreset", el.value);
            ipeRefreshSystemPromptEditors();
            ipeSaveNow();
        });
    });

    ["ipe-system-prompt","iped-system-prompt"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetSystemPromptValue(el.value);
            var other=q("#"+(id==="ipe-system-prompt"?"iped-system-prompt":"ipe-system-prompt"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetSystemPromptValue(el.value);
            ipeSaveNow();
        });
    });

    ["ipe-template-slot","iped-template-slot","ipe-reinject-tpl","iped-reinject-tpl"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            var picked = el.value;
            try { ipeCardLockSync(); } catch(eK) {}   // 2.31.0 先核卡，再记你选的（核对可能会重画下拉）
            saveCritical("activeBaseTemplate", picked);
            ipeRefreshTemplateEditors();
        });
    });

    // 2.28.2 画风分组
    ["ipe-template-group-filter","iped-template-group-filter"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            saveCritical("imgTplGroupFilter", el.value);
            ipeRefreshTemplateEditors();
        });
    });
    ["ipe-template-group","iped-template-group"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){ ipeTplSetGroupChoice(el.value); });
    });

    ["ipe-template-name","iped-template-name"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetTemplateName(el.value);
            ipeRefreshTemplateEditors();
        });
        el.addEventListener("change", function(){
            ipeSetTemplateName(el.value);
            ipeSaveNow();
            var nm = ipeGetActiveTemplateItem().name || "";
            if (el.value !== nm) el.value = nm;   // 清空后离开：这时才把兜底名写回来
            ipeRefreshTemplateEditors();
        });
    });

    ["ipe-base-template","iped-base-template"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetTemplateValue(el.value);
            var other=q("#"+(id==="ipe-base-template"?"iped-base-template":"ipe-base-template"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetTemplateValue(el.value);
            ipeSaveNow();
        });
    });

    ["ipe-template-common","iped-template-common"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            ipeSetCommonInUse(el.value);
        });
    });

    ["ipe-common-slot","iped-common-slot"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            saveCritical("activeCommonBlock", el.value);
            ipeRefreshCommonEditors();
        });
    });

    ["ipe-common-name","iped-common-name"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetCommonName(el.value);
            ipeRefreshCommonEditors();
        });
        el.addEventListener("change", function(){
            ipeSetCommonName(el.value);
            ipeSaveNow();
            var it = ipeGetCommonBlock(ipeGetActiveCommonId());
            if (it && el.value !== it.name) el.value = it.name;
            ipeRefreshCommonEditors();
        });
    });

    ["ipe-common-text","iped-common-text"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetCommonValue(el.value);
            var other=q("#"+(id==="ipe-common-text"?"iped-common-text":"ipe-common-text"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetCommonValue(el.value);
            ipeSaveNow();
        });
    });

    ["ipe-common-add","iped-common-add"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", function(){ ipeAddCommonBlock(); });
    });

    ["ipe-common-delete","iped-common-delete"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", function(){ ipeDeleteCommonBlock(); });
    });

    ["ipe-common-use","iped-common-use"].forEach(function(id){
        var b=q("#"+id); if(!b) return;
        b.addEventListener("click", function(){ ipeSetCommonInUse(ipeGetActiveCommonId()); });
    });

    ["ipe-template-add","iped-template-add"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeAddTemplatePreset);
    });

    ["ipe-template-delete","iped-template-delete"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeDeleteTemplatePreset);
    });

    ["ipe-anchor-slot","iped-anchor-slot"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            saveCritical("activeAnchorPreset", el.value);
            ipeRefreshAnchorEditors();
        });
    });

    ["ipe-anchor-lock","iped-anchor-lock"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", function(){ ipeAnchorLockCurrent(); });
    });
    try { ipeCardOverviewBind(); } catch(eOv) {}   // 2.40.0 「这张卡」总览
    // 2.31.0 画风模板、挂账规则 锁到卡
    IPE_CARD_LOCK_KINDS.forEach(function(kind){
        ["ipe-", "iped-"].forEach(function(p){
            var lk = q("#" + p + IPE_CARD_LOCKS[kind].pre + "-lock"), un = q("#" + p + IPE_CARD_LOCKS[kind].pre + "-unlock");
            if (lk) lk.addEventListener("click", function(){ ipeCardLockCurrent(kind); });
            if (un) un.addEventListener("click", function(){ ipeCardUnlock(kind); });
        });
    });
    ["ipe-anchor-unlock","iped-anchor-unlock"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", function(){ ipeAnchorUnlock(); });
    });

    ["ipe-anchor-name","iped-anchor-name"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetAnchorName(el.value);
            ipeRefreshAnchorEditors();
        });
        el.addEventListener("change", function(){
            ipeSetAnchorName(el.value);
            ipeSaveNow();
            var nm = ipeGetActiveAnchorItem().name || "";
            if (el.value !== nm) el.value = nm;
            ipeRefreshAnchorEditors();
        });
    });

    ["ipe-char-anchors","iped-char-anchors"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetAnchorValue(el.value);
            var other=q("#"+(id==="ipe-char-anchors"?"iped-char-anchors":"ipe-char-anchors"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetAnchorValue(el.value);
            ipeSaveNow();
            try { ipeCastRefreshUI(); } catch(eC) {}
            try { ipeNpcRefreshUI(); } catch(eNp) {}
        });
    });

    ["ipe-anchor-guide-editor","iped-anchor-guide-editor"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetAnchorUsageGuide(el.value);
            var other=q("#"+(id==="ipe-anchor-guide-editor"?"iped-anchor-guide-editor":"ipe-anchor-guide-editor"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetAnchorUsageGuide(el.value);
            ipeSaveNow();
        });
    });

    ["ipe-anchor-guide-toggle","iped-anchor-guide-toggle"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeToggleAnchorGuideEditor);
    });

    ["ipe-anchor-guide-reset","iped-anchor-guide-reset"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeResetAnchorUsageGuide);
    });

    ["ipe-anchor-add","iped-anchor-add"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeAddAnchorPreset);
    });

    ["ipe-anchor-delete","iped-anchor-delete"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeDeleteAnchorPreset);
    });

    ["ipe-rule-slot","iped-rule-slot"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            var picked = el.value;
            try { ipeCardLockSync(); } catch(eK) {}   // 2.33.0 先核卡，再记你选的
            saveCritical("activeRulePreset", picked);
            ipeRefreshRuleEditors();
            /* 2.50.0 盲盒里公共块「跟着规则」：手动换规则也当场跟一次 */
            var fb = null; try { fb = ipeGachaFollowRule(); } catch(eGf) {}
            if (fb) { try { ipeCardLockRefreshUI(); } catch(eGr) {} setStatus("提取规则换成「" + (ipeGetActiveRuleItem().name || "") + "」，公共块跟着换成「" + fb.name + "」", "#6ec577"); }
        });
    });

    ["ipe-rule-common","iped-rule-common"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            ipeSetRuleCommon(el.value);
            ipeSaveNow();
            var it = ipeGetActiveRuleItem() || {}, blk = ipeGetCommonBlock(it.common), fb = null;
            try { fb = ipeGachaFollowRule(); } catch(eGf) {}
            ipeRefreshRuleCommonSelect();
            try { ipeCardLockRefreshUI(); } catch(eGr) {}
            setStatus(blk ? "提取规则「" + (it.name || "") + "」推荐公共块「" + blk.name + "」：盲盒里公共块选「跟着规则」时，用到这条规则就挂它" + (fb ? "（现在就是这条，已经换过去了）" : "")
                          : "提取规则「" + (it.name || "") + "」不推荐公共块了：用到它时公共块不动", "#6ec577");
        });
    });

    ["ipe-rule-name","iped-rule-name"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetRuleName(el.value);
            ipeRefreshRuleEditors();
        });
        el.addEventListener("change", function(){
            ipeSetRuleName(el.value);
            ipeSaveNow();
            var nm = ipeGetActiveRuleItem().name || "";
            if (el.value !== nm) el.value = nm;
            ipeRefreshRuleEditors();
        });
    });

    ["ipe-extract-rules","iped-extract-rules"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("input", function(){
            ipeSetRuleValue(el.value);
            var other=q("#"+(id==="ipe-extract-rules"?"iped-extract-rules":"ipe-extract-rules"));
            if(other&&other!==el) other.value=el.value;
        });
        el.addEventListener("change", function(){
            ipeSetRuleValue(el.value);
            ipeSaveNow();
        });
    });

    ["ipe-rule-add","iped-rule-add"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeAddRulePreset);
    });

    ["ipe-rule-delete","iped-rule-delete"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("click", ipeDeleteRulePreset);
    });

    ["ipe-model","iped-model"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            ipeSetApiProfileField("model", el.value);
            var o=q("#"+(id==="ipe-model"?"iped-model":"ipe-model"));
            if(o) o.value=el.value;
        });
    });

    ["ipe-enabled","iped-enabled"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            save("enabled", el.checked);
            var o=q("#"+(id==="ipe-enabled"?"iped-enabled":"ipe-enabled"));
            if(o) o.checked=el.checked;
            setStatus(el.checked ? "自动提取打开了：收到新楼会自动提取" : IPE_AUTO_OFF_TEXT, el.checked ? "#6ec577" : "#888");
        });
    });

    ["ipe-quick-motion","iped-quick-motion"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            save("quickEntryMotion", el.checked);
            var o=q("#"+(id==="ipe-quick-motion"?"iped-quick-motion":"ipe-quick-motion"));
            if(o) o.checked=el.checked;
            ipeRebuildQuickButton();
            setStatus(el.checked ? "浮标动效已开：波纹与阴影恢复" : "浮标动效已关：不泛波纹、不带阴影，用几天看看手机还烫不烫", "#6ec577");
        });
    });

    ["ipe-show-quick-entry","iped-show-quick-entry"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            save("showQuickEntry", el.checked);
            var o=q("#"+(id==="ipe-show-quick-entry"?"iped-show-quick-entry":"ipe-show-quick-entry"));
            if(o) o.checked=el.checked;
            if (el.checked) {
                createChatQuickButton();
            } else {
                applyQuickEntryVisibility();
                var oldEntry = q("#ipe-chat-quick-entry");
                if (oldEntry && oldEntry.parentNode) {
                    try { oldEntry.parentNode.removeChild(oldEntry); } catch(e) {}
                }
            }
        });
    });

    ["ipe-auto-inject","iped-auto-inject"].forEach(function(id){
        var el=q("#"+id); if(!el) return;
        el.addEventListener("change", function(){
            save("autoInject", el.checked);
            var o=q("#"+(id==="ipe-auto-inject"?"iped-auto-inject":"ipe-auto-inject"));
            if(o) o.checked=el.checked;
        });
    });

    ["ipe","iped"].forEach(function(p){
        var be=q("#"+p+"-btn-extract"); if(be && !be.__ipeBound){ be.__ipeBound = true; be.addEventListener("click", onExtract); }
        var br=q("#"+p+"-btn-reroll"); if(br && !br.__ipeBound){ br.__ipeBound = true; br.addEventListener("click", onReroll); }
        var bj=q("#"+p+"-btn-inject"); if(bj && !bj.__ipeBound){ bj.__ipeBound = true; bj.addEventListener("click", onInject); }
        var bri=q("#"+p+"-btn-reinject"); if(bri && !bri.__ipeBound){ bri.__ipeBound = true; bri.addEventListener("click", onReinject); }
        var ssv=q("#"+p+"-supp-save"); if(ssv && !ssv.__ipeBound){ ssv.__ipeBound = true; ssv.addEventListener("click", ipeSuppSaveCurrent); }
        var sdl=q("#"+p+"-supp-del"); if(sdl && !sdl.__ipeBound){ sdl.__ipeBound = true; sdl.addEventListener("click", ipeSuppDeleteSelected); }
        var ssl=q("#"+p+"-supp-presets"); if(ssl && !ssl.__ipeBound){ ssl.__ipeBound = true; ssl.addEventListener("change", function(){
            var list = ipeGetSuppPresets(); var i = Number(ssl.value);
            if (ssl.value === "" || !Number.isFinite(i) || !list[i]) return;
            ipeSuppFill(list[i]);
            var other = q("#" + (p === "ipe" ? "iped" : "ipe") + "-supp-presets"); if (other) other.value = ssl.value;
        }); }
        var bm=q("#"+p+"-btn-models"); if(bm && !bm.__ipeBound){ bm.__ipeBound = true; bm.addEventListener("click", fetchModels); }
        var bt=q("#"+p+"-btn-test"); if(bt && !bt.__ipeBound){ bt.__ipeBound = true; bt.addEventListener("click", testConnection); }
        var bs=q("#"+p+"-btn-stop"); if(bs && !bs.__ipeBound){ bs.__ipeBound = true; bs.addEventListener("click", ipeAbortCurrentRequest); }
        var bv=q("#"+p+"-btn-save-now"); if(bv && !bv.__ipeBound){ bv.__ipeBound = true; bv.addEventListener("click", ipeForceSaveFromEditors); }
    });

    ["ipe-diag-open", "iped-diag-open"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("click", function(){ try { ipeDiagOpen(); } catch(e) { setStatus("体检打不开：" + ((e && e.message) || e), "#d4726a"); } });
    });

    var openPanelBtn = q("#iped-open-panel");
    if (openPanelBtn) {
        openPanelBtn.addEventListener("click", function(){
            ipeToggleMiniPanel();
        });
    }

    var resetEntryBtn = q("#iped-reset-entry");
    if (resetEntryBtn) {
        resetEntryBtn.addEventListener("click", function(){
            save("quickEntryLeft", "");
            save("quickEntryTop", "");
            var old = q("#ipe-chat-quick-entry");
            if (old && old.parentNode) {
                try { old.parentNode.removeChild(old); } catch(e) {}
            }
            createChatQuickButton();
            setStatus("已重置快捷入口位置", "#6ec577");
        });
    }

    var themeToggleBtn = q("#ipe-theme-toggle");
    if (themeToggleBtn && !themeToggleBtn.__ipeThemeBound) {
        themeToggleBtn.__ipeThemeBound = true;
        themeToggleBtn.addEventListener("click", function(){
            ipeThemeCycle();
            ipeSaveNow();
            ipeApplyTheme();
        });
    }

    var closePanelBtn = q("#ipe-panel-close");
    if (closePanelBtn) {
        closePanelBtn.addEventListener("click", function(){
            var p = q("#ipe-panel");
            if (p) {
                p.setAttribute("data-ipe-open", "0");
                p.classList.remove("visible");
                p.style.setProperty("display", "none", "important");
            }
        });
    }

    try {
        var c = ctx();
        if (c.eventSource && c.event_types && c.event_types.MESSAGE_RECEIVED) {
            c.eventSource.on(c.event_types.MESSAGE_RECEIVED, onMsgReceived);
            console.log("[IPE] 已绑定消息事件");
        }
    } catch(e) { console.log("[IPE] 消息事件绑定跳过"); }


    try {
        var d = ipeRootDocument ? ipeRootDocument() : document;
        if (typeof MutationObserver !== "undefined" && d.body && !window.__ipeQuickButtonObserver) {
            /* 2.19.5：以前盯整棵 body 子树，流式输出每一帧都回调一次。浮标直接挂在 body 下，
               只看 body 的直接子节点就能发现它被摘掉；再加 1 秒合并，一秒最多查一次。 */
            window.__ipeQuickButtonObserver = new MutationObserver(function(){
                if (window.__ipeQuickButtonTimer) return;
                window.__ipeQuickButtonTimer = setTimeout(function(){
                    window.__ipeQuickButtonTimer = null;
                    try { if (cfg().showQuickEntry && !q("#ipe-chat-quick-entry")) createChatQuickButton(); } catch(e) {}
                }, 1000);
            });
            window.__ipeQuickButtonObserver.observe(d.body, { childList: true });
        }
    } catch(e) {}

    /* ---------- 🐚 挂账：Tab 与账本绑定 ---------- */
    try {
        ipeRootDocument().querySelectorAll("[data-ipe-tabbtn]").forEach(function(b){
            b.addEventListener("click", function(ev){
                try { ev.preventDefault(); ev.stopPropagation(); } catch(e){}
                ipeSetActiveTab(b.getAttribute("data-ipe-tabbtn"));
            });
        });
    } catch(e) {}

    [["ipe-ledger-save","panel"],["iped-ledger-save","drawer"]].forEach(function(pair){
        var el = q("#" + pair[0]); if (!el) return;
        el.addEventListener("click", function(){ ipeLedgerSaveFromEditor(pair[1]); });
    });

    ["ipe-ledger-reload","iped-ledger-reload"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            ipeLedgerRefreshEditors();
            ipeLedgerStatus("已从存档重新读取", "#6ec577");
        });
    });

    // 浮窗改了同步到抽屉，反之亦然（不落盘，落盘只在「保存账本」）
    [["ipe-ledger-text","iped-ledger-text"],["iped-ledger-text","ipe-ledger-text"]].forEach(function(pair){
        var el = q("#" + pair[0]); if (!el) return;
        el.addEventListener("input", function(){
            var other = q("#" + pair[1]);
            if (other && other.value !== el.value) other.value = el.value;
            ipeLedgerStatus("有未保存的改动", "#c9a227");
        });
    });

    /* ---------- v2 新增控件绑定 ---------- */
    // 强制采用（缩水拦截后）
    [["ipe-pack-export","ipe-pack-export-cur","ipe-pack-import","ipe-pack-file"],
     ["iped-pack-export","iped-pack-export-cur","iped-pack-import","iped-pack-file"]].forEach(function(ids){
        var bA = q("#" + ids[0]), bC = q("#" + ids[1]), bI = q("#" + ids[2]), fi = q("#" + ids[3]);
        if (bA && !bA.dataset.ipeBound) { bA.dataset.ipeBound = "1"; bA.addEventListener("click", function(){ ipeImgPackExport("all"); }); }
        if (bC && !bC.dataset.ipeBound) { bC.dataset.ipeBound = "1"; bC.addEventListener("click", function(){ ipeImgPackExport("current"); }); }
        var bAn = q("#" + ids[0].replace("pack-export", "pack-export-anchors"));
        if (bAn && !bAn.dataset.ipeBound) { bAn.dataset.ipeBound = "1"; bAn.addEventListener("click", function(){ ipeImgPackExport("anchors"); }); }
        if (bI && fi && !bI.dataset.ipeBound) { bI.dataset.ipeBound = "1"; bI.addEventListener("click", function(){ try { fi.value = ""; fi.click(); } catch(e){} }); }
        if (fi && !fi.dataset.ipeBound) {
            fi.dataset.ipeBound = "1";
            fi.addEventListener("change", function(){
                var f = fi.files && fi.files[0]; if (!f) return;
                var r = new FileReader();
                r.onload  = function(){ ipeImgPackImportText(r.result); };
                r.onerror = function(){ ipeToast("读文件失败", false); };
                r.readAsText(f);
            });
        }
    });
    // 2.41.0 包的复制粘贴分享：面板、抽屉各两处
    [["pack", "img"], ["lrule", "ledger"]].forEach(function(pr){
        ["ipe", "iped"].forEach(function(pre){
            var bCp = q("#" + pre + "-" + pr[0] + "-copy"), bPs = q("#" + pre + "-" + pr[0] + "-paste");
            if (bCp && !bCp.dataset.ipeBound) { bCp.dataset.ipeBound = "1"; bCp.addEventListener("click", function(){ ipePackCopy(pr[1], bCp); }); }
            if (bPs && !bPs.dataset.ipeBound) { bPs.dataset.ipeBound = "1"; bPs.addEventListener("click", function(){ ipePackPasteOpen(); }); }
        });
    });
    // 2.28.1 挂账规则包
    [["ipe-lrule-export","ipe-lrule-export-cur","ipe-lrule-import","ipe-lrule-file"],
     ["iped-lrule-export","iped-lrule-export-cur","iped-lrule-import","iped-lrule-file"]].forEach(function(ids){
        var bA = q("#" + ids[0]), bC = q("#" + ids[1]), bI = q("#" + ids[2]), fi = q("#" + ids[3]);
        if (bA && !bA.dataset.ipeBound) { bA.dataset.ipeBound = "1"; bA.addEventListener("click", function(){ ipeLedgerPackExport("all"); }); }
        if (bC && !bC.dataset.ipeBound) { bC.dataset.ipeBound = "1"; bC.addEventListener("click", function(){ ipeLedgerPackExport("current"); }); }
        if (bI && fi && !bI.dataset.ipeBound) { bI.dataset.ipeBound = "1"; bI.addEventListener("click", function(){ try { fi.value = ""; fi.click(); } catch(e){} }); }
        if (fi && !fi.dataset.ipeBound) {
            fi.dataset.ipeBound = "1";
            fi.addEventListener("change", function(){
                var f = fi.files && fi.files[0]; if (!f) return;
                var r = new FileReader();
                r.onload  = function(){ ipeLedgerPackImportText(r.result); };
                r.onerror = function(){ ipeToast("读文件失败", false); };
                r.readAsText(f);
            });
        }
    });
    [["ipe-ledger-export","ipe-ledger-import","ipe-ledger-file"],
     ["iped-ledger-export","iped-ledger-import","iped-ledger-file"]].forEach(function(ids){
        var bE = q("#" + ids[0]), bI = q("#" + ids[1]), fi = q("#" + ids[2]);
        if (bE && !bE.dataset.ipeBound) {
            bE.dataset.ipeBound = "1";
            bE.addEventListener("click", function(){ ipeLedgerExport(); });
        }
        if (bI && fi && !bI.dataset.ipeBound) {
            bI.dataset.ipeBound = "1";
            bI.addEventListener("click", function(){ try { fi.value = ""; fi.click(); } catch(e){} });
        }
        if (fi && !fi.dataset.ipeBound) {
            fi.dataset.ipeBound = "1";
            fi.addEventListener("change", function(){
                var f = fi.files && fi.files[0];
                if (!f) return;
                var r = new FileReader();
                r.onload  = function(){ ipeLedgerImportText(r.result); };
                r.onerror = function(){ ipeLedgerStatus("读文件失败", "#d4726a"); };
                r.readAsText(f);
            });
        }
    });
    ["ipe-ledger-ep-close","iped-ledger-ep-close"].forEach(function(id){
        var b = q("#" + id);
        if (b && !b.dataset.ipeBound) {
            b.dataset.ipeBound = "1";
            b.addEventListener("click", function(){
                var box = q("#" + (id.charAt(0) === "i" && id.indexOf("iped") === 0 ? "iped" : "ipe") + "-ledger-ep-box");
                if (box) box.style.display = "none";
            });
        }
    });
    try { ipeLedgerModeBind(); } catch(eMB) {}
    ["ipe-notice-demo","iped-notice-demo"].forEach(function(id){
        var b = q("#" + id);
        if (b && !b.dataset.ipeBound) { b.dataset.ipeBound = "1"; b.addEventListener("click", function(){ ipeNoticeDemo(); }); }
    });
    ["ipe-ledger-ep","iped-ledger-ep"].forEach(function(id){
        var b = q("#" + id);
        if (b && !b.dataset.ipeBound) {
            b.dataset.ipeBound = "1";
            b.addEventListener("click", function(){ ipeLedgerInspectEP(); });
        }
    });
    ["ipe-ledger-stop-btn","iped-ledger-stop-btn"].forEach(function(id){
        var b = q("#" + id);
        if (b && !b.dataset.ipeBound) {
            b.dataset.ipeBound = "1";
            b.addEventListener("click", function(){ ipeLedgerStop(); });
        }
    });
    ["ipe-ledger-force-btn","iped-ledger-force-btn"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            if (ipeLedgerPending == null) { ipeLedgerStatus("没有待确认的结果", "#c9a227"); return; }
            var driftP = ipeLedgerPendingInput ? ipeLedgerInputDrift(ipeLedgerPendingInput) : "";
            if (driftP) {   // 2.27.1 拦下以后那楼删了 / 换了：强制采用就是把不存在的剧情记进账本
                ipeLedgerPending = null; ipeLedgerPendingInput = null; ipeLedgerShowForce(false);
                ipeLedgerStatus("被拦下的那份是按第 " + ipeLedgerPreviewFloor + " 楼原来的正文记的，那楼" + IPE_LEDGER_DRIFT_WORD[driftP] + "，这份作废没采用；要按现在的正文重记请点「重新挂账」", "#c9a227");
                return;
            }
            ipeLedgerCommit(ipeLedgerPending, ipeLedgerPreviewFloor || 0);
            var pin = ipeLedgerPendingInput;
            if (pin) ipeLedgerSrcMark(pin);
            ipeLedgerModeAfterRun(ipeLedgerPendingMode);
            ipeLedgerPending = null;
            ipeLedgerShowForce(false);
            ipeLedgerSync();
            ipeLedgerStatus("已强制采用 \u2713 旧版仍在历史里，可随时回滚" + (pin && pin.edited ? "｜拦下以后这楼改过，账是按改前的正文记的" : ""), "#6ec577");
        });
    });

    // 版本回滚 / 预览
    ["ipe-ledger-rollback","iped-ledger-rollback"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            var sel = q("#" + (id.indexOf("iped") === 0 ? "iped-ledger-vers" : "ipe-ledger-vers"));
            var i = sel ? Number(sel.value) : NaN;
            if (!Number.isFinite(i)) { ipeLedgerStatus("先选一个历史版本", "#c9a227"); return; }
            if (ipeLedgerRollback(i)) {
                ipeLedgerSync();
                var stR = ipeLedgerRead(), nA = ipeLedgerLastAbandoned;
                ipeLedgerStatus("已换回第 " + stR.lastFloor + " 楼那版 \u2713 "
                    + (nA > 0 ? "比它新的 " + nA + " 份标「换回前」留在后悔药里：不再喂给副 AI，重 roll 也不会退回它们；后悔了再换回去就行"
                              : "原来那份已存进历史"), "#6ec577");
            }
            else ipeLedgerStatus("回滚失败：找不到该版本", "#d4726a");
        });
    });
    ["ipe-ledger-view","iped-ledger-view"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            var sel = q("#" + (id.indexOf("iped") === 0 ? "iped-ledger-vers" : "ipe-ledger-vers"));
            var i = sel ? Number(sel.value) : NaN;
            var st = ipeLedgerRead();
            var v = Number.isFinite(i) ? st.versions[i] : null;
            if (!v) { ipeLedgerStatus("先选一个历史版本", "#c9a227"); return; }
            ["ipe-ledger-age","iped-ledger-age"].forEach(function(pid){
                var pe = q("#" + pid); if (pe) pe.textContent = "【第 " + v.floor + " 楼时版本 · 仅预览，未回滚】\n" + v.text;
            });
            ipeLedgerStatus("预览中；要真正切过去请点「回滚到此版」", "#c9a227");
        });
    });

    // 三层视野配置
    ["ipe-ledger-rep-floors","iped-ledger-rep-floors"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            var n = parseInt(String(el.value).replace(/[^0-9]/g, ""), 10);
            if (!Number.isFinite(n) || n < 0) n = 0;
            if (n > 2000) n = 2000;
            save("ledgerReportFloors", n);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(n === 0 ? "摘要层已关闭" : "摘要层追溯 " + n + " 楼", "#6ec577");
        });
    });
    [["ipe-ledger-rep-open","ledgerReportOpen"],["iped-ledger-rep-open","ledgerReportOpen"],
     ["ipe-ledger-rep-close","ledgerReportClose"],["iped-ledger-rep-close","ledgerReportClose"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("change", function(){
            save(pr[1], String(el.value || ""));
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus("摘要定界符已更新", "#6ec577");
        });
    });
    [["ipe-ledger-tag-open","ledgerTagOpen"],["iped-ledger-tag-open","ledgerTagOpen"],
     ["ipe-ledger-tag-close","ledgerTagClose"],["iped-ledger-tag-close","ledgerTagClose"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("change", function(){
            var v = String(el.value || "").trim();
            if (!v) { ipeLedgerStatus("标签不能留空，已还原", "#c9a227"); ipeLedgerRefreshBotEditors(); return; }
            save(pr[1], v);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus("账本标签已改为 " + ipeLedgerTagOpen() + " … " + ipeLedgerTagClose(), "#6ec577");
        });
    });
    ["ipe-ledger-nochange","iped-ledger-nochange"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerAllowNoChange", !!el.checked);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(el.checked ? "已允许副 AI 回「没变化」" : "已要求每轮都重写完整账本", "#6ec577");
        });
    });
    ["ipe-ledger-stream","iped-ledger-stream"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerStream", !!el.checked);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(el.checked ? "挂账改为流式接收" : "挂账改为整包等待（思考模型容易被中转掐断）", el.checked ? "#6ec577" : "#c9a227");
        });
    });
    ["ipe-ledger-idle","iped-ledger-idle"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            var n = Math.max(0, Math.floor(Number(el.value) || 0));
            save("ledgerIdleTimeout", n);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(n > 0 ? "空闲超时 " + n + " 秒（连续这么久没字节才判死）" : "已关闭空闲超时——挂死只能手点 ⏹ 中断", n > 0 ? "#6ec577" : "#c9a227");
        });
    });
    ["ipe-ledger-effort","iped-ledger-effort"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerReasoningEffort", String(el.value || ""));
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(ipeEffortStatusText(el.value), "#6ec577");
        });
    });
    ["ipe-ledger-maxtok","iped-ledger-maxtok"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            var n = Math.max(0, Math.floor(Number(el.value) || 0));
            save("ledgerMaxTokens", n);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(n > 0 ? "输出上限 " + n + " token（思考模型发 max_completion_tokens）" : "不发输出上限，用中转/模型默认", "#6ec577");
        });
    });
    ["ipe-ledger-tag-reset","iped-ledger-tag-reset"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            save("ledgerTagOpen", IPE_LEDGER_TAG_DEFAULT_OPEN);
            save("ledgerTagClose", IPE_LEDGER_TAG_DEFAULT_CLOSE);
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus("已恢复成 " + IPE_LEDGER_TAG_DEFAULT_OPEN, "#6ec577");
        });
    });
    ["ipe-ledger-vn","iped-ledger-vn"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerVersionsN", Number(el.value) || 3);
            ipeLedgerRefreshBotEditors();
            var vn = Number(el.value) || 3;
            ipeLedgerStatus("账本历史带 " + vn + " 版" + (vn > 1 ? "（隔一楼多带一版旧账，好吃缓存）" : "（只带现任）"), "#6ec577");
        });
    });

    // 楼内展示开关
    ["ipe-ledger-inline","iped-ledger-inline"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerInlineShow", !!el.checked);
            ipeLedgerRenderInline();
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(el.checked ? "楼内展示已开（只进画面）" : "楼内展示已关", "#6ec577");
        });
    });

    /* ---------- 副 AI 区绑定 ---------- */
    ["ipe-ledger-api","iped-ledger-api"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerApiProfile", el.value || "");
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(el.value ? "挂账 API 已切换" : "挂账 API 已清空", "#6ec577");
        });
    });

    ["ipe-ledger-run","iped-ledger-run"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){ ipeLedgerRunManual(); });
    });
    // 旧酒馆兜底钮：没有 MESSAGE_SWIPED 事件才现身；狠版判定，连当前楼的账一起碎
    try {
        var hasSwipeEv = false;
        try { var cEv = ctx(); hasSwipeEv = !!(cEv.eventSource && cEv.event_types && cEv.event_types.MESSAGE_SWIPED); } catch(eHs) {}
        if (!hasSwipeEv) {
            ["ipe-ledger-reconcile-box","iped-ledger-reconcile-box"].forEach(function(id){
                var el = q("#" + id); if (el) el.style.display = "";
            });
        }
        ["ipe-ledger-reconcile","iped-ledger-reconcile"].forEach(function(id){
            var el = q("#" + id); if (!el) return;
            el.addEventListener("click", function(){
                var changed = ipeLedgerReconcile(Math.max(0, ipeFloorNo() - 1));   // limit=尾楼-1：尾楼的账必碎
                ipeLedgerSync();
                if (!changed) ipeLedgerStatus("对过了，账和楼是齐的 \u2713", "#6ec577");
            });
        });
    } catch(eRb) {}
    // 预览三件套：采用 / 重 roll / 收起
    [["ipe-ledger-adopt","panel"],["iped-ledger-adopt","drawer"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("click", function(){ ipeLedgerAdoptPreview(pr[1]); });
    });
    ["ipe-ledger-reroll","iped-ledger-reroll"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){ if (ipeLedgerPreviewKind === "compress") ipeLedgerCompress(); else ipeLedgerRunManual(); });
    });
    ["ipe-ledger-preview-close","iped-ledger-preview-close"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){ ipeLedgerPreviewKind = ""; ipeLedgerHidePreview(); ipeLedgerStatus("已收起，账本没动", "#888"); });
    });
    ["ipe","iped"].forEach(function(p) {
        var keep = q("#" + p + "-shot-save"), list = q("#" + p + "-shot-list");
        if (keep) keep.addEventListener("click",ipeSaveShot);
        if (list) list.addEventListener("click",ipeRecipePanel);
        var b = q("#" + p + "-ledger-diff");
        if (b) b.addEventListener("click",function(){ ipeShowChanges(p); });
    });
    ["ipe-ledger-compress","iped-ledger-compress"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("click", function(){ ipeLedgerCompress(); });
    });
    ["ipe-ledger-compress-prompt","iped-ledger-compress-prompt"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.value = String(cfg().ledgerCompressPrompt || "");
        el.addEventListener("input", function(){
            var v = el.value;
            save("ledgerCompressPrompt", v.trim() === IPE_LEDGER_COMPRESS_DEFAULT.trim() ? "" : v);
            var other = q("#" + (id === "ipe-ledger-compress-prompt" ? "iped-ledger-compress-prompt" : "ipe-ledger-compress-prompt"));
            if (other && other !== el && other !== document.activeElement) other.value = v;
        });
    });
    ["ipe-ledger-compress-reset","iped-ledger-compress-reset"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("click", function(){
            save("ledgerCompressPrompt", "");
            ["ipe-ledger-compress-prompt","iped-ledger-compress-prompt"].forEach(function(tid){ var t = q("#" + tid); if (t) t.value = ""; });
            ipeLedgerStatus("压缩指令已还原为内置默认", "#6ec577");
        });
    });
    ["ipe-ledger-compress-warn","iped-ledger-compress-warn"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.value = String(ipeLedgerCompressWarnChars());
        el.addEventListener("change", function(){ var v = Number(el.value); if (!(v >= 0)) v = 3000; save("ledgerCompressWarnChars", v); el.value = String(v); ipeLedgerRefreshEditors(); });
    });

    ["ipe-ledger-test","iped-ledger-test"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", async function(){
            var it = ipeLedgerApiItem();
            if (!it || !it.endpoint) { ipeLedgerStatus("先选一套 API 预设", "#d4726a"); return; }
            ipeLedgerStatus("正在测试…", "#6ec577");
            try {
                var tb = { model: it.model, messages: [{ role: "user", content: "ping" }], stream: false };
                if (ipeNativeOn(it.endpoint)) tb.max_tokens = 64;
                var res = await ipeApiChatFetch(it.endpoint, it.key, tb, { fetcher: function(url, init){ return ipeFetchWithTimeout(url, init, 30000); } });
                var raw = await res.text();
                if (!res.ok) { ipeLedgerStatus("连接失败 " + res.status + "：" + ipeApiErrBody(res.status, raw, 100), "#d4726a"); return; }
                ipeLedgerStatus("连接正常 \u2713 模型 " + (it.model || "?") + (ipeNativeOn(it.endpoint) ? "（官方原生接口）" : ""), "#6ec577");
            } catch(e) { ipeLedgerStatus("连接失败：" + (e && e.message ? e.message : e) + (ipeIsNetworkError(e) ? IPE_NET_ERR_SHORT : ""), "#d4726a"); }
        });
    });

    ["ipe-ledger-auto-greeting","iped-ledger-auto-greeting"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.checked = cfg().ledgerAutoGreeting !== false;
        el.addEventListener("change", function(){
            save("ledgerAutoGreeting", !!el.checked);
            var o = q("#" + (id === "ipe-ledger-auto-greeting" ? "iped-ledger-auto-greeting" : "ipe-ledger-auto-greeting")); if (o) o.checked = el.checked;
            ipeLedgerStatus(el.checked ? "开场白也自动挂账：开新聊天时开场白照常自动挂" : "开场白不自动挂账了：开新聊天时开场白不挂，要挂点「重新挂账」", "#6ec577");
        });
    });
    ["ipe-ledger-auto","iped-ledger-auto"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("change", function(){
            save("ledgerAutoRun", !!el.checked);
            save("ledgerAutoOffReason", "");          // 人亲手动过开关，之前"插件自己关的"提示就该撤
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(el.checked ? "自动挂账已开（每来一楼跑一次）" : "自动挂账已关", "#6ec577");
        });
    });

    // 两套预设：值 / 名称 / 新增 / 删除
    [["ipe-ledger-prompt", LP], ["iped-ledger-prompt", LP],
     ["ipe-ledger-prompt-n", LPN], ["iped-ledger-prompt-n", LPN],
     ["ipe-ledger-note", LN],   ["iped-ledger-note", LN]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("input", function(){
            ipePresetSetValue.apply(null, pr[1].concat([el.value]));
            var other = q("#" + (pr[0].charAt(0) === "i" && pr[0].indexOf("iped") === 0
                ? pr[0].replace("iped-", "ipe-") : pr[0].replace("ipe-", "iped-")));
            if (other && other !== el) other.value = el.value;
        });
    });
    [["ipe-ledger-prompt-name", LP], ["iped-ledger-prompt-name", LP],
     ["ipe-ledger-prompt-n-name", LPN], ["iped-ledger-prompt-n-name", LPN],
     ["ipe-ledger-note-name", LN],   ["iped-ledger-note-name", LN]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("input", function(){
            ipePresetSetName.apply(null, pr[1].concat([el.value]));
            ipeLedgerRefreshBotEditors();
        });
    });
    [["ipe-ledger-prompt-slot", LP], ["iped-ledger-prompt-slot", LP],
     ["ipe-ledger-prompt-n-slot", LPN], ["iped-ledger-prompt-n-slot", LPN],
     ["ipe-ledger-note-slot", LN],   ["iped-ledger-note-slot", LN]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("change", function(){
            if (pr[1] === LN) {                                   // 2.29.4 本卡要点：记到这张卡上
                ipeLedgerNoteBind(el.value);
                if (!el.value) { ipeLedgerRefreshBotEditors(); ipeLedgerStatus("这张卡不发本卡要点了", "#6ec577"); return; }
            }
            var picked = el.value;
            if (pr[1] === LP) { try { ipeCardLockSync(); } catch(eK) {} }   // 2.31.0 先核卡，再记你选的
            save(pr[1][1], picked);
            ipeLedgerRefreshBotEditors();
            if (pr[1] === LN) ipeLedgerStatus("「" + (ipeAnchorCardLabel() || "这张卡") + "」的本卡要点：" + (ipePresetItem.apply(null, LN).name || ""), "#6ec577");
        });
    });
    [["ipe-ledger-prompt-add", LP, "lp"], ["iped-ledger-prompt-add", LP, "lp"],
     ["ipe-ledger-prompt-n-add", LPN, "lpn"], ["iped-ledger-prompt-n-add", LPN, "lpn"],
     ["ipe-ledger-note-add", LN, "ln"],   ["iped-ledger-note-add", LN, "ln"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("click", function(){
            ipePresetAdd.apply(null, pr[1].concat([pr[2]]));
            if (pr[1] === LN) ipeLedgerNoteBind(cfg()[LN[1]]);      // 2.29.4 新建的那套归这张卡
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus("已新增预设", "#6ec577");
        });
    });
    [["ipe-ledger-prompt-del", LP], ["iped-ledger-prompt-del", LP],
     ["ipe-ledger-prompt-n-del", LPN], ["iped-ledger-prompt-n-del", LPN],
     ["ipe-ledger-note-del", LN],   ["iped-ledger-note-del", LN]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("click", function(){
            var gone = pr[1] === LN ? ipePresetItem.apply(null, LN).id : "";
            var ok = ipePresetDelete.apply(null, pr[1]);
            if (ok && gone) {                                     // 2.29.4 删掉的那套：记着它的卡都解绑，别悄悄换成别的
                var bm = ipeLedgerNoteBindings(), changed = false;
                Object.keys(bm).forEach(function(c){ if (bm[c] === gone) { delete bm[c]; changed = true; } });
                if (changed) saveCritical("ledgerNoteCardJson", JSON.stringify(bm));
            }
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus(ok ? "已删除" : "至少要留一个预设", ok ? "#6ec577" : "#c9a227");
        });
    });
    ["ipe-ledger-prompt-reset","iped-ledger-prompt-reset"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.addEventListener("click", function(){
            ipePresetSetValue.apply(null, LP.concat([IPE_LEDGER_PROMPT_DEFAULT]));
            ipeLedgerRefreshBotEditors();
            ipeLedgerStatus("已恢复默认挂账规则（v2 失格化版）", "#6ec577");
        });
    });

    // 补充指令两边同步（不落盘，一次性）
    [["ipe-ledger-extra","iped-ledger-extra"],["iped-ledger-extra","ipe-ledger-extra"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("input", function(){
            var other = q("#" + pr[1]);
            if (other && other.value !== el.value) other.value = el.value;
        });
    });

    // User 指令：两边同步（落盘走「保存账本」）
    [["ipe-ledger-order","iped-ledger-order"],["iped-ledger-order","ipe-ledger-order"]].forEach(function(pr){
        var el = q("#" + pr[0]); if (!el) return;
        el.addEventListener("input", function(){
            var other = q("#" + pr[1]);
            if (other && other.value !== el.value) other.value = el.value;
            ipeLedgerStatus("User 指令有未保存的改动", "#c9a227");
        });
    });

    // 深度下拉：0-10 填充 + 切换即生效
    ["ipe-ledger-ep-depth","iped-ledger-ep-depth"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        if (!el.options || !el.options.length) {
            var html = "";
            for (var i = 0; i <= 10; i++) html += '<option value="'+i+'">'+i+(i===2?"（默认）":"")+'</option>';
            el.innerHTML = html;
        }
        el.value = String(ipeLedgerEpDepth());
        el.addEventListener("change", function(){
            save("ledgerEpDepth", Number(el.value) || 0);
            ipeLedgerSync();
            ipeLedgerStatus("注入深度已改为 " + ipeLedgerEpDepth(), "#6ec577");
        });
    });

    // 2.28.5 重 roll 那一发不带「本轮必须」
    ["ipe-ledger-reroll-trim","iped-ledger-reroll-trim"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.checked = cfg().ledgerRerollTrim === true;
        el.addEventListener("change", function(){
            save("ledgerRerollTrim", !!el.checked);
            ipeLedgerRefreshEpPreview();
            ipeLedgerStatus(el.checked ? "重 roll 那一发，贴给主 AI 的账本不带「" + ipeLedgerRerollKw() + "」那一段（换成本轮无提示 / 无硬性约束），roll 完恢复"
                                       : "重 roll 时照常整份贴账本", "#6ec577");
        });
    });
    ["ipe-ledger-reroll-kw","iped-ledger-reroll-kw"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.value = String(cfg().ledgerRerollTrimKw || "");
        el.addEventListener("change", function(){
            save("ledgerRerollTrimKw", String(el.value || "").trim());
            ipeLedgerRefreshEpPreview();
            ipeLedgerStatus("重 roll 时去掉标题里含「" + ipeLedgerRerollKw() + "」的那一段" + (String(el.value || "").trim() ? "" : "（留空 = 内置这两个）"), "#6ec577");
        });
    });
    ["ipe-ledger-ep-enabled","iped-ledger-ep-enabled"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        el.checked = cfg().ledgerEpEnabled !== false;
        el.addEventListener("change", function(){
            save("ledgerEpEnabled", !!el.checked);
            ipeLedgerSync();
            ipeLedgerStatus(el.checked ? "贴耳已开启" : "贴耳已关闭（注入内容已清空）", "#6ec577");
        });
    });
    // 2.18.0 等挂账 / 重试 / 继承
    ["ipe-ledger-wait","iped-ledger-wait"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.checked = cfg().ledgerWaitBeforeSend !== false;
        el.addEventListener("change", function(){ save("ledgerWaitBeforeSend", !!el.checked); ipeLedgerStatus(el.checked ? "发消息前会等挂账跑完" : "不等了，账没挂完也照发（贴耳可能落后一楼）", "#6ec577"); });
    });
    ["ipe-ledger-wait-sec","iped-ledger-wait-sec"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.value = String(Number(cfg().ledgerWaitMaxSec) > 0 ? Number(cfg().ledgerWaitMaxSec) : 60);
        el.addEventListener("change", function(){ var v = Number(el.value); if (!(v > 0)) v = 60; save("ledgerWaitMaxSec", v); el.value = String(v); });
    });
    ["ipe-ledger-retry","iped-ledger-retry"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.checked = cfg().ledgerRetryOnce !== false;
        el.addEventListener("change", function(){ save("ledgerRetryOnce", !!el.checked); });
    });
    [["ipe-ledger-inherit","ipe-ledger-inherit-sel"],["iped-ledger-inherit","iped-ledger-inherit-sel"]].forEach(function(pr){
        var b = q("#" + pr[0]); if (!b || b.__ipeBound) return; b.__ipeBound = true;
        b.addEventListener("click", function(){ ipeLedgerInheritClick(pr[1]); });
        var s = q("#" + pr[1]); if (s) s.addEventListener("focus", function(){ ipeLedgerRefreshInherit(true); });
    });
    try { ipeLedgerRefreshInherit(); } catch(eI) {}

    // 换聊天 → 账本跟着换 + 重贴耳
    try {
        var cc = ctx();
        if (cc.eventSource && cc.event_types && cc.event_types.CHAT_CHANGED) {
            cc.eventSource.on(cc.event_types.CHAT_CHANGED, function(){
                try { ipeImgChatGuard(); } catch(eG) {}   // 2.29.10 生图记着的楼号、预览框、排着的自动提取换聊天作废
                ipeLedgerInlineRemeasure();   // 2.26.3 🐚 住哪重新量：不少卡自带美化样式，楼里怎么排跟着聊天变
                ipeLedgerChatEpoch++;
                if (ipeLedgerPreviewKind === "compress" && ipeLedgerCompressBase && ipeLedgerCompressBase.chat !== ipeChatKey()) {
                    ipeLedgerHidePreview(); ipeLedgerCompressBase = null; ipeLedgerPreviewKind = "";
                }
                ipeLedgerLastAutoInput = null;
                ipeLedgerMirrorDirty = true;   // 换了聊天，「继承」列表里该把上一个聊天算进来
                setTimeout(function(){
                    ipeLedgerSync();
                    ipeLedgerStatus("已切换到本聊天的账本", "#6ec577");
                    try { ipeLedgerModeRefresh(); } catch(eS) {}   // 卡槽显示换成这张卡的
                    try { ipeLedgerNoteCardSync(); } catch(eN) {}  // 2.29.4 本卡要点换成这张卡记的那套
                    try { ipeImgRefreshLayerUI(); } catch(eL) {}   // 四个层框换成本聊天的
                    var ab = null;
                    try {                                            // 锁了锚点的卡：下拉切到锁定的那套
                        ab = ipeAnchorLockApply();
                        if (ab) setStatus("🔒 这张卡锁定的锚点：「" + ab + "」", "#6ec577");
                    } catch(eA) {}
                    try { ipeCardLockSync(true, ab ? "锚点：「" + ab + "」" : ""); } catch(eK) {}
                    try { ipeCardOverviewRefresh(); } catch(eOv) {}   // 2.40.0 总览换成这张卡的
                    try { ipeImgUndoRefreshUI(); } catch(eUd) {}      // 2.42.0 后悔药那一排换成这个聊天的    // 2.31.0 锁了画风 / 提取规则 / 挂账规则的卡：切到锁的那套
                    try { ipeInstallMesButtonsObserver(); ipeInstallMesButtons(); } catch(eM) {}   // 楼层 🎨 按钮换成本聊天的
                }, 200);
            });
            console.log("[IPE] 已绑定换聊天事件");
        }
    } catch(e) { console.log("[IPE] 换聊天事件绑定跳过"); }

    // 删楼/重roll → 账跟楼走：楼没了账当场碎，自动回退到幸存的最新楼（新酒馆事件直连）
    try {
        var cd = ctx();
        if (cd.eventSource && cd.event_types) {
            if (cd.event_types.MESSAGE_DELETED) {
                cd.eventSource.on(cd.event_types.MESSAGE_DELETED, function(){
                    // 400ms 等 chat 数组换完再数楼——时序缓冲照抄小红霞踩过的坑
                    setTimeout(function(){ ipeLedgerAfterFloorsGone("event"); }, 400);
                    setTimeout(function(){ try { ipeImgUndoRefreshUI(); } catch(eU) {} }, 450);   // 2.42.0 楼没了 / 换了：后悔药那一排跟着认
                });
            }
            if (cd.event_types.MESSAGE_EDITED) {
                cd.eventSource.on(cd.event_types.MESSAGE_EDITED, function(mesId){
                    var i = Number(mesId);
                    if (!Number.isFinite(i) || i < 0) return;
                    try { ipeLedgerMarkEdited(i); } catch(eM) {}   // 2.27.4 路上那份挂账回来时据此认「改过」
                    setTimeout(function(){ try { ipeLedgerOnEdited(i); } catch(eE) {} try { ipeImgUndoRefreshUI(); } catch(eU) {} }, 300);
                });
            }
            if (cd.event_types.MESSAGE_SWIPED) {
                cd.eventSource.on(cd.event_types.MESSAGE_SWIPED, function(mesId){
                    // 重roll第 i 楼（0-based）→ 那楼换了灵魂，它的账（floor=i+1）连同更高楼一起碎 → limit=i
                    var i = Number(mesId);
                    var limit = (Number.isFinite(i) && i >= 0) ? i : Math.max(0, ipeFloorNo() - 1);
                    setTimeout(function(){
                        try { ipeLedgerReconcile(limit); ipeLedgerSync(); } catch(eS) {}
                        // 2.27.1 滑到已有的那条（没重新生成）：撕掉的是刚才那条的账，这条的账得补上，不然这楼的事账本里一直缺着。
                        // 重新生成的新 swipe 不在这里挂，等收到新楼照常挂
                        try { if (Number.isFinite(i) && i >= 0) ipeLedgerRerunLatest(i); } catch(eR) {}
                        try { ipeImgUndoRefreshUI(); } catch(eU) {}
                    }, 400);
                });
            }
            console.log("[IPE] 挂账楼层对账已绑定", {
                del:   !!cd.event_types.MESSAGE_DELETED,
                swipe: !!cd.event_types.MESSAGE_SWIPED,
                edit:  !!cd.event_types.MESSAGE_EDITED
            });
        }
    } catch(e) { console.log("[IPE] 楼层对账事件绑定跳过"); }

    // 账本还在跑就发了下一条 → 这一发的贴耳落后一楼，喊出来
    try {
        var cs = ctx();
        if (cs.eventSource && cs.event_types) {
            ["GENERATION_STARTED","MESSAGE_SENT"].forEach(function(evName){
                var ev = cs.event_types[evName];
                if (!ev) return;
                cs.eventSource.on(ev, function(genType, genParams, dryRun){
                    /* 重roll 抢跑修补：MESSAGE_SWIPED 的对账挂在 400ms 之后，
                       而 Generate() 立刻就拿贴耳去组 prompt——被 roll 掉那楼的账会原样送进去，
                       Gemini 把它当既成事实，roll 几次都还是同一个剧情。
                       酒馆把 type 当第一个参数传进来，这里同步降一楼，赶在组 prompt 之前碎掉尾楼的账。
                       continue 不降：它是给当前楼续写，那楼的账仍然算数。 */
                    var t = String(genType || "").toLowerCase();
                    if (evName === "GENERATION_STARTED" && dryRun !== true && t !== "quiet") ipeLog("系统", "酒馆开始生成（" + (t || "normal") + "）");
                    if ((t === "swipe" || t === "regenerate") && dryRun !== true) {
                        ipeLedgerFloorsGoneAt = 0;   // 2.29.6 重 roll 本身就按重 roll 处理，删楼那笔不用再记
                        try {
                            ipeLedgerReconcile(Math.max(0, ipeFloorNo() - 1), { silent: true });
                            ipeLedgerEpRerollOn = cfg().ledgerRerollTrim === true;   // 2.28.5 这一发不带「本轮必须」
                            ipeLedgerApplyEP();          // 无条件重贴，不赌 reconcile 的返回值
                            if (ipeLedgerEpRerollOn) ipeLedgerStatus(ipeLedgerEpRerollHit
                                ? "重 roll：这一发贴给主 AI 的账本里，「" + ipeLedgerRerollKw() + "」那一段换成了「本轮无提示 / 无硬性约束」，其余照常；roll 完恢复"
                                : "重 roll：账本里没找到标题带「" + ipeLedgerRerollKw() + "」的段落，这一发照常整份贴", ipeLedgerEpRerollHit ? "#6ec577" : "#c9a227");
                        } catch(eSw) {}
                        // 2.25.0 🐚 块挂在正文外面，流式重写正文不再把它抹掉：这里就把块里的字换成对账后的那份，别在重 roll 期间挂着被撕掉的账
                        try { ipeLedgerRenderInline({ soft: true }); } catch(eIl) {}
                    } else {
                        // 旧酒馆没有删楼事件——发出去之前同步对一次账，保证这一发的贴耳干净
                        var wasReroll = ipeLedgerEpRerollOn && dryRun !== true;   // 2.28.5 上一发是重 roll：这一发恢复整份
                        if (wasReroll) ipeLedgerEpRerollOn = false;
                        /* 2.29.6 删了楼再发的第一发，跟重 roll 一个意思：那楼的账撕了，退回上一楼的账，可上一楼账里给「这一轮」下的硬要求
                           还是原来那份，照旧贴过去就又写出一样的剧情。开了「重 roll 不带本轮必须」，这一发也不带。「继续」不算。 */
                        try {
                            var changed = ipeLedgerReconcile(ipeFloorNo(), { silent: true });   // 老酒馆没有删楼事件：这儿才发现楼没了，也算删楼后的第一发
                            var afterDel = ipeLedgerFloorsGoneAt > 0 && dryRun !== true && t !== "quiet";
                            if (afterDel) ipeLedgerFloorsGoneAt = 0;
                            if (afterDel && t !== "continue" && cfg().ledgerRerollTrim === true) {
                                ipeLedgerEpRerollOn = true;
                                ipeLedgerApplyEP();
                                ipeLedgerStatus(ipeLedgerEpRerollHit
                                    ? "删楼后的第一发：贴给主 AI 的账本里，「" + ipeLedgerRerollKw() + "」那一段换成了「本轮无提示 / 无硬性约束」，其余照常；写完恢复"
                                    : "删楼后的第一发：账本里没找到标题带「" + ipeLedgerRerollKw() + "」的段落，照常整份贴", ipeLedgerEpRerollHit ? "#6ec577" : "#c9a227");
                            } else if (changed || wasReroll) ipeLedgerApplyEP();
                        } catch(eR) {}
                    }
                    if (!ipeLedgerBusy || ipeLedgerStaleWarned) return;
                    ipeLedgerStaleWarned = true;
                    ipeLedgerStatus("\u26A0\uFE0F 账本还没记完你就发了——这一发 Gemini 读到的是上一楼的账本。"
                        + "记完会自动补上，下一发就是新的。", "#c9a227");
                });
            });
        }
    } catch(e) {}

    // 2.19.17 生成期间撤哨：开始就断开 #chat 观察器，结束 / 中止 / 新楼 / 换聊天接回并补查
    try {
        var cg = ctx();
        if (cg.eventSource && cg.event_types) {
            if (cg.event_types.GENERATION_STARTED) {
                cg.eventSource.on(cg.event_types.GENERATION_STARTED, function(genType, genParams, dryRun){
                    if (dryRun === true) return;          // 只是算 token，不会重画聊天区
                    if (String(genType || "").toLowerCase() !== "quiet") ipeGenAt = Date.now();
                    ipeChatObsPause();
                });
            }
            // 2.28.5 重 roll 那一发生成完 / 停了 / 换了聊天：贴耳恢复整份
            ["GENERATION_ENDED", "GENERATION_STOPPED", "CHAT_CHANGED"].forEach(function(n){
                var ev = cg.event_types[n]; if (!ev) return;
                cg.eventSource.on(ev, function(){ if (n === "CHAT_CHANGED") ipeLedgerFloorsGoneAt = 0; if (!ipeLedgerEpRerollOn) return; ipeLedgerEpRerollOn = false; try { ipeLedgerApplyEP(); } catch(eE) {} });
            });
            ["GENERATION_ENDED", "GENERATION_STOPPED", "MESSAGE_RECEIVED", "CHAT_CHANGED"].forEach(function(n){
                var ev = cg.event_types[n]; if (!ev) return;
                cg.eventSource.on(ev, function(){ ipeGenAt = 0; ipeChatObsResume(n); });
            });
        }
    } catch(e) {}

    // 每来一楼刷新一次楼层年龄（独立监听，不动生图那条 onMsgReceived）
    try {
        var cm = ctx();
        if (cm.eventSource && cm.event_types && cm.event_types.MESSAGE_RECEIVED) {
            cm.eventSource.on(cm.event_types.MESSAGE_RECEIVED, function(){
                // 2.25.0 🐚 块先挪到新楼：没撤哨的情形（开场白、非流式）也和酒馆画楼同一轮挪好；楼还没画出来就等观察器看到它再挪
                try { ipeLedgerRenderInline({ soft: true }); } catch(eP) {}
                setTimeout(function(){
                    // 2.27.13 定时器里的异常没人接，会直接报到控制台、打断后面的事：都兜住
                    try { ipeLedgerSync(); } catch(eS) { try { console.warn("[IPE] 收到新楼后同步挂账失败", eS); } catch(e2) {} }
                    try { if (cfg().ledgerAutoRun === true) ipeLedgerRun(null, true); else ipeLog("挂账", "收到新楼：自动挂账关着，没挂"); } catch(eR) { ipeLog("挂账", "自动挂账启动失败：" + ((eR && eR.message) || eR)); try { console.warn("[IPE] 自动挂账启动失败", eR); } catch(e2) {} }
                }, 500);
            });
            console.log("[IPE] 挂账已绑定消息事件");
        }
    } catch(e) {}

    ipeRefreshTemplateEditors();
    ipeLedgerInstallUIObserver();
}

/* 2.23.0 顺序：场景五段 → 画风正文 → 公共块 → 收尾句（收尾句放在公共块末尾）。
   模板写了 {Common} 就放那里；没写就插到包裹标签前一行，不是包裹型的追加在末尾。 */
/* 只在内存留最新一次。取值都来自这次请求和注入，不能从今天的预设反推旧图。
   收藏库按需打开，只取标题列表和被点开的那一份，不在聊天、设置或导出包里复制配方。 */
var ipeLastShot = null;
function ipeShotStyle() {
    try { ipeCardLockSync(); } catch(eK) {}
    var tpl = ipeGetActiveTemplateItem(), raw = String((tpl && tpl.value) || cfg().baseTemplate || IPE_DEFAULT_IMAGE_TEMPLATE);
    var id = cfg().commonInUse;
    var block = ipeGetCommonBlock(id == null ? tpl && tpl.common : id);
    return { name: tpl && tpl.name || "默认画风", raw: raw, commonName: block && block.name || "无",
        common: ipeTemplateCommonText(tpl, raw, null, block || null) };
}
function ipeShotFinish(shot, desc, layers, style) {
    if (!shot) return;
    shot.style = style;
    shot.desc = desc;
    shot.layers = null;
    if (layers) {
        shot.layers = {};
        IPE_IMG_LAYERS.forEach(function(k){ shot.layers[k] = layers[k] || ""; });
    }
}
function ipeShotPrompt(shot) {
    return ipeRenderShot(shot.style, shot.desc, shot.layers);
}
function ipeRecipeStore(op, key, value) {
    return new Promise(function(resolve, reject) {
        var scope = cfg().recipeShelf, win = ipeRootWindow() || window;
        if (!scope && op === "list") { resolve([]); return; }
        if (!scope && op === "add") {
            scope = Array.from(win.crypto.getRandomValues(new Uint32Array(4))).join("-");
            save("recipeShelf",scope);
        }
        if (!scope || !win.indexedDB) { reject(new Error("此浏览器未开放本地数据库")); return; }
        var req = win.indexedDB.open("ipe-recipes-" + scope,1);
        req.onupgradeneeded = function(){ req.result.createObjectStore("shots"); };
        req.onerror = function(){ reject(req.error); };
        req.onsuccess = function() {
            var db = req.result, result, why;
            try {
                var tx = db.transaction("shots", op === "list" || op === "get" ? "readonly" : "readwrite");
                var store = tx.objectStore("shots");
                tx.oncomplete = function(){ db.close(); resolve(result); };
                tx.onabort = function(){ db.close(); reject(why || tx.error || new Error("存储失败")); };
                if (op === "add") {
                    var count = store.count();
                    count.onsuccess = function() {
                        if (count.result >= 40) { why = new Error("已存满 40 份，请先删除不需要的配方"); tx.abort(); return; }
                        store.add(value,key);
                    };
                } else if (op === "delete") store.delete(key);
                else {
                    var read = op === "list" ? store.getAllKeys() : store.get(key);
                    read.onsuccess = function(){ result = read.result; };
                }
            } catch (e) { db.close(); reject(e); }
        };
    });
}
function ipeSaveShot() {
    if (processing) { setStatus("请等这次提取完成再收藏", "#c9a227"); return; }
    if (!ipeLastShot || !ipeLastShot.style || !ipeImgCurrent(ipeImgPreviewInput)) {
        setStatus("先提取一次。只有本次打开聊天后最新提取的结果能完整收藏。", "#c9a227"); return;
    }
    var shot = ipeLastShot, title = shot.style.name + " · 第 " + shot.floor + " 楼";
    var name = (ipeRootWindow() || window).prompt("收藏到本机浏览器，最多 40 份。给这次提取起个名字",title);
    if (name == null) return;
    name = name.trim().slice(0,60) || title;
    return ipeRecipeStore("add",[Date.now(),name],shot).then(function(){
        setStatus("已收藏「" + name + "」，在配方夹里查看", "#6ec577");
    }).catch(function(e){ setStatus("收藏失败 · " + e.message,"#d4726a"); });
}
function ipeRecipePanel() {
    var body = ipeStudioOpen("我的配方夹");
    function fail(e){ ipeStudioEl(body,"p","操作失败 · " + e.message); }
    function list(){
        body.textContent = "";
        ipeStudioEl(body,"p","只保存在本机浏览器。清理站点数据会清除收藏，重要配方请另行复制。");
        return ipeRecipeStore("list").then(function(keys){
            if (!keys.length) ipeStudioEl(body,"p","还没有收藏。提取完成后点「收藏这次」。");
            keys.reverse().forEach(function(key){
                var row = ipeStudioEl(body,"article",null,"ipe-studio-bar");
                ipeStudioButton(row,key[1],function(){
                    ipeRecipeStore("get",key).then(function(shot){ if (row.isConnected) show(key,shot); }).catch(fail);
                });
                ipeStudioEl(row,"small",new Date(key[0]).toLocaleDateString());
            });
        }).catch(fail);
    }
    function show(key,shot) {
        if (!shot) { list(); return; }
        body.textContent = "";
        var bar = ipeStudioEl(body,"div",null,"ipe-studio-bar");
        ipeStudioButton(bar,"‹ 全部配方",list);
        ipeStudioButton(bar,"删除",function(){
            if ((ipeRootWindow() || window).confirm("删除本机收藏「" + key[1] + "」？")) ipeRecipeStore("delete",key).then(list).catch(fail);
        });
        ipeStudioEl(body,"h3",key[1]);
        ipeStudioEl(body,"p",[shot.style.name, shot.style.commonName, shot.ruleName].join(" · "));
        var dest = ipeImgTarget(ipeImgUndoIdx()+1);
        if (dest) {
            var actions = ipeStudioEl(body,"div",null,"ipe-studio-actions");
            function apply(useCurrent) {
                if (processing || !ipeImgCurrent(dest)) { fail(new Error("目标楼已变化或正在提取，请稍后重新打开配方")); return; }
                if (useCurrent && (!ipeImgPreviewInput || !ipeImgCheckPreview(dest.floor - 1))) {
                    fail(new Error("请先在目标楼提取一版")); return;
                }
                var payload = useCurrent ? ipeResolveInjectPayload("") : shot;
                if (!payload.desc) { fail(new Error("没有可用描述")); return; }
                var action = useCurrent ? "保持本次描述，套用收藏的画风和公共块" : "使用收藏的完整生图提示词";
                var prompt = action + "，替换第 " + dest.floor + " 楼的生图段？如已设置自动出图，可能会产生绘图费用。";
                if (!(ipeRootWindow() || window).confirm(prompt) || !ipeImgCurrent(dest)) return;
                try {
                    var r = reinjectDescToMessage(dest.floor-1,{payload:payload, style:shot.style});
                    if (r.injected) {
                        ipeImgPreviewInput = ipeImgTarget(dest.floor);
                        currentIdx = dest.floor-1; currentDesc = payload.desc; setPreview(currentDesc);
                        ipeImgLayersFresh = !!payload.layers;
                        ipeImgSetLayerBoxes(payload.layers || {});
                        ipeLastShot = useCurrent && ipeLastShot ? Object.assign({},ipeLastShot) : useCurrent ? null : shot;
                        ipeShotFinish(ipeLastShot,payload.desc,payload.layers,shot.style);
                        ipeImgUndoPush(currentIdx,payload.desc,payload.layers);
                        ipeImgUndoRefreshUI();
                    }
                    setStatus(r.injected ? "已复用到第 " + dest.floor + " 楼，原预设未改" : "和原来相同，楼里没动","#6ec577");
                    body.parentNode.remove();
                } catch(e){ fail(e); }
            }
            ipeStudioButton(actions,"复用完整提示词",function(){ apply(false); });
            if (ipeImgCurrent(ipeImgPreviewInput) && dest.floor === ipeImgPreviewInput.floor)
                ipeStudioButton(actions,"只套画风与公共块",function(){ apply(true); });
            ipeStudioEl(body,"small","只处理第 " + dest.floor + " 楼。原预设、规则和人物库保持不变。");
        }
        function field(title,text){
            if (!text) return;
            var fold = ipeStudioEl(body,"details");
            ipeStudioEl(fold,"summary",title);
            var b = ipeStudioButton(fold,"复制",function(){ ipeCopyText(text,function(ok){ b.textContent = ok ? "已复制" : "请长按下方文字复制"; }); });
            ipeStudioEl(fold,"p",text);
        }
        field("完整生图提示词",ipeShotPrompt(shot));
        if (shot.layers) IPE_IMG_LAYERS.forEach(function(k){ field(IPE_IMG_LAYER_LABEL[k],shot.layers[k]); });
        else field("描述",shot.desc);
        field("画风模板",shot.style.raw);
        field("公共块",shot.style.common);
        field("本次骰子",shot.rolls);
        field("本次提取规则",shot.rule);
        if (shot.ruleSource !== shot.rule) field("掷骰前的提取规则",shot.ruleSource);
        field("锚点快照",shot.anchors);
        field("系统提示",shot.system);
        field("本卡长期指令",shot.order);
        field("补充指令",shot.supplement);
    }
    return list();
}
function ipeRecipeButtons(p) {
    var cls = p === "ipe" ? "ipe-btn" : "menu_button";
    return '<div class="ipe-studio-actions"><button type="button" class="' + cls + '" id="' + p + '-shot-save">☆ 收藏这次</button>'
        + '<button type="button" class="' + cls + '" id="' + p + '-shot-list">配方夹</button></div>';
}

function buildInjectTag(desc, layers) {
    return ipeRenderShot(ipeShotStyle(),desc,layers);
}
function ipeRenderShot(style, desc, layers) {
    var raw = style.raw, common = style.common;
    var tag = ipeBuildInjectTagCore(ipeApplyCommonPlaceholder(raw, common), desc, layers);
    if (common && raw.indexOf(IPE_COMMON_PH) < 0) tag = ipeInsertCommonAuto(tag, common, ipeImgTemplateEnvelope(raw));
    return tag;
}
function ipeBuildInjectTagCore(tpl, desc, layers) {
    desc = String(desc == null ? "" : desc);
    var vals = {}, any = false;
    var hasDesc = tpl.indexOf("{Description}") >= 0;
    IPE_IMG_LAYERS.forEach(function(l){
        var ph = IPE_IMG_LAYER_PH[l];
        if (tpl.indexOf(ph) < 0) return;
        any = true;
        // 有分层结果就各填各的；没分层结果时层占位符填空，由 ipeImgFillTemplate 把那几行连标签一起收掉
        vals[ph] = layers ? String(layers[l] || "").trim() : "";
    });
    if (layers && any) {
        var used = {};
        IPE_IMG_LAYERS.forEach(function(l){ if (tpl.indexOf(IPE_IMG_LAYER_PH[l]) >= 0) used[l] = true; });
        desc = ipeImgJoinLayers(layers, used);   // {Description} 只拿没被单独放置的层
    }
    if (hasDesc) { vals["{Description}"] = desc; return ipeImgFillTemplate(tpl, vals); }
    if (layers || !any) return ipeImgFillTemplate(tpl, vals) + desc;   // 没有 {Description}：剩下的层（或整段）追加在尾巴
    /* 只为分层写的模板（只有 {Camera}…{Pose}、没有 {Description}），这次却没有分层结果
       （分层关着 / 副 AI 没分层）：整段填进占位符所在的那一片，不让 {Camera} 这种字面量漏进正文。 */
    var phs = ipeImgTemplatePlaceholders(tpl);
    return tpl.slice(0, phs[0].i) + desc + tpl.slice(phs[phs.length - 1].e);
}

/* 在这楼的 extra 里记下本次注入的那块原文：换画风重注入时先按它原样剥，模板后来改了、删了都认得。 */
function ipeRememberInjectTag(msg, tag, desc, layers) {
    try {
        if (!msg.extra || typeof msg.extra !== "object") msg.extra = {};
        /* 2.16.2 省地方：那块是 <xxx>…</xxx> 整体包着的（默认 <draw>）就只记标签名，剥的时候按标签对剥，
           不再存一份几 KB 的原文副本（楼里本来就有一份）；不是包裹型的才存原文。 */
        var envName = ipeImgTemplateEnvelope(tag);
        msg.extra.ipe_inject_env = envName || "";
        if (msg.swipe_id != null) msg.extra.ipe_inject_swipe = msg.swipe_id;
        else delete msg.extra.ipe_inject_swipe;
        if (ipeImgPreviewInput && ipeImgPreviewInput.msg === msg && ipeImgPreviewInput.swipe === msg.swipe_id) ipeImgPreviewInput.text = msg.mes;
        if (envName) delete msg.extra.ipe_inject_tag; else msg.extra.ipe_inject_tag = String(tag || "");
        // 2.16.0 连描述和五层一起记：翻到哪楼都能按新模板重拼，刷新页面也不丢
        // 2.29.9 整段就是五层拼起来的（平时都是）就只记五层，读的时候再拼；整段被手改过、跟五层不一样的才两份都记。空层不记。聊天文件每楼少存一份
        var ly = null;
        if (layers && typeof layers === "object") { ly = {}; IPE_IMG_LAYERS.forEach(function(l){ var v = String(layers[l] || ""); if (v.trim()) ly[l] = v; }); if (!Object.keys(ly).length) ly = null; }
        msg.extra.ipe_inject_layers = ly;
        if (ly && ipeNormWs(String(desc || "")) === ipeNormWs(ipeImgJoinLayers(ly))) delete msg.extra.ipe_inject_desc;
        else msg.extra.ipe_inject_desc = String(desc || "");
    } catch(e) {}
}
/* 这楼记过的提取结果；没有就 null。只记了五层的（2.29.9 起），整段现拼 */
function ipeInjectRecord(msg) {
    try {
        var ex = msg && msg.extra;
        if (!ex) return null;
        if (ex.ipe_inject_swipe != null && msg.swipe_id !== ex.ipe_inject_swipe) return null;
        var ly = (ex.ipe_inject_layers && typeof ex.ipe_inject_layers === "object" && ipeImgJoinLayers(ex.ipe_inject_layers)) ? ex.ipe_inject_layers : null;
        var desc = String(ex.ipe_inject_desc || "").trim() ? String(ex.ipe_inject_desc) : (ly ? ipeImgJoinLayers(ly) : "");
        if (!desc.trim()) return null;
        return { desc: desc, layers: ly };
    } catch(e) { return null; }
}
/* 2.29.9 瘦身：老聊天每楼都存着整段 + 五层两份，有五层的把整段删掉、空层删掉。整个聊天过一遍，只存一次。
   返回 { floors, bytes }：动了几楼、大约省了多少字节 */
function ipeTidyInjectRecords() {
    var chat = [], floors = 0, bytes = 0;
    try { chat = ctx().chat || []; } catch(e) { return { floors: 0, bytes: 0 }; }
    for (var i = 0; i < chat.length; i++) {
        var ex = chat[i] && chat[i].extra;
        if (!ex || typeof ex !== "object") continue;
        var before = 0; try { before = JSON.stringify({ d: ex.ipe_inject_desc, l: ex.ipe_inject_layers }).length; } catch(e0) {}
        var ly = (ex.ipe_inject_layers && typeof ex.ipe_inject_layers === "object") ? ex.ipe_inject_layers : null;
        var touched = false;
        if (ly) {
            Object.keys(ly).forEach(function(k){ if (!String(ly[k] || "").trim()) { delete ly[k]; touched = true; } });
            if (!Object.keys(ly).length) { ex.ipe_inject_layers = null; ly = null; touched = true; }
        }
        if (ly && ex.ipe_inject_desc != null && ipeNormWs(String(ex.ipe_inject_desc)) === ipeNormWs(ipeImgJoinLayers(ly))) { delete ex.ipe_inject_desc; touched = true; }
        if (!touched) continue;
        floors++;
        var after = 0; try { after = JSON.stringify({ d: ex.ipe_inject_desc, l: ex.ipe_inject_layers }).length; } catch(e1) {}
        bytes += Math.max(0, before - after);
    }
    if (floors) ipeSaveChatSoon();
    return { floors: floors, bytes: bytes };
}

/* 注入用的内容：预览框 → currentDesc；分层开着且本次分层新鲜时带上层框 */
function ipeResolveInjectPayload(desc) {
    var pv=q("#ipe-preview-text"), pvd=q("#iped-preview-text");
    if (!desc) desc = (pv&&pv.value)||(pvd&&pvd.value)||currentDesc;
    var layers = null;
    if (ipeImgLayeredOn() && ipeImgLayersFresh) {
        var bx = ipeImgLayerBoxValues();
        if (ipeImgJoinLayers(bx)) layers = bx;
        if (!desc) desc = ipeImgJoinLayers(bx);
    }
    return { desc: String(desc || ""), layers: layers };
}

function injectDescToMessage(desc, targetIdx) {
    var idx = typeof targetIdx === "number" ? targetIdx : currentIdx;
    if (idx < 0) throw new Error("消息不存在");

    var p = ipeResolveInjectPayload(desc);
    desc = p.desc; var layers = p.layers;
    if (!desc) throw new Error("没有内容");

    var c = ctx();
    var msg = c.chat[idx];
    if (!msg) throw new Error("消息不存在");

    var style = ipeShotStyle(), tag = ipeRenderShot(style,desc,layers);
    if (ipeImgCurrent(ipeImgPreviewInput) && ipeImgPreviewInput.floor === idx + 1) ipeShotFinish(ipeLastShot, desc, layers, style);
    if (String(msg.mes || "").indexOf(tag) >= 0) {
        return { injected: false, reason: "duplicate", tag: tag };
    }

    msg.mes = String(msg.mes || "").trimEnd() + "\n\n" + tag;
    try { ipeLedgerOwnEdit(msg); } catch(eO) {}   // 2.27.4 插件自己贴的生图段，挂账不当它是改了剧情
    ipeRememberInjectTag(msg, tag, desc, layers);
    // 酒馆左右滑 swipe 时会用 swipes[swipe_id] 覆盖 mes（syncSwipeToMes），
    // 只写 mes 不写 swipes，一滑回来注入的 tag 就没了。两边同步。
    try {
        if (Array.isArray(msg.swipes) && Number.isInteger(msg.swipe_id) && msg.swipe_id >= 0 && msg.swipe_id < msg.swipes.length) {
            msg.swipes[msg.swipe_id] = msg.mes;
        }
    } catch(eSw) {}
    ipeSaveChatSoon();   // 2.27.13 延后合并存，不抢在流式结束那一瞬间

    var el=q('#chat .mes[mesid="'+idx+'"] .mes_text');
    // 2.25.0 贴的还是原来那串文字，只多个类名（换行照原样分行）；贴前贴后钉住视线，楼尾长出一段不把眼前的字顶走
    if (el && String(el.textContent || "").indexOf(tag) < 0) ipeKeepChatView(function(){ ipeDrawAppend(el, ipeDrawMakeParagraph(el.ownerDocument, tag)); });
    try { ipeInstallMesButtons([q('#chat .mes[mesid="' + idx + '"]')]); } catch(eB) {}   // 只检查刚写入记录的这一楼

    return { injected: true, tag: tag };
}

/* ============================================================
   🎨 换画风重注入（2.15.0）
   提取结果不动、不叫副 AI：把目标楼楼尾那块生图 tag（按用户所有模板 + 内置 + 老版 image### 剥）
   剥掉，再按当前选中的基础模板重拼一块追加回去。没提取过这楼也行——
   层框是这楼存下来的就用层框；预览框空、层框也对不上，就直说先提取一次。
   ============================================================ */
function reinjectDescToMessage(targetIdx, opts) {
    opts = opts || {};
    var c = ctx();
    var chat = c.chat || [];
    var idx = typeof targetIdx === "number" ? targetIdx : currentIdx;
    if (idx < 0) {
        for (var k = chat.length - 1; k >= 0; k--) {
            var m0 = chat[k];
            if (m0 && !m0.is_user && m0.is_system !== true && String(m0.mes || "").trim()) { idx = k; break; }
        }
    }
    if (idx < 0 || !chat[idx]) throw new Error("找不到要注入的楼");
    var msg = chat[idx];

    /* 内容从哪来：
       · 楼层按钮（preferRecord）或不是刚提取那楼：先用这楼记录的描述 + 五层（预览框里是别楼的，不能拿）
       · 面板按钮、且就是刚提取那楼（或还没定位过楼）：先用预览框 / 层框，人刚改过的算数 */
    var rec = ipeInjectRecord(msg);
    var previewFirst = !opts.preferRecord && (idx === currentIdx || currentIdx < 0);   // 还没定位过楼时预览框不属于任何楼，面板按钮照旧拿它
    var p = { desc: "", layers: null };
    var fromPreview = function(){
        p = ipeResolveInjectPayload("");
        if (!p.layers && ipeImgLayeredOn()) {
            // 分层不「新鲜」（比如刷新过页面）但存档就是这一楼的：层框可信，照用
            var st = ipeImgLayersRead(), bx = ipeImgLayerBoxValues();
            if (st && Number(st.floor) === idx + 1 && ipeImgJoinLayers(bx)) {
                p.layers = bx;
                if (!p.desc) p.desc = ipeImgJoinLayers(bx);
            }
        }
    };
    if (opts.payload && String(opts.payload.desc || "").trim()) p = { desc: String(opts.payload.desc), layers: opts.payload.layers || null };   // 2.28.4 重新生成刚提出来的
    else if (previewFirst) fromPreview();
    if (!p.desc && rec) p = { desc: rec.desc, layers: rec.layers };
    if (!p.desc) throw new Error(previewFirst ? "预览框是空的，先提取一次" : "这楼没有提取记录，先提取一次");

    var before = String(msg.mes || "");
    // 先按这楼记录的「上次注入的那块」原样剥（模板后来改了、删了都认），再按模板规则兜底剥一遍
    var stripped = before, prevTag = "", prevEnv = "";
    try {
        prevTag = String((msg.extra && msg.extra.ipe_inject_tag) || "");
        prevEnv = String((msg.extra && msg.extra.ipe_inject_env) || "");
        if (prevTag) { var kp = stripped.lastIndexOf(prevTag); if (kp >= 0) stripped = stripped.slice(0, kp) + stripped.slice(kp + prevTag.length); }
        if (prevEnv) stripped = ipeStripEnvelope(stripped, prevEnv);   // 记的是标签名：按标签对剥，模板改了删了都认
    } catch(ePT) {}
    stripped = ipeLedgerStripImageTag(stripped);
    var oldTail = ipeDrawTailOf(before, stripped);   // 2.25.0 被剥掉的那截旧块：楼里显示的是酒馆重画过的样子时，按它认
    var style = opts.style || ipeShotStyle(), tag = ipeRenderShot(style,p.desc,p.layers);
    if (!opts.style && !opts.preferRecord && ipeImgCurrent(ipeImgPreviewInput) && ipeImgPreviewInput.floor === idx + 1)
        ipeShotFinish(ipeLastShot,p.desc,p.layers,style);
    var next = stripped.replace(/\s+$/, "") + "\n\n" + tag;
    if (next === before) return { injected: false, reason: "same", tag: tag, idx: idx, replaced: false };

    msg.mes = next;
    try { ipeLedgerOwnEdit(msg); } catch(eO) {}   // 2.27.4 换画风只换楼尾生图段，挂账不当它是改了剧情
    ipeRememberInjectTag(msg, tag, p.desc, p.layers);
    try {
        if (Array.isArray(msg.swipes) && Number.isInteger(msg.swipe_id) && msg.swipe_id >= 0 && msg.swipe_id < msg.swipes.length) {
            msg.swipes[msg.swipe_id] = msg.mes;
        }
    } catch(eSw) {}
    ipeSaveChatSoon();   // 2.27.13 延后合并存
    ipeSwapInjectedParagraph(idx, tag, prevTag, prevEnv, oldTail);
    try { ipeInstallMesButtons([q('#chat .mes[mesid="' + idx + '"]')]); } catch(eB) {}
    return { injected: true, tag: tag, idx: idx, replaced: stripped !== before };
}

/* 把文本里所有 <name>…</name> 对剥掉（name 是记录的包裹标签名） */
function ipeStripEnvelope(text, name) {
    var esc2 = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!esc2) return String(text || "");
    try { return String(text || "").replace(new RegExp("\\s*<" + esc2 + "\\s*>[\\s\\S]*?<\\/" + esc2 + "\\s*>", "g"), ""); } catch(e) { return String(text || ""); }
}

/* 楼里的 DOM 只换我们自己那一段，绝不整楼重排（2.15.1）。
   2.15.0 走了酒馆 updateMessageBlock 整楼重画：楼里把 html 代码块渲染成前端卡的扩展只在自己的事件里干活，
   重画之后它们不再跑一遍，整楼就成了一屏源码。照老注入的做法：
   把上次注入追加的那个 <p>（文字等于记录的原文，或剥掉 tag 后什么都不剩）摘掉，再追加新的 <p>，其余节点一概不碰。
   2.25.0 原地换：新段放在旧段原来的位置，不再摘掉后追加到楼尾；换前换后钉住视线。
   这楼被酒馆重画过（刷新后翻回去点 🎨 最常见），旧段已经不是我们贴的原文，按 ipeDrawRenderedTail 认出楼尾那几段一起换，
   不再旧的留着、新的又叠一段、楼一下子长一截。认不准就一个都不摘，照老样子追加。 */
function ipeSwapInjectedParagraph(idx, tag, prevTag, prevEnv, oldTail) {
    var el = q('#chat .mes[mesid="' + idx + '"] .mes_text'); if (!el) return;
    var prev = String(prevTag || "").trim(), env = String(prevEnv || "");
    var olds = [];
    try {
        Array.prototype.slice.call(el.children).forEach(function(ch){
            if (ch.classList && ch.classList.contains(IPE_LEDGER_INLINE_CLASS)) return;   // 🐚 住在正文里时（2.26.3 兜底）不是旧生图段
            var t = String(ch.textContent || "").trim();
            if (!t) return;
            if ((prev && t === prev) || (env && !ipeStripEnvelope(t, env).trim()) || !ipeLedgerStripImageTag(t).trim()) olds.push(ch);
        });
        if (!olds.length) olds = ipeDrawRenderedTail(el, oldTail);
    } catch(e) {}
    ipeKeepChatView(function(){
        var parent = el, ref = null;
        if (olds.length) {
            var last = olds[olds.length - 1];
            parent = last.parentNode || el; ref = last.nextSibling;
            olds.forEach(function(o){ if (o.parentNode) o.parentNode.removeChild(o); });
        }
        if (String(el.textContent || "").indexOf(tag) >= 0) return;   // 楼里已经原样贴着这段
        var p = ipeDrawMakeParagraph(el.ownerDocument, tag);
        if (ref && ref.parentNode === parent) parent.insertBefore(p, ref);
        else if (parent === el) ipeDrawAppend(el, p);
        else parent.appendChild(p);
    });
}

/* 2.25.0 楼里那段生图 tag：文字还是那串原文，一字不改；带个类名，让换行照原样分行（white-space: pre-line）。
   酒馆下次重画这楼时换行会变成 <br>，现在就一行一行地排，重画前后高度差不多，不会重画一次就长一截 / 缩一截。 */
var IPE_DRAW_INLINE_CLASS = "ipe-draw-inline";
function ipeDrawMakeParagraph(d, tag) {
    var p = d.createElement("p");
    p.className = IPE_DRAW_INLINE_CLASS;
    p.textContent = String(tag || "");
    return p;
}
/* 生图段贴在正文末尾；🐚 退回正文里住的时候（2.26.3 兜底）贴在 🐚 前面，🐚 一直垫底 */
function ipeDrawAppend(el, p) {
    var shell = el.querySelector(":scope > ." + IPE_LEDGER_INLINE_CLASS);
    if (shell) el.insertBefore(p, shell); else el.appendChild(p);
}
/* 剥之前是 before，剥掉楼尾生图块之后是 stripped。stripped 原样是 before 的开头，多出来的那截才是被剥掉的旧块；
   中间也被剥过东西（正文里还夹着别的生图标签）就不认，免得把正文当成旧块。 */
function ipeDrawTailOf(before, stripped) {
    var a = String(before || ""), b = String(stripped || "").replace(/\s+$/, "");
    return a.slice(0, b.length) === b ? a.slice(b.length) : "";
}
/* 去标签、去 markdown 记号、压空白：酒馆重画时 <draw> 这类不认识的标签被净化掉只剩里面的字（<lora:…> 也一样），
   换行成了 <br> 或分段，引号包成 <q>，*粗体* _斜体_ 记号被吃掉。两边都这么洗一遍再比。 */
function ipeDrawNorm(s) {
    return String(s || "").replace(/<\/?[A-Za-z][^<>]*>/g, " ").replace(/[*_~`#>]/g, "").replace(/\s+/g, " ").trim();
}
/* 元素里的字；<br> 算一个空格（textContent 会把 <br> 两边的行直接粘在一起） */
function ipeDrawText(node) {
    var out = [];
    (function walk(x){
        for (var c = x.firstChild; c; c = c.nextSibling) {
            if (c.nodeType === 3) out.push(c.data);
            else if (c.nodeType === 1) { if (c.tagName === "BR") out.push(" "); else walk(c); }
        }
    })(node);
    return out.join("");
}
var IPE_DRAW_MEDIA_SEL = "img, video, audio, iframe, canvas, svg, object, embed, picture";
/* 从 .mes_text 末尾往回认酒馆重画过的旧生图段：每一段的字都得正好接在那截旧块的尾巴上（一段段从后往前拼回去），
   拼回来的够旧块的大半（≥ 60%）才算；旧块拼完就停，不会多吃一段正文。
   碰到图、前端卡这类没字的东西，或者拼不上的一段，立刻停；夹在中间的空段一起换，挨着正文的空段不动。 */
function ipeDrawRenderedTail(el, oldTail) {
    var rest = ipeDrawNorm(oldTail), full = rest.length;
    if (full < 8) return [];
    var kids = el.children, picked = [], pending = [];
    for (var i = kids.length - 1; i >= 0 && rest; i--) {
        var ch = kids[i];
        if (ch.classList && ch.classList.contains(IPE_LEDGER_INLINE_CLASS)) continue;
        if ((ch.matches && ch.matches(IPE_DRAW_MEDIA_SEL)) || (ch.querySelector && ch.querySelector(IPE_DRAW_MEDIA_SEL))) break;
        var t = ipeDrawNorm(ipeDrawText(ch));
        if (!t) { pending.push(ch); continue; }
        if (rest.slice(-t.length) !== t) break;
        rest = rest.slice(0, rest.length - t.length).trim();
        picked = picked.concat(pending); pending = [];
        picked.push(ch);
    }
    return full - rest.length >= full * 0.6 ? picked.reverse() : [];
}

/* ============================================================
   🎨 楼层按钮（2.16.0）：每条记过提取结果的 AI 楼，操作栏里多一个 🎨，
   点了就按当前选中的模板重拼那一楼。只挂在有记录的楼上，没记录的楼不出按钮。
   ============================================================ */
var IPE_MES_BTN_CLASS = "ipe-mes-reinject";
function ipeInstallMesButtons(rows) {
    var d = ipeRootDocument();
    var chatEl = d.querySelector("#chat"); if (!chatEl) return 0;
    var chat = (ctx() && ctx().chat) || [];
    var todo = [];
    Array.prototype.slice.call(rows || chatEl.querySelectorAll(".mes")).forEach(function(m){
        if (!m || !m.isConnected || !chatEl.contains(m)) return;
        var idx = Number(m.getAttribute("mesid"));
        if (!Number.isFinite(idx)) return;
        var msg = chat[idx];
        var has = m.querySelector("." + IPE_MES_BTN_CLASS);
        var want = !!(msg && !msg.is_user && ipeInjectRecord(msg));
        if (want !== !!has) todo.push({ m: m, has: has });
    });
    if (!todo.length) return 0;
    var n = 0;
    /* 2.25.0 窄屏上操作栏多一颗按钮，可能把挤满的楼头顶成两行：换聊天时一口气给视口上面的楼挂一串，也照样钉住视线。
       只有真的要加 / 摘时才量，全都挂好了的一趟扫描不碰排版 */
    ipeKeepChatView(function(){
        todo.forEach(function(t){
            var m = t.m;
            if (t.has) { try { t.has.remove(); } catch(e) {} return; }
            /* 2.16.1 放在「…」旁边常驻可见：手机上 .extraMesButtons 默认折叠，塞进去就得先点「…」才看得到 */
            var html = '<div title="🐚 换画风：按当前模板重新注入这楼" class="mes_button ' + IPE_MES_BTN_CLASS + ' fa-solid fa-palette interactable" tabindex="0"></div>';
            var hint = m.querySelector(".mes_buttons .extraMesButtonsHint");
            var bar = m.querySelector(".mes_buttons") || m.querySelector(".extraMesButtons");
            if (hint) hint.insertAdjacentHTML("beforebegin", html);
            else if (bar) bar.insertAdjacentHTML("afterbegin", html);
            else return;
            n++;
        });
    });
    return n;
}
var ipeMesBtnRemoved = false;
/* 只收集新楼 / 操作栏变化涉及的楼。正文字符、图片、楼内账本变化无需重新遍历按钮。 */
function ipeMesButtonRows(records) {
    var rows = new Set();
    function addRow(el) {
        var row = el && el.closest && el.closest(".mes");
        if (row) rows.add(row);
    }
    for (var i = 0; i < records.length; i++) {
        var r = records[i], target = r.target;
        if (target && target.closest && target.closest(".mes_text, ." + IPE_LEDGER_INLINE_CLASS)) continue;   // 正文 / 🐚 块里换字不牵动按钮
        if (target && target.closest && target.closest(".mes_buttons, .extraMesButtons")) addRow(target);
        Array.prototype.forEach.call(r.addedNodes || [], function(n){
            if (!n || n.nodeType !== 1) return;
            if (n.matches(".mes, .mes_buttons, .extraMesButtons")) addRow(n);
            n.querySelectorAll(".mes, .mes_buttons, .extraMesButtons").forEach(addRow);
        });
    }
    return rows;
}
function ipeInstallMesButtonsObserver() {
    try {
        var d = ipeRootDocument();
        if (!d.querySelector("#chat") || typeof MutationObserver === "undefined") return;
        var t = null;
        var pendingRows = new Set();
        ipeChatObserve("mes-buttons", function(records){
            if (ipeMutationsOnlyOurAdds(records, IPE_MES_BTN_CLASS)) return;     // 自己刚挂的按钮，别自己触发自己
            var changed = ipeMesButtonRows(records);
            if (!changed.size) return;
            changed.forEach(function(row){ pendingRows.add(row); });
            if (ipeMutationsRemovedOurs(records, IPE_MES_BTN_CLASS)) ipeMesBtnRemoved = true;   // 有人摘了我们的按钮
            if (t) clearTimeout(t);
            t = setTimeout(function(){
                var rows = Array.from(pendingRows); pendingRows.clear();
                var removed = ipeMesBtnRemoved; ipeMesBtnRemoved = false;
                if (ipeMesBtnGuard.cooling()) return;
                var n = 0;
                try { n = ipeInstallMesButtons(rows) || 0; } catch(e) {}
                /* 2.19.5 只有「被摘掉后又补回去」才算一次乒乓；翻旧楼新渲染出来的楼挂按钮是正常的，不计 */
                if (n > 0 && removed) ipeMesBtnGuard.allow();
            }, 250);
        });
        if (!d.__ipeMesBtnClick) {
            d.__ipeMesBtnClick = true;
            d.addEventListener("click", function(ev){
                var b = ev.target && ev.target.closest ? ev.target.closest("." + IPE_MES_BTN_CLASS) : null;
                if (!b) return;
                ev.preventDefault(); ev.stopPropagation();
                var m = b.closest(".mes"); var idx = m ? Number(m.getAttribute("mesid")) : NaN;
                if (Number.isFinite(idx)) onReinjectFloor(idx);
            }, true);
        }
    } catch(e) {}
}
function onReinjectFloor(idx) {
    var nm = String((ipeGetActiveTemplateItem() || {}).name || "");
    try {
        var r = reinjectDescToMessage(idx, { preferRecord: true });
        if (r.injected) {
            ipeNotice({ kind: "ok", title: "🐚 已换画风", body: "第 " + (r.idx + 1) + " 楼 → 「" + nm + "」" + (r.replaced ? "，旧的那块已替换" : ""), timeout: 3500 });
            setStatus("已按「" + nm + "」重新注入第 " + (r.idx + 1) + " 楼 ✓", "#6ec577");
        } else {
            ipeNotice({ kind: "info", title: "🐚 没变", body: "第 " + (r.idx + 1) + " 楼已经是「" + nm + "」的注入", timeout: 3000 });
        }
    } catch(e) {
        ipeNotice({ kind: "error", title: "🐚 换画风失败", body: String(e && e.message || e), timeout: 6000 });
    }
}

/* ============================================================
   📝 补充指令常用短语（2.16.0）：「这段是冷战不是撒娇」这种句子反复用，存起来点一下就填。
   ============================================================ */
function ipeGetSuppPresets() {
    var list = ipeSafeJsonParse(cfg().supplementPresetsJson, null);
    return Array.isArray(list) ? list.map(function(x){ return String(x || ""); }).filter(Boolean) : [];
}
function ipeSaveSuppPresets(list) { saveCritical("supplementPresetsJson", JSON.stringify(list || [])); ipeRefreshSuppPresets(); }
function ipeRefreshSuppPresets() {
    var list = ipeGetSuppPresets();
    ["ipe-supp-presets", "iped-supp-presets"].forEach(function(id){
        var el = q("#" + id); if (!el) return;
        var cur = el.value;
        var html = '<option value="">常用短语…</option>';
        list.forEach(function(s, i){ var label = s.length > 40 ? s.slice(0, 40) + "…" : s; html += '<option value="' + i + '">' + esc(label) + '</option>'; });
        el.innerHTML = html;
        el.value = (cur !== "" && Number(cur) < list.length) ? cur : "";
    });
}
function ipeSuppInputs() { return [q("#ipe-supplement"), q("#iped-supplement")].filter(Boolean); }
function ipeSuppFill(text) {
    var ins = ipeSuppInputs();
    var curv = ""; ins.forEach(function(el){ if (!curv && el.value) curv = el.value; });
    var cur = String(curv || "").trim();
    var next = !cur ? text : (cur.indexOf(text) >= 0 ? cur : cur + "；" + text);
    ins.forEach(function(el){ el.value = next; });
}
function ipeSuppSaveCurrent() {
    var v = ""; ipeSuppInputs().forEach(function(el){ if (!v && el.value) v = el.value; });
    v = String(v || "").trim();
    if (!v) { setStatus("补充指令框是空的，先写一句再存", "#d4726a"); return false; }
    var list = ipeGetSuppPresets();
    if (list.indexOf(v) < 0) list.push(v);
    ipeSaveSuppPresets(list);
    ["ipe-supp-presets", "iped-supp-presets"].forEach(function(id){ var el = q("#" + id); if (el) el.value = String(list.indexOf(v)); });
    setStatus("已存为常用短语（共 " + list.length + " 条）", "#6ec577");
    return true;
}
function ipeSuppDeleteSelected() {
    var sel = q("#ipe-supp-presets") || q("#iped-supp-presets");
    var idx = sel ? Number(sel.value) : NaN;
    var list = ipeGetSuppPresets();
    if (!sel || sel.value === "" || !Number.isFinite(idx) || idx < 0 || idx >= list.length) { setStatus("先在常用短语里选一条再删", "#d4726a"); return false; }
    list.splice(idx, 1);
    ipeSaveSuppPresets(list);
    ["ipe-supp-presets", "iped-supp-presets"].forEach(function(id){ var el = q("#" + id); if (el) el.value = ""; });
    setStatus("已删除这条常用短语", "#6ec577");
    return true;
}

function onReinject() {
    try {
        ipeImgChatGuard();
        if (currentIdx >= 0 && !ipeImgIdxAlive(currentIdx)) ipeImgDropIdx();   // 2.29.10 记着的那楼没了：按现在最后一条 AI 楼自己的记录来
        if (!ipeImgCheckPreview(currentIdx)) { setStatus("回复已变，请重新提取", "#c9a227"); return; }
        var r = reinjectDescToMessage(currentIdx);
        var nm = String((ipeGetActiveTemplateItem() || {}).name || "");
        if (r.injected) {
            setStatus("已按「" + nm + "」重新注入第 " + (r.idx + 1) + " 楼 ✓" + (r.replaced ? "（旧的那块已替换）" : ""), "#6ec577");
            var ball=q("#ipe-chat-quick-entry"); if(ball) ball.classList.remove("has-result");
            console.log("[IPE] 换画风重注入 #" + r.idx);
        } else {
            setStatus("这楼已经是「" + nm + "」的注入，没变", "#6ec577");
        }
    } catch(e){ console.error("[IPE]", e); setStatus("重注入失败: " + e.message, "#d4726a"); }
}

/* 2.27.8 开场白：开新聊天（或者打开只有开场白的聊天）时，酒馆把开场白当新楼发「收到新楼」，type = first_message，
   以前一律自动提取出图。老酒馆不带 type：第一条用户消息之前的 AI 楼算开场白（群聊会有好几条）。
   带了 type 就只认 first_message——开场白后面没发话、直接让 AI 往下写的那楼是新写的，照常出图。 */
function ipeIsGreetingFloor(idx, type) {
    if (type != null && String(type) !== "") return String(type) === "first_message";
    var chat = []; try { chat = ctx().chat || []; } catch(e) {}
    var i = Number(idx);
    if (!Number.isFinite(i) || i < 0 || !chat[i] || chat[i].is_user) return false;
    for (var k = 0; k < i; k++) if (chat[k] && chat[k].is_user) return false;
    return true;
}
function ipeGreetingRefreshUI() {
    ["ipe-auto-greeting", "iped-auto-greeting"].forEach(function(id){ var el = q("#" + id); if (el) el.checked = cfg().imgAutoGreeting !== false; });
}
function ipeGreetingBindUI() {
    ["ipe-auto-greeting", "iped-auto-greeting"].forEach(function(id){
        var el = q("#" + id); if (!el || el.__ipeBound) return; el.__ipeBound = true;
        el.addEventListener("change", function(){
            save("imgAutoGreeting", !!el.checked); ipeGreetingRefreshUI();
            setStatus(el.checked ? "开场白也自动出图：开新聊天时开场白照常自动提取" : "开场白不自动出图了：开新聊天时开场白不提取，要图点「手动提取」", "#6ec577");
        });
    });
    ipeGreetingRefreshUI();
}

/* 2.28.10 自动提取（浮窗右上角那个小开关、抽屉里「自动提取」那个勾）关着时，以前收到新楼一声不吭，
   状态行一直停在「等待新消息…」，看着像在等，其实是开关关了。现在关着就直说。
   不弹窗，只是生图页那行小字：只挂账、不用生图的人碰不到它。这个开关只管生图，挂账有自己的「自动挂账」。 */
var IPE_AUTO_OFF_TEXT = "自动提取关着：收到新楼不会自动出图，要图点「手动提取」（只管生图，挂账不受影响）";
function ipeIdleStatusText() { return cfg().enabled ? "等待新消息…" : IPE_AUTO_OFF_TEXT; }

/* ============================================================
   2.29.10 生图这边记在内存里的东西认聊天
   「正在弄哪一楼」（currentIdx）、预览框、排着的自动提取、等着的自动重试、在路上的请求，都是某一个聊天的。
   以前换聊天不清：A 卡玩到一半去 B 卡跑了七八十楼再回来，记着的还是 B 卡的第 80 楼——A 卡没这么多楼，
   「重新生成」一声不吭就退出，「换画风重注入」报找不到楼；A 卡楼更多的话更糟，提的是 A 卡第 80 楼。只有新跑一楼才重新定位。
   排着的自动提取、在路上的请求也一样：回来时按楼号贴，贴的是新聊天的楼。
   现在认聊天（卡 + 聊天名）：换了就全部作废，按钮重新盯这个聊天最后一条 AI 楼。不只靠换聊天事件，每个入口用之前都核一遍。
   同一个聊天重新载入（没换卡）不算换，什么都不动。
   ============================================================ */
var ipeImgChatSeen = null;
// 酒馆在同一聊天重新加载时也发 CHAT_CHANGED。只在真正离开聊天时递增，来回切换仍会作废。
var ipeImgPreviewInput = null, ipeImgEpoch = 0;
function ipeImgTarget(floor) {
    var m = (ctx().chat || [])[floor - 1];
    return m ? {chat:ipeChatKey(), epoch:ipeImgEpoch, floor:floor, msg:m, swipe:m.swipe_id, text:String(m.mes || "")} : null;
}
/* 小手机会在原图标记后回填本地地址。只接受从无到有的变化，已有链接、文字和顺序都要保留。
   聊天行回填时还会把半角冒号、时间和图片标签统一成标准写法。 */
function ipeImgPhoneLine(before, after, phone) {
    var token = /[[【][ \t]*(?:(图片|照片|image|表情包|表情|sticker)[ \t]*[:：]|(Pic)[ \t]*[|｜])[ \t]*([^\]】\r\n]+?)[ \t]*[\]】](?:\(([^()\r\n]*)\))?/gi;
    var link = /^\(\/?[^/\\:?#()\s][^\\:?#()\s]*\.(?:png|jpe?g|webp|gif)\)/i;
    var pos = 0, out = 0, added = false;
    for (var hit of before.matchAll(token)) {
        var prefix = before.slice(pos, hit.index);
        pos = hit.index + hit[0].length;
        if (after.startsWith(prefix + hit[0], out) && (hit[4] != null || after[out + prefix.length + hit[0].length] !== "(")) {
            out += prefix.length + hit[0].length;
            continue;
        }
        if (hit[4] != null || (!phone && !hit[2]) || !hit[3].trim()) return false;
        var marker = hit[2] ? "[Pic|" : /^(表情包|表情|sticker)$/i.test(hit[1]) ? "[表情包：" : "[图片：";
        marker += hit[3].trim() + "]";
        if (!after.startsWith(prefix + marker, out) && phone && !hit[2] && !out && !before.slice(pos).trim()) {
            var msg = prefix.match(/^\s*(?:[[【]\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*[\]】]\s*)?([^:：]{1,24}?)\s*[:：]\s*$/);
            if (!msg) return false;
            prefix = (msg[1] ? "[" + msg[1].padStart(2,"0") + ":" + msg[2] + "] " : "") + msg[3].trim() + "：";
            pos = before.length;
        }
        if (!after.startsWith(prefix + marker, out)) return false;
        out += prefix.length + marker.length;
        var url = after.slice(out).match(link);
        if (!url || url[0].includes("..")) return false;
        out += url[0].length;
        added = true;
    }
    return added && before.slice(pos) === after.slice(out);
}

function ipeImgSameSource(before, after) {
    if (before === after) return true;
    if (!after.includes("](")) return false;
    var blocks = /<(phone|weibo|hot|moments|sms|xhs|forum|lock|douyin|mail|takeout|douban|alipay)\b[^>]*>([\s\S]*?)(<\/\1\s*>)/gi;
    var pos = 0, out = 0;
    for (var block of before.matchAll(blocks)) {
        var end = block.index + block[0].length;
        var prefix = before.slice(pos, end - block[3].length - block[2].length);
        if (!after.startsWith(prefix, out)) return false;
        out += prefix.length;
        var close = after.indexOf(block[3], out);
        if (close < 0) return false;
        var oldLines = block[2].split("\n"), lines = after.slice(out, close).split("\n");
        if (oldLines.length !== lines.length) return false;
        for (var i = 0; i < lines.length; i++) {
            if (oldLines[i] !== lines[i] && !ipeImgPhoneLine(oldLines[i], lines[i], block[1].toLowerCase() === "phone")) return false;
        }
        pos = end;
        out = close + block[3].length;
    }
    return before.slice(pos) === after.slice(out);
}

function ipeImgCurrent(input) {
    if (!input || input.epoch !== ipeImgEpoch || input.chat !== ipeChatKey()) return false;
    var m = (ctx().chat || [])[input.floor - 1];
    return m === input.msg && !m.is_user && m.is_system !== true && m.swipe_id === input.swipe && ipeImgSameSource(input.text, String(m.mes || ""));
}
function ipeImgCheckPreview(idx) {
    if (!ipeImgPreviewInput) return true;
    if (ipeImgCurrent(ipeImgPreviewInput)) return idx == null || idx + 1 === ipeImgPreviewInput.floor;
    ipeImgPreviewInput = null; ipeLastShot = null;
    currentDesc = ""; ipeImgLayersFresh = false;
    setPreview(""); ipeImgSetLayerBoxes({});
    setBtns(true, false);
    return false;
}
function ipeImgChatGuard() {
    var k = ipeChatKey();
    if (ipeImgChatSeen === null) { ipeImgChatSeen = k; return false; }
    if (k === ipeImgChatSeen) return false;
    ipeImgChatSeen = k;
    ipeImgEpoch++;
    var studio = q("#ipe-studio"); if (studio) studio.remove();
    ipeImgPreviewInput = null; ipeLastShot = null;
    try { ipeLog("系统", "换了聊天：" + ipeLedgerChatLabel() + "（生图记着的楼号、预览框、排着的自动提取作废）"); } catch(eLg) {}
    currentIdx = -1; currentDesc = ""; pendingAutoIdx = -1;
    if (autoTimer) { try { clearTimeout(autoTimer); } catch(e) {} autoTimer = null; }
    ipeClearApiRetry();
    ipeImgLayersFresh = false;
    if (processing && ipeAbortController) { try { ipeAbortController.abort(); } catch(eA) {} }   // 在路上的那份回来也没处贴，直接掐掉
    try { setPreview(""); } catch(eP) {}
    try { ipeImgRefreshLayerUI(); } catch(eL) {}
    try { var ball = q("#ipe-chat-quick-entry"); if (ball) ball.classList.remove("has-result"); } catch(eB) {}
    setBtns(true, false);
    setStatus(ipeIdleStatusText(), "");
    return true;
}
function ipeImgIdxAlive(i) {
    try { var m = (ctx().chat || [])[i]; return !!m && !m.is_user && m.is_system !== true; } catch(e) { return false; }
}
/* 记着的那楼没了（删过楼）：预览框里是它的，不能贴给别的楼 */
function ipeImgDropIdx() {
    ipeImgPreviewInput = null; ipeLastShot = null;
    currentIdx = -1; currentDesc = ""; ipeImgLayersFresh = false;
    try { setPreview(""); } catch(e) {}
    try { ipeImgUndoRefreshUI(); } catch(eU) {}
}
/* 现在该弄哪一楼：记着的那楼还在、还是 AI 楼就用它；不在了就改盯最后一条 AI 楼。-1 = 没有可读的正文 */
function ipeImgTargetIdx() {
    ipeImgChatGuard();
    if (currentIdx >= 0 && ipeImgIdxAlive(currentIdx)) return currentIdx;
    if (currentIdx >= 0) ipeImgDropIdx();
    try { var ch = ctx().chat || []; for (var i = ch.length - 1; i >= 0; i--) { if (ipeImgIdxAlive(i)) { currentIdx = i; break; } } } catch(e0) {}
    return currentIdx;
}

function onMsgReceived(idx, type) {
    try {
        ipeImgChatGuard();
        var chat = ctx().chat || [];
        var i = Number(idx);
        var msg = (Number.isFinite(i) && i >= 0) ? chat[i] : null;
        ipeLog("生图", "收到新楼：酒馆 #" + idx + (type ? "（" + type + "）" : ""));
        if (msg && msg.is_user) { ipeLog("生图", "酒馆 #" + i + " 是你发的楼，不提取"); return; }               // 酒馆明确点名 user 楼：不提取，维持原行为
        if (!msg) {
            // 有的酒馆/套壳发事件不带楼号（或带的不是数字）——参数靠不住就自己找最后一条 AI 楼
            i = -1;
            for (var k = chat.length - 1; k >= 0; k--) {
                var m = chat[k];
                if (m && !m.is_user && m.is_system !== true) { i = k; msg = m; break; }   // 2.27.6 空回也认这楼（到点再看写没写完），不往回找上一楼
            }
            if (i < 0 || !msg) { ipeLog("生图", "这个聊天里没找到 AI 楼，没提取"); return; }
            try { console.log("[IPE] 生图：事件没带楼号（收到:", idx, "），已自行定位第", i + 1, "楼"); } catch(eLg) {}
        }
        if (!cfg().enabled) {
            setStatus("自动提取关着，第 " + (i + 1) + " 楼没提取：要图点「手动提取」，要自动出图把浮窗右上角的小开关打开（只管生图，挂账不受影响）", "#888");
            return;
        }
        if (cfg().imgAutoGreeting === false && ipeIsGreetingFloor(i, type)) {
            setStatus("第 " + (i + 1) + " 楼是开场白，「开场白也自动出图」关着，这楼不自动提取；要图点「手动提取」", "#c9a227");
            return;
        }

        pendingAutoIdx = i;
        currentIdx = i;

        if (autoTimer) clearTimeout(autoTimer);

        var delay = Number(cfg().autoInjectDelay || 1800);
        if (delay < 500) delay = 500;

        autoTimer = setTimeout(function() {
            runPendingAutoExtract();
        }, delay);

        setStatus("已捕捉新正文，等待自动提取…", "#6ec577");
    } catch(e){ ipeLog("生图", "收到新楼时出错：" + ((e && e.message) || e)); }
}

function runPendingAutoExtract() {
    ipeImgChatGuard();   // 2.29.10 等的这会儿换了聊天：排着的那楼是上一个聊天的，作废
    if (pendingAutoIdx < 0) return;

    if (processing) {
        setTimeout(runPendingAutoExtract, 1200);
        return;
    }

    try {
        var idx = pendingAutoIdx;
        pendingAutoIdx = -1;

        var msg = ctx().chat[idx];
        if (!msg || msg.is_user) { ipeLog("生图", "排着的自动提取取消：酒馆 #" + idx + (msg ? " 是你发的楼" : " 已经不在了")); return; }
        var unfinished = ipeFloorUnfinished(msg, idx);   // 2.27.6 空回 / 没写完的楼不提取、不注入
        if (unfinished) {
            setStatus("第 " + (idx + 1) + " 楼" + unfinished + "，自动提取先不跑；重 roll 或点「继续」写完，收到新楼会照常提取。这楼其实写完了的话，点「手动提取」", "#c9a227");
            return;
        }

        currentIdx = idx;
        runExtract(msg.mes, "", !!cfg().autoInject, idx);
    } catch(e) {
        setStatus("自动提取失败：" + e.message, "#d4726a");
    }
}

async function onExtract() {
    if (processing) return;
    ipeImgChatGuard();
    try {
        var chat=ctx().chat; if(!chat||!chat.length){setStatus("无法读取","#d4726a");return;}
        for(var i=chat.length-1;i>=0;i--){if(!chat[i].is_user){currentIdx=i;await runExtract(chat[i].mes, "", false, i);return;}}
        setStatus("未找到 AI 消息","#d4726a");
    } catch(e){setStatus("错误: "+e.message,"#d4726a");}
}

/* ============================================================
   🐣 新手三步引导卡（2.44.0）
   头一回装上，面板里几十个格子，不知道从哪下手；README 的上手指南在仓库里，手机上没人去翻。
   还没连过副 AI 的人，生图页最上面（小面板、抽屉都有）摆一张小卡，三步：
     ① 连上副 AI（填地址、选了模型）  ② 测试连接成功  ③ 打开自动提取 + 自动注入
   每步一颗按钮，点了直接带过去 / 替你做；做完的打勾。三步都好了，卡自己消失，以后不再出现；不想要随时点 × 关掉。
   老用户看不到：这一版头一回载入时，已经填过接口的直接记成「不用了」。
   记在设置里（guideState、guideTested），不占聊天数据。
   ============================================================ */
var IPE_GUIDE_WATCH = { apiEndpoint: 1, apiKey: 1, model: 1, enabled: 1, autoInject: 1, guideTested: 1, guideState: 1 };
var ipeGuideTimer = null;
function ipeGuideLater() {
    if (ipeGuideTimer) return;
    ipeGuideTimer = setTimeout(function(){ ipeGuideTimer = null; try { ipeGuideRefresh(); } catch(e) {} }, 0);
}
function ipeGuideSteps() {
    var c = cfg();
    return [
        { key: "api",  done: !!(String(c.apiEndpoint || "").trim() && String(c.model || "").trim()),
          text: "连上副 AI：填 API 地址和密钥，点「加载模型」选一个", doneText: "副 AI 连上了", go: "去填" },
        { key: "test", done: c.guideTested === true,
          text: "测试连接：看这套接口通不通", doneText: "测试连接通过", go: "测一下" },
        { key: "auto", done: c.enabled === true && c.autoInject === true,
          text: "打开自动：以后每来一楼自己提取、自己贴回楼里", doneText: "自动提取、自动注入都开着", go: "打开" }
    ];
}
/* 头一回载入时定：已经填过接口的是老用户，不摆 */
function ipeGuideInit() {
    var c = cfg();
    if (!c.guideState) {
        var veteran = !!(String(c.apiEndpoint || "").trim() || String(c.apiKey || "").trim() || String(c.model || "").trim());
        save("guideState", veteran ? "done" : "show");
    }
    ipeGuideRefresh();
}
function ipeGuideEnsure(p) {
    var el = q("#" + p + "-guide"); if (el) return el;
    var d = ipeRootDocument(), host, before;
    if (p === "ipe") { host = q("#ipe-panel .ipe-sections"); before = host ? host.firstChild : null; }
    else { host = q('#ipe-drawer [data-ipe-tab="image"]'); before = host ? host.firstChild : null; }
    if (!host) return null;
    /* 用 section 不用 div：面板的卡片是按「第几个 div」隔一张换一种颜色的，多塞一个 div 会把所有卡的颜色错开一位 */
    el = d.createElement("section"); el.id = p + "-guide"; el.className = "ipe-guide"; el.style.display = "none";
    var head = d.createElement("div"); head.className = "ipe-guide-head"; head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px";
    var tt = d.createElement("span"); tt.className = "ipe-guide-title"; tt.textContent = "🐣 第一次用？三步就能出提示词";
    var x = d.createElement("button"); x.type = "button"; x.className = "ipe-guide-close"; x.textContent = "×"; x.title = "不用了，关掉这张卡"; x.setAttribute("aria-label", x.title);
    head.appendChild(tt); head.appendChild(x); el.appendChild(head);
    ["api", "test", "auto"].forEach(function(k, i){
        var row = d.createElement("div"); row.className = "ipe-guide-step"; row.setAttribute("data-step", k); row.style.cssText = "display:flex;align-items:center;gap:9px";
        var num = d.createElement("span"); num.className = "ipe-guide-num"; num.textContent = String(i + 1);
        var tx = d.createElement("span"); tx.className = "ipe-guide-text"; tx.style.cssText = "flex:1 1 auto;min-width:0";
        var b = d.createElement("button"); b.type = "button"; b.className = (p === "ipe" ? "ipe-btn" : "menu_button") + " ipe-guide-go"; b.style.cssText = "flex:0 0 auto";
        row.appendChild(num); row.appendChild(tx); row.appendChild(b); el.appendChild(row);
    });
    var foot = d.createElement("div"); foot.className = "ipe-guide-foot" + (p === "ipe" ? " ipe-hint" : "");
    foot.textContent = "三步都好了，这张卡自己消失。想每次自己看过再贴？第 ③ 步可以不做，点右上角 × 关掉就行。真正出图的是你另装的生图插件，小海螺只管把正文变成提示词贴回楼里。";
    el.appendChild(foot);
    host.insertBefore(el, before);
    el.addEventListener("click", function(ev){
        var t = ev.target; if (!t || !t.closest) return;
        if (t.closest(".ipe-guide-close")) { ipeGuideClose(); return; }
        var b = t.closest(".ipe-guide-go");
        if (b) ipeGuideGo(b.parentElement.getAttribute("data-step"), p);
    });
    return el;
}
function ipeGuideRefresh() {
    var c = cfg(), steps = ipeGuideSteps();
    if (c.guideState === "show" && steps.every(function(x){ return x.done; })) {
        save("guideState", "done");
        setStatus("三步都好了 🎉 以后每来一楼自动提取、自动贴回楼里；想自己把关就把「自动注入」关掉", "#6ec577");
    }
    var show = cfg().guideState === "show", next = "";
    steps.forEach(function(x){ if (!next && !x.done) next = x.key; });
    ["ipe", "iped"].forEach(function(p){
        var el = show ? ipeGuideEnsure(p) : q("#" + p + "-guide");
        if (!el) return;
        el.style.display = show ? "" : "none";
        if (!show) return;
        steps.forEach(function(x, i){
            var row = el.querySelector('[data-step="' + x.key + '"]'); if (!row) return;
            row.classList.toggle("ipe-guide-done", x.done); row.classList.toggle("ipe-guide-next", x.key === next);
            row.querySelector(".ipe-guide-num").textContent = x.done ? "✓" : String(i + 1);
            row.querySelector(".ipe-guide-text").textContent = x.done ? x.doneText : x.text;
            var b = row.querySelector(".ipe-guide-go");
            b.textContent = x.go; b.style.display = x.done ? "none" : "";
            if (p === "ipe") b.classList.toggle("ipe-btn-primary", x.key === next);
        });
    });
}
function ipeGuideClose() {
    save("guideState", "done");
    try { ipeGuideRefresh(); } catch(e) {}
    setStatus("引导卡关掉了，不会再出现。想看每个按钮是干什么的：仓库说明里有上手指南", "#6ec577");
}
function ipeGuideGo(step, p) {
    p = p === "iped" ? "iped" : "ipe";
    var steps = ipeGuideSteps(), apiDone = steps[0].done;
    if (step === "api" || (step === "test" && !apiDone)) {
        ipeJumpToEl(q("#" + p + "-api-endpoint"));
        setStatus(step === "test" ? "先把第 ① 步做了：填好 API 地址和密钥，点「加载模型」选一个，再来测" : "在这儿填 API 地址和密钥，然后点「加载模型」选一个", "#c9a227");
        return;
    }
    if (step === "test") {
        ipeJumpToEl(q("#" + p + "-btn-test"));
        return testConnection();
    }
    if (step === "auto") {
        ["enabled", "auto-inject"].forEach(function(k){
            var cb = q("#" + p + "-" + k) || q("#ipe-" + k) || q("#iped-" + k);
            if (cb && !cb.checked) { cb.checked = true; try { cb.dispatchEvent(new Event("change", { bubbles: true })); } catch(e) {} }
        });
        if (cfg().enabled !== true) save("enabled", true);         // 页面上没找到那两个开关也照样打开
        if (cfg().autoInject !== true) save("autoInject", true);
        try { ipeGuideRefresh(); } catch(e2) {}
    }
}

/* ============================================================
   ↩ 生图的后悔药（2.42.0）
   「重新生成」一点，这楼原来那段就被新的换掉了；新的不如旧的，旧的已经找不回来。
   现在每次提取成功都记一笔，同一楼留最近三次（现在这次 + 之前两次）。主按钮下面多一小排「这楼之前的结果」，
   点哪次换回哪次：预览框、五层框一起换回去；楼里已经贴着一段的，那一段也直接换回去。换回去以后，被换下的那次还留着，能再换回来。
   体积：只留最近动过的三楼（最多九段描述，几 KB），存聊天数据（chat_metadata），Safari 切后台重载也在；分层的只存五层，不再另存一份整段。
   认楼不认楼号：记的时候带上这楼正文的指纹（不算楼尾生图段）和第几条回复；删过楼、重 roll 过、正文改过，旧记录就不算这楼的了。
   ============================================================ */
var IPE_IMG_UNDO_META_KEY = "ipe_img_undo_v1";
var IPE_IMG_UNDO_KEEP = 3, IPE_IMG_UNDO_FLOORS = 3;
var ipeImgSigCache = null;
function ipeImgUndoSig(idx) {
    try {
        var m = (ctx().chat || [])[idx]; if (!m) return "";
        var c = ipeImgSigCache;
        if (c && c.text === m.mes && c.swipe === m.swipe_id) return c.sig;
        var sig = ipeLedgerTextSig(m.mes) + "|" + (m.swipe_id == null ? "" : m.swipe_id);
        ipeImgSigCache = { text: m.mes, swipe: m.swipe_id, sig: sig };
        return sig;
    } catch(e) { return ""; }
}
function ipeImgUndoDesc(it) { return it ? String(it.l ? ipeImgJoinLayers(it.l) : (it.d || "")).trim() : ""; }
function ipeImgUndoItem(desc, layers, at) {
    var it = { at: at };
    if (layers && ipeImgJoinLayers(layers)) {
        it.l = {}; IPE_IMG_LAYERS.forEach(function(l){ var v = String(layers[l] || "").trim(); if (v) it.l[l] = v; });
        if (Number(layers.envFloor)) it.ef = Number(layers.envFloor);
        if (Number(layers.moodFloor)) it.mf = Number(layers.moodFloor);
    } else it.d = String(desc || "").trim();
    return it;
}
/* 这一楼留着的几次，最新的在前；指纹对不上（不是这楼了）就当没有 */
function ipeImgUndoList(idx) {
    try {
        var root = ipeMetaRoot(), v = root && root[IPE_IMG_UNDO_META_KEY], f = v && v.floors && v.floors[String(idx + 1)];
        if (!f || !Array.isArray(f.items) || f.sig !== ipeImgUndoSig(idx)) return [];
        return f.items;
    } catch(e) { return []; }
}
function ipeImgUndoPush(idx, desc, layers, stamp, knownSig) {
    try {
        idx = Number(idx); desc = String(desc || "").trim();
        var root = ipeMetaRoot(), msg = (ctx().chat || [])[idx];
        if (!root || !msg || !desc) return false;
        var v = root[IPE_IMG_UNDO_META_KEY];
        if (!v || typeof v !== "object" || !v.floors || typeof v.floors !== "object") v = root[IPE_IMG_UNDO_META_KEY] = { floors: {} };
        var k = String(idx + 1), sig = knownSig || ipeImgUndoSig(idx), f = v.floors[k];
        if (!f || f.sig !== sig || !Array.isArray(f.items)) f = v.floors[k] = { sig: sig, items: [] };
        if (!f.items.length) {
            /* 头一回记这楼：楼里要是已经贴着一段（以前提的、别的版本提的），先把它记成「之前那次」，不然一重新生成它就没了 */
            var rec = null; try { rec = ipeInjectRecord(msg); } catch(eR) {}
            if (rec && String(rec.desc || "").trim() && String(rec.desc).trim() !== desc) f.items.push(ipeImgUndoItem(rec.desc, rec.layers, 0));
        }
        var hit = -1;
        f.items.forEach(function(it, i){ if (ipeImgUndoDesc(it) === desc) hit = i; });
        var item = hit >= 0 ? f.items.splice(hit, 1)[0] : ipeImgUndoItem(desc, layers, Date.now());   // 一字不差的不重复存，提到最前
        if (stamp) { item.t = stamp.t; item.c = stamp.c; }   // 2.50.0 盲盒开着：记下这次用的画风、公共块，换回来时一起换
        f.items.unshift(item);
        if (f.items.length > IPE_IMG_UNDO_KEEP) f.items.length = IPE_IMG_UNDO_KEEP;
        v.seq = (Number(v.seq) || 0) + 1; f.seq = v.seq;   // 哪楼最近动过：按先后编号，不按钟点（同一毫秒里连记几楼也分得清）
        var keys = Object.keys(v.floors).sort(function(a, b){ return (Number(v.floors[b].seq) || 0) - (Number(v.floors[a].seq) || 0); });
        keys.slice(IPE_IMG_UNDO_FLOORS).forEach(function(k2){ delete v.floors[k2]; });
        ipeImgUndoPersist();
        return true;
    } catch(e) { return false; }
}
/* 2.47.1 记完不单独叫存盘。单人聊天里「存元数据」= 酒馆把整份聊天再写一遍、再备份一份，
   2.42.0 每提取一次就多叫一回，正好叠在贴进楼里那一下旁边（2.27.13 费劲避开的就是这个）。
   这几条记录就在聊天数据里：贴进楼里时本来就要存一次聊天，跟着那一次一起落盘；只提取没贴的，预览框里的东西本来也只在内存里。
   群聊不一样：聊天数据记在群上，存它是一个小请求，不碰整份聊天，这种才单独存。 */
function ipeImgUndoPersist() {
    try {
        var c = ctx();
        if (c && c.groupId != null && c.groupId !== "" && c.groupId !== false && typeof c.saveMetadataDebounced === "function") c.saveMetadataDebounced();
    } catch(e) {}
}
function ipeImgUndoTime(it) {
    if (!it || !it.at) return "之前贴在楼里的";
    var t = new Date(it.at), p2 = function(n){ return (n < 10 ? "0" : "") + n; };
    return p2(t.getHours()) + ":" + p2(t.getMinutes());
}
/* 现在面板上说的是哪一楼：记着的那楼；页面刚重载、还没定位过，就看最后一条 AI 楼。只看不改。 */
function ipeImgUndoIdx() {
    try {
        if (currentIdx >= 0 && ipeImgIdxAlive(currentIdx)) return currentIdx;
        var ch = ctx().chat || [];
        for (var i = ch.length - 1; i >= 0; i--) if (ipeImgIdxAlive(i)) return i;
    } catch(e) {}
    return -1;
}
/* 换回第 n 次（0 是现在这次）。楼里贴着一段就连那段一起换；没贴过就只放进预览框，等人点「确认注入」。 */
function ipeImgUndoUse(n, idx) {
    if (processing) { setStatus("正在提取，等这次完了再换", "#c9a227"); return false; }
    ipeImgChatGuard();
    idx = typeof idx === "number" ? idx : ipeImgUndoIdx();
    var it = ipeImgUndoList(idx)[Number(n)];
    if (!it || !Number(n)) { setStatus("这楼没有留着更早的提取结果", "#c9a227"); try { ipeImgUndoRefreshUI(); } catch(e0) {} return false; }
    var layers = (it.l && ipeImgLayeredOn()) ? Object.assign({ envFloor: it.ef || idx + 1, moodFloor: it.mf || idx + 1 }, it.l) : null;
    var desc = ipeImgUndoDesc(it), when = ipeImgUndoTime(it);
    var gback = ""; try { gback = ipeGachaRestore(it); } catch(eGa) {}   // 2.50.0 那次是盲盒抽的：画风、公共块先换回当时的，再去换楼里那段
    ipeLastShot = null;
    ipeImgPreviewInput = ipeImgTarget(idx + 1);
    currentIdx = idx; currentDesc = desc; setPreview(desc);
    if (layers) { ipeImgSetLayerBoxes(layers); ipeImgLayersSave(layers, idx + 1); ipeImgLayersFresh = true; }
    else ipeImgLayersFresh = false;
    ipeImgUndoPush(idx, desc, layers);   // 提到最前；被换下的那次顺位往后，还留着
    var msg = (ctx().chat || [])[idx], ball = q("#ipe-chat-quick-entry"), had = false;
    try {   // 楼里现在是不是贴着一段：这楼记过注入，而且楼尾确实还有生图段（人手删掉了就不算）
        var ex = msg && msg.extra;
        had = !!(ex && (ex.ipe_inject_env || ex.ipe_inject_tag)) && ipeLedgerStripImageTag(String(msg.mes || "")).trim() !== String(msg.mes || "").trim();
    } catch(eH) {}
    if (had) {
        try {
            var r = reinjectDescToMessage(idx, { payload: { desc: desc, layers: layers } });
            setStatus("已换回" + (it.at ? " " + when + " 那次" : "之前贴在楼里的那段") + (r && r.injected ? "，第 " + (idx + 1) + " 楼里那段也换回去了 ✓" : "（楼里那段本来就是它）") + gback, "#6ec577");
            setBtns(true, false); if (ball) ball.classList.remove("has-result");
        } catch(e) { setStatus("换回到预览框了，但没能换掉楼里那段：" + ((e && e.message) || e), "#d4726a"); setBtns(true, true); }
    } else {
        setStatus("已换回" + (it.at ? " " + when + " 那次" : "之前那段") + "，放进预览框了；要贴进楼里点「确认注入」" + gback, "#6ec577");
        setBtns(true, true); if (ball) ball.classList.add("has-result");
    }
    try { ipeImgUndoRefreshUI(); } catch(e1) {}
    return true;
}
/* 主按钮下面那一小排：有更早的结果才露出来 */
function ipeImgUndoRefreshUI() {
    ipeImgCheckPreview();
    var idx = ipeImgUndoIdx(), items = idx >= 0 ? ipeImgUndoList(idx) : [];
    ["ipe", "iped"].forEach(function(p){
        var anchor = q("#" + p + "-btn-extract"); if (!anchor) return;
        var d = anchor.ownerDocument, row = q("#" + p + "-undo-row");
        if (!row) {
            var grid = anchor.closest(".ipe-btn-grid") || anchor.parentElement;
            row = d.createElement("div"); row.id = p + "-undo-row"; row.className = "ipe-undo-row";
            var tt = d.createElement("div"); tt.className = "ipe-undo-title" + (p === "ipe" ? " ipe-hint" : ""); if (p !== "ipe") tt.style.cssText = "color:#888;font-size:12px;margin:6px 0 2px";
            var ls = d.createElement("div"); ls.className = "ipe-undo-list"; ls.style.cssText = "display:flex;flex-direction:column;gap:6px";
            row.appendChild(tt); row.appendChild(ls);
            grid.parentNode.insertBefore(row, grid.nextSibling);
            ls.addEventListener("click", function(ev){
                var b = ev.target && ev.target.closest ? ev.target.closest("[data-undo]") : null;
                if (b) ipeImgUndoUse(Number(b.getAttribute("data-undo")), Number(row.getAttribute("data-idx")));
            });
        }
        var list = row.querySelector(".ipe-undo-list"), title = row.querySelector(".ipe-undo-title");
        list.textContent = "";
        if (items.length < 2) { row.style.display = "none"; return; }
        row.style.display = ""; row.setAttribute("data-idx", String(idx));
        title.textContent = "↩ 第 " + (idx + 1) + " 楼之前的提取结果，点一下换回去（现在这次还留着，能再换回来）：";
        items.slice(1).forEach(function(it, i){
            var b = d.createElement("button"); b.type = "button"; b.className = (p === "ipe" ? "ipe-btn" : "menu_button") + " ipe-undo-item"; b.setAttribute("data-undo", String(i + 1));
            b.style.cssText = "display:block;width:100%;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0";
            var ds = ipeImgUndoDesc(it);
            b.textContent = ipeImgUndoTime(it) + "　" + (ds.length > 40 ? ds.slice(0, 40) + "…" : ds);
            b.title = ds;
            list.appendChild(b);
        });
    });
}

async function runExtract(text, supplement, autoInjectNow, targetIdx, retryAttempt, lockOverride) {
    retryAttempt = Number(retryAttempt || 0);
    ipeImgChatGuard();   // 2.29.10 从哪个入口进来都先认一遍聊天
    if (retryAttempt === 0) ipeClearApiRetry();

    processing = true;
    var ball = q("#ipe-chat-quick-entry"); if(ball)ball.classList.add("processing");
    var startText = retryAttempt > 0 ? "正在自动重试提取…" : (ipeImgLayeredOn() ? "正在分层提取…" : "正在提取…");
    setStatus(startText,"#6ec577"); setBtns(false,false);
    var layerNote = "";
    ipeImgCheckPreview();
    targetIdx = typeof targetIdx === "number" ? targetIdx : currentIdx;
    var floorAtStart = targetIdx + 1, input = ipeImgTarget(floorAtStart), chatAtStart = ipeChatKey();   // 2.29.10 回来时聊天换了就作废
    /* 2.50.0 🎲 盲盒：头一回进来抽一次（三样都关着时这里一步都不多走）；接口报错自动重试、只重提某一层，不重抽 */
    var gachaNote = "";
    try { gachaNote = lockOverride ? "" : (retryAttempt === 0 ? ipeGachaBeforeExtract(floorAtStart) : ipeGachaRetryNote(floorAtStart)); } catch(eGa) {}
    try {
        var shot = { floor: floorAtStart };
        var desc = await callAPI(text, supplement||"", lockOverride, startText, shot);   // 2.26.0 状态行接着这句往后报进度
        if (!ipeImgCurrent(input)) throw new Error("image source changed");
        var sig = ipeImgUndoSig(targetIdx);
        var cue = "";
        if (shot.continuity || /<\s*continuity\s*>/i.test(desc)) {
            var memo = ipeCastTakeTag(desc, "continuity");
            desc = memo.s.trim();
            if (shot.continuity && memo.v && !/^(?:none|无|没有)[。.]?$/i.test(memo.v)) {
                cue = ipeImgIsNoChange(memo.v) ? shot.prev.cue : memo.v.replace(/<[^>]*>/g, "").replace(/\s+/g," ").trim().slice(0,200);
            }
        }
        var cast = ipeCastProcess(desc);
        var castPending = !!(cast && cast.block), undoLayers = null;
        if (cast) desc = cast.text;
        if (ipeImgLayeredOn()) {
            var parsed = ipeImgParseLayers(desc);
            if (parsed.found > 0) {
                var floorNo = (typeof targetIdx === "number" ? targetIdx : currentIdx) + 1;
                var locks = ipeImgLocks(lockOverride);
                var merged = ipeImgMergeLayers(parsed, shot.prev || {}, locks, floorNo);
                if (cue && cfg().imgContinuity && shot.cueEpoch === ipeCueEpoch) merged.cue = cue;
                if (cast && !(locks && locks.chars)) {
                    /* 人物锁：人物层 = 原样的外貌段 + 副 AI 写的此刻状态。锁着的人物层原样不动。
                       副 AI 这层没写，就不拿上一楼的表情顶替（那是上一楼的戏），只留外貌段。 */
                    var freshChars = String(parsed.chars || "").trim();
                    if (ipeImgIsNoChange(freshChars)) freshChars = "";
                    merged.chars = [cast.block, freshChars].filter(Boolean).join(" ");
                }
                castPending = false;
                ipeImgSetLayerBoxes(merged);
                ipeImgLayersSave(merged, floorNo, sig);
                desc = ipeImgJoinLayers(merged);
                ipeImgLayersFresh = true; undoLayers = merged;
                layerNote = merged.notes.length ? "（" + merged.notes.join("，") + "）" : "（五层齐全）";
            } else {
                ipeImgLayersFresh = false;
                layerNote = "（副 AI 没分层，按整段收下；层框未更新）";
            }
        }
        if (castPending) desc = cast.block + " " + desc;
        if (cast) { layerNote += "（" + cast.note + "）"; try { ipeCastRefreshUI(); } catch(eC) {} }
        layerNote += gachaNote;
        ipeImgPreviewInput = input;
        delete shot.prev; delete shot.cueEpoch;
        ipeLastShot = shot;
        if (!autoInjectNow) ipeShotFinish(shot,desc,undoLayers,ipeShotStyle());
        currentDesc = desc; setPreview(desc);
        try { ipeImgUndoPush(targetIdx, desc, undoLayers, ipeGachaStamp(), sig); } catch(eU) {}   // 2.42.0 后悔药：先记一笔，再去换楼里那段
        try { if (cfg().guideState === "show" && cfg().guideTested !== true) save("guideTested", true); } catch(eG) {}   // 2.44.0 真提取成功了，接口当然是通的

        if (autoInjectNow) {
            var injIdx = typeof targetIdx === "number" ? targetIdx : currentIdx;
            var replaceOld = autoInjectNow === "replace";   // 2.28.4 重新生成：先摘这楼原来那段，再贴新的，楼里只留一段
            var result = replaceOld ? reinjectDescToMessage(injIdx, { payload: ipeResolveInjectPayload(desc) })
                                    : injectDescToMessage(desc, injIdx);
            if (result && result.injected) {
                setStatus((replaceOld ? (result.replaced ? "重新生成完成，已换掉这楼原来那段 ✓" : "重新生成完成并已注入 ✓") : "提取完成并已自动注入 ✓") + layerNote,"#6ec577");
                setBtns(true,false);   // 2.28.4 注入完「重新生成」还能点，不满意直接再来
                var s1=q("#ipe-supplement"),s2=q("#iped-supplement");
                if(s1)s1.value=""; if(s2)s2.value="";
                if(ball) ball.classList.remove("has-result");
            } else {
                setStatus((replaceOld ? "重新生成完成：跟这楼原来那段一字不差，楼里没动" : "提取完成，跳过自动注入（可能已注入）") + layerNote,"#6ec577");
                setBtns(true,true);
                if(ball) ball.classList.add("has-result");
            }
        } else {
            setStatus("提取完成 — 可编辑后确认注入" + layerNote,"#6ec577");
            setBtns(true,true);
            if(ball) ball.classList.add("has-result");
        }

        if(ball){ball.classList.remove("processing");}
        try { ipeImgUndoRefreshUI(); } catch(eUR) {}
        var s=q("#ipe-section-preview"); if(s){ s.classList.remove("collapsed"); var header=s.querySelector(".ipe-section-header"); if(header)header.setAttribute("aria-expanded", "true"); }
    } catch(e) {
        if (ipeChatKey() !== chatAtStart) {
            // 2.29.10 提取在路上人换了聊天：那份是上一个聊天的，不贴、不进预览框、不重试
            ipeImgChatGuard();
            setStatus("换了聊天：上一个聊天第 " + floorAtStart + " 楼的提取作废了，没注入", "#c9a227");
            setBtns(true,false); if(ball)ball.classList.remove("processing");
        } else if (!ipeImgCurrent(input)) {
            ipeImgCheckPreview();
            setStatus("第 " + floorAtStart + " 楼已换回复、改动或删除，旧结果已丢弃。", "#c9a227");
            setBtns(true,false); if(ball)ball.classList.remove("processing");
        } else {
        console.error("[IPE]",e);
        var userAbort = e && e.name === "AbortError" && ipeUserAbortRequested;
        var msg = userAbort ? "请求已被打断" : ipeErrorText(e);
        setStatus("失败: "+msg,"#d4726a");
        setBtns(true,false); if(ball)ball.classList.remove("processing");

        if (ipeShouldRetryApiError(e, userAbort)) {
            ipeScheduleApiRetry(text, supplement || "", autoInjectNow, targetIdx, retryAttempt, msg, lockOverride, e);   // 2.28.4 原样带过去：重试也按「换掉原来那段」
        }
        }
    }
    ipeAbortController = null;
    ipeUserAbortRequested = false;
    ipeSetStopButtonsState(false);
    processing = false;
}

/* 2.28.4 重新生成（自动注入）：重提这一楼，提完直接换掉楼尾原来那段 <draw>（没有就贴上），不用再点「确认注入」。
   以前提完只放进预览框，跟「手动提取」没两样。还没提取过（页面刚重新载入）就盯最后一条 AI 楼。 */
async function onReroll() {
    if (processing) return;
    if (ipeImgTargetIdx() < 0) { setStatus("没找到可读的正文", "#d4726a"); return; }   // 2.29.10 记着的楼不是这个聊天的 / 已经删了：改盯最后一条 AI 楼
    try{var msg=ctx().chat[currentIdx];if(!msg)return;
    var sup=q("#ipe-supplement");var supd=q("#iped-supplement");
    await runExtract(msg.mes,(sup&&sup.value)||(supd&&supd.value)||"", "replace", currentIdx);}catch(e){ ipeLog("生图", "重新生成出错：" + ((e && e.message) || e)); }
}

async function onRerollLayer(layer) {
    if (processing) return;
    if (!ipeImgLayeredOn()) { setStatus("先打开「分层提取」", "#c9a227"); return; }
    if (ipeImgTargetIdx() < 0) { setStatus("没找到可读的正文", "#d4726a"); return; }   // 还没提取过 / 记着的楼不在了：盯最后一条 AI 楼
    try {
        var msg = ctx().chat[currentIdx]; if (!msg) return;
        var ov = {}; IPE_IMG_LAYERS.forEach(function(x){ ov[x] = x !== layer; });   // 其余三层临时锁定
        var sup = q("#ipe-supplement"), supd = q("#iped-supplement");
        setStatus("只重摇" + IPE_IMG_LAYER_LABEL[layer] + "层，其余各层锁定…", "#6ec577");
        await runExtract(msg.mes, (sup && sup.value) || (supd && supd.value) || "", false, currentIdx, 0, ov);
    } catch(e) {}
}

function onInject() {
    ipeImgChatGuard();
    if (!ipeImgCheckPreview(currentIdx)) { setStatus("回复已变，请重新提取", "#c9a227"); return; }
    if(currentIdx<0) { setStatus("预览框里没有这个聊天的提取结果：先点「手动提取」或「重新生成」", "#c9a227"); return; }
    try {
        var result = injectDescToMessage("", currentIdx);
        if (result && result.injected) {
            setStatus("已注入 ✓","#6ec577"); setBtns(true,false);   // 2.28.4 不满意还能点「重新生成」直接换掉
            var ball=q("#ipe-chat-quick-entry"); if(ball)ball.classList.remove("has-result");
            var s1=q("#ipe-supplement"),s2=q("#iped-supplement");
            if(s1)s1.value=""; if(s2)s2.value="";
            console.log("[IPE] 注入 #"+currentIdx);
        } else {
            setStatus("已存在相同注入，跳过","#6ec577");
        }
    } catch(e){console.error("[IPE]",e);setStatus("注入失败: "+e.message,"#d4726a");}
}

function init() {
    if (initialized) return;
    try { loadSettings(); createUI(); ipeRemoveOldFloatingBits(); ipeEnsureQuickButtonLater(); initialized=true; try { ipeImgChatSeen = ipeChatKey(); } catch(eK) {} try { ipeCardLockSync(true); } catch(eCL) {} try { ipeGuideInit(); } catch(eGd) {} try { if (ipeCommonMigrate()) ipeRefreshCommonEditors(); } catch(eCm) {} ipeLog("系统", "小海螺 v" + IPE_VERSION + " 载入（页面打开或重新载入）"); console.log("[IPE] ✓ 已加载"); }
    catch(e) { console.error("[IPE] 初始化失败:",e); }
}

function waitAndInit() {
    if (typeof SillyTavern === "undefined" || !SillyTavern.getContext) {
        setTimeout(waitAndInit, 300); return;
    }
    try {
        var c = SillyTavern.getContext();
        c.eventSource.on(c.event_types.APP_READY, function(){ setTimeout(init, 100); });
    } catch(e) { setTimeout(init, 2000); }
}

waitAndInit();

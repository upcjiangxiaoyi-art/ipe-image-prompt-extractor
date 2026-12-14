// 用仓库自带的假酒馆，控制副 AI 回复到达的时机。全程无外部请求。
const fs = require("node:fs");
const assert = require("node:assert/strict");
const test = require("node:test");
const fixture = fs.readFileSync(__dirname + "/ledger.test.js", "utf8").split("\nconsole.log(")[0];
const boot = new Function("require", "__dirname", fixture + "\nreturn boot;")(require, __dirname);
const source = "<content>钟由时一个人在练习室。</content>";
const other = "<content>他走出机场。</content>";
const layers = "<camera>close</camera><env>practice room</env><mood>dim</mood><chars>钟由时 alone.</chars><pose>Looking down at a text from 苑无忧.</pose><cast>钟由时</cast>";
const anchors = "【钟由时】\n外貌: blue hair\n别名: 苏打, SODA\n【苑无忧】\n外貌: black hair";
const response = content => ({ok:true,status:200,text:async()=>JSON.stringify({choices:[{message:{content}}]})});
function drawer(w) {
    w.document.body.insertAdjacentHTML("beforeend", '<div id="extensions_settings2"></div>');
    w.jQuery=sel=>{
        const el=w.document.querySelector(sel);
        return {length:el?1:0,append:html=>el.insertAdjacentHTML("beforeend",html)};
    };
    w.eval("createDrawer();ipeArrangeUI();bindAll();ipeImgBindLayerUI();ipeImgRefreshLayerUI()");
    w.jQuery=undefined;
}
function setup(t, count=10) {
    const {w,tavern,F}=boot(count);
    t.after(()=>w.close());
    const st=tavern.extensionSettings[F("EXT_NAME")];
    Object.assign(st,{apiEndpoint:"http://x.test/v1",apiKey:"DO_NOT_KEEP",model:"gpt-4.1",imgLayered:true,imgCastLock:true,
        anchorPresetsJson:JSON.stringify([{id:"a",name:"甜牙",value:anchors}]),activeAnchorPreset:"a"});
    const m=tavern.chat[9];
    Object.assign(m,{mes:source,swipe_id:0,swipes:[source,other]});
    const calls=[];
    let next=layers;
    w.fetch=async (url,opt)=>{calls.push(JSON.parse(opt.body));return response(await next);};
    const run=(answer=layers, inject=false,i=9)=>{next=answer;return F("runExtract")(tavern.chat[i].mes,"",inject,i);};
    const swipe=()=>{m.swipe_id=1;m.mes=other;};
    return {w,tavern,st,F,m,run,calls,swipe,fn:n=>w.eval(n),el:id=>w.document.getElementById(id)};
}

test("无正文标签或正文标签留空，生图、挂账都剥掉隐藏块",t=>{
    const {fn,st}=setup(t);
    for(const tag of ["content",""]) for(const text of ["<think>HIDDEN</think>练习室","练习室<THINKING a='1'>HIDDEN</THINKING>","练习室<think>HIDDEN"]){
        st.bodyTag=tag;
        for(const v of [fn("buildVisionUserPrompt")(text,""),fn("ipeLedgerBuildUser")(text,"",10,true)]){
            assert.ok(v.includes("练习室"));assert.ok(!v.includes("HIDDEN"));
        }
    }
});
test("名单优先，手机里提到的名字与空镜里的苏打都不增加入镜人",async t=>{
    const {run,el,fn}=setup(t);
    await run();
    const pv=()=>el("ipe-preview-text").value;
    assert.ok(pv().includes("blue hair"));assert.ok(!pv().includes("black hair"));
    for(const body of ["A can of soda.","一杯苏打水"]) {
        await run("<env>"+body+"</env><chars>NONE</chars><cast>NONE</cast>");
        assert.ok(!pv().includes("blue hair"));
    }
    const names=(cast,text)=>Array.from(fn("ipeCastResolve")(fn("ipeCastCards")(),cast,text),c=>c.name);
    assert.deepEqual(names(null,"<pose>call from 苑无忧</pose><chars>苏打</chars>"),["钟由时"]);
    assert.deepEqual(names("NONE","A can of soda on the table."),[]);
    assert.deepEqual(names("NONE","一瓶苏打水"),[]);
    assert.deepEqual(names(null,"钟由时 reading a message from 苑无忧."),["钟由时"]);
    assert.deepEqual(names("SODA,苑无忧","two people"),["钟由时","苑无忧"]);
});
const phoneText = source + '\n<phone app="微信" contact="斯长留">\n[9:03] 斯长留: [照片:小猫]\n斯长留：[表情包：眨眼]\n</phone>';
const phoneFilled = phoneText.replace("[9:03] 斯长留: [照片:小猫]", "[09:03] 斯长留：[图片：小猫](/user/images/猫/phone_1.png)")
    .replace("[表情包：眨眼]", "[表情包：眨眼](/user/images/猫/phone_2.webp)");

test("提取中手机先写回图片和缓存表情包，保留两张图并仅注入一次", async t=>{
    const {m,run,calls}=setup(t);
    m.mes=m.swipes[0]=phoneText;
    let release;
    const pending=run(new Promise(resolve=>{release=resolve;}),true);
    assert.equal(calls.length,1);
    m.mes=m.swipes[0]=phoneFilled;
    release(layers);await pending;
    assert.ok(m.mes.startsWith(phoneFilled));
    assert.equal(m.mes.match(/<draw>/g)?.length,1);
    assert.equal(m.swipes[0],m.mes);
    assert.equal(m.swipes[1],other);
    assert.equal(calls.length,1);
});

test("自动重试等待期间只补图址可以继续，但改动正文不能重试", t=>{
    const {w,m,fn}=setup(t);
    let retry, count=0;
    w.setTimeout=(cb,ms)=>{if(ms===10000) retry=cb;return 1;};
    w.eval("runExtract = function(){ window.onRetry(); }");
    w.onRetry=()=>count++;
    for (const next of [phoneFilled,phoneFilled+"改字"]) {
        m.mes=phoneText;
        fn("ipeScheduleApiRetry")(phoneText,"",true,9,0,"timeout",null,{ipeNoOpen:true});
        m.mes=next;
        retry();
        assert.equal(count,1);
    }
});

test("仅允许已有手机标记补本地图片，其他改动仍使预览失效",t=>{
    const {fn,m}=setup(t);
    const same=fn("ipeImgSameSource");
    const link="(/user/images/猫/phone_3.jpg)";
    const feed="<phone app=\"朋友圈\">今天[图片：云]还有[图片：月亮]</phone>\n<xhs>[Pic|星星]</xhs>";
    const filled=feed.replaceAll("]","]"+link);
    assert.ok(same(feed,filled));
    assert.ok(same(feed.replace("]","]"+link),filled));
    assert.ok(!same(filled,feed));
    assert.ok(!same(filled,filled.replace("3.jpg","4.jpg")));
    assert.ok(!same("正文[图片：云]","正文[图片：云]"+link));
    m.mes=phoneText;
    const input=fn("ipeImgTarget")(10);
    for(const next of [phoneFilled.replace("练习室","家"),phoneFilled.replace("眨眼","闭眼"),
        phoneFilled.replace("斯长留：","别人："),phoneFilled.replace("09:03","09:05"),
        phoneFilled.replace("表情包","图片"),phoneFilled.replace("/user/","https://example.org/"),
        phoneFilled.replace("</phone>","新增消息\n</phone>")]){
        m.mes=next;
        assert.equal(fn("ipeImgCurrent")(input),false,next);
    }
    m.mes=phoneFilled;
    assert.ok(fn("ipeImgCurrent")(input));
    m.swipe_id=1;
    assert.ok(!fn("ipeImgCurrent")(input));
});

for(const change of ["左右滑","改正文","删楼又发","同文换回复"]) test(change+"时不让旧结果写进预览、历史、五层和新正文",async t=>{
    const {tavern,run,m,el,swipe,fn,calls}=setup(t);
    let release;
    const pending=run(new Promise(resolve=>{release=resolve;}),true);
    assert.equal(calls.length,1);
    if(change==="左右滑")swipe();
    if(change==="同文换回复")m.swipe_id=1;
    if(change==="改正文")m.mes=other;
    if(change==="删楼又发")tavern.chat[9]={...m};
    const before=tavern.chat[9].mes;
    release(layers);await pending;
    assert.equal(tavern.chat[9].mes,before);
    assert.equal(el("ipe-preview-text").value,"");
    assert.equal(fn("ipeImgUndoList")(9).length,0);
    assert.equal(fn("ipeImgLayersRead")(),null);
    assert.equal(calls.length,1);
});
test("成功预览后才滑走，手动注入与下一次 NO_CHANGE 都不带旧镜头",async t=>{
    const {w,fn,m,swipe,run,calls,el}=setup(t);
    w.eval("currentIdx=9");
    await run();swipe();fn("onInject")();
    assert.equal(m.mes,other);
    await run(layers.replace("practice room","NO_CHANGE"));
    assert.ok(!calls[1].messages[1].content.includes("practice room"));
    assert.ok(!el("ipe-preview-text").value.includes("practice room"));
});

test("连续剧照默认不发，手动开启随单次请求接戏，清空和转场生效", async t=>{
    const {w,tavern,fn,run,calls,el,st}=setup(t,12);
    drawer(w);
    const last=()=>calls.at(-1).messages[1].content;
    const note="<continuity>钟由时左手缠着绷带、湿发</continuity>";
    await run(layers);
    assert.ok(!last().includes("continuity"));
    el("ipe-continuity").click();
    assert.equal(st.imgContinuity,true);assert.ok(el("iped-continuity").checked);
    await run(layers+note,true);
    assert.ok(last().includes("continuity"));
    assert.ok(!tavern.chat[9].mes.includes("绷带"));
    assert.ok(!el("ipe-preview-text").value.includes("continuity"));
    assert.ok(el("iped-cue").textContent.includes("湿发"));
    await run(layers+"<continuity>NO_CHANGE</continuity>",false,11);
    assert.ok(last().includes("上镜记录（仅供接戏）"));assert.ok(fn("ipeImgLayersRead")().cue.includes("左手"));
    el("iped-cue-clear").click();
    assert.ok(!fn("ipeImgLayersRead")().cue);
    await run(layers+note,false,11);
    assert.ok(!last().includes("上镜记录（仅供接戏）"));
    await run(layers+"<continuity>NONE</continuity>",false,11);
    assert.ok(!fn("ipeImgLayersRead")().cue);
    assert.equal(calls.length,5);
    assert.ok(!fn("ipeLedgerBuildUser")(source,"",10,true).includes("上镜记录（仅供接戏）"));
});
test("笔记限长、跨楼回退和换回复不继承，关掉后不发送",async t=>{
    const {run,fn,calls,swipe,st}=setup(t,12);
    st.imgContinuity=true;
    const long=layers+"<continuity>"+"湿发".repeat(9000)+"</continuity>";
    await run(long,false,11);
    assert.ok(fn("ipeImgLayersRead")().cue.length<=200);
    await run(long);
    assert.ok(!calls[1].messages[1].content.includes("上镜记录（仅供接戏）"));
    swipe();
    await run(long);
    assert.ok(!calls[2].messages[1].content.includes("上镜记录（仅供接戏）"));
    st.imgContinuity=false;await run(layers);
    assert.ok(!calls[3].messages[1].content.includes("上镜记录（仅供接戏）"));
});
test("收藏取实际掷骰、锚点和画风的快照，不保存连接、正文，不主动访问数据库",async t=>{
    const {w,tavern,st,fn,run,calls,m}=setup(t);
    const rules="test {{roll:1d1}}";
    Object.assign(st,{rulePresetsJson:JSON.stringify([{id:"rule1",name:"糖",value:rules}]),activeRulePreset:"rule1",
        baseTemplatesJson:JSON.stringify([{id:"b",name:"画风",value:"<draw>STYLEX {Camera} {Description} {Common}</draw>"}]),activeBaseTemplate:"b",
        commonInUse:"cb",commonBlocksJson:JSON.stringify([{id:"cb",name:"公共",value:"BLOCKX"}])});
    let touches=0;
    Object.defineProperty(w,"indexedDB",{get:()=>{touches++;return null;}});
    await run(layers,true);
    const shot=fn("ipeLastShot"), body=JSON.stringify(shot), tag=m.mes.slice(m.mes.indexOf("<draw>"));
    assert.ok(tag.includes("STYLEX")&&tag.includes("BLOCKX"));
    assert.equal(shot.rule,"test 1");assert.equal(shot.ruleSource,rules);assert.ok(shot.rolls.includes("1d1"));
    assert.equal(shot.anchors,anchors);
    assert.equal(shot.layers.pose,"Looking down at a text from 苑无忧.");
    assert.ok(!body.includes("DO_NOT_KEEP")&&!body.includes("x.test")&&!body.includes(source)&&!body.includes("chatMetadata"));
    st.anchorPresetsJson="[]";st.baseTemplatesJson="[]";st.commonInUse="";st.rulePresetsJson="[]";
    assert.equal(fn("ipeShotPrompt")(shot),tag);
    assert.equal(touches,0);assert.equal(calls.length,1);
    assert.ok(!JSON.stringify(tavern.chatMetadata).includes("STYLEX"));
    w.prompt=()=>"片场";
    await fn("ipeSaveShot")();
    assert.ok(touches>=1);
    assert.ok(!JSON.stringify(st).includes("STYLEX"));
    assert.ok(!JSON.stringify(tavern.chatMetadata).includes("STYLEX"));
    assert.equal(calls.length,1);
});
test("压缩对照按次数抵消，标重点，按页展示，手改按当前预览核对，不落账",async t=>{
    const {w,fn,F,el,calls}=setup(t);
    drawer(w);
    const diff=fn("ipeLedgerChanges");
    const a=diff("相同\n约定：周一见\n秘密\n相同\n旧项","相同\n约定：周二见\n新项");
    assert.deepEqual({...a.counts},{del:3,edit:1,add:1});
    assert.equal(a.focus,2);assert.equal(a.rows[0].before,"约定：周一见");
    const orig="原文\n约定：旧事\n"+"未完\n".repeat(3000);
    F("ipeLedgerCommit")(orig,10);
    const cur=F("ipeLedgerRead")().current;
    w.eval('ipeLedgerPreviewKind="compress";ipeLedgerCompressBase={chat:ipeChatKey(),text:ipeLedgerRead().current};ipeLedgerShowPreview("约定：新的")');
    assert.ok(!el("ipe-ledger-diff").hidden&&!el("iped-ledger-diff").hidden);
    el("ipe-ledger-preview").value="约定：<img src=x>手改";
    assert.equal(el("ipe-studio"),null);
    el("ipe-ledger-diff").click();
    const modal=el("ipe-studio");
    assert.equal(modal.querySelectorAll("article").length,12);assert.ok(modal.textContent.includes("手改"));
    assert.equal(modal.querySelector("img"),null);assert.equal(F("ipeLedgerRead")().current,cur);assert.equal(calls.length,0);
    modal.querySelector("button").click();
    w.eval('ipeLedgerPreviewKind="";ipeLedgerShowPreview("普通预览")');
    assert.ok(el("ipe-ledger-diff").hidden);
});
test("万楼提取只访问目标楼，不写收藏，不增加请求",async t=>{
    const {tavern,run,calls}=setup(t,10000);
    const seen=new Set();
    tavern.chat=new Proxy(tavern.chat,{get(a,k){if(typeof k==="string"&&/^\d+$/.test(k))seen.add(k);return a[k];}});
    await run(layers,false,9999);
    assert.equal(calls.length,1);
    assert.deepEqual([...seen],["9999"]);
});

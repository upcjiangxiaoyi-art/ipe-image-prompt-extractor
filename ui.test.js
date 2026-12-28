// UI-only regression checks reuse the fake SillyTavern fixture from the ledger suite.
const fs = require('fs');
const assert = require('node:assert/strict');
const fixture = fs.readFileSync(__dirname + '/ledger.test.js', 'utf8').split('\nconsole.log(')[0];
const boot = new Function('require', '__dirname', fixture + '\nreturn boot;')(require, __dirname);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
    const { w, tavern } = boot(10);
    let count = 0, requests = 0;
    const check = (yes, label) => { assert.ok(yes, label); console.log('✓ ' + label); count++; };
    try {
        w.fetch = async () => { requests++; throw Error('UI must not call API'); };
        w.eval('window.ui = { createPanel, createDrawer, ipeArrangeUI, bindAll, ipeSetActiveTab, ipeFoldStates, ipeInstallZoomButtons, ipeZoomOpen, ipeZoomClose };');
        const d = w.document;
        d.body.insertAdjacentHTML('beforeend', '<div id="extensions_settings2"></div>');
        w.jQuery = selector => { const el = d.querySelector(selector); return { length: el ? 1 : 0, append: html => el.insertAdjacentHTML('beforeend', html) }; };
        w.ui.createPanel(); w.ui.createDrawer();
        w.jQuery = undefined;
        const beforeIDs = [...d.querySelectorAll('#ipe-panel [id], #ipe-drawer [id]')].map(el => el.id).sort();
        w.ui.ipeArrangeUI(); w.ui.bindAll(); await delay(200);
        const panel = d.querySelector('#ipe-panel'), drawer = d.querySelector('#ipe-drawer');
        const afterIDs = new Set([...d.querySelectorAll('#ipe-panel [id], #ipe-drawer [id]')].map(el => el.id));
        check(beforeIDs.every(id => afterIDs.has(id)), '整理前后原有控件 ID 一个不少（2.29.0 只多了「备份与外观」区块自己的 id）');
        check(new Set(beforeIDs).size === beforeIDs.length, '两处入口没有重复控件 ID');
        const secIds = [...panel.querySelectorAll('.ipe-sections > .ipe-section')].map(x => x.id);
        check(secIds[0] === 'ipe-section-card' && secIds[1] === 'ipe-section-preview' && secIds.indexOf('ipe-section-preview') < secIds.indexOf('ipe-section-api-config'), '浮窗最上面是「这张卡」总览（2.40.0），紧接着是预览，都在生图配置之前');
        for (const prefix of ['ipe', 'iped']) {
            const order = d.querySelector('#' + prefix + '-card-order'), sup = d.querySelector('#' + prefix + '-supplement');
            check(!!order && !!(order.compareDocumentPosition(sup) & w.Node.DOCUMENT_POSITION_FOLLOWING) && !order.closest('details:not([open])'), prefix + ' 本卡长期指令框在补充指令之前、直接可见');
        }
        check(drawer.querySelector('[data-ipe-tab="image"] > details').dataset.ipeFold === 'drawer-image-preview', '抽屉预览在生图配置之前');   // 2.44.0 起它前面可能摆着新手引导卡
        // 2.26.0：以前只看名字，名字错一格也照样过——现在看内容：置顶展开的那张卡里真有状态行和预览框，每张卡名字和标题对得上
        const drawerCards = [...drawer.querySelectorAll('[data-ipe-tab="image"] > details')];
        const firstCard = drawerCards[0];
        check(firstCard.open && !!firstCard.querySelector('#iped-status') && !!firstCard.querySelector('#iped-preview-text') && firstCard.querySelector('summary').textContent === '预览', '抽屉置顶展开的就是真正的预览（状态行、预览框都在里面）');
        // 2.29.0 按「多久用一次」排：预览（工作台）→ 这张卡 → 画风与规则 → API → 备份；公共块并进画风模板当子折叠
        const wantTitle = { preview: '预览', anchors: '这张卡 · 角色锚点', template: '画风模板', system: '系统提示', rules: '提取规则', api: 'API 配置 · 副 AI 连接', backup: '备份与外观' };
        check(drawerCards.map(c => c.dataset.ipeFold.replace('drawer-image-', '')).join(',') === Object.keys(wantTitle).join(',') && drawerCards.every(c => wantTitle[c.dataset.ipeFold.replace('drawer-image-', '')] === c.querySelector('summary').textContent), '抽屉七张卡按工作台 → 这张卡 → 画风与规则 → API → 备份排，名字和标题一一对上（' + drawerCards.map(c => c.dataset.ipeFold.replace('drawer-image-', '') + '=' + c.querySelector('summary').textContent).join(' ') + '）');
        check([...panel.querySelectorAll('.ipe-sections > .ipe-section')].map(s => s.id.replace('ipe-section-', '')).join(',') === 'card,preview,char-anchors,base-template,system-prompt,extract-rules,api-config,backup,ledger,bind', '浮窗区块同样的顺序（2.40.0 最前面多了「这张卡」总览；2.52.0 最后多了第三页「预设绑卡」）');
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            check(!!g('common-slot').closest('details') && g('common-slot').closest('details').querySelector('summary').textContent.indexOf('公共块') === 0 && !!g('common-slot').closest(prefix === 'ipe' ? '#ipe-section-base-template' : '[data-ipe-fold="drawer-image-template"]'), prefix + ' 公共块并进了画风模板，当子折叠');
            const sw = g('enabled').closest('.ipe-switch-row');
            check(!!sw && ['auto-inject', 'auto-greeting', 'layered'].every(k => g(k).closest('.ipe-switch-row') === sw) && !!sw.closest(prefix === 'ipe' ? '#ipe-section-preview' : '[data-ipe-fold="drawer-image-preview"]') && sw.parentElement.firstElementChild === sw && sw.classList.contains('ipe-switch-col'), prefix + ' 自动提取 / 自动注入 / 开场白 / 分层四个开关归成一列（开关靠左），放在工作台最上面');
            check(prefix !== 'ipe' || (!panel.querySelector('.ipe-panel-header #ipe-enabled') && sw.textContent.indexOf('自动提取') >= 0), '浮窗标题栏那个没字的小开关挪进开关条、标上「自动提取」');
            const grid = g('btn-extract').closest('.ipe-btn-grid');
            check(!!grid && [...grid.querySelectorAll('button,input')].map(b => b.id.replace(prefix + '-btn-', '')).join(',') === 'extract,reroll,inject,stop', prefix + ' 主按钮 2×2：手动提取｜重新生成｜确认注入｜打断');
            check(['show-quick-entry', 'quick-motion', 'pack-export', 'pack-export-anchors', 'btn-save-now', 'notice-demo'].every(k => !!g(k).closest(prefix === 'ipe' ? '#ipe-section-backup' : '[data-ipe-fold="drawer-image-backup"]')), prefix + ' 浮标显示、预设包导出导入、备份锚点、保存设置、报错卡演示都收进「备份与外观」');
            check(['img-stream', 'img-open', 'img-temp', 'img-effort'].every(k => { const f = g(k).closest('details'); return f && f.querySelector('summary').textContent.indexOf('请求参数') === 0 && !!f.closest(prefix === 'ipe' ? '#ipe-section-api-config' : '[data-ipe-fold="drawer-image-api"]'); }), prefix + ' 流式 / 开口时限 / 温度 / 思考强度收进 API 区的「请求参数」');
            const cof = g('card-order').closest('details');
            check((prefix === 'ipe' ? !cof : cof && cof.dataset.ipeFold === 'drawer-image-preview') && !!g('card-order').closest(prefix === 'ipe' ? '#ipe-section-preview' : '[data-ipe-fold="drawer-image-preview"]'), prefix + ' 本卡长期指令留在工作台、不藏在折叠里（ripple 每楼都改它）');
        }
        // 2.26.2 界面上「基础模板」改叫「画风模板」：两处入口都搜不到旧名字，面板区块标题是新名字
        check(panel.querySelector('#ipe-section-base-template > .ipe-section-header').textContent.includes('画风模板') && !panel.textContent.includes('基础模板') && !drawer.textContent.includes('基础模板'), '「基础模板」改叫「画风模板」：面板标题换了，面板和抽屉里都再看不到旧名字');
        check(drawer.querySelector('.inline-drawer-content').firstElementChild.classList.contains('ipe-tabs'), '抽屉导航置顶');
        for (const key of ['api', 'system', 'template', 'anchors', 'rules', 'backup']) check(!drawer.querySelector('[data-ipe-fold="drawer-image-' + key + '"]').open, '抽屉 ' + key + ' 默认收起');
        for (const prefix of ['ipe', 'iped']) {
            const auto = d.querySelector('#' + prefix + '-ledger-auto');
            const text = d.querySelector('#' + prefix + '-ledger-text');
            check(!!(auto.compareDocumentPosition(text) & w.Node.DOCUMENT_POSITION_FOLLOWING), prefix + '自动挂账在账本前');
            check(!auto.closest('details'), prefix + '自动挂账无需展开设置');
            const api = d.querySelector('#' + prefix + '-ledger-api').closest('details');
            check(api && !api.open, prefix + '副 AI 配置折叠');
            check(!d.querySelector('#' + prefix + '-ledger-prompt').closest('details').open, prefix + '挂账规则折叠');
            check(!text.closest('details'), prefix + '账本编辑保持直接可见');
        }
        for (const prefix of ['ipe', 'iped']) {
            const el = suffix => d.querySelector('#' + prefix + '-ledger-' + suffix);
            check(!!el('text').closest('.ipe-desk-record') && !!el('save').closest('.ipe-desk-record'), prefix + '账本与保存位于当前账本卡');
            check(!!el('order').closest('.ipe-desk-request') && !!el('extra').closest('.ipe-desk-request'), prefix + '长期指令与一次性补充位于本次挂账卡');
            for (const suffix of ['run', 'preview-box', 'stop', 'force']) check(!!el(suffix).closest('.ipe-desk-request') && !el(suffix).closest('details'), prefix + suffix + '不会被低频折叠隐藏');
            check(!!el('export').closest('.ipe-desk-tools') && !!el('inherit').closest('.ipe-desk-tools') && !!el('age').closest('.ipe-desk-tools'), prefix + '备份继承历史集中收纳');
            check(!!el('api').closest('.ipe-desk-settings') && !!el('prompt').closest('.ipe-desk-settings'), prefix + '规则与连接集中在底部');
            check(!!el('inline').closest('.ipe-desk-display') && !!el('ep-enabled').closest('.ipe-desk-display'), prefix + '显示设置集中收起');
            // 2.29.0 挂账页：开关条、本卡要点挪上来、主按钮 2×2、连接参数归连接、高级设置改名、看贴耳归贴耳、报错卡演示去生图页备份
            const sw = el('auto').closest('.ipe-switch-row');
            check(!!sw && el('auto-greeting').closest('.ipe-switch-row') === sw && el('reroll-trim').closest('.ipe-switch-row') === sw && !!sw.closest('.ipe-desk-overview') && [...sw.querySelectorAll('input')].map(i => i.id.replace(prefix + '-ledger-', '')).join(',') === 'auto,auto-greeting,reroll-trim', prefix + ' 自动挂账 / 开场白也挂 / 重 roll 不带本轮必须归成一条开关条，在最上面');
            check(!!el('note').closest('.ipe-desk-request') && el('note').closest('details').querySelector('summary').textContent.indexOf('本卡要点') === 0 && !!(el('order').compareDocumentPosition(el('note')) & w.Node.DOCUMENT_POSITION_FOLLOWING) && !!(el('note').compareDocumentPosition(el('extra')) & w.Node.DOCUMENT_POSITION_FOLLOWING), prefix + ' 本卡要点从规则里挪到本次挂账卡：长期指令 → 本卡要点 → 这次补充');
            const grid = el('run').closest('.ipe-btn-grid');
            check(!!grid && [...grid.querySelectorAll('button,input')].map(b => b.id.replace(prefix + '-ledger-', '')).join(',') === 'run,compress,reconcile,stop-btn,force-btn' && !!grid.closest('.ipe-desk-request'), prefix + ' 挂账主按钮 2×2：重新挂账｜压缩一版｜对账｜中断｜强制采用（2.29.1 压缩挪进来）');
            check(sw.classList.contains('ipe-switch-col') && !sw.querySelector('.ipe-hint, small') && !!d.querySelector('#' + prefix + '-ledger-reroll-kw').closest('details').textContent.includes('本轮无硬性约束') && el('status').textContent === '' , prefix + ' 开关排成一列、长提示挪到贴耳细节的关键词格旁边、状态行空着不显示占位横杠（2.29.1）');
            const txt = b => b.tagName === 'INPUT' ? b.value : b.textContent;
            check(txt(el('run')).indexOf('重新挂账') === 0 && txt(el('reconcile')).indexOf('对账') === 0 && txt(el('force-btn')).indexOf('强制采用') === 0 && txt(el('stop-btn')).indexOf('中断') >= 0 && txt(el('run')).indexOf('读最后一楼') < 0, prefix + ' 按钮改成短名，长说明进第二行小字（抽屉进 title）');
            check(['stream', 'idle', 'effort', 'maxtok'].every(k => el(k).closest('details') === el('api').closest('details')), prefix + ' 流式 / 空闲超时 / 思考强度 / 输出上限归到「副 AI 连接」，跟选哪套 API 放一起');
            check(el('body-tag').closest('details').querySelector('summary').textContent.indexOf('喂给副 AI') >= 0 && ['rep-floors', 'vn', 'tag-open', 'nochange'].every(k => el(k).closest('details') === el('body-tag').closest('details')), prefix + ' 原「高级设置」只剩喂料参数，改名「喂给副 AI 什么」');
            check(!!el('ep').closest('.ipe-desk-display') && !!el('ep-box').closest('.ipe-desk-display') && !!el('reroll-kw').closest('.ipe-desk-display'), prefix + ' 看贴耳、重 roll 关键词归到「贴耳与显示」');
            check(['prompt-n-slot', 'mode-on', 'compress-prompt'].every(k => !!el(k).closest('details') && el(k).closest('details') !== el('prompt').closest('details') && el('prompt').closest('details').contains(el(k))), prefix + ' NSFW 槽、场景模式、压缩指令都收进「挂账规则」里当子折叠');
            check(!d.querySelector('#' + prefix + '-notice-demo').closest('[data-ipe-tab="ledger"], #ipe-section-ledger'), prefix + ' 「试一下报错卡」不在挂账页了');
        }
        const header = panel.querySelector('#ipe-section-api-config > .ipe-section-header');
        check(header.tagName === 'BUTTON' && header.type === 'button', '配置标题是可键盘操作的按钮');
        header.click();
        check(header.getAttribute('aria-expanded') === 'true', '展开时辅助状态同步');
        const apiFold = drawer.querySelector('[data-ipe-fold="drawer-image-api"]'); apiFold.open = true;
        await delay(30);
        w.ui.ipeArrangeUI();
        check(apiFold.open && header.getAttribute('aria-expanded') === 'true', '重复整理不覆盖用户开合状态');
        check(w.ui.ipeFoldStates()['drawer-image-api'] === true, '抽屉开合状态已记住');
        const endpoint = d.querySelector('#ipe-api-endpoint');
        endpoint.value = 'https://example.org/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true })); endpoint.dispatchEvent(new w.Event('change', { bubbles: true }));
        await delay(100);
        check(tavern.extensionSettings['image-prompt-extractor'].apiEndpoint === 'https://example.org/v1', '整理后的 API 字段仍正常保存');
        w.ui.ipeSetActiveTab('ledger');
        check(panel.querySelector('#ipe-section-ledger').style.display !== 'none' && drawer.querySelector('[data-ipe-tab="image"]').style.display === 'none', '挂账切页在两处入口正常');
        w.ui.ipeInstallZoomButtons();
        const rule = d.querySelector('#ipe-ledger-prompt');
        check(!!rule.parentElement.querySelector('.ipe-zoom-btn'), '收起的规则仍可放大编辑');
        check(requests === 0, '整理与保存没有发送 API 请求');

        // 2.19.4 拉模型说清楚：新增预设后不挂旧列表；拉取失败清空旧列表、按钮旁报错、弹卡
        w.eval('window.ui.ipeGetApiProfiles = ipeGetApiProfiles; window.ui.ipeGetActiveApiProfileId = ipeGetActiveApiProfileId;');
        const settings = tavern.extensionSettings['image-prompt-extractor'];
        const modelSel = d.querySelector('#ipe-model'), modelSelDrawer = d.querySelector('#iped-model');
        const options = sel => [...sel.options].map(o => o.value);
        const calls = [];
        w.fetch = async (url, opts) => {
            calls.push({ url, auth: (opts && opts.headers && opts.headers.Authorization) || '' });
            if (url.indexOf('broken') >= 0) return { ok: false, status: 404, text: async () => '<html>not found</html>' };
            return { ok: true, status: 200, text: async () => JSON.stringify({ data: url.indexOf('old.example') >= 0 ? [{ id: 'old-a' }, { id: 'old-b' }] : [{ id: 'new-x' }] }) };
        };
        const key = d.querySelector('#ipe-api-key');
        endpoint.value = 'https://old.example/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        key.value = 'sk-old'; key.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(JSON.stringify(options(modelSel)) === JSON.stringify(['', 'old-a', 'old-b']), '旧预设拉到列表');
        const oldProfile = w.ui.ipeGetActiveApiProfileId();
        d.querySelector('#ipe-api-profile-add').click(); await delay(30);
        check(w.ui.ipeGetActiveApiProfileId() !== oldProfile, '新增后切到新预设');
        check(settings.model === '' && JSON.stringify(options(modelSel)) === JSON.stringify(['']) && modelSel.options[0].textContent === '请先加载模型', '新增预设不沿用旧模型，下拉只剩「请先加载模型」');
        check(JSON.stringify(options(modelSelDrawer)) === JSON.stringify(['']), '抽屉的下拉同样清空');
        endpoint.value = 'https://broken.example/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        key.value = 'sk-new'; key.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        const last = calls[calls.length - 1];
        check(last.url === 'https://broken.example/v1/models' && last.auth === 'Bearer sk-new', '请求打到新地址并带新 key');
        check(JSON.stringify(options(modelSel)) === JSON.stringify(['']) && modelSel.options[0].textContent.indexOf('拉取失败') === 0, '拉取失败：下拉不再挂旧列表，占位写明失败');
        const ms = d.querySelector('#ipe-models-status');
        check(ms.style.display !== 'none' && ms.textContent.indexOf('拉取失败') === 0 && ms.textContent.indexOf('404') >= 0, '按钮下方直接写失败原因');
        check(!!ms.closest('#ipe-section-api-config'), '失败原因就在 API 配置区，不用往上翻');
        const cardTitles = [...d.querySelectorAll('#ipe-notice-stack .ipe-notice-title')].map(el => el.textContent);
        const cardBody = [...d.querySelectorAll('#ipe-notice-stack .ipe-notice-body')].map(el => el.textContent).join('\n');
        check(cardTitles.indexOf('小海螺 · 拉取模型失败') >= 0 && cardBody.indexOf('https://broken.example/v1/models') >= 0, '弹了错误卡并写明请求地址');
        endpoint.value = 'https://new.example/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(JSON.stringify(options(modelSel)) === JSON.stringify(['', 'new-x']) && settings.model === 'new-x', '换对地址后拉到新列表并选中');
        const profileSel = d.querySelector('#ipe-api-profile');
        profileSel.value = oldProfile; profileSel.dispatchEvent(new w.Event('change', { bubbles: true })); await delay(30);
        check(settings.model === 'old-a' && JSON.stringify(options(modelSel)) === JSON.stringify(['', 'old-a']) && modelSel.value === 'old-a', '切回旧预设：只留它已保存的模型，不显示新预设的列表');

        // 2.19.5/2.19.6 iOS 减负：观察器防乒乓；镜像只在写过时重读；浮标原样保留
        w.eval('window.ui.createChatQuickButton = createChatQuickButton; window.ui.ipeLedgerCommit = ipeLedgerCommit; window.ui.ipeLedgerRenderInline = ipeLedgerRenderInline; window.ui.ipeLedgerInstallInlineObserver = ipeLedgerInstallInlineObserver; window.ui.ipeLedgerSync = ipeLedgerSync; window.ui.ipeLedgerRefreshInherit = ipeLedgerRefreshInherit; window.ui.ipeLedgerSave = ipeLedgerSave; window.ui.ipeLedgerRead = ipeLedgerRead;');
        settings.showQuickEntry = true;
        w.ui.createChatQuickButton();
        const cap = d.querySelector('#ipe-chat-quick-entry');
        check(!!cap && !!cap.querySelector('animate') && String(cap.getAttribute('style') || '').includes('drop-shadow'), '浮标波纹动画与阴影滤镜按作者要求原样保留（2.19.6）');
        // 2.25.1 袖珍浮标：整体减半，SVG 比例不动；小灯必须是整数像素（3.5px 会把胶囊推到半像素位置，右端被裁、小灯被压扁）
        const capCss = fs.readFileSync(__dirname + '/style.css', 'utf8');
        const lampSizes = [...capCss.matchAll(/#ipe-chat-quick-entry\.[\w-]+::(?:before|after)\s*\{[^}]*?width:\s*([\d.]+)px;\s*height:\s*([\d.]+)px/g)].map(m => m[1] + 'x' + m[2]);
        check(cap.style.height === '15px' && cap.style.minHeight === '15px' && cap.querySelector('svg').getAttribute('viewBox') === '0 0 120 44' && String(cap.getAttribute('style')).includes('drop-shadow(0 3px 7px'), '浮标高 15px（原来 30px），投影同比减半，SVG 画布比例原样');
        check(lampSizes.length === 3 && lampSizes.every(s => s === '4x4') && !/0 0 0 9px/.test(capCss) && (capCss.match(/0 0 0 4\.5px/g) || []).length === 14, '三颗小灯都是整数 4px、十四套忙碌脉冲外扩都减半到 4.5px（草莓团子、奥利奥、香芋波波各加了两套）（' + lampSizes.join(' ') + '）');
        // 2.19.16 浮标动效开关：关 = 无 <animate>、无 drop-shadow；开 = 恢复；面板 / 抽屉两个勾同步
        w.eval('window.ui.ipeRebuildQuickButton = ipeRebuildQuickButton;');
        const motionCb = d.querySelector('#ipe-quick-motion'), motionCbD = d.querySelector('#iped-quick-motion');
        check(!!motionCb && !!motionCbD && motionCb.checked && motionCbD.checked, '两处入口都有「浮标动效」勾，默认开');
        motionCb.checked = false; motionCb.dispatchEvent(new w.Event('change', { bubbles: true }));
        const capOff = d.querySelector('#ipe-chat-quick-entry');
        check(settings.quickEntryMotion === false && !motionCbD.checked && !!capOff && capOff !== cap && !capOff.querySelector('animate') && !String(capOff.getAttribute('style') || '').includes('drop-shadow') && !!capOff.querySelector('circle'), '关掉动效：浮标重建，无 animate、无 drop-shadow，波纹圈静止保留');
        motionCbD.checked = true; motionCbD.dispatchEvent(new w.Event('change', { bubbles: true }));
        const capOn = d.querySelector('#ipe-chat-quick-entry');
        check(settings.quickEntryMotion === true && motionCb.checked && !!capOn && !!capOn.querySelector('animate') && String(capOn.getAttribute('style') || '').includes('drop-shadow'), '再打开：animate 与 drop-shadow 都回来');
        // 楼内展示：装一个「看到就抹掉」的敌对观察器，模拟别的扩展整楼重画
        d.body.insertAdjacentHTML('beforeend', '<div id="chat">' + tavern.chat.map((m, i) => '<div class="mes" mesid="' + i + '"' + (m.is_user ? ' is_user="true"' : '') + '><div class="mes_text">第 ' + (i + 1) + ' 楼</div></div>').join('') + '</div>');
        w.ui.ipeLedgerCommit('账本正文，够长够长够长够长够长够长够长够长。', tavern.chat.length);

        // 2.19.17 生成期间撤哨：GENERATION_STARTED 断开 #chat 观察器，结束事件接回并补查；dryRun 不撤；超时自动接回
        w.ui.ipeLedgerInstallInlineObserver(); w.ui.ipeLedgerRenderInline();
        const blockNow = () => d.querySelector('#chat .ipe-ledger-inline');
        check(!!blockNow(), '楼内账本块已渲染');
        await tavern.eventSource.emit('GENERATION_STARTED', 'normal', {}, true);
        blockNow().remove(); await delay(450);
        check(!!blockNow(), 'dryRun 的 GENERATION_STARTED 不撤哨：块被抹掉 250ms 内补回');
        await tavern.eventSource.emit('GENERATION_STARTED', 'normal', {}, false);
        blockNow().remove(); await delay(450);
        check(!blockNow() && w.eval('ipeChatObsPaused') === true, '生成开始撤哨：流式期间块被抹掉不补，观察器不再收变动');
        await tavern.eventSource.emit('GENERATION_ENDED');
        check(!!blockNow() && w.eval('ipeChatObsPaused') === false, '生成结束接回哨兵并补查：账本块立刻补回');
        blockNow().remove(); await delay(450);
        check(!!blockNow(), '接回之后观察器照常工作：再抹掉还是会补');
        w.eval('IPE_CHAT_OBS_PAUSE_MAX_MS = 300;');
        await tavern.eventSource.emit('GENERATION_STARTED', 'normal', {}, false);
        blockNow().remove(); await delay(150);
        check(!blockNow(), '撤哨中（保险还没到点）');
        await delay(400);
        check(!!blockNow() && w.eval('ipeChatObsPaused') === false, '没等到结束事件也不怕：撤哨超时自动接回并补查');
        w.eval('IPE_CHAT_OBS_PAUSE_MAX_MS = 5 * 60 * 1000;');
        blockNow().remove();   // 下面的敌对观察器用例要从「块不在」开始，才看得到补块
        let wiped = 0;
        const hostile = new w.MutationObserver(recs => { recs.forEach(r => r.addedNodes.forEach(n => { if (n.classList && n.classList.contains('ipe-ledger-inline')) { wiped++; n.remove(); } })); });
        hostile.observe(d.querySelector('#chat'), { childList: true, subtree: true });
        w.ui.ipeLedgerInstallInlineObserver();
        w.ui.ipeLedgerRenderInline();
        await delay(3200);
        const wipedAt3s = wiped;
        check(wipedAt3s >= 2 && wipedAt3s <= 8, '楼内块被反复抹掉时补块有上限（3 秒内 ' + wipedAt3s + ' 次），不会无限乒乓');
        await delay(1200);
        check(wiped === wipedAt3s, '进入冷却后不再跟着别人的变动补块');
        w.ui.ipeLedgerSync(); await delay(30);
        check(wiped === wipedAt3s + 1, '冷却期间自己的落账 / 同步照常重绘楼内块');
        hostile.disconnect();
        // 继承列表：镜像只解析一次留在内存里；落账只标脏，空闲时才写 localStorage（2.19.15）
        w.eval('window.ui.LSK = IPE_LEDGER_LS_KEY; window.ui.ipeLedgerMirrorFlush = ipeLedgerMirrorFlush;');
        let lsReads = 0, lsWrites = 0;
        const rawGet = w.Storage.prototype.getItem, rawSet = w.Storage.prototype.setItem;   // jsdom 的 Storage 实例上赋值会变成存一个键，得改原型
        w.Storage.prototype.getItem = function(k){ if (k === w.ui.LSK) lsReads++; return rawGet.call(this, k); };
        w.Storage.prototype.setItem = function(k, v){ if (k === w.ui.LSK) lsWrites++; return rawSet.call(this, k, v); };
        w.ui.ipeLedgerRefreshInherit(); w.ui.ipeLedgerRefreshInherit(); w.ui.ipeLedgerRefreshInherit();
        const readsBefore = lsReads;
        w.ui.ipeLedgerSave(w.ui.ipeLedgerRead());
        const writesRightAfterSave = lsWrites;
        w.ui.ipeLedgerRefreshInherit();
        check(readsBefore <= 1 && lsReads === readsBefore, '「继承账本」列表与落账都走内存里的镜像副本，不再反复解析 localStorage（共读 ' + lsReads + ' 次）');
        check(writesRightAfterSave === 0, '落账当下不写 localStorage（镜像写盘挪到空闲时）');
        await delay(400);
        check(lsWrites === 1, '空闲后镜像落盘一次（' + lsWrites + ' 次）');
        w.ui.ipeLedgerSave(w.ui.ipeLedgerRead()); w.ui.ipeLedgerSave(w.ui.ipeLedgerRead());
        check(w.ui.ipeLedgerMirrorFlush() === true && lsWrites === 2, '连着落两次账只写一次盘，手动 flush 立刻落（' + lsWrites + ' 次）');
        w.Storage.prototype.getItem = rawGet; w.Storage.prototype.setItem = rawSet;
        check(!!d.querySelector('#ipe-ledger-size'), '字数估算灰字仍然存在（改为空闲时算）');

        // 2.19.12 粉蓝海滩：配色按钮五档循环，海滩叠在浅色皮上
        w.eval('window.ui.ipeApplyTheme = ipeApplyTheme;');
        settings.mistTheme = false; settings.apricotTheme = false; settings.jadeTheme = false; settings.beachTheme = false; settings.pearlTheme = false; settings.lemonTheme = false; settings.dangoTheme = false; settings.oreoTheme = false; settings.taroTheme = false; settings.glassTheme = false; w.ui.ipeApplyTheme();
        const tt = d.querySelector('#ipe-theme-toggle');
        const modeOf = () => ['glass','taro','oreo','dango','lemon','pearl','beach','jade','apricot','mist'].find(k => panel.classList.contains('ipe-' + k)) || 'night';
        const seq = [modeOf() + tt.textContent];
        for (let i = 0; i < 11; i++) { tt.click(); seq.push(modeOf() + tt.textContent); }
        check(seq.join(' ') === 'night🌙 mist☀️ apricot🌅 jade🌊 beach🏝️ pearl🐚 lemon🍋 dango🍡 oreo🍪 taro🧋 glass🫧 night🌙', '配色十一档循环：月潮 → 海雾 → 杏岸 → 碧岸 → 粉蓝海滩 → 珠光海螺 → 柠檬海滩 → 草莓团子 → 奥利奥 → 香芋波波 → 海玻璃 → 月潮（' + seq.join(' ') + '）');
        for (let i = 0; i < 4; i++) tt.click();
        check(settings.mistTheme === true && settings.beachTheme === true && settings.jadeTheme === false && settings.apricotTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-beach') && !panel.classList.contains('ipe-jade'), '粉蓝海滩 = 浅色皮 + ipe-beach，杏岸 / 碧岸标记都清掉');
        check(fs.readFileSync(__dirname + '/style.css', 'utf8').includes('html body.ipe-skin-beach:not(#_) #ipe-chat-quick-entry svg stop:first-child'), '浮标有海滩配色规则');

        // 2.19.13 珠光海螺：第六档，灰蓝莫兰迪渐到珍珠白，浮标同步
        tt.click();
        check(settings.mistTheme === true && settings.pearlTheme === true && settings.beachTheme === false && settings.jadeTheme === false && settings.apricotTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-pearl') && !panel.classList.contains('ipe-beach'), '珠光海螺 = 浅色皮 + ipe-pearl，粉蓝海滩标记清掉');
        const css = fs.readFileSync(__dirname + '/style.css', 'utf8');
        check(css.includes('html body.ipe-skin-pearl:not(#_) #ipe-chat-quick-entry svg stop:first-child') && css.includes('ipe-cap-pulse-pearl') && css.includes('ipe-cap-ledger-pulse-pearl'), '浮标有珠光海螺配色规则（渐变与忙碌脉冲）');
        // 2.19.14 柠檬海滩：第七档，柠檬黄、长春花蓝与樱花粉，浮标同步
        tt.click();
        check(settings.mistTheme === true && settings.lemonTheme === true && settings.pearlTheme === false && settings.beachTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-lemon') && !panel.classList.contains('ipe-pearl'), '柠檬海滩 = 浅色皮 + ipe-lemon，珠光海螺标记清掉');
        check(css.includes('html body.ipe-skin-lemon:not(#_) #ipe-chat-quick-entry svg stop:first-child') && css.includes('ipe-cap-pulse-lemon') && css.includes('ipe-cap-ledger-pulse-lemon'), '浮标有柠檬海滩配色规则（渐变与忙碌脉冲）');
        check(d.body.classList.contains('ipe-skin-mist') && d.body.classList.contains('ipe-skin-lemon') && !d.body.classList.contains('ipe-skin-pearl') && !css.includes('body:has(#ipe-panel'), '2.19.15 配色写在 body 的 ipe-skin-* 类上，CSS 不再用 body:has()');
        // 2.35.0 草莓团子：第八档。不只换色，形状也换（贴纸感）；浮标换成一串三色团子，投影换成淡粉
        tt.click();
        check(settings.mistTheme === true && settings.dangoTheme === true && settings.lemonTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-dango') && !panel.classList.contains('ipe-lemon'), '草莓团子 = 浅色皮 + ipe-dango，柠檬海滩标记清掉');
        check(d.body.classList.contains('ipe-skin-dango') && !d.body.classList.contains('ipe-skin-lemon') && tt.title.indexOf('草莓团子') >= 0, 'body 上是 ipe-skin-dango，按钮提示写着草莓团子');
        check(css.includes('html #ipe-panel#ipe-panel.ipe-dango .ipe-panel-header::after') && css.includes('html body.ipe-skin-dango:not(#_) #ipe-chat-quick-entry svg > g.ipe-cap-dango') && css.includes('ipe-cap-pulse-dango') && css.includes('ipe-cap-ledger-pulse-dango') && css.includes(':is(.ipe-zoom-overlay, .ipe-notice).ipe-skin-dango'), '样式里有草莓团子的花边标题栏、浮标团子、忙碌脉冲、放大编辑框和通知卡');
        const capD = d.querySelector('#ipe-chat-quick-entry');
        check(!!capD && capD.querySelectorAll('svg > g.ipe-cap-dango circle').length === 3 && capD.querySelector('svg > g.ipe-cap-dango').style.display === 'none', '浮标里有一串三色团子，平时藏着（别的皮肤照旧是海螺），由样式在草莓团子皮里换出来');
        check(String(capD.style.getPropertyValue('filter')).indexOf('240,120,155') >= 0, '草莓团子皮：浮标投影换成淡粉（' + capD.style.getPropertyValue('filter') + '）');
        d.querySelector('#ipe-base-template').value = 'x'; w.eval('ipeZoomOpen')(d.querySelector('#ipe-base-template'));
        check(d.querySelector('#ipe-zoom-overlay').classList.contains('ipe-skin-dango') && d.querySelector('#ipe-zoom-overlay').classList.contains('ipe-mist'), '放大编辑框带着当前皮肤的类（它挂在页面最外层，吃不到 body 上的类）');
        d.querySelector('#ipe-zoom-overlay .ipe-zoom-close').click();
        // 2.37.0 八套皮肤共用一套「贴纸」做工：形状规则只有一份，颜色走变量，每套皮肤各配一组（2.36.0 的打磨层并进来了）
        const skinSel = ['', '.ipe-mist', '.ipe-apricot', '.ipe-jade', '.ipe-beach', '.ipe-pearl', '.ipe-lemon', '.ipe-dango', '.ipe-oreo', '.ipe-taro', '.ipe-glass'];
        check(css.includes('2.37.0 八套皮肤共用一套「贴纸」做工') && !css.includes('2.36.0 七套老皮肤的细节打磨') && !css.includes('html #ipe-panel.ipe-mist.ipe-dango '), '样式表里是共用做工层，旧的打磨层和草莓团子专用的面板规则都并掉了');
        const palSel = k => k ? 'html #ipe-panel' + k + ', html body.ipe-skin-' + k.slice(5) + ' #ipe-drawer {' : 'html #ipe-panel, html #ipe-drawer {';   // 2.43.0 起这组颜色抽屉也用，选择器里多了抽屉
        check(skinSel.every(k => css.includes(palSel(k) + ' --ipe-sw-')) && skinSel.every(k => new RegExp(palSel(k).replace(/[.#{]/g, '\\$&') + '\\s+--dg-a: ').test(css)) && (css.match(/--dg-bullet: "/g) || []).length === 11, '十一套皮肤各有一组自己的颜色（--dg-*）、开关颜色（--ipe-sw-*）和一个小标记');
        check(css.includes('html #ipe-panel#ipe-panel .ipe-toggle { width: 38px') && /html #ipe-panel#ipe-panel \.ipe-section-body input\[type="checkbox"\] \{\s+width: 38px/.test(css), '总开关和小开关同一个尺寸（38×22）');
        check(css.includes('html #ipe-panel#ipe-panel .ipe-zoom-btn') && css.includes('.ipe-zoom-wrap > textarea { padding-right: 38px') && css.includes('html #ipe-panel#ipe-panel .ipe-panel-header::after') && css.includes('-webkit-mask: radial-gradient'), '⤢ 是小圆钮、文字给它让位；标题栏花边用遮罩切，什么底色都接得上');
        check(['mist', 'apricot', 'jade', 'beach', 'pearl', 'lemon', 'dango', 'oreo', 'taro', 'glass'].every(k => css.includes(':is(.ipe-zoom-overlay, .ipe-notice).ipe-skin-' + k + ' { --o-rim')) && css.includes(':is(.ipe-zoom-overlay, .ipe-notice) { --o-rim'), '放大编辑框、通知卡：九套各有一组颜色（月潮是默认那组）');
        // 2.38.0 奥利奥：第九档，黑白两色的极简皮；浮标换成一块奥利奥，投影是漫画那种实心黑影
        tt.click();
        check(settings.mistTheme === true && settings.oreoTheme === true && settings.dangoTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-oreo') && !panel.classList.contains('ipe-dango') && d.body.classList.contains('ipe-skin-oreo') && !d.body.classList.contains('ipe-skin-dango'), '奥利奥 = 浅色皮 + ipe-oreo，草莓团子标记清掉');
        check(tt.title.indexOf('奥利奥') >= 0 && capD.querySelectorAll('svg > g.ipe-cap-oreo rect').length === 3 && capD.querySelector('svg > g.ipe-cap-oreo').style.display === 'none' && String(capD.style.getPropertyValue('filter')).indexOf('1.5px 1.5px 0') >= 0, '浮标里有一块奥利奥（两片黑饼干夹白奶油，平时藏着），投影换成偏右下的实心黑影');
        check(css.includes('html body.ipe-skin-oreo:not(#_) #ipe-chat-quick-entry svg > g.ipe-cap-oreo') && css.includes('ipe-cap-pulse-oreo') && css.includes('ipe-cap-ledger-pulse-oreo') && /html #ipe-panel\.ipe-oreo, html body\.ipe-skin-oreo #ipe-drawer \{\s+--dg-a: #111111/.test(css) && css.includes('--dg-head-ink: #ffffff'), '样式里有奥利奥的黑白配色、黑底白字的标题栏、浮标和忙碌脉冲');
        // 2.49.0 香芋波波：第十档，香芋紫配奶茶色，底上沉着珍珠；浮标换成一小杯奶茶，投影是淡紫的
        tt.click();
        check(settings.mistTheme === true && settings.taroTheme === true && settings.oreoTheme === false && panel.classList.contains('ipe-mist') && panel.classList.contains('ipe-taro') && !panel.classList.contains('ipe-oreo') && d.body.classList.contains('ipe-skin-taro') && !d.body.classList.contains('ipe-skin-oreo'), '香芋波波 = 浅色皮 + ipe-taro，奥利奥标记清掉；body 上是 ipe-skin-taro');
        const capT = capD.querySelector('svg > g.ipe-cap-taro');
        check(tt.title.indexOf('香芋波波') >= 0 && tt.textContent === '🧋' && !!capT && capT.style.display === 'none' && capT.querySelectorAll('circle').length === 3 && capT.querySelectorAll('circle animate').length === 3 && String(capD.style.getPropertyValue('filter')).indexOf('140,110,200') >= 0, '浮标里有一小杯奶茶（杯底三颗会浮一下的珍珠），平时藏着；香芋波波皮的投影是淡紫的（' + capD.style.getPropertyValue('filter') + '）');
        check(css.includes('html body.ipe-skin-taro:not(#_) #ipe-chat-quick-entry svg > g.ipe-cap-taro { display: inline') && css.includes('html body.ipe-skin-taro:not(#_) #ipe-chat-quick-entry svg > g:not(.ipe-cap-taro) { display: none') && css.includes('ipe-cap-pulse-taro') && css.includes('ipe-cap-ledger-pulse-taro') && /html #ipe-panel\.ipe-taro, html body\.ipe-skin-taro #ipe-drawer \{\s+--dg-a: #A78BD9/.test(css) && css.includes('--dg-bullet: "◉"') && css.includes('html body.ipe-skin-taro:not(#_) #ipe-drawer > .inline-drawer {'), '样式表：香芋波波的一组颜色（小面板、抽屉共用）、抽屉底、浮标换杯子、两套忙碌脉冲都有');
        check(['dango', 'oreo'].every(k => css.includes('html body.ipe-skin-' + k + ':not(#_) #ipe-chat-quick-entry svg > g:not(.ipe-cap-' + k + ') { display: none')), '草莓团子、奥利奥的浮标照旧把别人的图案收起来（新加的奶茶杯不会混进去）');
        w.eval('ipeZoomOpen')(d.querySelector('#ipe-base-template'));
        check(d.querySelector('#ipe-zoom-overlay').classList.contains('ipe-skin-taro'), '放大编辑框带着 ipe-skin-taro');
        d.querySelector('#ipe-zoom-overlay .ipe-zoom-close').click();
        // 2.57.0 海玻璃：第十一档，透明 / 一层雾。颜色从酒馆主题现取，底下垫一块跟酒馆背景图对齐的「窗户」；浮标也透
        w.eval('Object.assign(window.ui, { ipeGlass, ipeGlassParse, ipeGlassPalette, ipeGlassContrast, ipeGlassMix, ipeGlassLum, ipeGlassSmooth, ipeGlassFindBg, ipeThemeLight });');
        const G = w.ui, root = d.documentElement, gv = k => root.style.getPropertyValue('--ipe-g-' + k), theme57 = (ink, fog, quote) => { root.style.setProperty('--SmartThemeBodyColor', ink); root.style.setProperty('--SmartThemeBlurTintColor', fog); root.style.setProperty('--SmartThemeQuoteColor', quote); };
        const until57 = async (f, label) => { for (let i = 0; i < 200; i++) { if (f()) return check(true, label); await delay(20); } check(false, label); };
        check(!gv('ink') && !panel.querySelector('.ipe-glass-bg') && !G.ipeGlass.mo && !G.ipeGlass.onResize, '没用海玻璃时：html 上没有它的颜色、面板里没有那块窗户、也不盯着酒馆');
        d.body.insertAdjacentHTML('afterbegin', '<div id="bg1"></div>');
        const bg57 = d.querySelector('#bg1');
        /* jsdom 不解码图片：给一张上半黑、下半白的假图，看明暗量得对不对、雾抹没抹 */
        const rawImage = w.Image, rawCreate = d.createElement.bind(d); let imgMode = 'ok', loads = 0;
        w.Image = function(){ this.naturalWidth = 800; this.naturalHeight = 800; Object.defineProperty(this, 'src', { set: () => { loads++; setTimeout(() => imgMode === 'error' ? this.onerror() : this.onload(), 0); } }); };
        d.createElement = tag => tag !== 'canvas' ? rawCreate(tag) : { width: 0, height: 0, toDataURL: () => 'data:image/png;base64,FOG', getContext() { const cv = this; return { drawImage() {}, putImageData() {}, getImageData() {
            if (imgMode === 'tainted') throw Error('tainted');
            const n = cv.width * cv.height, data = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const v = imgMode === 'dark' ? 12 : i < n / 2 ? 0 : 255; data.set([v, v, v, imgMode === 'blank' ? 0 : 255], i * 4); } return { data }; } }; } };
        theme57('rgba(220, 220, 210, 1)', 'rgba(23, 23, 23, 0.6)', 'rgba(225, 138, 36, 1)');
        bg57.style.backgroundImage = 'url("/backgrounds/a.jpg")'; bg57.style.backgroundSize = 'cover';
        tt.click();
        check(settings.glassTheme === true && settings.taroTheme === false && settings.mistTheme === false && panel.classList.contains('ipe-glass') && d.body.classList.contains('ipe-skin-glass') && !d.body.classList.contains('ipe-skin-taro') && tt.title.indexOf('海玻璃') >= 0, '香芋波波再点一下是海玻璃 🫧：面板、body 都挂上自己的类');
        check(gv('ink') === '220,220,210' && gv('fog') === '23,23,23' && gv('acc') === '225,138,36' && !panel.classList.contains('ipe-mist') && !G.ipeThemeLight(), '颜色直接用酒馆主题的（字色、模糊底色、引号色）；字浅 = 深雾');
        const pane57 = () => panel.querySelector(':scope > .ipe-glass-bg');
        await until57(() => pane57() && pane57().style.display === '' && pane57().firstChild.style.backgroundImage.indexOf('data:image/png;base64,FOG') >= 0, '一层雾：面板里垫的是抹匀过的小图，不靠 backdrop-filter');
        const aBright = Number(gv('a'));
        check(loads === 1 && aBright > 0.5, '背景里有大片亮的：浅字下面的雾自动加厚（' + aBright + '）；图只读一次');
        check(pane57().firstChild.style.backgroundSize === 'cover', '窗户跟酒馆同一种铺法');
        /* 对齐：面板在哪儿、多高，窗户都跟酒馆背景重合 */
        const rect = (l, t, W, H) => () => ({ left: l, top: t, width: W, height: H, right: l + W, bottom: t + H }), rawPanelRect = panel.getBoundingClientRect;
        bg57.getBoundingClientRect = rect(0, 0, 390, 844); panel.getBoundingClientRect = rect(10, 180, 370, 590); w.dispatchEvent(new w.Event('resize'));
        const i57 = pane57().firstChild.style;
        check(i57.left === '-10px' && i57.top === '-180px' && i57.width === '390px' && i57.height === '844px', '窗户跟酒馆背景对齐（面板在 10,180，窗户往回挪 10,180）');
        /* 透明 / 浓雾 */
        const sel57 = d.querySelector('#ipe-glass-fog'), sel57d = d.querySelector('#iped-glass-fog');
        check(!!sel57 && !!sel57d && sel57.value === 'mist' && !!sel57.closest('#ipe-section-backup') && !!sel57d.closest('[data-ipe-fold="drawer-image-backup"]') && [...sel57.options].map(o => o.textContent).join() === '透明,一层雾,浓雾', '「备份与外观」里能选 透明 / 一层雾 / 浓雾，小面板、抽屉都有，默认一层雾');
        sel57d.value = 'clear'; sel57d.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(settings.glassFog === 'clear' && sel57.value === 'clear' && pane57().firstChild.style.backgroundImage.indexOf('a.jpg') >= 0, '在抽屉里选「透明」：小面板那边跟着变，窗户换成原图、不模糊');
        sel57.value = 'mist'; sel57.dispatchEvent(new w.Event('change', { bubbles: true }));
        /* 酒馆换背景、换主题：不用碰小海螺，自己跟上 */
        imgMode = 'dark'; bg57.style.backgroundImage = 'url("/backgrounds/night.jpg")';
        await until57(() => Number(gv('a')) === 0.36, '酒馆换成一张暗的背景：雾自己变薄（' + aBright + ' → 0.36）');
        theme57('#5a4650', 'rgba(255, 244, 248, 0.8)', '#e2789a');
        await until57(() => panel.classList.contains('ipe-mist') && d.body.classList.contains('ipe-skin-mist') && gv('fog') === '255,244,248', '酒馆换成粉色浅主题：字深 = 浅雾，雾是主题自己的奶粉色');
        w.eval('ipeZoomOpen')(d.querySelector('#ipe-base-template'));
        check(d.querySelector('#ipe-zoom-overlay').classList.contains('ipe-skin-glass') && d.querySelector('#ipe-zoom-overlay').classList.contains('ipe-mist'), '放大编辑框也跟着：海玻璃、浅底');
        d.querySelector('#ipe-zoom-overlay .ipe-zoom-close').click();
        /* 图读不了的几种 */
        imgMode = 'tainted'; bg57.style.backgroundImage = 'url("https://img.example.com/x.jpg")';
        await until57(() => pane57().classList.contains('ipe-glass-live') && pane57().firstChild.style.backgroundImage.indexOf('img.example.com') >= 0, '图床不让读像素：直接垫原图，模糊交给样式表');
        imgMode = 'blank'; bg57.style.backgroundImage = 'url("/backgrounds/__transparent.png")';
        /* 换图的一瞬间窗户本来就先收着，所以要等图读完、重画完（没有排着的重画）再看 */
        const blank57 = () => Object.keys(G.ipeGlass.bake).filter(u => u.indexOf('__transparent') >= 0).map(u => G.ipeGlass.bake[u])[0];
        await until57(() => blank57() && blank57().ready && !G.ipeGlass.timer && pane57().style.display === 'none', '背景是透明占位图 = 没有背景图：窗户收起来，面板自己半透明');
        imgMode = 'ok';
        const rawGCS = w.getComputedStyle;   // jsdom 不认多层背景，照真浏览器算出来的样子递给它
        w.getComputedStyle = (el, p) => el === bg57 ? { backgroundImage: 'linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.2)), url("http://localhost/backgrounds/b (1).jpg")', backgroundSize: 'auto, cover', backgroundPosition: '0% 0%, 50% 50%', backgroundRepeat: 'repeat, no-repeat', display: 'block', visibility: 'visible', opacity: '1' } : rawGCS.call(w, el, p);
        const fb57 = G.ipeGlassFindBg(); w.getComputedStyle = rawGCS;
        check(fb57 && fb57.url.indexOf('b (1).jpg') >= 0 && fb57.url.indexOf('"') < 0 && fb57.size === 'cover' && fb57.pos === '50% 50%' && fb57.rep === 'no-repeat', '图上叠了一层渐变的主题也认得出底下那张图（文件名带括号也行）');
        /* 看得清：五种主题 × 从黑到白的背景 × 三种浓淡，卡片上的字跟底都分得开 */
        let worst57 = 99, bad57 = [];
        for (const [ink, fog, q57] of [['rgb(220,220,210)', 'rgba(23,23,23,1)', 'rgb(225,138,36)'], ['#7a5c6b', 'rgba(255,244,248,.8)', '#ff9db8'], ['#ffffff', '#ffffff', '#ffffff'], ['#222', '#222', '#222'], ['rgba(128,128,128,.9)', 'rgba(120,120,120,.5)', 'gray']]) {
            theme57(ink, fog, q57);
            for (const lv of ['clear', 'mist', 'thick']) for (const b of [0, 60, 128, 190, 255]) {
                settings.glassFog = lv; const t = G.ipeGlassPalette([b, b, b]);
                const c = G.ipeGlassContrast(t.ink, G.ipeGlassMix(G.ipeGlassMix([b, b, b], t.fog, t.a), t.fog, .3)); worst57 = Math.min(worst57, c);
                if (c < 4 || G.ipeGlassContrast(t.acc, t.on) < 3) bad57.push(ink + ' ' + lv + ' ' + b + ' ' + c.toFixed(1));
            }
        }
        settings.glassFog = 'mist';
        check(bad57.length === 0, '字都读得清：字色和雾色撞在一起的主题也会自己分开（75 种搭配，最差对比度 ' + worst57.toFixed(1) + '）' + bad57.join('；'));
        check(JSON.stringify([G.ipeGlassParse('#fff'), G.ipeGlassParse('rgb(1 2 3 / 50%)'), G.ipeGlassParse('color(srgb 1 0 0.5)'), G.ipeGlassParse('oklch(0.5 0.1 20)')]) === '[[255,255,255,1],[1,2,3,0.5],[255,0,127.5,1],null]', '主题颜色的几种写法都认，认不了的回默认色');
        const px57 = new Uint8ClampedArray(9 * 9 * 4).fill(0); px57[40 * 4] = 255; G.ipeGlassSmooth(px57, 9, 9);
        check(px57[40 * 4] < 40 && px57[41 * 4] > 0 && px57[31 * 4] > 0, '抹雾：一个亮点被抹开到四周');
        /* 2.58.0 浮标是一颗肥皂泡：中间几乎全透、只有边上有薄膜；面板的泡泡感 */
        const cap58 = d.querySelector('#ipe-chat-quick-entry'), rects58 = [...cap58.querySelectorAll('svg > g.ipe-cap-glass > rect')], head58 = 'html body.ipe-skin-glass:not(#_) #ipe-chat-quick-entry ';
        const a58 = ['clear', 'mist', 'thick'].map(lv => { settings.glassFog = lv; return G.ipeGlassPalette([20, 20, 20]).cap; }); settings.glassFog = 'mist';
        check(a58[0] <= .1 && a58[1] <= .2 && a58[2] <= .35 && a58[0] < a58[1] && a58[1] < a58[2] && css.includes('#pkIPE-bg stop { stop-color: rgb(var(--ipe-g-fog)) !important; stop-opacity: var(--ipe-g-cap); }'), '浮标中间是透的：雾只有一点点（' + a58.join(' / ') + '），越浓的档越厚');
        check(rects58.length === 3 && cap58.querySelector('.ipe-cap-glass').getAttribute('fill') === 'none' && rects58.every(r => !r.getAttribute('fill')) && cap58.querySelector('.ipe-cap-glass').style.display === 'none' && cap58.querySelectorAll('.ipe-cap-glass circle animate').length === 3, '浮标里有一颗泡泡：三圈薄膜都是空心的，三个小泡泡会浮；平时藏着');
        check(css.includes(head58 + 'svg > g.ipe-cap-glass { display: inline !important; }') && css.includes(head58 + 'svg > circle { display: none !important; }') && css.includes(head58 + '.ipe-cap-glass :is(rect, circle) { stroke: url(#pkIPE-film) !important; }') && [1, 2, 3, 4, 5].every(n => css.includes('.ipe-cap-glass stop:nth-child(' + n + ') { stop-color: var(--ipe-film-' + n + ')') && (css.match(new RegExp('--ipe-film-' + n + ': #', 'g')) || []).length === 2) && !!cap58.querySelector('#pkIPE-film') && cap58.querySelectorAll('#pkIPE-film stop').length === 5, '海玻璃时换成泡泡：收起涟漪，薄膜五种颜色，深浅主题各一组');
        check(/#ipe-chat-quick-entry svg text \{[^}]*stroke: rgba\(var\(--ipe-g-fog\), \.\d+\)[^}]*paint-order: stroke/.test(css), 'IPE 三个字带一圈雾边，压在聊天字上也认得出');
        check(String(capD.style.getPropertyValue('filter')).indexOf('0,0,0') < 0, '泡泡不用黑影子（会从透明的地方透出来）');
        const float58 = decodeURIComponent((css.match(/--bub-float: url\("data:image\/svg\+xml,([^"]+)"\)/) || [])[1] || ''), fd58 = new w.DOMParser().parseFromString(float58, 'image/svg+xml');
        const out58 = [...fd58.querySelectorAll('use')].map(u => u.getAttribute('transform').match(/[\d.]+/g).map(Number)).filter(([x, y, k]) => x - 10.4 * k < 0 || x + 10.4 * k > 60 || y - 10.4 * k < 0 || y + 10.4 * k > 640);
        check(!fd58.querySelector('parsererror') && fd58.querySelectorAll('use').length >= 8 && out58.length === 0, '两边飘的小泡泡：小图是好的，没有哪个被图边切掉一块（' + fd58.querySelectorAll('use').length + ' 个）');
        check(css.includes(':is(body, .ipe-zoom-overlay, .ipe-notice).ipe-skin-glass {'), '弹层、通知卡也拿得到泡泡的颜色');
        /* 2.58.1 酒馆给每个勾选框的 ::before 画一个勾，会压在开关圆点上：小面板、抽屉十一套皮肤都不画；弹层里的勾选列表靠它看选没选，不能一起去掉 */
        const tick58 = css.split('}').filter(r => /checkbox"\]::before/.test(r)).map(r => r.slice(0, r.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').trim() + ' =>' + r.slice(r.indexOf('{') + 1));
        check(tick58.length === 1 && tick58[0].includes('html #ipe-panel#ipe-panel .ipe-section-body input[type="checkbox"]::before') && tick58[0].includes('html body:not(#_) #ipe-drawer#ipe-drawer input[type="checkbox"]::before') && /=> content: none !important; $/.test(tick58[0]) && !/ipe-skin-|ipe-zoom|gacha/.test(tick58[0]), '开关圆点上没有酒馆那个黑勾：小面板、抽屉每套皮肤都一样，弹层里的勾选列表不受影响');
        /* 2.58.2 草莓团子 / 奥利奥 / 香芋波波：酒馆把勾选框整体调亮两成，关着时的浅底成了白的，白圆点看不见 */
        const off58 = ['dango', 'oreo', 'taro'].map(k => { const m = css.match(new RegExp('body\\.ipe-skin-' + k + ' #ipe-drawer \\{ --ipe-sw-off: (#\\w{6}); --ipe-sw-knob: (#\\w{6});')), c = h => G.ipeGlassParse(h).slice(0, 3); return m ? G.ipeGlassContrast(c(m[1]), c(m[2])) : 0; });
        check(off58.every(x => x >= 1.45) && css.includes('html #ipe-panel#ipe-panel:is(.ipe-dango, .ipe-oreo, .ipe-taro) .ipe-section-body input[type="checkbox"],\nhtml body:is(.ipe-skin-dango, .ipe-skin-oreo, .ipe-skin-taro):not(#_) #ipe-drawer#ipe-drawer input[type="checkbox"] { filter: none !important; }'), '草莓团子、奥利奥、香芋波波：开关关着时看得见圆点（圆点和底的对比 ' + off58.map(x => x.toFixed(2)).join(' / ') + '，不再被酒馆调亮）');
        const css57 = css.slice(css.indexOf('海玻璃 🫧（2.57.0）'), css.indexOf('2.38.1 抽屉按钮不吃酒馆主题的特效'));
        check(css57.length > 3000 && !/backdrop-filter|animation|transition/.test(css57) && (css57.match(/filter:/g) || []).length === 1, '这套皮肤不用 backdrop-filter、不加动画（iPhone 上那是每一帧重算一遍的）');
        w.Image = rawImage; d.createElement = rawCreate; panel.getBoundingClientRect = rawPanelRect;
        tt.click();
        check(!settings.glassTheme && !panel.classList.contains('ipe-glass') && !d.body.classList.contains('ipe-skin-glass') && !panel.querySelector('.ipe-glass-bg') && !/--ipe-g-/.test(root.getAttribute('style') || '') && !G.ipeGlass.mo && !G.ipeGlass.onResize, '换走海玻璃：窗户拆掉、html 上的颜色抹掉、不再盯着酒馆');
        bg57.remove(); ['BodyColor', 'BlurTintColor', 'QuoteColor'].forEach(k => root.style.removeProperty('--SmartTheme' + k));
        // 2.59.0 七套基础款各有各的花纹：小图是好的、七套不重样；只管这七套，别的四套不碰；浮标每套只露出自己的图案，藏着的不动
        const sec59 = css.slice(css.indexOf('七套基础款各有各的花纹（2.59.0）'), css.indexOf('海玻璃 🫧（2.57.0）')), base59 = ['night', 'mist', 'apricot', 'jade', 'beach', 'pearl', 'lemon'], rest59 = ['dango', 'oreo', 'taro', 'glass'];
        const arts59 = base59.map(k => ({ k, r: (sec59.split('\n').find(l => l.includes((k === 'night' ? 'html #ipe-panel, html #ipe-drawer' : 'html #ipe-panel.ipe-' + k + ', html body.ipe-skin-' + k + ' #ipe-drawer') + ' { --pt-head: ')) || '') }));
        const svgs59 = arts59.map(x => [...x.r.matchAll(/url\("data:image\/svg\+xml,([^"]+)"\)/g)].map(m => new w.DOMParser().parseFromString(decodeURIComponent(m[1]), 'image/svg+xml')));
        const broken59 = svgs59.flatMap((l, i) => l.flatMap(x => x.querySelector('parsererror') || !x.documentElement.getAttribute('viewBox') ? [base59[i] + ' 图坏了'] : [...x.querySelectorAll('use')].map(u => u.getAttribute('href')).filter(h => !x.querySelector(h)).map(h => base59[i] + ' 缺 ' + h)));
        check(svgs59.every((l, i) => l.length === (base59[i] === 'night' ? 3 : 2)) && broken59.length === 0, '七套花纹的小图都是好的，用到的图形都画了' + broken59.join('；'));
        check(new Set(arts59.map(x => x.r.replace(/^.*?--pt-head/, ''))).size === 7 && arts59.every(x => ['--pt-head: ', '--pt-bg: ', '--pt-card: ', '--pt-foot: '].every(v => x.r.includes(v))), '七套不重样，每套都有标题栏小景、底纹、卡片标题条和页脚的垫色');
        check(sec59.length > 3000 && !/(^|[\s;{])(filter|backdrop-filter|-webkit-backdrop-filter|animation|will-change|transition)\s*:/m.test(sec59), '花纹是静止的：不用滤镜 / 模糊 / 动画（iPhone 上滚动不变卡）');
        const rules59 = sec59.slice(sec59.indexOf('*/') + 2).replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(r => r.slice(0, r.lastIndexOf('{'))).filter(x => x.trim()).flatMap(x => x.split(/,\s*(?=html )/)).map(x => x.trim().replace(/::before$/, '')).filter(x => x.startsWith('html'));
        const pick59 = css.split('}').filter(r => /\{ display: inline !important; $/.test(r) && r.includes('g.ipe-cap-')).flatMap(r => r.slice(0, r.lastIndexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').split(/,\s*(?=html )/)).map(x => x.trim());
        const cap59 = d.querySelector('#ipe-chat-quick-entry'), arts = [...cap59.querySelectorAll('svg > g[class*="ipe-cap-"]')], bad59 = [], mv59 = {};
        const paint59 = () => rules59.filter(r => /ipe-footer|ipe-panel-header|inline-drawer-toggle|inline-drawer-content$|#ipe-panel#ipe-panel:not\([^)]*\)$/.test(r)).filter(r => d.querySelector(r)).length;
        for (let i = 0; i < 11; i++) {
            const t = w.eval('ipeThemeCurrent()'), shown = arts.filter(g => pick59.some(r => g.matches(r))).map(g => g.getAttribute('class').split(' ').pop());
            if (shown.join() !== 'ipe-cap-' + t) bad59.push(t + ' 露出来的是 ' + (shown.join('、') || '空的'));
            if ((paint59() > 0) !== base59.includes(t)) bad59.push(t + (paint59() ? ' 被铺了花纹' : ' 没铺上花纹'));
            const live = [...cap59.querySelectorAll('animate')].map(a => a.closest('g[class*="ipe-cap-"]')).filter(Boolean), ring = cap59.querySelectorAll('svg > circle > animate').length;
            mv59[t] = live.length + ring;
            if (live.some(g => !g.classList.contains('ipe-cap-' + t)) || ring !== (rest59.includes(t) ? 0 : 2)) bad59.push(t + ' 藏着的图案还在动');
            tt.click();
        }
        check(w.eval('ipeThemeCurrent()') === 'night' && arts.length === 11 && bad59.length === 0, '十一套轮一圈：浮标每套只露自己的图案，花纹只铺在七套基础款上' + bad59.join('；'));
        check(Object.keys(mv59).every(k => k === 'oreo' ? mv59[k] === 0 : mv59[k] >= 2 && mv59[k] <= 4) && mv59.taro === 3 && mv59.dango === 3 && mv59.glass === 3 && cap59.querySelectorAll('animate').length === mv59.night, '浮标里只有正在用的那套在动，换走再换回来还会动（奥利奥本来就不动）：' + JSON.stringify(mv59));
        settings.quickEntryMotion = false; w.eval('ipeRebuildQuickButton()'); tt.click();
        const still59 = d.querySelectorAll('#ipe-chat-quick-entry animate').length; for (let i = 0; i < 10; i++) tt.click();
        settings.quickEntryMotion = true; w.eval('ipeRebuildQuickButton()');
        check(still59 === 0 && d.querySelectorAll('#ipe-chat-quick-entry animate').length === mv59.night, '关了「浮标动效」再换皮肤：还是一个都不动；打开就回来');
        const bare59 = ['#ipe-panel #ipe-ledger-chatkey', '#ipe-panel .ipe-desk-settings > h3', '#ipe-drawer #iped-ledger-chatkey', '#ipe-drawer .ipe-desk-settings > h3', '#ipe-drawer .inline-drawer-content > div:last-child:not([data-ipe-tab])', '#ipe-panel #ipe-section-ledger > .ipe-section-header', '#ipe-panel #ipe-section-bind > .ipe-section-header'].map(x => d.querySelector(x)), plate59 = sec59.split('\n').filter(l => l.includes('border-radius') && !l.includes('::before')).join('\n');
        check(bare59.every(e => e && e.textContent.trim() && rules59.some(r => e.matches(r))) && ['#ipe-ledger-chatkey, .ipe-desk-settings > h3', '#iped-ledger-chatkey, .ipe-desk-settings > h3', ':is(#ipe-section-ledger, #ipe-section-bind) > .ipe-section-header'].every(x => plate59.includes(x) || sec59.includes(x)), '直接写在底上的几处字（当前聊天、规则与连接、署名、挂账 / 预设的大标题）都垫了底，花纹不从字中间穿过去');
        check(settings.mistTheme === false && settings.taroTheme === false && settings.oreoTheme === false && settings.dangoTheme === false && settings.lemonTheme === false && settings.pearlTheme === false && !panel.classList.contains('ipe-oreo') && !panel.classList.contains('ipe-dango') && !panel.classList.contains('ipe-lemon') && !panel.classList.contains('ipe-mist'), '海玻璃再点一下回到月潮');
        check(!d.body.classList.contains('ipe-skin-mist') && !d.body.classList.contains('ipe-skin-lemon') && !d.body.classList.contains('ipe-skin-dango') && !d.body.classList.contains('ipe-skin-oreo') && !d.body.classList.contains('ipe-skin-taro') && !panel.classList.contains('ipe-taro'), '月潮：body 上没有任何 ipe-skin-* 类');
        check(String(capD.style.getPropertyValue('filter')).indexOf('rgba(0,0,0') >= 0, '回到月潮：浮标投影换回原来的');

        // 2.19.15 预设下拉按拼音排序（显示顺序），存储顺序与选中项不动
        w.eval('window.ui.ipeRefreshTemplateEditors = ipeRefreshTemplateEditors; window.ui.ipeGetBaseTemplates = ipeGetBaseTemplates; window.ui.ipeRefreshAnchorEditors = ipeRefreshAnchorEditors;');
        settings.baseTemplatesJson = JSON.stringify([
            { id: 'tpl_a', name: '月潮', value: 'a' }, { id: 'tpl_b', name: '杏岸', value: 'b' }, { id: 'tpl_c', name: '预设10', value: 'c' },
            { id: 'tpl_d', name: '海雾', value: 'd' }, { id: 'tpl_e', name: '预设2', value: 'e' }]);
        settings.activeBaseTemplate = 'tpl_b';
        w.ui.ipeRefreshTemplateEditors();
        const optNames = [...d.querySelector('#ipe-template-slot').options].map(o => o.textContent);
        const pos = n => optNames.indexOf(n);
        check(pos('海雾') < pos('杏岸') && pos('杏岸') < pos('月潮') && pos('预设2') < pos('预设10'), '模板下拉按拼音排：海雾 → 杏岸 → 月潮，预设2 在 预设10 前（' + optNames.join(' ') + '）');
        check(d.querySelector('#ipe-template-slot').value === 'tpl_b' && d.querySelector('#iped-reinject-tpl').value === 'tpl_b', '排序后当前选中的模板不变');
        check(w.ui.ipeGetBaseTemplates().map(x => x.name).join(' ') === '月潮 杏岸 预设10 海雾 预设2', '存储顺序仍是先后顺序，只有下拉显示在排');
        settings.anchorPresetsJson = JSON.stringify([{ id: 'anchor_1', name: '张三', value: '' }, { id: 'anchor_2', name: '阿宝', value: '' }, { id: 'anchor_3', name: 'Lina', value: '' }]);
        w.ui.ipeRefreshAnchorEditors();
        const ancNames = [...d.querySelector('#ipe-anchor-slot').options].map(o => o.textContent);
        check(ancNames.indexOf('阿宝') < ancNames.indexOf('张三'), '锚点下拉同样按拼音排（' + ancNames.join(' ') + '）');

        // 2.28.2 画风分组：名字前缀「古.」自动归组，也能手动指定；分组下拉筛选，「全部」按组分段
        w.eval('window.ui.ipeImgPackBuild = ipeImgPackBuild; window.ui.ipeImgPackImportText = ipeImgPackImportText; window.ui.ipeTplGroupOf = ipeTplGroupOf;');
        settings.baseTemplatesJson = JSON.stringify([
            { id: 'g1', name: '古.烟波唯美', value: 'x' }, { id: 'g2', name: '古.京城繁华', value: 'x' }, { id: 'g3', name: '古. 螺钿漆画', value: 'x' },
            { id: 'm1', name: '浮光都市', value: 'x', group: '现代' }, { id: 'm2', name: '霓虹九龙', value: 'x', group: '现代' },
            { id: 'u1', name: '二次动漫', value: 'x' }]);
        settings.activeBaseTemplate = 'm1'; settings.imgTplGroupFilter = '';
        w.ui.ipeRefreshTemplateEditors();
        const gf = d.querySelector('#ipe-template-group-filter'), gfd = d.querySelector('#iped-template-group-filter');
        const slot = d.querySelector('#ipe-template-slot');
        const optTexts = sel => [...sel.options].map(o => o.textContent);
        check(gf && gfd, '浮窗、抽屉都有分组筛选');
        check(gf.compareDocumentPosition(slot) & w.Node.DOCUMENT_POSITION_FOLLOWING, '分组筛选在模板下拉前面');
        check(JSON.stringify(optTexts(gf)) === JSON.stringify(['全部（6）', '古（3）', '现代（2）', '未分组（1）']), '分组下拉：全部 + 各组带数量，未分组放最后（' + optTexts(gf).join(' ') + '）');
        check(w.ui.ipeTplGroupOf({ name: '古. 螺钿漆画', group: '' }) === '古', '「古. 螺钿漆画」带空格也归「古」');
        check(w.ui.ipeTplGroupOf({ name: '2.5D 厚涂', group: '' }) === '' && w.ui.ipeTplGroupOf({ name: '浮光都市', group: '' }) === '', '「2.5D 厚涂」不当成「2」组；没前缀的不归组');
        const ogs = [...slot.querySelectorAll('optgroup')].map(g => g.label);
        check(JSON.stringify(ogs) === JSON.stringify(['古', '现代', '未分组']), '「全部」时模板下拉按组分段（' + ogs.join(' ') + '）');
        check(slot.value === 'm1', '分段后当前选中不变');
        check(d.querySelector('#ipe-reinject-tpl').querySelectorAll('optgroup').length === 3, '换画风重注入的快捷下拉也按组分段');
        gf.value = '古'; gf.dispatchEvent(new w.Event('change'));
        check(settings.imgTplGroupFilter === '古' && gfd.value === '古', '选「古」：记住筛选，抽屉同步');
        const names = optTexts(slot);
        check(names.length === 4 && names[0].includes('当前') && names[0].includes('浮光都市') && names.slice(1).every(n => n.startsWith('古.')), '只列古风三个；当前那套不在这组时顶上标「当前」（' + names.join(' / ') + '）');
        check(settings.activeBaseTemplate === 'm1', '筛选不会偷偷换掉当前画风');
        slot.value = 'g2'; slot.dispatchEvent(new w.Event('change'));
        check(settings.activeBaseTemplate === 'g2' && optTexts(slot).length === 3, '在组里选一个：切过去，「当前」那行消失');
        const gs = d.querySelector('#ipe-template-group');
        check(gs && gs.value === '古' && optTexts(gs).some(x => x.includes('新建分组')) && optTexts(gs).some(x => x.includes('改名')), '所属分组下拉：显示「古」，带新建分组、给这组改名');
        w.prompt = () => '古风';
        gs.value = '__rename__'; gs.dispatchEvent(new w.Event('change'));
        const tl = () => JSON.parse(settings.baseTemplatesJson);
        check(tl().filter(x => x.group === '古风').length === 3 && settings.imgTplGroupFilter === '古风', '「古」改名「古风」：三个都换组，筛选跟着走');
        check(optTexts(gf).includes('古风（3）') && !optTexts(gf).some(x => x.startsWith('古（')), '分组下拉换成「古风」');
        w.prompt = () => '韩漫';
        gs.value = '__new__'; gs.dispatchEvent(new w.Event('change'));
        check(tl().find(x => x.id === 'g2').group === '韩漫' && settings.imgTplGroupFilter === '韩漫' && slot.value === 'g2', '新建分组「韩漫」：当前画风移过去，筛选跟过去');
        gs.value = ''; gs.dispatchEvent(new w.Event('change'));
        check(tl().find(x => x.id === 'g2').group === '__none__' && w.ui.ipeTplGroupOf(tl().find(x => x.id === 'g2')) === '', '设成未分组：带「古.」前缀也不再自动归组');
        check(settings.imgTplGroupFilter === '__none__', '筛选跟到「未分组」');
        gf.value = '现代'; gf.dispatchEvent(new w.Event('change'));
        d.querySelector('#ipe-template-add').click();
        const added = tl()[tl().length - 1];
        check(added.group === '现代' && settings.activeBaseTemplate === added.id, '筛着「现代」时新增模板：直接归进现代');
        // 预设包带分组
        const pack = w.ui.ipeImgPackBuild('all');
        check(pack.templates.find(x => x.id === 'm2').group === '现代', '导出预设包带上分组');
        const pack2 = JSON.parse(JSON.stringify(pack)); pack2.templates.find(x => x.id === 'm2').group = '港风';
        w.confirm = () => true;
        w.ui.ipeImgPackImportText(JSON.stringify(pack2));
        check(tl().find(x => x.id === 'm2').group === '港风', '导入预设包：分组跟着换');
        gf.value = ''; gf.dispatchEvent(new w.Event('change'));

        // 2.27.7 正文标签：浮窗、抽屉的生图页和挂账页各一格，是同一个设置；改一格四格跟着变，清空也存得住
        w.eval('window.ui.ipeBodyTagBindUI = ipeBodyTagBindUI;');
        w.ui.ipeBodyTagBindUI();
        const btIds = ['ipe-body-tag', 'iped-body-tag', 'ipe-ledger-body-tag', 'iped-ledger-body-tag'];
        const bt = id => d.querySelector('#' + id);
        check(btIds.every(id => bt(id) && bt(id).value === 'content'), '正文标签四格都在（浮窗 / 抽屉 × 生图 / 挂账），默认都显示 content');
        check(!!bt('ipe-body-tag').closest('#ipe-section-extract-rules') && !!bt('iped-body-tag').closest('[data-ipe-fold="drawer-image-rules"]'), '生图那格在「提取规则」里');
        check(['ipe-ledger-body-tag', 'iped-ledger-body-tag'].every(id => { const f = bt(id).closest('details'); return f && f.querySelector('summary').textContent.includes('喂给副 AI') && !!bt(id).closest('.ipe-desk-settings'); }), '挂账那格在副 AI 的「喂给副 AI 什么」里（2.29.0 从「高级设置」改的名）');
        bt('ipe-body-tag').value = '<正文>， main';
        bt('ipe-body-tag').dispatchEvent(new w.Event('change'));
        check(settings.bodyTag === '正文, main' && btIds.every(id => bt(id).value === '正文, main'), '改生图那格：存成「正文, main」（带尖括号、全角逗号都认），四格一起变');
        check(d.querySelector('#ipe-status').textContent.includes('<正文> / <main>') && d.querySelector('#iped-status').textContent.includes('<正文> / <main>'), '生图状态行说正文标签改成了什么');
        bt('iped-ledger-body-tag').value = '';
        bt('iped-ledger-body-tag').dispatchEvent(new w.Event('change'));
        check(settings.bodyTag === '' && btIds.every(id => bt(id).value === ''), '清空挂账那格：存成空（不会被默认值顶回 content），四格一起空');
        check(d.querySelector('#ipe-ledger-status').textContent.includes('清空') && d.querySelector('#ipe-ledger-status').textContent.includes('只拦空回'), '挂账状态行说清空了：照老样子认 <content>，只拦空回');
        bt('ipe-ledger-body-tag').value = '</content>';
        bt('ipe-ledger-body-tag').dispatchEvent(new w.Event('change'));
        check(settings.bodyTag === 'content' && btIds.every(id => bt(id).value === 'content'), '填成 </content> 也认得：改回 content');
        // 2.27.8 开场白开关：浮窗预览区、抽屉顶上各一个，都在「自动注入」下面；默认开着，改一个两个一起变
        w.eval('window.ui.ipeGreetingBindUI = ipeGreetingBindUI;');
        w.ui.ipeGreetingBindUI();
        const gp = d.querySelector('#ipe-auto-greeting'), gd = d.querySelector('#iped-auto-greeting');
        check(gp && gd && gp.checked && gd.checked, '开场白开关浮窗、抽屉各一个，默认开着');
        check(gp.closest('label').parentElement.previousElementSibling.querySelector('#ipe-auto-inject') && gd.closest('label').parentElement.previousElementSibling.querySelector('#iped-auto-inject'), '两个开关都紧挨在「自动注入」下面');
        gp.checked = false; gp.dispatchEvent(new w.Event('change'));
        check(settings.imgAutoGreeting === false && !gd.checked && d.querySelector('#ipe-status').textContent.includes('开场白不自动出图'), '关掉浮窗那个：存下来，抽屉那个跟着关，状态行说开场白不自动出图了');
        gd.checked = true; gd.dispatchEvent(new w.Event('change'));
        check(settings.imgAutoGreeting === true && gp.checked, '打开抽屉那个：浮窗那个跟着开');
        // 2.28.4 重新生成（自动注入）：浮窗、抽屉两颗都标着，一开始就能点
        const rr = [d.querySelector('#ipe-btn-reroll'), d.querySelector('#iped-btn-reroll')];
        check(rr[0] && rr[1] && rr[0].textContent === '重新生成（自动注入）' && rr[1].value === '重新生成（自动注入）' && !rr[0].disabled && !rr[1].disabled, '「重新生成（自动注入）」浮窗、抽屉两颗都标着，一开始就能点');
        // 2.28.5 重 roll 时这一发不带「本轮必须」：浮窗、抽屉各一个开关，贴耳开关底下；关键词格在「贴耳细节」里
        const rt = [d.querySelector('#ipe-ledger-reroll-trim'), d.querySelector('#iped-ledger-reroll-trim')];
        const rk = [d.querySelector('#ipe-ledger-reroll-kw'), d.querySelector('#iped-ledger-reroll-kw')];
        check(rt.every(Boolean) && rk.every(Boolean) && rk.every(el => { const f = el.closest('details'); return f && f.querySelector('summary').textContent.includes('贴耳细节'); }), '「重 roll 时这一发不带本轮必须」浮窗、抽屉都有；关键词格在「贴耳细节」里');
        // 2.28.8 A 社官方地址：拉模型、测试连接都带上浏览器直连要的头，模型一次拉全；Load failed 时卡片说清楚是浏览器没让看到回应，别再让人去查 /models 和 key
        const calls3 = [];
        let anthropicUp = true;
        w.fetch = async (url, opts) => {
            calls3.push({ url, headers: (opts && opts.headers) || {} });
            if (anthropicUp && url.indexOf('api.anthropic.com') >= 0) return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { type: 'model', id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }], has_more: false, first_id: 'claude-opus-5-5', last_id: 'claude-sonnet-5-5' }) };
            throw new TypeError('Load failed');
        };
        const lastCall = () => calls3[calls3.length - 1] || { url: '', headers: {} };
        const cardWith = s => [...d.querySelectorAll('#ipe-notice-stack .ipe-notice-body')].map(el => el.textContent).find(t => t.indexOf(s) >= 0) || '';
        endpoint.value = 'https://api.anthropic.com/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        key.value = 'sk-ant-x'; key.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(lastCall().url === 'https://api.anthropic.com/v1/models?limit=1000' && lastCall().headers['anthropic-dangerous-direct-browser-access'] === 'true' && lastCall().headers['x-api-key'] === 'sk-ant-x' && !('Authorization' in lastCall().headers), 'A 社官方地址：拉模型带上直连头、key 走 x-api-key、一次拉全（limit=1000）');
        check(JSON.stringify(options(modelSel)) === JSON.stringify(['', 'claude-opus-5-5', 'claude-sonnet-5-5']), '官方的模型列表照常进下拉');
        d.querySelector('#ipe-btn-test').click(); await delay(50);
        check(lastCall().url === 'https://api.anthropic.com/v1/chat/completions' && lastCall().headers['anthropic-dangerous-direct-browser-access'] === 'true' && d.querySelector('#ipe-status').textContent.indexOf('连接成功') === 0, '「测试连接」也带直连头');
        endpoint.value = 'https://relay.example/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(lastCall().url === 'https://relay.example/v1/models' && !('anthropic-dangerous-direct-browser-access' in lastCall().headers) && lastCall().headers.Authorization === 'Bearer sk-ant-x' && !('x-api-key' in lastCall().headers), '中转：地址、请求头都跟以前一样（照旧 Bearer）');
        const relayCard = cardWith('https://relay.example/v1/models');
        check(relayCard.indexOf('一个回应都没让插件看到') >= 0 && relayCard.indexOf('跨域') >= 0 && relayCard.indexOf('常见原因：这个中转不提供 /models') < 0 && relayCard.indexOf('官方有地区限制') < 0, 'Load failed：卡片说是浏览器没让插件看到回应（跨域 / 网络），不再让人去查 /models 和 key');
        check(d.querySelector('#ipe-models-status').textContent.indexOf('跨域') >= 0, '按钮下方那行也补了一句');
        anthropicUp = false;
        endpoint.value = 'https://api.anthropic.com/v1'; endpoint.dispatchEvent(new w.Event('input', { bubbles: true }));
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(cardWith('https://api.anthropic.com/v1/models?limit=1000').indexOf('api.anthropic.com（官方有地区限制）') >= 0, '官方地址还是 Load failed：卡片提醒看手机网络能不能连上官方');
        d.querySelector('#ipe-btn-test').click(); await delay(50);
        check(d.querySelector('#ipe-status').textContent.indexOf('连接失败：Load failed') === 0 && d.querySelector('#ipe-status').textContent.indexOf('跨域') >= 0, '「测试连接」Load failed 也补一句');
        // 2.28.9 官方地址带上 anthropic-version；报错卡片第一行先说原因（A 社的 JSON 报错只留 type 和 message），请求地址放后面
        anthropicUp = true;
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        check(lastCall().headers['anthropic-version'] === '2023-06-01', '官方地址：拉模型带上 anthropic-version');
        d.querySelector('#ipe-btn-test').click(); await delay(50);
        check(lastCall().headers['anthropic-version'] === '2023-06-01', '「测试连接」也带');
        w.fetch = async (url, opts) => {
            calls3.push({ url, headers: (opts && opts.headers) || {} });
            return { ok: false, status: 400, text: async () => JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' }, request_id: 'req_011x' }) };
        };
        d.querySelector('#ipe-btn-models').click(); await delay(50);
        const creditCard = cardWith('credit balance');
        check(creditCard.indexOf('HTTP 400：invalid_request_error：Your credit balance is too low') === 0 && creditCard.indexOf('余额不够') > 0 && creditCard.indexOf('{"type"') < 0 && creditCard.indexOf('请求地址：https://api.anthropic.com/v1/models?limit=1000') > 0, '报错卡片第一行就是原因（余额不够），不再是半截 JSON 壳；请求地址挪到后面');
        check(d.querySelector('#ipe-models-status').textContent.indexOf('余额不够') >= 0, '按钮下方那行也看得到原因');
        d.querySelector('#ipe-btn-test').click(); await delay(50);
        check(d.querySelector('#ipe-status').textContent.indexOf('连接失败：HTTP 400：invalid_request_error：Your credit balance') === 0, '「测试连接」的报错也只留原因');
        // 2.28.10 自动提取开关说清楚自己管什么：抽屉里那个勾叫「自动提取」（以前叫「启用」，像总开关）；浮窗的小开关带说明；关上时两处状态行都直说
        const en = [d.querySelector('#ipe-enabled'), d.querySelector('#iped-enabled')];
        check(en[1].closest('label').textContent.trim() === '自动提取' && String(en[0].closest('label').getAttribute('title')).indexOf('自动提取') === 0, '抽屉里的勾叫「自动提取」，浮窗的小开关带说明');
        en[1].checked = false; en[1].dispatchEvent(new w.Event('change'));
        check(settings.enabled === false && !en[0].checked && d.querySelector('#ipe-status').textContent.indexOf('自动提取关着') === 0 && d.querySelector('#iped-status').textContent.indexOf('自动提取关着') === 0, '关掉抽屉那个：浮窗那个跟着关，两处状态行都说关着');
        en[0].checked = true; en[0].dispatchEvent(new w.Event('change'));
        check(settings.enabled === true && en[1].checked && d.querySelector('#ipe-status').textContent.indexOf('自动提取打开了') === 0, '打开浮窗那个：抽屉那个跟着开，状态行说打开了');
        // 2.28.11 思考强度：浮窗、抽屉各一个下拉（生图在人物锁「更多」里，挂账在高级设置里），改一个另一个跟着变
        const ef = [d.querySelector('#ipe-img-effort'), d.querySelector('#iped-img-effort')];
        check(ef.every(Boolean) && ef.every(s => s.options.length === 7 && s.value === '') && ef[1].closest('details').querySelector('summary').textContent.indexOf('思考强度') >= 0, '生图思考强度下拉浮窗、抽屉各一个，默认自动');
        ef[1].value = 'medium'; ef[1].dispatchEvent(new w.Event('change'));
        check(settings.imgReasoningEffort === 'medium' && ef[0].value === 'medium' && d.querySelector('#ipe-status').textContent.indexOf('思考强度 = medium') === 0, '改抽屉那个：存下来，浮窗那个跟着变，状态行说一声');
        const lef = [d.querySelector('#ipe-ledger-effort'), d.querySelector('#iped-ledger-effort')];
        check(lef.every(s => s && s.options.length === 7 && s.options[0].textContent === '自动（模型默认）'), '挂账那两个下拉的档位一样，第一项「自动」');
        // 2.28.13 开场白也自动挂账：浮窗、抽屉各一个，自动挂账底下；默认开，改一个两个一起变
        const lg = [d.querySelector('#ipe-ledger-auto-greeting'), d.querySelector('#iped-ledger-auto-greeting')];
        check(lg.every(Boolean) && lg.every(el => el.checked) && lg.every((el, i) => !!(d.querySelector(i ? '#iped-ledger-auto' : '#ipe-ledger-auto').compareDocumentPosition(el) & w.Node.DOCUMENT_POSITION_FOLLOWING)), '挂账开场白开关浮窗、抽屉各一个，默认开，紧跟自动挂账');
        lg[1].checked = false; lg[1].dispatchEvent(new w.Event('change'));
        check(settings.ledgerAutoGreeting === false && !lg[0].checked && d.querySelector('#ipe-ledger-status').textContent.indexOf('开场白不自动挂账了') >= 0, '关掉抽屉那个：存下来，浮窗那个跟着关，状态行说一声');
        lg[0].checked = true; lg[0].dispatchEvent(new w.Event('change'));
        check(settings.ledgerAutoGreeting === true && lg[1].checked, '打开浮窗那个：抽屉那个跟着开');
        // 2.30.0 体检入口：面板标题栏一个 🩺、抽屉页签底下一个「🩺 体检」，两页都点得到；点开是只读的全屏报告
        const dg = [d.querySelector('#ipe-diag-open'), d.querySelector('#iped-diag-open')];
        check(dg.every(Boolean) && !!dg[0].closest('.ipe-panel-header') && !dg[1].closest('[data-ipe-tab]') && !!dg[1].closest('.inline-drawer-content'), '体检入口：面板在标题栏，抽屉在页签外面（生图、挂账两页都看得到）');
        dg[1].click();
        const dov = d.querySelector('#ipe-zoom-overlay');
        check(!!dov && dov.querySelector('.ipe-zoom-ta').readOnly && dov.querySelector('.ipe-zoom-ta').value.indexOf('🐚 小海螺体检') === 0 && !!dov.querySelector('.ipe-diag-copy') && !!dov.querySelector('.ipe-diag-clear'), '抽屉的「🩺 体检」点开：只读报告，带「复制」「清空」');
        dov.querySelector('.ipe-zoom-close').click();
        check(!d.querySelector('#ipe-zoom-overlay'), '关闭后弹层收起');
        // 2.31.0 画风模板、挂账规则（2.33.0 加上提取规则）「🔒 锁到这张卡」：浮窗、抽屉各一排，跟各自的预设下拉在同一块里；锁、解锁两边一起变
        [['template', 'templateCardLockJson', 'activeBaseTemplate'], ['ledger-prompt', 'ledgerRuleCardLockJson', 'activeLedgerPrompt'], ['rule', 'ruleCardLockJson', 'activeRulePreset']].forEach(([pre, key, activeKey]) => {
            const lk = [d.querySelector('#ipe-' + pre + '-lock'), d.querySelector('#iped-' + pre + '-lock')];
            const un = [d.querySelector('#ipe-' + pre + '-unlock'), d.querySelector('#iped-' + pre + '-unlock')];
            const inf = [d.querySelector('#ipe-' + pre + '-lock-info'), d.querySelector('#iped-' + pre + '-lock-info')];
            const slot = [d.querySelector('#ipe-' + pre + '-slot'), d.querySelector('#iped-' + pre + '-slot')];
            const home = (el, i) => el.closest(i ? '.ipe-fold' : '.ipe-section, .ipe-fold');
            check(lk.every(Boolean) && un.every(Boolean) && inf.every(Boolean) && lk.every((el, i) => home(el, i) && home(el, i) === home(slot[i], i)), pre + '：浮窗、抽屉各有「锁到这张卡」「解锁」和说明行，跟预设下拉在同一块里');
            check(un.every(el => el.style.display === 'none') && inf.every(el => el.textContent.indexOf('还没锁') >= 0), pre + '：没锁时「解锁」藏着，说明行写着还没锁');
            lk[1].click();
            const cardKey = Object.keys(JSON.parse(settings[key] || '{}'))[0] || '';
            check(!!cardKey && JSON.parse(settings[key])[cardKey] === settings[activeKey] && un.every(el => el.style.display !== 'none') && inf.every(el => el.textContent.indexOf('🔒') === 0), pre + '：点抽屉那颗锁上，存下来，两边「解锁」都出现、说明行都带 🔒');
            un[0].click();
            check(Object.keys(JSON.parse(settings[key] || '{}')).length === 0 && un.every(el => el.style.display === 'none') && inf.every(el => el.textContent.indexOf('还没锁') >= 0), pre + '：点浮窗那颗解锁，记录删掉，两边都回到还没锁');
        });
        // 2.32.0 官方 Claude 走原生接口：浮窗、抽屉各一个开关，在「请求参数」折叠里挨着「流式接收」；默认关，改一个另一个跟着变
        const nv = [d.querySelector('#ipe-native'), d.querySelector('#iped-native')];
        check(nv.every(Boolean) && nv.every(el => el.checked === false) && nv.every((el, i) => el.closest('details') && el.closest('details') === d.querySelector(i ? '#iped-img-stream' : '#ipe-img-stream').closest('details') && el.closest('details').querySelector('summary').textContent.indexOf('请求参数') >= 0), '原生接口开关：浮窗、抽屉各一个，跟「流式接收」在同一个「请求参数」折叠里，默认关');
        nv[1].checked = true; nv[1].dispatchEvent(new w.Event('change'));
        check(settings.anthropicNative === true && nv[0].checked && d.querySelector('#ipe-status').textContent.indexOf('原生接口') >= 0, '打开抽屉那个：存下来，浮窗那个跟着开，状态行说一声');
        nv[0].checked = false; nv[0].dispatchEvent(new w.Event('change'));
        check(settings.anthropicNative === false && !nv[1].checked && d.querySelector('#ipe-status').textContent.indexOf('兼容层') >= 0, '关掉浮窗那个：抽屉那个跟着关，状态行说改回兼容层');
        // 2.38.1 抽屉一展开，几颗按钮在 iPhone 上不画出来、碰一下才出来：抽屉按钮不吃酒馆主题的模糊 / 滤镜 / 动画；体检里记下主题给按钮加了什么
        const btnRule = (css.match(/#ipe-drawer#ipe-drawer \.menu_button,\s*#ipe-drawer#ipe-drawer input\[type="button"\] \{[^}]*\}/) || [''])[0];
        check(['-webkit-backdrop-filter: none !important', 'backdrop-filter: none !important', 'filter: none !important', 'animation: none !important', 'will-change: auto !important', 'transform: none !important'].every(k => btnRule.includes(k)) && /transition: [^;]*background-color[^;]*!important/.test(btnRule) && !/transition:[^;]*(all|opacity|filter)/.test(btnRule), '抽屉按钮关掉了主题可能加的模糊、滤镜、动画、位移，过渡只留底色和边框');
        const rep2 = String(w.eval('ipeDiagReport')());
        check(/酒馆主题给按钮加的效果：[^\n]*模糊[^\n]*滤镜[^\n]*过渡[^\n]*动画/.test(rep2) && !d.querySelector('input.ipe-probe-btn'), '🩺 体检里多一行：酒馆主题给普通按钮加了什么（量完那颗探针按钮就拿掉）');
        // 2.39.0 状态行分得出成败；「常用短语」那一排下拉不再被挤扁
        check(['ok', 'err', 'warn'].every(t => css.includes('.ipe-preview-status[data-ipe-tone="' + t + '"]')) && css.includes('--dg-err-soft') && css.includes('html #ipe-panel#ipe-panel.ipe-oreo .ipe-preview-status[data-ipe-tone="err"]') && ['ok', 'err', 'warn'].every(t => css.includes('#ipe-drawer#ipe-drawer :is(#iped-status, [id$="-ledger-status"])[data-ipe-tone="' + t + '"]')), '状态行按 ok / err / warn 各有样子，九套皮肤和抽屉都有');
        w.eval('setStatus')('失败: x', '#d4726a');
        check(d.querySelector('#iped-status').getAttribute('data-ipe-tone') === 'err' && d.querySelector('#ipe-status').getAttribute('data-ipe-tone') === 'err', '抽屉和浮窗的状态行一起标上');
        check(css.includes('#ipe-supp-presets { flex: 1 1 100%') && css.includes('#iped-supp-presets { flex: 1 1 100%') && d.querySelector('#ipe-supp-presets').parentElement === d.querySelector('#ipe-supp-save').parentElement, '「常用短语」下拉自己占一整行，「存为常用」「删」排在下面（还在同一组里）');
        // 2.41.0 包的复制粘贴分享：面板、抽屉都有；跟着导出导入那一排一起收在原来的地方
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            check(['pack-copy', 'pack-paste'].every(k => !!g(k) && g(k).parentElement === g('pack-export').parentElement) && ['lrule-copy', 'lrule-paste'].every(k => !!g(k) && g(k).parentElement === g('lrule-export').parentElement), prefix + ' 「复制当前这套 / 粘贴导入」跟导出导入排在同一排（画风包、挂账规则包各一对）');
        }
        d.querySelector('#iped-lrule-paste').click();
        const pov = d.querySelector('#ipe-zoom-overlay');
        check(!!pov && !!pov.querySelector('.ipe-pack-plan') && !!pov.querySelector('.ipe-pack-go') && pov.querySelector('.ipe-zoom-title').textContent.indexOf('粘贴导入') >= 0, '抽屉里点「粘贴导入」也弹出同一页');
        w.eval('ipeZoomClose')();
        // 2.42.0 生图的后悔药：面板、抽屉的主按钮下面都有那一排
        const ui42 = w.eval('(function(){ var i = ipeImgUndoIdx(); if (i < 0) return -1; ipeImgUndoPush(i, "undo take one", null); ipeImgUndoPush(i, "undo take two", null); ipeImgUndoRefreshUI(); return i; })()');
        check(ui42 >= 0 && ['ipe', 'iped'].every(p => { const r = d.querySelector('#' + p + '-undo-row'); return !!r && r.style.display !== 'none' && r.querySelectorAll('.ipe-undo-item').length === 1 && r.querySelector('.ipe-undo-item').textContent.indexOf('undo take one') >= 0 && r.previousElementSibling === d.querySelector('#' + p + '-btn-extract').closest('.ipe-btn-grid'); }), '面板和抽屉的四颗主按钮下面都有「这楼之前的提取结果」那一排');
        d.querySelector('#iped-undo-row .ipe-undo-item').click();
        check(d.querySelector('#iped-preview-text').value === 'undo take one' && d.querySelector('#ipe-preview-text').value === 'undo take one' && d.querySelector('#ipe-undo-row .ipe-undo-item').textContent.indexOf('undo take two') >= 0, '在抽屉里点一下：两边预览框都换回去，被换下的那次排到下面');
        check(css.includes('#ipe-panel .ipe-undo-row { padding-right: var(--ipe-thumb); }'), '面板里那一排给拇指留了右边的滑动道');
        // 2.43.0 抽屉用上小面板那套做工：颜色共用同一组变量；这一层不许出现会让 iPhone 漏画的东西
        const D43 = 'html body:not(#_) #ipe-drawer#ipe-drawer';
        const IPE_SKINS_9 = ['night', 'mist', 'apricot', 'jade', 'beach', 'pearl', 'lemon', 'dango', 'oreo', 'taro', 'glass'];   // 2.57.0 起是十一套，名字留着没改
        const blk43 = css.slice(css.indexOf('2.43.0 抽屉（酒馆「扩展」页里那一份）也用上同一套做工'));
        check(blk43.length > 2000 && IPE_SKINS_9.every(k => k === 'night' ? css.includes('html #ipe-panel, html #ipe-drawer {') : css.includes('html #ipe-panel.ipe-' + k + ', html body.ipe-skin-' + k + ' #ipe-drawer {')), '九套皮肤那组颜色（--dg-*）抽屉和小面板共用同一处定义，不另抄一份');
        const shared43 = k => (css.match(new RegExp('html #ipe-panel\\.ipe-' + k + ', html body\\.ipe-skin-' + k + ' #ipe-drawer \\{[^}]*--dg-a:[^}]*\\}')) || ['background'])[0];
        check(['dango', 'oreo'].every(k => !shared43(k).includes('background') && !shared43(k).includes('color-scheme') && shared43(k).includes('--dg-bullet')), '共用的那几条里不带小面板自己的底图（团子的波点、奥利奥的网点不会铺到抽屉上）');
        check([' .ipe-zoom-btn {', ' .inline-drawer-toggle::after {', ' .ipe-tabs {', ' :is(.ipe-organized-card, .ipe-desk-card) {', ' :is(.menu_button, input[type="button"]) {'].every(x => blk43.includes(D43 + x)), '抽屉：花边标题栏、胶囊页签、粗描边卡片、带厚度的按钮、圆的 ⤢ 都有');
        check(!/(^|[\s;{])(transform|filter|backdrop-filter|-webkit-backdrop-filter|animation|will-change|transition)\s*:/m.test(blk43), '抽屉这一层不用位移 / 滤镜 / 模糊 / 动画 / 过渡（iPhone 上抽屉展开时这些会漏画，2.38.1）');
        const ai43 = d.querySelector('#iped-auto-inject'), bi43 = d.querySelector('#iped-btn-inject');
        check(blk43.includes('input[type="button"]:is([id$="-inject"]') && !blk43.includes(':is(input[id$="-inject"]') && !!ai43 && ai43.type === 'checkbox' && !ai43.matches('input[type="button"]:is([id$="-inject"])') && !!bi43 && bi43.matches('input[type="button"]:is([id$="-inject"])'), '主按钮的颜色只给真正的按钮：「自动注入」开关不再被当成主按钮涂色');
        // 2.44.0 新手三步引导卡：抽屉里也有，在生图页最上面
        w.eval('(function(){ var c = cfg(); c.guideState = "show"; c.guideTested = false; c.apiEndpoint = ""; c.model = ""; c.autoInject = false; ipeGuideRefresh(); })()');
        const g44 = d.querySelector('#iped-guide'), p44 = d.querySelector('#ipe-guide');
        check(!!g44 && g44.style.display !== 'none' && g44.tagName === 'SECTION' && g44.parentElement === d.querySelector('#ipe-drawer [data-ipe-tab="image"]') && g44.parentElement.firstElementChild === g44 && !!p44 && p44.style.display !== 'none', '引导卡小面板、抽屉各一张；抽屉那张在生图页最上面');
        check(g44.querySelectorAll('.ipe-guide-step').length === 3 && g44.querySelector('[data-step="api"]').classList.contains('ipe-guide-next') && g44.querySelector('.ipe-guide-go').classList.contains('menu_button'), '抽屉那张也是三步，按钮用酒馆的按钮样子');
        g44.querySelector('[data-step="auto"] .ipe-guide-go').click();
        check(d.querySelector('#iped-auto-inject').checked && d.querySelector('#ipe-auto-inject').checked && w.eval('cfg().autoInject') === true && g44.querySelector('[data-step="auto"]').classList.contains('ipe-guide-done') && p44.querySelector('[data-step="auto"]').classList.contains('ipe-guide-done'), '在抽屉里点第 ③ 步「打开」：两边的自动注入开关都打开，两张卡一起打勾');
        g44.querySelector('.ipe-guide-close').click();
        check(g44.style.display === 'none' && p44.style.display === 'none' && w.eval('cfg().guideState') === 'done', '点 ×：两张一起关掉');
        check(css.includes('html:not(#_) body #ipe-panel#ipe-panel .ipe-guide-step { padding-right: var(--ipe-thumb); }') && css.includes(':is(html #ipe-panel#ipe-panel, html body:not(#_) #ipe-drawer#ipe-drawer) .ipe-guide {'), '引导卡的样式小面板、抽屉共用一份；小面板里按钮不伸进拇指滑动道');
        // 2.45.0 样式表清掉了从没生效的旧规则（一直被后面的做工层盖住的那些）：清掉的不能回来，活着的各层都还在
        check(css.replace(/url\("data:image\/svg[^"]*"\)/g, '').length < 195000 && css.length < 222000, '样式表瘦下来了（原来 18.9 万字，2.45.0 清掉约 2.8 万；之后每加一套皮肤多三四千字；2.59.0 的花纹规则多五千字，内嵌的小图单算，约 2.4 万字）：现在 ' + css.length + ' 字');
        check(['html #ipe-panel.ipe-beach .ipe-btn {', '#ipe-panel .ipe-toggle-slider::before {', '#ipe-drawer#ipe-drawer [data-ipe-tone="ok"]', 'html body.ipe-skin-dango:not(#_) #ipe-drawer input[type="checkbox"]:checked {', 'html #ipe-panel#ipe-panel .ipe-undo-row .ipe-btn.ipe-undo-item'].every(x => !css.includes(x)), '被做工层盖住、从没生效过的旧规则清掉了（各皮肤旧的按钮 / 开关 / 抽屉开关那些）');
        check(['2.37.0 八套皮肤共用一套「贴纸」做工', '2.43.0 抽屉（酒馆「扩展」页里那一份）也用上同一套做工', 'html #ipe-panel#ipe-panel .ipe-btn {', '@media (max-width: 480px)', '@media (prefers-reduced-motion: reduce)', '@keyframes ipe-card-flash', '.ipe-notice[class*="ipe-skin-"].ipe-notice-error'].every(x => css.includes(x)) && (css.match(/@keyframes /g) || []).length === 19 && (css.match(/@media /g) || []).length === 10, '活着的都在：两层做工、媒体查询 10 处、动画 19 个（2.49.0 香芋波波的浮标加了两个）、名字是运行时拼出来的通知卡规则');
        // 2.46.0 公共块跟画风解绑：抽屉里也是同一套（挂哪份单独选、「挂这一份」按钮、没有批量挂接）
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            check(!!g('common-use') && !!g('common-inuse-info') && !g('common-batch-run') && !g('common-batch-kw') && !g('common-batch-target') && (g('template-common').closest('label') || g('template-common').previousElementSibling).textContent.indexOf('换画风不跟着变') >= 0, prefix + ' 「挂公共块」写明换画风不跟着变；公共块编辑区有「挂这一份」和现在挂着哪份；批量挂接拿掉了');
        }
        w.eval('(function(){ var c = cfg(); c.commonBlocksJson = JSON.stringify([{ id: "u1", name: "通用", value: "U." }, { id: "u2", name: "古风", value: "G." }]); c.commonInUse = "u1"; c.activeCommonBlock = "u2"; ipeRefreshTemplateEditors(); ipeRefreshCommonEditors(); })()');
        d.querySelector('#iped-common-use').click();
        check(w.eval('cfg().commonInUse') === 'u2' && d.querySelector('#iped-template-common').value === 'u2' && d.querySelector('#ipe-template-common').value === 'u2' && d.querySelector('#iped-common-use').disabled && d.querySelector('#iped-common-inuse-info').textContent.indexOf('现在挂着：「古风」') >= 0 && d.querySelector('#ipe-common-inuse-info').textContent.indexOf('现在挂着：「古风」') >= 0, '在抽屉里点「挂这一份」：挂上了，两边的下拉和说明一起变');
        // 2.47.0 公共块也能锁到卡：小面板、抽屉的「挂公共块」下面都有锁 / 解锁和说明；总览按五样算
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            check(!!g('template-common-lock') && !!g('template-common-unlock') && !!g('template-common-lock-info') && (g('template-common').compareDocumentPosition(g('template-common-lock')) & w.Node.DOCUMENT_POSITION_FOLLOWING) && (g('template-common-lock').compareDocumentPosition(g('template-add')) & w.Node.DOCUMENT_POSITION_FOLLOWING), prefix + ' 「挂公共块」那格下面紧跟着「锁到这张卡 / 解锁」和说明');
        }
        d.querySelector('#iped-template-common-lock').click();
        check(JSON.parse(w.eval('cfg().commonCardLockJson') || '{}')[w.eval('ipeAnchorCardKey()')] === 'u2' && d.querySelector('#iped-template-common-lock-info').textContent.indexOf('已锁定「古风」') >= 0 && d.querySelector('#ipe-template-common-lock-info').textContent.indexOf('已锁定「古风」') >= 0 && d.querySelector('#iped-template-common-unlock').style.display !== 'none', '在抽屉里锁公共块：两边的说明一起变，解锁按钮露出来');
        check(!!d.querySelector('#ipe-card-ov [data-ov="common"] .ipe-card-lock') && d.querySelector('#ipe-card-ov [data-ov="common"] .ipe-card-lock').textContent.indexOf('已锁') >= 0 && d.querySelector('#ipe-card-ov-title').textContent.indexOf('/5') >= 0 && d.querySelector('#ipe-card-lock-all').textContent.indexOf('五样') >= 0, '「这张卡」总览多了公共块那行，小锁显示已锁；标题和全锁按钮按五样算');
        // 2.48.0 「这张卡」总览中间那格是下拉；下拉右边补了小箭头（共用做工层的 background 把面板下拉原来的箭头盖掉了）
        check(['anchor', 'tpl', 'common', 'rule', 'lrule', 'note'].every(k => { const s = d.querySelector('#ipe-card-sel-' + k); return !!s && s.tagName === 'SELECT' && s.options.length > 0 && !!s.closest('#ipe-card-ov'); }) && d.querySelector('#ipe-card-ov [data-ov="anchor"] .ipe-card-k').tagName === 'BUTTON', '「这张卡」总览：六样中间都是下拉，选项都填上了；左边的名字是能点的');
        // 2.48.1 面板里所有下拉都补回小箭头：规则要压得过共用做工层那条铺底色的（它会把画箭头的那两层盖掉）
        check(/html #ipe-panel#ipe-panel \.ipe-section-body select:not\(\[multiple\]\):not\(\[size\]\) \{[^}]*linear-gradient\(45deg, transparent 50%, var\(--dg-a\) 50%\)[^}]*var\(--dg-field\) !important;/.test(css), '面板里所有下拉右边都有小箭头，用各皮肤的主色');
        const selIds = [...d.querySelectorAll('#ipe-panel select')].map(x => x.id);
        check(selIds.length >= 25 && [...d.querySelectorAll('#ipe-panel select')].every(x => !!x.closest('.ipe-section-body') && !x.multiple && !x.hasAttribute('size')), '面板里的 ' + selIds.length + ' 个下拉都在卡片里、都是单选的，那条规则一个不落都管得到');
        // 2.50.0 🎲 盲盒：小面板、抽屉各一份，都在工作台开关条下面；一边改另一边跟；提取规则多一格「推荐公共块」
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            check(!!g('gacha') && g('gacha').tagName === 'DETAILS' && ['gacha-rule', 'gacha-common', 'gacha-tpl', 'gacha-own', 'gacha-now', 'gacha-info', 'gacha-pick-rule', 'gacha-pick-common', 'gacha-pick-tpl'].every(x => !!g(x) && g('gacha').contains(g(x))) && g('gacha').previousElementSibling.classList.contains('ipe-switch-row') && g('gacha-common').options.length === 3 && !g('gacha').open, prefix + ' 工作台开关条下面有「🎲 盲盒」折叠（默认收着），三样的开关、挑选按钮、「现在抽一次」都在里面');
            check(!!g('rule-common') && g('rule-common').tagName === 'SELECT' && g('rule-common').options[0].textContent === '（不推荐）' && !!(g('extract-rules').compareDocumentPosition(g('rule-common')) & w.Node.DOCUMENT_POSITION_FOLLOWING), prefix + ' 提取规则正文下面有「这条规则推荐的公共块」');
        }
        check(d.querySelector('#ipe-gacha > summary').textContent.indexOf('关着') >= 0 && d.querySelector('#iped-gacha > summary').textContent === d.querySelector('#ipe-gacha > summary').textContent && !w.eval('cfg().gachaJson'), '默认三样都关着，两边标题一样');
        const gt50 = d.querySelector('#iped-gacha-tpl'); gt50.checked = true; gt50.dispatchEvent(new w.Event('change', { bubbles: true }));
        const ov50 = d.getElementById('ipe-zoom-overlay');
        check(!!ov50 && ov50.classList.contains('ipe-zoom-overlay') && /ipe-skin-\w+/.test(ov50.className) && ov50.querySelectorAll('.ipe-gacha-item input').length === w.eval('ipeGetBaseTemplates().length') && ov50.querySelector('.ipe-zoom-ta').style.display === 'none' && ov50.querySelector('.ipe-gacha-find').style.fontSize === '16px', '在抽屉里打开画风随机：勾选弹层弹出来（借放大编辑的壳，带当前皮肤），每个画风一行；搜索框 16px（iPhone 点进去不放大页面）');
        const first50 = ov50.querySelector('.ipe-gacha-item input'); first50.checked = true; first50.dispatchEvent(new w.Event('change', { bubbles: true }));
        ov50.querySelector('.ipe-zoom-close').click();
        const lab50 = '挑画风（勾了 1 / 共 ' + w.eval('ipeGetBaseTemplates().length') + '）';
        check(!d.getElementById('ipe-zoom-overlay') && d.querySelector('#ipe-gacha-tpl').checked && d.querySelector('#ipe-gacha-pick-tpl').textContent === lab50 && d.querySelector('#iped-gacha-pick-tpl').value === lab50 && d.querySelector('#ipe-gacha > summary').textContent === '🎲 盲盒 · 画风随机' && d.querySelector('#iped-gacha > summary').textContent === '🎲 盲盒 · 画风随机', '勾一个点完成：小面板那边的开关、按钮上的数、折叠标题一起跟上', d.querySelector('#ipe-gacha-pick-tpl').textContent + ' / ' + d.querySelector('#iped-gacha-pick-tpl').value);
        const gc50 = d.querySelector('#ipe-gacha-common'); gc50.value = 'follow'; gc50.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(d.querySelector('#iped-gacha-common').value === 'follow' && d.querySelector('#iped-gacha-info').textContent.indexOf('公共块跟着规则') >= 0 && d.querySelector('#iped-gacha-pick-common').style.display === 'none', '在小面板把公共块改成「跟着规则」：抽屉那边一起变，说明里讲清楚怎么跟');
        gc50.value = 'fixed'; gc50.dispatchEvent(new w.Event('change', { bubbles: true }));
        gt50.checked = false; gt50.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(!d.querySelector('#ipe-gacha-tpl').checked && d.querySelector('#ipe-gacha > summary').textContent.indexOf('关着') >= 0 && w.eval('ipeGachaDraw()') === null, '都关回去：两边都是关着，提取时不抽');
        // 2.51.0 👥 NPC 通用库：小面板、抽屉各一份，都在「这张卡 · 角色锚点」最下面；一边改另一边跟
        for (const prefix of ['ipe', 'iped']) {
            const g = id => d.querySelector('#' + prefix + '-' + id);
            const home = prefix === 'ipe' ? d.querySelector('#ipe-section-char-anchors') : d.querySelector('#ipe-drawer [data-ipe-fold="drawer-image-anchors"]');
            check(!!g('npc') && g('npc').tagName === 'DETAILS' && !g('npc').open && home.contains(g('npc')) && ['npc-slot', 'npc-name', 'npc-add', 'npc-delete', 'npc-use', 'npc-text', 'npc-grab', 'npc-card', 'npc-own', 'npc-info', 'npc-copy', 'npc-paste', 'npc-export'].every(x => !!g(x) && g('npc').contains(g(x))) && !!(g('cast-scan').compareDocumentPosition(g('npc')) & w.Node.DOCUMENT_POSITION_FOLLOWING), prefix + ' 「这张卡 · 角色锚点」最下面有「👥 NPC 通用库」折叠（默认收着），库的下拉、名字、正文、勾选、抄人物、复制粘贴导出都在里面');
            check(g('npc-text').disabled && g('npc-name').disabled && g('npc-export').disabled && !g('npc-add').disabled, prefix + ' 还没建库：只有「新增一套库」能点');
        }
        w.eval('ipeInstallZoomButtons()');
        check(!!d.querySelector('#ipe-npc-text').parentNode.querySelector('.ipe-zoom-btn') && !!d.querySelector('#iped-npc-text').parentNode.querySelector('.ipe-zoom-btn') && w.eval('ipeZoomTitleFor')(d.querySelector('#iped-npc-text')) === '👥 NPC 库', '库的正文框两边都有 ⤢ 放大编辑，弹层标题写着 NPC 库');
        d.querySelector('#iped-npc-add').click();
        const nn51 = d.querySelector('#iped-npc-name'); nn51.value = '常驻配角'; nn51.dispatchEvent(new w.Event('input', { bubbles: true })); nn51.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(d.querySelector('#ipe-npc-name').value === '常驻配角' && d.querySelector('#ipe-npc-slot').options.length === 1 && d.querySelector('#ipe-npc-slot').options[0].textContent === '✓ 常驻配角 · 0 人' && d.querySelector('#ipe-npc-use').checked && !d.querySelector('#ipe-npc-text').disabled, '在抽屉里新增一套、起名：小面板那边下拉、名字、「在用」的勾一起跟上', d.querySelector('#ipe-npc-slot').options[0] && d.querySelector('#ipe-npc-slot').options[0].textContent);
        const nt51 = d.querySelector('#ipe-npc-text'); nt51.value = '【老王】\n外貌: grey-haired man, round glasses'; nt51.dispatchEvent(new w.Event('input', { bubbles: true }));
        check(d.querySelector('#iped-npc-text').value === nt51.value, '在小面板里打字：抽屉那边的框边打边跟');
        nt51.dispatchEvent(new w.Event('change', { bubbles: true }));
        const sum51 = '👥 NPC 通用库 · 在用 1 套 1 人';
        check(d.querySelector('#ipe-npc > summary').textContent === sum51 && d.querySelector('#iped-npc > summary').textContent === sum51 && d.querySelector('#iped-npc-slot').options[0].textContent === '✓ 常驻配角 · 1 人' && d.querySelector('#iped-cast-status').textContent.indexOf('NPC 库 1 人') >= 0 && d.querySelector('#ipe-cast-status').textContent.indexOf('NPC 库 1 人') >= 0, '写完一个人：两边折叠标题、下拉、人物锁那行都写着库里有 1 人', d.querySelector('#iped-cast-status').textContent);
        const nu51 = d.querySelector('#ipe-npc-use'); nu51.checked = false; nu51.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(!d.querySelector('#iped-npc-use').checked && d.querySelector('#iped-npc > summary').textContent.indexOf('写一次，所有卡都认') >= 0 && d.querySelector('#iped-npc-info').textContent.indexOf('一套都没用') >= 0 && d.querySelector('#iped-cast-status').textContent.indexOf('NPC 库') < 0, '在小面板取消「在用」：抽屉那边的勾、标题、说明、人物锁那行一起变');
        w.confirm = () => true; d.querySelector('#ipe-npc-delete').click();
        check(w.eval('ipeNpcLibs().length') === 0 && d.querySelector('#iped-npc-text').disabled && d.querySelector('#iped-npc-text').value === '' && d.querySelector('#iped-npc-slot').options.length === 0, '删掉这套：两边回到「还没有库」');
        // 2.52.0 第三页「预设绑卡」：两处入口都有，各有各的一套控件，两边同步
        const tb52 = sel => [...d.querySelectorAll(sel + ' [data-ipe-tabbtn]')].map(b => b.getAttribute('data-ipe-tabbtn')).join();
        check(tb52('#ipe-panel') === 'image,ledger,bind' && tb52('#ipe-drawer') === 'image,ledger,bind', '两处入口的页签都是三颗：生图、挂账、预设');
        const css52 = fs.readFileSync(__dirname + '/style.css', 'utf8');
        check(/#ipe-panel \.ipe-tab\[data-ipe-tabbtn="bind"\]::before,\s*#ipe-drawer \.ipe-tab\[data-ipe-tabbtn="bind"\]::before \{\s*content: "预设";/.test(css52)
            && css52.includes('html #ipe-panel#ipe-panel .ipe-tab.ipe-tab-on[data-ipe-tabbtn="bind"]::before { content: var(--dg-bullet) " 预设"; }')
            && css52.includes('html body:not(#_) #ipe-drawer#ipe-drawer .ipe-tab.ipe-tab-on[data-ipe-tabbtn="bind"]::before { content: var(--dg-bullet) " 预设"; }'),
            '第三颗页签的字写在样式表里（页签的字都是样式表画的，漏了就是一颗空白按钮）');
        const host52 = { ipe: d.querySelector('#ipe-section-bind'), iped: d.querySelector('#ipe-drawer [data-ipe-tab="bind"]') };
        for (const prefix of ['ipe', 'iped']) {
            check(!!host52[prefix] && ['on', 'card', 'preset', 'sum', 'pick', 'status', 'all', 'adopt'].every(k => host52[prefix].querySelector('#' + prefix + '-bind-' + k)), prefix + ' 第三页控件齐全，都在第三页里');
            check(['on', 'sum', 'pick', 'status'].every(k => host52[prefix].querySelector('#' + prefix + '-wb-' + k)) && /全局世界书跟着这张卡/.test(host52[prefix].querySelector('#' + prefix + '-wb-on').closest('label').textContent)
                && !!(host52[prefix].querySelector('#' + prefix + '-bind-pick').compareDocumentPosition(host52[prefix].querySelector('#' + prefix + '-wb-on')) & 4) && !!(host52[prefix].querySelector('#' + prefix + '-wb-status').compareDocumentPosition(host52[prefix].querySelector('#' + prefix + '-bind-all')) & 4),
                prefix + ' 2.56.0 第三页多一张「📚 全局世界书」：开关、小结、「☑ 世界书开关」、状态行，排在预设那张卡下面、「绑过的卡」上面');
        }
        const ovw56 = d.querySelector('#ipe-card-ov [data-ov="wb"]');
        check(!!ovw56 && ovw56.previousElementSibling.getAttribute('data-ov') === 'preset' && ovw56.nextElementSibling.getAttribute('data-ov') === 'note' && ovw56.querySelector('button.ipe-card-k').textContent === '世界书'
            && !!ovw56.querySelector('button.ipe-card-v') && !!ovw56.querySelector('button.ipe-card-lock') && !!ovw56.querySelector('.ipe-card-tip') && !ovw56.querySelector('select') && /「世界书」那行锁的是酒馆的全局世界书/.test(d.querySelector('#ipe-section-card .ipe-hint').textContent),
            '2.56.0 小面板「这张卡」里，「预设」下面多一行「世界书」：名字、开着几本、小锁、一行小字；下面的说明讲了它锁的是什么');
        const ovp54 = d.querySelector('#ipe-card-ov [data-ov="preset"]');
        check(!!ovp54 && ovp54.previousElementSibling.getAttribute('data-ov') === 'lrule' && ovp54.nextElementSibling.getAttribute('data-ov') === 'wb' && ovp54.querySelector('button.ipe-card-k').textContent === '预设'
            && !!ovp54.querySelector('button.ipe-card-v') && !!ovp54.querySelector('button.ipe-card-lock') && !!ovp54.querySelector('.ipe-card-tip') && !d.querySelector('#iped-card-ov') && /单独锁，不算在五样里/.test(d.querySelector('#ipe-section-card .ipe-hint').textContent),
            '2.54.0 小面板「这张卡」里，挂账规则下面多一行「预设」：名字、现在用的预设、小锁、一行小字；用的是总览原来那套行样式；下面的说明讲了它单独锁');
        w.ui.ipeSetActiveTab('bind');
        check(host52.ipe.style.display !== 'none' && host52.iped.style.display !== 'none' && panel.querySelector('#ipe-section-ledger').style.display === 'none' && drawer.querySelector('[data-ipe-tab="image"]').style.display === 'none'
            && drawer.querySelector('[data-ipe-tab="ledger"]').style.display === 'none' && panel.getAttribute('data-ipe-page') === 'bind' && css52.includes('html #ipe-panel#ipe-panel[data-ipe-page="bind"] :is(#ipe-guide, #ipe-section-card) { display: none !important; }'), '切到第三页：两处入口都只露出预设绑卡；小面板上新手引导和「这张卡」总览在这页收起来');
        check([...d.querySelectorAll('[data-ipe-tabbtn="bind"] > .ipe-tab-fallback')].length === 2 && css52.includes('.ipe-tab > .ipe-tab-fallback { display: none !important; }'), '酒馆还拿着旧样式表时，第三颗页签靠自带的字顶上，不会是一颗空白按钮');
        w.ui.ipeSetActiveTab('image'); check(panel.getAttribute('data-ipe-page') === 'image', '切回生图：那两张卡照常'); w.ui.ipeSetActiveTab('bind');
        check(d.querySelector('#ipe-bind-on').disabled === false && /酒馆版本没给扩展开/.test(d.querySelector('#iped-bind-preset').textContent), '老酒馆（没有换预设的口子）：页面直接说用不了，不装样子');
        const os52 = { prompts: [{ identifier: 'main', name: '主提示' }, { identifier: 'u1', name: '文风' }], prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'u1', enabled: true }] }] };
        tavern.chatCompletionSettings = os52; tavern.mainApi = 'openai';
        tavern.getPresetManager = () => ({ getSelectedPresetName: () => '甲', findPreset: n => (n === '甲' ? 'v' : undefined), selectPreset: async () => {} });
        const on52 = d.querySelector('#iped-bind-on'); on52.checked = true; on52.dispatchEvent(new w.Event('change', { bubbles: true }));
        check(d.querySelector('#ipe-bind-on').checked && /这张卡的预设：「甲」/.test(d.querySelector('#ipe-bind-preset').textContent) && d.querySelector('#ipe-bind-preset').textContent === d.querySelector('#iped-bind-preset').textContent
            && d.querySelector('#ipe-bind-status').textContent === d.querySelector('#iped-bind-status').textContent && /绑上了/.test(d.querySelector('#ipe-bind-status').textContent), '在抽屉里打开开关：小面板那边的开关、预设那行、状态行一起变');
        os52.prompt_order[0].order[1].enabled = false; w.eval('ipeBindScan')();
        const sum52 = prefix => d.querySelector('#' + prefix + '-bind-sum').textContent;
        check(/这套预设 2 条：开着 1 条、关着 1 条/.test(sum52('ipe')) && sum52('ipe') === sum52('iped'), '在酒馆里关了一条：两处入口的小结都跟着变（开着 1 条、关着 1 条）');
        check(!d.querySelector('#ipe-bind-list') && !d.querySelector('#iped-bind-list') && !d.querySelector('.ipe-bind-x'), '2.53.0 两处入口都不再单独列一份「点了名的条目」');
        const pk52 = { ipe: d.querySelector('#ipe-bind-pick'), iped: d.querySelector('#iped-bind-pick') };
        check(pk52.ipe.tagName === 'BUTTON' && pk52.ipe.classList.contains('ipe-btn') && pk52.ipe.textContent === '☑ 条目开关' && pk52.iped.tagName === 'INPUT' && pk52.iped.classList.contains('menu_button') && pk52.iped.value === '☑ 条目开关', '「☑ 条目开关」：小面板是面板的按钮，抽屉是酒馆的按钮');
        pk52.iped.click();
        const ov52 = d.getElementById('ipe-zoom-overlay');
        const box52 = () => [...ov52.querySelectorAll('.ipe-bind-item input[type="checkbox"]')];
        check(!!ov52 && ov52.querySelectorAll('.ipe-bind-item').length === 2 && ov52.querySelector('.ipe-zoom-ta').style.display === 'none' && box52().map(c => (c.checked ? 1 : 0)).join('') === '10', '抽屉里点「☑ 条目开关」：弹层列出两条，勾 = 这条现在开着');
        box52()[1].checked = true; box52()[1].dispatchEvent(new w.Event('change', { bubbles: true }));
        check(os52.prompt_order[0].order[1].enabled === true && /开着 2 \/ 共 2/.test(ov52.querySelector('.ipe-zoom-count').textContent), '在弹层里勾一下：酒馆那条真的开了，右上角的数当场变');
        const lamp52 = [...ov52.querySelectorAll('.ipe-bind-item .ipe-bind-lamp')];
        check(lamp52.length === 2 && lamp52.every(l => l.getAttribute('data-on') === '1' && l.textContent === '开' && /border-radius/.test(l.getAttribute('style')) && /63, ?164, ?87|#3fa457/i.test(l.getAttribute('style')) && l.children.length === 2), '弹层里每条右边是一盏带框的小灯（框 + 点 + 一个字），勾一下当场跟着变；样式写在元素自己身上，不靠样式表');
        ov52.querySelector('.ipe-zoom-close').click();   // 点「完成」
        check(!d.getElementById('ipe-zoom-overlay') && /开着 2 条、关着 0 条/.test(sum52('ipe')) && sum52('ipe') === sum52('iped') && /改了 1 条/.test(d.querySelector('#ipe-bind-status').textContent) && d.querySelector('#ipe-bind-status').textContent === d.querySelector('#iped-bind-status').textContent, '关掉弹层：两处入口的小结和状态行一起变');
        check(requests === 0, '第三页的操作一次副 AI 请求都不发');
        console.log('通过 ' + count + ' 项');
    } finally { w.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });

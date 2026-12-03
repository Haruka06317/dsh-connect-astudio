window.__ModuleLoader__.load({
  id: 'dsh-connect-astudio',
  factory: (require) => {
    const exports = {}
    const react = require('react')
    const h = react.createElement
    const NS = 'dsh-connect-astudio'
    const PROVIDER = 'astudio'
    const name = NS + '-client'
    const inject = ['slots', 'locale', 'connection', 'remote']
    const dictionaries = {
      zh: {
        'section.label': 'AStudio', 'page.title': 'AStudio', 'page.description': '登录账号自动加入账号池；本地会话由后端自动发现，也可手动扫描。',
        'tab.accounts': '账号', 'tab.models': '模型', 'tab.usage': '用量', 'tab.display': '显示',
        'status.loading': '读取中…', 'status.available': '已连接', 'status.ready': '登录就绪', 'status.unavailable': '待连接', 'status.unknown': '连接中断',
        'accounts.title': '账号池', 'accounts.count': '{count} 个账号', 'accounts.scan': '扫描本地账号', 'accounts.scanning': '扫描中…', 'accounts.scanDone': '扫描完成：发现 {discovered} 个，本次新增 {added} 个，共 {total} 个', 'accounts.active': '当前使用', 'accounts.switch': '设为当前', 'accounts.remove': '移出账号池', 'accounts.empty': '账号池为空。登录成功后会自动加入，也可扫描本地会话。', 'accounts.ready': '可正常使用', 'accounts.needsLogin': '会话已失效，需重新登录', 'accounts.noSession': '未找到会话文件', 'accounts.expires': '凭据到期 {time}', 'accounts.method.sms': '短信', 'accounts.method.password': '密码', 'accounts.method.wechat': '微信', 'accounts.addHint': '在上方登录即可添加账号；手动扫描会重新加入之前移出的本地账号。', 'accounts.switched': '已切换到 {label}', 'accounts.removed': '已移出账号池：{label}',
        'login.title': '添加账号', 'login.hint': '可使用手机号验证码、账号密码或微信扫码登录。', 'login.addHint': '登录成功后自动加入账号池并设为当前账号。',
        'login.tabSms': '手机号', 'login.tabWechat': '微信扫码', 'login.modeCode': '验证码登录', 'login.modePassword': '账号密码', 'login.mobile': '手机号', 'login.sendCode': '发送验证码', 'login.sendCodeNow': '获取验证码', 'login.resendIn': '重新获取', 'login.sending': '发送中…', 'login.codeSent': '验证码已发送', 'login.codeSentCooldown': '验证码已发送，{seconds} 秒后可重新获取', 'login.accountName': '账号名称', 'login.accountPwd': '密码', 'login.submitPassword': '密码登录', 'login.passwordCaptchaHint': '点击登录后会先弹出滑动验证。', 'login.verifyCode': '短信验证码', 'login.submit': '登录', 'login.logging': '登录中…',
        'login.captcha': '滑动验证', 'login.captchaLoading': '正在加载滑动验证…', 'login.captchaReady': '请完成滑动验证', 'login.captchaDone': '验证已通过', 'login.captchaUnavailable': '滑动验证组件未能加载，请改用微信扫码登录。',
        'login.qrCreate': '获取登录二维码', 'login.qrLoading': '正在获取二维码…', 'login.qrHint': '用微信扫描二维码，并在手机上确认登录。', 'login.qrScan': '已扫码，请在手机上确认', 'login.qrUnbound': '该微信尚未绑定讯飞账号，请改用手机号登录。', 'login.qrSelect': '该微信绑定了多个账号，请选择：', 'login.qrExpired': '二维码已过期，请重新获取。', 'login.qrRefresh': '重新获取二维码',
        'login.success': '登录成功', 'login.logout': '退出登录', 'login.logoutDone': '已删除本地登录文件',
        'catalog.title': '模型', 'catalog.count': '{count} 个模型', 'catalog.live': '在线目录', 'catalog.cache': '本地缓存', 'catalog.builtin': '内置目录', 'catalog.empty': '目录为空，请重新加载。',
        'catalog.name': '模型', 'catalog.alias': '别名', 'catalog.enabled': '启用', 'catalog.context': '上下文', 'catalog.reasoning': '推理档位', 'catalog.input': '输入', 'catalog.unknown': '未标注', 'catalog.default': '默认', 'catalog.hidden': '已隐藏', 'catalog.settings': '逐模型参数',
        'input.text': '文本', 'input.image': '图片',
        'balance.title': '点数余额', 'balance.empty': '尚未读取余额。', 'balance.total': '总余额', 'balance.member': '会员', 'balance.buy': '已购买', 'balance.activity': '活动', 'balance.spark': '星火点数', 'balance.amount': '总额', 'balance.updated': '更新于 {time}', 'balance.change': '较上次 {value}', 'balance.account': '账号：{label}', 'balance.position': '积分胶囊位置', 'balance.positionHint': '选择积分胶囊出现在输入栏内，还是输入栏下方。', 'balance.positionInside': '输入栏内', 'balance.positionBelow': '输入栏下', 'balance.capsule': 'AStudio 积分', 'balance.capsuleHint': 'AStudio 积分 {value}，点击刷新', 'balance.capsuleLoading': '…',
        'usage.title': '本地用量', 'usage.range': '统计范围', 'usage.days': '近 {days} 天', 'usage.requests': '请求', 'usage.input': '输入 token', 'usage.output': '输出 token', 'usage.reasoning': '推理 token', 'usage.cache': '缓存读取', 'usage.model': '模型', 'usage.empty': '当前范围还没有用量记录。', 'usage.persistent': '已持久化到 DSH 存储', 'usage.memory': '当前环境仅保留本次运行用量', 'usage.hint': '用量来自插件实际收到的 usage 事件，不是 AStudio 账单。',
        'action.reload': '重新加载目录', 'action.save': '保存', 'action.saveModel': '保存模型', 'action.saving': '保存中…', 'action.saved': '配置已保存', 'action.test': '测试连接', 'action.testing': '测试中…', 'action.cancel': '取消', 'action.addAccount': '添加账号', 'action.removeAccount': '移除', 'action.refreshBalance': '读取余额',
        'test.model': '测试模型', 'test.hint': '向所选模型发送一条短请求，消耗少量额度。', 'test.success': '模型可用，耗时 {ms} ms',
        'error.generic': '操作失败，请稍后重试。', 'error.CONNECTION': '与 DSH 的连接中断，请重新连接后重试。', 'error.MISSING_CREDENTIAL': '未找到可用模型凭据，请重新登录账号后刷新模型目录。', 'error.INVALID_CREDENTIAL': '登录文件格式异常，请在 AStudio 中重新登录。', 'error.INVALID_CONFIG': '请检查账号池状态或模型参数；可重新扫描本地账号或登录添加账号。', 'error.AUTH': '登录已失效或账号状态异常，请在 AStudio 中重新登录。', 'error.QUOTA': 'AStudio 额度不足，请查看点数余额。', 'error.RATE_LIMIT': '请求过于频繁，请稍后重试。', 'error.TIMEOUT': '请求超时，请稍后重试。', 'error.EMPTY_RESPONSE': '模型未返回文本，请重试或选择其他模型。', 'error.CONFIG_CONFLICT': '配置已被其他窗口更新，请重新读取后保存。', 'error.CONFIG_UNAVAILABLE': '当前环境未提供配置保存服务。', 'error.INVALID_MODEL': '请选择目录中的模型。', 'error.ABORTED': '操作已取消。', 'error.DISCOVERY_FAILED': '模型目录格式异常，请稍后重新加载。', 'error.MALFORMED_RESPONSE': '网关返回格式异常，请重试或选择其他模型。', 'error.STREAM_CLOSED': '响应流提前断开，请重试。', 'error.TRANSPORT': '连接 AStudio 网关失败，请检查网络后重试。', 'error.SERVER': 'AStudio 网关暂时异常，请稍后重试。', 'error.CONTENT_REFUSED': 'AStudio 未接受本次请求，请调整输入后重试。', 'error.BALANCE_UNAVAILABLE': '点数余额暂不可用，请稍后重试。', 'error.UNSUPPORTED_OPTION': '当前请求包含网关不支持的选项。',
        'error.INVALID_MOBILE': '请输入 11 位手机号。', 'error.INVALID_CODE': '请输入收到的短信验证码。', 'error.CAPTCHA_REQUIRED': '请先完成滑动验证。', 'error.LOGIN_REJECTED': '登录被拒绝，请检查手机号或验证码。', 'error.LOGIN_FAILED': '登录失败，请稍后重试。',
      },
      en: {
        'section.label': 'AStudio', 'page.title': 'AStudio', 'page.description': 'Signed-in accounts join the pool automatically; local sessions are discovered by the backend or by scanning here.',
        'tab.accounts': 'Accounts', 'tab.models': 'Models', 'tab.usage': 'Usage', 'tab.display': 'Display',
        'status.loading': 'Loading…', 'status.available': 'Connected', 'status.ready': 'Signed in', 'status.unavailable': 'Not connected', 'status.unknown': 'Disconnected',
        'accounts.title': 'Account pool', 'accounts.count': '{count} accounts', 'accounts.scan': 'Scan local accounts', 'accounts.scanning': 'Scanning…', 'accounts.scanDone': 'Scan complete: {discovered} found, {added} added, {total} in the pool', 'accounts.active': 'In use', 'accounts.switch': 'Use this account', 'accounts.remove': 'Remove from pool', 'accounts.empty': 'The pool is empty. Sign in to add an account or scan local sessions.', 'accounts.ready': 'Ready', 'accounts.needsLogin': 'Session expired; sign in again', 'accounts.noSession': 'Session file not found', 'accounts.expires': 'Credential expires {time}', 'accounts.method.sms': 'SMS', 'accounts.method.password': 'Password', 'accounts.method.wechat': 'WeChat', 'accounts.addHint': 'Sign in above to add an account. A manual scan also restores local accounts removed from the pool.', 'accounts.switched': 'Now using {label}', 'accounts.removed': 'Removed {label} from the pool',
        'login.title': 'Add an account', 'login.hint': 'Sign in by phone code, account password, or WeChat QR.', 'login.addHint': 'A successful sign-in joins the pool and becomes the current account.',
        'login.tabSms': 'Phone', 'login.tabWechat': 'WeChat QR', 'login.modeCode': 'SMS code', 'login.modePassword': 'Account password', 'login.mobile': 'Mobile number', 'login.sendCode': 'Send code', 'login.sendCodeNow': 'Get code', 'login.resendIn': 'Get another', 'login.sending': 'Sending…', 'login.codeSent': 'Verification code sent', 'login.codeSentCooldown': 'Code sent. Available again in {seconds}s', 'login.accountName': 'Account name', 'login.accountPwd': 'Password', 'login.submitPassword': 'Sign in with password', 'login.passwordCaptchaHint': 'The slider verification appears after you click sign in.', 'login.verifyCode': 'SMS code', 'login.submit': 'Sign in', 'login.logging': 'Signing in…',
        'login.captcha': 'Slider verification', 'login.captchaLoading': 'Loading slider verification…', 'login.captchaReady': 'Complete the slider verification', 'login.captchaDone': 'Verification passed', 'login.captchaUnavailable': 'The verification widget could not load. Use the WeChat QR method instead.',
        'login.qrCreate': 'Create login QR code', 'login.qrLoading': 'Creating QR code…', 'login.qrHint': 'Scan the QR code with WeChat and confirm on your phone.', 'login.qrScan': 'Scanned. Confirm on your phone.', 'login.qrUnbound': 'This WeChat is not bound to an iFlytek account. Sign in with a phone number instead.', 'login.qrSelect': 'This WeChat links several accounts. Choose one:', 'login.qrExpired': 'The QR code expired. Create a new one.', 'login.qrRefresh': 'Create a new QR code',
        'login.success': 'Signed in', 'login.logout': 'Sign out', 'login.logoutDone': 'Local session file deleted',
        'catalog.title': 'Models', 'catalog.count': '{count} models', 'catalog.live': 'Online catalog', 'catalog.cache': 'Local cache', 'catalog.builtin': 'Built-in catalog', 'catalog.empty': 'The catalog is empty. Reload to try again.',
        'catalog.name': 'Model', 'catalog.alias': 'Alias', 'catalog.enabled': 'Enabled', 'catalog.context': 'Context', 'catalog.reasoning': 'Reasoning', 'catalog.input': 'Input', 'catalog.unknown': 'Not reported', 'catalog.default': 'Default', 'catalog.hidden': 'Hidden', 'catalog.settings': 'Per-model settings',
        'input.text': 'Text', 'input.image': 'Images',
        'balance.title': 'Points balance', 'balance.empty': 'Balance has not been read yet.', 'balance.total': 'Total balance', 'balance.member': 'Membership', 'balance.buy': 'Purchased', 'balance.activity': 'Activity', 'balance.spark': 'Spark points', 'balance.amount': 'Total', 'balance.updated': 'Updated {time}', 'balance.change': '{value} since previous read', 'balance.account': 'Account: {label}', 'balance.position': 'Points capsule position', 'balance.positionHint': 'Choose whether the points capsule sits inside the composer or below it.', 'balance.positionInside': 'Inside composer', 'balance.positionBelow': 'Below composer', 'balance.capsule': 'AStudio points', 'balance.capsuleHint': 'AStudio points {value}. Click to refresh.', 'balance.capsuleLoading': '…',
        'usage.title': 'Local usage', 'usage.range': 'Range', 'usage.days': 'Last {days} days', 'usage.requests': 'Requests', 'usage.input': 'Input tokens', 'usage.output': 'Output tokens', 'usage.reasoning': 'Reasoning tokens', 'usage.cache': 'Cache reads', 'usage.model': 'Model', 'usage.empty': 'No usage has been recorded in this range.', 'usage.persistent': 'Persisted in DSH storage', 'usage.memory': 'Usage is retained only for this run in this environment', 'usage.hint': 'Usage comes from usage events received by this plugin, not from AStudio billing.',
        'action.reload': 'Reload catalog', 'action.save': 'Save', 'action.saveModel': 'Save model', 'action.saving': 'Saving…', 'action.saved': 'Settings saved', 'action.test': 'Test connection', 'action.testing': 'Testing…', 'action.cancel': 'Cancel', 'action.addAccount': 'Add account', 'action.removeAccount': 'Remove', 'action.refreshBalance': 'Read balance',
        'test.model': 'Test model', 'test.hint': 'Sends a short request to the selected model and uses a small amount of credits.', 'test.success': 'Model responded in {ms} ms',
        'error.generic': 'The operation failed. Try again later.', 'error.CONNECTION': 'Disconnected from DSH. Reconnect and try again.', 'error.MISSING_CREDENTIAL': 'No usable model credential was found. Sign in again and reload the model catalog.', 'error.INVALID_CREDENTIAL': 'The session file is invalid. Sign in to AStudio again.', 'error.INVALID_CONFIG': 'Check the account pool or model parameters. Scan local accounts or sign in to add one.', 'error.AUTH': 'The sign-in expired or the account is unavailable. Sign in to AStudio again.', 'error.QUOTA': 'AStudio credits are exhausted. Check your points balance.', 'error.RATE_LIMIT': 'Too many requests. Try again later.', 'error.TIMEOUT': 'The request timed out. Try again later.', 'error.EMPTY_RESPONSE': 'The model returned no text. Retry or select another model.', 'error.CONFIG_CONFLICT': 'Settings changed in another window. Reload before saving.', 'error.CONFIG_UNAVAILABLE': 'This environment does not offer settings persistence.', 'error.INVALID_MODEL': 'Select a model from the catalog.', 'error.ABORTED': 'Operation cancelled.', 'error.DISCOVERY_FAILED': 'The model catalog has an unexpected format. Reload it later.', 'error.MALFORMED_RESPONSE': 'The gateway returned an unexpected response. Retry or select another model.', 'error.STREAM_CLOSED': 'The response stream ended early. Try again.', 'error.TRANSPORT': 'The AStudio gateway connection failed. Check your network and try again.', 'error.SERVER': 'The AStudio gateway is temporarily unavailable. Try again later.', 'error.CONTENT_REFUSED': 'AStudio did not accept this request. Adjust the input and try again.', 'error.BALANCE_UNAVAILABLE': 'The points balance is temporarily unavailable. Try again later.', 'error.UNSUPPORTED_OPTION': 'The request contains an option unsupported by the gateway.',
        'error.INVALID_MOBILE': 'Enter an 11-digit mainland mobile number.', 'error.INVALID_CODE': 'Enter the SMS code you received.', 'error.CAPTCHA_REQUIRED': 'Complete the slider verification first.', 'error.LOGIN_REJECTED': 'Sign-in was rejected. Check the mobile number or code.', 'error.LOGIN_FAILED': 'Sign-in failed. Try again later.',
      },
    }

    /* The capsule lives in the composer, but the page's `<style>` only enters the DOM while the
       settings page is rendered — so these rules must be injected at module load, the way
       dsh-connect-trae / dsh-connect-workbuddy do with `installPluginStyle`. Without this the
       composer pill fell back to the browser's default button chrome (report: "样式区别还是很大").
       The rules themselves are copied from those two plugins' .dsm-*-composer-*-trigger blocks. */
    const capsuleCss = `
      .astudio-capsule { display: inline-flex; align-items: center; min-width: 0 }
      .astudio-capsule-trigger {
        appearance: none; display: inline-flex; align-items: center; align-self: stretch;
        padding: 2px 6px; border: 0; border-radius: 6px; background: transparent;
        /* EXPLICIT, not inherit. The composer row's own font and body colour are noticeably larger
           and darker than the neighbouring controls — a credit readout is secondary information and
           must not shout. 12px matches the original line; label-tertiary matches the shell's own
           composer-row control (ContextMeter), which is the sibling this reads alongside. */
        font-size: 12px; line-height: 18px;
        color: var(--dsw-alias-label-tertiary);
        white-space: nowrap; cursor: pointer;
        font-variant-numeric: tabular-nums;
      }
      .astudio-capsule-trigger:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14)) }
      .astudio-capsule-trigger:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px }
      .astudio-capsule-trigger:disabled { opacity: .5; cursor: default }
    `
    const CAPSULE_STYLE_ID = NS + '/capsule.css'
    function installCapsuleStyle() {
      if (typeof document === 'undefined' || !document.head || typeof document.getElementById !== 'function') return
      let node = document.getElementById(CAPSULE_STYLE_ID)
      if (!node) {
        node = document.createElement('style')
        node.id = CAPSULE_STYLE_ID
        document.head.appendChild(node)
      }
      // Refreshed in place, not appended only when absent: the Host rebuilds and re-imports this
      // bundle, and an append-only sheet would keep serving the first version for the rest of the
      // session (the failure dsh-connect-qoder documents at its own injection site).
      if (node.textContent !== capsuleCss) node.textContent = capsuleCss
    }
    installCapsuleStyle()

    const css = `
      .astudio-page { box-sizing: border-box; max-width: 980px; padding: 24px; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.6; }
      .astudio-page * { box-sizing: border-box; }

      .astudio-page .astudio-head, .astudio-page .astudio-section-head, .astudio-page .astudio-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .astudio-page .astudio-head { justify-content: space-between; }
      .astudio-page h2 { font-size: 20px; line-height: 28px; font-weight: 600; margin: 0; }
      .astudio-page h3 { font-size: 14px; font-weight: 600; margin: 0; }
      .astudio-page p { margin: 6px 0 0; }
      .astudio-page .astudio-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .astudio-page .astudio-status { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); }
      .astudio-page .astudio-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
      .astudio-page .astudio-status[data-status="available"] { color: var(--dsw-alias-state-success-primary); }
      .astudio-page .astudio-block { padding-top: 20px; margin-top: 20px; border-top: 0.5px solid var(--dsw-alias-settings-card-stroke); }

      /* One row of sections, following dsh-codearts: an underline tab, and every panel kept mounted so a
         half-typed alias or a scroll position survives a switch. */
      .astudio-page .astudio-sections { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 16px; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
      .astudio-page .astudio-sections > button { appearance: none; min-height: 30px; padding: 4px 12px; margin-bottom: -0.5px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
      .astudio-page .astudio-sections > button:hover:not(:disabled) { background: transparent; color: var(--dsw-alias-label-primary); }
      .astudio-page .astudio-sections > button[aria-selected="true"] { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); font-weight: 600; }
      .astudio-page .astudio-sections > button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .astudio-page .astudio-section-panel { padding-top: 2px; }
      .astudio-page .astudio-section-panel[hidden] { display: none; }
      .astudio-page .astudio-section-panel > .astudio-block:first-child { padding-top: 12px; margin-top: 0; border-top: 0; }
      .astudio-page .astudio-position { display: grid; grid-template-columns: minmax(0, 1fr) minmax(150px, 260px); gap: 8px 16px; align-items: center; }
      .astudio-page .astudio-position label { margin: 0; }
      .astudio-page .astudio-position p { grid-column: 1 / -1; margin: 0; }
      .astudio-page label { display: block; margin-bottom: 5px; color: var(--dsw-alias-label-secondary); }
      .astudio-page input, .astudio-page select { width: 100%; min-width: 0; min-height: 34px; padding: 6px 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 6px); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; }
      .astudio-page input[type="checkbox"] { width: 18px; min-height: 18px; margin: 0; accent-color: var(--dsw-alias-button-primary-fill); }
      .astudio-page button { min-height: 32px; padding: 5px 12px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 6px); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; white-space: nowrap; cursor: pointer; }
      .astudio-page button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .astudio-page button:disabled, .astudio-page input:disabled, .astudio-page select:disabled { opacity: .55; cursor: default; }
      .astudio-page :is(input, select, button):focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
      .astudio-page .astudio-primary { color: var(--dsw-alias-label-primary-inverted); background: var(--dsw-alias-button-primary-fill); border-color: var(--dsw-alias-button-primary-fill); }
      .astudio-page .astudio-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
      .astudio-page .astudio-actions { margin-top: 12px; }
      .astudio-page .astudio-path { overflow-wrap: anywhere; }
      .astudio-page .astudio-section-head h3 { margin-right: auto; }
      .astudio-page .astudio-account-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; margin-top: 8px; overflow-wrap: anywhere; }
      .astudio-page .astudio-account-row .astudio-actions { margin-top: 0; }
      .astudio-page .astudio-scroll { overflow-x: auto; margin-top: 10px; }
      .astudio-page table { width: 100%; border-collapse: collapse; text-align: left; font-size: 12px; }
      .astudio-page th { font-weight: 500; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .astudio-page :is(th, td) { padding: 8px 10px 8px 0; border-bottom: 0.5px solid var(--dsw-alias-settings-card-stroke); vertical-align: middle; }
      .astudio-page :is(th, td):last-child { padding-right: 0; }
      .astudio-page .astudio-model-name { font-size: 13px; }
      .astudio-page .astudio-model-id { color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 11px; overflow-wrap: anywhere; }
      .astudio-page .astudio-model-input { min-width: 86px; padding: 4px 7px; min-height: 30px; }
      .astudio-page .astudio-alias-input { min-width: 130px; }
      .astudio-page .astudio-model-row[data-enabled="false"] .astudio-model-name { color: var(--dsw-alias-label-secondary); }
      .astudio-page .astudio-test { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; align-items: end; margin-top: 16px; }
      .astudio-page .astudio-test label { font-size: 12px; }
      .astudio-page .astudio-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-top: 12px; }
      .astudio-page .astudio-metric { padding: 10px; border: 0.5px solid var(--dsw-alias-settings-card-stroke); border-radius: var(--dsw-radius-md, 6px); }
      .astudio-page .astudio-metric strong { display: block; font-size: 18px; font-weight: 600; overflow-wrap: anywhere; }
      .astudio-page .astudio-login { display: grid; gap: 10px; margin-top: 12px; }
      .astudio-page .astudio-tabs { display: inline-flex; gap: 4px; padding: 3px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 6px); }
      .astudio-page .astudio-tabs button { border: 0; min-height: 28px; padding: 3px 12px; border-radius: calc(var(--dsw-radius-md, 6px) - 2px); }
      .astudio-page .astudio-tabs button[aria-selected="true"] { background: var(--dsw-alias-interactive-bg-hover); font-weight: 600; }
      .astudio-page .astudio-login-fields { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: end; }
      .astudio-page .astudio-qr { display: grid; justify-items: start; gap: 8px; }
      .astudio-page .astudio-qr img { width: 180px; height: 180px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 6px); background: var(--dsw-alias-bg-base); }
      .astudio-page .astudio-feedback { overflow-wrap: anywhere; margin-top: 12px; }
      .astudio-page .astudio-error { color: var(--dsw-alias-state-warn-label); }
      @media (max-width: 620px) { .astudio-page { padding: 16px; } .astudio-page .astudio-account-row { grid-template-columns: minmax(0, 1fr); } .astudio-page .astudio-test { grid-template-columns: minmax(0, 1fr) auto; } .astudio-page .astudio-position { grid-template-columns: 1fr; } .astudio-page .astudio-sections > button { padding: 4px 8px; } }
      @media (prefers-reduced-motion: reduce) { .astudio-page * { animation: none !important; transition: none !important; } }
    `

    const BALANCE_KEYS = ['totalAmount', 'totalBalance', 'memberTotal', 'memberBalance', 'buyTotal', 'buyBalance', 'activityTotal', 'activityBalance', 'sparkTotalAmount', 'sparkTotalBalance', 'sparkMemberTotal', 'sparkMemberBalance', 'sparkActivityTotal', 'sparkActivityBalance']
    const COUNT_KEYS = ['requests', 'inputTokens', 'outputTokens', 'reasoningTokens', 'cacheReadTokens']
    function publicSnapshot(value) {
      if (!value || typeof value !== 'object') return null
      const str = input => typeof input === 'string' ? input : null
      const num = input => Number.isSafeInteger(input) && input >= 0 ? input : null
      const real = input => typeof input === 'number' && Number.isFinite(input) ? input : null
      const settings = value.settings ?? {}
      const auth = value.credential
      const count = input => Object.fromEntries(COUNT_KEYS.map(key => [key, num(input?.[key]) ?? 0]))
      return {
        status: ['available', 'ready', 'unavailable', 'unknown'].includes(value.status) ? value.status : 'unknown',
        settings: {
          activeAccountId: str(settings.activeAccountId) ?? '',
          balancePosition: settings.balancePosition === 'inside' ? 'inside' : 'below',
          accounts: (Array.isArray(settings.accounts) ? settings.accounts : []).filter(item => typeof item?.id === 'string' && typeof item?.label === 'string').map(item => ({ id: item.id, label: item.label })),
        },
        canConfigure: value.canConfigure === true,
        credential: auth ? { present: auth.present === true, expired: typeof auth.expired === 'boolean' ? auth.expired : null } : null,
        // Per-account identity facts. The Host allowlists these; the state directory and any credential stay out.
        accounts: (Array.isArray(value.accounts) ? value.accounts : []).filter(item => typeof item?.id === 'string').map(item => ({
          id: item.id, label: str(item.label) ?? '', active: item.active === true,
          present: item.present === true, ready: item.ready === true,
          expired: typeof item.expired === 'boolean' ? item.expired : null,
          expiresAt: str(item.expiresAt), nickname: str(item.nickname), mobile: str(item.mobile),
          loginMethod: ['sms', 'password', 'wechat'].includes(item.loginMethod) ? item.loginMethod : null,
          error: item.error ? { code: str(item.error.code) ?? 'generic' } : null,
        })),
        error: value.error ? { code: str(value.error.code) ?? 'generic' } : null,
        balance: {
          values: value.balance?.values ? Object.fromEntries(BALANCE_KEYS.map(key => [key, num(value.balance.values[key])]).filter(([, number]) => number !== null)) : null,
          updatedAt: str(value.balance?.updatedAt), change: Number.isSafeInteger(value.balance?.change) ? value.balance.change : null,
          accountLabel: str(value.balance?.accountLabel), error: value.balance?.error ? { code: str(value.balance.error.code) ?? 'generic' } : null,
        },
        usage: { ...count(value.usage), days: [7, 30, 90].includes(value.usage?.days) ? value.usage.days : 30, persistent: value.usage?.persistent === true,
          models: (Array.isArray(value.usage?.models) ? value.usage.models : []).filter(item => typeof item?.model === 'string').map(item => ({ model: item.model, ...count(item) })) },
        catalog: {
          source: ['live', 'cache', 'builtin'].includes(value.catalog?.source) ? value.catalog.source : 'builtin',
          models: (Array.isArray(value.catalog?.models) ? value.catalog.models : []).filter(model => typeof model?.id === 'string' && model.id.trim()).map(model => ({
            id: model.id, name: str(model.name) ?? model.id, contextWindow: num(model.contextWindow), maxTokens: num(model.maxTokens),
            temperature: real(model.temperature), topP: real(model.topP), enabled: model.enabled !== false, defaultEffort: str(model.defaultEffort),
            reasoningEfforts: Array.isArray(model.reasoningEfforts) ? model.reasoningEfforts.filter(item => typeof item === 'string') : [],
            input: Array.isArray(model.input) ? model.input.filter(item => item === 'text' || item === 'image') : ['text'],
          })),
        },
      }
    }

    function SectionIcon({ size = 18 } = {}) {
      return h('svg', { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 18, cy: 18, r: 10, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('path', { d: 'M18 8v20M8 18h20', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' }),
        h('circle', { cx: 18, cy: 18, r: 3, stroke: 'currentColor', strokeWidth: 2.2 }))
    }

    // AStudio 3.7.1 binds GeeTest **v3** (`static/tools/gt.js`, `window.initGeetest`, `getValidate()`), and the
    // `chat/gee-captcha` reply (gt + challenge + success + new_captcha) is that v3 handshake. Loading the v4
    // runtime instead fails upstream with `-50103 not captcha`: a v3 gt is not a v4 captcha_id.
    const GEETEST_SRC = 'https://static.geetest.com/static/tools/gt.js'
    let geetestLoader = null
    function loadGeetest() {
      if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
      if (typeof window.initGeetest === 'function') return Promise.resolve(window.initGeetest)
      if (geetestLoader) return geetestLoader
      geetestLoader = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = GEETEST_SRC
        script.async = true
        script.onload = () => typeof window.initGeetest === 'function' ? resolve(window.initGeetest) : reject(new Error('initGeetest missing'))
        script.onerror = () => reject(new Error('script blocked'))
        document.head.appendChild(script)
        setTimeout(() => reject(new Error('script timeout')), 8000)
      }).catch(error => { geetestLoader = null; throw error })
      return geetestLoader
    }

    // GeeTest v3 also hands the instance to a callback and returns undefined, and it only fires onSuccess after
    // onReady → verify(). The handlers are registered inside the callback, before verify(), so a fast success
    // cannot slip past an unregistered handler.
    function mountGeetest(init, config, handlers) {
      return new Promise((resolve, reject) => {
        let settled = false
        const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('captcha timeout')) } }, 30000)
        const done = instance => { if (!settled) { settled = true; clearTimeout(timer); resolve(instance) } }
        const fail = error => { if (!settled) { settled = true; clearTimeout(timer); reject(error) } }
        const wire = instance => {
          if (!instance || typeof instance.onReady !== 'function') { fail(new Error('captcha unavailable')); return null }
          instance.onSuccess?.(() => handlers.onSuccess(instance))
          instance.onError?.(() => { handlers.onError?.(); fail(new Error('captcha network error')) })
          instance.onReady?.(() => { try { instance.verify() } catch { fail(new Error('captcha start failed')) } })
          return instance
        }
        try {
          const instance = init(config, value => { const wired = wire(value ?? instance); if (wired) done(wired) })
          if (instance && typeof instance.onReady === 'function') { wire(instance); done(instance) }
        } catch (error) {
          fail(error)
        }
      })
    }

    // GeeTest is used for two independent purposes here: unlocking the SMS send button, and providing the
    // `geetest_*` triplet upstream requires for password login. One mounted widget serves whichever is pending.
    // The points readout is asked for from two seats, so the answer is cached: a balance moves on the scale of
    // minutes, and mounting a capsule must not cost an upstream read every time the composer re-renders.
    const CAPSULE_TTL_MS = 5 * 60 * 1000
    const capsuleCache = { manage: null, snapshot: null, at: 0, inflight: null }
    function readCapsule(manage, force = false) {
      if (capsuleCache.manage !== manage) { capsuleCache.manage = manage; capsuleCache.snapshot = null; capsuleCache.at = 0; capsuleCache.inflight = null }
      if (!force && capsuleCache.snapshot !== null && Date.now() - capsuleCache.at < CAPSULE_TTL_MS) return Promise.resolve(capsuleCache.snapshot)
      if (capsuleCache.inflight) return capsuleCache.inflight
      capsuleCache.inflight = Promise.resolve(manage({ action: 'balance' }))
        .then(result => {
          const next = result?.ok ? result.snapshot ?? null : capsuleCache.snapshot
          if (next) { capsuleCache.snapshot = next; capsuleCache.at = Date.now() }
          return capsuleCache.snapshot
        })
        .catch(() => capsuleCache.snapshot)
        .finally(() => { capsuleCache.inflight = null })
      return capsuleCache.inflight
    }
    function capsuleAmount(snapshot) {
      const total = snapshot?.balance?.values?.totalBalance
      return Number.isSafeInteger(total) ? total.toLocaleString('en-US') : null
    }
    /**
     * One readout, two seats: `conversation.input.right` (inside the composer toolbar) and
     * `conversation.composer.dock` (the ambient row below the card).
     *
     * Registered in BOTH and filtered at render time, because the choice between them is a setting the user
     * flips while looking at the result — re-registering a slot on every settings write is the fragile binding
     * this plugin already avoids. `seat` comes from the registration, `balancePosition` from the Host snapshot.
     *
     * It follows the selected model: `next` outranks `lastUsed` because a selection that has landed but not
     * been sent is still what the composer shows, and the same precedence the shell itself uses. Only a
     * session actually routed through this provider gets the pill — otherwise every connector's readout would
     * sit in the same row regardless of which model is in force.
     *
     * When the host hands over no projection at all the pill stays visible: a readout that silently
     * disappears is worse than a spare one, and `useProjection` is a documented standard prop rather than an
     * optional extra.
     */
    function PointsCapsule({ t, manage, seat, useProjection, snapshot: provided }) {
      const projection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined
      const selected = projection?.next ?? projection?.lastUsed
      const mine = projection == null || selected?.provider === PROVIDER
      const [snapshot, setSnapshot] = react.useState(() => capsuleCache.snapshot)
      const [loading, setLoading] = react.useState(false)
      react.useEffect(() => {
        if (!mine) return undefined
        let live = true
        void readCapsule(manage).then(next => { if (live) setSnapshot(next) })
        return () => { live = false }
      }, [mine, manage])
      // Same cadence as the reference readouts: a balance moves on the scale of minutes, so the
      // capsule re-reads on a timer rather than on every render. Cleared with the owning effect.
      react.useEffect(() => {
        if (!mine) return undefined
        const timer = setInterval(() => { void readCapsule(manage, true).then(next => setSnapshot(next)) }, CAPSULE_TTL_MS)
        return () => clearInterval(timer)
      }, [mine, manage])
      if (!mine) return null
      const read = snapshot ?? provided ?? null
      if ((read?.settings?.balancePosition ?? 'below') !== seat) return null
      const amount = capsuleAmount(read)
      const label = t('balance.capsuleHint', { value: amount ?? t('catalog.unknown') })
      // One text run, not two spans: the reference pill is a single line reading "Label · 1,234",
      // so it lines up with the neighbouring composer controls on the same baseline.
      // The wrapper span + trigger button split mirrors dsh-connect-trae / dsh-connect-workbuddy.
      return h('span', { className: 'astudio-capsule' },
        h('button', {
          type: 'button', className: 'astudio-capsule-trigger', 'data-seat': seat, disabled: loading, title: label, 'aria-label': label,
          onClick: () => { if (loading) return; setLoading(true); void readCapsule(manage, true).then(next => { setSnapshot(next); setLoading(false) }) },
        }, t('balance.capsule') + ' · ' + (amount ?? '—')))
    }

    // GeeTest v3 handshake: ...
    function LoginPanel({ t, run, busy, readOnly, onSignedIn }) {
      const [tab, setTab] = react.useState('sms')
      const [mode, setMode] = react.useState('code')
      const [local, setLocal] = react.useState({
        mobile: '', code: '', accountName: '', accountPwd: '',
        captcha: null, captchaState: 'idle', captchaError: false, purpose: null,
        cooldownUntil: 0, config: null, qr: null, qrStatus: null, expanding: false,
      })
      const patch = changes => setLocal(before => ({ ...before, ...changes }))
      const widget = react.useRef(null)
      // A timer, not state: the countdown re-renders on its own tick without touching the page busy flag.
      const cooldown = react.useRef({ timer: null, left: 0 })
      const poll = react.useRef({ timer: null, ticks: 0 })
      const disabled = (busy !== null && busy !== undefined) || readOnly === true

      const stopPoll = () => {
        if (poll.current.timer) clearInterval(poll.current.timer)
        poll.current = { timer: null, ticks: 0 }
      }
      const stopCooldown = () => {
        if (cooldown.current.timer) clearInterval(cooldown.current.timer)
        cooldown.current = { timer: null, left: 0 }
      }
      react.useEffect(() => () => { stopPoll(); stopCooldown() }, [])

      /**
       * Mount the slider and resolve to the `geetest_*` triplet it produced. The widget is created per attempt:
       * a GeeTest challenge is single-use, so a consumed instance cannot answer a second request.
       */
      const requestCaptcha = async purpose => {
        patch({ captchaState: 'loading', captchaError: false, purpose })
        const result = await run('login-captcha')
        if (!result?.captcha) { patch({ captchaState: 'idle', captchaError: true, purpose: null }); return null }
        patch({ config: result.captcha, captchaState: 'ready' })
        let resolveTicket
        const ticket = new Promise(resolve => { resolveTicket = resolve })
        try {
          const init = await loadGeetest()
          const instance = await mountGeetest(init, {
            gt: result.captcha.gt,
            challenge: result.captcha.challenge,
            offline: result.captcha.success === false,
            new_captcha: result.captcha.newCaptcha !== false,
            https: true,
            product: 'bind',
            width: '100%',
          }, {
            // v3 never passes the answer to onSuccess; read it back from the instance the widget hands in.
            onSuccess: value => {
              let facts
              try { facts = value?.getValidate?.() } catch { facts = undefined }
              const output = facts?.geetest_challenge
              const token = facts?.geetest_validate
              const time = facts?.geetest_seccode
              if (!output || !token || !time) { patch({ captchaState: 'idle', captchaError: true }); resolveTicket(null); return }
              const triplet = { geetestChallenge: output, geetestValidate: token, geetestSeccode: time }
              patch({ captcha: triplet, captchaState: 'done' })
              resolveTicket(triplet)
            },
            onError: () => { patch({ captchaState: 'idle', captchaError: true }); resolveTicket(null) },
          })
          widget.current = instance
        } catch {
          patch({ captchaState: 'idle', captchaError: true })
          resolveTicket(null)
        }
        const triplet = await ticket
        patch({ purpose: null })
        return triplet
      }

      const startCooldown = seconds => {
        stopCooldown()
        cooldown.current.left = seconds
        patch({ cooldownUntil: Date.now() + seconds * 1000 })
        cooldown.current.timer = setInterval(() => {
          cooldown.current.left = Math.max(0, cooldown.current.left - 1)
          patch({ cooldownUntil: cooldown.current.left > 0 ? Date.now() + cooldown.current.left * 1000 : 0 })
          if (cooldown.current.left <= 0) stopCooldown()
        }, 1000)
      }

      /**
       * One click: mount the slider, and the moment it passes, send the code and enter the resend cooldown.
       * Waiting for a second click to "send" was the step that left users unable to tell whether any SMS went out.
       */
      const requestCode = async () => {
        if (local.mobile.length !== 11) return
        const triplet = local.captchaState === 'done' && local.captcha ? local.captcha : await requestCaptcha('sms')
        if (!triplet) return
        const result = await run('login-sms-send', { mobile: local.mobile, captcha: triplet })
        if (result?.ok) { startCooldown(60); patch({ code: '', captcha: null, captchaState: 'idle' }) } else { patch({ captcha: null, captchaState: 'idle' }) }
      }

      const submitPassword = async () => {
        const triplet = await requestCaptcha('password')
        if (!triplet) return
        const result = await run('login-password', { accountName: local.accountName.trim(), accountPwd: local.accountPwd, captcha: triplet })
        if (result?.ok) { patch({ accountPwd: '', captcha: null, captchaState: 'idle' }); onSignedIn?.(result) } else { patch({ captcha: null, captchaState: 'idle' }) }
      }

      const submitCode = async () => {
        const result = await run('login-sms', { mobile: local.mobile, verifyCode: local.code })
        if (result?.ok) patch({ code: '' })
      }

      const createQr = async () => {
        stopPoll()
        patch({ qrStatus: null, expanding: true })
        const result = await run('login-qr-create')
        patch({ expanding: false, qr: result?.qr ?? null })
        if (!result?.qr) return
        poll.current.ticks = 0
        poll.current.timer = setInterval(async () => {
          // Count only completed polls: overlapping ticks would otherwise all increment before the first
          // response lands, so the 60 s limit could be reached while nothing has been applied yet.
          const status = await run('login-qr-poll', { fd: result.qr.fd }, { quiet: true })
          const value = status?.qrStatus
          if (!value) return
          if (++poll.current.ticks > 24) { stopPoll(); patch({ qr: null, qrStatus: { status: 'exhausted' } }); return }
          patch({ qrStatus: value })
          if (value.status === 'authenticated') { stopPoll(); patch({ qr: null, qrStatus: value }); onSignedIn?.(status) }
        }, 2500)
      }

      const selectAccount = async accountId => {
        const status = await run('login-qr-poll', { fd: local.qr?.fd, accountId })
        const value = status?.qrStatus
        if (value) patch({ qrStatus: value })
        if (value?.status === 'authenticated') { stopPoll(); patch({ qr: null }); onSignedIn?.(status) }
      }

      const cooling = local.cooldownUntil > 0
      const codeDisabled = disabled || local.mobile.length !== 11 || local.captchaState === 'loading' || cooling
      const passwordDisabled = disabled || !local.accountName.trim()
        || local.accountPwd.length < 6 || local.accountPwd.length > 20 || local.captchaState === 'loading'
      const smsHint = local.captchaState === 'loading' ? t('login.captchaLoading')
        : local.captchaError ? t('login.captchaUnavailable')
          : cooling ? t('login.codeSentCooldown', { seconds: Math.max(0, Math.ceil((local.cooldownUntil - Date.now()) / 1000)) })
            : t('login.captchaReady')

      return h('div', { className: 'astudio-block' },
        h('h3', null, t('login.title')),
        h('p', { className: 'astudio-muted' }, t('login.hint') + ' ' + t('login.addHint')),
        h('div', { className: 'astudio-login' },
          h('div', { className: 'astudio-sections', role: 'tablist' },
            h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'sms', disabled, onClick: () => { stopPoll(); patch({ code: '', captcha: null, captchaState: 'idle' }); setTab('sms') } }, t('login.tabSms')),
            h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'wechat', disabled, onClick: () => { stopPoll(); patch({ accountPwd: '', captcha: null, captchaState: 'idle' }); setTab('wechat') } }, t('login.tabWechat'))),
          tab === 'sms' ? h(react.Fragment, null,
            h('div', { className: 'astudio-sections', role: 'tablist' },
              h('button', { type: 'button', role: 'tab', 'aria-selected': mode === 'code', disabled, onClick: () => setMode('code') }, t('login.modeCode')),
              h('button', { type: 'button', role: 'tab', 'aria-selected': mode === 'password', disabled, onClick: () => setMode('password') }, t('login.modePassword'))),
            mode === 'code' ? h(react.Fragment, null,
              h('div', { className: 'astudio-login-fields' },
                h('div', null, h('label', { htmlFor: NS + '-login-mobile' }, t('login.mobile')),
                  h('input', { id: NS + '-login-mobile', inputMode: 'numeric', autoComplete: 'tel', maxLength: 11, value: local.mobile, disabled, onChange: event => patch({ mobile: event.target.value.replace(/\D/g, '').slice(0, 11) }) })),
                // One button does the whole step: slider, then the code is sent, then the resend cooldown starts.
                h('button', { type: 'button', disabled: codeDisabled, onClick: () => { void requestCode() } },
                  t(busy === 'login-sms-send' ? 'login.sending' : cooling ? 'login.resendIn' : 'login.sendCodeNow'))),
              h('p', { className: local.captchaError ? 'astudio-muted astudio-error' : 'astudio-muted' }, smsHint),
              h('div', { className: 'astudio-login-fields' },
                h('div', null, h('label', { htmlFor: NS + '-login-code' }, t('login.verifyCode')),
                  h('input', { id: NS + '-login-code', inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 8, value: local.code, disabled, onChange: event => patch({ code: event.target.value.replace(/\D/g, '').slice(0, 8) }) })),
                h('button', { type: 'button', className: 'astudio-primary', disabled: disabled || local.mobile.length !== 11 || !local.code, onClick: () => { void submitCode() } },
                  t(busy === 'login-sms' ? 'login.logging' : 'login.submit'))))
              : h(react.Fragment, null,
                h('div', { className: 'astudio-login-fields' },
                  h('div', null, h('label', { htmlFor: NS + '-login-account' }, t('login.accountName')),
                    h('input', { id: NS + '-login-account', autoComplete: 'username', maxLength: 254, value: local.accountName, disabled, onChange: event => patch({ accountName: event.target.value }) }))),
                h('div', { className: 'astudio-login-fields' },
                  h('div', null, h('label', { htmlFor: NS + '-login-password' }, t('login.accountPwd')),
                    h('input', { id: NS + '-login-password', type: 'password', autoComplete: 'current-password', maxLength: 20, value: local.accountPwd, disabled, onChange: event => patch({ accountPwd: event.target.value.slice(0, 20) }) })),
                  h('button', { type: 'button', className: 'astudio-primary', disabled: passwordDisabled, onClick: () => { void submitPassword() } },
                    t(busy === 'login-password' ? 'login.logging' : 'login.submitPassword'))),
                h('p', { className: local.captchaError ? 'astudio-muted astudio-error' : 'astudio-muted' },
                  local.captchaState === 'loading' ? t('login.captchaLoading') : local.captchaError ? t('login.captchaUnavailable') : t('login.passwordCaptchaHint'))),
            null)
            : h('div', { className: 'astudio-qr' },
              local.qr ? h('img', { src: local.qr.imageUrl, alt: t('login.tabWechat'), width: 180, height: 180 }) : null,
              h('p', { className: 'astudio-muted' }, !local.qr ? t('login.qrHint')
                : local.qrStatus?.status === 'unbound' ? t('login.qrUnbound')
                  : local.qrStatus?.status === 'select-account' ? t('login.qrSelect')
                    // `pending` is what the upstream poll reports before a scan; falling through to
                    // `qrScan` here told users they had already scanned a code nobody had scanned.
                    : local.qrStatus?.status === 'expired' ? t('login.qrExpired')
                      : local.qrStatus?.status === 'exhausted' ? t('login.qrExpired')
                      : t('login.qrHint')),
              h('div', { className: 'astudio-actions' },
                h('button', { type: 'button', className: 'astudio-primary', disabled, onClick: () => { void createQr() } },
                  t(busy === 'login-qr-create' ? 'login.qrLoading' : 'login.qrCreate')),
                local.qr && local.qrStatus?.status === 'select-account' ? null
                  : local.qr ? h('button', { type: 'button', disabled, onClick: () => { void createQr() } }, t(busy === 'login-qr-create' ? 'login.qrLoading' : 'login.qrRefresh')) : null),
              local.qrStatus?.status === 'select-account' ? h('div', { className: 'astudio-actions' },
                ...(local.qrStatus.accounts ?? []).map(account => h('button', { key: account.accountId, type: 'button', disabled, onClick: () => { void selectAccount(account.accountId) } }, account.username ?? account.accountId))) : null)))
    }

    function SectionPage({ t, manage, observe }) {
      const [view, setView] = react.useState({ snapshot: null, busy: 'status', error: null, feedback: null, model: '', modelDrafts: {} })
      // Which of the four sections is showing. Accounts first: signing in is what makes the rest meaningful.
      const [tab, setTab] = react.useState('accounts')
      const control = react.useRef({ alive: false, generation: 0, abort: null, busy: false, queued: false })
      const run = async (action, values = {}, options = {}) => {
        const current = control.current
        // Quiet calls (background QR polling) must not touch the page-level busy flag: flipping it disables
        // every control on the page for the duration of each poll.
        const quiet = options.quiet === true
        if (quiet) {
          const result = await manage({ action, ...values }, undefined)
          if (result?.ok && result.snapshot) {
            const snapshot = publicSnapshot(result.snapshot)
            if (snapshot) setView(before => ({ ...before, snapshot }))
          }
          return result
        }
        if (current.busy) return
        current.busy = true
        const generation = ++current.generation
        const controller = new AbortController()
        current.abort = controller
        setView(before => ({ ...before, busy: action, error: action === 'status' ? before.error : null, feedback: action === 'status' ? before.feedback : null }))
        try {
          const result = await manage({ action, ...values }, controller.signal)
          if (!current.alive || generation !== current.generation) return result
          const snapshot = publicSnapshot(result.snapshot)
          setView(before => {
            const modelDrafts = { ...before.modelDrafts }
            if (result.ok && action === 'model-settings') delete modelDrafts[values.model]
            return {
              ...before, snapshot: snapshot ?? before.snapshot, busy: null,
              error: action === 'status' && before.error ? before.error : result.ok ? snapshot?.error?.code ?? snapshot?.balance?.error?.code ?? null : result.error?.code ?? 'generic',
              feedback: result.ok && action === 'test' ? { key: 'test.success', ms: result.test?.latencyMs ?? 0 }
                : result.ok && action === 'accounts-scan' ? { key: 'accounts.scanDone', discovered: result.accountScan?.discovered ?? 0, added: result.accountScan?.added ?? 0, total: result.accountScan?.total ?? snapshot?.settings.accounts.length ?? 0 }
                 : result.ok && (['login-sms', 'login-password'].includes(action) || action === 'login-qr-poll' && result.qrStatus?.status === 'authenticated') ? { key: 'login.success' }
                  : result.ok && action === 'logout' ? { key: 'login.logoutDone' }
                    : result.ok && action === 'login-sms-send' ? { key: 'login.codeSent' }
                      : result.ok && action === 'account-select' ? { key: 'accounts.switched', label: accounts.find(item => item.id === values.accountId)?.label ?? '' }
                       : result.ok && action === 'account-remove' ? { key: 'accounts.removed', label: accounts.find(item => item.id === values.accountId)?.label ?? '' }
                       : result.ok && action === 'model-settings' ? { key: 'action.saved' }
                        : result.ok && action === 'balance' ? { key: 'balance.updated', time: snapshot?.balance.updatedAt ?? '' } : action === 'status' ? before.feedback : null,
              modelDrafts,
              model: (snapshot?.catalog.models ?? []).some(item => item.id === before.model && item.enabled) ? before.model : snapshot?.catalog.models.find(item => item.enabled)?.id ?? '',
            }
          })
          // Callers await this and read the operation payload (`captcha`, `qr`, `qrStatus`). Without this
          // return every awaited call yielded undefined, so the captcha widget and the QR image were never
          // created even though the Host answered 200 with the data.
          return result
        } catch {
          if (current.alive && generation === current.generation) setView(before => ({ ...before, busy: null, error: controller.signal.aborted ? 'ABORTED' : 'CONNECTION' }))
          return { ok: false, error: { code: controller.signal.aborted ? 'ABORTED' : 'CONNECTION' } }
        } finally {
          if (generation === current.generation) {
            current.busy = false
            current.abort = null
            if (current.queued && current.alive) { current.queued = false; void run('status') }
          }
        }
      }
      react.useEffect(() => {
        const current = control.current
        current.alive = true
        const refresh = () => { if (current.busy) current.queued = true; else void run('status') }
        const stop = observe(refresh)
        void run('status')
        return () => { current.alive = false; ++current.generation; current.abort?.abort(); current.busy = false; stop() }
      }, [manage, observe])
      const snapshot = view.snapshot
      const busy = view.busy !== null
      // Only a *confirmed* read-only profile disables editing. A missing snapshot (first paint or failed status)
      // must keep the page interactive instead of permanently locking every control.
      const readOnly = snapshot !== null && snapshot.canConfigure === false
      const locked = busy || readOnly
      const accounts = snapshot?.settings.accounts ?? []
      // `accounts` is the configured list; `accountRows` is the Host's per-account session view. Joined by id so a
      // just-registered entry still renders before its first status read.
      const accountRows = accounts.map(account => (snapshot?.accounts ?? []).find(row => row.id === account.id)
        ?? { id: account.id, label: account.label, active: account.id === (snapshot?.settings.activeAccountId ?? ''), present: false, ready: false, expired: null, expiresAt: null, loginMethod: null, mobile: null })
      const credential = snapshot?.credential
      const models = snapshot?.catalog.models ?? []
      const enabledModels = models.filter(model => model.enabled)
      const status = snapshot?.status ?? (busy ? 'loading' : 'unknown')
      const errorKey = 'error.' + (view.error ?? snapshot?.error?.code ?? snapshot?.balance?.error?.code ?? '')
      const hasError = Boolean(view.error ?? snapshot?.error ?? snapshot?.balance?.error)
      const errorText = Object.hasOwn(dictionaries.en, errorKey) ? t(errorKey) : t('error.generic')
      const updateModel = (id, changes) => setView(before => ({ ...before, feedback: null, modelDrafts: { ...before.modelDrafts, [id]: { ...before.modelDrafts[id], ...changes } } }))
      const saveModel = model => {
        const values = { alias: model.name, reasoningEffort: model.defaultEffort ?? '', ...view.modelDrafts[model.id] }
        void run('model-settings', { model: model.id, alias: values.alias, reasoningEffort: values.reasoningEffort })
      }
      const balance = snapshot?.balance
      const usage = snapshot?.usage
      // Four horizontal sections, following the CodeArts plugin's settings card: one row of tabs with every
      // panel kept in the DOM. Keeping them mounted is what lets a half-typed alias, a scroll position or an
      // in-flight draft survive a switch — unmounting on every tab change would throw those away.
      const TABS = [['accounts', 'tab.accounts'], ['models', 'tab.models'], ['usage', 'tab.usage'], ['display', 'tab.display']]
      const tabId = value => NS + '-tab-' + value
      const panelId = value => NS + '-panel-' + value
      const panel = (value, children) => h('div', {
        className: 'astudio-section-panel', role: 'tabpanel', id: panelId(value),
        'aria-labelledby': tabId(value), hidden: tab !== value,
      }, children)
      return h('section', { className: 'astudio-page', 'aria-label': 'AStudio', 'aria-busy': busy },
        h('style', null, css),
        h('div', { className: 'astudio-head' }, h('h2', null, t('page.title')), h('span', { className: 'astudio-status', 'data-status': status }, t('status.' + status))),
        h('p', { className: 'astudio-muted' }, t('page.description')),
        hasError ? h('p', { className: 'astudio-feedback astudio-error', role: 'alert' }, errorText) : null,
        view.feedback ? h('p', { className: 'astudio-feedback', role: 'status' }, t(view.feedback.key, { ms: view.feedback.ms, time: view.feedback.time, label: view.feedback.label, discovered: view.feedback.discovered, added: view.feedback.added, total: view.feedback.total })) : null,
        h('div', { className: 'astudio-sections', role: 'tablist', 'aria-label': t('page.title') },
          ...TABS.map(([value, key]) => h('button', {
            key: value, type: 'button', role: 'tab', id: tabId(value), 'aria-controls': panelId(value),
            'aria-selected': tab === value, tabIndex: tab === value ? 0 : -1,
            onClick: () => setTab(value),
          }, t(key)))),
        panel('accounts', [
          h(LoginPanel, { t, run, busy: view.busy, readOnly,
            onSignedIn: () => { setView(before => ({ ...before, feedback: { key: 'login.success' } })) } }),
          h('div', { className: 'astudio-block astudio-pool' },
            h('div', { className: 'astudio-section-head' }, h('h3', null, t('accounts.title')),
              h('span', { className: 'astudio-muted' }, t('accounts.count', { count: accounts.length })),
              h('button', { type: 'button', className: 'astudio-primary', disabled: locked, onClick: () => { void run('accounts-scan') } },
                t(view.busy === 'accounts-scan' ? 'accounts.scanning' : 'accounts.scan'))),
            accounts.length ? null : h('p', { className: 'astudio-muted' }, t('accounts.empty')),
            ...accountRows.map(account => h('div', { className: 'astudio-account-row', key: account.id },
              h('div', null,
                h('div', null, account.label, account.active ? ' · ' + t('accounts.active') : '',
                  account.loginMethod ? h('span', { className: 'astudio-muted' }, ' · ' + t('accounts.method.' + account.loginMethod)) : null),
                h('div', { className: 'astudio-muted astudio-path' },
                  account.ready ? t('accounts.ready') : account.present ? t('accounts.needsLogin') : t('accounts.noSession'),
                  account.mobile ? ' · ' + account.mobile : '',
                  account.expiresAt ? ' · ' + t('accounts.expires', { time: account.expiresAt.slice(0, 10) }) : '')),
              h('div', { className: 'astudio-actions' },
                account.active ? h('button', { type: 'button', disabled: locked, onClick: () => { void run('logout') } }, t('login.logout'))
                  : h('button', { type: 'button', disabled: locked, onClick: () => { void run('account-select', { accountId: account.id }) } }, t('accounts.switch')),
                // The active account signs out (which drops a plugin-managed account); removing it here would leave
                // no active directory behind, so the active row offers only the sign-out path.
                account.active ? null : h('button', { type: 'button', disabled: locked, onClick: () => { void run('account-remove', { accountId: account.id }) } }, t('accounts.remove'))))),
            h('p', { className: 'astudio-muted' }, t('accounts.addHint'))),
        ]),
        panel('models', h('div', { className: 'astudio-block' },
          h('div', { className: 'astudio-section-head' }, h('h3', null, t('catalog.title')),
            h('span', { className: 'astudio-muted' }, t('catalog.count', { count: models.length }), ' · ', t('catalog.' + (snapshot?.catalog.source ?? 'builtin'))),
            h('button', { type: 'button', disabled: busy, onClick: () => { void run('refresh') } }, t('action.reload'))),
          models.length ? h('div', { className: 'astudio-scroll', role: 'region', 'aria-label': t('catalog.title') }, h('table', null,
            h('thead', null, h('tr', null, ...['enabled', 'name', 'alias', 'context', 'reasoning', 'input', 'settings'].map(key => h('th', { key, scope: 'col' }, t('catalog.' + key))))),
            h('tbody', null, ...models.map(model => {
              const values = { alias: model.name, reasoningEffort: model.defaultEffort ?? '', ...view.modelDrafts[model.id] }
              return h('tr', { key: model.id, className: 'astudio-model-row', 'data-enabled': String(model.enabled) },
                h('td', null, h('input', { type: 'checkbox', 'aria-label': t('catalog.enabled') + ': ' + model.name, checked: model.enabled, disabled: locked, onChange: event => { void run('model-settings', { model: model.id, enabled: event.target.checked }) } })),
                h('td', null, h('div', { className: 'astudio-model-name' }, model.name, model.enabled ? null : ' · ' + t('catalog.hidden')), h('div', { className: 'astudio-model-id' }, model.id)),
                h('td', null, h('input', { className: 'astudio-model-input astudio-alias-input', value: values.alias, 'aria-label': t('catalog.alias') + ': ' + model.id, autoComplete: 'off', spellCheck: false, disabled: locked, onChange: event => updateModel(model.id, { alias: event.target.value }) })),
                h('td', null, model.contextWindow ?? t('catalog.unknown')),
                h('td', null, model.reasoningEfforts.length ? h('select', { className: 'astudio-model-input', value: values.reasoningEffort, 'aria-label': t('catalog.reasoning') + ': ' + model.id, disabled: locked, onChange: event => updateModel(model.id, { reasoningEffort: event.target.value }) }, h('option', { value: '' }, t('catalog.default')), ...model.reasoningEfforts.map(effort => h('option', { key: effort, value: effort }, effort))) : t('catalog.unknown')),
                h('td', null, model.input.map(input => t('input.' + input)).join(' · ')),
                h('td', null, h('button', { type: 'button', disabled: locked, onClick: () => saveModel(model) }, t('action.saveModel'))))
            })))) : h('p', { className: 'astudio-muted' }, t('catalog.empty')),
          h('div', { className: 'astudio-test' },
            h('div', null, h('label', { htmlFor: NS + '-test-model' }, t('test.model')),
              h('select', { id: NS + '-test-model', value: view.model, disabled: busy || !enabledModels.length, onChange: event => setView(before => ({ ...before, model: event.target.value, feedback: null })) }, ...enabledModels.map(model => h('option', { key: model.id, value: model.id }, model.name)))),
            h('button', { type: 'button', disabled: busy || !view.model || !credential?.present || credential.expired === true, onClick: () => { void run('test', { model: view.model }) } }, t(view.busy === 'test' ? 'action.testing' : 'action.test')),
            ['test', 'refresh', 'balance', 'accounts-scan', 'account-select', 'account-remove'].includes(view.busy) ? h('button', { type: 'button', onClick: () => control.current.abort?.abort() }, t('action.cancel')) : null),
          h('p', { className: 'astudio-muted' }, t('test.hint')))),
        panel('usage', [
          h('div', { className: 'astudio-block' },
            h('div', { className: 'astudio-section-head' }, h('h3', null, t('balance.title')),
              balance?.accountLabel ? h('span', { className: 'astudio-muted' }, t('balance.account', { label: balance.accountLabel })) : null,
              h('button', { type: 'button', disabled: busy, onClick: () => { void run('balance') } }, t('action.refreshBalance'))),
            balance?.values ? h(react.Fragment, null,
              h('div', { className: 'astudio-summary' },
                h('div', { className: 'astudio-metric' }, h('span', { className: 'astudio-muted' }, t('balance.total')), h('strong', null, balance.values.totalBalance ?? t('catalog.unknown'))),
                ...['member', 'buy', 'activity'].map(key => h('div', { className: 'astudio-metric', key }, h('span', { className: 'astudio-muted' }, t('balance.' + key)), h('strong', null, balance.values[key + 'Balance'] ?? t('catalog.unknown'))))),
              h('p', { className: 'astudio-muted' }, t('balance.updated', { time: balance.updatedAt ?? '' }), balance.change !== null ? ' · ' + t('balance.change', { value: balance.change >= 0 ? '+' + balance.change : balance.change }) : ''))
              : h('p', { className: 'astudio-muted' }, t('balance.empty'))),
          h('div', { className: 'astudio-block' },
            h('div', { className: 'astudio-section-head' }, h('h3', null, t('usage.title')),
              h('span', { className: 'astudio-muted' }, t(usage?.persistent ? 'usage.persistent' : 'usage.memory')),
              h('label', { htmlFor: NS + '-usage-days', className: 'astudio-muted' }, t('usage.range')),
              h('select', { id: NS + '-usage-days', value: usage?.days ?? 30, disabled: busy, onChange: event => { void run('usage', { days: Number(event.target.value) }) } }, ...[7, 30, 90].map(days => h('option', { key: days, value: days }, t('usage.days', { days }))))),
            usage?.requests ? h(react.Fragment, null,
              h('div', { className: 'astudio-summary' }, ...[['requests', usage.requests], ['input', usage.inputTokens], ['output', usage.outputTokens], ['reasoning', usage.reasoningTokens], ['cache', usage.cacheReadTokens]].map(([key, value]) => h('div', { className: 'astudio-metric', key }, h('span', { className: 'astudio-muted' }, t('usage.' + key)), h('strong', null, value)))),
              h('div', { className: 'astudio-scroll' }, h('table', null,
                h('thead', null, h('tr', null, ...['model', 'requests', 'input', 'output', 'reasoning', 'cache'].map(key => h('th', { key }, t('usage.' + key))))),
                h('tbody', null, ...usage.models.map(model => h('tr', { key: model.model }, h('td', null, models.find(item => item.id === model.model)?.name ?? model.model), h('td', null, model.requests), h('td', null, model.inputTokens), h('td', null, model.outputTokens), h('td', null, model.reasoningTokens), h('td', null, model.cacheReadTokens)))))))
              : h('p', { className: 'astudio-muted' }, t('usage.empty')),
            h('p', { className: 'astudio-muted' }, t('usage.hint'))),
        ]),
        panel('display', h('div', { className: 'astudio-block' },
          h('div', { className: 'astudio-section-head' }, h('h3', null, t('balance.position'))),
          h('div', { className: 'astudio-position' },
            h('label', { htmlFor: NS + '-balance-position' }, t('balance.position')),
            h('select', { id: NS + '-balance-position', value: snapshot?.settings.balancePosition ?? 'below', disabled: locked, onChange: event => { void run('settings', { balancePosition: event.target.value }) } },
              h('option', { value: 'inside' }, t('balance.positionInside')),
              h('option', { value: 'below' }, t('balance.positionBelow'))),
            h('p', { className: 'astudio-muted' }, t('balance.positionHint'))))),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dictionaries))
      const t = ctx.locale.bind(NS)
      const manage = async (input, signal) => {
        const response = await ctx.connection.rpc.call('/astudio', 'manage', input, signal)
        if (!response?.ok) return { ok: false, error: { code: 'CONNECTION' } }
        return response.value
      }
      const observe = refresh => {
        const stops = [
          ctx.remote.$on('llm/adapters-updated', refresh),
          ctx.remote.$on('llm/models-updated', provider => { if (provider === PROVIDER) refresh() }),
          ctx.on('connection/reset', refresh),
        ]
        return () => { for (const stop of stops) stop() }
      }
      const registerCapsule = (slot, id, order, seat) => {
        try {
          return ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, id, order, locale: NS, inject: () => ({ t, manage, seat }) }, PointsCapsule))
        } catch { return undefined }
      }
      registerCapsule('conversation.input.right', NS + '-composer-points', 4, 'inside')
      registerCapsule('conversation.composer.dock', NS + '-stats-points', 12, 'below')
      ctx.slots.inject('settings.section', () => {
        const stops = [ctx.slots.register({ name: 'settings.section', id: NS, order: 33, label: () => t('section.label'), locale: NS, inject: () => ({ t, manage, observe }) }, SectionPage)]
        try {
          stops.push(ctx.slots.inject('settings.section.icon', () => ctx.slots.register({ name: 'settings.section.icon', id: NS, locale: NS }, SectionIcon)))
        } catch { /* the page remains available without an icon */ }
        return () => { for (const stop of stops.reverse()) if (typeof stop === 'function') stop() }
      })
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = name
    return exports
  },
})


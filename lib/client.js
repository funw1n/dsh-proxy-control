window.__ModuleLoader__.load({id:`dsh-proxy-control`,factory:require=>{
var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});
const React=require("react");
const h=React.createElement;
const ENTRY_ID="proxy-control";
const API_PATH="/proxy-control/api";

function apiUrl(path){
  try{
    const page=new URL(window.location.href);
    const declared=document.baseURI;
    let base=declared?new URL(declared,page.href):new URL(page.href);
    if(base.origin!==page.origin) base=new URL(page.href);
    base=new URL(base.href);
    if(!base.pathname.endsWith("/")) base.pathname+="/";
    base.search="";base.hash="";
    if(typeof path!=="string"||!path.startsWith("/")||path.startsWith("//")) return path;
    return new URL(path.slice(1),base).toString();
  }catch{return path}
}

function messageOf(error){
  if(!error) return "未知错误";
  if(typeof error==="string") return error;
  return error.message?String(error.message):String(error);
}

async function requestJson(path,init){
  const response=await fetch(apiUrl(path),init);
  const text=await response.text();
  let data=null;
  try{data=text?JSON.parse(text):{}}catch{throw new Error("HTTP "+response.status+"：响应不是 JSON")}
  if(!response.ok||!data||data.ok!==true){
    throw new Error(data&&(data.error||data.message)||("HTTP "+response.status));
  }
  return data;
}

function validateDraft(raw){
  const value=String(raw||"").trim();
  if(!value) return "请填写代理地址，例如 http://127.0.0.1:7877";
  let url;
  try{url=new URL(value)}catch{return "代理地址格式无效，例如应为 http://127.0.0.1:7877"}
  if(url.protocol!=="http:"&&url.protocol!=="https:") return "仅支持 http:// 或 https:// 代理（不支持 SOCKS、PAC）";
  if(!url.hostname) return "代理地址缺少主机名";
  return null;
}

const CSS=`
.dshpc-page{display:flex;flex-direction:column;gap:24px;width:100%;min-width:0;padding:8px 0;box-sizing:border-box;color:var(--dsw-alias-label-primary,inherit)}
.dshpc-title{margin:0 0 -4px;font-size:18px;line-height:28px;font-weight:500}
.dshpc-intro{margin:-14px 0 0;color:var(--dsw-alias-label-secondary,#777);font-size:12px;line-height:18px}
.dshpc-group{display:flex;flex-direction:column;gap:10px;min-width:0}
.dshpc-group-title{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.dshpc-card{min-width:0;padding:0 16px;border:0.5px solid var(--dsw-alias-settings-card-stroke,rgba(127,127,127,.28));border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-alias-settings-card-fill,rgba(127,127,127,.05))}
.dshpc-status-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border-radius:var(--dsw-radius-xl,16px);border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06))}
.dshpc-status-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dshpc-kicker{display:block;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#777);margin-bottom:2px}
.dshpc-headline{font-size:15px;line-height:22px;font-weight:600;overflow-wrap:anywhere}
.dshpc-detail{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#777);overflow-wrap:anywhere}
.dshpc-pill{flex:none;display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:12px;line-height:18px;font-weight:500;white-space:nowrap}
.dshpc-dot{width:6px;height:6px;border-radius:50%;background:currentColor}
.dshpc-pill.ok{color:#15803d;background:rgba(22,163,74,.14)}
.dshpc-pill.warn{color:#b45309;background:rgba(217,119,6,.16)}
.dshpc-pill.err{color:#b91c1c;background:rgba(220,38,38,.14)}
.dshpc-pill.idle{color:var(--dsw-alias-label-secondary,#777);background:rgba(127,127,127,.14)}
.dshpc-option-wrap{padding:14px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2))}
.dshpc-option-wrap:last-child{border-bottom:none}
.dshpc-option{display:flex;align-items:flex-start;gap:11px;cursor:pointer}
.dshpc-radio{margin:3px 0 0;width:16px;height:16px;flex:none;accent-color:#2563eb;cursor:pointer}
.dshpc-opt-body{display:flex;flex-direction:column;gap:3px;min-width:0}
.dshpc-opt-title{display:flex;align-items:center;gap:7px;font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.dshpc-opt-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#777);overflow-wrap:anywhere}
.dshpc-badge{display:inline-block;padding:0 6px;border-radius:5px;font-size:11px;line-height:18px;font-weight:500;color:#15803d;background:rgba(22,163,74,.14)}
.dshpc-disabled{opacity:.55;cursor:not-allowed}
.dshpc-custom{margin:12px 0 2px 27px;padding:14px;border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));display:flex;flex-direction:column;gap:8px}
.dshpc-field-label{font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.dshpc-input{width:100%;box-sizing:border-box;height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.35));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,inherit);font-size:13px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;outline:none}
.dshpc-input:focus{border-color:#2563eb;box-shadow:0 0 0 2px rgba(37,99,235,.2)}
.dshpc-input:disabled{opacity:.55}
.dshpc-hint{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#777);overflow-wrap:anywhere}
.dshpc-actions{display:flex;align-items:center;gap:10px;margin-top:4px;flex-wrap:wrap}
.dshpc-btn{flex:none;height:32px;padding:0 13px;border-radius:var(--dsw-radius-md,8px);border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.35));background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary,inherit);font-size:13px;font-weight:500;cursor:pointer;font-family:inherit}
.dshpc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dshpc-btn:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
.dshpc-btn.primary{color:#fff;background:#2563eb;border-color:#2563eb}
.dshpc-btn.primary:hover:not(:disabled){background:#1d4ed8}
.dshpc-btn:disabled{opacity:.5;cursor:not-allowed}
.dshpc-saved{font-size:12px;color:#15803d}
.dshpc-error{margin-top:8px;padding:8px 10px;border-radius:8px;font-size:12px;line-height:18px;color:#b91c1c;background:rgba(220,38,38,.1);overflow-wrap:anywhere}
.dshpc-inline-warning{margin-top:6px;padding:8px 10px;border-radius:8px;font-size:12px;line-height:18px;color:#b45309;background:rgba(217,119,6,.12);overflow-wrap:anywhere}
.dshpc-toggle-row{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:14px 0;cursor:pointer}
.dshpc-toggle-text{display:flex;flex-direction:column;gap:3px;min-width:0}
.dshpc-switch{appearance:none;-webkit-appearance:none;flex:none;position:relative;width:40px;height:24px;margin:0;border-radius:12px;background:rgba(127,127,127,.45);cursor:pointer;transition:background .15s ease;outline:none}
.dshpc-switch::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease}
.dshpc-switch:checked{background:#2563eb}
.dshpc-switch:checked::after{transform:translateX(16px)}
.dshpc-switch:focus-visible{box-shadow:0 0 0 2px rgba(37,99,235,.35)}
.dshpc-switch:disabled{opacity:.5;cursor:not-allowed}
.dshpc-test-row{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:14px 0}
.dshpc-test-text{display:flex;flex-direction:column;gap:3px;min-width:0}
.dshpc-results{padding:11px 0 13px;border-top:0.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));display:flex;flex-direction:column;gap:7px}
.dshpc-results-meta{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#777);overflow-wrap:anywhere}
.dshpc-result{display:flex;align-items:baseline;justify-content:space-between;gap:14px;font-size:12px;line-height:18px}
.dshpc-result-name{font-weight:500;white-space:nowrap}
.dshpc-result-state{text-align:right;overflow-wrap:anywhere}
.dshpc-result-state.good{color:#15803d}
.dshpc-result-state.bad{color:#b91c1c}
.dshpc-footnote{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#777);margin-top:-10px}
@media (max-width:640px){.dshpc-custom{margin-left:0}.dshpc-test-row,.dshpc-status-head{align-items:stretch;flex-direction:column}.dshpc-pill{align-self:flex-start}.dshpc-result{flex-direction:column;gap:2px}.dshpc-result-state{text-align:left}}
`;

function formatTime(iso){
  try{return new Date(iso).toLocaleTimeString("zh-CN",{hour12:false})}catch{return String(iso||"")}
}

function createPanel(form){
  return function ProxyPanel(){
    const subscribe=React.useCallback(cb=>form.subscribe(cb),[form]);
    const getSnapshot=React.useCallback(()=>form.getSnapshot(),[form]);
    const snapshot=React.useSyncExternalStore(subscribe,getSnapshot,getSnapshot);
    const ready=snapshot.status==="ready"&&snapshot.value!==undefined;
    const value=ready?snapshot.value:{};
    const writable=ready&&snapshot.writable!==false;
    const mode=ready&&(value.mode==="env"||value.mode==="custom"||value.mode==="direct")?value.mode:"direct";
    const autoFallback=value.autoFallback!==false;

    const [urlDraft,setUrlDraft]=React.useState("");
    const [noProxyDraft,setNoProxyDraft]=React.useState("");
    const [loadedRevision,setLoadedRevision]=React.useState(null);
    const [status,setStatus]=React.useState(null);
    const [statusError,setStatusError]=React.useState(null);
    const [actionError,setActionError]=React.useState(null);
    const [savingMode,setSavingMode]=React.useState(null);
    const [savingCustom,setSavingCustom]=React.useState(false);
    const [savingFallback,setSavingFallback]=React.useState(false);
    const [savedNote,setSavedNote]=React.useState(false);
    const [testing,setTesting]=React.useState(false);
    const [testError,setTestError]=React.useState(null);
    const aliveRef=React.useRef(true);

    React.useEffect(()=>{
      aliveRef.current=true;
      return ()=>{aliveRef.current=false};
    },[]);

    React.useEffect(()=>{
      if(!ready) return;
      if(loadedRevision===snapshot.revision) return;
      setLoadedRevision(snapshot.revision);
      setUrlDraft(typeof value.proxyUrl==="string"?value.proxyUrl:"");
      setNoProxyDraft(typeof value.noProxy==="string"?value.noProxy:"");
    },[ready,snapshot.revision,loadedRevision,value.proxyUrl,value.noProxy]);

    const applyStatusResponse=React.useCallback(data=>{
      if(!aliveRef.current) return;
      if(data&&data.status) setStatus(data.status);
      setStatusError(null);
    },[]);

    const refreshStatus=React.useCallback(async()=>{
      try{
        const data=await requestJson(API_PATH,{method:"GET"});
        applyStatusResponse(data);
      }catch(error){
        if(aliveRef.current) setStatusError(messageOf(error));
      }
    },[applyStatusResponse]);

    React.useEffect(()=>{
      let stopped=false;
      const tick=async()=>{
        try{
          const data=await requestJson(API_PATH,{method:"GET"});
          if(stopped) return;
          if(data&&data.status) setStatus(data.status);
          setStatusError(null);
        }catch(error){
          if(!stopped) setStatusError(messageOf(error));
        }
      };
      void tick();
      const id=setInterval(()=>{void tick()},900);
      return ()=>{stopped=true;clearInterval(id)};
    },[]);

    const chooseMode=React.useCallback(async next=>{
      if(!writable||savingMode!==null||savingCustom) return;
      setActionError(null);
      setSavedNote(false);
      setSavingMode(next);
      try{
        const ok=await form.set("mode",next);
        if(!ok) setActionError("保存失败：配置可能已被其他窗口修改，请稍后重试。");
      }catch(error){
        setActionError("保存失败："+messageOf(error));
      }finally{
        if(aliveRef.current) setSavingMode(null);
        setTimeout(()=>{void refreshStatus()},450);
        setTimeout(()=>{void refreshStatus()},1400);
      }
    },[writable,savingMode,savingCustom,form,refreshStatus]);

    const saveCustom=React.useCallback(async()=>{
      if(!writable||savingCustom||savingMode!==null) return;
      const invalid=validateDraft(urlDraft);
      if(invalid){setActionError(invalid);setSavedNote(false);return}
      setActionError(null);
      setSavedNote(false);
      setSavingCustom(true);
      try{
        const url=urlDraft.trim();
        const bypass=noProxyDraft.trim();
        const ok=await form.mutate([
          {op:"set",path:["mode"],value:"custom"},
          {op:"set",path:["proxyUrl"],value:url},
          {op:"set",path:["noProxy"],value:bypass},
        ]);
        if(!ok){setActionError("保存失败：配置可能已被其他窗口修改，请稍后重试。");return}
        setUrlDraft(url);setNoProxyDraft(bypass);
        if(aliveRef.current) setSavedNote(true);
        setTimeout(()=>{if(aliveRef.current)setSavedNote(false)},2600);
        setTimeout(()=>{void refreshStatus()},450);
        setTimeout(()=>{void refreshStatus()},1400);
      }catch(error){
        if(aliveRef.current) setActionError("保存失败："+messageOf(error));
      }finally{
        if(aliveRef.current) setSavingCustom(false);
      }
    },[writable,savingCustom,savingMode,urlDraft,noProxyDraft,form,refreshStatus]);

    const toggleFallback=React.useCallback(async event=>{
      const next=Boolean(event.target.checked);
      if(!writable||savingFallback) return;
      setActionError(null);
      setSavingFallback(true);
      try{
        const ok=await form.set("autoFallback",next);
        if(!ok) setActionError("保存失败：配置可能已被其他窗口修改，请稍后重试。");
      }catch(error){
        setActionError("保存失败："+messageOf(error));
      }finally{
        if(aliveRef.current) setSavingFallback(false);
        setTimeout(()=>{void refreshStatus()},450);
        setTimeout(()=>{void refreshStatus()},1400);
      }
    },[writable,savingFallback,form,refreshStatus]);

    const runTest=React.useCallback(async()=>{
      if(testing) return;
      setTestError(null);
      setTesting(true);
      try{
        const data=await requestJson(API_PATH,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"test"})});
        if(aliveRef.current){
          if(data&&data.status) setStatus(data.status);
          setStatusError(null);
        }
      }catch(error){
        if(aliveRef.current) setTestError(messageOf(error));
      }finally{
        if(aliveRef.current) setTesting(false);
      }
    },[testing]);

    let pillKind="idle";
    let pillText="读取中…";
    let headline="正在读取代理状态…";
    let detail="";
    if(status){
      if(status.error){
        pillKind="err";pillText="配置需修正";
        headline=status.fallback?"已保护性回退直连":"代理策略异常";
        detail=status.error;
      }else if(status.fallback){
        pillKind="warn";pillText="已自动回退直连";
        headline="直连（自动回退）";
        detail="检测到代理端口不可达，已暂停使用代理，恢复后会自动切回。";
      }else if(status.activeRoute&&status.activeRoute.proxied){
        pillKind="ok";pillText="代理生效中";
        headline="经代理 "+status.activeRoute.proxy;
        detail=status.requestedMode==="custom"?"自定义代理已生效。":"跟随启动环境代理已生效。";
      }else{
        pillKind="ok";pillText="直连生效中";
        headline="直连";
        if(status.requestedMode==="env") detail="启动环境中没有可用的代理，当前直接连接。";
        else detail="DSH 直接连接模型与网络服务，不依赖 Clash。";
      }
    }else if(statusError){
      pillKind="err";pillText="状态不可用";
      headline="无法读取代理状态";
      detail="Host 插件的 /proxy-control/api 未能响应。";
    }

    const checkSeconds=Math.max(1,Math.round(((status&&status.checkIntervalMs)||3000)/1000));
    const launchText=status?(status.launchProxy?"检测到启动环境代理："+status.launchProxy:"启动环境未设置代理"):"正在读取启动环境…";
    const lastTest=status&&status.lastTest?status.lastTest:null;
    const busyMode=savingMode!==null||savingCustom||!writable;
    const controlsDisabled=!writable||savingMode!==null||savingCustom;

    function option(id,title,desc,badge){
      const checked=mode===id;
      return h("div",{key:id,className:"dshpc-option-wrap"},
        h("label",{className:"dshpc-option"+(controlsDisabled?" dshpc-disabled":"")},
          h("input",{type:"radio",className:"dshpc-radio",name:"dshpc-proxy-mode",value:id,checked,disabled:controlsDisabled,onChange:()=>{if(!checked)void chooseMode(id)}}),
          h("span",{className:"dshpc-opt-body"},
            h("span",{className:"dshpc-opt-title"},title,badge?h("span",{className:"dshpc-badge"},badge):null),
            h("span",{className:"dshpc-opt-desc"},desc)
          )
        )
      );
    }

    const customFields=mode==="custom"?h("div",{key:"custom",className:"dshpc-option-wrap"},
      h("div",{className:"dshpc-custom"},
        h("label",{className:"dshpc-field-label",htmlFor:"dshpc-proxy-url"},"代理地址"),
        h("input",{id:"dshpc-proxy-url",type:"text",className:"dshpc-input",value:urlDraft,disabled:!writable||savingCustom,spellCheck:false,autoComplete:"off",placeholder:"http://127.0.0.1:7877",onChange:event=>{setUrlDraft(event.target.value);setActionError(null)},onKeyDown:event=>{if(event.key==="Enter"){event.preventDefault();void saveCustom()}}}),
        h("div",{className:"dshpc-hint"},"仅支持 http:// 或 https://（Clash 混合端口通常为 http://127.0.0.1:7877）。不支持 SOCKS/PAC；若含账号密码，会随配置明文保存在本机 profile 中。"),
        h("label",{className:"dshpc-field-label",htmlFor:"dshpc-no-proxy"},"绕过地址（可选）"),
        h("input",{id:"dshpc-no-proxy",type:"text",className:"dshpc-input",value:noProxyDraft,disabled:!writable||savingCustom,spellCheck:false,autoComplete:"off",placeholder:"例如 .internal.example.com, api.example.com:8443",onChange:event=>{setNoProxyDraft(event.target.value);setActionError(null)},onKeyDown:event=>{if(event.key==="Enter"){event.preventDefault();void saveCustom()}}}),
        h("div",{className:"dshpc-hint"},"逗号或空格分隔；localhost、127.0.0.1、::1 始终直连。"),
        h("div",{className:"dshpc-actions"},
          h("button",{type:"button",className:"dshpc-btn primary",disabled:!writable||savingCustom||savingMode!==null,onClick:()=>{void saveCustom()}},savingCustom?"保存中…":"保存并应用"),
          savedNote?h("span",{className:"dshpc-saved"},"已保存并应用"):null
        )
      )
    ):null;

    const testResults=lastTest?h("div",{key:"results",className:"dshpc-results"},
      h("div",{className:"dshpc-results-meta"},"上次检测 "+formatTime(lastTest.at)+" · "+(lastTest.route&&lastTest.route.proxied?"经代理 "+lastTest.route.proxy:"直连")+" · 用时 "+lastTest.durationMs+" ms"),
      (lastTest.results||[]).map(result=>h("div",{key:result.id,className:"dshpc-result"},
        h("span",{className:"dshpc-result-name"},result.label),
        h("span",{className:"dshpc-result-state "+(result.reachable?"good":"bad")},result.reachable?"可达 · HTTP "+result.httpStatus+" · "+result.durationMs+" ms":"不可达 · "+(result.error||"连接失败"))
      ))
    ):null;

    return h("div",{className:"dshpc-page"},
      h("style",{key:"style"},CSS),
      h("h2",{key:"title",className:"dshpc-title"},"网络代理"),
      h("p",{key:"intro",className:"dshpc-intro"},"控制 DeepSeek Harness 出站请求走直连、启动环境代理或自定义代理。修改立即生效，并保存在本机 DSH profile 中。"),
      h("div",{key:"status",className:"dshpc-status-card",role:"status","aria-live":"polite"},
        h("div",{className:"dshpc-status-head"},
          h("div",null,
            h("span",{className:"dshpc-kicker"},"当前生效"),
            h("div",{className:"dshpc-headline"},headline)
          ),
          h("span",{className:"dshpc-pill "+pillKind},h("span",{className:"dshpc-dot"}),pillText)
        ),
        detail?h("div",{className:"dshpc-detail"},detail):null,
        actionError?h("div",{className:"dshpc-error",role:"alert"},actionError):null,
        statusError?h("div",{className:"dshpc-inline-warning",role:"alert"},"状态接口暂不可用："+statusError+"（若刚更新客户端，请重启 DSH 让插件重新加载）"):null
      ),
      h("section",{key:"mode",className:"dshpc-group"},
        h("h3",{className:"dshpc-group-title"},"代理模式"),
        h("div",{className:"dshpc-card"},
          option("direct","直连","不使用任何代理，DSH 的模型与网络请求直接出站。推荐：Clash 断开也不会影响对话。","推荐"),
          option("env","跟随启动环境","沿用启动 DSH 时的 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY。"+launchText+"。"),
          option("custom","自定义 HTTP 代理","为 DSH 单独指定代理地址，不跟随系统环境变量，例如 Clash 的混合端口 127.0.0.1:7877。"),
          customFields
        )
      ),
      h("section",{key:"fallback",className:"dshpc-group"},
        h("h3",{className:"dshpc-group-title"},"断线保护"),
        h("div",{className:"dshpc-card"},
          h("label",{className:"dshpc-toggle-row"+(writable?"":" dshpc-disabled")},
            h("span",{className:"dshpc-toggle-text"},
              h("span",{className:"dshpc-opt-title"},"代理不可达时自动回退直连"),
              h("span",{className:"dshpc-opt-desc"},"每 "+checkSeconds+" 秒探测一次所选代理的 TCP 端口。Clash 断开后自动改走直连，恢复后再切回代理。对「直连」模式无影响。")
            ),
            h("input",{type:"checkbox",className:"dshpc-switch",checked:autoFallback,disabled:!writable||savingFallback,onChange:event=>{void toggleFallback(event)}})
          )
        )
      ),
      h("section",{key:"test",className:"dshpc-group"},
        h("h3",{className:"dshpc-group-title"},"连通性检测"),
        h("div",{className:"dshpc-card"},
          h("div",{className:"dshpc-test-row"},
            h("div",{className:"dshpc-test-text"},
              h("div",{className:"dshpc-opt-title"},"测试当前路由"),
              h("div",{className:"dshpc-opt-desc"},"向 DeepSeek API 与阿里云百炼端点发送受限 HEAD 请求。收到任意 HTTP 响应（包括 401/404）即表示线路可达。")
            ),
            h("button",{type:"button",className:"dshpc-btn",disabled:testing,onClick:()=>{void runTest()}},testing?"检测中…":"测试当前路由")
          ),
          testError?h("div",{className:"dshpc-error",role:"alert"},"检测请求失败："+testError):null,
          testResults
        )
      ),
      h("div",{key:"foot",className:"dshpc-footnote"},"切换立即作用于 DSH 进程内的模型与网络请求；已建立的长连接在下一次请求时使用新线路。")
    );
  };
}

function apply(ctx){
  const form=ctx.configForms.get(ENTRY_ID);
  const Panel=createPanel(form);
  ctx.effect(()=>ctx.configForms.whileServed([ENTRY_ID],()=>ctx.slots.inject("settings.section",()=>ctx.slots.register({
    name:"settings.section",
    id:"network-proxy",
    order:5,
    label:()=>"网络代理"
  },Panel))),"proxy-control: network proxy settings page");
}

exports.apply=apply;
exports.inject=["slots","configForms"];
return module.exports;
}});

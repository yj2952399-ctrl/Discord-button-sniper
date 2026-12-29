export const PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Button Sniper</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.5 system-ui,sans-serif; background:#0d1117; color:#e6edf3; }
  header { padding:14px 18px; border-bottom:1px solid #21262d; display:flex; align-items:center; gap:12px; }
  header h1 { font-size:15px; margin:0; font-weight:600; }
  .dot { width:9px; height:9px; border-radius:50%; background:#484f58; }
  .dot.on { background:#3fb950; box-shadow:0 0 8px #3fb950; }
  main { padding:18px; display:grid; gap:18px; max-width:980px; }
  section { background:#161b22; border:1px solid #21262d; border-radius:10px; padding:14px; }
  section > h2 { font-size:13px; margin:0 0 12px; text-transform:uppercase; letter-spacing:.06em; color:#8b949e; }
  label { display:block; font-size:12px; color:#8b949e; margin-bottom:4px; }
  input, select, textarea { width:100%; padding:7px 9px; background:#0d1117; border:1px solid #30363d; border-radius:6px; color:#e6edf3; font:inherit; }
  input:focus, select:focus { outline:none; border-color:#388bfd; }
  .grid { display:grid; gap:10px; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); }
  button { padding:7px 14px; border-radius:6px; border:1px solid #30363d; background:#21262d; color:#e6edf3; font:inherit; cursor:pointer; }
  button:hover { background:#30363d; }
  button.primary { background:#238636; border-color:#2ea043; }
  button.primary:hover { background:#2ea043; }
  button.danger { background:#b62324; border-color:#da3633; }
  .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .item { border:1px solid #21262d; border-radius:8px; padding:10px; margin-bottom:8px; background:#0d1117; }
  .item .head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
  .item .head b { font-size:12px; color:#8b949e; }
  #logs { font-family:ui-monospace,monospace; font-size:12px; max-height:320px; overflow:auto; }
  .log { padding:3px 0; border-bottom:1px solid #161b22; display:flex; gap:8px; }
  .log .time { color:#484f58; flex:none; }
  .log.press { color:#3fb950; }
  .log.error { color:#f85149; }
  .log.warn { color:#d29922; }
  .muted { color:#8b949e; font-size:12px; }
  .center { display:grid; place-items:center; min-height:70vh; }
  .card { width:300px; }
  .hidden { display:none !important; }
</style>
</head>
<body>
<div id="login" class="center">
  <section class="card">
    <h2>ログイン</h2>
    <label>管理パスワード</label>
    <input id="pw" type="password" autocomplete="current-password">
    <div class="row" style="margin-top:10px"><button class="primary" id="loginBtn">入る</button></div>
    <p class="muted" id="loginMsg"></p>
  </section>
</div>

<div id="app" class="hidden">
<header>
  <span class="dot" id="dot"></span>
  <h1>Button Sniper</h1>
  <span class="muted" id="connInfo"></span>
  <span style="flex:1"></span>
  <button class="primary" id="startBtn">起動</button>
  <button class="danger" id="stopBtn">停止</button>
</header>
<main>
  <section>
    <h2>アカウント</h2>
    <div id="accounts"></div>
    <button id="addAccount">+ アカウント追加</button>
  </section>

  <section>
    <h2>ターゲット</h2>
    <div id="targets"></div>
    <button id="addTarget">+ ターゲット追加</button>
  </section>

  <section>
    <h2>オプション</h2>
    <div class="grid">
      <div><label>押下モード</label>
        <select id="mode">
          <option value="callback">callback (type 3)</option>
          <option value="deferred">deferred (type 6 / 最速)</option>
        </select>
      </div>
      <div><label>遅延 (ms)</label><input id="delayMs" type="number" min="0" step="10"></div>
      <div><label>リトライ回数</label><input id="retries" type="number" min="0" max="10"></div>
      <div><label>リトライ間隔 (ms)</label><input id="retryDelayMs" type="number" min="0" step="10"></div>
      <div><label>重複抑止 (ms)</label><input id="dedupeMs" type="number" min="0" step="500"></div>
      <div><label>全ボタン押下</label><select id="pressAll"><option value="false">先頭のみ</option><option value="true">全て</option></select></div>
      <div><label>他人の押下も検知</label><select id="useInteractionEvents"><option value="true">有効</option><option value="false">無効</option></select></div>
    </div>
  </section>

  <section>
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">ログ</h2><button id="clearLogs">クリア</button></div>
    <div id="logs"></div>
  </section>
</main>
</div>

<script>
var state = { config: null, running: false };
var $ = function (id) { return document.getElementById(id); };

function api(path, method, body) {
  return fetch(path, {
    method: method || "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    if (r.status === 401) { showLogin(); throw new Error("unauthorized"); }
    return r.json();
  });
}

function showLogin() {
  $("app").classList.add("hidden");
  $("login").classList.remove("hidden");
}

$("loginBtn").onclick = function () {
  api("/api/login", "POST", { password: $("pw").value }).then(function () {
    $("login").classList.add("hidden");
    $("app").classList.remove("hidden");
    boot();
  }).catch(function () { $("loginMsg").textContent = "パスワードが違います"; });
};

function field(label, value, oninput, type) {
  var wrap = document.createElement("div");
  var l = document.createElement("label");
  l.textContent = label;
  var i = document.createElement("input");
  i.type = type || "text";
  i.value = value || "";
  i.oninput = function () { oninput(i.value); };
  wrap.appendChild(l); wrap.appendChild(i);
  return wrap;
}

function renderAccounts() {
  var box = $("accounts");
  box.innerHTML = "";
  state.config.accounts.forEach(function (acc, idx) {
    var item = document.createElement("div");
    item.className = "item";
    var head = document.createElement("div");
    head.className = "head";
    var b = document.createElement("b");
    b.textContent = "アカウント " + (idx + 1);
    var del = document.createElement("button");
    del.textContent = "削除";
    del.onclick = function () { state.config.accounts.splice(idx, 1); renderAccounts(); };
    head.appendChild(b); head.appendChild(del);
    item.appendChild(head);

    var grid = document.createElement("div");
    grid.className = "grid";
    grid.appendChild(field("ラベル", acc.label, function (v) { acc.label = v; }));
    grid.appendChild(field("トークン (空なら変更なし)", "", function (v) { acc._newToken = v; }, "password"));
    var en = document.createElement("div");
    var el = document.createElement("label"); el.textContent = "有効";
    var sel = document.createElement("select");
    sel.innerHTML = '<option value="true">有効</option><option value="false">無効</option>';
    sel.value = String(acc.enabled);
    sel.onchange = function () { acc.enabled = sel.value === "true"; };
    en.appendChild(el); en.appendChild(sel);
    grid.appendChild(en);
    item.appendChild(grid);
    box.appendChild(item);
  });
}

function renderTargets() {
  var box = $("targets");
  box.innerHTML = "";
  state.config.targets.forEach(function (t, idx) {
    var item = document.createElement("div");
    item.className = "item";
    var head = document.createElement("div");
    head.className = "head";
    var b = document.createElement("b");
    b.textContent = t.name || ("ターゲット " + (idx + 1));
    var del = document.createElement("button");
    del.textContent = "削除";
    del.onclick = function () { state.config.targets.splice(idx, 1); renderTargets(); };
    head.appendChild(b); head.appendChild(del);
    item.appendChild(head);

    var grid = document.createElement("div");
    grid.className = "grid";
    grid.appendChild(field("名前", t.name, function (v) { t.name = v; }));
    grid.appendChild(field("ギルドID", t.guildId, function (v) { t.guildId = v; }));
    grid.appendChild(field("チャンネルID", t.channelId, function (v) { t.channelId = v; }));
    grid.appendChild(field("メッセージID", t.messageId, function (v) { t.messageId = v; }));
    grid.appendChild(field("custom_id 部分一致", t.customId, function (v) { t.customId = v; }));
    grid.appendChild(field("ラベル完全一致", t.labelMatch, function (v) { t.labelMatch = v; }));
    grid.appendChild(field("ラベル正規表現", t.regex, function (v) { t.regex = v; }));
    var en = document.createElement("div");
    var el = document.createElement("label"); el.textContent = "有効";
    var sel = document.createElement("select");
    sel.innerHTML = '<option value="true">有効</option><option value="false">無効</option>';
    sel.value = String(t.enabled);
    sel.onchange = function () { t.enabled = sel.value === "true"; };
    en.appendChild(el); en.appendChild(sel);
    grid.appendChild(en);
    item.appendChild(grid);
    box.appendChild(item);
  });
}

function uid() { return Math.random().toString(36).slice(2, 10); }

$("addAccount").onclick = function () {
  state.config.accounts.push({ id: uid(), label: "", tokenEnc: "", enabled: true });
  renderAccounts();
};
$("addTarget").onclick = function () {
  state.config.targets.push({ id: uid(), name: "", guildId: "", channelId: "", messageId: "", customId: "", labelMatch: "", regex: "", enabled: true });
  renderTargets();
};

function bindOptions() {
  var o = state.config.options;
  $("mode").value = o.mode;
  $("delayMs").value = o.delayMs;
  $("retries").value = o.retries;
  $("retryDelayMs").value = o.retryDelayMs;
  $("dedupeMs").value = o.dedupeMs;
  $("pressAll").value = String(o.pressAll);
  $("useInteractionEvents").value = String(o.useInteractionEvents);
}

function readOptions() {
  var o = state.config.options;
  o.mode = $("mode").value;
  o.delayMs = Number($("delayMs").value) || 0;
  o.retries = Number($("retries").value) || 0;
  o.retryDelayMs = Number($("retryDelayMs").value) || 0;
  o.dedupeMs = Number($("dedupeMs").value) || 0;
  o.pressAll = $("pressAll").value === "true";
  o.useInteractionEvents = $("useInteractionEvents").value === "true";
}

function save() {
  readOptions();
  var payload = JSON.parse(JSON.stringify(state.config));
  payload.accounts.forEach(function (a) { if (!a._newToken) a._newToken = undefined; });
  return api("/api/config", "PUT", payload).then(function () {
    return api("/api/config");
  }).then(function (cfg) {
    state.config = cfg;
    renderAccounts(); renderTargets(); bindOptions();
  });
}

$("startBtn").onclick = function () { save().then(function () { api("/api/start", "POST"); }); };
$("stopBtn").onclick = function () { api("/api/stop", "POST"); };
$("clearLogs").onclick = function () { api("/api/clear-logs", "POST").then(pollLogs); };

function pollState() {
  api("/api/state").then(function (s) {
    $("dot").className = "dot" + (s.running ? " on" : "");
    $("connInfo").textContent = s.connections.map(function (c) {
      return c.label + (c.ready ? " ●" : " ○") + (c.latency ? " " + c.latency + "ms" : "");
    }).join(" / ");
  }).catch(function () {});
}

function pollLogs() {
  api("/api/logs").then(function (logs) {
    var box = $("logs");
    box.innerHTML = "";
    logs.forEach(function (l) {
      var d = document.createElement("div");
      d.className = "log " + l.level;
      var t = document.createElement("span");
      t.className = "time";
      t.textContent = new Date(l.t).toLocaleTimeString("ja-JP");
      var m = document.createElement("span");
      m.textContent = (l.account ? "[" + l.account + "] " : "") + (l.target ? "(" + l.target + ") " : "") + l.msg;
      d.appendChild(t); d.appendChild(m);
      box.appendChild(d);
    });
  }).catch(function () {});
}

function boot() {
  api("/api/config").then(function (cfg) {
    state.config = cfg;
    renderAccounts(); renderTargets(); bindOptions();
    pollState(); pollLogs();
    setInterval(pollState, 2000);
    setInterval(pollLogs, 2500);
  }).catch(function () {});
}

api("/api/config").then(function () {
  $("login").classList.add("hidden");
  $("app").classList.remove("hidden");
  boot();
}).catch(function () {});
</script>
</body>
</html>`;

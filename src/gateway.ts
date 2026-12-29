import { defaultConfig, type Config, type Conn as _C, type Env, type LogEntry } from "./types";
import { decrypt } from "./crypto";
import { API, buttonList, matches, snowflake } from "./discord";

const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json&compress=none";
const INTENTS = 1 | 512 | 4096 | 32768;

interface Conn {
  accountId: string;
  label: string;
  token: string;
  ws: WebSocket | null;
  sessionId: string | null;
  seq: number | null;
  hb: ReturnType<typeof setInterval> | null;
  acked: boolean;
  ready: boolean;
  stopped: boolean;
  attempts: number;
  latency: number | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export class Engine {
  private state: DurableObjectState;
  private env: Env;
  private cfg: Config = defaultConfig();
  private conns = new Map<string, Conn>();
  private logs: LogEntry[] = [];
  private running = false;
  private dedupe = new Map<string, number>();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      const saved = await this.state.storage.get<Config>("config");
      if (saved) this.cfg = { ...defaultConfig(), ...saved, options: { ...defaultConfig().options, ...saved.options } };
      this.logs = (await this.state.storage.get<LogEntry[]>("logs")) || [];
    });
  }

  private log(entry: LogEntry) {
    this.logs.unshift(entry);
    if (this.logs.length > 300) this.logs.length = 300;
  }

  private async persistLogs() {
    await this.state.storage.put("logs", this.logs.slice(0, 120));
  }

  private async saveConfig() {
    await this.state.storage.put("config", this.cfg);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    switch (url.pathname) {
      case "/state":
        return Response.json(this.snapshot());
      case "/logs":
        return Response.json(this.logs.slice(0, 150));
      case "/config":
        if (req.method === "PUT") {
          const body = (await req.json()) as Config;
          this.cfg = {
            targets: Array.isArray(body.targets) ? body.targets : [],
            accounts: Array.isArray(body.accounts) ? body.accounts : [],
            options: { ...defaultConfig().options, ...(body.options || {}) }
          };
          await this.saveConfig();
          if (this.running) await this.restart();
          return Response.json({ ok: true });
        }
        return Response.json(this.cfg);
      case "/start":
        await this.start();
        return Response.json({ ok: true, running: this.running });
      case "/stop":
        await this.stop();
        return Response.json({ ok: true, running: this.running });
      case "/clear-logs":
        this.logs = [];
        await this.persistLogs();
        return Response.json({ ok: true });
    }
    return new Response("not found", { status: 404 });
  }

  private snapshot() {
    return {
      running: this.running,
      connections: [...this.conns.values()].map((c) => ({
        accountId: c.accountId,
        label: c.label,
        ready: c.ready,
        attempts: c.attempts,
        latency: c.latency
      }))
    };
  }

  private async start() {
    if (this.running) return;
    this.running = true;
    this.log({ t: Date.now(), level: "info", msg: "エンジン起動" });
    for (const acc of this.cfg.accounts.filter((a) => a.enabled)) {
      let token: string;
      try {
        token = await decrypt(this.env.SECRET, acc.tokenEnc);
      } catch {
        this.log({ t: Date.now(), level: "error", account: acc.label, msg: "トークン復号に失敗" });
        continue;
      }
      this.connect(acc.id, acc.label, token);
    }
    await this.persistLogs();
  }

  private async stop() {
    this.running = false;
    this.log({ t: Date.now(), level: "info", msg: "エンジン停止" });
    for (const conn of this.conns.values()) {
      conn.stopped = true;
      if (conn.timer) clearTimeout(conn.timer);
      this.teardown(conn);
    }
    this.conns.clear();
    await this.persistLogs();
  }

  private async restart() {
    await this.stop();
    await this.start();
  }

  private connect(accountId: string, label: string, token: string) {
    const existing = this.conns.get(accountId);
    if (existing) this.teardown(existing);

    const conn: Conn = {
      accountId,
      label,
      token,
      ws: null,
      sessionId: null,
      seq: null,
      hb: null,
      acked: true,
      ready: false,
      stopped: false,
      attempts: 0,
      latency: null,
      timer: null
    };
    this.conns.set(accountId, conn);
    void this.open(conn);
  }

  private async open(conn: Conn) {
    if (conn.stopped) return;
    try {
      const res = await fetch(GATEWAY_URL, { headers: { Upgrade: "websocket" } });
      const ws = res.webSocket;
      if (!ws) throw new Error("WebSocket upgrade failed");
      ws.accept();
      conn.ws = ws;

      ws.addEventListener("message", (ev) => {
        const raw = typeof ev.data === "string" ? ev.data : "";
        if (!raw) return;
        let p: any;
        try {
          p = JSON.parse(raw);
        } catch {
          return;
        }
        this.onPayload(conn, p);
      });

      ws.addEventListener("close", (ev) => {
        this.cleanupTimers(conn);
        conn.ready = false;
        if (conn.stopped) return;
        this.log({ t: Date.now(), level: "warn", account: conn.label, msg: `切断 code=${(ev as CloseEvent).code}` });
        this.scheduleReconnect(conn);
      });

      ws.addEventListener("error", () => {
        try {
          conn.ws?.close();
        } catch {}
      });
    } catch (e: any) {
      this.log({ t: Date.now(), level: "error", account: conn.label, msg: `接続失敗: ${e?.message || e}` });
      this.scheduleReconnect(conn);
    }
  }

  private scheduleReconnect(conn: Conn) {
    if (conn.stopped) return;
    conn.attempts++;
    const delay = Math.min(30000, 1000 * 2 ** Math.min(conn.attempts, 5));
    if (conn.timer) clearTimeout(conn.timer);
    conn.timer = setTimeout(() => void this.open(conn), delay);
  }

  private cleanupTimers(conn: Conn) {
    if (conn.hb) {
      clearInterval(conn.hb);
      conn.hb = null;
    }
  }

  private teardown(conn: Conn) {
    this.cleanupTimers(conn);
    if (conn.timer) {
      clearTimeout(conn.timer);
      conn.timer = null;
    }
    try {
      conn.ws?.close();
    } catch {}
    conn.ws = null;
  }

  private send(conn: Conn, payload: any) {
    try {
      conn.ws?.send(JSON.stringify(payload));
    } catch {}
  }

  private onPayload(conn: Conn, p: any) {
    if (typeof p.s === "number") conn.seq = p.s;

    switch (p.op) {
      case 10: {
        const interval = p.d?.heartbeat_interval ?? 41250;
        conn.acked = true;
        conn.hb = setInterval(() => {
          if (!conn.acked) {
            this.log({ t: Date.now(), level: "warn", account: conn.label, msg: "Zombie 接続、再接続" });
            try {
              conn.ws?.close();
            } catch {}
            return;
          }
          conn.acked = false;
          this.send(conn, { op: 1, d: conn.seq });
        }, interval);
        this.identify(conn);
        break;
      }
      case 11:
        conn.acked = true;
        break;
      case 1:
        this.send(conn, { op: 1, d: conn.seq });
        break;
      case 7:
        try {
          conn.ws?.close();
        } catch {}
        break;
      case 9:
        conn.sessionId = null;
        conn.seq = null;
        setTimeout(() => this.identify(conn), 1500);
        break;
      case 0:
        this.onDispatch(conn, p);
        break;
    }
  }

  private identify(conn: Conn) {
    if (conn.sessionId && conn.seq !== null) {
      this.send(conn, { op: 6, d: { token: conn.token, session_id: conn.sessionId, seq: conn.seq } });
      return;
    }
    this.send(conn, {
      op: 2,
      d: {
        token: conn.token,
        capabilities: 125,
        properties: { os: "linux", browser: "Venice", device: "venice" },
        compress: false,
        intents: INTENTS
      }
    });
  }

  private onDispatch(conn: Conn, p: any) {
    switch (p.t) {
      case "READY":
        conn.sessionId = p.d?.session_id ?? null;
        conn.ready = true;
        conn.attempts = 0;
        this.log({ t: Date.now(), level: "info", account: conn.label, msg: `ログイン: ${p.d?.user?.username ?? "unknown"}` });
        break;
      case "RESUMED":
        conn.ready = true;
        this.log({ t: Date.now(), level: "info", account: conn.label, msg: "セッション復帰" });
        break;
      case "MESSAGE_CREATE":
        void this.onMessage(conn, p.d);
        break;
      case "INTERACTION_CREATE":
        if (this.cfg.options.useInteractionEvents) void this.onInteraction(conn, p.d);
        break;
    }
  }

  private async onMessage(conn: Conn, msg: any) {
    if (!msg?.id || !Array.isArray(msg.components)) return;
    const buttons = buttonList(msg.components);
    if (!buttons.length) return;

    for (const target of this.cfg.targets) {
      if (!matches(target, msg, buttons[0]) && !buttons.some((b) => matches(target, msg, b))) continue;
      const hits = this.cfg.options.pressAll ? buttons.filter((b) => matches(target, msg, b)) : [buttons.find((b) => matches(target, msg, b))!];
      for (const comp of hits) {
        if (!comp) continue;
        if (!this.claim(`${msg.id}:${comp.custom_id}`)) continue;
        void this.press(conn, msg, comp, target.name, target.id);
      }
      if (!this.cfg.options.pressAll) break;
    }
  }

  private async onInteraction(conn: Conn, it: any) {
    const msg = it?.message;
    if (!msg?.id || !Array.isArray(msg.components)) return;
    if (it.user?.id && it.user.id === conn.accountId) return;
    for (const target of this.cfg.targets) {
      if (!target.enabled) continue;
      if (target.messageId && msg.id !== target.messageId) continue;
      if (target.channelId && it.channel_id !== target.channelId) continue;
      if (target.customId && !String(it.data?.custom_id || "").includes(target.customId)) continue;
      if (!this.claim(`${msg.id}:${it.data?.custom_id}`)) continue;
      void this.press(conn, msg, { type: 2, custom_id: it.data?.custom_id }, target.name + " (interaction)", target.id);
      break;
    }
  }

  private claim(key: string): boolean {
    const now = Date.now();
    const seen = this.dedupe.get(key);
    if (seen && now - seen < this.cfg.options.dedupeMs) return false;
    this.dedupe.set(key, now);
    if (this.dedupe.size > 500) {
      for (const [k, v] of this.dedupe) if (now - v > this.cfg.options.dedupeMs) this.dedupe.delete(k);
    }
    return true;
  }

  private async press(conn: Conn, msg: any, comp: any, targetName: string, targetId: string) {
    const opts = this.cfg.options;
    if (opts.delayMs > 0) await new Promise((r) => setTimeout(r, opts.delayMs));

    const body: any = {
      type: opts.mode === "deferred" ? 6 : 3,
      nonce: snowflake(),
      channel_id: msg.channel_id,
      message_flags: msg.flags ?? 0,
      message_id: msg.id,
      application_id: msg.author?.id,
      session_id: conn.sessionId,
      data: { component_type: comp.type ?? 2, custom_id: comp.custom_id }
    };
    if (msg.guild_id) body.guild_id = msg.guild_id;

    let lastError = "";
    for (let attempt = 0; attempt <= opts.retries; attempt++) {
      const t0 = Date.now();
      try {
        const res = await fetch(`${API}/interactions`, {
          method: "POST",
          headers: { Authorization: conn.token, "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        const latency = Date.now() - t0;
        conn.latency = latency;

        if (res.ok) {
          this.log({
            t: Date.now(),
            level: "press",
            account: conn.label,
            target: targetName,
            latency,
            msg: `押下成功 ${comp.custom_id} (${latency}ms)`
          });
          await this.persistLogs();
          return;
        }

        const text = await res.text();
        lastError = `HTTP ${res.status} ${text.slice(0, 120)}`;

        if (res.status === 429) {
          const retryAfter = Number(res.headers.get("Retry-After") || "1") * 1000;
          await new Promise((r) => setTimeout(r, retryAfter + 40));
          continue;
        }
        if (res.status >= 500) {
          await new Promise((r) => setTimeout(r, opts.retryDelayMs));
          continue;
        }
        break;
      } catch (e: any) {
        lastError = e?.message || String(e);
        await new Promise((r) => setTimeout(r, opts.retryDelayMs));
      }
    }

    this.log({ t: Date.now(), level: "error", account: conn.label, target: targetName, msg: `押下失敗 ${comp.custom_id}: ${lastError}` });
    await this.persistLogs();
  }
}

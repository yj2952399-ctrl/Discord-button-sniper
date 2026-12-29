import { issueSession, readCookie, sessionCookie, verifySession } from "./auth";
import { encrypt } from "./crypto";
import type { Config, Env } from "./types";
import { PAGE } from "./ui";

function engine(env: Env) {
  return env.ENGINE.get(env.ENGINE.idFromName("main"));
}

async function forward(env: Env, req: Request, path: string): Promise<Response> {
  const url = new URL(req.url);
  const target = new URL("https://engine" + path + url.search);
  const body = req.method === "PUT" || req.method === "POST" ? await req.text() : undefined;
  const res = await engine(env).fetch(target.toString(), { method: req.method, body });
  return new Response(res.body, { status: res.status, headers: { "Content-Type": "application/json" } });
}

async function authed(env: Env, req: Request): Promise<boolean> {
  return verifySession(env.SECRET, readCookie(req, "sid"));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/api/login" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { password?: string };
      if (!body.password || body.password !== env.ADMIN_PASSWORD) {
        return Response.json({ ok: false }, { status: 401 });
      }
      const cookie = await issueSession(env.SECRET);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookie(cookie) }
      });
    }

    if (url.pathname.startsWith("/api/")) {
      if (!(await authed(env, req))) return Response.json({ ok: false }, { status: 401 });

      if (url.pathname === "/api/config" && req.method === "PUT") {
        const incoming = (await req.json()) as Config;
        const merged: Config = {
          targets: incoming.targets || [],
          accounts: await Promise.all(
            (incoming.accounts || []).map(async (a: any) => ({
              id: a.id,
              label: a.label || "",
              enabled: !!a.enabled,
              tokenEnc: a._newToken ? await encrypt(env.SECRET, a._newToken) : a.tokenEnc
            }))
          ),
          options: incoming.options
        };
        const res = await engine(env).fetch("https://engine/config", {
          method: "PUT",
          body: JSON.stringify(merged)
        });
        return new Response(res.body, { headers: { "Content-Type": "application/json" } });
      }

      const map: Record<string, string> = {
        "/api/config": "/config",
        "/api/state": "/state",
        "/api/logs": "/logs",
        "/api/start": "/start",
        "/api/stop": "/stop",
        "/api/clear-logs": "/clear-logs"
      };
      const path = map[url.pathname];
      if (!path) return Response.json({ ok: false }, { status: 404 });
      return forward(env, req, path);
    }

    return new Response(PAGE, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
    });
  }
};

export { Engine } from "./gateway";

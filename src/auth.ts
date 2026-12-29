const te = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, te.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function issueSession(secret: string): Promise<string> {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 14;
  return exp + "." + (await hmac(secret, String(exp)));
}

export async function verifySession(secret: string, cookie: string | null): Promise<boolean> {
  if (!cookie) return false;
  const idx = cookie.lastIndexOf(".");
  if (idx < 1) return false;
  const exp = cookie.slice(0, idx);
  const sig = cookie.slice(idx + 1);
  if (Number(exp) < Date.now()) return false;
  const want = await hmac(secret, exp);
  if (want.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export function sessionCookie(value: string): string {
  return `sid=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 14}`;
}

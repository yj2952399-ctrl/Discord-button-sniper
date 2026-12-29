export const API = "https://discord.com/api/v10";

let lastNonce = 0n;
export function snowflake(): string {
  let n = (BigInt(Date.now()) - 1420070400000n) << 22n;
  if (n <= lastNonce) n = lastNonce + 1n;
  lastNonce = n;
  return n.toString();
}

export function buttonList(components: any[] | undefined): any[] {
  const out: any[] = [];
  if (!Array.isArray(components)) return out;
  for (const row of components) {
    if (Array.isArray(row?.components)) out.push(...row.components);
    else if (row?.type === 2) out.push(row);
  }
  return out.filter((c) => c?.type === 2 && typeof c.custom_id === "string");
}

export function matches(target: any, msg: any, comp: any): boolean {
  if (!target.enabled) return false;
  if (target.guildId && msg.guild_id !== target.guildId) return false;
  if (target.channelId && msg.channel_id !== target.channelId) return false;
  if (target.messageId && msg.id !== target.messageId) return false;
  if (target.customId && !comp.custom_id.includes(target.customId)) return false;
  if (target.labelMatch && (comp.label || "").toLowerCase() !== target.labelMatch.toLowerCase()) return false;
  if (target.regex) {
    try {
      if (!new RegExp(target.regex, "i").test(comp.label || comp.custom_id)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

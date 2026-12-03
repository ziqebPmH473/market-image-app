// ============================================================
// /api/access-log（2026-12-03）：アクセスの記録を見る。MIA_ADMINS に名前がある人の合言葉でだけ見られる
//   GET /api/access-log?days=7   ヘッダー X-MIA-Key
// 記録を見たこと自体も記録に残す。
// ============================================================
import { whoIs, writeLog, readLogs, KEEP_DAYS } from "../_shared/keys.js";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export async function onRequestGet(context) {
  const { request, env } = context;
  const who = await whoIs(env, request.headers.get("X-MIA-Key"));
  const admins = String(env.MIA_ADMINS || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (who.open) return json({ ok: false, error: "合言葉（MIA_KEYS）がまだ設定されていません" }, 403);
  if (!who.name || !admins.includes(who.name)) {
    await writeLog(context, { who: who.name, op: "記録を見る", result: "断った", reason: who.name ? "見る権限なし" : "合言葉が違うか、なし" });
    return json({ ok: false, error: who.name ? "この合言葉では記録を見られません（MIA_ADMINS）" : "合言葉が違うか、入っていません" }, 403);
  }
  if (!env.MIA_LOG) return json({ ok: false, error: "記録の置き場所（R2 のバインディング MIA_LOG）がありません" }, 503);
  const days = Math.min(KEEP_DAYS, Math.max(1, parseInt(new URL(request.url).searchParams.get("days") || "7", 10) || 7));
  await writeLog(context, { who: who.name, op: "記録を見る", result: "成功" });
  const logs = await readLogs(env, days);
  return json({ ok: true, days, logs });
}

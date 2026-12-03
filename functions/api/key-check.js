// /api/key-check（2026-12-03）：設定タブで保存した合言葉が、Cloudflare に登録したもの（MIA_KEYS）と一致するかを返す。確かめたことも記録に残す
import { whoIs, writeLog } from "../_shared/keys.js";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export async function onRequestPost(context) {
  const who = await whoIs(context.env, context.request.headers.get("X-MIA-Key"));
  if (who.open) return json({ ok: false, error: "Cloudflare に合言葉（MIA_KEYS）がまだ登録されていません" });
  await writeLog(context, { who: who.name, op: "合言葉の確認", result: who.name ? "一致" : "不一致" });
  return who.name ? json({ ok: true, name: who.name }) : json({ ok: false, error: "Cloudflare に登録した合言葉と一致しません" }, 401);
}

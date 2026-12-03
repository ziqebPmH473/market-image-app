// ============================================================
// 合言葉とアクセスの記録（2026-12-03 すみぽん）
// ・合言葉は人・AI ごとに別（すみぽん・ChatGPT・Muse を共用しない）。漏れたときに誰のものか分かるように、使うたびに記録を残す。
// ・Cloudflare Pages の環境変数（シークレット）
//     MIA_KEYS   … 「名前:合言葉」をカンマか改行で区切って並べる（例：sumipon:xxxx,chatgpt:yyyy,muse:zzzz）。
//                  同じ名前を2つ書けば、入れ替えのあいだ新旧どちらも通る。
//     MIA_ADMINS … アクセスの記録を見られる名前（カンマ区切り。例：sumipon）
//   MIA_KEYS が無いあいだは、今までどおり誰でも使える（記録は「合言葉なし」で残す）。
// ・記録の置き場所：R2 のバインディング MIA_LOG（Pages の設定 → バインディング）。無いと記録は残らない。
//   mia/log/<日本時間の日付>/<時刻>-<乱数>.json に1回1つ。KEEP_DAYS 日より前は、記録を見たときに消す。
// ============================================================

export const KEEP_DAYS = 90;
const LOG_PREFIX = "mia/log/";

export function parseKeys(env) {
  const out = [];
  for (const raw of String((env && env.MIA_KEYS) || "").split(/[,\n]/)) {
    const t = raw.trim();
    if (!t) continue;
    const i = t.indexOf(":");
    if (i <= 0) continue;   // 名前の無い合言葉は使わない（誰のものか分からないため）
    out.push({ name: t.slice(0, i).trim(), key: t.slice(i + 1).trim() });
  }
  return out.filter((k) => k.name && k.key);
}

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))));
}

// 合言葉 → 名前（一致しなければ null）。鍵が1つも登録されていなければ { open: true }
export async function whoIs(env, given) {
  const keys = parseKeys(env);
  if (!keys.length) return { open: true, name: null };
  if (!given) return { open: false, name: null };
  const g = await digest(given);
  let name = null;
  for (const k of keys) {
    const d = await digest(k.key);
    let diff = 0;
    for (let i = 0; i < d.length; i++) diff |= d[i] ^ g[i];   // 比べる時間で中身が分からないように
    if (diff === 0 && name === null) name = k.name;
  }
  return { open: false, name };
}

export function jstNow() {
  const j = new Date(Date.now() + 9 * 3600 * 1000);
  return { date: j.toISOString().slice(0, 10), time: j.toISOString().slice(11, 19) };
}

// 1回分の記録を残す（本文・合言葉そのものは残さない）
export async function writeLog(context, entry) {
  const { request, env } = context;
  const cf = request.cf || {};
  const now = jstNow();
  const rec = Object.assign({
    at: new Date().toISOString(), jst: `${now.date} ${now.time}`,
    ip: request.headers.get("CF-Connecting-IP") || "",
    country: cf.country || "", city: cf.city || "", asn: cf.asOrganization || "",
    ua: (request.headers.get("User-Agent") || "").slice(0, 200),
  }, entry);
  console.log("mia-access", JSON.stringify(rec));
  if (!env || !env.MIA_LOG) return;
  const key = `${LOG_PREFIX}${now.date}/${now.time.replace(/:/g, "")}-${Math.random().toString(36).slice(2, 8)}.json`;
  const p = env.MIA_LOG.put(key, JSON.stringify(rec), { httpMetadata: { contentType: "application/json" } });
  if (context.waitUntil) context.waitUntil(p); else await p;
}

// 直近 days 日の記録（新しい順）。古いものはここで消す
export async function readLogs(env, days) {
  const bucket = env.MIA_LOG;
  const today = jstNow().date;
  const dates = [];
  for (let i = 0; i < days; i++) dates.push(new Date(Date.parse(today + "T00:00:00Z") - i * 86400000).toISOString().slice(0, 10));
  const out = [];
  for (const d of dates) {
    let cursor;
    do {
      const r = await bucket.list({ prefix: `${LOG_PREFIX}${d}/`, cursor });
      const objs = await Promise.all(r.objects.map((o) => bucket.get(o.key).then((x) => (x ? x.json() : null)).catch(() => null)));
      out.push(...objs.filter(Boolean));
      cursor = r.truncated ? r.cursor : undefined;
    } while (cursor && out.length < 2000);
  }
  // 掃除：KEEP_DAYS 日より前の日付のフォルダ
  const limit = new Date(Date.parse(today + "T00:00:00Z") - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  const old = await bucket.list({ prefix: LOG_PREFIX, delimiter: "/" });
  for (const p of old.delimitedPrefixes || []) {
    const d = p.slice(LOG_PREFIX.length, LOG_PREFIX.length + 10);
    if (d < limit) {
      const r = await bucket.list({ prefix: p });
      if (r.objects.length) await bucket.delete(r.objects.map((o) => o.key));
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

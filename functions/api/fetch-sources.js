// ============================================================
// CF Pages Function: /api/fetch-sources
// 野村（指数）・日経（上昇率/下落率）・株探（業種別）をサーバー側で取得し、
// Market Image Generator が必要とする構造化データにパースして返す。
// ・CORS回避のためサーバー側で fetch する（AIは使わない：取得＋パースのみ）
// ・stock-slide-generator の同名 Function から必要ソースのみ抽出・調整
// ============================================================

const SOURCES = [
  { key: "nomura_index",        label: "野村：指数",       url: "https://quote.nomura.co.jp/nomura/cgi-bin/quote.cgi?template=nomura_tp_index_01" },
  { key: "nikkei_rise",         label: "日経：上昇率",     url: "https://www.nikkei.com/marketdata/ranking-jp/price-rise/?market=G_TP" },
  { key: "nikkei_drop",         label: "日経：下落率",     url: "https://www.nikkei.com/marketdata/ranking-jp/price-drop/?market=G_TP" },
  { key: "kabutan_sector_desc", label: "株探：業種別(高)", url: "https://s.kabutan.jp/warnings/sector_stocks_ranking/" },
  { key: "kabutan_sector_asc",  label: "株探：業種別(低)", url: "https://s.kabutan.jp/warnings/sector_stocks_ranking/?direction=asc&order=prev_price_ratio" },
];

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

function cellText(c) {
  return c.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

// --- 野村：指数（日経平均・TOPIX 等）---
function parseNomuraIndex(html) {
  const rows = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(cellText).filter(Boolean);
    if (cells.length < 3) continue;
    const [name, val, chg] = cells;
    if (!/円|ポイント/.test(val) || !/%/.test(chg)) continue;   // 指数行のみ
    const value = val.replace(/円|ポイント/g, "").trim();
    const cm = chg.match(/([+\-][\d.,]+)\s*\(([+\-][\d.]+)\s*%\)/);
    // 行内に時刻（例 "15:30" "11/18 15:30"）のセルがあれば拾う
    const time = cells.slice(3).find((c) => /^(\d{1,2}\/\d{1,2}\s*)?\d{1,2}:\d{2}$/.test(c)) || "";
    rows.push({ name, value, change: cm ? cm[1] : "", pct: cm ? cm[2] + "%" : "", time });
  }
  return rows;
}

// --- 株探：業種別（業種名＋変動率＋PER）---
function parseKabutanSector(html) {
  const rows = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const nameM = tr.match(/<p[^>]*font-bold[^>]*>([^<]+)<\/p>/);
    if (!nameM) continue;
    const tds = (tr.match(/<td[\s\S]*?<\/td>/g) || []).map(cellText);
    if (tds.length < 4) continue;
    const nums = (tds[2] || "").match(/[+\-][\d.]+/g) || [];
    const rate = nums.length ? nums[nums.length - 1] + "%" : "";
    const per = (tds[3] || "").replace(/[^\d.]/g, "");
    rows.push({ name: nameM[1].trim(), rate, per: per ? per + "倍" : "" });
  }
  return rows;
}

// --- 日経：__NEXT_DATA__ のランキング ---
function parseNikkei(html) {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]); } catch { return null; }
  const list = data && data.props && data.props.pageProps && data.props.pageProps.data && data.props.pageProps.data.data_lists;
  if (!Array.isArray(list)) return null;
  return list.map((r) => ({
    rank: r.RANK ?? "", code: r.BICD ?? "", name: r.SOBA_NAME ?? "", industry: r.NGYO_NAME ?? "",
    rate: r.AYRP ?? "", price: r.DPP ?? "", change: r.AYWP ?? "", value: r.DJ ?? "",
  }));
}

// --- ページ上の「何時時点のデータか」の表記を拾う（見つからなければ ""）---
function pad2(n) { return String(n).padStart(2, "0"); }
function extractAsOf(html, src, rows) {
  // 1) 「15:00現在」「2026/11/18 15:00 時点」「15時00分更新」等の表記
  const text = cellText(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " "));
  const re = /(?:(\d{4})[\/年.\-](\d{1,2})[\/月.\-](\d{1,2})日?\s*(?:\([^)]*\)\s*)?)?(\d{1,2})[:：時](\d{2})分?\s*(?:時点|現在|更新)/;
  const m = text.match(re);
  if (m) return (m[1] ? `${m[1]}/${pad2(m[2])}/${pad2(m[3])} ` : "") + `${pad2(m[4])}:${m[5]}`;
  // 2) 野村：指数行の時刻セル（日経平均を優先）
  if (src.key === "nomura_index" && rows) {
    const r = rows.find((x) => x.name === "日経平均" && x.time) || rows.find((x) => x.time);
    if (r) return r.time;
  }
  // 3) 日経：__NEXT_DATA__ 内の日時らしき値（"2026-11-18T15:00" / "2026/11/18 15:00"）
  if (src.key.startsWith("nikkei_")) {
    const nd = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (nd) {
      const t = nd[1].match(/"[A-Za-z_]*(?:TIME|Time|time|DATE|Date|date|UPD|upd)[A-Za-z_]*"\s*:\s*"(\d{4})[\/\-](\d{2})[\/\-](\d{2})[T ](\d{2}):(\d{2})/);
      if (t) return `${t[1]}/${t[2]}/${t[3]} ${t[4]}:${t[5]}`;
    }
  }
  return "";
}

async function fetchOne(src) {
  const out = { key: src.key, label: src.label, url: src.url };
  try {
    const res = await fetch(src.url, {
      headers: { "User-Agent": UA, "Accept": "text/html,*/*;q=0.8", "Accept-Language": "ja,en;q=0.9" },
      redirect: "follow", cf: { cacheTtl: 0 },
    });
    out.status = res.status;
    const html = await res.text();
    out.bytes = html.length;
    const httpOk = res.status >= 200 && res.status < 300;
    // 構造化パース
    if (src.key === "nomura_index") { out.kind = "index"; out.rows = parseNomuraIndex(html); }
    else if (src.key.startsWith("kabutan_sector")) { out.kind = "sector"; out.rows = parseKabutanSector(html); }
    else if (src.key.startsWith("nikkei_")) { out.kind = "ranking"; out.rows = parseNikkei(html) || []; }
    out.asOf = extractAsOf(html, src, out.rows);
    const rc = out.rows ? out.rows.length : 0;
    if (rc) out.rowCount = rc;
    // ページは200でも中身が取れていなければエラー扱いにする
    let dataOk = true, reason = "";
    if (!httpOk) { dataOk = false; reason = `HTTP ${res.status}`; }
    else if (src.key === "nomura_index") {
      const names = (out.rows || []).map((r) => r.name);
      if (!(names.includes("日経平均") && names.includes("TOPIX"))) { dataOk = false; reason = "指数（日経平均/TOPIX）が取得できていません"; }
    } else if (src.key.startsWith("kabutan_sector")) {
      if (rc < 5) { dataOk = false; reason = `業種データが不足（${rc}件）`; }
    } else if (src.key.startsWith("nikkei_")) {
      if (rc < 5) { dataOk = false; reason = `ランキングデータが不足（${rc}件）`; }
    }
    out.ok = dataOk;
    if (!dataOk) out.reason = reason;
  } catch (e) {
    out.ok = false;
    out.error = String(e && e.message ? e.message : e);
  }
  return out;
}

// ---------- 合言葉（2026-12-03 すみぽん「ツール側に ID を入れて、Cloudflare に登録したものと一致しなければ使えない」）----------
// ・Cloudflare Pages の環境変数 MIA_KEYS（シークレット。カンマ区切りで複数可＝入れ替え用）に登録した合言葉と、
//   画面が送るヘッダー X-MIA-Key が一致したときだけデータを取る。
// ・MIA_KEYS が無いあいだは今までどおり誰でも使える（設定してから効く）。
async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))));
}
async function keyOk(env, given) {
  const keys = String((env && env.MIA_KEYS) || "").split(",").map((k) => k.trim()).filter(Boolean);
  if (!keys.length) return true;
  if (!given) return false;
  const g = await digest(given);
  let ok = false;
  for (const k of keys) {
    const d = await digest(k);
    let diff = 0;
    for (let i = 0; i < d.length; i++) diff |= d[i] ^ g[i];   // 長さは同じ（ハッシュ）。比べる時間で中身が分からないように
    if (diff === 0) ok = true;
  }
  return ok;
}

export async function onRequest(context) {
  if (!(await keyOk(context.env, context.request.headers.get("X-MIA-Key")))) {
    return new Response(JSON.stringify({ ok: false, needKey: true, error: "合言葉が違うか、入っていません" }), {
      status: 401, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  const results = await Promise.all(SOURCES.map(fetchOne));
  return new Response(JSON.stringify({ fetchedAt: new Date().toISOString(), sources: results }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}

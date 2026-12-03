// Market Image Generator (single template, client-side only)
//
// Input format: TSV blocks separated by [SECTION] lines.
// - [MARKET] expects key\tvalue table
// - list sections expect header row, then rows
//
// Sections used:
// [MARKET], [RISERS], [DECLINERS], [SECTOR_TOP], [SECTOR_WORST]

const formatSample = `[MARKET]
key\tvalue
title\t1分でわかる！今日の株式市場
date\t2026/03/04
timing\t前引け
headline\t日経平均・TOPIXともに大幅続落
nikkei_value\t54090.11
nikkei_diff\t-2188.94
nikkei_pct\t-3.89
topix_value\t3611.96
topix_diff\t-160.21
topix_pct\t-4.25
risers_title\t値上がり率TOP5: 逆行高を演じる注目銘柄
decliners_title\t値下がり率TOP5: 資源・重工業株を中心に激しい売り
sector_title\t業種別騰落率（トップ＆ワースト5）：非鉄金属・石油が7%超の暴落

[RISERS]
rank\tname\tpct\tprice\tdiff
1\tTOKYO BASE\t+7.42\t391\t+27
2\tベイカレント\t+6.34\t4529\t+270
3\tニデック\t+6.00\t2402\t+136
4\tギフティ\t+4.74\t995\t+45
5\tメドレー\t+4.32\t1859\t+77

[DECLINERS]
rank\tname\tpct\tprice\tdiff
1\t日鉄鉱業\t-14.82\t3420\t-595
2\tオプトラン\t-13.19\t2752\t-418
3\t大阪チタニウムテクノロジーズ\t-12.92\t2852\t-423
4\t正興電機製作所\t-12.41\t2231\t-316
5\t三井E&S\t-12.28\t6829\t-956

[SECTOR_TOP]
rank\tsector\tpct\tper
1\tその他製品\t-0.71\t18.5
2\tサービス業\t-0.94\t25.1
3\t小売業\t-1.02\t22.8
4\t空運業\t-1.82\t19.4
5\t陸運業\t-2.13\t20.7

[SECTOR_WORST]
rank\tsector\tpct\tper
1\t非鉄金属\t-7.85\t12.3
2\t石油・石炭\t-7.41\t9.8
3\tガラス・土石\t-6.49\t15.6
4\t卸売業\t-6.39\t16.2
5\t銀行業\t-6.31\t14.7
`;

const $ = (id) => document.getElementById(id);

function normalizeNewlines(s){ return (s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n"); }

function parseTSVBlocks(text){
  text = normalizeNewlines(text).trim();
  const lines = text.split("\n").map(l => l.trimEnd());
  const sections = {};
  let current = null;
  for(const raw of lines){
    const line = raw.trim();
    if(!line) continue;
    const m = line.match(/^\[(.+?)\]$/);
    if(m){
      current = m[1].trim().toUpperCase();
      if(!sections[current]) sections[current] = [];
      continue;
    }
    if(!current){
      // Ignore anything before first [SECTION]
      continue;
    }
    sections[current].push(raw);
  }

  const out = {};
  for(const [sec, secLines] of Object.entries(sections)){
    if(secLines.length === 0) continue;
    // Expect header line as TSV
    const header = secLines[0].split("\t").map(h => h.trim());
    const rows = secLines.slice(1).map(l => l.split("\t"));
    if(sec === "MARKET"){
      // key/value
      const dict = {};
      for(const r of rows){
        const k = (r[0] ?? "").trim();
        const v = (r[1] ?? "").trim();
        if(k) dict[k] = v;
      }
      out[sec] = dict;
    } else {
      const list = [];
      for(const r of rows){
        const obj = {};
        for(let i=0;i<header.length;i++){
          const k = header[i] || `c${i}`;
          obj[k] = (r[i] ?? "").trim();
        }
        // skip blank rows
        if(Object.values(obj).every(v => !v)) continue;
        list.push(obj);
      }
      out[sec] = list;
    }
  }
  return out;
}

// ----- Formatting helpers -----
function toNumberLoose(v){
  if(v === null || v === undefined) return NaN;
  const s = String(v).replace(/,/g,"").replace(/pt$/i,"").replace(/円$/,"").replace(/%$/,"").trim();
  if(!s) return NaN;
  return Number(s);
}
function fmtComma(n, digits=null){
  if(!isFinite(n)) return "";
  const opts = digits === null ? {} : {minimumFractionDigits:digits, maximumFractionDigits:digits};
  return n.toLocaleString("ja-JP", opts);
}
function fmtSigned(n, digits=null){
  if(!isFinite(n)) return "";
  const sign = n > 0 ? "+" : (n < 0 ? "-" : "");
  const abs = Math.abs(n);
  return sign + fmtComma(abs, digits);
}

function signFromStringLoose(v){
  const s = String(v ?? "").trim();
  if(!s) return 0;
  if(s.startsWith("+")) return 1;
  if(s.startsWith("-")) return -1;
  // Also handle parentheses like ( -1.23% ) or leading unicode minus
  if(/^[−-]/.test(s)) return -1;
  return 0;
}
function colorBySign(ctx, value, red, green, fallback){
  const n = toNumberLoose(value);
  if(isFinite(n) && n !== 0){
    ctx.fillStyle = n > 0 ? red : green;
    return;
  }
  const sgn = signFromStringLoose(value);
  if(sgn !== 0){
    ctx.fillStyle = sgn > 0 ? red : green;
    return;
  }
  ctx.fillStyle = fallback;
}
function pick(dict, keys, fallback=""){
  for(const k of keys){
    if(dict && dict[k] !== undefined && dict[k] !== null && String(dict[k]).trim() !== "") return String(dict[k]).trim();
  }
  return fallback;
}

function ellipsizeToFit(ctx, text, maxW){
  if(ctx.measureText(text).width <= maxW) return text;
  const ell = "…";
  let t = text;
  while(t.length > 1 && ctx.measureText(t + ell).width > maxW){
    t = t.slice(0, -1);
  }
  return t + ell;
}

function drawRoundedRect(ctx, x, y, w, h, r){
  const rr = Math.min(r, w/2, h/2);
  ctx.beginPath();
  ctx.moveTo(x+rr, y);
  ctx.arcTo(x+w, y, x+w, y+h, rr);
  ctx.arcTo(x+w, y+h, x, y+h, rr);
  ctx.arcTo(x, y+h, x, y, rr);
  ctx.arcTo(x, y, x+w, y, rr);
  ctx.closePath();
}

// ----- 画像内の文字のフォント -----
// 端末のフォントに依存させないため、index.html で Google Fonts から配信している Noto Sans JP だけで描く。
// Canvas は CSS を継承しないので、ctx.font は必ずこの定数で指定する。
const IMG_FONT_FAMILY = "Noto Sans JP";
const IMG_FONT = `"${IMG_FONT_FAMILY}", sans-serif`;
const IMG_FONT_WEIGHTS = ["400", "800", "900"];   // drawCard で使っているウェイト（index.html の読み込みと揃える）

// ----- 背景色：前引けはクリーム、大引け（引け後）は青グレー -----
function isCloseTiming(timing){ return /引け後|大引け/.test(String(timing || "")); }
function cardPalette(model){
  return isCloseTiming(model && model.timing)
    ? { bg: "#e6edf5", border: "#c9d3df" }
    : { bg: "#f5f2e8", border: "#d7d1c4" };
}

// ----- 透かしロゴ（kessan-tool と同じ assets/logo_sumikko.png・同じ置き方） -----
// 中央に、幅 640/1080、濃さ 8%。図形（カード）の前、文字の後ろに描く
const WATERMARK_SRC = "assets/logo_sumikko.png";
const WATERMARK_WIDTH = 640 / 1080;
const WATERMARK_OPACITY = 0.08;
const WATERMARK_IMG = new Image();
const WATERMARK_READY = new Promise(res => {
  WATERMARK_IMG.onload = () => res(true);
  WATERMARK_IMG.onerror = () => res(false);
});
WATERMARK_IMG.src = WATERMARK_SRC;

// カードに描く文字を集める（日本語フォントは文字ごとに分割配信されるため、使う文字を指定して読み込む）
function collectCardText(model){
  const chars = new Set("…0123456789+-.,%");
  const probe = document.createElement("canvas").getContext("2d");
  const add = (t) => { for(const ch of String(t == null ? "" : t)) chars.add(ch); };
  const fill = probe.fillText.bind(probe), measure = probe.measureText.bind(probe);
  probe.fillText = (t, ...a) => { add(t); return fill(t, ...a); };
  probe.measureText = (t) => { add(t); return measure(t); };
  drawCard(probe, 1080, 1080, model);
  return [...chars].join("");
}

// 使う全ウェイト・全文字のフォントを読み込み終えるまで待つ。揃ったら true
async function ensureImageFonts(model){
  if(!document.fonts || !document.fonts.load) return false;
  const text = collectCardText(model);
  try{
    await Promise.all(IMG_FONT_WEIGHTS.map(w => document.fonts.load(`${w} 16px "${IMG_FONT_FAMILY}"`, text)));
    await document.fonts.ready;
    await WATERMARK_READY;   // 透かしロゴも読み込み終えてから描く（読めなくても画像は作る）
  }catch(_){}
  // check() は、そのフォント自体がページに無いとき（Google Fonts に繋がらないなど）も true を返す。
  // なので、Noto Sans JP の各ウェイトが実際に読み込まれていることも確かめる
  const loaded = w => [...document.fonts].some(f =>
    f.family.replace(/["']/g, "") === IMG_FONT_FAMILY && String(f.weight) === w && f.status === "loaded");
  return IMG_FONT_WEIGHTS.every(w => loaded(w) && document.fonts.check(`${w} 16px "${IMG_FONT_FAMILY}"`, text));
}
const IMG_FONT_WARN = "画像用フォント（Noto Sans JP）を読み込めませんでした。通信を確認してから、もう一度お試しください";

// Fit text by shrinking font size down to minPx, else ellipsize
function drawFitText(ctx, text, x, y, maxW, fontPx, minPx, style, align="left"){
  let size = fontPx;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  while(size >= minPx){
    ctx.font = `${style} ${size}px ${IMG_FONT}`;
    const w = ctx.measureText(text).width;
    if(w <= maxW) break;
    size -= 1;
  }
  if(size < minPx){
    ctx.font = `${style} ${minPx}px ${IMG_FONT}`;
    text = ellipsizeToFit(ctx, text, maxW);
  }
  ctx.fillText(text, x, y);
}

function buildModel(parsed){
  const m = parsed.MARKET || {};
  const model = {
    title: pick(m, ["title"], "1分でわかる！今日の株式市場"),
    date: pick(m, ["date"], ""),
    timing: pick(m, ["timing"], ""),
    headline: pick(m, ["headline"], ""),
    nikkei_value: pick(m, ["nikkei_value","n_value","nikkei"], ""),
    nikkei_diff: pick(m, ["nikkei_diff","n_diff"], ""),
    nikkei_pct: pick(m, ["nikkei_pct","n_pct"], ""),
    topix_value: pick(m, ["topix_value","t_value","topix"], ""),
    topix_diff: pick(m, ["topix_diff","t_diff"], ""),
    topix_pct: pick(m, ["topix_pct","t_pct"], ""),
    risers_title: pick(m, ["risers_title"], "値上がり率 TOP5"),
    decliners_title: pick(m, ["decliners_title"], "値下がり率 TOP5"),
    sector_title: pick(m, ["sector_title"], "業種別騰落率（トップ＆ワースト5）"),
    risers: parsed.RISERS || [],
    decliners: parsed.DECLINERS || [],
    sectorTop: parsed.SECTOR_TOP || [],
    sectorWorst: parsed.SECTOR_WORST || []
  };
  return model;
}

function validateModel(model){
  const errs = [];
  const need5 = (arr, label) => {
    if(!Array.isArray(arr) || arr.length < 5) errs.push(`${label} が5行ありません（現在 ${Array.isArray(arr)?arr.length:0} 行）`);
  };
  need5(model.risers, "RISERS");
  need5(model.decliners, "DECLINERS");
  need5(model.sectorTop, "SECTOR_TOP");
  need5(model.sectorWorst, "SECTOR_WORST");
  return errs;
}

// ----- Drawing (single template) -----
function drawCard(ctx, W, H, model){
  const s = W / 1080; // scale
  const M = 18*s;
  const G = 10*s;

  // palette
  const { bg, border } = cardPalette(model);
  const boxFill = "#ffffff";
  const text = "#0b0b0b";
  const muted = "#2a2a2a";
  const green = "#0a7a3a";
  const red = "#d82323";

  // background
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle = bg;
  ctx.fillRect(0,0,W,H);

  // 重なり順：背景 → 図形（カード）→ 透かしロゴ → 文字
  // レイアウトを2回たどり、1回目は図形だけ、2回目は文字だけを描く
  layout("shape");
  drawWatermark();
  layout("text");

  function drawWatermark(){
    if(!WATERMARK_IMG.complete || !WATERMARK_IMG.naturalWidth) return;
    const w = W * WATERMARK_WIDTH;
    const h = w * WATERMARK_IMG.naturalHeight / WATERMARK_IMG.naturalWidth;
    ctx.save();
    ctx.globalAlpha = WATERMARK_OPACITY;
    ctx.drawImage(WATERMARK_IMG, (W - w)/2, (H - h)/2, w, h);
    ctx.restore();
  }

  function layout(pass){
  const fit = (...args) => { if(pass === "text") drawFitText(ctx, ...args); };

  // helper to draw framed box
  function box(x,y,w,h,r=14*s){
    if(pass !== "shape") return;
    ctx.fillStyle = boxFill;
    drawRoundedRect(ctx, x,y,w,h,r);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2*s;
    ctx.stroke();
  }

  // ----- Header -----
  const titleText = model.date && model.timing
    ? `${model.title}（${model.date} ${model.timing}）`
    : (model.date ? `${model.title}（${model.date}）` : model.title);

  ctx.fillStyle = text;
  fit(titleText, W/2, 74*s, W - 2*M, 50*s, 32*s, "800", "center");

  //if(model.headline){
  //  ctx.fillStyle = text;
  //  fit(model.headline, M, 98*s, W - 2*M, 24*s, 18*s, "700", "left");
  //}

  // ----- Indices boxes -----
  const idxY = 110*s;
  const idxH = 190*s;
  const idxW = (W - 2*M - G) / 2;

  const leftX = M;
  const rightX = M + idxW + G;

  box(leftX, idxY, idxW, idxH);
  box(rightX, idxY, idxW, idxH);

  function drawIndexBox(x, y, w, h, label, value, diff, pct){
    const pad = 16*s;
    ctx.fillStyle = text;
    fit(label, x + w/2, y + 42*s, w - 2*pad, 36*s, 28*s, "800", "center");

    const v = toNumberLoose(value);
    const vStr = isFinite(v) ? `${fmtComma(v, 2)}${label==="TOPIX"?"pt":"円"}` : String(value || "");
    // Index value should be black
    ctx.fillStyle = text;
    fit(vStr, x + w/2, y + 120*s, w - 2*pad, 70*s, 40*s, "900", "center");

    const d = toNumberLoose(diff);
    const p = toNumberLoose(pct);
    const dStr = isFinite(d) ? fmtSigned(d, 2) : String(diff || "");
    const pStr = isFinite(p) ? `(${fmtSigned(p, 2)}%)` : (pct ? `(${pct})` : "");
    ctx.fillStyle = text;
    fit("前日比:", x + 65*s, y + h - 24*s, 140*s, 30*s, 18*s, "800", "left");
    colorBySign(ctx, diff, red, green, text);
    fit(`${dStr} ${pStr}`, x + 184*s, y + h - 24*s, w - 220*s, 30*s, 18*s, "900", "left");
  }

  drawIndexBox(leftX, idxY, idxW, idxH, "日経平均株価", model.nikkei_value, model.nikkei_diff, model.nikkei_pct);
  drawIndexBox(rightX, idxY, idxW, idxH, "TOPIX", model.topix_value, model.topix_diff, model.topix_pct);

  // ----- Risers -----
  const risY = idxY + idxH + 14*s;
  ctx.fillStyle = text;
  fit(model.risers_title, M, risY + 26*s, W - 2*M, 30*s, 20*s, "900", "left");

  const cardY = risY + 40*s;
  const cardH = 152*s;
  const cardW = (W - 2*M - 4*G)/5;

  function drawMoverCard(x,y,w,h,item,isUp){
    box(x,y,w,h,12*s);
    const pad = 10*s;
    const name = item.name || "";
    const pct = item.pct || "";
    const price = item.price || "";
    const pNum = toNumberLoose(price);
	const priceStr = isFinite(pNum) ? fmtComma(pNum, 0) : String(price || "");
    const diff = item.diff || "";

    // Name: bigger (no rank prefix). Shrink by length, then fit-to-width.
    let baseNamePx = 30*s;
    const len = String(name).length;
    if(len >= 22) baseNamePx = 18*s;
    else if(len >= 18) baseNamePx = 19*s;
    else if(len >= 14) baseNamePx = 21*s;
    else if(len >= 10) baseNamePx = 26*s;
    else baseNamePx = 30*s;

    ctx.fillStyle = text;
    fit(name, x + w/2, y+38*s, w-2*pad, baseNamePx, 9*s, "900", "center");

    // Percent (largest text in the card)
    const pn = toNumberLoose(pct);
    const pctStr = isFinite(pn) ? `${fmtSigned(pn, 2)}%` : pct;
    colorBySign(ctx, pct, red, green, text);
    fit(pctStr, x + w/2, y+84*s, w-2*pad, 44*s, 28*s, "900", "center");

    // Stock price centered
    ctx.fillStyle = text;
    fit(`株価 ${priceStr}円`, x + w/2, y+h-38*s, w-2*pad, 20*s, 18*s, "900", "center");

    // Previous day diff centered, with colored value
    const dn = toNumberLoose(diff);
    const diffStr = isFinite(dn) ? fmtSigned(dn, 0) : diff;

    // Measure to center "前日比 " + diffStr as a whole
    ctx.font = `${900} ${18*s}px ${IMG_FONT}`;
    const labelPart = "前日比 ";
    const wLabel = ctx.measureText(labelPart).width;
    const wValue = ctx.measureText(diffStr).width;
    const startX = x + w/2 - (wLabel + wValue)/2;

    if(pass === "text"){
      ctx.fillStyle = text;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(labelPart, startX, y+h-14*s);

      colorBySign(ctx, diff, red, green, text);
      ctx.fillText(diffStr, startX + wLabel, y+h-14*s);
    }

    // restore
    ctx.textAlign = "left";
  }

  for(let i=0;i<5;i++){
    const it = model.risers[i] || {};
    const x = M + i*(cardW+G);
    drawMoverCard(x, cardY, cardW, cardH, it, true);
  }

  // ----- Decliners -----
  const decTitleY = cardY + cardH + 14*s;
  ctx.fillStyle = text;
  fit(model.decliners_title, M, decTitleY + 26*s, W - 2*M, 30*s, 20*s, "900", "left");

  const decY = decTitleY + 40*s;
  for(let i=0;i<5;i++){
    const it = model.decliners[i] || {};
    const x = M + i*(cardW+G);
    drawMoverCard(x, decY, cardW, cardH, it, false);
  }

  // ----- Sectors -----
  const secTitleY = decY + cardH + 14*s;
  ctx.fillStyle = text;
  fit(model.sector_title, M, secTitleY + 26*s, W - 2*M, 30*s, 18*s, "900", "left");

  const topLabelY = secTitleY + 44*s;
  ctx.fillStyle = text;
  fit("【トップ5】", M, topLabelY + 18*s, W - 2*M, 24*s, 12*s, "900", "left");

  const secBoxY = topLabelY + 26*s;
  const secH = 116*s;
  const secW = cardW;

  function drawSectorBox(x,y,w,h,item){
    box(x,y,w,h,12*s);
    const pad = 10*s;
    const sector = item.sector || item.name || "";
    const pct = item.pct || "";
    const per = item.per || "";

    // Sector name centered
    ctx.fillStyle = text;
    fit(sector, x + w/2, y+34*s, w-2*pad, 25*s, 13*s, "900", "center");

    // Percent: biggest in this box (center)
    const pn = toNumberLoose(pct);
    const pctStr = isFinite(pn) ? `${fmtSigned(pn, 2)}%` : pct;
    colorBySign(ctx, pct, red, green, text);
    fit(pctStr, x + w/2, y+78*s, w-2*pad, 44*s, 24*s, "900", "center");

    // PER centered (black)
    ctx.fillStyle = text;
    fit(`PER ${per}倍`, x + w/2, y+2+h-14*s, w-2*pad, 20*s, 12*s, "900", "center");
  }

  for(let i=0;i<5;i++){
    const it = model.sectorTop[i] || {};
    const x = M + i*(secW+G);
    drawSectorBox(x, secBoxY, secW, secH, it);
  }

  const worstLabelY = secBoxY + secH + 6*s;
  ctx.fillStyle = text;
  fit("【ワースト5】", M, worstLabelY + 18*s, W - 2*M, 24*s, 12*s, "900", "left");

  const worstY = worstLabelY + 22*s;
  for(let i=0;i<5;i++){
    const it = model.sectorWorst[i] || {};
    const x = M + i*(secW+G);
    drawSectorBox(x, worstY, secW, secH, it);
  }
  } // layout
}

function renderFromText(text, options={}){
  const parsed = parseTSVBlocks(text);
  const model = buildModel(parsed);
  const errs = validateModel(model);

  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");

  const hires = !!options.hires;
  const target = hires ? 2048 : 1080;
  if(canvas.width !== target){
    canvas.width = target;
    canvas.height = target;
  }
  drawCard(ctx, target, target, model);

  // フォントの読み込みが済んでいなければ、済んだあとで描き直す（古い描画依頼は捨てる）
  const token = ++_renderToken;
  ensureImageFonts(model).then(() => {
    if(token === _renderToken) drawCard(ctx, canvas.width, canvas.height, model);
  });

  return {model, errs, parsed};
}
let _renderToken = 0;

// 入力欄の内容から 1080×1080 のカードを描いた canvas を作る（エラー時は null）
// 書き出し用なので、フォントの読み込み完了を待ってから描く
async function buildExportCanvas(){
  const parsed = parseTSVBlocks($("input").value);
  const model = buildModel(parsed);
  const errs = validateModel(model);
  if(errs.length){
    setStatus("err", "保存できません: " + errs.join(" / "));
    return null;
  }
  if(!(await ensureImageFonts(model))){
    setStatus("err", IMG_FONT_WARN);
    return {error: IMG_FONT_WARN};
  }
  const tmp = document.createElement("canvas");
  tmp.width = 1080; tmp.height = 1080;
  drawCard(tmp.getContext("2d"), 1080, 1080, model);
  return {canvas: tmp, model};
}

function exportBaseName(model){
  const d = (model.date || "").replaceAll("/","");
  const t = model.timing ? (model.timing.includes("前") ? "am" : "pm") : "";
  return `market_${d || "date"}_${t || "snap"}`;
}

// モバイルは共有メニュー、それ以外はダウンロード。共有できたら true
async function saveBlob(blob, filename){
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  if (isMobile && navigator.canShare) {
    const file = new File([blob], filename, {type: blob.type});
    if (navigator.canShare({files:[file]})) {
      try {
        await navigator.share({files:[file], title: filename});
        return true;
      } catch (_) {}
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return false;
}

// tall=true で 3:4（1080×1440・Instagram／TikTokの画像投稿用）、false で正方形（1080×1080）
async function downloadPNG(tall, onStatus){
  tall = tall === true;                       // クリックイベントが渡ってきても正方形のまま
  const report = (kind, msg) => { setStatus(kind, msg); if(onStatus) onStatus(kind, msg); };
  const built = await buildExportCanvas();
  if(!built){ if(onStatus) onStatus("err", "入力データが不足しているため画像を作れません"); return; }
  if(built.error){ if(onStatus) onStatus("err", built.error); return; }

  const cv = tall ? toTallCanvas(built.canvas, 1440, cardPalette(built.model).bg) : built.canvas;
  if (cv !== built.canvas) built.canvas.width = built.canvas.height = 0;
  let blob;
  try { blob = await new Promise(res => cv.toBlob(res, "image/png")); }
  finally { cv.width = cv.height = 0; }
  if(!blob){
    report("err", "PNG生成に失敗しました");
    return;
  }
  const shared = await saveBlob(blob, `${exportBaseName(built.model)}${tall ? "_3x4" : ""}.png`);
  report("ok", shared ? "共有メニューを開きました" : (tall ? "3:4（1080×1440）のPNGを書き出しました" : "PNGを書き出しました"));
}

// ----- ズーム動画（Instagram用）：画像1枚を、ゆっくり寄る mp4 にする（kessan-tool のリール動画と同じ作り） -----
const REEL_SEC = 7, REEL_FPS = 60, REEL_ZOOM = 0.03;   // 長さ（秒）・コマ数・最後に何割大きくするか
let _mediabunny = null;
function loadMediabunny(){
  return _mediabunny || (_mediabunny = import("https://cdn.jsdelivr.net/npm/mediabunny@1.59.0/+esm").catch(e => {
    _mediabunny = null;
    throw new Error("動画の部品を読み込めませんでした（通信を確認してください）");
  }));
}

// 縦長の1コマ：画像を真ん中に置き、上下はカードの背景色で埋める（高さ1920で9:16、1440で3:4）
function toTallCanvas(card, height, bg){
  const cv = document.createElement("canvas");
  cv.width = 1080; cv.height = height;
  const cx = cv.getContext("2d");
  cx.fillStyle = bg || "#f5f2e8";
  cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(card, (cv.width - card.width)/2, (cv.height - card.height)/2);
  return cv;
}

// portrait=true で縦長（1080×1920）、false で正方形（1080×1080）
async function downloadReel(btn, onStatus, portrait){
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "作成中…";
  try{
    const built = await buildExportCanvas();
    if(!built){ onStatus("err", "入力データが不足しているため動画を作れません"); return; }
    if(built.error){ onStatus("err", built.error); return; }
    const M = await loadMediabunny();
    const img = portrait ? toTallCanvas(built.canvas, 1920, cardPalette(built.model).bg) : built.canvas;
    if (img !== built.canvas) built.canvas.width = built.canvas.height = 0;
    let blob;
    try {
      const options = { width: img.width, height: img.height, quality: M.QUALITY_HIGH, frameRate: REEL_FPS, hardwareAcceleration: "prefer-hardware" };
      const preferHardware = await M.canEncodeVideo("avc", options).catch(() => false);
      if (preferHardware) {
        try { blob = await encodeReel(M, img, btn, "prefer-hardware"); }
        catch (error) {
          if (!(error instanceof ReelEncodeFailure)) throw error;
        }
      }
      blob ??= await encodeReel(M, img, btn);
    } finally {
      img.width = img.height = 0;
    }
    const shared = await saveBlob(blob, `${exportBaseName(built.model)}${portrait ? "_9x16" : ""}.mp4`);
    onStatus("ok", shared ? "共有メニューを開きました" : `${portrait ? "縦長" : "正方形"}の動画（${REEL_SEC}秒・mp4）を書き出しました`);
  }catch(e){
    onStatus("err", "動画を作れませんでした: " + (e && e.message ? e.message : e));
  }finally{
    btn.disabled = false;
    btn.textContent = label;
  }
}

class ReelEncodeFailure extends Error {}

async function encodeReel(M, img, btn, hardwareAcceleration) {
  const W = img.width, H = img.height;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const output = new M.Output({format: new M.Mp4OutputFormat(), target: new M.BufferTarget()});
  try {
    const cx = cv.getContext("2d");
    cx.imageSmoothingQuality = "high";
    const src = new M.CanvasSource(cv, {codec: "avc", bitrate: M.QUALITY_HIGH, hardwareAcceleration});
    output.addVideoTrack(src, {frameRate: REEL_FPS});
    await output.start();
    const N = REEL_SEC * REEL_FPS;
    for (let i = 0; i < N; i++) {
      const k = 1 + REEL_ZOOM * (i / (N - 1)), w = W * k, h = H * k;
      cx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      try { await src.add(i / REEL_FPS, 1 / REEL_FPS); }
      catch (error) { throw new ReelEncodeFailure(error.message, { cause: error }); }
      if (i % 60 === 0) btn.textContent = `作成中…${Math.round(i / N * 100)}%`;
    }
    try { await output.finalize(); }
    catch (error) { throw new ReelEncodeFailure(error.message, { cause: error }); }
    return new Blob([output.target.buffer], {type: "video/mp4"});
  } finally {
    try { if (output.state !== "finalized") await output.cancel().catch(() => {}); }
    finally { cv.width = cv.height = 0; }
  }
}

function setStatus(kind, msg){
  const el = $("status");
  el.classList.remove("ok","err");
  if(kind) el.classList.add(kind);
  el.textContent = msg || "";
}

// ==================== 自動取得（URL→データ取得＋名称正式化） ====================
// stock-slide-generator の仕組みを移植。CFPages Function /api/fetch-sources で
// 野村・日経・株探をサーバー側取得し、証券コード→正式名称（MEIGARA_DICT）に変換。

function autoDictReady(){ return typeof window.MEIGARA_DICT === "object" && window.MEIGARA_DICT; }
function autoLookupName(code){
  const d = autoDictReady();
  if(!d) return null;
  if(d[code] !== undefined) return d[code];
  const up = String(code).toUpperCase();
  return d[up] !== undefined ? d[up] : null;
}
// ホールディングス→ＨＤ 等。順序重要（ＦＧ→ＨＤ→Ｇ）
// 直前の区切り（半角/全角スペース・中黒「・」「･」）もまとめて取り除く
//   例：「〇〇 ホールディングス」「〇〇・ホールディングス」→「〇〇ＨＤ」
// 半角→全角にそろえる（英数字・記号・半角カナ）。スペースだけは半角にそろえる
function autoToZenkaku(s){
  return String(s)
    .replace(/[｡-ﾟ]+/g, m => m.normalize("NFKC")) // 半角カナ→全角（濁点も結合）
    .replace(/[!-~]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0))
    .replace(/\s/g, " "); // 全角スペース等→半角スペース
}
function autoAbbrevName(name){
  return autoToZenkaku(String(name).trim())
    .replace(/[\s　・･]*フィナンシャル[\s　・･]*グループ/g, "ＦＧ")
    .replace(/[\s　・･]*ホールディングス/g, "ＨＤ")
    .replace(/[\s　・･]*グループ/g, "Ｇ");
}
// 銘柄名：正式名称（辞書）優先→無ければソース名。最後に略記変換。
function autoResolveName(code, srcName){
  const official = code ? autoLookupName(code) : null;
  return autoAbbrevName(official != null && official !== "" ? official : (srcName || ""));
}
// 符号付き文字列に整える（"-" 始まりはそのまま、それ以外は "+" を付与）
function autoSign(v){
  const s = String(v == null ? "" : v).trim();
  if(!s) return "";
  return /^[−\-]/.test(s) ? s.replace(/^−/, "-") : ("+" + s);
}
function autoStripPct(v){ return String(v == null ? "" : v).replace(/[%％]/g, "").trim(); }
function autoStrip倍(v){ return String(v == null ? "" : v).replace(/[^\d.]/g, ""); }

function autoTodayStr(){
  return autoSession().date;
}

// 取得時刻（日本時間）から「前引け／引け後」と対象日を判定する
// ・平日 9:00〜15:30 → 前引け（当日）
// ・平日 15:30以降   → 引け後（当日）
// ・平日 9:00前／土日 → 引け後（直前の平日。祝日は考慮しない）
function autoSession(now){
  const jst = new Date((now || new Date()).getTime() + 9*3600*1000); // UTCフィールドでJSTを扱う
  const mins = jst.getUTCHours()*60 + jst.getUTCMinutes();
  const dow = jst.getUTCDay();
  const fmt = (d) => `${d.getUTCFullYear()}/${String(d.getUTCMonth()+1).padStart(2,"0")}/${String(d.getUTCDate()).padStart(2,"0")}`;
  const weekday = dow >= 1 && dow <= 5;
  if(weekday && mins >= 9*60){
    return { timing: mins < 15*60+30 ? "前引け" : "引け後", date: fmt(jst) };
  }
  const d = new Date(jst);
  do{ d.setUTCDate(d.getUTCDate() - 1); }while(d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return { timing: "引け後", date: fmt(d) };
}

// 取得ソース配列 → key引き
function autoSrcMap(sources){ const m = {}; (sources||[]).forEach(s => { m[s.key] = s; }); return m; }

// 取得データ → Market Image Generator の TSV テキストを組み立てる
function buildAutoTSV(sources, meta){
  const by = autoSrcMap(sources);
  const idx = (by.nomura_index && by.nomura_index.rows) || [];
  const rise = (by.nikkei_rise && by.nikkei_rise.rows) || [];
  const drop = (by.nikkei_drop && by.nikkei_drop.rows) || [];
  const secTop = (by.kabutan_sector_desc && by.kabutan_sector_desc.rows) || [];
  const secWorst = (by.kabutan_sector_asc && by.kabutan_sector_asc.rows) || [];

  const nikkei = idx.find(r => r.name === "日経平均") || {};
  const topix  = idx.find(r => r.name === "TOPIX") || {};

  const lines = [];
  lines.push("[MARKET]");
  lines.push("key\tvalue");
  lines.push(`title\t1分でわかる！今日の株式市場`);
  lines.push(`date\t${meta.date || autoTodayStr()}`);
  lines.push(`timing\t${meta.timing || ""}`);
  lines.push(`nikkei_value\t${(nikkei.value||"").replace(/,/g,"")}`);
  lines.push(`nikkei_diff\t${nikkei.change||""}`);
  lines.push(`nikkei_pct\t${autoStripPct(nikkei.pct)}`);
  lines.push(`topix_value\t${(topix.value||"").replace(/,/g,"")}`);
  lines.push(`topix_diff\t${topix.change||""}`);
  lines.push(`topix_pct\t${autoStripPct(topix.pct)}`);
  lines.push("");

  const moverBlock = (title, rows) => {
    lines.push(`[${title}]`);
    lines.push("rank\tname\tpct\tprice\tdiff");
    rows.slice(0,5).forEach((r,i) => {
      const name = autoResolveName(r.code, r.name);
      lines.push(`${i+1}\t${name}\t${autoSign(r.rate)}\t${String(r.price||"").replace(/,/g,"")}\t${autoSign(r.change)}`);
    });
    lines.push("");
  };
  moverBlock("RISERS", rise);
  moverBlock("DECLINERS", drop);

  const sectorBlock = (title, rows) => {
    lines.push(`[${title}]`);
    lines.push("rank\tsector\tpct\tper");
    rows.slice(0,5).forEach((r,i) => {
      lines.push(`${i+1}\t${r.name||""}\t${autoStripPct(r.rate)}\t${autoStrip倍(r.per)}`);
    });
    lines.push("");
  };
  sectorBlock("SECTOR_TOP", secTop);
  sectorBlock("SECTOR_WORST", secWorst);

  return lines.join("\n").trim() + "\n";
}

// 取得データ → SNS投稿文（AIを使わず data から直接生成。手動タブの「投稿」テンプレ準拠）
function buildAutoPost(sources, meta){
  const by = autoSrcMap(sources);
  const idx = (by.nomura_index && by.nomura_index.rows) || [];
  const nikkei = idx.find(r => r.name === "日経平均") || {};
  const topix  = idx.find(r => r.name === "TOPIX") || {};

  // 日付："YYYY/MM/DD" → "M月D日"
  const dateStr = (() => {
    const p = String(meta.date || autoTodayStr()).split(/[\/\-.]/);
    return p.length >= 3 ? `${Number(p[1])}月${Number(p[2])}日` : String(meta.date || "");
  })();

  const nv = toNumberLoose(nikkei.value), nd = toNumberLoose(nikkei.change);
  const tv = toNumberLoose(topix.value),  td = toNumberLoose(topix.change);
  const arrow = (n) => (isFinite(n) && n < 0) ? "📉" : "📈";
  const valStr = (raw, n) => isFinite(n) ? fmtComma(n, 2) : String(raw || "");
  const diffStr = (raw, n) => isFinite(n) ? fmtSigned(n, 2) : String(raw || "");

  const isClose = String(meta.timing || "").includes("引け後");
  return [
    isClose ? "今日の東証マーケット大引けの振り返り速報！" : "今日の東証マーケット前場の振り返り速報！",
    `${dateStr}の値動きサクッと確認👇`,
    `${arrow(nd)}日経平均：${valStr(nikkei.value, nv)}円（${diffStr(nikkei.change, nd)}円）`,
    `${arrow(td)}TOPIX：${valStr(topix.value, tv)}（${diffStr(topix.change, td)}）`,
    isClose ? "▼1日の総まとめと明日の戦略は、動画で解説します！" : "▼1日の総まとめと明日の戦略は、今夜の動画で解説します！",
    "フォローしてお待ちください",
    "#日本株 #日経平均 #急騰銘柄",
  ].join("\n");
}

function autoEsc(s){ return String(s==null?"":s).replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])); }

// 各ソースの構造化行を「成型後の人が読める形」に（銘柄名は正式名称＋略記）
function autoSourceLines(s){
  const rows = s.rows || [];
  if(!rows.length) return (s.text || "(データなし)").slice(0, 400);
  if(s.kind === "index"){
    return rows.map(r => `${r.name}｜${r.value}｜${r.change}（${r.pct}）`).join("\n");
  }
  if(s.kind === "sector"){
    return rows.slice(0, 12).map(r => `${r.name}　${r.rate}　PER${r.per}`).join("\n");
  }
  // ranking（上昇率/下落率）：正式名称に変換して表示
  return rows.slice(0, 10).map(r => {
    const nm = autoResolveName(r.code, r.name);
    return `${r.rank}位　${r.code}　${nm}　${autoSign(r.rate)}%　株価${r.price}　前日比${autoSign(r.change)}`;
  }).join("\n");
}

// 「何時時点のデータか」の表示（ツール上のみ・画像には書かない）
function autoJstStr(iso){
  const d = iso ? new Date(iso) : new Date();
  if(isNaN(d)) return "";
  const j = new Date(d.getTime() + 9*3600*1000);
  const p = (n) => String(n).padStart(2,"0");
  return `${j.getUTCFullYear()}/${p(j.getUTCMonth()+1)}/${p(j.getUTCDate())} ${p(j.getUTCHours())}:${p(j.getUTCMinutes())}`;
}
function autoAsOfHtml(fetchedAt, sources){
  const fetched = autoJstStr(fetchedAt);
  const found = (sources||[]).filter(s => s.asOf);
  const per = found.length
    ? found.map(s => `${autoEsc(s.label)}：${autoEsc(s.asOf)}時点`).join("　")
    : "ページ上の時点表記は見つかりませんでした";
  return `🕒 取得時刻：<b>${autoEsc(fetched)}</b>（日本時間）<br><span style="color:var(--muted)">${per}</span>`;
}

// 取得結果を開いて確認できる<details>群として描画（引用元プログラム準拠）
function autoRenderSources(sources){
  sources = sources || [];
  const anyErr = sources.some(s => !s.ok);
  const okN = sources.filter(s => s.ok).length;
  const items = sources.map(s => {
    const dot = s.ok ? '<span style="color:#4ade80">●</span>' : '<span style="color:#f87171">●</span>';
    const cnt = s.rowCount ? ` ${s.rowCount}行` : "";
    const asOf = s.asOf ? ` <span style="color:var(--muted)">｜${autoEsc(s.asOf)}時点</span>` : "";
    const errMsg = s.error || s.reason || "";
    const warn = s.ok ? "" : ` <span style="color:#f87171">⚠ ${autoEsc(errMsg||"取得エラー")}</span>`;
    const body = (!s.ok && errMsg ? `<div style="font-size:11px;color:#f87171;margin:4px 0;">⚠ ${autoEsc(errMsg)}</div>` : "")
      + `<pre>${autoEsc(autoSourceLines(s))}</pre>`;
    // エラーのソースは開いておく
    return `<details ${!s.ok ? "open" : ""}>`
      + `<summary>${dot} ${autoEsc(s.label)} <span style="color:var(--muted)">(${s.status||"-"}${cnt})</span>${asOf}${warn}</summary>`
      + body + `</details>`;
  }).join("");
  return `<details ${anyErr ? "open" : ""}>`
    + `<summary style="color:${anyErr ? "#f87171" : "var(--muted)"}">`
    + (anyErr ? `⚠ 取得結果 ${okN}/${sources.length} 件（${sources.length-okN}件エラー・クリックで確認）` : `取得結果 ${okN}/${sources.length} 件 正常（クリックで各データを確認）`)
    + `</summary>${items}</details>`;
}

// ==================== 銘柄辞書：Excel/CSV 取込＆保存（引用元プログラム準拠） ====================
const MIA_PREFIX = "mia_";
// 合言葉（データ取得の /api/fetch-sources に X-MIA-Key で付ける。値はこのブラウザだけに残す）
function autoKeyGet(){ try{ return localStorage.getItem(MIA_PREFIX + "key") || ""; }catch(e){ return ""; } }
function autoKeyShow(ok){
  const el = document.getElementById("autoKeyInfo"); if(!el) return;
  const has = !!autoKeyGet();
  el.textContent = !ok ? "⚠ 合言葉が違うか、入っていません" : (has ? "このブラウザに覚えています（変えるときは入れ直して保存）" : "未設定");
}

// ブラウザに保存済みの取込辞書があれば同梱版より優先
function autoLoadCustomDict(){
  try{
    const d = localStorage.getItem(MIA_PREFIX + "meigara_dict");
    if(d){
      window.MEIGARA_DICT = JSON.parse(d);
      const m = localStorage.getItem(MIA_PREFIX + "meigara_meta");
      if(m) window.MEIGARA_META = JSON.parse(m);
    }
  }catch(e){}
}

// 東証data_j（Excel .xls/.xlsx/.xlsm または CSV/Shift-JIS）を取り込んで辞書を更新
function autoImportMeigaraCsv(input, done){
  const file = input.files && input.files[0];
  if(!file) return;
  const isExcel = /\.(xlsx?|xlsm)$/i.test(file.name);
  const r = new FileReader();
  r.onload = (e) => {
    try{
      let rows; // [ [col0, col1, col2, ...], ... ]
      if(isExcel){
        if(typeof XLSX === "undefined"){ alert("Excel読込ライブラリが読み込めていません。CSVでお試しください。"); input.value=""; return; }
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      }else{
        let text;
        try{ text = new TextDecoder("shift_jis").decode(e.target.result); }
        catch(_){ text = new TextDecoder("utf-8").decode(e.target.result); }
        rows = text.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(","));
      }
      const map = {}; let cnt = 0;
      // data_j 列: [0]日付 [1]コード [2]銘柄名 …
      for(let i=1;i<rows.length;i++){
        const code = String((rows[i] && rows[i][1]) || "").trim();
        const name = String((rows[i] && rows[i][2]) || "").trim();
        if(!code || !name) continue;
        map[code] = name; cnt++;
      }
      if(cnt < 1000){ alert("銘柄が少なすぎます（"+cnt+"件）。東証data_j（銘柄一覧）のファイルか確認してください。"); input.value=""; return; }
      const date = String((rows[1] && rows[1][0]) || "").trim();
      window.MEIGARA_DICT = map;
      window.MEIGARA_META = { source: isExcel ? "取込Excel" : "取込CSV", date, count: cnt };
      localStorage.setItem(MIA_PREFIX + "meigara_dict", JSON.stringify(map));
      localStorage.setItem(MIA_PREFIX + "meigara_meta", JSON.stringify(window.MEIGARA_META));
      if(typeof done === "function") done();
      alert("銘柄一覧を更新しました（"+cnt+"件 / 基準日 "+date+"）。");
    }catch(err){ alert("取込に失敗: " + err.message); }
    finally{ input.value = ""; }
  };
  r.readAsArrayBuffer(file);
}

function boot(){
  $("formatSample").textContent = formatSample;
  const input = $("input");
  input.value = formatSample;

  const doRender = () => {
    try{
      const hires = $("hiresPreview").checked;
      const {errs} = renderFromText(input.value, {hires});
      if(errs.length){
        setStatus("err", errs.join(" / "));
      }else{
        setStatus("ok", "OK");
      }
    }catch(e){
      setStatus("err", "パースに失敗: " + (e?.message || e));
    }
  };

  const doClear = () => {
    input.value = "";
    doRender();
    setStatus("ok", "クリアしました");
    input.focus();
  };

  const doPaste = async () => {
    // Clipboard API requires HTTPS (or localhost). file:// may not allow it.
    try{
      if(!navigator.clipboard || !navigator.clipboard.readText){
        setStatus("err", "貼付ボタンはHTTPS環境で利用できます。右クリック/長押しで貼り付けてください。");
        return;
      }
      const t = await navigator.clipboard.readText();
      if(!t){
        setStatus("err", "クリップボードが空です");
        return;
      }
      input.value = t;
      doRender();
      setStatus("ok", "貼り付けました");
      input.focus();
    }catch(e){
      setStatus("err", "クリップボード読み取りに失敗しました。右クリック/長押しで貼り付けてください。");
    }
  };


  $("btnRender").addEventListener("click", doRender);
  const btnClear = $("btnClear");
  const btnPaste = $("btnPaste");
  if(btnClear) btnClear.addEventListener("click", doClear);
  if(btnPaste) btnPaste.addEventListener("click", () => { doPaste(); });
  $("hiresPreview").addEventListener("change", doRender);

  $("btnDownload").addEventListener("click", () => downloadPNG(false));
  const downloadV = $("btnDownloadV");
  if(downloadV) downloadV.addEventListener("click", () => downloadPNG(true));

  // auto render on paste with debounce
  let t = null;
  input.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(doRender, 200);
  });

  doRender();

  // ---- 前場プロンプト（C:\work\movie/script.js:266-287 の market_morningsession より移植）----
  const ZENBA_PROMPTS = {
    urls: `https://quote.nomura.co.jp/nomura/cgi-bin/quote.cgi?template=nomura_tp_index_01
https://www.nikkei.com/marketdata/ranking-jp/price-rise/?market=G_TP
https://www.nikkei.com/marketdata/ranking-jp/price-drop/?market=G_TP
https://s.kabutan.jp/warnings/sector_stocks_ranking/
https://s.kabutan.jp/warnings/sector_stocks_ranking/?direction=asc&order=prev_price_ratio`,
    rank: `東証プライム市場の上昇率・下落率ランキングTOP5の銘柄の証券コード、銘柄名を以下の形式で出力してください。
一覧のタイトル・一覧以外の内容は一切記述しないでください。

上昇率TOP5
（上昇率上位の表）
下落率TOP5
（下落率上位の表）`,
    Notify: `SNSへの投稿内容を以下の形式で作成してください。
日付、日経平均、TOPIXの値だけ書き換えて、以下の形式で出力すること。
以下の形式に記載のない内容（説明や返答）は一切記載しないこと。
改行位置も以下の通りに記載すること

今日の東証マーケット前場の振り返り速報！
M月Dの値動きサクッと確認👇
📉日経平均：XX,XXX.XX円（+X,XXX.XX円）
📉TOPIX：X,XXX.XX（+XX.XX）
▼1日の総まとめと明日の戦略は、今夜の動画で解説します！
フォローしてお待ちください
#日本株 #日経平均 #急騰銘柄`,
    grafic: `以下の形式で【市場データ】（指数、上昇率上位5銘柄、下落率上位5銘柄、業種変動率上位5業種、業種変動率下位5業種 ）を出力してください。
銘柄名は銘柄名一覧表の「銘柄名（正式）」を使用してください。
ただし、銘柄名一覧表にない場合は、ソースの名称もしくはレポートの名称を使用してください。
銘柄名は、ホールディングスはＨＤ、フィナンシャルグループ はＦＧ、グループはＧに変換してください。

【市場データ】
[MARKET]
title\t1分でわかる！今日の株式市場
date\t2026/03/04
timing\t前引け
nikkei_value\t54090.11
nikkei_diff\t-2188.94
nikkei_pct\t-3.89
topix_value\t3611.96
topix_diff\t-160.21
topix_pct\t-4.25

[RISERS]
rank\tname\tpct\tprice\tdiff
1\tTOKYO BASE\t+7.42\t391\t+27
2\tベイカレント\t+6.34\t4529\t+270
3\tニデック\t+6.00\t2402\t+136
4\tギフティ\t+4.74\t995\t+45
5\tメドレー\t+4.32\t1859\t+77

[DECLINERS]
rank\tname\tpct\tprice\tdiff
1\t日鉄鉱業\t-14.82\t3420\t-595
2\tオプトラン\t-13.19\t2752\t-418
3\t大阪チタニウムテクノロジーズ\t-12.92\t2852\t-423
4\t正興電機製作所\t-12.41\t2231\t-316
5\t三井E&S\t-12.28\t6829\t-956

[SECTOR_TOP]
rank\tsector\tpct\tper
1\tその他製品\t-0.71\t18.5
2\tサービス業\t-0.94\t25.1
3\t小売業\t-1.02\t22.8
4\t空運業\t-1.82\t19.4
5\t陸運業\t-2.13\t20.7

[SECTOR_WORST]
rank\tsector\tpct\tper
1\t非鉄金属\t-7.85\t12.3
2\t石油・石炭\t-7.41\t9.8
3\tガラス・土石\t-6.49\t15.6
4\t卸売業\t-6.39\t16.2
5\t銀行業\t-6.31\t14.7`,
  };

  const zenbaStatus = $("zenbaStatus");
  const setZenbaStatus = (kind, msg) => {
    if(!zenbaStatus) return;
    zenbaStatus.classList.remove("ok","err");
    if(kind) zenbaStatus.classList.add(kind);
    zenbaStatus.textContent = msg || "";
  };

  const copyZenba = async (key, btn) => {
    const text = ZENBA_PROMPTS[key];
    try{
      if(!navigator.clipboard || !navigator.clipboard.writeText){
        throw new Error("clipboard API unavailable");
      }
      await navigator.clipboard.writeText(text);
      setZenbaStatus("ok", `コピーしました: ${btn.textContent}`);
    }catch(e){
      // Fallback: textarea + execCommand
      try{
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        setZenbaStatus("ok", `コピーしました: ${btn.textContent}`);
      }catch(e2){
        setZenbaStatus("err", "クリップボードに書き込めませんでした");
      }
    }
  };

  const bindZenba = (id, key) => {
    const b = $(id);
    if(b) b.addEventListener("click", (e) => copyZenba(key, e.currentTarget));
  };
  bindZenba("btnZenbaUrls",   "urls");
  bindZenba("btnZenbaRank",   "rank");
  bindZenba("btnZenbaNotify", "Notify");
  bindZenba("btnZenbaGrafic", "grafic");

  // ---- タブ切替 ----
  const switchTab = (name) => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("is-hidden", p.dataset.tab !== name));
  };
  document.querySelectorAll(".tab-btn").forEach(b => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  // ---- 自動取得タブ ----
  const autoDate = $("autoDate");
  const autoTimingSel = $("autoTiming");
  // 日付は手で書き換えない限り、取得時刻に合わせて自動更新する
  let autoDateFilled = "";
  const applySession = () => {
    const ses = autoSession();
    if(autoDate && (!autoDate.value.trim() || autoDate.value.trim() === autoDateFilled)){
      autoDate.value = ses.date;
      autoDateFilled = ses.date;
    }
    const info = $("autoTimingInfo");
    if(info){
      info.textContent = (autoTimingSel && autoTimingSel.value === "auto") ? `→ ${ses.timing}` : "";
    }
    return ses;
  };
  const currentTiming = () => {
    const ses = applySession();
    const v = autoTimingSel ? autoTimingSel.value : "auto";
    return v === "auto" ? ses.timing : v;
  };
  applySession();
  if(autoTimingSel) autoTimingSel.addEventListener("change", applySession);
  setInterval(applySession, 60*1000); // 開きっぱなしでも表示を追従

  // ブラウザ保存済みの取込辞書があれば優先読込
  autoLoadCustomDict();

  const refreshDictInfo = () => {
    const dictInfo = $("autoDictInfo");
    if(!dictInfo) return;
    dictInfo.textContent = (autoDictReady() && window.MEIGARA_META)
      ? `銘柄辞書：${window.MEIGARA_META.count}銘柄 / 基準日 ${window.MEIGARA_META.date}`
      : "⚠ 銘柄辞書が読み込めていません（meigara-dict.js）";
  };
  refreshDictInfo();

  // 銘柄一覧 Excel/CSV 取込
  const meigaraFile = $("autoMeigaraFile");
  if(meigaraFile) meigaraFile.addEventListener("change", () => autoImportMeigaraCsv(meigaraFile, refreshDictInfo));

  // 画像保存（プレビューと同じPNG出力）
  const autoDownload = $("btnAutoDownload");
  if(autoDownload) autoDownload.addEventListener("click", () => downloadPNG(false));
  const autoDownloadV = $("btnAutoDownloadV");
  if(autoDownloadV) autoDownloadV.addEventListener("click", () => downloadPNG(true, setAutoPostStatus));

  const setAutoStatus = (kind, msg) => {
    const el = $("autoStatus");
    if(!el) return;
    el.classList.remove("ok","err");
    if(kind) el.classList.add(kind);
    el.textContent = msg || "";
  };

  const autoFetch = async () => {
    const btn = $("btnAutoFetch");
    const resultEl = $("autoResult");
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "取得中…";
    setAutoStatus("", "データ取得中…（野村・日経・株探）");
    if(resultEl) resultEl.innerHTML = "";
    if($("autoAsOf")) $("autoAsOf").innerHTML = "";
    try{
      const res = await fetch("/api/fetch-sources", { headers: { "X-MIA-Key": autoKeyGet() } });
      if(res.status === 401){ autoKeyShow(false); throw new Error("合言葉が違うか、入っていません。「設定」タブの合言葉に入れて「保存」してから、もう一度押してください"); }
      if(!res.ok) throw new Error("サーバー応答エラー: " + res.status);
      const data = await res.json();
      const sources = data.sources || [];
      const okN = sources.filter(s => s.ok).length;
      if(resultEl) resultEl.innerHTML = autoRenderSources(sources);
      const asOfEl = $("autoAsOf");
      if(asOfEl) asOfEl.innerHTML = autoAsOfHtml(data.fetchedAt, sources);

      const timing = currentTiming();
      const meta = { date: (autoDate && autoDate.value.trim()) || "", timing };
      const tsv = buildAutoTSV(sources, meta);

      // 入力欄に反映＋即プレビュー
      input.value = tsv;
      const {errs} = renderFromText(tsv, { hires: $("hiresPreview").checked });
      setStatus(errs.length ? "err" : "ok", errs.length ? errs.join(" / ") : "OK");

      // 投稿文も生成
      const postEl = $("autoPostText");
      if(postEl){ postEl.value = buildAutoPost(sources, meta); }

      const errN = sources.length - okN;
      setAutoStatus(errN>0 ? "err" : "ok", errN>0 ? `⚠ 取得完了（${errN}件エラー・下を確認）／入力欄に反映しました` : `✅ 取得・変換完了（${meta.date || autoTodayStr()} ${timing}）。入力欄に反映しました`);
    }catch(e){
      setAutoStatus("err", "❌ " + (e && e.message ? e.message : e));
    }finally{
      btn.disabled = false;
      btn.textContent = label;
    }
  };

  // 合言葉（設定タブ。このブラウザに覚え、保存したときにサーバーで一致するかを確かめる。2026-12-03）
  const keyBtn = $("btnAutoKey");
  if(keyBtn) keyBtn.addEventListener("click", async () => {
    const v = ($("autoKey").value || "").trim();
    try{ if(v) localStorage.setItem(MIA_PREFIX + "key", v); else localStorage.removeItem(MIA_PREFIX + "key"); }catch(e){}
    $("autoKey").value = "";
    if(!v){ autoKeyShow(true); return; }
    const el = $("autoKeyInfo"); if(el) el.textContent = "確かめています…";
    try{
      const res = await fetch("/api/key-check", { method: "POST", headers: { "X-MIA-Key": v } });
      const d = await res.json();
      if(el) el.textContent = d.ok ? `✅ 一致しました（${d.name}）。このブラウザに覚えました` : `❌ ${d.error || "一致しません"}（このブラウザには覚えましたが、このままではデータ取得できません）`;
    }catch(e){ if(el) el.textContent = "保存しました（一致するかは確かめられませんでした）"; }
  });
  autoKeyShow(true);

  // アクセスの記録（MIA_ADMINS の人だけ）
  const logBtn = $("btnAutoLog");
  if(logBtn) logBtn.addEventListener("click", async () => {
    const box = $("autoLog");
    if(box.style.display !== "none" && box.dataset.open === "1"){ box.style.display = "none"; box.dataset.open = ""; return; }
    box.style.display = ""; box.dataset.open = "1"; box.textContent = "読み込み中…";
    try{
      const res = await fetch("/api/access-log?days=14", { headers: { "X-MIA-Key": autoKeyGet() } });
      const d = await res.json();
      if(!d.ok) throw new Error(d.error || ("HTTP " + res.status));
      const rows = d.logs.map(x => `<tr><td>${autoEsc(x.jst)}</td><td>${autoEsc(x.who || "（不明）")}</td><td>${autoEsc(x.op || "")}</td><td>${autoEsc(x.result || "")}${x.reason ? "：" + autoEsc(x.reason) : ""}</td><td>${autoEsc(x.ip)}</td><td>${autoEsc([x.country, x.city].filter(Boolean).join(" "))}</td><td>${autoEsc(x.asn || "")}</td><td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${autoEsc(x.ua)}">${autoEsc(x.ua)}</td></tr>`).join("");
      box.innerHTML = `<div style="font-size:12px;margin:4px 0">直近${d.days}日：${d.logs.length}件（新しい順）</div><div style="overflow-x:auto"><table style="font-size:11px;border-collapse:collapse;width:100%"><tr><th>日時（日本）</th><th>だれ</th><th>操作</th><th>結果</th><th>IP</th><th>場所</th><th>回線</th><th>ブラウザ</th></tr>${rows}</table></div>`;
    }catch(e){ box.textContent = "❌ " + (e && e.message ? e.message : e); }
  });

  const autoBtn = $("btnAutoFetch");
  if(autoBtn) autoBtn.addEventListener("click", autoFetch);

  // 投稿文コピー
  const setAutoPostStatus = (kind, msg) => {
    const el = $("autoPostStatus");
    if(!el) return;
    el.classList.remove("ok","err");
    if(kind) el.classList.add(kind);
    el.textContent = msg || "";
  };
  // 投稿文を「冒頭の1文（1行目）」と「本文（2行目以降）」に分ける（TikTok用）
  const splitPost = () => {
    const lines = normalizeNewlines(($("autoPostText") && $("autoPostText").value) || "").split("\n");
    const i = lines.findIndex(l => l.trim());
    if(i < 0) return {head: "", body: ""};
    return {head: lines[i].trim(), body: lines.slice(i+1).join("\n").trim()};
  };
  const copyPost = async (getText, doneMsg) => {
    const text = getText();
    if(!text.trim()){ setAutoPostStatus("err", "投稿文がありません（先にデータ取得してください）"); return; }
    const execFallback = () => {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.focus(); ta.select();
      const ok = document.execCommand("copy"); ta.remove();
      return ok;
    };
    try{
      if(navigator.clipboard && navigator.clipboard.writeText){
        await navigator.clipboard.writeText(text);
      }else if(!execFallback()){
        throw new Error("execCommand failed");
      }
      setAutoPostStatus("ok", doneMsg);
    }catch(e){
      // クリップボードAPIが拒否されたら execCommand で再試行
      try{
        if(execFallback()) setAutoPostStatus("ok", doneMsg);
        else setAutoPostStatus("err", "コピーに失敗しました。テキストを手動で選択してコピーしてください。");
      }catch(_){
        setAutoPostStatus("err", "コピーに失敗しました。テキストを手動で選択してコピーしてください。");
      }
    }
  };
  const bindCopy = (id, getText, doneMsg) => {
    const b = $(id);
    if(b) b.addEventListener("click", () => copyPost(getText, doneMsg));
  };
  bindCopy("btnAutoPostCopy", () => ($("autoPostText") && $("autoPostText").value) || "", "投稿文をコピーしました");
  bindCopy("btnAutoPostHead", () => splitPost().head, "冒頭の1文をコピーしました");
  bindCopy("btnAutoPostBody", () => splitPost().body, "本文（2行目以降）をコピーしました");

  // ズーム動画（Instagram用）
  const autoReel = $("btnAutoReel");
  if(autoReel) autoReel.addEventListener("click", () => downloadReel(autoReel, setAutoPostStatus, false));
  const autoReelV = $("btnAutoReelV");
  if(autoReelV) autoReelV.addEventListener("click", () => downloadReel(autoReelV, setAutoPostStatus, true));
}

document.addEventListener("DOMContentLoaded", boot);

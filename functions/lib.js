// Pure helpers (unit-testable, no network)
function decode(s) {
  return String(s)
    .replace(/&amp;#39;|&#39;|&apos;/g, "'").replace(/&amp;quot;|&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, " ").trim();
}
function isoToSeconds(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || "");
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}
// youtube-transcript returns offsets in ms on one code path and seconds on another.
function toLines(items, durationSec) {
  if (!items || !items.length) return [];
  const last = items[items.length - 1].offset;
  const scale = last > durationSec * 2 ? 1000 : 1;
  const lines = [];
  let cur = null;
  for (const it of items) {
    const text = decode(it.text);
    if (!text || /^\[.*\]$/.test(text) || /^♪/.test(text)) continue;
    const t = it.offset / scale, end = t + (it.duration || 0) / scale;
    if (cur && cur.es.length + text.length < 62 && t - cur.end < 1.2) { cur.es += " " + text; cur.end = end; }
    else { cur = { t: Math.round(t * 10) / 10, es: text, end }; lines.push(cur); }
  }
  return lines.slice(0, 90).map(({ t, es }) => ({ t, es }));
}
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
module.exports = { decode, isoToSeconds, toLines, shuffle };

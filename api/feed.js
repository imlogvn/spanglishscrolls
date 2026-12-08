// Vercel serverless function (free Hobby plan). Needs env var YOUTUBE_API_KEY.
const { fetchTranscript } = require("youtube-transcript");
const { isoToSeconds, toLines, shuffle } = require("./_lib");

const WEB_KEY = "AIzaSyC1uYi3SHafb-C-YHHdOIvq5S7spZZk_ho"; // public Firebase web key, used only to verify login tokens
const TOPICS = {
  food: ["recetas fáciles", "comida callejera", "cocinando en casa"],
  music: ["canción en español letra", "cantante latino entrevista"],
  travel: ["viajar por México", "viajar por España", "turismo Latinoamérica"],
  comedy: ["comedia en español", "humor latino sketch"],
  sports: ["fútbol resumen español", "deportes en español"],
  news: ["noticias en español", "resumen de noticias hoy"],
  life: ["vlog día a día", "rutina diaria español", "conversación en español"],
  gaming: ["videojuegos en español", "gameplay español"],
  learn: ["español para principiantes", "frases en español", "conversación lenta español"],
};
// Tune these: more videos per load = fewer API searches, but a slower first load.
const PER_LOAD = 10, TRY_PER_LOAD = 14;
const cache = new Map(); // survives while the function instance is warm

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function verify(idToken) {
  if (!idToken) throw new HttpError(401, "Sign in first.");
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) });
  if (!r.ok) throw new HttpError(401, "Invalid login. Sign in again.");
}
async function gget(url) {
  const r = await fetch(url); const j = await r.json();
  if (!r.ok) throw new HttpError(502, `YouTube API: ${j.error?.message || r.status}`);
  return j;
}
async function search(q, key) {
  const before = new Date(Date.now() - Math.random() * 700 * 864e5).toISOString();
  const u = new URL("https://www.googleapis.com/youtube/v3/search");
  Object.entries({ part: "id", type: "video", maxResults: 50, q, relevanceLanguage: "es", videoEmbeddable: "true",
    videoDuration: "short", videoCaption: "closedCaption", safeSearch: "moderate", publishedBefore: before, key })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  return (await gget(u)).items.map((i) => i.id.videoId);
}
async function details(ids, key) {
  const u = new URL("https://www.googleapis.com/youtube/v3/videos");
  Object.entries({ part: "snippet,contentDetails,status", id: ids.join(","), key }).forEach(([k, v]) => u.searchParams.set(k, v));
  return (await gget(u)).items.filter((v) => {
    const lang = (v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || "es").toLowerCase();
    const d = isoToSeconds(v.contentDetails.duration);
    return v.status.embeddable && lang.startsWith("es") && d >= 8 && d <= 240;
  });
}

// Free, keyless translation (unofficial Google endpoint) with MyMemory as fallback.
async function gtx(text) {
  const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "q=" + encodeURIComponent(text) });
  if (!r.ok) throw new Error("gtx " + r.status);
  return (await r.json())[0].map((s) => s[0]).join("");
}
async function myMemory(text) {
  const r = await fetch("https://api.mymemory.translated.net/get?langpair=es|en&q=" + encodeURIComponent(text));
  const j = await r.json(); if (!r.ok || j.responseStatus !== 200) throw new Error("mymemory");
  return j.responseData.translatedText;
}
async function one(text) { try { return (await gtx(text)).trim(); } catch { try { return (await myMemory(text)).trim(); } catch { return ""; } } }
async function translateLines(lines) {
  try {
    const out = (await gtx(lines.join("\n"))).trim().split("\n").map((s) => s.trim());
    if (out.length === lines.length) return out;
  } catch {}
  const res = []; // fallback: line by line, small batches
  for (let i = 0; i < lines.length; i += 8) res.push(...await Promise.all(lines.slice(i, i + 8).map(one)));
  return res;
}

async function build(v) {
  if (cache.has(v.id)) return cache.get(v.id);
  let items;
  try { items = await fetchTranscript(v.id, { lang: "es" }); }
  catch (e) { console.log("transcript fail", v.id, e.message); if (/disabled|No transcripts|not available/i.test(e.message)) cache.set(v.id, null); return null; }
  const lines = toLines(items, isoToSeconds(v.contentDetails.duration));
  if (lines.length < 3) { cache.set(v.id, null); return null; }
  const en = await translateLines(lines.map((l) => l.es));
  const doc = { id: v.id, title: v.snippet.title, lines: lines.map((l, i) => ({ ...l, en: en[i] || "" })) };
  cache.set(v.id, doc); return doc;
}

module.exports = async (req, res) => {
  try {
    if (req.method !== "POST") throw new HttpError(405, "POST only");
    const key = process.env.YOUTUBE_API_KEY;
    if (!key) throw new HttpError(500, "Server is missing YOUTUBE_API_KEY (add it in Vercel > Settings > Environment Variables, then redeploy).");
    await verify((req.headers.authorization || "").replace(/^Bearer /, ""));
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const interests = (body.interests || []).filter((i) => TOPICS[i]).slice(0, 8);
    if (!interests.length) throw new HttpError(400, "Pick at least one interest.");
    const seen = new Set((body.seen || []).slice(-600));
    const q = shuffle(interests.flatMap((i) => TOPICS[i]))[0]; // one search per call keeps the free YouTube quota (~100 searches/day) going
    const ids = (await search(q, key)).filter((id) => !seen.has(id));
    const vids = ids.length ? (await details(ids.slice(0, 50), key)).slice(0, TRY_PER_LOAD) : [];
    const built = await Promise.all(vids.map((v) => build(v).catch((e) => { console.log("build fail", v.id, e.message); return null; })));
    const videos = built.filter(Boolean).slice(0, PER_LOAD).map(({ id, title, lines }) => ({ id, title, lines }));
    res.status(200).json({ videos });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Server error" });
  }
};

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { fetchTranscript } = require("youtube-transcript");
const { isoToSeconds, toLines, shuffle } = require("./lib");

admin.initializeApp();
const db = admin.firestore();
const KEY = defineSecret("GOOGLE_API_KEY");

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

async function gget(url) {
  const r = await fetch(url);
  const j = await r.json();
  if (!r.ok) throw new HttpsError("failed-precondition", `Google API: ${j.error?.message || r.status}`);
  return j;
}

async function searchIds(q, key) {
  const before = new Date(Date.now() - Math.random() * 700 * 864e5).toISOString();
  const u = new URL("https://www.googleapis.com/youtube/v3/search");
  Object.entries({ part: "id", type: "video", maxResults: 15, q, relevanceLanguage: "es", videoEmbeddable: "true",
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

async function translate(texts, key) {
  const out = [];
  for (let i = 0; i < texts.length; i += 100) {
    const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: texts.slice(i, i + 100), source: "es", target: "en", format: "text" }),
    });
    const j = await r.json();
    if (!r.ok) throw new HttpsError("failed-precondition", `Translation API: ${j.error?.message || r.status}`);
    out.push(...j.data.translations.map((t) => t.translatedText));
  }
  return out;
}

async function buildVideo(v, key) {
  const ref = db.collection("videos").doc(v.id);
  const c = await ref.get();
  if (c.exists) return c.data().none ? null : c.data();
  let items;
  try { items = await fetchTranscript(v.id, { lang: "es" }); }
  catch (e) {
    // Only remember permanent "no captions" failures; retry transient ones (rate limits etc.) later.
    if (/disabled|No transcripts|not available/i.test(String(e.message))) await ref.set({ none: true });
    console.log("transcript fail", v.id, e.message);
    return null;
  }
  const lines = toLines(items, isoToSeconds(v.contentDetails.duration));
  if (lines.length < 3) { await ref.set({ none: true }); return null; }
  const en = await translate(lines.map((l) => l.es), key);
  const doc = { id: v.id, title: v.snippet.title, lines: lines.map((l, i) => ({ ...l, en: en[i] })) };
  await ref.set(doc);
  return doc;
}

exports.getFeed = onCall({ secrets: [KEY], timeoutSeconds: 180, memory: "512MiB", maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const key = KEY.value();
  const interests = (req.data?.interests || []).filter((i) => TOPICS[i]).slice(0, 8);
  if (!interests.length) throw new HttpsError("invalid-argument", "Pick at least one interest.");
  const seen = new Set((req.data?.seen || []).slice(-600));
  const out = [];
  for (const q of shuffle(interests.flatMap((i) => TOPICS[i])).slice(0, 5)) {
    if (out.length >= 5) break;
    const ids = (await searchIds(q, key)).filter((id) => !seen.has(id));
    if (!ids.length) continue;
    const vids = (await details(ids, key)).slice(0, 6);
    const built = await Promise.all(vids.map((v) => buildVideo(v, key).catch((e) => { console.log("build fail", v.id, e.message); return null; })));
    for (const b of built) if (b && out.length < 6 && !out.some((o) => o.id === b.id)) out.push({ id: b.id, title: b.title, lines: b.lines });
    ids.forEach((id) => seen.add(id));
  }
  return { videos: out };
});

// scripts/summaries/gemini.mjs <facts.json> <prompt.txt> <out.txt>: the GitHub Actions writer.
// Sends the prompt, the facts and every fetched cam still to Gemini (free tier) and writes the model's text reply,
// which run.sh parses and checks exactly as it does a `claude -p` reply.
// API shape: Interactions API, https://aistudio.google.com/docs/image-understanding (read 2026-12-18).
import { readFileSync, writeFileSync } from "node:fs";
const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash"; // stable Flash with image input (aistudio.google.com/docs/models, 2026-12-18)
const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";

export function buildRequest(facts, prompt) {
  const input = [{ type: "text", text: prompt.replace(/open each image with the Read tool and look at it/, "look at each attached image, which follows its spot id and cam name") },
    { type: "text", text: "FACTS (JSON):\n" + JSON.stringify(facts) }];
  for (const s of facts.spots) for (const c of s.cams || []) {
    if (!c.file) continue;
    input.push({ type: "text", text: `Cam still for spot ${s.id}: ${c.name}` });
    input.push({ type: "image", mime_type: "image/jpeg", data: readFileSync(c.file).toString("base64") });
  }
  return { model: MODEL, input };
}

// Text blocks live in steps[].content[] (docs: SDK reads steps[-1].content[0].text). Walk the reply for any text block.
export function replyText(o) {
  const out = [];
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") { if (v.type === "text" && typeof v.text === "string") out.push(v.text); Object.values(v).forEach(walk); }
  };
  walk(o.steps ?? o.outputs ?? o);
  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [factsPath, promptPath, outPath] = process.argv.slice(2);
  const key = process.env.GEMINI_API_KEY;
  if (!key) { console.error("Missing GEMINI_API_KEY"); process.exit(1); }
  const body = buildRequest(JSON.parse(readFileSync(factsPath)), readFileSync(promptPath, "utf8"));
  let r;
  for (let i = 0; i < 3; i++) {
    r = await fetch(URL, { method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json", "Api-Revision": "2026-05-20" }, body: JSON.stringify(body) });
    if (r.status !== 429 && r.status < 500) break;
    await new Promise((ok) => setTimeout(ok, 20000 * (i + 1)));
  }
  const raw = await r.text();
  if (!r.ok) { console.error(`gemini ${r.status}: ${raw.slice(0, 500)}`); process.exit(1); }
  const text = replyText(JSON.parse(raw));
  if (!text) { console.error("gemini: no text in reply: " + raw.slice(0, 500)); process.exit(1); }
  writeFileSync(outPath, text);
}

import express from "express";
import axios from "axios";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import CryptoJS from "crypto-js";
import fs from "fs";

dotenv.config();
const app = express();
app.use(express.json());
app.use(cors({ origin: true }));
app.use(helmet());
app.use(morgan("tiny"));
app.use(rateLimit({ windowMs: 60_000, max: 120 }));

// ----- Privacy-first: minimal data + simple AES at rest (demo) -----
const ENC_KEY = process.env.ENC_KEY || "change-me-32-bytes-change-me";
const storePath = "./analytics.json";
let analytics = { symptoms: 0, vaccines: 0, escalations: 0 };
if (fs.existsSync(storePath)) {
  try { analytics = JSON.parse(fs.readFileSync(storePath, "utf8")); } catch {}
}
const persist = () => fs.writeFileSync(storePath, JSON.stringify(analytics));

// ----- Mock FHIR data -----
const fhir = JSON.parse(fs.readFileSync("./fhirMock.json","utf8"));

// ----- Helpers -----
const rasaUrl = process.env.RASA_URL || "http://localhost:5005/webhooks/rest/webhook";
const translate = async (text, from, to) => {
  // Hook to Google/Microsoft/HF if you have keys; for demo we pass-through.
  return text;
};
const redactPII = s => s.replace(/\b\d{10}\b/g,"[phone]").replace(/\b\d{4}-\d{2}-\d{2}\b/g,"[dob]");

// ----- Web chat endpoint -----
app.post("/chat", async (req, res) => {
  try {
    const { message, lang = "en", consent = false } = req.body || {};
    const mClean = redactPII(String(message||"").slice(0,500));
    const toEn = await translate(mClean, lang, "en");

    // Send to Rasa
    const bot = await axios.post(rasaUrl, { sender: "web", message: toEn }, { timeout: 8000 })
      .then(r => r.data).catch(() => [{ text: "Service unavailable" }]);

    let reply = (bot[0]?.text || "…").slice(0,1200);

    // If Rasa asked to check vaccine schedule, handle here (mock FHIR)
    if (/VACCINE_CHECK:(\d{4}-\d{2}-\d{2})/.test(reply)) {
      const dob = RegExp.$1;
      const next = fhir.nextDoseExample; // very simple mock
      analytics.vaccines++;
      reply = `✅ Next vaccine due in ${next.inDays} days (${next.name}).`;
    }
    if (/ESCALATE:(\d{6})/.test(reply)) { analytics.escalations++; reply = `📞 Call center: 104. Nearest worker (PIN ${RegExp.$1}): ${fhir.nearestWorker}.`; }
    if (/SYMPTOM_TRIAGE/.test(reply)) { analytics.symptoms++; reply = `🩺 Based on what you said, rest, hydrate, and seek care if red-flag symptoms appear (breathlessness, chest pain, confusion, SpO2<95%).`; }

    // Translate back (demo pass-through)
    const back = await translate(reply, "en", lang);

    // If consented, encrypt + (optionally) store minimal usage record
    if (consent) {
      const cipher = CryptoJS.AES.encrypt(JSON.stringify({ t: Date.now(), lang }), ENC_KEY).toString();
      // In a real system, store to DB; here we discard the ciphertext (demo of encryption).
      void cipher;
    }
    persist();
    res.json({ reply: back, kpis: analytics });
  } catch (e) {
    res.json({ reply: "Something went wrong." });
  }
});

// ----- Simple analytics read (for dashboard widgets) -----
app.get("/analytics", (req,res)=> res.json(analytics));

// ----- Twilio webhooks (SMS/WhatsApp low-bandwidth flow) -----
app.post("/twilio/sms", express.urlencoded({ extended: false }), async (req,res)=>{
  const body = (req.body.Body||"").trim();
  // short-code menu
  let out = "1=Symptoms 2=Vaccine 9=Help";
  if (body==="1") out = "Reply with symptoms, e.g., 'fever 3 days cough'";
  else if (body==="2") out = "Send DOB as YYYY-MM-DD";
  else if (/^\d{4}-\d{2}-\d{2}$/.test(body)) out = "Next vaccine due in 14 days (Td).";
  res.type("text/xml").send(`<Response><Message>${out}</Message></Response>`);
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, ()=> console.log("Backend on http://localhost:"+PORT));

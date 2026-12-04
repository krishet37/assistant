// Hindi / English / Hinglish, both ways.
//
//   IN:  detect() tells which one a message, email or transcript is in, and
//        normalizeCommand() lets you type Friday's commands in Hinglish or Hindi
//        ("kya pending hai", "mujhe kisse kya milna hai", "मेरा दिन").
//   OUT: replyLanguage() picks the language Friday answers in, and instruction()
//        is the line every model prompt gets so summaries, drafts and chat come
//        back in that language.
//
// Preference: FRIDAY_LANG=auto|en|hi|hinglish (or the command "language hinglish").
// "auto" (the default) answers in the language you wrote in; email drafts follow
// the language of the email being answered.

const DEVANAGARI = /[ऀ-ॿ]/g;
const LATIN_WORD = /[a-z]+/gi;
const HINGLISH = new Set(
  ("hai hain ka ki ke ko se mein nahi nahin nai kya kar karna karo karenge karunga karungi kardo kardena bhej bhejo bhejna bhejdo dena dedo " +
    "lena hoga hogi tha thi aur bhi toh abhi kal aaj kab kaun kyun kyu haan ji yaar accha acha theek thik sab kuch wala wali chahiye batao bata " +
    "dekh dekho matlab sahi jaldi pehle baad mujhe humein hum hume aap tum unko usko isko iska uska mera meri tera apna apni raha rahi rahe " +
    "gaya gayi diya liya bolo bola kaha kaise kitna kitne waise vaise lekin magar phir fir bas tak wahi yahi kaafi bahut thoda zyada " +
    "karke krna krdo bhai sir ji milna milega dekhna samjha samajh pata")
    .split(" ")
);

// detect(text) -> "hi" | "hinglish" | "en"
function detect(text) {
  const s = String(text || "");
  if (!s.trim()) return "en";
  const deva = (s.match(DEVANAGARI) || []).length;
  const letters = (s.match(/\p{L}/gu) || []).length || 1;
  if (deva / letters > 0.3) return "hi";
  const words = (s.toLowerCase().match(LATIN_WORD) || []);
  if (!words.length) return deva ? "hi" : "en";
  const hits = words.filter((w) => HINGLISH.has(w)).length;
  if (hits >= 2 && hits / words.length >= 0.12) return "hinglish";
  if (hits >= 1 && words.length <= 4) return "hinglish";
  return "en";
}

function preference(env = process.env) {
  let p = (env.FRIDAY_LANG || "").toLowerCase();
  if (!p) { try { p = String(require("./profile").load().language || "").toLowerCase(); } catch {} }
  return ["en", "hi", "hinglish"].includes(p) ? p : "auto";
}

// The language Friday should answer in for a message/email/transcript.
function replyLanguage(inputText, env = process.env) {
  const p = preference(env);
  return p === "auto" ? detect(inputText) : p;
}

const NAMES = { en: "English", hi: "Hindi", hinglish: "Hinglish" };

function instruction(lang) {
  switch (lang) {
    case "hi":
      return "Write your answer in Hindi (Devanagari script). Keep names, company names, product names, numbers and dates exactly as given.";
    case "hinglish":
      return "Write your answer in Hinglish: natural Hindi-English mix in Roman (Latin) script, the way Indian colleagues write on email and WhatsApp (e.g. \"Kal tak deck bhej dena, client review Friday ko hai\"). Keep business terms, names and dates in English.";
    default:
      return "Write your answer in English.";
  }
}

// Every model prompt that reads human text should also understand code-mixed input.
const UNDERSTAND =
  "The input may be in English, Hindi (Devanagari) or Hinglish (Hindi written in Roman script, mixed with English). Understand all three. " +
  "Hinglish cues: \"main kar dunga\" = I will do it; \"tum bhej dena\" = you send it; \"kal tak\" = by tomorrow; \"parso\" = day after tomorrow.";

// Hinglish / Hindi phrasings of Friday's commands -> the English command.
// Only whole-message matches, so normal chat is never rewritten.
const COMMANDS = [
  [/^(kya|kya kya) (pending|baaki|baki) hai\??$|^(pending|baaki) (kya|kaam) (hai|hain)\??$|^क्या बाकी है\??$/i, "followups"],
  [/^(mujhe|maine) (kya|kya kya) (karna|dena) hai\??$|^mere (kaam|pending)\??$|^मुझे क्या करना है\??$/i, "i owe"],
  [/^(mujhe )?(kisse|kis se|kaun) (kya )?(milna|dena) hai\??$|^kaun mujhe (kya )?dega\??$|^(log|sab) mujhe kya (de rahe|denge)\??$|^मुझे किससे क्या मिलना है\??$/i, "owed to me"],
  [/^(mera|aaj ka) (din|plan)\??$|^aaj kya hai\??$|^मेरा दिन$/i, "my day"],
  [/^dashboard( dikhao| kholo| khol do)?$|^डैशबोर्ड( दिखाओ)?$/i, "dashboard"],
  [/^(mail|email|inbox) (dekho|check karo|sync karo|update karo)$|^मेल देखो$/i, "mail sync"],
  [/^(kis|kisko) (mail|email) ka (reply|jawab) (dena|karna) hai\??$|^reply (pending|baaki)\??$/i, "mail needs reply"],
  [/^meeting (sun(o|na)|record karo|shuru karo)$|^मीटिंग सुनो$/i, "hear meeting"],
  [/^(meeting ka )?(summary|saransh) (banao|do)$|^minutes banao$/i, "minutes"],
  [/^(meri )?(aadatein|aadat|habits)( dikhao)?$/i, "habits"],
  [/^(madad|help karo|kya kya kar sakte ho\??)$|^मदद$/i, "help"],
];

function normalizeCommand(message) {
  const s = String(message || "").trim();
  for (const [re, cmd] of COMMANDS) if (re.test(s)) return cmd;
  // "minutes banao <file>" / "summary banao <file>"
  const m = s.match(/^(?:meeting ka )?(?:summary|minutes) banao\s+(.+)$/i);
  if (m) return "minutes " + m[1];
  return s;
}

module.exports = { detect, preference, replyLanguage, instruction, normalizeCommand, NAMES, UNDERSTAND };

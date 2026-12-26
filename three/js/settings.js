// The settings every page shares: names on or off, language, quality, the skin tone of the two people. Pure: no DOM; the storage is handed in.
// A setting nobody has chosen yet reads null (language: ''), and each page then keeps its own first look.
export const KEY = 'anatomy.settings.v1';
export const LANGS = ['en', 'de', 'fr', 'es', 'it', 'ja', 'pt'];
export const TONES = ['light', 'medium', 'dark']; // the names dressPerson in skin.js knows
const RULES = {
  names: v => v === true || v === false || v === null,
  lang: v => v === '' || LANGS.includes(v),
  quality: v => v === 0 || v === 1 || v === 2 || v === null,
  tone: v => v === null || TONES.includes(v),
};
const EMPTY = { names: null, lang: '', quality: null, tone: null };

export function createSettings(storage, { key = KEY } = {}) {
  const read = () => {
    const out = { ...EMPTY };
    try { const s = JSON.parse(storage.getItem(key)); if (s && typeof s === 'object') for (const k in RULES) if (k in s && RULES[k](s[k])) out[k] = s[k]; } catch {}
    return out;
  };
  let now = read(), problem = null; const heard = new Set();
  const tell = (name, value) => { for (const f of [...heard]) try { f(name, value); } catch {} };
  return {
    get names() { return now.names; }, get lang() { return now.lang; }, get quality() { return now.quality; }, get tone() { return now.tone; },
    get problem() { return problem; },                       // 'blocked' when the phone would not keep it; the choice still holds until the page closes
    all: () => ({ ...now }),
    // what a page should use: the student's choice, or the page's own first look
    value: (name, fallback) => now[name] === null || now[name] === '' ? fallback : now[name],
    set(name, value) {
      if (!RULES[name] || !RULES[name](value)) return false;
      if (now[name] === value) return true;
      now = { ...now, [name]: value };
      try { storage.setItem(key, JSON.stringify(now)); problem = null; } catch { problem = 'blocked'; }
      tell(name, value); return true;
    },
    // another tab, or another page of the app, changed it
    refresh() { const was = now; now = read(); for (const k in RULES) if (was[k] !== now[k]) tell(k, now[k]); },
    on(f) { heard.add(f); return () => heard.delete(f); },
  };
}

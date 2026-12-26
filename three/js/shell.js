// What every page of the app shares: the icons, the top bar with its one back button, and the one Settings sheet
// (names on or off, language, quality, and the skin tone on pages that show a person). The look is in css/app.css. The stored values are in settings.js.
import { createSettings, KEY, LANGS as CODES, TONES } from './settings.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = (() => { try { const s = window.localStorage; s.getItem(KEY); return s; } catch { return { getItem: () => null, setItem() { throw new Error('blocked'); } }; } })();
export const settings = createSettings(store);

// ---------- icons: one drawing per action, the same on every page ----------
export const PATHS = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  gear: 'M18.4 10.3L20.9 10.5L20.9 13.5L18.4 13.7L17.7 15.3L19.3 17.2L17.2 19.3L15.3 17.7L13.7 18.4L13.5 20.9L10.5 20.9L10.3 18.4L8.7 17.7L6.8 19.3L4.7 17.2L6.3 15.3L5.6 13.7L3.1 13.5L3.1 10.5L5.6 10.3L6.3 8.7L4.7 6.8L6.8 4.7L8.7 6.3L10.3 5.6L10.5 3.1L13.5 3.1L13.7 5.6L15.3 6.3L17.2 4.7L19.3 6.8L17.7 8.7zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z',
  help: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM9.7 9.5a2.4 2.4 0 114 1.8c-1 .8-1.7 1.3-1.7 2.4M12 16.8v.1',
  names: 'M4 5h8l8 8-7 7-9-8zM8 8.8v.1', reset: 'M5 5v5h5M5.5 10A7.5 7.5 0 1112 19.5', find: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20.5 20.5',
  info: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 11v5.5M12 7.6v.1', flip: 'M8 4L4.5 7.5 8 11M4.5 7.5H15M16 13l3.5 3.5L16 20M19.5 16.5H9',
  eye: 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12zM12 9.3a2.7 2.7 0 100 5.4 2.7 2.7 0 000-5.4z',
  room: 'M12 3.5l7 4v8l-7 4-7-4v-8zM5 7.5l7 4 7-4M12 11.5v8', slice: 'M4 17.5L16.5 5c1.7 1.8 1.7 4.2 0 6L10 17.5zM4 20.5h16',
  globe: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM3.5 12h17M12 3.5c2.4 2.3 3.7 5.2 3.7 8.5s-1.3 6.2-3.7 8.5c-2.4-2.3-3.7-5.2-3.7-8.5s1.3-6.2 3.7-8.5z', sharp: 'M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2-2.2 6.3-2.2-6.3-6.3-2.200 6.3-2.200z',
  person: 'M12 3.8a3.8 3.8 0 100 7.6 3.8 3.8 0 000-7.6zM4.6 20.2c.7-4 3.4-6 7.4-6s6.7 2 7.4 6',
  // which camera a thing uses
  nocam: 'M4 7.5h3l1.5-2h7l1.5 2h3v11H4zM12 10a3.2 3.2 0 100 6.4 3.2 3.2 0 000-6.4zM3.5 3.5l17 17', cam: 'M4 7.5h3l1.5-2h7l1.5 2h3v11H4zM12 10a3.2 3.2 0 100 6.4 3.2 3.2 0 000-6.4z',
  selfie: 'M7 3.5h10v17H7zM12 8.2a2 2 0 100 4 2 2 0 000-4zM8.8 16.6c.5-1.6 1.7-2.4 3.2-2.4s2.7.8 3.2 2.4',
  hand: 'M8 13V6.2a1.3 1.3 0 012.6 0V11M10.6 11V4.8a1.3 1.3 0 012.6 0V11M13.2 11V5.8a1.3 1.3 0 012.6 0V12M15.8 12V8.3a1.3 1.3 0 012.6 0V14c0 3.6-2.2 6.5-5.6 6.5-2.6 0-4-1-5.3-3L5 13.6a1.3 1.3 0 012.2-1.3L8 13.5',
};
const DOTS = '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g>';
export const icon = (n, cls = '') => `<svg class="i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${n === 'more' ? DOTS : `<path d="${PATHS[n] || ''}"/>`}</svg>`;

// ---------- the shell's own few words, in the seven languages of the cutting pages ----------
export const LANGS = [['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'], ['ja', '日本語'], ['pt', 'Português (Brasil)']];
const W = {
  en: { back: 'Back', settings: 'Settings', close: 'Close', done: 'Done', help: 'Help', names: 'Names', namesSub: 'Name tags on the parts', quality: 'Quality', q0: 'Fast', q1: 'Balanced', q2: 'Smooth', qualitySub: 'Smooth looks finer, Fast saves battery', tone: 'Skin tone', toneSub: 'For the man and the woman', light: 'Light', medium: 'Medium', dark: 'Dark', language: 'Language', auto: 'Same as this phone', langNote: 'Only the cutting pages are translated so far. Everything else stays in English.', kept: 'These are used on every page.', blocked: 'This phone would not save the choice, so it lasts until you close the page.' },
  de: { back: 'Zurück', settings: 'Einstellungen', close: 'Schließen', done: 'Fertig', help: 'Hilfe', names: 'Namen', namesSub: 'Namensschilder an den Teilen', quality: 'Qualität', q0: 'Schnell', q1: 'Mittel', q2: 'Fein', qualitySub: 'Fein sieht besser aus, Schnell spart Akku', tone: 'Hautton', toneSub: 'Für den Mann und die Frau', light: 'Hell', medium: 'Mittel', dark: 'Dunkel', language: 'Sprache', auto: 'Wie dieses Telefon', langNote: 'Bisher sind nur die Schnitt-Seiten übersetzt. Alles andere bleibt auf Englisch.', kept: 'Diese gelten auf jeder Seite.', blocked: 'Dieses Telefon hat die Wahl nicht gespeichert. Sie gilt, bis du die Seite schließt.' },
  fr: { back: 'Retour', settings: 'Réglages', close: 'Fermer', done: 'OK', help: 'Aide', names: 'Noms', namesSub: 'Étiquettes de nom sur les parties', quality: 'Qualité', q0: 'Rapide', q1: 'Équilibré', q2: 'Fin', qualitySub: 'Fin est plus beau, Rapide économise la batterie', tone: 'Teint', toneSub: 'Pour l’homme et la femme', light: 'Clair', medium: 'Moyen', dark: 'Foncé', language: 'Langue', auto: 'Comme ce téléphone', langNote: 'Pour l’instant, seules les pages de coupe sont traduites. Le reste est en anglais.', kept: 'Ces réglages valent pour toutes les pages.', blocked: 'Ce téléphone n’a pas enregistré ce choix. Il vaut jusqu’à la fermeture de la page.' },
  es: { back: 'Atrás', settings: 'Ajustes', close: 'Cerrar', done: 'Listo', help: 'Ayuda', names: 'Nombres', namesSub: 'Etiquetas con el nombre de las partes', quality: 'Calidad', q0: 'Rápida', q1: 'Media', q2: 'Fina', qualitySub: 'Fina se ve mejor, Rápida ahorra batería', tone: 'Tono de piel', toneSub: 'Para el hombre y la mujer', light: 'Claro', medium: 'Medio', dark: 'Oscuro', language: 'Idioma', auto: 'Igual que este teléfono', langNote: 'Por ahora solo están traducidas las páginas de corte. Lo demás sigue en inglés.', kept: 'Se usan en todas las páginas.', blocked: 'Este teléfono no guardó la elección. Dura hasta que cierres la página.' },
  it: { back: 'Indietro', settings: 'Impostazioni', close: 'Chiudi', done: 'Fine', help: 'Aiuto', names: 'Nomi', namesSub: 'Etichette con i nomi delle parti', quality: 'Qualità', q0: 'Veloce', q1: 'Media', q2: 'Fine', qualitySub: 'Fine è più bella, Veloce risparmia batteria', tone: 'Colore della pelle', toneSub: 'Per l’uomo e la donna', light: 'Chiaro', medium: 'Medio', dark: 'Scuro', language: 'Lingua', auto: 'Come questo telefono', langNote: 'Per ora sono tradotte solo le pagine di taglio. Il resto rimane in inglese.', kept: 'Valgono in ogni pagina.', blocked: 'Questo telefono non ha salvato la scelta. Vale finché non chiudi la pagina.' },
  ja: { back: '戻る', settings: '設定', close: '閉じる', done: '完了', help: 'ヘルプ', names: '名前', namesSub: '部位の名前ラベル', quality: '画質', q0: '速い', q1: '標準', q2: 'なめらか', qualitySub: '「なめらか」はきれい、「速い」は電池を節約', tone: '肌の色', toneSub: '男性と女性のモデルの肌', light: '明るい', medium: 'ふつう', dark: '濃い', language: '言語', auto: 'この電話と同じ', langNote: '今のところ翻訳されているのは断面のページだけです。ほかは英語のままです。', kept: 'どのページでも同じ設定が使われます。', blocked: 'この電話では選択を保存できませんでした。ページを閉じるまで有効です。' },
  pt: { back: 'Voltar', settings: 'Ajustes', close: 'Fechar', done: 'Pronto', help: 'Ajuda', names: 'Nomes', namesSub: 'Etiquetas com o nome das partes', quality: 'Qualidade', q0: 'Rápida', q1: 'Média', q2: 'Fina', qualitySub: 'Fina é mais bonita, Rápida poupa bateria', tone: 'Tom de pele', toneSub: 'Para o homem e a mulher', light: 'Claro', medium: 'Médio', dark: 'Escuro', language: 'Idioma', auto: 'Igual a este telefone', langNote: 'Por enquanto, só as páginas de corte estão traduzidas. O resto continua em inglês.', kept: 'Valem em todas as páginas.', blocked: 'Este telefone não guardou a escolha. Ela vale até você fechar a página.' },
};
const asked = new URLSearchParams(location.search);
// the language in use: ?lang= for a check, then the student's choice, then the phone's
export const lang = () => { const l = String(asked.get('lang') || settings.lang || navigator.language || 'en').slice(0, 2).toLowerCase(); return CODES.includes(l) ? l : 'en'; };
export const tr = k => W[lang()][k] ?? W.en[k] ?? k;

// ---------- where "back" goes: one level up. A page goes to its choice on the home, a choice goes to the home ----------
const CHOICES = ['viewer', 'ar', 'hands'];
const OF = { 'view.html': 'viewer', 'section.html': 'viewer', 'ar.html': 'ar', 'xray.html': 'ar', 'both.html': 'hands', 'hands.html': 'hands', 'air.html': 'hands', 'hand.html': 'hands' };
// a page that two choices open (cutting, on the screen or in the room) is told which one by ?from=
export const choice = () => { const f = asked.get('from'); return CHOICES.includes(f) ? f : OF[location.pathname.split('/').pop()] || ''; };
export const upHref = () => { const c = choice(); return c ? './#' + c : './'; };

// The pieces of the top bar. Every page builds <header class="top"> from these, in this order:
// the back button, the page's name (or its own middle), the page's own buttons, the settings button.
export const upLink = (href = upHref()) => `<a class="sq up" href="${esc(href)}" aria-label="${esc(tr('back'))}" data-w="back">${icon('back')}</a>`;
export const gearButton = () => `<button class="sq" type="button" data-shell="settings" aria-label="${esc(tr('settings'))}" data-w="settings" aria-haspopup="dialog">${icon('gear')}</button>`;
export const top = ({ title = '', actions = '', gear = true, up = true } = {}) => `<header class="top">${up ? upLink() : ''}${title ? `<h1 class="name">${esc(title)}</h1>` : ''}${actions}${gear ? gearButton() : ''}</header>`;

// ---------- the one Settings sheet ----------
// A page says what its first look is and how to change it while it runs:
//   page({ names: { first: true, set(on) {} }, quality: { first: 1, set(q) {} }, lang: { set(code) {} }, tone: { set(t) {} }, more: { label: 'Cutting', open() {} } })
// The row "Skin tone" shows only on a page that hands in `tone` (page({ tone: null }) takes it away again); use.tone() is 'light', 'medium' or 'dark'.
// set() is called whenever the shared value changes, whoever changed it, so it must be safe to call twice with the same value.
// The page's own Names button keeps working: it changes the page and calls settings.set('names', on) so the choice is remembered.
const hooks = { names: null, quality: null, lang: null, tone: null, more: null };
export function page(h = {}) {
  Object.assign(hooks, h);
  return { names: () => settings.value('names', hooks.names?.first ?? true), quality: () => settings.value('quality', hooks.quality?.first ?? 1), tone: () => settings.value('tone', hooks.tone?.first ?? 'medium'), lang };
}
settings.on((name, value) => {
  if (name === 'lang') { relabel(); hooks.lang?.set(lang()); }
  else if (value !== null) hooks[name]?.set(value);
  if (sheet?.open) draw();
});
addEventListener('storage', e => { if (e.key === KEY || e.key === null) settings.refresh(); });
addEventListener('pageshow', e => { if (e.persisted) settings.refresh(); });
const relabel = () => { for (const n of document.querySelectorAll('[data-w]')) n.setAttribute('aria-label', tr(n.dataset.w)); };

let sheet = null, opener = null;
function draw() {
  const names = settings.value('names', hooks.names?.first ?? true), quality = settings.value('quality', hooks.quality?.first ?? 1), tone = settings.value('tone', hooks.tone?.first ?? 'medium'), keep = document.activeElement?.dataset?.k;
  sheet.setAttribute('aria-label', tr('settings')); sheet.lang = lang();
  sheet.innerHTML = `<div class="set-head"><h2>${esc(tr('settings'))}</h2><button class="sq" type="button" data-k="close" aria-label="${esc(tr('close'))}">${icon('close')}</button></div>
    <button class="set-row" type="button" role="switch" aria-checked="${names}" data-k="names">${icon('names')}<span><b>${esc(tr('names'))}</b><small>${esc(tr('namesSub'))}</small></span><i class="set-sw"></i></button>
    ${hooks.tone ? `<div class="set-row">${icon('person')}<span><b id="set-t">${esc(tr('tone'))}</b><small>${esc(tr('toneSub'))}</small></span></div>
    <div class="set-seg" role="group" aria-labelledby="set-t">${TONES.map(t => `<button type="button" data-k="t-${t}" aria-pressed="${tone === t}"><i class="set-dot ${t}"></i>${esc(tr(t))}</button>`).join('')}</div>` : ''}
    <div class="set-row" role="group" aria-labelledby="set-q">${icon('sharp')}<span><b id="set-q">${esc(tr('quality'))}</b><small>${esc(tr('qualitySub'))}</small></span></div>
    <div class="set-seg">${[0, 1, 2].map(q => `<button type="button" data-k="q${q}" aria-pressed="${quality === q}">${esc(tr('q' + q))}</button>`).join('')}</div>
    <label class="set-row" for="set-lang">${icon('globe')}<span><b>${esc(tr('language'))}</b><small>${esc(tr('langNote'))}</small></span></label>
    <select id="set-lang" class="set-pick" data-k="lang"><option value="">${esc(tr('auto'))}</option>${LANGS.map(([c, n]) => `<option value="${c}"${settings.lang === c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
    ${hooks.more ? `<button class="set-row set-more" type="button" data-k="more">${icon('gear')}<span><b>${esc(hooks.more.label)}</b></span>${icon('next')}</button>` : ''}
    <p class="set-note">${esc(tr(settings.problem ? 'blocked' : 'kept'))}</p>`;
  if (keep) sheet.querySelector(`[data-k="${keep}"]`)?.focus();
}
export function openSettings() {
  if (!sheet) {
    sheet = document.createElement('dialog'); sheet.id = 'settings'; sheet.className = 'set'; document.body.append(sheet);
    sheet.addEventListener('click', e => {
      if (e.target === sheet) return closeSettings();                       // a tap beside the sheet
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
      if (k === 'close') closeSettings();
      else if (k === 'names') settings.set('names', !settings.value('names', hooks.names?.first ?? true));
      else if (/^q[012]$/.test(k)) settings.set('quality', +k[1]);
      else if (k.startsWith('t-')) settings.set('tone', k.slice(2));
      else if (k === 'more') { closeSettings(); hooks.more.open(); }
    });
    sheet.addEventListener('change', e => { if (e.target.dataset.k === 'lang') settings.set('lang', e.target.value); });
    sheet.addEventListener('keydown', e => e.stopPropagation());             // Escape closes the sheet, not the page under it
    sheet.addEventListener('close', () => { document.documentElement.classList.remove('set-open'); const o = opener; opener = null; o?.focus?.({ preventScroll: true }); });
  }
  if (sheet.open) return;
  opener = document.activeElement; draw(); document.documentElement.classList.add('set-open');
  if (sheet.showModal) sheet.showModal(); else sheet.setAttribute('open', '');
}
export function closeSettings() { if (!sheet?.open) return; if (sheet.close) sheet.close(); else { sheet.removeAttribute('open'); sheet.dispatchEvent(new Event('close')); } }
document.addEventListener('click', e => { if (e.target.closest?.('[data-shell=settings]')) { e.preventDefault(); openSettings(); } });

// "New" on a button of the home: it stands there until this student has opened the page behind it. The home (index.html) asks and writes, all.html writes. No page is touched here.
//   <a href="view.html" data-new="13">   the number is the build that brought the newest thing behind this button
// The phone remembers for each page the build it was last opened in. So something new in a later build makes the button say New again, also for someone who knows the page.
export const BUILD = 13;
const key = href => 'anatomy.opened.' + new URL(href, 'http://home/').pathname.split('/').pop(), saved = () => globalThis.localStorage; // asking for it can already fail, so only inside a try
const build = note => note === '1' ? 12 : /^\d+$/.test(note ?? '') ? +note : 0; // up to build 12 the note was a plain 1
export function isNew(href, since, store) { let note = null; try { note = (store || saved()).getItem(key(href)); } catch {} return build(note) < +since; }
export function opened(href, store) { try { (store || saved()).setItem(key(href), String(BUILD)); } catch {} }

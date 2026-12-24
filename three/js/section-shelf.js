// Keeps the student's own scans on this phone (IndexedDB). Two drawers: the small facts with a preview picture, and the big
// cubes, so the list opens fast. If the phone will not keep something (blocked, private, full) the scan stays in memory until
// the page closes, and the caller is told why: 'blocked' or 'full'. Nothing here ever leaves the phone.
const NAME = 'ar-cards-sections', FACTS = 'facts', CUBES = 'cubes';
const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finish = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error || new Error('stopped')); });
const why = e => /quota|full|space/i.test((e?.name || '') + (e?.message || '')) ? 'full' : 'blocked';
const facts = s => { const { ct, mr, label, ...f } = s; return f; };

export function createShelf() {
  const memory = new Map(); let db = null, opening = null, blocked = false, lost = false, safe = null; // safe: did the phone promise to keep it? null = not asked yet
  const open = () => opening ||= new Promise(ok => {
    const give = d => { blocked = !d; if (d) lost = false; db = d; ok(d); }; let r; const slow = setTimeout(() => give(null), 6000); // some browsers never answer when storage is off
    try { r = indexedDB.open(NAME, 1); } catch { clearTimeout(slow); return give(null); }
    r.onupgradeneeded = () => { r.result.createObjectStore(FACTS, { keyPath: 'id' }); r.result.createObjectStore(CUBES, { keyPath: 'id' }); };
    r.onsuccess = () => { clearTimeout(slow); const d = r.result, dead = () => { if (db === d) { db = null; opening = null; } }; d.onclose = dead; d.onversionchange = () => { d.close(); dead(); }; give(d); }; r.onerror = r.onblocked = () => { clearTimeout(slow); give(null); };
  });
  // Safari can drop the connection while the page is in the background. Then: open it once more and do the same thing again.
  const again = async job => { try { const r = await job(); lost = false; return r; } catch (e) { if (db && !/InvalidState|Unknown|Abort/.test(e?.name)) throw e; db?.close?.(); db = null; opening = null; if (await open()) try { return await job(); } catch { /* still dead */ } lost = true; throw e; } };
  return {
    get blocked() { return blocked; }, get lost() { return lost; }, get safe() { return safe; },
    async list() {
      let kept = []; if (await open()) try { kept = await again(() => wait(db.transaction(FACTS).objectStore(FACTS).getAll())); blocked = false; } catch { blocked = true; } if (kept.length && safe === null) try { safe = await navigator.storage.persisted(); } catch { /* it does not say */ }
      return [...kept.filter(f => !memory.has(f.id)).map(f => ({ ...f, kept: true })), ...[...memory.values()].map(s => ({ ...facts(s), kept: false }))].filter(f => f && Array.isArray(f.dims) && f.dims.length === 3 && Array.isArray(f.origin));
    },
    // -> null when it is safely kept, else 'full' or 'blocked' (it is then held in memory)
    async put(scan) {
      await open(); if (!db) { memory.set(scan.id, scan); return 'blocked'; }
      try {
        await again(async () => { const t = db.transaction([FACTS, CUBES], 'readwrite'), end = finish(t); t.objectStore(FACTS).put(facts(scan)); t.objectStore(CUBES).put({ id: scan.id, ct: scan.ct || null, mr: scan.mr || null }); await end; }); memory.delete(scan.id);
        try { safe = await Promise.race([navigator.storage.persist(), new Promise(ok => setTimeout(ok, 1500, false))]); } catch { /* it does not say */ } return null;
      }
      catch (e) { memory.set(scan.id, scan); return why(e); }
    },
    async note(id, change) { // change the small facts only
      if (memory.has(id)) { Object.assign(memory.get(id), change); return true; } await open(); if (!db) return false;
      try { return await again(async () => { const t = db.transaction(FACTS, 'readwrite'), s = t.objectStore(FACTS), end = finish(t), f = await wait(s.get(id)); if (f) s.put({ ...f, ...change }); await end; return !!f; }); } catch { return false; }
    },
    async get(id) { // the whole scan, or null
      if (memory.has(id)) return memory.get(id); await open(); if (!db) return null; const [f, c] = await again(() => { const t = db.transaction([FACTS, CUBES]); return Promise.all([wait(t.objectStore(FACTS).get(id)), wait(t.objectStore(CUBES).get(id))]); });
      const n = f && f.dims[0] * f.dims[1] * f.dims[2]; return f && c && (c.ct || c.mr) && [c.ct, c.mr].every(p => !p || p.length === n) ? { ...f, ct: c.ct, mr: c.mr, label: null } : null;
    },
    async remove(id) { memory.delete(id); await open(); if (!db) return true; try { return await again(async () => { const t = db.transaction([FACTS, CUBES], 'readwrite'), end = finish(t); t.objectStore(FACTS).delete(id); t.objectStore(CUBES).delete(id); await end; return true; }); } catch { return false; } },
    async room() { try { const e = await navigator.storage.estimate(); return { used: e.usage || 0, left: Math.max(0, (e.quota || 0) - (e.usage || 0)) }; } catch { return null; } },
  };
}

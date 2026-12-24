// Runs readScans away from the page. Pages use readScansInWorker from dicom.js, which talks to this file.
// In:  { type: 'read', files, options }
// Out: { type: 'progress', value: 0..1, text }, then { type: 'done', result } with the big blocks handed over, not copied, or { type: 'error', why }
import { readScans } from './dicom.js';

self.onmessage = async ({ data }) => {
  if (data?.type !== 'read') return;
  let told = -1, said = ''; const progress = (value, text) => { if (text === said && value < 1 && value - told < 0.01) return; told = value; said = text; self.postMessage({ type: 'progress', value, text }); };
  try { progress(0, 'Reading the files'); const result = await readScans(data.files, { ...data.options, progress }); self.postMessage({ type: 'done', result }, result.scans.flatMap(s => [s.ct, s.mr].filter(Boolean).map(a => a.buffer))); }
  catch { self.postMessage({ type: 'error', why: 'The files could not be read. Try again with fewer files.' }); }
};

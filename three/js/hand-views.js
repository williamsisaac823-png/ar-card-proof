// What each view shows: kinds of parts, the files they come from, and which tissue of a muscle (belly, tendon). No 3D library here: the page needs the names before it has loaded.
export const VIEWS = {
  skin: { name: 'Skin', files: ['skin'], kinds: ['skin', 'nail'] },
  fat: { name: 'Fat', files: ['skin'], kinds: ['fat'] },
  muscles: { name: 'Muscles', files: ['bones', 'muscles'], kinds: ['bone', 'muscle'] },
  vessels: { name: 'Nerves and vessels', files: ['bones', 'vessels'], kinds: ['bone', 'nerve', 'artery', 'vein'] },
  ligaments: { name: 'Ligaments', files: ['bones', 'ligaments', 'muscles'], kinds: ['bone', 'ligament', 'hoop'] },
  tendons: { name: 'Tendons', files: ['bones', 'muscles'], kinds: ['bone', 'muscle', 'hoop'], belly: 0, not: ['pronator-quadratus'] }, // a flat muscle between the forearm bones: no tendon of it reaches the hand
  bones: { name: 'Bones', files: ['bones'], kinds: ['bone'] },
};
// is this part on the screen? The one rule for drawing, tapping and naming. glass: see-through skin; under it, the skin view shows the muscles
export function shows(view, glass, p) {
  if (glass && (p.kind === 'skin' || p.kind === 'nail')) return true;
  const v = glass && view === 'skin' ? VIEWS.muscles : VIEWS[view]; return v.kinds.includes(p.kind) && (v.belly !== 0 || !p.small) && !v.not?.includes(p.id);
}

// What a CT and an MRI would show of each part: for the scans that only say which part is where ("planes": "label"). The older scans were painted cube by cube
// by tools/section/picture.py; this is its table, so both kinds look alike in the older looks. Usual textbook values, not measurements. Pure, tested in tools/section/values.test.mjs.
// material: [density in Hounsfield units, brightness on a T1 picture 0..255]
export const MATERIALS = {
  skin: [45, 120], fat: [-100, 226], loose: [-72, 196], muscle: [58, 92], tendon: [92, 40], ligament: [85, 46], cartilage: [115, 126], costal: [150, 96], meniscus: [95, 34], disc: [95, 78], nucleus: [70, 104],
  bone: [1250, 18], tooth: [1750, 14], sclera: [72, 62], lens: [92, 118], vitreous: [9, 32], soft: [52, 104], gland: [46, 122], parotid: [-8, 168], thyroid: [128, 134], thymus: [-30, 170], node: [52, 100], tongue: [52, 116],
  grey: [42, 112], white: [27, 172], deep: [40, 128], pallidum: [46, 150], stem: [32, 152], cerebellum: [39, 120], choroid: [90, 90], pineal: [160, 120], dura: [66, 74], csf: [9, 30], fluid: [16, 40], nerve: [42, 118],
  artery: [300, 30], vein: [170, 46], bloodl: [290, 34], bloodr: [215, 40], heart: [118, 104], lung: [-862, 14], airway: [30, 80], air: [-1010, 2], mastoid: [-560, 14], gas: [-990, 3], bowel: [76, 112], chyme: [26, 66], stool: [18, 82], urine: [6, 34], bile: [12, 70],
  liver: [108, 134], spleen: [122, 104], kidney: [176, 118], pancreas: [84, 146], prostate: [58, 96], synovial: [18, 40],
};
// Which material a part is made of. Its group says it roughly, its id says it exactly: the first word that fits counts, the last entry is for all others of the group.
const HEART = /\b(ventric|atri|septum|papillar|trabecul|pectinat|myocard|moderator|crista)/;
const RULES = {
  skin: ['skin'], bone: [/incisor|canine|molar|teeth|tooth/, 'tooth', 'bone'], tooth: ['tooth'],
  air: [/mastoid/, 'mastoid', /\bgas\b/, 'gas', 'air'], fat: [/deep-fat|loose/, 'loose', 'fat'],
  muscle: [/interventricular|interatrial/, 'heart', HEART, 'heart', /aponeurosis|fascia$|tendon|linea-alba|ligament|tract\b|chordae/, 'tendon', 'muscle'], tendon: ['tendon'],
  cartilage: [/nucleus/, 'nucleus', /intervertebral/, 'disc', /articular-disc|labrum|symphysis|meniscus/, 'meniscus', /costal/, 'costal', /^small-|ligament|retinac|membrane|sheath|capsule/, 'ligament', 'cartilage'],
  brain: [/choroid/, 'choroid', /falx|tentorium|dura/, 'dura', /pallidus|red-nucleus/, 'pallidum', /midbrain|pons|medulla/, 'stem', /white-matter|callosum|fornix|midline-links|peduncle/, 'white', /cerebell|flocculo/, 'cerebellum', /caudate|putamen|thalamus|small-brain/, 'deep', 'grey'],
  eye: [/sclera|cornea/, 'sclera', /vitreous|chamber/, 'vitreous', /^lens/, 'lens', /tarsal/, 'ligament', /tear/, 'fluid', 'soft'], nerve: [/pulp/, 'soft', 'nerve'], conduction: ['nerve'],
  fluid: [/cerebrospinal|ventricle/, 'csf', /stomach/, 'chyme', /bowel|colon|stool/, 'stool', /urine/, 'urine', /\bbile/, 'bile', 'synovial'],
  gland: [/parotid-duct/, 'soft', /^parotid/, 'parotid', /^thyroid/, 'thyroid', /pineal/, 'pineal', /thymus/, 'thymus', /pancreas/, 'pancreas', /prostate/, 'prostate', /lymph/, 'node', 'gland'],
  organ: [/\blung\b/, 'lung', /liver/, 'liver', /spleen/, 'spleen', /kidney/, 'kidney', /renal-pelvis/, 'urine', /gallbladder|bile/, 'bile', /cochlea|inner-ear/, 'fluid', /tongue/, 'tongue', /tonsil/, 'gland', /trachea|bronch/, 'airway', /oesophagus|stomach|duodenum|jejunum|ileum|appendix|colon|bladder|rectum/, 'bowel', /valve|taeniae/, 'soft', HEART, 'heart', 'soft'],
  // arteries look as if contrast medium was given. What leaves the right side of the heart is still used blood, what comes back from the lungs is fresh.
  vessel: [/blood.*(right|caval|pulmonary-(arter|trunk))/, 'bloodr', /blood/, 'bloodl', /pulmonary-(arter|trunk)/, 'vein', /pulmonary-vein/, 'artery', /vein|venous|vena|sinus|cava|jugular/, 'vein', 'artery'], artery: ['artery'], vein: ['vein'], valve: ['soft'],
};
export function materialOf(l) {
  const rules = RULES[l?.group] || RULES.organ, id = l?.id || ''; for (let i = 0; i + 1 < rules.length; i += 2) if (rules[i].test(id)) return rules[i + 1]; return rules[rules.length - 1];
}
export const toByte = hu => Math.min(255, Math.max(0, Math.round((hu + 1024) / 16)));
// Only a shell of about 1.3 mm of a bone is hard: its inside is a sponge full of marrow, which is dark on a CT and bright on an MRI. The flat bones of the skull are denser inside.
export const SHELL = .13; // cm
const CRANIUM = /^(frontal|parietal|temporal|occipital|sphenoid|ethmoid)-bone$/;
// one line of the scan's list -> the two bytes its cubes get, and those of the inside of a bone
export function valuesOf(l) { const m = materialOf(l), [hu, t1] = MATERIALS[m], skull = CRANIUM.test(l?.id || ''); return { ct: toByte(hu), mr: t1, core: m === 'bone' ? { ct: toByte(skull ? 560 : 330), mr: skull ? 138 : 178 } : null }; }

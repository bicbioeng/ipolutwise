// Turns MaskFormer's scene classes (ADE20K-full, 847 names) into materials.
// This is the "what is it made of" step. It uses typical materials for each kind of thing,
// so a metal desk will still show as wood until a look-based material model is added.

export const MATERIALS = [
  { id: 'plastic', name: 'Plastic', hint: 'electronics, bottles, bins, housings', color: '#9b3df5', risk: 'Main microplastic source: sheds with heat, wear and sunlight.' },
  { id: 'fabric',  name: 'Fabric / textile', hint: 'clothing, chairs, sofas, curtains, rugs', color: '#5be04a', risk: 'Synthetic fibres (polyester, nylon, acrylic) shed microfibres into air and dust.' },
  { id: 'wood',    name: 'Wood', hint: 'desks, tables, doors, shelves', color: '#ff8a1f', risk: 'Not a microplastic source, though laminates and varnish can be.' },
  { id: 'metal',   name: 'Metal', hint: 'cabinets, appliances, frames', color: '#4a6fa5', risk: 'No microplastics; plastic coatings and handles are the exception.' },
  { id: 'glass',   name: 'Glass', hint: 'windows, mirrors, screens', color: '#22d3e6', risk: 'No microplastics.' },
  { id: 'paper',   name: 'Paper / cardboard', hint: 'posters, books, documents, boxes', color: '#ffe11a', risk: 'Usually low; plastic-lined cups and glossy coatings are the exception.' },
  { id: 'wall',    name: 'Painted wall', hint: 'walls, partitions, columns', color: '#ff8fc8', risk: 'Acrylic paint can flake as microplastic over time.' },
  { id: 'ceiling', name: 'Ceiling tile & lights', hint: 'ceiling, light fixtures', color: '#cfc4f0', risk: 'Low.' },
  { id: 'floor',   name: 'Floor', hint: 'floor, flooring', color: '#a8743f', risk: 'Vinyl or laminate floors can shed plastic particles.' },
  { id: 'stone',   name: 'Stone / ceramic', hint: 'sinks, tiles, mugs, plates, concrete', color: '#9aa0a6', risk: 'No microplastics.' },
  { id: 'plant',   name: 'Living plant', hint: 'foliage, trees, grass', color: '#0a9a5a', risk: 'Not a source.' },
  { id: 'food',    name: 'Food', hint: 'fruit, bread, meals', color: '#ff4d3d', risk: 'Check the packaging, not the food.' },
  { id: 'other',   name: 'Other', hint: 'sky, water, pets, unrecognised', color: '#5f6670', risk: '' },
];

// First match wins, so specific names come before general ones. Matching is on whole words
// anywhere in the class name and its synonyms.
const RULES = [
  ['metal',   'file cabinet|filing cabinet|locker|lockers|refrigerator|stove|oven|dishwasher|washer|washing machine|tumble dryer|radiator|railing|bannister|banister|handrail|fence|gate|grille|grating|faucet|pipe|piping|tin|can|bucket|saucepan|kettle|knife|toaster|car|truck|bus|van|bicycle|motorbike|pole|streetlight|street lamp|scaffolding|ladder|rod|wire|hanger|rack|towel rack|fire extinguisher|parking meter|mailbox|postbox|tank|barrel|cage|shovel|scale|cash register|crane|tractor|airplane|ship|boat|train|elevator|escalator|exhaust hood|hood|trolley|cart|steering wheel|wheel|antenna|meter|gear|chain|equipment|machine'],
  ['glass',   'windowpane|window|pane|window glass|glass|drinking glass|mirror|windshield|skylight|aquarium|fish tank|screen door|showcase|vitrine|display case|jar|light bulb|bulb'],
  ['plastic', 'plastic|bottle|computer|laptop|keyboard|monitor|television|tv|crt screen|screen|printer|telephone|phone|remote|remote control|plaything|toy|ashcan|trash can|garbage can|wastebin|dustbin|trash bin|recycling bin|rubbish|container|canister|soap dispenser|fan|air conditioner|projector|loudspeaker|speaker|microphone|switch|electric switch|outlet|wall socket|controls|control panel|instrument panel|dashboard|cds|videos|hair dryer|coffee maker|vending machine|arcade machine|slot machine|traffic cone|tray|lid|tarp|bag|plastic bag|cooler|helmet|bin|stroller|pram|baby buggy|inflatable bounce game|ball|sneaker|gym shoe|tennis shoe'],
  ['paper',   'paper|papers|book|books|booklet|brochure|leaflet|pamphlet|magazine|newspaper|notebook|poster|placard|notice|bill|card|calendar|document|written document|text|ad|advertisement|billboard|map|drawing|painting|picture|cardboard|box|toilet paper|toilet tissue|paper towel|napkin|price tag|folder|envelope|bulletin board|notice board|board|blackboard|chalkboard|signboard|sign|banner'],
  ['fabric',  'person|individual|someone|apparel|clothes|dress|jacket|shirt|t-shirt|jersey|trouser|pant|skirt|coat|hat|cap|scarf|shoe|curtain|drape|drapery|blind|screen|rug|carpet|carpeting|mat|bed|beds|mattress|pillow|cushion|blanket|eiderdown|duvet|quilt|towel|tablecloth|table cloth|fabric|cloth|textile|tapestry|canvas|tent|awning|flag|streamer|backpack|knapsack|handbag|purse|suitcase|sofa|couch|lounge|sofa bed|armchair|swivel chair|chair|seat|ottoman|pouf|hassock|deck chair|rocking chair|hairdresser chair|umbrella|dishrag|dishcloth|rope'],
  ['wood',    'wood|plank|table|desk|cabinet|wardrobe|closet|chest of drawers|chest|bureau|dresser|bookcase|shelf|door|double door|doorframe|doorcase|counter|countertop|kitchen island|coffee table|console table|buffet|sideboard|workbench|lab bench|bench|stool|beam|pallet|crate|frame|easel|piano|pianoforte|grand piano|guitar|cradle|stand|television stand|lectern|podium|pulpit|altar|baseboard|mopboard|skirting board|shutter|trellis|cue|basket|handbasket|partition|divider|folding screen|stairs|steps|staircase|stairway|step|stair'],
  ['ceiling', 'ceiling|light|light source|fluorescent|fluorescent fixture|chandelier|pendant|sconce|spotlight|lamp|vent|smoke detector'],
  ['wall',    'wall|column|pillar|panel|wallpaper|plaster|arch|archway|fireplace|hearth'],
  ['floor',   'floor|flooring|ground|land|soil|earth|dirt track'],
  ['stone',   'sink|toilet|bathtub|tub|bidet|shower|tile|mug|cup|teacup|plate|bowl|pottery|clayware|vase|pot|flowerpot|teapot|pitcher|ewer|soap dish|road|route|sidewalk|pavement|path|rock|stone|building|edifice|house|skyscraper|tower|bridge|curb|kerb|statue|sculpture|figurine|gravestone|monument|patio|terrace|porch|roof|chimney|dome|brick|concrete|countertop'],
  ['plant',   'plant|flora|tree|trees|palm|grass|flower|leaves|leaf|foliage|weeds|alga|algae|forest|vineyard|hedge|bush|shrub|cactus'],
  ['food',    'food|solid food|fruit|bread|cake|candy|patty|vegetable|meat|pizza'],
];
const COMPILED = RULES.map(([id, words]) => [id, new RegExp('(^|[^a-z])(' + words.replace(/ /g, '\\s') + ')($|[^a-z])', 'i')]);

// Exact main-name fixes where the word rules guess wrong.
const OVERRIDES = {
  'skirting board': 'wood', 'chopping board': 'wood', 'ironing board': 'metal', 'television stand': 'wood', 'folding screen': 'wood',
  'book stand': 'wood', 'drawer': 'wood', 'work surface': 'wood', 'toilet paper holder': 'metal', 'napkin holder': 'metal',
  'street box': 'metal', 'post box': 'metal', 'bread box': 'metal', 'umbrella stand': 'metal', 'telephone booth': 'metal',
  'fireplace utensils': 'metal', 'heater': 'metal', 'clock': 'plastic', 'food processor': 'plastic', 'towel dispenser': 'plastic',
  'file box': 'plastic', 'tools box': 'plastic', 'desk organizer': 'plastic', 'fish tank': 'glass', 'paper weight': 'glass',
  'table runner': 'fabric', 'runner cloth': 'fabric', 'wallet': 'fabric', 'plant pots': 'stone', 'dish': 'stone', 'box office': 'other', 'base': 'other',
};

export const INDEX = Object.fromEntries(MATERIALS.map((m, i) => [m.id, i]));
export function materialOf(label) {
  const names = String(label).toLowerCase().split(/\s*,\s*/);
  if (OVERRIDES[names[0]]) return OVERRIDES[names[0]];
  // Try the main name first, then the synonyms, so "screen, crt screen" is judged by "screen".
  for (const n of names) for (const [id, re] of COMPILED) if (re.test(n)) return id;
  return 'other';
}
export const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

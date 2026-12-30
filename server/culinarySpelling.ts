/**
 * Shared culinary spelling normalizer for exact dish matching with common typo tolerance
 * (e.g. "Chiken Biriyani" -> "chicken biryani", "Panner Masla" -> "paneer masala").
 */

const EXACT_CULINARY_CORRECTIONS: Record<string, string> = {
  chiken: 'chicken',
  chikken: 'chicken',
  chickn: 'chicken',
  chkn: 'chicken',
  chichen: 'chicken',
  chickem: 'chicken',
  biriyani: 'biryani',
  briyani: 'biryani',
  birani: 'biryani',
  birany: 'biryani',
  biryan: 'biryani',
  beriyani: 'biryani',
  maggie: 'maggi',
  magi: 'maggi',
  maggy: 'maggi',
  panner: 'paneer',
  paner: 'paneer',
  panir: 'paneer',
  masla: 'masala',
  masalla: 'masala',
  massala: 'masala',
  parata: 'paratha',
  parota: 'paratha',
  parotta: 'paratha',
  dosai: 'dosa',
  dhosa: 'dosa',
  idly: 'idli',
  idlee: 'idli',
  noodels: 'noodles',
  noodls: 'noodles',
  nodles: 'noodles',
  nodels: 'noodles',
  chilly: 'chilli',
  bhature: 'bhature',
  bhatura: 'bhature',
  batura: 'bhature',
  chhole: 'chole',
  choley: 'chole',
  channa: 'chana',
  pulao: 'pulao',
  pulav: 'pulao',
  pakoda: 'pakora',
  sambhar: 'sambar',
  daal: 'dal',
  muton: 'mutton',
  mutten: 'mutton',
  qorma: 'korma',
  tika: 'tikka',
  buter: 'butter',
  buttr: 'butter',
  chese: 'cheese',
  cheeze: 'cheese',
  cheez: 'cheese',
  tomoto: 'tomato',
  tomatoe: 'tomato',
  potatos: 'potato',
  oninon: 'onion',
  garlik: 'garlic',
  tandori: 'tandoori',
  muglai: 'mughlai',
  hydrabadi: 'hyderabadi',
  hyderbadi: 'hyderabadi',
  samosas: 'samosa',
  pakoras: 'pakora',
  golgappe: 'golgappa',
  laddoo: 'ladoo',
  laddu: 'ladoo',
  chawmein: 'chowmein',
  chaumin: 'chowmein',
  manchurian: 'manchurian',
  manchurin: 'manchurian',
  pavbhaji: 'pav bhaji',
  vadapav: 'vada pav',
  panipuri: 'pani puri',
};

const CULINARY_VOCABULARY = [
  'chicken', 'biryani', 'paneer', 'butter', 'masala', 'maggi', 'noodles', 'cheese',
  'classic', 'vegetable', 'veggie', 'dosa', 'idli', 'samosa', 'paratha', 'aloo',
  'gobi', 'palak', 'chole', 'bhature', 'dal', 'makhani', 'tadka', 'tikka', 'curry',
  'rice', 'pulao', 'fried', 'pasta', 'pizza', 'burger', 'sandwich', 'chowmein',
  'manchurian', 'momos', 'pav', 'bhaji', 'vada', 'poha', 'upma', 'halwa', 'kheer',
  'gulab', 'jamun', 'jalebi', 'rasgulla', 'lassi', 'chai', 'tea', 'coffee', 'soup',
  'salad', 'mutton', 'fish', 'prawn', 'egg', 'omelette', 'roti', 'naan', 'kulcha',
  'korma', 'vindaloo', 'rogan', 'josh', 'kathi', 'roll', 'kebab', 'pakora', 'chaat',
  'puri', 'jhalmuri', 'kaju', 'katli', 'ladoo', 'churma', 'panchamrit', 'baingan',
  'bharta', 'rajma', 'kadai', 'shahi', 'malai', 'kofta', 'tandoori', 'hyderabadi',
  'lucknowi', 'kolkata', 'kashmiri', 'south', 'indian', 'mumbai', 'schezwan',
  'hakka', 'crispy', 'spicy', 'chocolate', 'cake', 'tart', 'cookie', 'tomato',
  'onion', 'garlic', 'ginger', 'chana', 'sambar', 'chutney', 'raita', 'khichdi',
];

function withinLevenshteinOne(a: string, b: string): boolean {
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > 1) return false;
  if (a === b) return true;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) {
        i++;
      } else if (b.length > a.length) {
        j++;
      } else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

export function normalizeCulinaryWord(rawWord: string): string {
  const word = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!word) return '';

  const exact = EXACT_CULINARY_CORRECTIONS[word];
  if (exact) return exact;

  if (word.length >= 5) {
    if (CULINARY_VOCABULARY.includes(word)) return word;
    for (const candidate of CULINARY_VOCABULARY) {
      if (
        candidate[0] === word[0] &&
        Math.abs(candidate.length - word.length) <= 1 &&
        withinLevenshteinOne(word, candidate)
      ) {
        return candidate;
      }
    }
  }
  return word;
}

export function normalizeCulinaryDishName(raw: string): string {
  const cleaned = raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[&/|+_-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned.split(/\s+/).flatMap((tok) => {
    const normalized = normalizeCulinaryWord(tok);
    return normalized ? normalized.split(/\s+/) : [];
  });

  return tokens.join(' ').trim();
}

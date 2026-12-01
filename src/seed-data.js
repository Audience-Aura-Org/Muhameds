'use strict';
// Starter catalog. Replace these from the admin panel with your real products, prices and stock.

const categories = [
  { slug: 'candles', name: 'Candles', blurb: 'Hand-poured soy wax in reusable glass.' },
  { slug: 'diffusers', name: 'Reed Diffusers', blurb: 'Steady, flame-free fragrance for any room.' },
  { slug: 'room-mists', name: 'Room Mists', blurb: 'A quick change of mood, one spray at a time.' },
  { slug: 'care', name: 'Matches & Care', blurb: 'The small tools that make a candle last.' },
  { slug: 'gift-sets', name: 'Gift Sets', blurb: 'Boxed and ready to give.' },
];

const candle = (slug, name, notes, short, price, opts = {}) => ({
  slug, name, notes, short, price,
  category: 'candles',
  kind: 'candle',
  size: '220 g',
  burnTime: '45 hours',
  stock: 40,
  description: `${short} Poured in small batches from natural soy wax with a cotton wick, in a glass vessel you can clean and reuse. Trim the wick to 5 mm before each burn and let the wax melt to the edge of the glass the first time you light it.`,
  ...opts,
});

const diffuser = (slug, name, notes, short, price, opts = {}) => ({
  slug, name, notes, short, price,
  category: 'diffusers',
  kind: 'diffuser',
  size: '200 ml',
  stock: 30,
  description: `${short} Comes with eight natural rattan reeds. Use more reeds for a stronger scent and flip them once a week to refresh it.`,
  ...opts,
});

const mist = (slug, name, notes, short, price, opts = {}) => ({
  slug, name, notes, short, price,
  category: 'room-mists',
  kind: 'mist',
  size: '100 ml',
  stock: 35,
  description: `${short} Spray high into the room and away from polished surfaces and fabrics.`,
  ...opts,
});

const products = [
  candle('fig-and-smoke', 'Fig & Smoke', 'Black fig, cedar, soft smoke', 'Ripe fig over a low, woody smoulder.', 3400, { colors: ['#6B3A5B', '#F3E3EC'], featured: true }),
  candle('amber-hour', 'Amber Hour', 'Amber, vanilla bean, sandalwood', 'Golden, warm and made for late evenings.', 3400, { colors: ['#C9772B', '#FAEBD7'], featured: true }),
  candle('salt-and-driftwood', 'Salt & Driftwood', 'Sea salt, driftwood, sage', 'A clean, breezy walk along a cold beach.', 3200, { colors: ['#3F7380', '#E2F0F2'] }),
  candle('orchard-morning', 'Orchard Morning', 'Green apple, pear, white tea', 'Crisp fruit and the first cup of the day.', 2600, { colors: ['#7C9A3E', '#F0F5E0'], compare: 3200 }),
  candle('midnight-tobacco', 'Midnight Tobacco', 'Tobacco leaf, leather, cardamom', 'Deep and spiced, like an old library.', 3800, { colors: ['#4A3226', '#EFE3DA'], featured: true }),
  candle('winter-citrus', 'Winter Citrus', 'Blood orange, clove, pine', 'Bright citrus with a seasonal spice.', 2400, { colors: ['#D9502E', '#FBE6DD'], compare: 3200 }),
  diffuser('quiet-linen', 'Quiet Linen', 'Fresh cotton, iris, white musk', 'Soft and clean, like sheets just off the line.', 4200, { colors: ['#7E8CA8', '#E9EDF5'], featured: true }),
  diffuser('cedar-study', 'Cedar Study', 'Cedarwood, vetiver, black pepper', 'Dry woods for a room where you get things done.', 4400, { colors: ['#8A5A3A', '#F2E6DC'] }),
  diffuser('garden-after-rain', 'Garden After Rain', 'Wet moss, jasmine, fig leaf', 'Green and dewy, with a touch of flowers.', 3600, { colors: ['#4F7D5C', '#E3F0E7'], compare: 4400 }),
  mist('sleep-tight', 'Sleep Tight', 'Lavender, chamomile, tonka', 'A calm, powdery spritz for the end of the day.', 2200, { colors: ['#7A6AA8', '#ECE8F6'], featured: true }),
  mist('open-window', 'Open Window', 'Bergamot, mint, eucalyptus', 'Clears the air and wakes up a stale room.', 2200, { colors: ['#2F8F87', '#DFF3F1'] }),
  mist('sunday-kitchen', 'Sunday Kitchen', 'Basil, lemon peel, tomato leaf', 'Herbal and bright, made for the heart of the home.', 1800, { colors: ['#A4A02E', '#F5F4DA'], compare: 2400 }),
  { slug: 'long-matches', name: 'Long Stem Matches', notes: 'Scent free', short: 'Long matches that reach deep into any jar.', description: 'A tin of 60 extra-long matches with a striker on the base. Long enough to light a candle that has burned low without tipping the jar.', price: 900, category: 'care', kind: 'care', size: '60 matches', stock: 80, colors: ['#D9502E', '#FBE6DD'] },
  { slug: 'wick-trimmer', name: 'Brass Wick Trimmer', notes: 'Scent free', short: 'Keeps wicks at the right height for a clean burn.', description: 'An angled brass trimmer that reaches inside the jar. A trimmed wick burns more evenly and leaves less soot on the glass.', price: 1800, category: 'care', kind: 'care', size: '18 cm', stock: 25, colors: ['#B8892E', '#F7EFD9'] },
  { slug: 'the-first-evening-set', name: 'The First Evening Set', notes: 'Amber Hour, Quiet Linen, matches', short: 'A candle, a mini diffuser and matches in one box.', description: 'A good place to start, or an easy gift. Includes one Amber Hour candle, a 50 ml Quiet Linen diffuser and a tin of long stem matches.', price: 6400, compare: 7600, category: 'gift-sets', kind: 'gift', size: '3 pieces', stock: 20, colors: ['#3A2240', '#EFE6F1'], featured: true },
  { slug: 'three-rooms-set', name: 'Three Rooms Set', notes: 'Fig & Smoke, Cedar Study, Sleep Tight', short: 'One scent each for the living room, the desk and the bedroom.', description: 'A full-size candle, diffuser and room mist, boxed together. Includes Fig & Smoke, Cedar Study and Sleep Tight.', price: 9200, category: 'gift-sets', kind: 'gift', size: '3 pieces', stock: 15, colors: ['#E2552B', '#FCE9E2'] },
];

module.exports = { categories, products };

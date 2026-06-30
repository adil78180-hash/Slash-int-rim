// Lightweight French city → coords table for distance estimates.
// Source: approximate centers for the main metropolitan areas.
// Used only for displaying an "À X km" hint on mission cards.

const CITIES: Record<string, [number, number]> = {
  paris: [48.8566, 2.3522],
  marseille: [43.2965, 5.3698],
  lyon: [45.764, 4.8357],
  toulouse: [43.6047, 1.4442],
  nice: [43.7102, 7.262],
  nantes: [47.2184, -1.5536],
  strasbourg: [48.5734, 7.7521],
  montpellier: [43.6108, 3.8767],
  bordeaux: [44.8378, -0.5792],
  lille: [50.6292, 3.0573],
  rennes: [48.1173, -1.6778],
  reims: [49.2583, 4.0317],
  saintetienne: [45.4397, 4.3872],
  toulon: [43.1242, 5.928],
  havre: [49.4944, 0.1079],
  grenoble: [45.1885, 5.7245],
  dijon: [47.322, 5.0415],
  angers: [47.4784, -0.5632],
  nimes: [43.8367, 4.3601],
  villeurbanne: [45.7665, 4.8795],
  clermontferrand: [45.7772, 3.087],
  aix: [43.5297, 5.4474],
  brest: [48.3904, -4.4861],
  limoges: [45.8336, 1.2611],
  tours: [47.3941, 0.6848],
  amiens: [49.8941, 2.2957],
  perpignan: [42.6886, 2.8948],
  metz: [49.1193, 6.1757],
  besancon: [47.2378, 6.0241],
  orleans: [47.9029, 1.9093],
  rouen: [49.4432, 1.0993],
  mulhouse: [47.7508, 7.3359],
  caen: [49.1829, -0.3707],
  nancy: [48.6921, 6.1844],
  argenteuil: [48.9474, 2.2482],
  montreuil: [48.8638, 2.4488],
  versailles: [48.8049, 2.1204],
  poitiers: [46.5802, 0.3404],
  fortdefrance: [14.6161, -61.0588],
  courbevoie: [48.8973, 2.2569],
  vitry: [48.7878, 2.4007],
  asnieres: [48.9075, 2.285],
  colombes: [48.9217, 2.2511],
  pau: [43.2951, -0.3708],
  avignon: [43.9493, 4.8055],
  larochelle: [46.1603, -1.1511],
  cherbourg: [49.6336, -1.622],
  champignysurmarne: [48.8167, 2.5167],
  rueil: [48.8771, 2.18],
  aulnay: [48.9354, 2.4936],
  saintdenis: [48.9362, 2.3574],
  cannes: [43.5528, 7.0174],
  antibes: [43.5808, 7.1239],
  beziers: [43.3441, 3.2156],
  calais: [50.9513, 1.8587],
  bourgesenbresse: [46.2044, 5.2256],
  bourges: [47.081, 2.3988],
  lemans: [48.0061, 0.1996],
  saintnazaire: [47.2734, -2.2138],
  valence: [44.9333, 4.8924],
  ajaccio: [41.9192, 8.7386],
  guyancourt: [48.7693, 2.0743],
  issylesmoulineaux: [48.823, 2.265],
  boulognebillancourt: [48.836, 2.241],
  nanterre: [48.892, 2.207],
  creteil: [48.79, 2.4658],
  evry: [48.629, 2.441],
  meaux: [48.96, 2.879],
  saintgermainenlaye: [48.9, 2.094],
  cergy: [49.036, 2.073],
  pontoise: [49.05, 2.103],
  sartrouville: [48.9415, 2.1633],
  drancy: [48.9268, 2.4453],
  saintmaurdesfosses: [48.7997, 2.4978],
  noisylegrand: [48.846, 2.55],
  pantin: [48.8946, 2.4083],
  ivry: [48.8146, 2.3833],
  meudon: [48.815, 2.235],
  malakoff: [48.8174, 2.3009],
  sevres: [48.8225, 2.2117],
  vincennes: [48.847, 2.437],
  levallois: [48.8945, 2.286],
};

function norm(city: string): string {
  return city
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
}

function tryLookup(city: string): [number, number] | null {
  const key = norm(city);
  if (CITIES[key]) return CITIES[key];
  // Try prefix match (e.g. "Paris 15e" → "paris")
  for (const k of Object.keys(CITIES)) {
    if (key.startsWith(k) || k.startsWith(key)) return CITIES[k];
  }
  return null;
}

function haversine(a: [number, number], b: [number, number]): number {
  const R = 6371; // km
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const sin1 = Math.sin(dLat / 2);
  const sin2 = Math.sin(dLon / 2);
  const c = sin1 * sin1 + Math.cos(lat1) * Math.cos(lat2) * sin2 * sin2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(c)));
}

/**
 * Approximate distance between two French city names in km.
 * Returns null when either city is unknown.
 */
export function distanceBetween(cityA?: string | null, cityB?: string | null): number | null {
  if (!cityA || !cityB) return null;
  const a = tryLookup(cityA);
  const b = tryLookup(cityB);
  if (!a || !b) return null;
  return haversine(a, b);
}

/**
 * Format distance for display: "à 12 km", "à 3 km", "à <1 km", null if unknown.
 */
export function formatDistance(km: number | null): string | null {
  if (km == null || !Number.isFinite(km)) return null;
  if (km < 1) return "à < 1 km";
  if (km < 10) return `à ${km.toFixed(1)} km`;
  return `à ${Math.round(km)} km`;
}

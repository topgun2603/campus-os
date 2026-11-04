/**
 * The places a buyer can type (S4-PUB-32): a small list of real localities,
 * with their PIN codes and coordinates, until S4-MKT-07 loads India Post's
 * whole PIN directory. No geocoding vendor: nothing a buyer types leaves this
 * site.
 */
import { haversineKm, type GeoPoint } from './geo.ts';

export interface Place extends GeoPoint {
  name: string;
  city: string;
  state: string;
  pin: string;
}

const P = (name: string, city: string, state: string, pin: string, lat: number, lng: number): Place => ({ name, city, state, pin, lat, lng });

export const PLACES: Place[] = [
  P('Whitefield', 'Bengaluru', 'Karnataka', '560066', 12.9698, 77.75),
  P('Marathahalli', 'Bengaluru', 'Karnataka', '560037', 12.9591, 77.6974),
  P('Indiranagar', 'Bengaluru', 'Karnataka', '560038', 12.9719, 77.6412),
  P('Koramangala', 'Bengaluru', 'Karnataka', '560034', 12.9352, 77.6245),
  P('HSR Layout', 'Bengaluru', 'Karnataka', '560102', 12.9121, 77.6446),
  P('Jayanagar', 'Bengaluru', 'Karnataka', '560041', 12.925, 77.5938),
  P('Malleshwaram', 'Bengaluru', 'Karnataka', '560003', 13.0035, 77.5647),
  P('Hebbal', 'Bengaluru', 'Karnataka', '560024', 13.0358, 77.597),
  P('Electronic City', 'Bengaluru', 'Karnataka', '560100', 12.8452, 77.6602),
  P('Bogadi', 'Mysuru', 'Karnataka', '570026', 12.3051, 76.6039),
  P('T. Nagar', 'Chennai', 'Tamil Nadu', '600017', 13.0418, 80.2341),
  P('Mylapore', 'Chennai', 'Tamil Nadu', '600004', 13.0368, 80.2676),
  P('Adyar', 'Chennai', 'Tamil Nadu', '600020', 13.0012, 80.2565),
  P('Anna Nagar', 'Chennai', 'Tamil Nadu', '600040', 13.085, 80.2101),
  P('Velachery', 'Chennai', 'Tamil Nadu', '600042', 12.9815, 80.218),
  P('Tambaram', 'Chennai', 'Tamil Nadu', '600045', 12.9249, 80.1),
  P('R. S. Puram', 'Coimbatore', 'Tamil Nadu', '641002', 11.0104, 76.9499),
  P('Gandhipuram', 'Coimbatore', 'Tamil Nadu', '641012', 11.0183, 76.9725),
  P('Peelamedu', 'Coimbatore', 'Tamil Nadu', '641004', 11.0247, 77.0028),
  P('Town Hall', 'Madurai', 'Tamil Nadu', '625001', 9.9195, 78.1193),
  P('Thillai Nagar', 'Tiruchirappalli', 'Tamil Nadu', '620018', 10.8267, 78.6846),
  P('Fairlands', 'Salem', 'Tamil Nadu', '636016', 11.6643, 78.146),
  P('Ameerpet', 'Hyderabad', 'Telangana', '500016', 17.4375, 78.4483),
  P('Kukatpally', 'Hyderabad', 'Telangana', '500072', 17.4849, 78.4138),
  P('Gachibowli', 'Hyderabad', 'Telangana', '500032', 17.4401, 78.3489),
  P('Secunderabad', 'Hyderabad', 'Telangana', '500003', 17.4399, 78.4983),
  P('Andheri West', 'Mumbai', 'Maharashtra', '400058', 19.1364, 72.8296),
  P('Bandra West', 'Mumbai', 'Maharashtra', '400050', 19.0596, 72.8295),
  P('Dadar', 'Mumbai', 'Maharashtra', '400028', 19.0178, 72.8478),
  P('Naupada', 'Thane', 'Maharashtra', '400602', 19.1896, 72.9722),
  P('Kothrud', 'Pune', 'Maharashtra', '411038', 18.5074, 73.8077),
  P('Hinjawadi', 'Pune', 'Maharashtra', '411057', 18.5912, 73.7389),
  P('Connaught Place', 'New Delhi', 'Delhi', '110001', 28.6315, 77.2167),
  P('Dwarka', 'New Delhi', 'Delhi', '110075', 28.5921, 77.046),
  P('Rohini', 'New Delhi', 'Delhi', '110085', 28.7366, 77.1132),
  P('Navrangpura', 'Ahmedabad', 'Gujarat', '380009', 23.0365, 72.5611),
  P('Salt Lake', 'Kolkata', 'West Bengal', '700091', 22.5806, 88.4173),
  P('Ernakulam', 'Kochi', 'Kerala', '682011', 9.9816, 76.2999),
  P('Hazratganj', 'Lucknow', 'Uttar Pradesh', '226001', 26.8467, 80.9462),
  P('C-Scheme', 'Jaipur', 'Rajasthan', '302001', 26.9124, 75.7873),
];

export const placeLabel = (p: Place): string => `${p.name}, ${p.city}`;

/** Places matching what was typed: a whole PIN, or the words of a name or a city. */
export function searchPlaces(input: string, limit = 8): Place[] {
  const q = input.trim().toLowerCase().replace(/[.,]/g, '');
  if (!q) return [];
  if (/^[0-9]{3,6}$/.test(q)) return PLACES.filter((p) => p.pin.startsWith(q)).slice(0, limit);
  const words = q.split(/\s+/);
  const scored = PLACES.map((p) => {
    const name = p.name.toLowerCase().replace(/[.,]/g, '');
    const city = p.city.toLowerCase();
    const hay = `${name} ${city} ${p.state.toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return null;
    return { p, rank: name.startsWith(q) ? 0 : city.startsWith(q) ? 1 : 2 };
  }).filter((x): x is { p: Place; rank: number } => x !== null);
  return scored.sort((a, b) => a.rank - b.rank || a.p.name.localeCompare(b.p.name)).slice(0, limit).map((x) => x.p);
}

/** The named place a GPS fix falls in, if one is close enough to be honest about. */
export function nearestPlace(point: GeoPoint, withinKm = 15): Place | null {
  let best: Place | null = null;
  let bestKm = withinKm;
  for (const p of PLACES) {
    const km = haversineKm(point, p);
    if (km <= bestKm) {
      best = p;
      bestKm = km;
    }
  }
  return best;
}

/** The chips under the location box: one locality in each big city. */
export const POPULAR_PLACES = ['560066', '600017', '641002', '500016', '400058', '110001', '411038', '682011'].map((pin) => PLACES.find((p) => p.pin === pin)!);

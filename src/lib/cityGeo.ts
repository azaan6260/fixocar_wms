/**
 * City GPS Matching & City/Vehicle Service Price Resolution Helpers
 */

export const VEHICLE_CATEGORIES = [
  'Hatchback',
  'Sedan',
  'Compact SUV',
  'SUV',
  'MUV',
  'EV',
  'Luxury',
] as const;

export type VehicleCategoryOption = (typeof VEHICLE_CATEGORIES)[number];
export type PriceVehicleCategory = 'ALL' | VehicleCategoryOption;

export interface GeoCityCandidate {
  id: string;
  name: string;
  state?: string;
  latitude?: number;
  longitude?: number;
  serviceRadiusKm?: number;
}

export interface CityMatchResult<T extends GeoCityCandidate = GeoCityCandidate> {
  matchedCity: T | null;
  matchedDistanceKm: number | null;
  nearestCity: T | null;
  nearestDistanceKm: number | null;
  userLat: number;
  userLng: number;
}

export type GpsDetectError =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNKNOWN';

export interface CityPriceLookupRow {
  id: string;
  serviceId: string;
  cityId: string | null;
  vehicleCategory: string;
  price: number;
  isAvailable: boolean;
}

export interface ResolvedServicePrice {
  price: number;
  source: 'CITY_VEHICLE' | 'CITY' | 'CATEGORY' | 'BASE';
  isAvailable: boolean;
  overrideRow?: CityPriceLookupRow;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance in kilometers between two lat/lng points. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Matches user coordinates against active cities using each city's service radius.
 * Always reports the nearest city so the UI can explain nicely when outside coverage.
 */
export function findNearestMatchingCity<T extends GeoCityCandidate>(
  userLat: number,
  userLng: number,
  cities: T[]
): CityMatchResult<T> {
  const withCoords = cities.filter(
    (c) => typeof c.latitude === 'number' && Number.isFinite(c.latitude) && typeof c.longitude === 'number' && Number.isFinite(c.longitude)
  );

  let nearestCity: T | null = null;
  let nearestDistanceKm: number | null = null;
  let matchedCity: T | null = null;
  let matchedDistanceKm: number | null = null;

  for (const city of withCoords) {
    const dist = haversineKm(userLat, userLng, city.latitude!, city.longitude!);
    if (nearestDistanceKm === null || dist < nearestDistanceKm) {
      nearestCity = city;
      nearestDistanceKm = dist;
    }
    const radius = typeof city.serviceRadiusKm === 'number' && city.serviceRadiusKm > 0 ? city.serviceRadiusKm : 50;
    if (dist <= radius && (matchedDistanceKm === null || dist < matchedDistanceKm)) {
      matchedCity = city;
      matchedDistanceKm = dist;
    }
  }

  return {
    matchedCity,
    matchedDistanceKm: matchedDistanceKm !== null ? Math.round(matchedDistanceKm * 10) / 10 : null,
    nearestCity,
    nearestDistanceKm: nearestDistanceKm !== null ? Math.round(nearestDistanceKm * 10) / 10 : null,
    userLat,
    userLng,
  };
}

/** Prompts browser GPS and returns coordinates or a typed error code. */
export function getBrowserCoordinates(): Promise<
  { ok: true; lat: number; lng: number } | { ok: false; error: GpsDetectError; message: string }
> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      ok: false,
      error: 'UNSUPPORTED',
      message: 'GPS location is not supported by this browser. Please select your city manually.',
    });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({
            ok: false,
            error: 'PERMISSION_DENIED',
            message: 'Location permission denied. Allow location access or select your city manually.',
          });
        } else if (err.code === err.TIMEOUT) {
          resolve({
            ok: false,
            error: 'TIMEOUT',
            message: 'Location request timed out. Please try again or pick your city below.',
          });
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          resolve({
            ok: false,
            error: 'POSITION_UNAVAILABLE',
            message: 'Unable to determine your location right now. Please select your city manually.',
          });
        } else {
          resolve({
            ok: false,
            error: 'UNKNOWN',
            message: 'Could not detect location. Please select your city manually.',
          });
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });
}

/**
 * Resolves the GST-inclusive retail price for a service given a city and vehicle category.
 * Precedence:
 *   1. Exact (city_id, vehicle_category)
 *   2. City default (city_id, 'ALL')
 *   3. National vehicle category default (null, vehicle_category)
 *   4. Service base retailPrice
 */
export function resolveServicePrice(
  service: { id: string; retailPrice: number },
  cityPrices: CityPriceLookupRow[],
  cityId?: string | null,
  vehicleCategory?: string | null
): ResolvedServicePrice {
  const cat = vehicleCategory && vehicleCategory !== 'ALL' ? vehicleCategory : null;

  let cityVehicleRow: CityPriceLookupRow | undefined;
  let cityAllRow: CityPriceLookupRow | undefined;
  let nationalVehicleRow: CityPriceLookupRow | undefined;

  for (const row of cityPrices) {
    if (row.serviceId !== service.id) continue;
    if (cityId && row.cityId === cityId) {
      if (cat && row.vehicleCategory === cat) {
        cityVehicleRow = row;
      } else if (row.vehicleCategory === 'ALL') {
        cityAllRow = row;
      }
    } else if (row.cityId === null && cat && row.vehicleCategory === cat) {
      nationalVehicleRow = row;
    }
  }

  if (cityVehicleRow) {
    return {
      price: Number(cityVehicleRow.price) || 0,
      source: 'CITY_VEHICLE',
      isAvailable: cityVehicleRow.isAvailable,
      overrideRow: cityVehicleRow,
    };
  }
  if (cityAllRow) {
    return {
      price: Number(cityAllRow.price) || 0,
      source: 'CITY',
      isAvailable: cityAllRow.isAvailable,
      overrideRow: cityAllRow,
    };
  }
  if (nationalVehicleRow) {
    return {
      price: Number(nationalVehicleRow.price) || 0,
      source: 'CATEGORY',
      isAvailable: nationalVehicleRow.isAvailable,
      overrideRow: nationalVehicleRow,
    };
  }

  return {
    price: Number(service.retailPrice) || 0,
    source: 'BASE',
    isAvailable: true,
  };
}

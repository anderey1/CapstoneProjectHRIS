import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../api/queryKeys';
import { formatReverseGeocodeAddress } from '../utils/locationFormatters';

export function useReverseGeocode(latitude, longitude) {
  const hasCoords = latitude != null && longitude != null
    && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));

  const roundedLat = hasCoords ? Number(latitude).toFixed(4) : null;
  const roundedLng = hasCoords ? Number(longitude).toFixed(4) : null;

  return useQuery({
    queryKey: [QUERY_KEYS.LOCATION_REVERSE_GEOCODE, roundedLat, roundedLng],
    enabled: hasCoords,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
    queryFn: async ({ signal }) => {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', String(latitude));
      url.searchParams.set('lon', String(longitude));
      url.searchParams.set('zoom', '18');
      url.searchParams.set('addressdetails', '1');

      const response = await fetch(url.toString(), {
        signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Reverse geocode failed (${response.status})`);
      }
      const data = await response.json();
      return formatReverseGeocodeAddress(data);
    },
  });
}

import { useQuery } from '@tanstack/react-query';
import api from '../../../api/axios';
import { QUERY_KEYS } from '../../../api/queryKeys';

export function useFacilityMonitor({ school = '', status = '', search = '' } = {}) {
  return useQuery({
    queryKey: [QUERY_KEYS.LOCATION_MONITOR, school, status, search],
    queryFn: async ({ signal }) => {
      const params = {};
      if (school) params.school = school;
      if (status) params.status = status;
      if (search) params.search = search;
      const { data } = await api.get('locations/monitor/', { params, signal });
      return data;
    },
    refetchInterval: 30_000,
    placeholderData: prev => prev,
  });
}

export function useLocationEvents({ school = '', date = '', status = '', page = 1 } = {}) {
  return useQuery({
    queryKey: [QUERY_KEYS.LOCATION_EVENTS, school, date, status, page],
    queryFn: async ({ signal }) => {
      const params = { page };
      if (school) params.school = school;
      if (date) params.date = date;
      if (status) params.status = status;
      const { data } = await api.get('locations/events/', { params, signal });
      return data;
    },
    placeholderData: prev => prev,
  });
}

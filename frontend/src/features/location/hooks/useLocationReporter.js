import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../api/axios';
import { QUERY_KEYS } from '../../../api/queryKeys';
import { useAuth } from '../../../context/AuthContext';

const PING_INTERVAL_MS = 60_000;
const SAFETY_TIMEOUT_MS = 20_000;
export const LOCATION_REFRESH_EVENT = 'hris:refresh-location';

function mapGeoError(err) {
  if (!err) return 'position_unavailable';
  if (err.code === 1) return 'permission_denied';
  if (err.code === 2) return 'position_unavailable';
  if (err.code === 3) return 'timeout';
  return 'position_unavailable';
}

export function useLocationReporter() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const [isChecking, setIsChecking] = useState(false);
  const inflightRef = useRef(false);
  const safetyTimerRef = useRef(null);

  const meQuery = useQuery({
    queryKey: [QUERY_KEYS.LOCATION_ME, userId],
    queryFn: async () => {
      const { data } = await api.get('locations/me/');
      return data;
    },
    enabled: Boolean(userId),
    staleTime: 30_000,
  });

  const hasEmployeeProfile = meQuery.data?.has_employee_profile ?? false;

  const finishInflight = useCallback(() => {
    if (safetyTimerRef.current) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    inflightRef.current = false;
    setIsChecking(false);
  }, []);

  const sendPing = useCallback(async (payload) => {
    try {
      const { data } = await api.post('locations/ping/', payload);
      queryClient.setQueryData([QUERY_KEYS.LOCATION_ME, userId], (prev) => ({
        has_employee_profile: true,
        location: data.location,
        assigned_school: data.assigned_school ?? prev?.assigned_school ?? null,
      }));
      queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.LOCATION_MONITOR] });
    } catch {
      // Ignore transient network errors; next heartbeat retries automatically.
    } finally {
      finishInflight();
    }
  }, [finishInflight, queryClient, userId]);

  const reportNow = useCallback(() => {
    if (!userId || !hasEmployeeProfile || inflightRef.current) return;
    inflightRef.current = true;
    setIsChecking(true);

    // Guard against browsers that drop the geolocation callback silently
    safetyTimerRef.current = window.setTimeout(() => {
      if (inflightRef.current) {
        finishInflight();
      }
    }, SAFETY_TIMEOUT_MS);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      sendPing({ location_enabled: false, error_code: 'unsupported' });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        sendPing({
          location_enabled: true,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_meters: position.coords.accuracy ?? null,
        });
      },
      (error) => {
        sendPing({
          location_enabled: false,
          error_code: mapGeoError(error),
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 30_000,
      },
    );
  }, [finishInflight, hasEmployeeProfile, sendPing, userId]);

  useEffect(() => {
    if (!userId || !hasEmployeeProfile) return undefined;

    // Defer initial check out of the synchronous effect body
    const initialTimer = window.setTimeout(() => {
      reportNow();
    }, 0);

    const intervalTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        reportNow();
      }
    }, PING_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        reportNow();
      }
    };
    const onManualRefresh = () => reportNow();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(LOCATION_REFRESH_EVENT, onManualRefresh);

    let permStatus = null;
    const onPermissionChange = () => reportNow();
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          permStatus = status;
          status.addEventListener?.('change', onPermissionChange);
        })
        .catch(() => {});
    }

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(LOCATION_REFRESH_EVENT, onManualRefresh);
      permStatus?.removeEventListener?.('change', onPermissionChange);
      finishInflight();
    };
  }, [finishInflight, hasEmployeeProfile, reportNow, userId]);

  return {
    hasEmployeeProfile,
    location: meQuery.data?.location ?? null,
    assignedSchool: meQuery.data?.assigned_school ?? null,
    isChecking,
    reportNow,
  };
}

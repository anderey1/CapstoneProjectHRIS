import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../api/axios';
import { QUERY_KEYS } from '../../../api/queryKeys';

const INVALIDATE_KEYS = [
  QUERY_KEYS.ATTENDANCE,
  QUERY_KEYS.ATTENDANCE_SUMMARY,
  QUERY_KEYS.ATTENDANCE_PENDING_QUEUE,
  QUERY_KEYS.DTR_REPORTS,
  QUERY_KEYS.DASHBOARD_OPERATIONS,
  QUERY_KEYS.AUDIT_LOGS,
];

export function useAttendanceSummary({ month, cutoff, department, canViewQueue = false }) {
  const client = useQueryClient();

  const invalidateAll = () => {
    for (const key of INVALIDATE_KEYS) {
      client.invalidateQueries({ queryKey: [key] });
    }
  };

  const summaryQuery = useQuery({
    queryKey: [QUERY_KEYS.ATTENDANCE_SUMMARY, month, cutoff, department],
    queryFn: ({ signal }) =>
      api.get('attendance/summary/', { params: { month, cutoff, department }, signal }).then(r => r.data),
    enabled: Boolean(month),
  });

  const queueQuery = useQuery({
    queryKey: [QUERY_KEYS.ATTENDANCE_PENDING_QUEUE],
    queryFn: ({ signal }) => api.get('attendance/pending_queue/', { signal }).then(r => r.data),
    enabled: canViewQueue,
  });

  const approveMonthMutation = useMutation({
    mutationFn: ({ employeeId, targetMonth }) =>
      api.post('attendance/approve_dtr/', { employee_id: employeeId, month: targetMonth }).then(r => r.data),
    onSuccess: invalidateAll,
  });

  const bulkApproveMutation = useMutation({
    mutationFn: ({ targetMonth, targetDepartment }) =>
      api.post('attendance/bulk_approve/', { month: targetMonth, department: targetDepartment }).then(r => r.data),
    onSuccess: invalidateAll,
  });

  const unapproveMutation = useMutation({
    mutationFn: ({ employeeId, targetMonth, reason }) =>
      api.post('attendance/unapprove_dtr/', { employee_id: employeeId, month: targetMonth, reason }).then(r => r.data),
    onSuccess: invalidateAll,
  });

  return {
    summary: summaryQuery.data,
    isLoading: summaryQuery.isLoading,
    isError: summaryQuery.isError,
    refetch: summaryQuery.refetch,
    pendingQueue: queueQuery.data || [],
    queueLoading: queueQuery.isLoading,
    approveMonth: approveMonthMutation.mutateAsync,
    isApprovingMonth: approveMonthMutation.isPending,
    bulkApprove: bulkApproveMutation.mutateAsync,
    isBulkApproving: bulkApproveMutation.isPending,
    unapproveMonth: unapproveMutation.mutateAsync,
    isUnapproving: unapproveMutation.isPending,
  };
}

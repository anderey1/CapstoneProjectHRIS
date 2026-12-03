import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  RotateCw,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../api/axios';
import { QUERY_KEYS } from '../api/queryKeys';
import { useAuth } from '../context/AuthContext';

const notificationPath = item =>
  item.path ||
  ({
    registration: '/employees?tab=pending',
    leave: '/my-leaves',
    loan: '/my-loans',
    payroll: '/my-payslips',
  }[item.source_type]);

const MODULE_LABELS = {
  leave: 'Leave',
  loan: 'Loan',
  registration: 'Registration',
  document: 'Document',
  recruitment: 'Recruitment',
};

const getModuleLabel = (item, tab) => {
  const type = item.source_type || item.module || '';
  if (type.startsWith('payroll')) return 'Payroll';
  return MODULE_LABELS[type] || (tab === 'tasks' ? 'Task' : 'Update');
};

const formatTime = isoString => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((new Date() - date) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const container = useRef(null);
  const button = useRef(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('tasks');
  const [page, setPage] = useState(1);
  const key = [QUERY_KEYS.NOTIFICATIONS, user?.id];

  const summary = useQuery({
    queryKey: [...key, 'summary'],
    queryFn: ({ signal }) => api.get('notifications/summary/', { signal }).then(r => r.data),
    enabled: !!user?.id,
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
  });

  const list = useQuery({
    queryKey: [...key, tab, page],
    queryFn: ({ signal }) =>
      api.get(tab === 'tasks' ? 'notifications/tasks/' : 'notifications/', { params: { page }, signal }).then(r => r.data),
    enabled: open && !!user?.id,
  });

  const dismiss = useMutation({
    mutationFn: item =>
      api.post('notifications/dismiss/', item.id ? { notification_id: item.id } : { task_key: item.key }),
    onSuccess: (_, item) => {
      const dismissedTab = item.id ? 'updates' : 'tasks';
      client.setQueriesData({ queryKey: [...key, dismissedTab] }, data =>
        data && {
          ...data,
          count: Math.max(0, data.count - 1),
          results: data.results.filter(row => (item.id ? row.id !== item.id : row.key !== item.key)),
        }
      );
      client.setQueryData([...key, 'summary'], data =>
        data && {
          ...data,
          unread_updates: Math.max(0, data.unread_updates - (item.id && !item.read_at ? 1 : 0)),
          action_required: Math.max(0, data.action_required - (item.id ? 0 : 1)),
        }
      );
      setPage(1);
      setOpen(false);
      client.invalidateQueries({ queryKey: key });
      const path = notificationPath(item);
      if (path) navigate(path);
    },
  });

  useEffect(() => {
    const close = event => {
      if (container.current && !container.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const unread = summary.data?.unread_updates || 0;
  const actions = summary.data?.action_required || 0;
  const totalCount = actions + unread;

  return (
    <div
      ref={container}
      className="relative"
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className={`btn btn-ghost btn-square min-h-11 min-w-11 relative rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          open ? 'bg-slate-100 text-primary' : ''
        }`}
        aria-expanded={open}
        aria-controls="notification-panel"
        aria-label={`Notifications: ${actions} actions required, ${unread} unread updates`}
        onClick={() => {
          setOpen(!open);
          if (!open) summary.refetch();
        }}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {totalCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none tabular-nums text-white ring-2 ring-white">
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open && (
        <section
          id="notification-panel"
          role="region"
          aria-labelledby="notification-heading"
          className="fixed right-2 top-16 z-50 flex w-[calc(100vw-1rem)] max-w-sm flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[25rem] sm:max-w-[calc(100vw-2rem)]"
        >
          {/* Header */}
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2">
            <h2 id="notification-heading" className="text-sm font-semibold text-slate-900">
              Notifications
            </h2>
            <div className="flex items-center">
              <button
                type="button"
                className="btn btn-ghost btn-square min-h-11 min-w-11 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                title="Refresh notifications"
                aria-label="Refresh notifications"
                onClick={() => {
                  summary.refetch();
                  list.refetch();
                }}
                disabled={list.isFetching}
              >
                <RotateCw className={`h-4 w-4 ${list.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-square min-h-11 min-w-11 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                aria-label="Close notifications"
                onClick={() => {
                  setOpen(false);
                  button.current?.focus();
                }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Categories Tabs */}
          <div
            role="tablist"
            aria-label="Notification categories"
            className="grid grid-cols-2 border-b border-slate-200 bg-white px-4"
          >
            <button
              id="tab-tasks"
              type="button"
              role="tab"
              aria-selected={tab === 'tasks'}
              aria-controls="notification-list-panel"
              onClick={() => {
                setTab('tasks');
                setPage(1);
              }}
              className={`flex min-h-11 items-center justify-center gap-1.5 border-b-2 px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                tab === 'tasks'
                  ? 'border-primary font-semibold text-primary'
                  : 'border-transparent font-medium text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Action required</span>
              <span className="tabular-nums text-slate-500">({actions})</span>
            </button>

            <button
              id="tab-updates"
              type="button"
              role="tab"
              aria-selected={tab === 'updates'}
              aria-controls="notification-list-panel"
              onClick={() => {
                setTab('updates');
                setPage(1);
              }}
              className={`flex min-h-11 items-center justify-center gap-1.5 border-b-2 px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                tab === 'updates'
                  ? 'border-primary font-semibold text-primary'
                  : 'border-transparent font-medium text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Updates</span>
              <span className="tabular-nums text-slate-500">({unread})</span>
            </button>
          </div>

          {/* List Area */}
          <div
            id="notification-list-panel"
            role="tabpanel"
            aria-labelledby={tab === 'tasks' ? 'tab-tasks' : 'tab-updates'}
            className="max-h-[min(60vh,30rem)] overflow-y-auto divide-y divide-slate-200"
          >
            {list.isLoading && (
              <div className="p-4 space-y-3" role="status">
                <p className="sr-only">Loading notifications…</p>
                {[1, 2, 3].map(i => (
                  <div key={i} className="space-y-2 py-2 animate-pulse">
                    <div className="h-3 w-1/3 bg-slate-200 rounded" />
                    <div className="h-4 w-5/6 bg-slate-200 rounded" />
                  </div>
                ))}
              </div>
            )}

            {list.isError && (
              <div className="p-6 text-center" role="alert">
                <AlertCircle className="mx-auto h-5 w-5 text-error mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">Notifications couldn’t be loaded</p>
                <p className="mt-1 text-xs text-slate-600">There was a problem fetching your records.</p>
                <button
                  type="button"
                  onClick={() => list.refetch()}
                  className="mt-3 inline-flex min-h-11 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                >
                  Try again
                </button>
              </div>
            )}

            {list.data?.results?.length === 0 && (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                {tab === 'tasks' ? (
                  <CheckCircle2 className="h-5 w-5 text-[#15803d] mb-2" aria-hidden="true" />
                ) : (
                  <Inbox className="h-5 w-5 text-slate-400 mb-2" aria-hidden="true" />
                )}
                <p className="text-sm font-semibold text-slate-900">
                  {tab === 'tasks' ? 'All caught up' : 'No updates yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {tab === 'tasks'
                    ? 'Pending approvals and assigned tasks appear here.'
                    : 'Status changes on your requests appear here.'}
                </p>
              </div>
            )}

            {list.data?.results?.map(item => {
              const moduleLabel = getModuleLabel(item, tab);
              const isUnread = item.id && !item.read_at;
              const isTask = tab === 'tasks';
              const hasPath = Boolean(notificationPath(item));
              const isItemPending =
                dismiss.isPending &&
                (item.id ? dismiss.variables?.id === item.id : dismiss.variables?.key === item.key);

              return (
                <button
                  key={item.key || item.id}
                  type="button"
                  onClick={() => dismiss.mutate(item)}
                  disabled={dismiss.isPending}
                  aria-busy={isItemPending}
                  className={`group flex w-full items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:opacity-60 ${
                    isUnread
                      ? 'bg-blue-50/40 hover:bg-blue-50/70'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      isTask
                        ? 'bg-[#b45309]'
                        : isUnread
                          ? 'bg-primary'
                          : 'bg-transparent'
                    }`}
                    aria-hidden="true"
                  />

                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm leading-snug break-words ${
                        isUnread || isTask
                          ? 'font-semibold text-slate-900'
                          : 'font-normal text-slate-700'
                      }`}
                    >
                      {item.title}
                    </p>

                    <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                      <span
                        className={`font-medium ${
                          isTask ? 'text-[#b45309]' : isUnread ? 'text-primary' : 'text-slate-600'
                        }`}
                      >
                        {isTask ? `Action required · ${moduleLabel}` : moduleLabel}
                      </span>
                      {item.created_at && (
                        <>
                          <span aria-hidden="true">·</span>
                          <time
                            className="tabular-nums"
                            dateTime={item.created_at}
                            title={new Date(item.created_at).toLocaleString()}
                          >
                            {formatTime(item.created_at)}
                          </time>
                        </>
                      )}
                    </div>
                  </div>

                  {hasPath && (
                    <ChevronRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-primary"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}

            {dismiss.isError && (
              <p
                role="alert"
                className="p-3 mx-4 my-2 rounded-md bg-red-50 text-xs font-medium text-error border border-red-200"
              >
                Could not dismiss notification. Try again.
              </p>
            )}
          </div>

          {/* Pagination */}
          {list.data?.count > 10 && (
            <nav
              aria-label="Notification pages"
              className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600"
            >
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
                className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 font-medium text-primary hover:bg-slate-100 disabled:text-slate-400 disabled:hover:bg-transparent transition-colors"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <span className="font-medium tabular-nums text-slate-700">
                Page {page} of {Math.ceil(list.data.count / 10)}
              </span>
              <button
                type="button"
                disabled={page * 10 >= list.data.count}
                onClick={() => setPage(page + 1)}
                className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 font-medium text-primary hover:bg-slate-100 disabled:text-slate-400 disabled:hover:bg-transparent transition-colors"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}

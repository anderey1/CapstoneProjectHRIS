import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Users, 
  Wallet, 
  CalendarCheck, 
  FileText, 
  UserCircle,
  LogOut,
  Clock,
  BarChart2,
  KanbanSquare,
  ShieldAlert,
  ChevronRight,
  ChevronLeft,
  School,
  MapPin,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRBAC } from '../hooks/useRBAC';
import { ROLE_GROUPS } from '../utils/rbac';

const SidebarContent = ({ closeDrawer, isCollapsed, toggleCollapse }) => {
  const { user, logout } = useAuth();
  const { roleLabel } = useRBAC();
  const role = user?.role;
  const isSuperuser = Boolean(user?.is_superuser);
  const { search } = useLocation();
  const approvalsOpen = new URLSearchParams(search).get('tab') === 'approvals';
  const matchesLeaveTab = link => !link.to.startsWith('/my-leaves') || approvalsOpen === link.to.includes('tab=approvals');

  const isVisible = (link) => {
    if (!user) return false;
    if (isSuperuser) return Boolean(link.superuserOnly || link.includeSuperuser);
    if (link.superuserOnly) return false;
    return !link.roles || link.roles.includes(user.role);
  };

  const menuGroups = [
    {
      title: 'Overview',
      links: [
        { to: '/', icon: <LayoutDashboard className="w-4 h-4" />, label: 'Home Dashboard', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
      ]
    },
    {
      title: isSuperuser ? 'System Administration' : 'Human Resources & Staffing',
      links: [
        { to: '/employees', icon: <Users className="w-4 h-4" />, label: role === 'PRINCIPAL' ? 'School Teachers' : 'Personnel Directory', roles: ['HR', 'SUPERINTENDENT', 'ACCOUNTANT', 'PRINCIPAL'], includeSuperuser: true },
        { to: '/recruitment', icon: <KanbanSquare className="w-4 h-4" />, label: 'Applicant Board (MSP)', roles: ['HR', 'SUPERINTENDENT'] },
        { to: '/attendance-management', icon: <CalendarCheck className="w-4 h-4" />, label: role === 'PRINCIPAL' ? 'School Attendance' : 'Attendance Monitor', roles: ['HR', 'SUPERINTENDENT', 'ACCOUNTANT', 'PRINCIPAL'], includeSuperuser: true },
        { to: '/facility-map', icon: <MapPin className="w-4 h-4" />, label: role === 'PRINCIPAL' ? 'School Facility Map' : 'Facility Map', roles: ['HR', 'SUPERINTENDENT', 'PRINCIPAL'], includeSuperuser: true },
        { to: '/staff-dtr', icon: <FileText className="w-4 h-4" />, label: role === 'PRINCIPAL' ? 'School Staff DTR' : 'Staff Form 48 (DTR)', roles: ['HR', 'SUPERINTENDENT', 'ACCOUNTANT', 'PRINCIPAL'], includeSuperuser: true },
        { to: '/leave-management', icon: <Clock className="w-4 h-4" />, label: 'Leave Approvals (Form 6)', roles: ['HR', 'SUPERINTENDENT'] },
        { to: '/my-leaves?tab=approvals', icon: <Clock className="w-4 h-4" />, label: 'Teacher Leave Approvals', roles: ['PRINCIPAL'] },
        { to: '/performance-management', icon: <BarChart2 className="w-4 h-4" />, label: 'Performance Reviews', roles: ['HR', 'SUPERINTENDENT'] },
        { to: '/schools', icon: <School className="w-4 h-4" />, label: 'Schools', superuserOnly: true },
        { to: '/audit-logs', icon: <ShieldAlert className="w-4 h-4" />, label: 'Activity Logs', roles: ROLE_GROUPS.MANAGEMENT, includeSuperuser: true },
      ]
    },
    {
      title: 'Financial & Loan Services',
      links: [
        { to: '/payroll-management', icon: <Wallet className="w-4 h-4" />, label: 'Payroll Management', roles: ['HR', 'ACCOUNTANT', 'SUPERINTENDENT'] },
        { to: '/loan-management', icon: <FileText className="w-4 h-4" />, label: 'Loan Processing Center', roles: ['HR', 'ACCOUNTANT', 'SUPERINTENDENT'] },
      ]
    },
    {
      title: 'Employee Self-Service',
      links: [
        { to: '/attendance', icon: <CalendarCheck className="w-4 h-4" />, label: 'My Attendance', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
        { to: '/my-leaves', icon: <Clock className="w-4 h-4" />, label: 'My Leave Applications', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
        { to: '/my-payslips', icon: <Wallet className="w-4 h-4" />, label: 'My Payslips & W-2', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
        { to: '/my-loans', icon: <FileText className="w-4 h-4" />, label: 'My Provident Loans', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
        { to: '/my-performance', icon: <BarChart2 className="w-4 h-4" />, label: 'My IPCRF Ratings', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
      ]
    },
    {
      title: isSuperuser ? 'Account' : 'System & Security',
      links: [
        { to: '/profile', icon: <UserCircle className="w-4 h-4" />, label: 'My Account & PDS', roles: ROLE_GROUPS.ALL, includeSuperuser: true },
      ]
    }
  ];

  return (
      <aside className={`flex h-dvh min-h-0 max-w-[calc(100vw-2rem)] shrink-0 flex-col bg-deped-navy text-white border-r border-slate-800/40 overflow-hidden ${
      isCollapsed ? 'w-72 lg:w-20' : 'w-72'
    }`}>
      
      {/* Brand Section */}
      <div className={`shrink-0 border-b border-white/10 transition-all duration-300 overflow-x-hidden ${
        isCollapsed ? 'p-4 lg:p-3' : 'p-6'
      }`}>
        <div className={`flex items-center ${isCollapsed ? 'justify-between lg:justify-center' : 'justify-between'} gap-2 overflow-x-hidden`}>
          <div className="flex items-center gap-3 min-w-0 overflow-x-hidden">
            <div className={`bg-white rounded-xl flex items-center justify-center shadow-md overflow-hidden p-1 shrink-0 transition-all duration-300 ${
              isCollapsed ? 'w-11 h-11 lg:w-9 lg:h-9' : 'w-11 h-11'
            }`}>
              <img src="/Deped2.png" alt="DepEd Seal" width="44" height="44" className="w-full h-full object-contain" />
            </div>
            <div className={`min-w-0 ${isCollapsed ? 'lg:hidden' : 'block'}`}>
              <h2 className="font-bold text-base tracking-tight leading-none text-white">DepEd HRIS</h2>
              <p className="text-xs font-medium text-amber-300 tracking-wide mt-1 truncate">SDO Lucena City</p>
            </div>
          </div>

          {toggleCollapse && (
            <button
              type="button"
              onClick={toggleCollapse}
              className={`hidden lg:flex items-center justify-center min-w-11 min-h-11 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 ${
                isCollapsed ? 'lg:hidden' : ''
              }`}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              aria-expanded={!isCollapsed}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={closeDrawer} aria-label="Close navigation" className="lg:hidden flex min-h-11 min-w-11 items-center justify-center rounded-md text-white hover:bg-white/10">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* When collapsed on desktop, show small expand button */}
        {isCollapsed && toggleCollapse && (
          <div className="hidden lg:flex justify-center mt-2">
            <button
              type="button"
              onClick={toggleCollapse}
              className="flex items-center justify-center min-w-11 min-h-11 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              title="Expand sidebar"
              aria-label="Expand sidebar"
              aria-expanded={!isCollapsed}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Menu Area */}
      <nav aria-label="Main navigation" className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden space-y-6 transition-all duration-300 ${
        isCollapsed ? 'px-4 lg:px-2 py-6' : 'px-4 py-6'
      }`}>
        {menuGroups.map((group, idx) => {
          const visibleLinks = group.links.filter(isVisible);

          if (visibleLinks.length === 0) return null;

          return (
            <div key={idx} className="space-y-1 overflow-x-hidden">
              <h3 className={`px-3 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2 break-words ${
                isCollapsed ? 'lg:hidden' : 'block'
              }`}>
                {group.title}
              </h3>
              {isCollapsed && idx > 0 && (
                <div className="hidden lg:block border-t border-white/10 my-2 mx-1" />
              )}

              <div className="space-y-1">
                {visibleLinks.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    aria-current={matchesLeaveTab(link) ? undefined : null}
                    aria-label={link.label}
                    onClick={closeDrawer}
                    title={link.label}
                    className={({ isActive }) => `
                      flex items-center rounded-lg text-sm transition-colors min-h-[44px] overflow-hidden
                      ${isCollapsed 
                        ? 'px-3 lg:px-0 lg:justify-center justify-between' 
                        : 'px-3 justify-between'}
                      ${isActive && matchesLeaveTab(link)
                        ? 'bg-white/15 text-white font-semibold border-l-2 border-amber-400 ring-1 ring-white/20 shadow-sm' 
                        : 'text-slate-200 hover:bg-white/10 hover:text-white font-medium'}
                    `}
                  >
                    <div className={`flex flex-1 items-center gap-3 min-w-0 ${isCollapsed ? 'lg:justify-center' : ''}`}>
                      <span className="shrink-0 flex items-center justify-center">
                        {link.icon}
                      </span>
                      <span className={`min-w-0 py-2 break-words ${isCollapsed ? 'lg:hidden' : 'inline'}`}>
                        {link.label}
                      </span>
                    </div>
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div className={`shrink-0 border-t border-white/10 bg-black/15 transition-all duration-300 overflow-x-hidden ${
        isCollapsed ? 'p-4 lg:p-2' : 'p-4'
      }`}>
        <div 
          title={`${user?.username || 'User'} (${roleLabel})`}
          className={`flex items-center rounded-lg bg-white/5 border border-white/10 mb-3 overflow-hidden ${
            isCollapsed ? 'p-2.5 lg:p-1.5 lg:justify-center' : 'p-2.5 gap-3'
          }`}
        >
          <div className="avatar placeholder shrink-0">
            <div className="bg-amber-400 text-slate-900 rounded-lg w-9 h-9 font-bold text-xs uppercase flex items-center justify-center shadow-sm">
              {user?.username?.[0] || 'U'}
            </div>
          </div>
          <div className={`flex-1 min-w-0 ${isCollapsed ? 'lg:hidden' : 'block'}`}>
            <p className="text-xs font-semibold truncate text-white">{user?.username || 'Guest'}</p>
            <p className="text-xs font-medium text-amber-300 truncate">{roleLabel}</p>
          </div>
        </div>
        
        <button 
          type="button"
          onClick={() => {
            closeDrawer();
            logout();
          }}
          title="Sign Out"
          className={`btn btn-ghost btn-block min-h-11 text-red-300 hover:bg-red-500/15 hover:text-red-200 rounded-md text-sm font-medium cursor-pointer overflow-hidden ${
            isCollapsed ? 'justify-start lg:justify-center lg:px-0' : 'justify-start gap-2.5'
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className={isCollapsed ? 'lg:hidden' : 'inline'}>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};

export default SidebarContent;

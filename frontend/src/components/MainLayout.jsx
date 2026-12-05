import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import SidebarContent from './SidebarContent';
import Navbar from './Navbar';
import MobileBottomNav from './MobileBottomNav';
import AccessibleDialog from './common/AccessibleDialog';
import LocationTrackerBar from '../features/location/components/LocationTrackerBar';

/**
 * MainLayout Component
 * 
 * Provides the core responsive shell for the application.
 * Uses a mobile-first Drawer layout:
 * - On mobile (< lg): Sidebar is hidden behind a drawer toggle.
 * - On desktop (>= lg): Sidebar is permanently visible on the left.
 */
const MainLayout = () => {
  const { pathname } = useLocation();
  const isViewportLocked = pathname === '/facility-map';
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      setIsDesktop(media.matches);
      setIsDrawerOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleDrawer = () => setIsDrawerOpen(!isDrawerOpen);
  const closeDrawer = () => setIsDrawerOpen(false);

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar-collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  return (
    <div className={`flex min-h-dvh max-w-full ${isViewportLocked ? 'lg:h-dvh lg:overflow-hidden' : ''}`}>

      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded focus:bg-white focus:p-3 focus:text-primary focus:outline-2">Skip to main content</a>

      {/* Page Content */}
      <div className={`flex flex-1 flex-col min-h-screen bg-base-200/50 min-w-0 max-w-full overflow-x-clip ${isViewportLocked ? 'lg:h-dvh lg:min-h-0 lg:overflow-hidden' : ''}`}>
        <Navbar 
          toggleDrawer={toggleDrawer} 
          toggleCollapse={toggleCollapse} 
          isCollapsed={isCollapsed} 
          isDrawerOpen={isDrawerOpen}
        />
        <LocationTrackerBar />

        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 overflow-x-hidden pb-24 lg:pb-0 ${isViewportLocked ? 'overflow-y-auto lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden' : 'overflow-y-auto'}`}
        >

          {/* Main content injected here via react-router Outlet */}
          <div className={isViewportLocked ? 'w-full lg:flex lg:flex-1 lg:min-h-0 lg:flex-col' : 'container mx-auto'}>
            <Outlet />
          </div>
        </main>

        {/* Mobile-only Bottom Navigation Bar */}
        <MobileBottomNav toggleDrawer={toggleDrawer} isDrawerOpen={isDrawerOpen} />

        {/* Simple Mobile Footer Branding */}
        <footer className="p-4 text-center text-xs text-slate-400 lg:hidden mb-16">
          DepEd Lucena HRIS © 2026
        </footer>
      </div>

      {/* Sidebar / Drawer Side */}
      {isDesktop ? <div className="order-first sticky top-0 h-dvh shrink-0">
        <SidebarContent 
          closeDrawer={closeDrawer} 
          isCollapsed={isCollapsed}
          toggleCollapse={toggleCollapse}
        />
      </div> : (
        <AccessibleDialog
          open={isDrawerOpen}
          onClose={closeDrawer}
          labelledBy="mobile-navigation-title"
          dialogClassName="navigation-dialog"
          className="h-dvh"
        >
          <h2 id="mobile-navigation-title" className="sr-only">Main navigation</h2>
          <SidebarContent closeDrawer={closeDrawer} isCollapsed={false} />
        </AccessibleDialog>
      )}
    </div>
  );
};

export default MainLayout;

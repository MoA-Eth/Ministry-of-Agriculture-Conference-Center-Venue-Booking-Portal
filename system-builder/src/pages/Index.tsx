import { useState, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useApp } from '@/lib/app-context';
import AppShell from '@/components/AppShell';
import CalendarView from '@/components/CalendarView';
import VenuesPage from '@/components/VenuesPage';
import NewBookingForm from '@/components/NewBookingForm';
import MyBookings from '@/components/BookingsList'; 
import ManageBookings from '@/components/ManageBookings';
import Dashboard from '@/components/Dashboard';
import UserManagement from '@/components/UserManagement';
import VIPBookingForm from '@/components/VIPBookingForm';
import ManageServices from '@/components/ManageServices';
import VenueOperations from '@/components/VenueOperations'; 
import EmailTemplateManager from '@/components/MessageCenter';
import TechnicalTasks from '@/components/TechnicalTasks';
import CateringTasks from '@/components/CateringTasks';
import AuditLog from '@/components/AuditLog';
import BusinessRules from '@/components/BusinessRules';
import BillingAdmin from '@/components/BillingAdmin';
import ProfileSettings from '@/components/ProfileSettings';
import ManageDepartments from '@/components/ManageDepartments';
import ReportsPage from '@/components/ReportsPage';

function AppContent() {
  const { role, token } = useApp();
  const location = useLocation();
  
  const getInitialPage = () => {
    const hashWithQuery = window.location.hash.replace('#/', '').replace('#', '');
    const [hash] = hashWithQuery.split('?');
    const validPages = [
      'dashboard', 'reports', 'calendar', 'venues', 'new-booking', 'vip-booking', 
      'my-bookings', 'manage-bookings', 'user-management', 'manage-services', 'departments',
      'venue-operations', 'message-center', 'technical-tasks', 'catering-tasks',
      'audit-log', 'business-rules', 'billing-admin', 'profile-settings'
    ];
    if (hash && validPages.includes(hash)) {
      if (!token && !['calendar', 'venues', 'new-booking'].includes(hash)) {
        return 'calendar';
      }
      return hash;
    }
    return !token ? 'calendar' : 
      role === 'ict_admin' ? 'technical-tasks' :
      role === 'catering_support' ? 'catering-tasks' :
      ['system_admin', 'event_management', 'admin_finance', 'leadership'].includes(role) ? 'dashboard' : 
      'calendar';
  };
    
  const [page, setPage] = useState(getInitialPage);

  if (!token && !['calendar', 'venues', 'new-booking'].includes(page)) {
    return <Navigate to="/login" replace />;
  }

  useEffect(() => {
    const handleHash = () => {
      const hashWithQuery = (location.hash || window.location.hash).replace('#/', '').replace('#', '');
      const [hash] = hashWithQuery.split('?');
      
      const validPages = [
        'dashboard', 'reports', 'calendar', 'venues', 'new-booking', 'vip-booking', 
        'my-bookings', 'manage-bookings', 'user-management', 'manage-services', 'departments',
        'venue-operations', 'message-center', 'technical-tasks', 'catering-tasks',
        'audit-log', 'business-rules', 'billing-admin', 'profile-settings'
      ];
      
      if (hash && validPages.includes(hash)) {
        if (!token && !['calendar', 'venues', 'new-booking'].includes(hash)) {
          setPage('calendar');
        } else {
          setPage(hash);
        }
      } else if (!token) {
        setPage('calendar');
      }
    };

    handleHash(); 
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [location.hash, token]);

  const renderPage = () => {
    // Role-based access control
    const isSpecialist = ['ict_admin', 'catering_support'].includes(role);
    const isAdmin = ['system_admin', 'event_management', 'admin_finance', 'leadership'].includes(role);
    const isOrganizer = role === 'organizer';

    switch (page) {
      case 'dashboard': 
        return isAdmin ? <Dashboard /> : <CalendarView />;
      case 'reports':
        return isAdmin ? <ReportsPage /> : <CalendarView />;
      case 'calendar': 
        return <CalendarView />;
      case 'venues': 
        return <VenuesPage />;
      case 'new-booking': 
        return <NewBookingForm onComplete={() => setPage('my-bookings')} />;
      case 'vip-booking': 
        return isAdmin ? <VIPBookingForm onComplete={() => setPage('my-bookings')} /> : <CalendarView />;
      case 'my-bookings': 
        return <MyBookings />;
      case 'manage-bookings': 
        return isAdmin ? <ManageBookings /> : <CalendarView />;
      case 'user-management': 
        return role === 'system_admin' ? <UserManagement /> : <CalendarView />;
      case 'manage-services': 
        return isAdmin ? <ManageServices /> : <CalendarView />;
      case 'departments':
        return ['system_admin', 'event_management'].includes(role) ? <ManageDepartments /> : <CalendarView />;
      case 'venue-operations': 
        return isAdmin ? <VenueOperations /> : <CalendarView />;
      case 'message-center': 
        return role === 'system_admin' ? <EmailTemplateManager /> : <CalendarView />;
      case 'technical-tasks': 
        return (isSpecialist || isAdmin) ? <TechnicalTasks /> : <CalendarView />;
      case 'catering-tasks': 
        return (isSpecialist || isAdmin) ? <CateringTasks /> : <CalendarView />;
      case 'audit-log': 
        return isAdmin ? <AuditLog /> : <CalendarView />;
      case 'business-rules':
        return ['system_admin', 'event_management'].includes(role) ? <BusinessRules /> : <CalendarView />;
      case 'billing-admin':
        return role === 'admin_finance' ? <BillingAdmin /> : <CalendarView />;
      case 'profile-settings':
        return <ProfileSettings />;
      default: 
        return !token ? <CalendarView /> : (isAdmin ? <Dashboard /> : <CalendarView />);
    }
  };

  return (
    <AppShell 
      currentPage={page} 
      onNavigate={(p) => {
        setPage(p);
        window.location.hash = `#/${p}`;
      }}
    >
      {renderPage()}
    </AppShell>
  );
}

export default function Index() {
  return <AppContent />;
}
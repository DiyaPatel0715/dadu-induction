import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminBookingsPage } from './roles/admin/pages/AdminBookingsPage/index.jsx';
import { AdminEventsPage } from './roles/admin/pages/AdminEventsPage/index.jsx';
import { AdminGuestsPage } from './roles/admin/pages/AdminGuestsPage/index.jsx';
import { AdminHelpDeskPage } from './roles/admin/pages/AdminHelpDeskPage/index.jsx';
import { AdminHomePage } from './roles/admin/pages/AdminHomePage/index.jsx';
import { AdminSalesPage } from './roles/admin/pages/AdminSalesPage/index.jsx';
import { AttendeeHomePage } from './roles/attendee/pages/AttendeeHomePage/index.jsx';
import { MyPassesPage } from './roles/attendee/pages/MyPassesPage/index.jsx';
import { MySchedulePage } from './roles/attendee/pages/MySchedulePage/index.jsx';
import { WalletPage } from './roles/attendee/pages/WalletPage/index.jsx';
import { ClubBookingsPage } from './roles/club/pages/ClubBookingsPage/index.jsx';
import { ClubEventsPage } from './roles/club/pages/ClubEventsPage/index.jsx';
import { ClubHomePage } from './roles/club/pages/ClubHomePage/index.jsx';
import { ClubRedeemPage } from './roles/club/pages/ClubRedeemPage/index.jsx';
import { HelpDeskPage } from './roles/club/pages/HelpDeskPage/index.jsx';
import { GuestHomePage } from './roles/guest/pages/GuestHomePage/index.jsx';
import { EventDetailPage } from './roles/public/pages/EventDetailPage/index.jsx';
import { HomePage } from './roles/public/pages/HomePage/index.jsx';
import { LoginPage } from './roles/public/pages/LoginPage/index.jsx';
import { MapPage } from './roles/public/pages/MapPage/index.jsx';
import { NotFoundPage } from './roles/public/pages/NotFoundPage/index.jsx';
import { SchedulePage } from './roles/public/pages/SchedulePage/index.jsx';
import { CrowdPlannerPage } from './roles/vendor/pages/CrowdPlannerPage/index.jsx';
import { VendorHomePage } from './roles/vendor/pages/VendorHomePage/index.jsx';
import { VendorRedeemPage } from './roles/vendor/pages/VendorRedeemPage/index.jsx';
import { Footer } from './shared/components/Footer.jsx';
import { NavBar } from './shared/components/NavBar.jsx';
import { NeedHelpButton } from './shared/components/NeedHelpButton.jsx';
import { ProtectedRoute } from './shared/components/ProtectedRoute.jsx';
import { AuthProvider } from './shared/hooks/useAuth.jsx';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="app-shell">
          <NavBar />
          <div className="app-main">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/schedule" element={<SchedulePage />} />
              <Route path="/events/:slug" element={<EventDetailPage />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/guest" element={<GuestHomePage />} />

              <Route
                path="/attendee"
                element={
                  <ProtectedRoute allowedRoles={['attendee', 'club', 'admin']}>
                    <AttendeeHomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/attendee/wallet"
                element={
                  <ProtectedRoute allowedRoles={['attendee', 'club', 'admin']}>
                    <WalletPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/attendee/my-schedule"
                element={
                  <ProtectedRoute allowedRoles={['attendee', 'club']}>
                    <MySchedulePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/attendee/passes"
                element={
                  <ProtectedRoute allowedRoles={['attendee', 'club']} allowOffline>
                    <MyPassesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/club"
                element={
                  <ProtectedRoute allowedRoles={['club', 'admin']}>
                    <ClubHomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/club/bookings"
                element={
                  <ProtectedRoute allowedRoles={['club', 'admin']}>
                    <ClubBookingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/club/help-desk"
                element={
                  <ProtectedRoute allowedRoles={['club', 'admin']}>
                    <HelpDeskPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/club/redeem"
                element={
                  <ProtectedRoute allowedRoles={['club', 'admin']}>
                    <ClubRedeemPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/club/events"
                element={
                  <ProtectedRoute allowedRoles={['club', 'admin']}>
                    <ClubEventsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/vendor"
                element={
                  <ProtectedRoute allowedRoles={['vendor', 'admin']}>
                    <VendorHomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/vendor/redeem"
                element={
                  <ProtectedRoute allowedRoles={['vendor', 'admin']}>
                    <VendorRedeemPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/vendor/crowd-planner"
                element={
                  <ProtectedRoute allowedRoles={['vendor', 'admin']}>
                    <CrowdPlannerPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminHomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/bookings"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminBookingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/help-desk"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminHelpDeskPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/sales"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminSalesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/events"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminEventsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/guests"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminGuestsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </div>
          <Footer />
          <NeedHelpButton />
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}

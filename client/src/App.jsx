import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminBookingsPage } from './roles/admin/pages/AdminBookingsPage/index.jsx';
import { AdminHelpDeskPage } from './roles/admin/pages/AdminHelpDeskPage/index.jsx';
import { AdminHomePage } from './roles/admin/pages/AdminHomePage/index.jsx';
import { AttendeeHomePage } from './roles/attendee/pages/AttendeeHomePage/index.jsx';
import { ClubBookingsPage } from './roles/club/pages/ClubBookingsPage/index.jsx';
import { ClubHomePage } from './roles/club/pages/ClubHomePage/index.jsx';
import { HelpDeskPage } from './roles/club/pages/HelpDeskPage/index.jsx';
import { GuestHomePage } from './roles/guest/pages/GuestHomePage/index.jsx';
import { HomePage } from './roles/public/pages/HomePage/index.jsx';
import { LoginPage } from './roles/public/pages/LoginPage/index.jsx';
import { MapPage } from './roles/public/pages/MapPage/index.jsx';
import { NotFoundPage } from './roles/public/pages/NotFoundPage/index.jsx';
import { SchedulePage } from './roles/public/pages/SchedulePage/index.jsx';
import { VendorHomePage } from './roles/vendor/pages/VendorHomePage/index.jsx';
import { Footer } from './shared/components/Footer.jsx';
import { NavBar } from './shared/components/NavBar.jsx';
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
                path="/vendor"
                element={
                  <ProtectedRoute allowedRoles={['vendor', 'admin']}>
                    <VendorHomePage />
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
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </div>
          <Footer />
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}

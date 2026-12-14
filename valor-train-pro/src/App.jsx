import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Outlet, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ViewAsProvider } from '@/lib/ViewAsContext';
import { ThemeProvider } from '@/lib/ThemeContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import { Navigate } from 'react-router-dom';
import ProtectedRoute from '@/components/ProtectedRoute';
import AppLayout from '@/components/AppLayout';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import Home from '@/pages/Home';
import Workouts from '@/pages/Workouts';
import Nutrition from '@/pages/Nutrition';
import ProgressPage from '@/pages/Progress';
import WorkoutSession from '@/pages/WorkoutSession';
import AdminBookings from '@/pages/admin/Bookings';
import AdminAthletes from '@/pages/admin/Athletes';
import AthleteDetail from '@/pages/admin/AthleteDetail';
import AdminEnrollment from '@/pages/admin/Enrollment';
import { ProgramsList, ProgramDetail } from '@/pages/admin/Programs';
import ClassLog from '@/pages/admin/ClassLog';
import Today from '@/pages/admin/Today';
import ViewAsAthlete, { ViewAsPickerPage, ViewAsMessages } from '@/pages/admin/ViewAsAthlete';
import Messages from '@/pages/Messages';
import Account from '@/pages/Account';
import AdminMessages, { AdminMessageThread } from '@/pages/admin/Messages';
import Facility from '@/pages/Facility';
import AdminFacility from '@/pages/admin/Facility';
import AdminInvoicing from '@/pages/admin/Invoicing';
import InvoiceEdit from '@/pages/admin/InvoiceEdit';
import { useAuth as useAuthForHome } from '@/lib/AuthContext';

// Staff land on Today; parents on their athlete home; a renter-only login on the facility calendar.
const HomeRoute = () => { const { user } = useAuthForHome(); return user?.role === 'admin' ? <Today /> : user?.role === 'renter' ? <Navigate to="/facility" replace /> : <Home />; };
// Renters get the facility calendar; coaches have their own version of it.
const FacilityRoute = () => { const { user } = useAuthForHome(); return user?.role === 'admin' ? <Navigate to="/admin/facility" replace /> : <Facility />; };
// The family screens (messages, account, workouts) are not for a renter-only login.
const FamilyOnly = () => { const { user } = useAuthForHome(); return user?.role === 'renter' ? <Navigate to="/facility" replace /> : <Outlet />; };
import RequireEnrollment from '@/components/RequireEnrollment';
import Welcome from '@/pages/public/Welcome';
import Paid from '@/pages/public/Paid';
import Connect from '@/pages/Connect';
import ExternalRedirect from '@/components/ExternalRedirect';
import { SITE_ASSESSMENT_URL } from '@/lib/valor';
import RequireRole from '@/components/RequireRole';
import RequireWaiver from '@/components/RequireWaiver';
import RequireClassDays from '@/components/RequireClassDays';
import WaiverLink from '@/pages/public/WaiverLink';
import WaiverTeamLink from '@/pages/public/WaiverTeamLink';
import AdminWaivers from '@/pages/admin/Waivers';
import GiftRedeem from '@/pages/public/GiftRedeem';
import Clinic from '@/pages/public/Clinic';
import AdminClinic from '@/pages/admin/Clinic';
import GiftBuy from '@/pages/GiftBuy';
import GiftVoucher from '@/pages/GiftVoucher';

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      // Redirect to login automatically
      navigateToLogin();
      return null;
    }
  }

  // Render the main app
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* Cold leads book the free assessment on the website, not here. */}
      <Route path="/book/*" element={<ExternalRedirect to={SITE_ASSESSMENT_URL} />} />
      {/* Parent lands here from the login link a coach sends after the assessment. */}
      <Route path="/welcome" element={<Welcome />} />
      {/* Stripe sends the parent's phone here after paying from the coach's QR code. */}
      <Route path="/paid" element={<Paid />} />
      {/* Private per-athlete waiver link (email / front-desk QR). Works without a login. */}
      <Route path="/waiver/:token" element={<WaiverLink />} />
      {/* One link per outside team (Maniacs, Jr Bombers): the parent types the athlete's name. No login. */}
      <Route path="/waiver/team/:token" element={<WaiverTeamLink />} />
      {/* Gift codes (Black Friday 2026): the voucher's QR / the gift email land here. Works signed out. */}
      <Route path="/gift" element={<GiftRedeem />} />
      <Route path="/gift/:code" element={<GiftRedeem />} />
      {/* One clinic link for the Instagram DM (O-line clinic, 12/14/2026): pick a day, log in or sign up, pay. Works signed out. */}
      <Route path="/clinic/:key" element={<Clinic />} />
      <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to="/login" replace />} />}>
        <Route element={<AppLayout />}>
          {/* settings.waiver.required = 'screen': unsigned families sign before Home (Account + Messages stay open) */}
          <Route element={<RequireWaiver />}>
            {/* class days + time before the Jan 1 renewal (Valor 12/12/2026): settings.class_schedule.required */}
            <Route element={<RequireClassDays />}>
              <Route path="/" element={<HomeRoute />} />
            </Route>
          </Route>
          {/* facility rentals: what's open and "request a time", for logins that belong to a renter */}
          <Route path="/facility" element={<FacilityRoute />} />
          <Route element={<FamilyOnly />}>
            {/* messages are not behind enrollment: any family can hear from (and write to) the coaches */}
            <Route path="/messages" element={<Messages />} />
            <Route path="/account" element={<Account />} />
            <Route path="/connect" element={<Connect />} />
            {/* buy classes as a gift, and the voucher after paying (also reopened from Account) */}
            <Route path="/gift/buy" element={<GiftBuy />} />
            <Route path="/gift/voucher/:id" element={<GiftVoucher />} />
            {/* included with enrollment: unpaid families get the enroll-and-pay screen */}
            <Route element={<RequireWaiver />}>
              <Route element={<RequireEnrollment />}>
                <Route element={<RequireClassDays />}>
                  <Route path="/workouts" element={<Workouts />} />
                  <Route path="/nutrition" element={<Nutrition />} />
                  <Route path="/progress" element={<ProgressPage />} />
                  <Route path="/workout/:workoutId" element={<WorkoutSession />} />
                </Route>
              </Route>
            </Route>
          </Route>
          <Route element={<RequireRole roles={['admin']} />}>
            <Route path="/admin/bookings" element={<AdminBookings />} />
            <Route path="/admin/athletes" element={<AdminAthletes />} />
            <Route path="/admin/athletes/:id" element={<AthleteDetail />} />
            <Route path="/admin/enrollment" element={<AdminEnrollment />} />
            <Route path="/admin/clinic" element={<AdminClinic />} />
            <Route path="/admin/programs" element={<ProgramsList />} />
            <Route path="/admin/programs/:id" element={<ProgramDetail />} />
            <Route path="/admin/log" element={<ClassLog />} />
            <Route path="/admin/messages" element={<AdminMessages />} />
            <Route path="/admin/messages/:athleteId" element={<AdminMessageThread />} />
            <Route path="/admin/facility" element={<AdminFacility />} />
            <Route path="/admin/invoicing" element={<AdminInvoicing />} />
            <Route path="/admin/invoicing/new" element={<InvoiceEdit />} />
            <Route path="/admin/invoicing/:id/edit" element={<InvoiceEdit />} />
            <Route path="/admin/waivers" element={<AdminWaivers />} />
          </Route>
        </Route>
        {/* Own shell, not AppLayout: read-only, no admin sidebar/mobile menu —
            just the sticky bar plus the athlete's own nav, exactly as their
            login would look. */}
        <Route element={<RequireRole roles={['admin']} />}>
          <Route path="/admin/view-as-athlete" element={<ViewAsPickerPage />} />
          <Route path="/admin/view-as-athlete/:athleteId" element={<ViewAsAthlete />}>
            <Route index element={<Home />} />
            <Route path="messages" element={<ViewAsMessages />} />
            <Route path="account" element={<Account />} />
            <Route element={<RequireEnrollment />}>
              <Route path="workouts" element={<Workouts />} />
              <Route path="nutrition" element={<Nutrition />} />
              <Route path="progress" element={<ProgressPage />} />
              <Route path="workout/:workoutId" element={<WorkoutSession />} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App() {

  return (
    <ThemeProvider>
      <AuthProvider>
        <ViewAsProvider>
          <QueryClientProvider client={queryClientInstance}>
            <Router>
              <ScrollToTop />
              <AuthenticatedApp />
            </Router>
            <Toaster />
          </QueryClientProvider>
        </ViewAsProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App
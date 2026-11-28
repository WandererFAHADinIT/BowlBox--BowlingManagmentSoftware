import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom'

import { BookingPage } from './booking/BookingPage.tsx'
import { WalkInPaymentPage } from './payment/WalkInPaymentPage.tsx'
import { StaffApp } from './staff/StaffApp.tsx'
import { StaffAuthProvider } from './staff/StaffAuthProvider.tsx'
import { ScrollToTop } from './ui/ScrollToTop.tsx'
import { HomePage } from './website/HomePage.tsx'
import './staff/staff.css'

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/book" element={<BookingPage />} />
        <Route path="/pay/:token" element={<WalkInPaymentPage />} />
        <Route
          path="/staff/*"
          element={
            <StaffAuthProvider>
              <StaffApp />
            </StaffAuthProvider>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App

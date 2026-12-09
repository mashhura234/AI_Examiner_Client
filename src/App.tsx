import React, { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useNavigate, useLocation } from 'react-router-dom';
import { setNavigator } from './Services/navigatorService';
import { CommonService } from './Services/commonServices';
import { AuthProvider } from './Components/Contexts/auth/authProvider';
import { Navbar } from './Components/Layouts/Navbar';
import { Home } from './Components/Pages/Home';
import { Login } from './Components/Pages/Login';
import { Register } from './Components/Pages/Register';
import { Profile } from './Components/Pages/Profile';
import ESQ_Manage from './Components/Pages/ESQ_Manage';
import ExamAssessment from './Components/Pages/ExamAssessment';
import AssignStudents from './Components/Pages/AssignStudents';
import ExamHall from './Components/Pages/ExamHall';
import Grading from './Components/Pages/Grading';
import { ToastProvider } from './Components/Pages/GlassToast';

function NavigatorSetup() {
  const navigate = useNavigate();
  useEffect(() => {
    setNavigator(navigate);
  }, [navigate]);
  return null;
}

function AppContent() {
  const location = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(CommonService.IsAuthenticated());

  // Re-check authentication status on every route change or storage update
  useEffect(() => {
    setIsAuthenticated(CommonService.IsAuthenticated());
  }, [location.pathname]);

  // Hide the left sidebar only when inside the Exam Hall
  const isExamHall = location.pathname.startsWith('/exam-hall');

  return (
    <>
      {isAuthenticated && !isExamHall && <Navbar />}
      <Routes>
        {/* Active Application Routes */}
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/exams" element={<ESQ_Manage />} />
        <Route path="/exam-assessment" element={<ExamAssessment />} />
        <Route path="/faculty/assign-students" element={<AssignStudents />} />
        <Route path="/exam-hall/:participantId" element={<ExamHall />} />
        <Route path="/grading" element={<Grading />} />
        <Route path="/profile" element={<Profile />} />
      </Routes>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <NavigatorSetup />
          <AppContent />
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
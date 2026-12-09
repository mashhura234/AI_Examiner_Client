import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CommonService } from '../../Services/commonServices';
import { AuthService } from '../../Services/authServices';
import { examServices } from '../../Services/examServices';
import { syllabusServices } from '../../Services/syllabusServices';
import { questionServices } from '../../Services/questionServices';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import LandingPage from './LandingPage';
import '../../Styles/Home.css';

const API_BASE_URL = "https://localhost:7240";

interface AssessmentStats {
  invited: number;
  accepted: number;
  inProgress: number;
  completed: number;
  declined: number;
  absent: number;
}

export const Home: React.FC = () => {
  const isAuthenticated = CommonService.IsAuthenticated();
  const navigate = useNavigate();
  
  const [displayName, setDisplayName] = useState<string>('User');
  const [userInitial, setUserInitial] = useState<string>('U');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Live Dashboard Stats State
  const [activeExamsCount, setActiveExamsCount] = useState<number>(0);
  const [pendingSyllabusesCount, setPendingSyllabusesCount] = useState<number>(0);
  const [totalQuestionsCount, setTotalQuestionsCount] = useState<number>(0);
  const [draftsCount, setDraftsCount] = useState<number>(12);
  const [syllabusList, setSyllabusList] = useState<any[]>([]);
  const [assessmentStats, setAssessmentStats] = useState<AssessmentStats>({
    invited: 0,
    accepted: 0,
    inProgress: 0,
    completed: 0,
    declined: 0,
    absent: 0,
  });

  useEffect(() => {
    if (!isAuthenticated) return;

    document.body.classList.add('home-no-scroll');
    return () => {
      document.body.classList.remove('home-no-scroll');
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const fetchUserProfile = async () => {
      try {
        const profile = await AuthService.GetProfile();
        if (profile) {
          const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.trim() || profile.userName || 'User';
          setDisplayName(fullName);
          setUserInitial(fullName.charAt(0).toUpperCase());

          if (profile.profileImageUrl) {
            const cleanPath = profile.profileImageUrl.replace(/\\/g, "/");
            const fullImg = cleanPath.startsWith("http") 
              ? cleanPath 
              : `${API_BASE_URL}${cleanPath.startsWith("/") ? "" : "/"}${cleanPath}`;
            setAvatarUrl(fullImg);
          }
        }
      } catch (err) {
        console.error('Failed to fetch user profile for dashboard top bar', err);
        try {
          const storedUser = localStorage.getItem('user') || localStorage.getItem('userInfo') || localStorage.getItem('currentUser');
          if (storedUser) {
            const parsed = JSON.parse(storedUser);
            const name = parsed.firstName 
              ? `${parsed.firstName} ${parsed.lastName || ''}`.trim() 
              : parsed.name || parsed.userName || parsed.email || 'User';
            setDisplayName(name);
            setUserInitial(name.charAt(0).toUpperCase());
          }
        } catch (e) {
          // ignore
        }
      }
    };

    const fetchDashboardStats = async () => {
      try {
        const examsData = await examServices.getMyExams();
        const examArray = Array.isArray(examsData) ? examsData : [];
        
        const active = examArray.filter(ex => ex.status === 1 || !ex.status).length;
        setActiveExamsCount(active);

        let syllabusSum = 0;
        let questionSum = 0;
        let allSyllabi: any[] = [];

        for (const ex of examArray) {
          try {
            const syls = await syllabusServices.getSyllabusByExamId(ex.id);
            if (Array.isArray(syls)) {
              syllabusSum += syls.length;
              allSyllabi.push(...syls);
            }
          } catch {}

          try {
            const sets = await questionServices.getSetsByExam(ex.id);
            if (Array.isArray(sets)) {
              for (const set of sets) {
                const qs = await questionServices.getQuestionsBySet(set.id);
                if (Array.isArray(qs)) {
                  questionSum += qs.length;
                }
              }
            }
          } catch {}
        }

        setPendingSyllabusesCount(syllabusSum);
        if (questionSum > 0) {
          setTotalQuestionsCount(questionSum);
        }
        if (allSyllabi.length > 0) {
          setSyllabusList(allSyllabi.slice(0, 2));
        }

        try {
          const myExamsResponse: any = await assessmentPortalServices.getMyExams();
          const myExamsList = Array.isArray(myExamsResponse)
            ? myExamsResponse
            : Array.isArray(myExamsResponse?.items)
            ? myExamsResponse.items
            : Array.isArray(myExamsResponse?.data)
            ? myExamsResponse.data
            : [];

          const nextStats: AssessmentStats = {
            invited: 0,
            accepted: 0,
            inProgress: 0,
            completed: 0,
            declined: 0,
            absent: 0,
          };

          const now = Date.now();

          for (const item of myExamsList) {
            const examObj = item?.exam || item || {};
            const rawStatus =
              item?.participantStatus ??
              item?.ParticipantStatus ??
              item?.status ??
              item?.Status;
            const numericStatus = Number(rawStatus);
            const statusText = String(
              item?.statusName ?? item?.StatusName ?? rawStatus ?? ''
            ).toLowerCase();

            const endRaw = examObj?.endDate || item?.endDate || item?.EndDate;
            const endTime = endRaw ? new Date(endRaw).getTime() : NaN;
            const isExpired = !Number.isNaN(endTime) && endTime < now;

            const isCompleted = numericStatus === 4 || statusText.includes('complet');
            const isInProgress = numericStatus === 3 || statusText.includes('attend') || statusText.includes('progress');
            const isDeclined = numericStatus === 5 || statusText.includes('suspend') || statusText.includes('declin');
            const isAbsent =
              numericStatus === 6 ||
              statusText.includes('absent') ||
              (isExpired && !isCompleted && !isInProgress && !isDeclined);
            const isAccepted = numericStatus === 2 || statusText.includes('accept');

            if (isCompleted) {
              nextStats.completed += 1;
            } else if (isInProgress) {
              nextStats.inProgress += 1;
            } else if (isDeclined) {
              nextStats.declined += 1;
            } else if (isAbsent) {
              nextStats.absent += 1;
            } else if (isAccepted) {
              nextStats.accepted += 1;
            } else if (numericStatus === 1 || statusText.includes('invit')) {
              nextStats.invited += 1;
            }
          }

          setAssessmentStats(nextStats);
        } catch (err) {
          console.warn('Failed to load assessment stats for dashboard:', err);
        }
      } catch (err) {
        console.error('Failed to fetch dashboard analytics stats', err);
      }
    };

    fetchUserProfile();
    fetchDashboardStats();
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return <LandingPage />;
  }

  return (
    <div className="home-container">
      {/* Unified Header Banner: Dashboard Overview & User Profile Pill */}
      <div className="home-header-banner">
        <div className="dashboard-header-title">
          <h2>Dashboard Overview</h2>
        </div>

        <div className="home-profile-container">
          <div 
            className="home-user-pill" 
            onClick={() => navigate('/profile')}
            title="Go to Profile"
            style={{ cursor: 'pointer' }}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className="home-user-avatar-img" />
            ) : (
              <span className="user-avatar-initials">{userInitial}</span>
            )}
            <span className="user-fullname">{displayName}</span>
          </div>
        </div>
      </div>

      {/* 2x2 Glassmorphism Dashboard Cards */}
      <div className="home-dashboard-grid">
        
        {/* CARD 1: Exam & Syllabus Management */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">📄</div>
            <h3>Exam & Syllabus Management</h3>
          </div>

          <div className="home-stats-row">
            <div className="home-stat-box">
              <span className="home-stat-number">{activeExamsCount}</span>
              <span className="home-stat-label">Active Exams</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">{pendingSyllabusesCount}</span>
              <span className="home-stat-label">Pending Syllabuses</span>
            </div>
          </div>

          <ul className="home-syllabus-list">
            {syllabusList.length > 0 ? (
              syllabusList.map((s, idx) => (
                <li key={s.id || idx} className="home-syllabus-item">
                  <span>{s.topicName || s.title || 'Syllabus.pdf'}</span>
                  <div className="home-item-right">
                    <span className="home-badge active">Active</span>
                    <span className="home-dots">⋮</span>
                  </div>
                </li>
              ))
            ) : (
              <>
                <li className="home-syllabus-item">
                  <span>Syllabus.pdf</span>
                  <div className="home-item-right">
                    <span className="home-badge active">Active</span>
                    <span className="home-dots">⋮</span>
                  </div>
                </li>
                <li className="home-syllabus-item">
                  <span>Syllabus.pdf</span>
                  <div className="home-item-right">
                    <span className="home-badge pending">Pending</span>
                    <span className="home-dots">⋮</span>
                  </div>
                </li>
              </>
            )}
          </ul>

          <Link to="/exams" className="home-btn home-btn--primary">
            Manage &rarr;
          </Link>
        </div>

        {/* CARD 2: AI Question Generation Studio */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">✍️</div>
            <h3>AI Question Generation Studio</h3>
          </div>

          <div className="home-stats-row">
            <div className="home-stat-box">
              <span className="home-stat-number">{totalQuestionsCount}</span>
              <span className="home-stat-label">Total Questions Generated</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">{draftsCount}</span>
              <span className="home-stat-label">Drafts pending</span>
            </div>
          </div>

          <div className="home-prompt-box">
            <input type="text" placeholder="Quick AI Prompt Generator..." className="home-prompt-input" />
            <button className="home-btn home-btn--accent">+ Generate</button>
          </div>

          <Link
            to="/exams?section=ai"
            state={{ esqSection: 'ai' }}
            className="home-btn home-btn--primary"
            style={{ marginTop: '12px' }}
          >
            View Studio &rarr;
          </Link>
        </div>

        {/* CARD 3: Exam Assessment & Student Assignment */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">🎓</div>
            <div className="home-card-title-group">
              <h3>Exam Assessment & Assignment</h3>
              <p className="home-card-subtitle">
                Track exam responses, take assessments, and assign students.
              </p>
            </div>
          </div>

          <div className="home-assessment-grid">
            <div className="home-assessment-tile is-invited">
              <span className="home-assessment-num">{assessmentStats.invited}</span>
              <span className="home-assessment-label">Invited</span>
            </div>
            <div className="home-assessment-tile is-accepted">
              <span className="home-assessment-num">{assessmentStats.accepted}</span>
              <span className="home-assessment-label">Accepted</span>
            </div>
            <div className="home-assessment-tile is-progress">
              <span className="home-assessment-num">{assessmentStats.inProgress}</span>
              <span className="home-assessment-label">In Progress</span>
            </div>
            <div className="home-assessment-tile is-completed">
              <span className="home-assessment-num">{assessmentStats.completed}</span>
              <span className="home-assessment-label">Completed</span>
            </div>
            <div className="home-assessment-tile is-declined">
              <span className="home-assessment-num">{assessmentStats.declined}</span>
              <span className="home-assessment-label">Declined</span>
            </div>
            <div className="home-assessment-tile is-absent">
              <span className="home-assessment-num">{assessmentStats.absent}</span>
              <span className="home-assessment-label">Absent</span>
            </div>
          </div>

          <div className="home-quick-links-grid">
            <Link to="/exam-assessment" className="home-sub-btn">
              🎓 Exam Assessment &rarr;
            </Link>
            <Link to="/faculty/assign-students" className="home-sub-btn">
              📋 Assign Students &rarr;
            </Link>
          </div>
        </div>

        {/* CARD 4: Grading Portal (Replaced Performance Analytics & Reports) */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">📝</div>
            <h3>Grading Portal</h3>
          </div>

          <div className="home-stats-row">
            <div className="home-stat-box">
              <span className="home-stat-number">Evaluation</span>
              <span className="home-stat-label">Faculty Grading Desk</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">Publish</span>
              <span className="home-stat-label">Scores & Feedback</span>
            </div>
          </div>

          <div className="home-quick-links-grid" style={{ marginTop: '15px' }}>
            <Link to="/grading" className="home-sub-btn" style={{ width: '100%', textAlign: 'center', display: 'block' }}>
              📝 Open Grading Portal &rarr;
            </Link>
          </div>
        </div>

      </div>
    </div>
  );
};

export default Home;
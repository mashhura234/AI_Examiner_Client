import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CommonService } from '../../Services/commonServices';
import { AuthService } from '../../Services/authServices';
import { examServices } from '../../Services/examServices';
import { syllabusServices } from '../../Services/syllabusServices';
import { questionServices } from '../../Services/questionServices';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import { GradingServices } from '../../Services/gradingServices';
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

interface ActiveExamPreviewItem {
  id: number;
  title: string;
  syllabusSummary: string;
}

interface GradingPublishStats {
  published: number;
  unpublished: number;
}

const isPublishedSubmission = (row: any): boolean => {
  if (!row || typeof row !== 'object') return false;
  const rawStatus = row.resultStatus ?? row.ResultStatus;
  if (typeof rawStatus === 'string') {
    return rawStatus.trim().toLowerCase() === 'published';
  }
  const numStatus = Number(rawStatus);
  // ResultStatus enum: 0 = Draft/Pending, 1 = Processing, 2 = Published (fallback check for 3 if enum differs)
  return numStatus === 2 || numStatus === 3;
};

export const Home: React.FC = () => {
  const isAuthenticated = CommonService.IsAuthenticated();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState<string>('User');
  const [userInitial, setUserInitial] = useState<string>('U');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Live Dashboard Stats State
  const [activeExamsCount, setActiveExamsCount] = useState<number>(0);
  const [archivedExamsCount, setArchivedExamsCount] = useState<number>(0);
  const [totalSyllabiCount, setTotalSyllabiCount] = useState<number>(0);
  const [topActiveExams, setTopActiveExams] = useState<ActiveExamPreviewItem[]>([]);

  const [totalQuestionsCount, setTotalQuestionsCount] = useState<number>(0);
  const [draftsCount, setDraftsCount] = useState<number>(0);
  const [quickAiPrompt, setQuickAiPrompt] = useState<string>('');

  const [assessmentStats, setAssessmentStats] = useState<AssessmentStats>({
    invited: 0,
    accepted: 0,
    inProgress: 0,
    completed: 0,
    declined: 0,
    absent: 0,
  });

  const [gradingStats, setGradingStats] = useState<GradingPublishStats>({
    published: 0,
    unpublished: 0,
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
        const examArray: any[] = Array.isArray(examsData) ? examsData : [];

        const isArchivedExam = (ex: any) => ex?.status === 2 || ex?.status === 'Archived';
        const activeExams = examArray.filter(ex => !isArchivedExam(ex));
        const archivedExams = examArray.filter(ex => isArchivedExam(ex));

        setActiveExamsCount(activeExams.length);
        setArchivedExamsCount(archivedExams.length);

        let syllabusSum = 0;
        let questionSum = 0;
        const examSyllabusSummaryMap: Record<number, string> = {};
        const seenSubmissionIds = new Set<string>();
        let publishedSum = 0;
        let unpublishedSum = 0;

        for (const ex of examArray) {
          try {
            const sylResponse: any = await syllabusServices.getSyllabusByExamId(ex.id);
            const syls = Array.isArray(sylResponse)
              ? sylResponse
              : sylResponse?.syllabus || sylResponse?.items || sylResponse?.data || [];

            if (Array.isArray(syls)) {
              syllabusSum += syls.length;
              const topicNames = syls
                .filter((s: any) => Number(s?.status) !== 2)
                .map((s: any) => s?.topicName || s?.title || '')
                .filter(Boolean);
              examSyllabusSummaryMap[ex.id] =
                topicNames.length > 0
                  ? topicNames.join(', ')
                  : syls.length > 0
                  ? `${syls.length} syllabus item(s)`
                  : 'No syllabus added';
            } else {
              examSyllabusSummaryMap[ex.id] = 'No syllabus added';
            }
          } catch {
            examSyllabusSummaryMap[ex.id] = 'No syllabus added';
          }

          try {
            const setsResponse: any = await questionServices.getSetsByExam(ex.id);
            const sets = Array.isArray(setsResponse)
              ? setsResponse
              : setsResponse?.items || setsResponse?.data || [];

            for (const set of sets) {
              const qsResponse: any = await questionServices.getQuestionsBySet(set.id);
              const qs = Array.isArray(qsResponse)
                ? qsResponse
                : qsResponse?.items || qsResponse?.data || [];
              questionSum += qs.length;
            }
          } catch {}

          try {
            const pendingResponse: any = await GradingServices.getPendingSubmissions(Number(ex.id));
            const submissions = Array.isArray(pendingResponse)
              ? pendingResponse
              : Array.isArray(pendingResponse?.items)
              ? pendingResponse.items
              : Array.isArray(pendingResponse?.data)
              ? pendingResponse.data
              : [];

            for (const sub of submissions) {
              const pid = sub?.participantId ?? sub?.ParticipantId;
              const key = pid != null ? `p-${pid}` : `ex-${ex.id}-${JSON.stringify(sub)}`;
              if (seenSubmissionIds.has(key)) continue;
              seenSubmissionIds.add(key);

              if (isPublishedSubmission(sub)) {
                publishedSum += 1;
              } else {
                unpublishedSum += 1;
              }
            }
          } catch {}
        }

        setTotalSyllabiCount(syllabusSum);
        setTotalQuestionsCount(questionSum);
        setDraftsCount(0);
        setGradingStats({
          published: publishedSum,
          unpublished: unpublishedSum,
        });

        const firstFiveActive: ActiveExamPreviewItem[] = activeExams.slice(0, 5).map((ex: any) => ({
          id: Number(ex.id),
          title: ex.name || ex.title || `Exam #${ex.id}`,
          syllabusSummary: examSyllabusSummaryMap[ex.id] || ex.syllabusName || 'No syllabus added',
        }));
        setTopActiveExams(firstFiveActive);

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

  const handleOpenExamInAllExams = (examId: number) => {
    navigate('/exams', {
      state: {
        esqSection: 'list',
        highlightExamId: examId,
      },
    });
  };

  const handleQuickAiGenerate = () => {
    const trimmedPrompt = quickAiPrompt.trim();
    navigate('/exams?section=ai', {
      state: {
        esqSection: 'ai',
        ...(trimmedPrompt ? { quickAiPrompt: trimmedPrompt } : {}),
      },
    });
  };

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

        {/* TOP-LEFT: Exam & Syllabus Management */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">📄</div>
            <div className="home-card-title-group">
              <h3>Exam & Syllabus Management</h3>
              <p className="home-card-subtitle">
                Click any active exam row to jump directly to it in All Exams.
              </p>
            </div>
          </div>

          <div className="home-stats-row home-stats-row--three">
            <div className="home-stat-box">
              <span className="home-stat-number">{activeExamsCount}</span>
              <span className="home-stat-label">Active Exams</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">{archivedExamsCount}</span>
              <span className="home-stat-label">Archived Exams</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">{totalSyllabiCount}</span>
              <span className="home-stat-label">Total Syllabus</span>
            </div>
          </div>

          <div className="home-active-exams-scroll" role="region" aria-label="First 5 active exams">
            {topActiveExams.length > 0 ? (
              <ul className="home-syllabus-list">
                {topActiveExams.map(ex => (
                  <li
                    key={ex.id}
                    className="home-syllabus-item home-syllabus-item--clickable"
                    onClick={() => handleOpenExamInAllExams(ex.id)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenExamInAllExams(ex.id);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    title={`Open "${ex.title}" in All Exams`}
                  >
                    <div className="home-exam-row-main">
                      <span className="home-exam-row-title">{ex.title}</span>
                      <span className="home-exam-row-sep">•</span>
                      <span className="home-exam-row-syllabus">{ex.syllabusSummary}</span>
                    </div>
                    <div className="home-item-right">
                      <span className="home-badge active">Active</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="home-empty-preview">No active exams available.</div>
            )}
          </div>

          <Link to="/exams" state={{ esqSection: 'list' }} className="home-btn home-btn--primary">
            Manage &rarr;
          </Link>
        </div>

        {/* TOP-RIGHT: Exam Assessment & Assignment */}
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

        {/* BOTTOM-LEFT: AI Question Generation Studio */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">✍️</div>
            <div className="home-card-title-group">
              <h3>AI Question Generation Studio</h3>
              <p className="home-card-subtitle">
                Generate AI or manual questions from your syllabus.
              </p>
            </div>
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
            <input
              type="text"
              placeholder="Quick AI Prompt Generator..."
              className="home-prompt-input"
              value={quickAiPrompt}
              onChange={e => setQuickAiPrompt(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleQuickAiGenerate();
                }
              }}
            />
            <button
              type="button"
              className="home-btn home-btn--accent"
              onClick={handleQuickAiGenerate}
            >
              + Generate
            </button>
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

        {/* BOTTOM-RIGHT: Grading Portal */}
        <div className="home-dash-card">
          <div className="home-card-header">
            <div className="home-card-icon">📝</div>
            <div className="home-card-title-group">
              <h3>Grading Portal</h3>
              <p className="home-card-subtitle">
                Evaluate submissions and publish scores &amp; feedback.
              </p>
            </div>
          </div>

          <div className="home-stats-row">
            <div className="home-stat-box">
              <span className="home-stat-number">{gradingStats.published}</span>
              <span className="home-stat-label">Published</span>
            </div>
            <div className="home-stat-divider"></div>
            <div className="home-stat-box">
              <span className="home-stat-number">{gradingStats.unpublished}</span>
              <span className="home-stat-label">Unpublished</span>
            </div>
          </div>

          <Link to="/grading" className="home-btn home-btn--primary">
            📝 Open Grading Portal &rarr;
          </Link>
        </div>

      </div>
    </div>
  );
};

export default Home;
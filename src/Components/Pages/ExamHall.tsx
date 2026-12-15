import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import { AuthService } from '../../Services/authServices';
import { useToast } from './GlassToast';
import { useExamBrowserMonitor } from '../../hooks/useExamBrowserMonitor';
import type { ExamPaperResponse, SavedAnswerResponseDto, SaveAnswerDto } from '../../Models/assessmentPortalModel';
import '../../Styles/ExamHall.css';

const DEFAULT_DURATION_SECONDS = 5400; // Fallback: 1.5 hours in seconds

const resolveMediaUrl = (url?: string | null): string | null => {
  if (!url || !url.trim()) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const baseUrl = (import.meta.env.VITE_API_BASE_URL || 'https://localhost:7240').replace(/\/+$/, '');
  return `${baseUrl}/${url.replace(/^\/+/, '')}`;
};

const parseExamTimestamp = (rawDate: any): number => {
  if (!rawDate) return NaN;
  if (rawDate instanceof Date) return rawDate.getTime();
  if (typeof rawDate === 'number') return rawDate;
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    if (!trimmed) return NaN;
    // If ISO string has no timezone indicator (Z or +HH:MM / -HH:MM), parse as local time
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    const normalized = !hasTz && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)
      ? trimmed
      : trimmed;
    return new Date(normalized).getTime();
  }
  return NaN;
};

export const ExamHall: React.FC = () => {
  const { participantId } = useParams<{ participantId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const stateObj = (location.state as { examName?: string; setName?: string } | null) || null;

  const [examPaper, setExamPaper] = useState<ExamPaperResponse | null>(null);
  const [examTitle, setExamTitle] = useState<string>(stateObj?.examName || '');
  const [setName, setSetName] = useState<string>(stateObj?.setName || '');
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answersMap, setAnswersMap] = useState<{ [questionId: number]: { optionId?: number | null; description?: string } }>({});
  const [savedStatusMap, setSavedStatusMap] = useState<{ [questionId: number]: boolean }>({});

  const [candidateName, setCandidateName] = useState<string>('Student');
  const [timeRemaining, setTimeRemaining] = useState<number>(DEFAULT_DURATION_SECONDS);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const numericParticipantId = participantId ? Number(participantId) : null;
  const currentQuestion = examPaper?.questions[currentIndex];
  const isMonitoringEnabled = Boolean(
    numericParticipantId &&
    !Number.isNaN(numericParticipantId) &&
    !loading &&
    !error &&
    examPaper &&
    !isSubmitting
  );

  const { flushLogs } = useExamBrowserMonitor(
    numericParticipantId,
    currentQuestion?.id ?? null,
    isMonitoringEnabled
  );

  // Fetch Candidate Name, Exam Title, Set Name, StartDate Guard, Dynamic EndDate Timer & Exam Paper
  useEffect(() => {
    const initExamHall = async () => {
      try {
        setLoading(true);
        if (!participantId) return;

        // Fetch user profile for candidate name
        const profile = await AuthService.GetProfile();
        if (profile) {
          const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.trim() || profile.userName;
          setCandidateName(fullName);
        }

        const pId = Number(participantId);
        let resolvedExamTitle = stateObj?.examName?.trim() || '';
        let resolvedSetName = stateObj?.setName?.trim() || '';

        // Lookup exam details from assigned exams using participantId
        try {
          const myExams = await assessmentPortalServices.getMyExams();
          const matchedExam: any = Array.isArray(myExams)
            ? myExams.find((ex: any) => Number(ex.participantId ?? ex.ParticipantId ?? ex.id ?? ex.Id) === pId)
            : undefined;

          const examFromList = String(matchedExam?.examName ?? matchedExam?.ExamName ?? '').trim();
          const setFromList = String(matchedExam?.setName ?? matchedExam?.SetName ?? '').trim();

          if (examFromList) resolvedExamTitle = examFromList;
          if (setFromList) resolvedSetName = setFromList;

          const rawStart = matchedExam?.startDate ?? matchedExam?.StartDate;
          const rawEnd = matchedExam?.endDate ?? matchedExam?.EndDate;

          // Block entry if current time is before the scheduled exam startDate
          if (rawStart) {
            const startTimestamp = parseExamTimestamp(rawStart);
            if (!Number.isNaN(startTimestamp) && Date.now() < startTimestamp) {
              setError(
                `This exam has not started yet. Scheduled start time: ${new Date(startTimestamp).toLocaleString()}`
              );
              setLoading(false);
              return;
            }
          }

          // Calculate remaining seconds from matchedExam.endDate
          if (rawEnd) {
            const endTimestamp = parseExamTimestamp(rawEnd);
            if (!Number.isNaN(endTimestamp)) {
              const remainingSeconds = Math.floor((endTimestamp - Date.now()) / 1000);
              setTimeRemaining(remainingSeconds > 0 ? remainingSeconds : 0);
            }
          }
        } catch {
          // Ignore if exam list lookup fails so exam hall still loads
        }

        setExamTitle(resolvedExamTitle);
        setSetName(resolvedSetName);

        // Fetch exam paper and existing answers
        const paper = await assessmentPortalServices.getExamPaper(pId);
        setExamPaper(paper);

        const existingAnswers = await assessmentPortalServices.getMyAnswers(pId);
        const map: { [qId: number]: { optionId?: number | null; description?: string } } = {};
        const statusMap: { [qId: number]: boolean } = {};

        existingAnswers.forEach((ans: SavedAnswerResponseDto) => {
          map[ans.questionId] = { optionId: ans.optionId, description: ans.description || '' };
          statusMap[ans.questionId] = true;
        });
        setAnswersMap(map);
        setSavedStatusMap(statusMap);
      } catch (err: any) {
        setError(err?.response?.data || 'Failed to load exam session. Please ensure the exam is started.');
      } finally {
        setLoading(false);
      }
    };

    initExamHall();
  }, [participantId]);

  // Timer Countdown Effect
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeRemaining(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          void handleAutoSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTime = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  const formattedSetLabel = setName
    ? /^set\b/i.test(setName.trim())
      ? setName.trim()
      : `Set: ${setName.trim()}`
    : '';

  const currentQuestionImageUrl = resolveMediaUrl(currentQuestion?.imageUrl);

  const handleAnswerChange = (questionId: number, optionId?: number | null, description?: string) => {
    setAnswersMap(prev => ({
      ...prev,
      [questionId]: {
        optionId: optionId !== undefined ? optionId : prev[questionId]?.optionId,
        description: description !== undefined ? description : prev[questionId]?.description,
      },
    }));
    setSavedStatusMap(prev => ({ ...prev, [questionId]: false }));
  };

  const handleSaveProgress = async (questionId: number) => {
    if (!participantId) return;
    const ans = answersMap[questionId];
    const payload: SaveAnswerDto = {
      participantId: Number(participantId),
      questionId,
      optionId: ans?.optionId ?? null,
      description: ans?.description ?? null,
    };

    try {
      await assessmentPortalServices.saveAnswer(payload);
      setSavedStatusMap(prev => ({ ...prev, [questionId]: true }));
      toast.success('Answer progress saved.', 2200);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.response?.data || 'Failed to save progress.';
      toast.error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
    }
  };

  const handleAutoSubmit = async () => {
    if (!participantId) return;
    try {
      setIsSubmitting(true);
      const pId = Number(participantId);

      const savePromises = Object.entries(answersMap).map(([qId, ans]) =>
        assessmentPortalServices.saveAnswer({
          participantId: pId,
          questionId: Number(qId),
          optionId: ans?.optionId ?? null,
          description: ans?.description ?? null,
        }).catch(() => {})
      );
      await Promise.all(savePromises);

      await flushLogs();
      await assessmentPortalServices.submitExam(pId);
      toast.warning('Exam time expired. Your exam has been automatically submitted.');
      navigate('/exam-assessment');
    } catch {
      navigate('/exam-assessment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitExam = async () => {
    if (!participantId) return;
    const confirmed = await toast.confirm({
      title: 'Submit Exam',
      message: 'Are you sure you want to submit your exam? No further changes will be allowed.',
      confirmText: 'Submit Exam',
      variant: 'primary',
    });
    if (!confirmed) return;

    try {
      setIsSubmitting(true);
      const pId = Number(participantId);

      const savePromises = Object.entries(answersMap).map(([qId, ans]) =>
        assessmentPortalServices.saveAnswer({
          participantId: pId,
          questionId: Number(qId),
          optionId: ans?.optionId ?? null,
          description: ans?.description ?? null,
        }).catch(err => console.error(`Failed to save question ${qId}:`, err))
      );

      await Promise.all(savePromises);

      await flushLogs();
      await assessmentPortalServices.submitExam(pId);
      toast.success('Exam submitted successfully!');
      navigate('/exam-assessment');
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.response?.data || 'Failed to submit exam.';
      toast.error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="exam-hall-loading">
        <div className="exam-spinner"></div>
        <p>Loading Online Exam Hall...</p>
      </div>
    );
  }

  if (error || !examPaper) {
    return (
      <div className="exam-hall-error">
        <div className="exam-card error-card">
          <h3>Exam Access Error</h3>
          <p>{error || 'Exam paper not found.'}</p>
          <button onClick={() => navigate('/exam-assessment')} className="exam-btn exam-btn--primary">
            Back to Assigned Exams
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="exam-hall-container">
      {/* Top Header */}
      <header className="exam-header">
        <div className="exam-brand">
          <span className="exam-brand-icon">📖</span>
          <h3>AI EXAMINER</h3>
          {examTitle && (
            <>
              <span className="exam-title-divider" aria-hidden="true">|</span>
              <span className="exam-header-title" title={examTitle}>{examTitle}</span>
            </>
          )}
          {formattedSetLabel && (
            <span className="exam-set-badge" title={formattedSetLabel}>
              {formattedSetLabel}
            </span>
          )}
        </div>

        <div className="exam-timer-box">
          <span className="timer-label">Time Remaining</span>
          <span className="timer-display">{formatTime(timeRemaining)}</span>
        </div>

        <div className="exam-header-right">
          <span className="candidate-info">Candidate: <strong>{candidateName}</strong></span>
          <button onClick={handleSubmitExam} disabled={isSubmitting} className="exam-submit-btn">
            {isSubmitting ? 'Submitting...' : 'Submit Exam'}
          </button>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="exam-body-grid">

        {/* Left Sidebar: Question Navigator */}
        <aside className="exam-sidebar">
          <h4 className="sidebar-title">Questions</h4>
          <div className="question-grid">
            {examPaper.questions.map((q, idx) => {
              const isAnswered = savedStatusMap[q.id] || (answersMap[q.id]?.optionId !== undefined && answersMap[q.id]?.optionId !== null) || (answersMap[q.id]?.description && answersMap[q.id]?.description?.trim() !== '');
              const isCurrent = idx === currentIndex;

              let btnClass = 'q-nav-btn';
              if (isCurrent) btnClass += ' current';
              else if (isAnswered) btnClass += ' answered';
              else btnClass += ' unanswered';

              return (
                <button
                  key={q.id}
                  onClick={() => setCurrentIndex(idx)}
                  className={btnClass}
                  title={`Question ${idx + 1}`}
                >
                  <span className="q-num">{idx + 1}</span>
                  <span className="q-label">Question {idx + 1}</span>
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="question-legend">
            <div className="legend-item">
              <span className="legend-box answered"></span>
              <span>Answered</span>
            </div>
            <div className="legend-item">
              <span className="legend-box current"></span>
              <span>Current</span>
            </div>
            <div className="legend-item">
              <span className="legend-box unanswered"></span>
              <span>Unanswered</span>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="exam-main-content">
          {currentQuestion && (
            <div className="exam-question-card">
              <div className="question-top-bar">
                <h3>Question {currentIndex + 1} of {examPaper.totalQuestions}</h3>
                <span className="marks-badge">{currentQuestion.marks} Marks</span>
              </div>

              <p className="question-text">{currentQuestion.title}</p>
              {currentQuestion.description && <p className="question-subtext">{currentQuestion.description}</p>}

              {currentQuestionImageUrl && (
                <div className="question-image-box" style={{ margin: '14px 0' }}>
                  <img
                    src={currentQuestionImageUrl}
                    alt={currentQuestion.title || `Question ${currentIndex + 1}`}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '320px',
                      objectFit: 'contain',
                      borderRadius: '8px',
                      border: '1px solid rgba(0, 0, 0, 0.08)',
                    }}
                  />
                </div>
              )}

              {/* Render Options if MCQ */}
              {currentQuestion.options && currentQuestion.options.length > 0 ? (
                <div className="options-container">
                  <p className="section-subtitle">Select your answer:</p>
                  {currentQuestion.options.map((opt, optIdx) => {
                    const isSelected = answersMap[currentQuestion.id]?.optionId === opt.id;
                    const optionLetter = String.fromCharCode(65 + optIdx);
                    const optImageUrl = resolveMediaUrl(opt.imageUrl);

                    return (
                      <label
                        key={opt.id}
                        className={`option-label ${isSelected ? 'selected' : ''}`}
                        onClick={() => handleAnswerChange(currentQuestion.id, opt.id)}
                      >
                        <input
                          type="radio"
                          name={`q_${currentQuestion.id}`}
                          checked={isSelected}
                          onChange={() => handleAnswerChange(currentQuestion.id, opt.id)}
                        />
                        <span className="option-badge">({optionLetter})</span>
                        <span className="option-title">{opt.title}</span>
                        {optImageUrl && (
                          <img
                            src={optImageUrl}
                            alt={opt.title || `Option ${optionLetter}`}
                            style={{
                              maxHeight: '90px',
                              maxWidth: '180px',
                              objectFit: 'contain',
                              borderRadius: '6px',
                              marginLeft: 'auto',
                            }}
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              ) : (
                /* Render Descriptive Textarea */
                <div className="descriptive-container">
                  <div className="editor-toolbar">
                    <button type="button" title="Bold"><strong>B</strong></button>
                    <button type="button" title="Italic"><em>I</em></button>
                    <span className="toolbar-divider">|</span>
                    <button type="button" title="Bullet List">☰</button>
                    <button type="button" title="Numbered List">≡</button>
                    <button type="button" title="Code Block">&lt;/&gt;</button>
                  </div>
                  <textarea
                    rows={6}
                    placeholder="Type your detailed answer here..."
                    value={answersMap[currentQuestion.id]?.description || ''}
                    onChange={(e) => handleAnswerChange(currentQuestion.id, undefined, e.target.value)}
                    className="exam-textarea"
                  />
                </div>
              )}

              {/* Bottom Navigation */}
              <div className="exam-bottom-nav">
                <button
                  onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))}
                  disabled={currentIndex === 0}
                  className="exam-nav-btn back-btn"
                >
                  &larr; Back
                </button>

                <div className="save-progress-indicator">
                  <button
                    onClick={() => handleSaveProgress(currentQuestion.id)}
                    className="save-progress-btn"
                  >
                    Save Progress {savedStatusMap[currentQuestion.id] ? '✓' : ''}
                  </button>
                </div>

                <button
                  onClick={() => setCurrentIndex(prev => Math.min(examPaper.questions.length - 1, prev + 1))}
                  disabled={currentIndex === examPaper.questions.length - 1}
                  className="exam-nav-btn next-btn"
                >
                  Next Question &rarr;
                </button>
              </div>
            </div>
          )}
        </main>

      </div>
    </div>
  );
};

export default ExamHall;
import React, { useEffect, useState } from 'react';
import axios from '../../interceptor';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import { examServices } from '../../Services/examServices';
import { syllabusServices } from '../../Services/syllabusServices';
import { useToast } from './GlassToast';

// Matches AI_Examiner.Models.Enums.ParticipantStatus
const PARTICIPANT_STATUS = {
  Invited: 1,
  Accepted: 2,
  Attended: 3,   // In-progress
  Completed: 4,  // Submitted
  Suspended: 5,  // Declined / Suspended
  Absent: 6,
} as const;

// Matches AI_Examiner.Models.Enums.ParticipantType
const PARTICIPANT_TYPE = {
  Online: 1,
  Offline: 2,
} as const;

// Matches AI_Examiner.Models.Enums.ResultStatus
const RESULT_STATUS = {
  Inactive: 1,
  Processing: 2,
  Published: 3,
  Suspended: 4,
} as const;

const getRecentInviteOrderValue = (item: any): number => {
  const rawId = item?.participantId ?? item?.ParticipantId ?? item?.id ?? item?.Id;
  const numericId = Number(rawId);
  if (!Number.isNaN(numericId) && numericId > 0) {
    return numericId;
  }

  const examObj = item?.exam || item || {};
  const startRaw = examObj?.startDate || item?.startDate || item?.StartDate;
  if (startRaw) {
    const parsedStart = new Date(startRaw).getTime();
    if (!Number.isNaN(parsedStart)) return parsedStart;
  }

  return 0;
};

const resolveBackendFileUrl = (relativeOrFullUrl?: string | null): string => {
  if (!relativeOrFullUrl) return '';
  const trimmed = String(relativeOrFullUrl).trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) return trimmed;

  const baseUrl = axios.defaults.baseURL || '';
  const serverOrigin = baseUrl.replace(/\/api\/?$/i, '').replace(/\/$/, '');
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  return `${serverOrigin}${normalizedPath}`;
};

const formatCountdown = (diffMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  return days > 0 ? `${days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
};

export const ExamAssessment: React.FC = () => {
  const toast = useToast();

  const [assignedExams, setAssignedExams] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'invited' | 'active' | 'completed' | 'closed'>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'online' | 'offline'>('all');

  const [currentPage, setCurrentPage] = useState<number>(1);
  const examsPerPage = 5;

  const [examSyllabusMap, setExamSyllabusMap] = useState<{ [key: string]: string }>({});
  const [examAssignedByMap, setExamAssignedByMap] = useState<{ [key: string]: string }>({});

  // 6-Digit Numeric Invitation Code State (keyed by participantId)
  const [invitationCodeMap, setInvitationCodeMap] = useState<{ [participantId: number]: string }>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlParticipantId = Number(params.get('participantId'));
    const urlCode = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);
    if (!Number.isNaN(urlParticipantId) && urlParticipantId > 0 && urlCode) {
      return { [urlParticipantId]: urlCode };
    }
    return {};
  });

  // Offline PDF Upload State (keyed by participantId)
  const [selectedPdfMap, setSelectedPdfMap] = useState<{ [participantId: number]: File | null }>({});
  const [uploadingPdfMap, setUploadingPdfMap] = useState<{ [participantId: number]: boolean }>({});

  // Result Modal State
  const [isResultModalOpen, setIsResultModalOpen] = useState<boolean>(false);
  const [examResultData, setExamResultData] = useState<any>(null);

  // Live 1-second tick for pre-start countdowns
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Reset pagination to page 1 when search, status, or mode filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, modeFilter]);

  const fetchAssignedExams = async () => {
    try {
      setLoading(true);

      let examsList: any[] = [];

      try {
        const data = await assessmentPortalServices.getMyExams();
        if (Array.isArray(data) && data.length > 0) {
          examsList = data;
        }
      } catch (e) {
        console.warn('assessmentPortalServices.getMyExams failed, trying examServices...', e);
      }

      if (examsList.length === 0) {
        try {
          const data = await examServices.getMyExams();
          if (Array.isArray(data) && data.length > 0) {
            examsList = data;
          }
        } catch (e) {
          console.warn('examServices.getMyExams failed:', e);
        }
      }

      setAssignedExams(examsList);

      // If URL has ?code=XXXXXX without participantId, pre-fill the first pending invitation
      const params = new URLSearchParams(window.location.search);
      const urlParticipantId = Number(params.get('participantId'));
      const urlCode = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);
      if (urlCode && (Number.isNaN(urlParticipantId) || urlParticipantId <= 0)) {
        const firstInvited = examsList.find(item => {
          const rawStatus = item.participantStatus ?? item.ParticipantStatus ?? (item.exam ? item.status : undefined);
          return Number(rawStatus ?? PARTICIPANT_STATUS.Invited) === PARTICIPANT_STATUS.Invited;
        });
        const fallbackPid = Number(firstInvited?.participantId ?? firstInvited?.ParticipantId ?? firstInvited?.id);
        if (!Number.isNaN(fallbackPid) && fallbackPid > 0) {
          setInvitationCodeMap(prev => ({ ...prev, [fallbackPid]: prev[fallbackPid] || urlCode }));
        }
      }

      // Fetch master exams list to correctly resolve Exam IDs
      let masterExams: any[] = [];
      try {
        const res = await axios.get('/Exams');
        masterExams = Array.isArray(res.data) ? res.data : (res.data?.items || []);
      } catch (e) {
        console.warn('Could not fetch master exams list', e);
      }

      const syllabusTempMap: { [key: string]: string } = {};
      const assignedByTempMap: { [key: string]: string } = {};

      for (const item of examsList) {
        const examObj = item.exam || item;
        const initialExamId = item.examId || examObj.id || item.id || item.ExamId;
        const examName = item.examName || item.ExamName || examObj.name;
        const participantId = item.participantId ?? item.ParticipantId ?? item.id;

        // 1. Check if syllabus is already embedded in the API response object
        let embeddedSyllabus = item.syllabus || examObj.syllabus || item.exam?.syllabus;
        let resolvedTopic = '';

        if (Array.isArray(embeddedSyllabus) && embeddedSyllabus.length > 0) {
          resolvedTopic = embeddedSyllabus
            .map((s: any) => s.title || s.topicName || '')
            .filter(Boolean)
            .join(', ');
        }

        // 2. If not embedded, fetch via master exams or syllabus service
        if (!resolvedTopic) {
          const foundMasterExam = masterExams.find(e =>
            e.id === initialExamId ||
            (e.name && examName && e.name.toLowerCase() === examName.toLowerCase())
          );
          const targetExamId = foundMasterExam?.id || initialExamId;

          if (targetExamId) {
            try {
              const sylResponse: any = await syllabusServices.getSyllabusByExamId(targetExamId);
              let syllabusArray: any[] = [];
              if (Array.isArray(sylResponse)) {
                syllabusArray = sylResponse;
              } else if (sylResponse && typeof sylResponse === 'object') {
                syllabusArray = sylResponse.syllabus || sylResponse.items || sylResponse.data || [];
              }

              if (syllabusArray.length > 0) {
                resolvedTopic = syllabusArray
                  .map((s: any) => s.title || s.topicName || '')
                  .filter(Boolean)
                  .join(', ');
              }
            } catch (err) {
              console.warn(`Could not fetch syllabus for exam ID ${targetExamId}`, err);
            }
          }
        }

        // 3. Fallback to 'General Syllabus'
        const finalTopic = resolvedTopic || examObj.syllabusName || examObj.topicName || 'General Syllabus';

        syllabusTempMap[participantId] = finalTopic;
        if (initialExamId) syllabusTempMap[initialExamId] = finalTopic;

        const assignedByFullName =
          item.assignedByName ||
          item.AssignedByName ||
          item.assignedByFullName ||
          item.AssignedByFullName ||
          examObj.assignedByName ||
          examObj.AssignedByName ||
          '';

        const assignedByUserName =
          item.assignedByUserName ||
          item.AssignedByUserName ||
          examObj.assignedByUserName ||
          examObj.AssignedByUserName ||
          '';

        const assignedByDisplay =
          String(assignedByFullName).trim() ||
          String(assignedByUserName).trim() ||
          'Faculty / Admin';

        assignedByTempMap[participantId] = assignedByDisplay;
        if (initialExamId) assignedByTempMap[initialExamId] = assignedByDisplay;
      }

      setExamSyllabusMap(syllabusTempMap);
      setExamAssignedByMap(assignedByTempMap);

    } catch (err: any) {
      console.error('Error in fetchAssignedExams:', err);
      toast.error('Failed to load assigned exams.');
      setAssignedExams([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAssignedExams();
  }, []);

  const handleInvitationCodeChange = (participantId: number, value: string) => {
    const digitsOnly = value.replace(/\D/g, '').slice(0, 6);
    setInvitationCodeMap(prev => ({ ...prev, [participantId]: digitsOnly }));
  };

  const handleAccept = async (participantId: number) => {
    const enteredCode = (invitationCodeMap[participantId] || '').trim();
    if (enteredCode.length !== 6) {
      toast.warning('Please enter the 6-digit numeric invitation code sent to your email.');
      return;
    }

    try {
      await assessmentPortalServices.respondInvitation({
        participantId: Number(participantId),
        accept: true,
        invitationCode: enteredCode,
      });
      toast.success('Exam invitation verified and accepted successfully.');
      setInvitationCodeMap(prev => {
        const next = { ...prev };
        delete next[participantId];
        return next;
      });
      fetchAssignedExams();
    } catch (err: any) {
      console.error('Accept invitation failed:', err?.response || err);
      const errDetail = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to accept invitation.';
      toast.error(typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail));
    }
  };

  const handleDecline = async (participantId: number) => {
    const confirmed = await toast.confirm({
      title: 'Decline Invitation',
      message: 'Are you sure you want to decline this exam invitation?',
      confirmText: 'Decline',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await assessmentPortalServices.respondInvitation({ participantId: Number(participantId), accept: false });
      toast.info('Exam invitation declined.');
      fetchAssignedExams();
    } catch (err: any) {
      console.error('Decline invitation failed:', err?.response || err);
      const errDetail = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to decline invitation.';
      toast.error(typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail));
    }
  };

  const handleStartExam = async (participantId: number, startDateObj: Date | null) => {
    if (startDateObj && !isNaN(startDateObj.getTime()) && Date.now() < startDateObj.getTime()) {
      toast.warning(`Entry blocked until exam starts (${startDateObj.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}).`);
      return;
    }

    try {
      const res = await axios.post(`/Participants/start/${participantId}`);
      toast.success(res.data?.message || 'Exam started successfully!');
      window.location.href = `/exam-hall/${participantId}`;
    } catch (err: any) {
      const errDetail = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to start exam.';
      toast.error(typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail));
    }
  };

  const handlePdfFileChange = (participantId: number, file: File | null) => {
    if (!file) {
      setSelectedPdfMap(prev => ({ ...prev, [participantId]: null }));
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      toast.warning('Only PDF documents (.pdf) are allowed for offline answer sheet upload.');
      setSelectedPdfMap(prev => ({ ...prev, [participantId]: null }));
      return;
    }

    setSelectedPdfMap(prev => ({ ...prev, [participantId]: file }));
  };

  const handleUploadOfflinePdf = async (participantId: number, startDateObj: Date | null) => {
    if (startDateObj && !isNaN(startDateObj.getTime()) && Date.now() < startDateObj.getTime()) {
      toast.warning(`Submission blocked until exam starts (${startDateObj.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}).`);
      return;
    }

    const file = selectedPdfMap[participantId];
    if (!file) {
      toast.warning('Please select a PDF answer sheet file before uploading.');
      return;
    }

    const confirmed = await toast.confirm({
      title: 'Submit Offline Answer Sheet',
      message: `Upload "${file.name}" and submit your offline exam? No further changes will be allowed.`,
      confirmText: 'Upload & Submit',
      variant: 'primary',
    });
    if (!confirmed) return;

    try {
      setUploadingPdfMap(prev => ({ ...prev, [participantId]: true }));

      const res = await assessmentPortalServices.uploadOfflineScript(participantId, file);

      toast.success(res?.message || 'Offline answer sheet PDF uploaded and submitted successfully!');
      setSelectedPdfMap(prev => ({ ...prev, [participantId]: null }));
      fetchAssignedExams();
    } catch (err: any) {
      console.error('Offline PDF upload failed:', err?.response || err);
      const errDetail = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to upload PDF answer sheet.';
      toast.error(typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail));
    } finally {
      setUploadingPdfMap(prev => ({ ...prev, [participantId]: false }));
    }
  };

  const handleViewResult = async (participantId: number) => {
    try {
      const res = await assessmentPortalServices.getMyResult(participantId);
      setExamResultData(res);
      setIsResultModalOpen(true);
    } catch (err: any) {
      const errDetail = err?.response?.data?.message || err?.response?.data || err?.message || 'Result not published or available yet.';
      toast.error(typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail));
    }
  };

  const sortedExams = [...assignedExams].sort(
    (a, b) => getRecentInviteOrderValue(b) - getRecentInviteOrderValue(a)
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredExams = sortedExams.filter(item => {
    const examObj = item.exam || item;
    const participantId = item.participantId ?? item.ParticipantId ?? item.id;
    const examId = item.examId || examObj.id || item.id || item.ExamId;
    const examTitle = String(item.examName || item.ExamName || examObj.name || examObj.title || '').toLowerCase();
    const syllabusTopic = String(examSyllabusMap[participantId] || examSyllabusMap[examId] || 'General Syllabus').toLowerCase();
    const assignedByUser = String(
      examAssignedByMap[participantId] ||
      examAssignedByMap[examId] ||
      item.assignedByName ||
      item.AssignedByName ||
      item.assignedByFullName ||
      item.AssignedByFullName ||
      item.assignedByUserName ||
      item.AssignedByUserName ||
      'Faculty / Admin'
    ).toLowerCase();

    if (normalizedSearch) {
      const matchesText =
        examTitle.includes(normalizedSearch) ||
        syllabusTopic.includes(normalizedSearch) ||
        assignedByUser.includes(normalizedSearch);
      if (!matchesText) return false;
    }

    const participantType = Number(item.type ?? item.Type ?? examObj.type ?? PARTICIPANT_TYPE.Online);
    const isOfflineExam = participantType === PARTICIPANT_TYPE.Offline;
    if (modeFilter === 'online' && isOfflineExam) return false;
    if (modeFilter === 'offline' && !isOfflineExam) return false;

    if (statusFilter !== 'all') {
      const rawParticipantStatus =
        item.participantStatus ??
        item.ParticipantStatus ??
        (item.exam ? item.status : undefined);
      const status = Number(rawParticipantStatus ?? PARTICIPANT_STATUS.Invited);
      const endDateObj = examObj.endDate || item.endDate || item.EndDate
        ? new Date(examObj.endDate || item.endDate || item.EndDate)
        : null;

      const isInvited = status === PARTICIPANT_STATUS.Invited;
      const isAccepted = status === PARTICIPANT_STATUS.Accepted;
      const isAttended = status === PARTICIPANT_STATUS.Attended;
      const isCompleted = status === PARTICIPANT_STATUS.Completed;
      const isSuspended = status === PARTICIPANT_STATUS.Suspended;
      const isAbsent = status === PARTICIPANT_STATUS.Absent;
      const isExpired = Boolean(endDateObj && !isNaN(endDateObj.getTime()) && endDateObj.getTime() < nowMs);
      const isEffectiveAbsent = isAbsent || (isExpired && !isCompleted && !isAttended && !isSuspended);

      if (statusFilter === 'invited' && (!isInvited || isExpired || isCompleted || isSuspended || isEffectiveAbsent)) {
        return false;
      }
      if (statusFilter === 'active' && (!(isAccepted || isAttended) || isExpired || isCompleted || isEffectiveAbsent)) {
        return false;
      }
      if (statusFilter === 'completed' && !isCompleted) {
        return false;
      }
      if (statusFilter === 'closed') {
        const isClosedOrAbsent = isSuspended || isEffectiveAbsent || (isExpired && !isCompleted);
        if (!isClosedOrAbsent) return false;
      }
    }

    return true;
  });

  const hasAssessmentFilters = Boolean(normalizedSearch || statusFilter !== 'all' || modeFilter !== 'all');

  const totalPages = Math.max(1, Math.ceil(filteredExams.length / examsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * examsPerPage;
  const paginatedExams = filteredExams.slice(startIndex, startIndex + examsPerPage);

  return (
    <div className="manage-page" style={{ padding: '30px', maxWidth: '1200px', margin: '0 auto' }}>
      <h2>Exam Assessment & Answering Portal</h2>

      {/* --- RESULT POPUP MODAL --- */}
      {isResultModalOpen && (
        <div className="modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: '0', background: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
          <div className="modal-content" style={{ background: '#fff', padding: '30px', borderRadius: '16px', maxWidth: '650px', width: '90%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 10px 30px rgba(0,0,0,0.2)', position: 'relative' }}>
            <button
              onClick={() => setIsResultModalOpen(false)}
              style={{ position: 'absolute', top: '15px', right: '20px', background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer' }}
            >
              &times;
            </button>
            <h3 style={{ color: '#375534', marginBottom: '16px' }}>📊 Exam Result & Evaluation</h3>

            {examResultData ? (
              <div style={{ display: 'grid', gap: '15px', fontSize: '0.95rem', color: '#2b2a28' }}>
                <div style={{ background: 'rgba(55,85,52,0.05)', padding: '15px', borderRadius: '10px' }}>
                  <p style={{ margin: '0 0 6px 0' }}><strong>Exam Name:</strong> {examResultData.examName || examResultData.ExamName || 'N/A'}</p>
                  <p style={{ margin: '0 0 6px 0' }}>
                    <strong>Total Score:</strong> {examResultData.totalMarks ?? examResultData.TotalMarks ?? examResultData.totalScore ?? 'N/A'} / {examResultData.maxMarks ?? examResultData.MaxMarks ?? 100}
                  </p>
                  <p style={{ margin: '0 0 6px 0' }}>
                    <strong>Grade Achieved:</strong> <span style={{ fontWeight: 'bold', color: '#2e7d32' }}>{examResultData.grade || examResultData.Grade || 'N/A'} (CGPA: {examResultData.cgpa ?? examResultData.CGPA ?? 'N/A'})</span>
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong>Status:</strong> {(examResultData.isPassed ?? examResultData.IsPassed) ? 'PASSED ✅' : 'FAILED ❌'}
                  </p>
                </div>

                <h4 style={{ color: '#375534', margin: '4px 0 0 0' }}>Question-wise Evaluation:</h4>
                <div style={{ display: 'grid', gap: '10px' }}>
                  {(examResultData.breakdown || examResultData.Breakdown || []).length === 0 ? (
                    <p style={{ fontStyle: 'italic', color: '#666', margin: 0 }}>No question-wise breakdown available.</p>
                  ) : (
                    (examResultData.breakdown || examResultData.Breakdown || []).map((item: any, idx: number) => {
                      const qTitle = item.questionTitle || item.QuestionTitle || `Question ${idx + 1}`;
                      const qImageUrl = resolveBackendFileUrl(
                        item.questionImageUrl ?? item.QuestionImageUrl ?? item.imageUrl ?? item.ImageUrl
                      );
                      const awarded = item.awardedMarks ?? item.AwardedMarks ?? item.marks ?? item.Marks ?? 0;
                      const max = item.maxMarks ?? item.MaxMarks ?? 0;
                      const reason = item.reasonOfMarking || item.ReasonOfMarking || 'No feedback provided.';

                      return (
                        <div key={item.questionId || item.QuestionId || idx} style={{ background: '#f9f9f9', padding: '12px 14px', borderRadius: '8px', border: '1px solid #e0e0e0' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600, marginBottom: '6px' }}>
                            <span>Q{idx + 1}: {qTitle}</span>
                            <span style={{ color: '#2e7d32', whiteSpace: 'nowrap', marginLeft: '10px' }}>
                              {awarded} / {max} Marks
                            </span>
                          </div>
                          {qImageUrl && (
                            <div style={{ margin: '8px 0' }}>
                              <img
                                src={qImageUrl}
                                alt={qTitle}
                                style={{
                                  maxWidth: '100%',
                                  maxHeight: '180px',
                                  objectFit: 'contain',
                                  borderRadius: '6px',
                                  border: '1px solid rgba(0, 0, 0, 0.08)',
                                }}
                              />
                            </div>
                          )}
                          <p style={{ fontSize: '0.85rem', color: '#555', margin: 0 }}>
                            <strong>Reason / Feedback:</strong> {reason}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <p>Loading result details...</p>
            )}

            <button
              onClick={() => setIsResultModalOpen(false)}
              style={{ marginTop: '20px', width: '100%', background: '#375534', color: '#fff', border: 'none', padding: '10px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      <div className="manage-card" style={{ background: 'rgba(255, 255, 255, 0.65)', backdropFilter: 'blur(10px)', borderRadius: '16px', padding: '24px', boxShadow: '0 8px 32px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <h3 style={{ margin: 0, color: '#375534' }}>My Assigned Exams</h3>
          <div style={{ position: 'relative', flex: '0 1 320px', minWidth: '220px' }}>
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search exam, syllabus, or instructor..."
              aria-label="Search assigned exams"
              style={{
                width: '100%',
                padding: '8px 30px 8px 14px',
                borderRadius: '12px',
                border: '1px solid rgba(55, 85, 52, 0.22)',
                background: 'rgba(255, 255, 255, 0.78)',
                color: '#2b2a28',
                fontSize: '0.9rem',
                outline: 'none',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: '#6b6252',
                  cursor: 'pointer',
                  fontSize: '1rem',
                  lineHeight: 1,
                }}
              >
                &times;
              </button>
            )}
          </div>
        </div>

        {/* Frosted-Glass Status & Mode Filter Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '10px 14px',
            marginBottom: '20px',
            borderRadius: '14px',
            background: 'rgba(255, 255, 255, 0.45)',
            border: '1px solid rgba(55, 85, 52, 0.14)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'invited', label: 'Invited' },
                { key: 'active', label: 'Active' },
                { key: 'completed', label: 'Completed' },
                { key: 'closed', label: 'Closed / Absent' },
              ] as const
            ).map(tab => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: '999px',
                    border: active ? '1px solid #375534' : '1px solid rgba(55, 85, 52, 0.18)',
                    background: active ? '#375534' : 'rgba(255, 255, 255, 0.65)',
                    color: active ? '#f7f9f4' : '#3b3730',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {(
              [
                { key: 'all', label: 'All Modes' },
                { key: 'online', label: 'Online' },
                { key: 'offline', label: 'Offline' },
              ] as const
            ).map(mode => {
              const active = modeFilter === mode.key;
              return (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => setModeFilter(mode.key)}
                  style={{
                    padding: '4px 11px',
                    borderRadius: '999px',
                    border: active ? '1px solid #2f6f3e' : '1px solid rgba(55, 85, 52, 0.18)',
                    background: active ? 'rgba(46, 125, 50, 0.16)' : 'rgba(255, 255, 255, 0.65)',
                    color: active ? '#1f5a24' : '#3b3730',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {mode.label}
                </button>
              );
            })}

            {hasAssessmentFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setModeFilter('all');
                }}
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  border: '1px solid rgba(201, 42, 42, 0.25)',
                  background: 'rgba(255, 255, 255, 0.72)',
                  color: '#9b2f25',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <p>Loading assigned exams...</p>
        ) : (
          <>
            <div style={{ display: 'grid', gap: '20px' }}>
              {paginatedExams.map((item, idx) => {
                const examObj = item.exam || item;
                const participantId = item.participantId ?? item.ParticipantId ?? item.id;
                const examId = item.examId || examObj.id || item.id || item.ExamId;
                const examTitle = item.examName || item.ExamName || examObj.name || examObj.title || 'Untitled Exam';
                const participantType = Number(item.type ?? item.Type ?? examObj.type ?? PARTICIPANT_TYPE.Online);
                const isOfflineExam = participantType === PARTICIPANT_TYPE.Offline;

                const startDateObj = examObj.startDate || item.startDate || item.StartDate ? new Date(examObj.startDate || item.startDate || item.StartDate) : null;
                const endDateObj = examObj.endDate || item.endDate || item.EndDate ? new Date(examObj.endDate || item.endDate || item.EndDate) : null;

                const startDateStr = startDateObj && !isNaN(startDateObj.getTime()) ? startDateObj.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'N/A';
                const endDateStr = endDateObj && !isNaN(endDateObj.getTime()) ? endDateObj.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'N/A';

                const syllabusTopic =
                  examSyllabusMap[participantId] ||
                  examSyllabusMap[examId] ||
                  'General Syllabus';

                const assignedByUser =
                  examAssignedByMap[participantId] ||
                  examAssignedByMap[examId] ||
                  item.assignedByName ||
                  item.AssignedByName ||
                  item.assignedByFullName ||
                  item.AssignedByFullName ||
                  item.assignedByUserName ||
                  item.AssignedByUserName ||
                  'Faculty / Admin';

                const rawParticipantStatus =
                  item.participantStatus ??
                  item.ParticipantStatus ??
                  (item.exam ? item.status : undefined);
                const status = Number(rawParticipantStatus ?? PARTICIPANT_STATUS.Invited);
                const resultStatus = Number(item.resultStatus ?? item.ResultStatus ?? RESULT_STATUS.Inactive);

                const isInvited = status === PARTICIPANT_STATUS.Invited;
                const isAccepted = status === PARTICIPANT_STATUS.Accepted;
                const isAttended = status === PARTICIPANT_STATUS.Attended;
                const isCompleted = status === PARTICIPANT_STATUS.Completed;
                const isSuspended = status === PARTICIPANT_STATUS.Suspended;
                const isAbsent = status === PARTICIPANT_STATUS.Absent;
                const isExpired = Boolean(endDateObj && !isNaN(endDateObj.getTime()) && endDateObj.getTime() < nowMs);
                const isEffectiveAbsent = isAbsent || (isExpired && !isCompleted && !isAttended && !isSuspended);

                const canViewResult = isCompleted && resultStatus === RESULT_STATUS.Published;
                const canEnterExam = (isAccepted || isAttended) && !isExpired && !isCompleted && !isEffectiveAbsent;
                const timeUntilStartMs = startDateObj && !isNaN(startDateObj.getTime())
                  ? startDateObj.getTime() - nowMs
                  : 0;
                const isWaitingForStart = timeUntilStartMs > 0;

                const selectedPdf = selectedPdfMap[participantId] || null;
                const isUploadingPdf = Boolean(uploadingPdfMap[participantId]);
                const codeValue = invitationCodeMap[participantId] || '';

                return (
                  <div
                    key={participantId || idx}
                    style={{
                      background: 'rgba(255, 255, 255, 0.85)',
                      borderRadius: '12px',
                      padding: '20px 24px',
                      border: '1px solid rgba(55, 85, 52, 0.15)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      position: 'relative'
                    }}
                  >
                    {/* Raw ParticipantStatus Badge */}
                    <div style={{ position: 'absolute', top: '20px', right: '24px' }}>
                      {isCompleted ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#2e7d32', background: 'rgba(46, 125, 50, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Completed</span>
                      ) : isEffectiveAbsent ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#dc3545', background: 'rgba(220, 53, 69, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Absent</span>
                      ) : isSuspended ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#dc3545', background: 'rgba(220, 53, 69, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Suspended</span>
                      ) : isAttended ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#1d4ed8', background: 'rgba(29, 78, 216, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>In Progress</span>
                      ) : isAccepted ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#2e7d32', background: 'rgba(46, 125, 50, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Accepted</span>
                      ) : isExpired ? (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#dc3545', background: 'rgba(220, 53, 69, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Expired</span>
                      ) : (
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#d97706', background: 'rgba(217, 119, 6, 0.1)', padding: '4px 12px', borderRadius: '20px' }}>Invited</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', paddingRight: '110px' }}>
                      <h4 style={{ fontSize: '1.2rem', margin: 0, color: '#2b2a28' }}>{examTitle}</h4>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          padding: '3px 10px',
                          borderRadius: '999px',
                          background: isOfflineExam ? 'rgba(180, 83, 9, 0.12)' : 'rgba(46, 125, 50, 0.12)',
                          color: isOfflineExam ? '#b45309' : '#2e7d32',
                          border: isOfflineExam ? '1px solid rgba(180, 83, 9, 0.28)' : '1px solid rgba(46, 125, 50, 0.25)',
                        }}
                      >
                        {isOfflineExam ? 'Offline Exam' : 'Online Exam'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.95rem', color: '#375534' }}>
                      <strong>Syllabus:</strong> {syllabusTopic}
                    </div>

                    <div style={{ fontSize: '0.9rem', color: '#6b6252' }}>
                      <strong>Assigned By:</strong> {assignedByUser}
                    </div>

                    <div style={{ fontSize: '0.85rem', color: '#6b6252' }}>
                      Starts: {startDateStr} | Ends: {endDateStr}
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
                      {isInvited && !isExpired && !isCompleted && !isSuspended && !isEffectiveAbsent && (
                        <>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={codeValue}
                            onChange={e => handleInvitationCodeChange(participantId, e.target.value)}
                            placeholder="6-digit code"
                            aria-label="6-digit numeric invitation code"
                            style={{
                              width: '130px',
                              padding: '8px 12px',
                              borderRadius: '8px',
                              border: '1px solid rgba(217, 119, 6, 0.45)',
                              background: '#fff',
                              color: '#2b2a28',
                              fontWeight: 700,
                              fontSize: '0.9rem',
                              letterSpacing: '2px',
                              textAlign: 'center',
                              outline: 'none',
                            }}
                          />
                          <button
                            onClick={() => handleAccept(participantId)}
                            style={{ background: '#d97706', color: '#fff', border: 'none', padding: '8px 18px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}
                          >
                            Accept Invitation
                          </button>
                          <button
                            onClick={() => handleDecline(participantId)}
                            style={{ background: '#dc3545', color: '#fff', border: 'none', padding: '8px 18px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}
                          >
                            Decline
                          </button>
                        </>
                      )}

                      {canEnterExam && (
                        isWaitingForStart ? (
                          <div
                            style={{
                              background: 'rgba(217, 119, 6, 0.12)',
                              border: '1px solid rgba(217, 119, 6, 0.35)',
                              color: '#b45309',
                              padding: '8px 16px',
                              borderRadius: '8px',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '8px'
                            }}
                          >
                            <span>🔒 Entry Locked — Starts in:</span>
                            <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
                              {formatCountdown(timeUntilStartMs)}
                            </span>
                          </div>
                        ) : isOfflineExam ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '10px',
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: 'rgba(55, 85, 52, 0.06)',
                              border: '1px dashed rgba(55, 85, 52, 0.3)',
                              width: '100%'
                            }}
                          >
                            <label
                              style={{
                                background: '#fff',
                                color: '#375534',
                                border: '1px solid rgba(55, 85, 52, 0.35)',
                                padding: '7px 14px',
                                borderRadius: '8px',
                                cursor: isUploadingPdf ? 'not-allowed' : 'pointer',
                                fontWeight: 600,
                                fontSize: '0.88rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              <span>📎 Choose Answer Sheet (PDF)</span>
                              <input
                                type="file"
                                accept="application/pdf,.pdf"
                                disabled={isUploadingPdf}
                                onChange={(e) => handlePdfFileChange(participantId, e.target.files?.[0] || null)}
                                style={{ display: 'none' }}
                              />
                            </label>

                            {selectedPdf && (
                              <span style={{ fontSize: '0.85rem', color: '#2b2a28', fontWeight: 500 }}>
                                {selectedPdf.name} ({(selectedPdf.size / (1024 * 1024)).toFixed(2)} MB)
                              </span>
                            )}

                            <button
                              onClick={() => handleUploadOfflinePdf(participantId, startDateObj)}
                              disabled={!selectedPdf || isUploadingPdf}
                              style={{
                                background: !selectedPdf || isUploadingPdf ? '#9ca3af' : '#2e7d32',
                                color: '#fff',
                                border: 'none',
                                padding: '8px 18px',
                                borderRadius: '8px',
                                cursor: !selectedPdf || isUploadingPdf ? 'not-allowed' : 'pointer',
                                fontWeight: 600,
                                fontSize: '0.9rem'
                              }}
                            >
                              {isUploadingPdf ? 'Uploading PDF...' : '📤 Upload & Submit PDF'}
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleStartExam(participantId, startDateObj)}
                            style={{ background: '#2e7d32', color: '#fff', border: 'none', padding: '8px 18px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}
                          >
                            🚀 Start Exam / Enter Hall
                          </button>
                        )
                      )}

                      {canViewResult && (
                        <button
                          onClick={() => handleViewResult(participantId)}
                          style={{ background: '#375534', color: '#fff', border: 'none', padding: '8px 18px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}
                        >
                          View Result
                        </button>
                      )}

                      {isCompleted && !canViewResult && (
                        <div style={{ fontSize: '0.85rem', color: '#6b6252', fontStyle: 'italic' }}>
                          {isOfflineExam
                            ? 'Answer sheet PDF submitted. Result is not published yet.'
                            : 'Submitted. Result is not published yet.'}
                        </div>
                      )}

                      {isEffectiveAbsent && (
                        <div style={{ fontSize: '0.85rem', color: '#dc3545', fontStyle: 'italic' }}>
                          Exam deadline passed without completion. Marked as Absent.
                        </div>
                      )}

                      {isExpired && !isCompleted && !isSuspended && !isEffectiveAbsent && (
                        <div style={{ fontSize: '0.85rem', color: '#dc3545', fontStyle: 'italic' }}>
                          Exam session expired. Entry is closed.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {paginatedExams.length === 0 && (
                <p style={{ textAlign: 'center', color: '#6b6252', fontStyle: 'italic' }}>
                  {hasAssessmentFilters
                    ? 'No assigned exams match your current search or filters.'
                    : 'No assigned exams found.'}
                </p>
              )}
            </div>

            {filteredExams.length > examsPerPage && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  marginTop: '20px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(55, 85, 52, 0.14)',
                  fontSize: '0.84rem',
                  color: '#4a453b',
                }}
              >
                <span>
                  Showing <strong>{startIndex + 1}</strong>–<strong>{Math.min(startIndex + examsPerPage, filteredExams.length)}</strong> of <strong>{filteredExams.length}</strong>
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '8px',
                      border: '1px solid rgba(55, 85, 52, 0.25)',
                      background: safePage <= 1 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                      color: safePage <= 1 ? '#8c8578' : '#1f241d',
                      fontWeight: 600,
                      cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    &larr; Prev
                  </button>

                  <span style={{ fontWeight: 600, color: '#375534', padding: '0 4px' }}>
                    Page {safePage} of {totalPages}
                  </span>

                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '8px',
                      border: '1px solid rgba(55, 85, 52, 0.25)',
                      background: safePage >= totalPages ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                      color: safePage >= totalPages ? '#8c8578' : '#1f241d',
                      fontWeight: 600,
                      cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Next &rarr;
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ExamAssessment;
import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../../interceptor';
import { evaluateSubmissionWithAi } from '../../Services/aiService';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import { examServices } from '../../Services/examServices';
import { GradingServices } from '../../Services/gradingServices';
import { questionServices } from '../../Services/questionServices';
import { useToast } from './GlassToast';
import '../../Styles/Grading.css';

const PARTICIPANT_TYPE = {
  Online: 1,
  Offline: 2,
} as const;

const extractArray = (res: any): any[] => {
  if (Array.isArray(res)) return res;
  if (res && typeof res === 'object') {
    if (Array.isArray(res.items)) return res.items;
    if (Array.isArray(res.questions)) return res.questions;
    if (Array.isArray(res.data)) return res.data;
  }
  return [];
};

const resolveBackendFileUrl = (relativeOrFullUrl?: string | null): string => {
  if (!relativeOrFullUrl) return '';
  if (/^https?:\/\//i.test(relativeOrFullUrl)) return relativeOrFullUrl;

  const baseUrl = api.defaults.baseURL || '';
  const serverOrigin = baseUrl.replace(/\/api\/?$/i, '').replace(/\/$/, '');
  const normalizedPath = relativeOrFullUrl.startsWith('/')
    ? relativeOrFullUrl
    : `/${relativeOrFullUrl}`;

  return `${serverOrigin}${normalizedPath}`;
};

const extractErrorText = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  if (data && typeof data === 'object' && typeof data.message === 'string') {
    return data.message;
  }
  if (typeof data === 'string' && data.trim().length > 0) {
    return data;
  }
  if (typeof err?.message === 'string' && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
};

const getQuestionTitleText = (q: any, idx: number): string => {
  const rawTitle =
    q?.questionTitle ??
    q?.QuestionTitle ??
    q?.title ??
    q?.Title ??
    q?.questionText ??
    q?.QuestionText ??
    q?.prompt ??
    q?.Prompt ??
    '';
  const cleaned = String(rawTitle ?? '').trim();
  return cleaned.length > 0 ? cleaned : `Question ${idx + 1}`;
};

const getQuestionDescText = (q: any): string => {
  const rawDesc =
    q?.questionDescription ??
    q?.QuestionDescription ??
    q?.description ??
    q?.Description ??
    '';
  return String(rawDesc ?? '').trim();
};

const getQuestionImageUrl = (q: any): string => {
  const rawUrl =
    q?.questionImageUrl ??
    q?.QuestionImageUrl ??
    q?.imageUrl ??
    q?.ImageUrl ??
    '';
  return resolveBackendFileUrl(String(rawUrl ?? '').trim());
};

const getAnswerImageUrl = (q: any): string => {
  const rawUrl =
    q?.answerImageUrl ??
    q?.AnswerImageUrl ??
    '';
  return resolveBackendFileUrl(String(rawUrl ?? '').trim());
};

const normalizeQuestionItem = (q: any, idx: number) => {
  const dbId = Number(q?.questionId ?? q?.QuestionId ?? q?.id ?? q?.Id ?? 0);
  const hasDbId = Number.isFinite(dbId) && dbId > 0;
  const stateKey = hasDbId ? dbId : -(idx + 1);
  const rawMax = Number(q?.maxMarks ?? q?.MaxMarks ?? q?.marks ?? q?.Marks ?? 5);
  const maxMarks = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 5;
  const rawAwarded = Number(q?.awardedMarks ?? q?.AwardedMarks ?? 0);
  const awardedMarks = Number.isFinite(rawAwarded) ? rawAwarded : 0;
  const reasonOfMarking = String(q?.reasonOfMarking ?? q?.ReasonOfMarking ?? '');

  return {
    ...q,
    _stateKey: stateKey,
    _dbQuestionId: hasDbId ? dbId : null,
    _title: getQuestionTitleText(q, idx),
    _description: getQuestionDescText(q),
    _questionImageUrl: getQuestionImageUrl(q),
    _answerImageUrl: getAnswerImageUrl(q),
    _maxMarks: maxMarks,
    _awardedMarks: awardedMarks,
    _reason: reasonOfMarking,
  };
};

const fetchQuestionPaperFallback = async (
  examId?: number | null,
  preferredSetId?: number | null
): Promise<{ questions: any[]; setName: string }> => {
  if (!examId) return { questions: [], setName: '' };
  try {
    const setsRes = await questionServices.getSetsByExam(Number(examId));
    const sets = extractArray(setsRes);
    if (sets.length === 0) return { questions: [], setName: '' };

    const matchedSet =
      (preferredSetId != null
        ? sets.find((s: any) => Number(s.id ?? s.Id) === Number(preferredSetId))
        : null) || sets[0];

    const setId = Number((matchedSet as any)?.id ?? (matchedSet as any)?.Id);
    const setName = String((matchedSet as any)?.name ?? (matchedSet as any)?.Name ?? '');
    if (!setId) return { questions: [], setName };

    const qsRes = await questionServices.getQuestionsBySet(setId);
    const qs = extractArray(qsRes);

    const questions = qs.map((q: any, idx: number) =>
      normalizeQuestionItem(
        {
          questionId: q.id ?? q.Id,
          questionTitle: getQuestionTitleText(q, idx),
          questionDescription: getQuestionDescText(q),
          questionImageUrl: q.imageUrl ?? q.ImageUrl ?? '',
          questionType: q.type ?? q.Type,
          maxMarks: Number(q.marks ?? q.Marks ?? 5),
          awardedMarks: 0,
          reasonOfMarking: '',
        },
        idx
      )
    );

    return { questions, setName };
  } catch {
    return { questions: [], setName: '' };
  }
};

export const Grading: React.FC = () => {
  const toast = useToast();

  const [exams, setExams] = useState<any[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<number | ''>('');
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [questionNumberMap, setQuestionNumberMap] = useState<{ [questionId: number]: number }>({});

  const [loadingExams, setLoadingExams] = useState<boolean>(false);
  const [loadingSubmissions, setLoadingSubmissions] = useState<boolean>(false);
  const [loadingSubmissionId, setLoadingSubmissionId] = useState<number | null>(null);
  const [savingAction, setSavingAction] = useState<boolean>(false);
  const [aiEvaluating, setAiEvaluating] = useState<boolean>(false);
  const [isAiEvalSuccessModalOpen, setIsAiEvalSuccessModalOpen] = useState<boolean>(false);

  // Browser & Submission Activity Log Modal state
  const [isBrowserLogModalOpen, setIsBrowserLogModalOpen] = useState<boolean>(false);
  const [browserLogLoading, setBrowserLogLoading] = useState<boolean>(false);
  const [browserLogData, setBrowserLogData] = useState<any>(null);
  const [browserLogStudentLabel, setBrowserLogStudentLabel] = useState<string>('');

  // Active grading workspace state
  const [activeParticipantId, setActiveParticipantId] = useState<number | null>(null);
  const [gradingPaper, setGradingPaper] = useState<any | null>(null);
  const [marksMap, setMarksMap] = useState<{ [key: number]: { marks: number; reason: string } }>({});
  const [offlineOverallScore, setOfflineOverallScore] = useState<number>(0);
  const [offlineFeedback, setOfflineFeedback] = useState<string>('');
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);

  const requestSeqRef = useRef<number>(0);
  const submissionsSeqRef = useRef<number>(0);

  const loadExamQuestionNumbers = async (
    examId: number,
    preferredSetIds: Array<number | null | undefined> = []
  ) => {
    const map: { [questionId: number]: number } = {};
    const prioritySet = new Set(
      preferredSetIds
        .map(v => Number(v))
        .filter(v => Number.isFinite(v) && v > 0)
    );

    try {
      const setsRes = await questionServices.getSetsByExam(examId);
      const sets = extractArray(setsRes);

      const orderedSets = [...sets].sort((a: any, b: any) => {
        const aId = Number(a?.id ?? a?.Id ?? 0);
        const bId = Number(b?.id ?? b?.Id ?? 0);
        const aPri = prioritySet.has(aId) ? 0 : 1;
        const bPri = prioritySet.has(bId) ? 0 : 1;
        return aPri - bPri;
      });

      const setIdsToFetch = new Set<number>([
        ...prioritySet,
        ...orderedSets
          .map((s: any) => Number(s?.id ?? s?.Id ?? 0))
          .filter(id => Number.isFinite(id) && id > 0),
      ]);

      for (const setId of setIdsToFetch) {
        const qsRes = await questionServices.getQuestionsBySet(setId);
        const qs = extractArray(qsRes);
        qs.forEach((q: any, idx: number) => {
          const qId = Number(q?.id ?? q?.Id ?? q?.questionId ?? q?.QuestionId ?? 0);
          if (Number.isFinite(qId) && qId > 0 && !map[qId]) {
            map[qId] = idx + 1;
          }
        });
      }
    } catch {
      // Non-blocking fallback
    }

    setQuestionNumberMap(map);
  };

  useEffect(() => {
    let isMounted = true;
    const fetchFacultyExams = async () => {
      try {
        setLoadingExams(true);
        const data = await examServices.getMyExams();
        if (!isMounted) return;
        const examArray = Array.isArray(data) ? data : [];
        setExams(examArray);
        if (examArray.length > 0) {
          setSelectedExamId(examArray[0].id);
        }
      } catch (err: any) {
        if (!isMounted) return;
        toast.error(extractErrorText(err, 'Failed to load faculty exams.'));
      } finally {
        if (isMounted) setLoadingExams(false);
      }
    };
    fetchFacultyExams();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleLoadSubmissions = async () => {
    if (!selectedExamId) return;
    const seq = ++submissionsSeqRef.current;
    try {
      setLoadingSubmissions(true);
      const data = await GradingServices.getPendingSubmissions(Number(selectedExamId));
      if (seq !== submissionsSeqRef.current) return;
      const subsArray = Array.isArray(data) ? data : [];
      setSubmissions(subsArray);

      const subSetIds = subsArray.map((s: any) => s?.setId ?? s?.SetId);
      void loadExamQuestionNumbers(Number(selectedExamId), subSetIds);

      if (subsArray.length === 0) {
        toast.info('No submissions found for this exam yet.');
      }
    } catch (err: any) {
      if (seq !== submissionsSeqRef.current) return;
      toast.error(extractErrorText(err, 'Failed to load submissions for grading.'));
      setSubmissions([]);
    } finally {
      if (seq === submissionsSeqRef.current) {
        setLoadingSubmissions(false);
      }
    }
  };

  const handleOpenBrowserLogs = async (participantId: number, studentLabel: string) => {
    try {
      setBrowserLogStudentLabel(studentLabel);
      setBrowserLogData(null);
      setBrowserLogLoading(true);
      setIsBrowserLogModalOpen(true);

      const matchedSub = submissions.find(
        s => (s.participantId ?? s.ParticipantId) === participantId
      );
      if (selectedExamId && Object.keys(questionNumberMap).length === 0) {
        await loadExamQuestionNumbers(Number(selectedExamId), [
          matchedSub?.setId ?? matchedSub?.SetId,
        ]);
      }

      const data = await assessmentPortalServices.getBrowserLogs(participantId);
      const logsArr: any[] = data?.logs ?? [];

      const hasUnmappedQuestionId = logsArr.some((entry: any) => {
        const qId = Number(entry?.questionId ?? entry?.QuestionId ?? 0);
        return Number.isFinite(qId) && qId > 0 && !questionNumberMap[qId];
      });

      if (hasUnmappedQuestionId) {
        try {
          const paper: any = await GradingServices.getSubmissionForGrading(participantId);
          const paperQs = extractArray(paper?.questions ?? paper?.Questions ?? paper);
          if (paperQs.length > 0) {
            setQuestionNumberMap(prev => {
              const next = { ...prev };
              paperQs.forEach((q: any, idx: number) => {
                const dbId = Number(q?.questionId ?? q?.QuestionId ?? q?.id ?? q?.Id ?? 0);
                if (Number.isFinite(dbId) && dbId > 0) {
                  next[dbId] = idx + 1;
                }
              });
              return next;
            });
          }
        } catch {
          // Ignore if submission paper cannot be fetched
        }
      }

      setBrowserLogData(data);
    } catch (err: any) {
      toast.error(extractErrorText(err, 'Unable to load browser activity logs.'));
      setIsBrowserLogModalOpen(false);
    } finally {
      setBrowserLogLoading(false);
    }
  };

  // ResultStatus enum: 1 = Inactive, 2 = Processing, 3 = Published, 4 = Suspended
  const publishedCount = submissions.filter(sub => (sub.resultStatus ?? sub.ResultStatus) === 3).length;
  const pendingCount = Math.max(0, submissions.length - publishedCount);

  const getResultStatusLabel = (status?: number) => {
    switch (status) {
      case 2:
        return 'Draft Saved (Not Published)';
      case 3:
        return 'Published';
      case 4:
        return 'Suspended';
      default:
        return 'Pending Evaluation';
    }
  };

  const applyPaperToWorkspace = (
    participantId: number,
    paperData: any,
    rawQuestions: any[],
    resolvedSetName: string,
    matchedSub: any
  ) => {
    const normalizedQuestions = (Array.isArray(rawQuestions) ? rawQuestions : []).map((q, idx) =>
      normalizeQuestionItem(q, idx)
    );

    const nextNumberMap: { [questionId: number]: number } = { ...questionNumberMap };
    normalizedQuestions.forEach((q, idx) => {
      if (q._dbQuestionId) {
        nextNumberMap[q._dbQuestionId] = idx + 1;
      }
    });
    setQuestionNumberMap(nextNumberMap);

    const initialMap: { [key: number]: { marks: number; reason: string } } = {};
    let sumExistingMarks = 0;
    const existingReasons: string[] = [];

    normalizedQuestions.forEach(q => {
      initialMap[q._stateKey] = {
        marks: q._awardedMarks,
        reason: q._reason,
      };
      sumExistingMarks += q._awardedMarks;
      if (q._reason) existingReasons.push(q._reason);
    });

    setGradingPaper({
      ...paperData,
      setName: resolvedSetName,
      questions: normalizedQuestions,
    });
    setMarksMap(initialMap);
    setOfflineOverallScore(
      Number(matchedSub?.totalMarks ?? matchedSub?.TotalMarks ?? sumExistingMarks ?? 0)
    );
    setOfflineFeedback(existingReasons.join(' | '));
    setActiveParticipantId(participantId);
  };

  const handleOpenGradingWorkspace = async (participantId: number) => {
    const seq = ++requestSeqRef.current;

    const matchedSub = submissions.find(
      s => (s.participantId ?? s.ParticipantId) === participantId
    );
    const fallbackPdfUrl =
      matchedSub?.pdfAnswerSheetURL ?? matchedSub?.PdfAnswerSheetURL ?? '';
    const fallbackType = Number(
      matchedSub?.participantType ?? matchedSub?.ParticipantType ?? PARTICIPANT_TYPE.Online
    );
    const currentExamObj = exams.find(e => Number(e.id) === Number(selectedExamId));
    const currentExamId = Number(selectedExamId) || null;
    const preferredSetId = matchedSub?.setId ?? matchedSub?.SetId ?? null;
    const matchedSetName = matchedSub?.setName ?? matchedSub?.SetName ?? '';

    try {
      setLastDraftSavedAt(null);
      setLoadingSubmissionId(participantId);

      const paper: any = await GradingServices.getSubmissionForGrading(participantId);
      if (seq !== requestSeqRef.current) return;

      let rawQuestions: any[] = paper?.questions ?? paper?.Questions ?? [];
      let resolvedSetName: string =
        paper?.setName ?? paper?.SetName ?? paper?.questionSetName ?? paper?.QuestionSetName ?? matchedSetName ?? '';

      if (rawQuestions.length === 0) {
        const paperExamId = Number(paper?.examId ?? paper?.ExamId ?? currentExamId ?? 0) || null;
        const paperSetId = paper?.setId ?? paper?.SetId ?? preferredSetId;
        const fallbackResult = await fetchQuestionPaperFallback(paperExamId, paperSetId);
        if (seq !== requestSeqRef.current) return;
        rawQuestions = fallbackResult.questions;
        if (!resolvedSetName && fallbackResult.setName) {
          resolvedSetName = fallbackResult.setName;
        }
      }

      applyPaperToWorkspace(
        participantId,
        {
          ...paper,
          examName: paper?.examName ?? paper?.ExamName ?? currentExamObj?.name ?? 'Exam',
        },
        rawQuestions,
        resolvedSetName,
        matchedSub
      );
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return;
      const errMsg = extractErrorText(err, 'Failed to load participant answer sheet.');

      if (fallbackPdfUrl || fallbackType === PARTICIPANT_TYPE.Offline) {
        const fallbackResult = await fetchQuestionPaperFallback(currentExamId, preferredSetId);
        if (seq !== requestSeqRef.current) return;

        applyPaperToWorkspace(
          participantId,
          {
            participantId,
            studentName: matchedSub?.studentName ?? matchedSub?.StudentName ?? `Student #${participantId}`,
            studentEmail: matchedSub?.studentEmail ?? matchedSub?.StudentEmail ?? '',
            examName: currentExamObj?.name ?? 'Offline Exam',
            examMaxMarks: currentExamObj?.maxMarks ?? 100,
            participantType: PARTICIPANT_TYPE.Offline,
            pdfAnswerSheetURL: fallbackPdfUrl,
          },
          fallbackResult.questions,
          matchedSetName || fallbackResult.setName || '',
          matchedSub
        );
        toast.warning(`${errMsg} Opened PDF answer sheet in fallback mode.`);
      } else {
        toast.error(errMsg);
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingSubmissionId(null);
      }
    }
  };

  const handleMarkChange = (
    stateKey: number,
    field: 'marks' | 'reason',
    value: number | string,
    maxLimit?: number
  ) => {
    const keyNum = Number(stateKey);
    if (!Number.isFinite(keyNum) || keyNum === 0) return;

    setMarksMap(prev => {
      const currentEntry = prev[keyNum];
      let nextMarks = Number(currentEntry?.marks ?? 0);
      if (Number.isNaN(nextMarks)) nextMarks = 0;

      if (field === 'marks') {
        const parsed = Number(value);
        const safeNum = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
        nextMarks = typeof maxLimit === 'number' ? Math.min(maxLimit, safeNum) : safeNum;
      }

      return {
        ...prev,
        [keyNum]: {
          marks: nextMarks,
          reason: field === 'reason' ? String(value) : String(currentEntry?.reason ?? ''),
        },
      };
    });
  };

  const questionsList: any[] = gradingPaper?.questions ?? gradingPaper?.Questions ?? [];
  const examMaxCap = Number(gradingPaper?.examMaxMarks ?? gradingPaper?.ExamMaxMarks ?? 100) || 100;

  const getQuestionNumberLabel = (entry: any): string => {
    const directNum = Number(entry?.questionNumber ?? entry?.QuestionNumber ?? 0);
    if (Number.isFinite(directNum) && directNum > 0) {
      return `Q#${directNum}`;
    }

    const qId = entry?.questionId ?? entry?.QuestionId;
    const numericQId = Number(qId);
    if (!Number.isFinite(numericQId) || numericQId <= 0) return '';

    const workspaceIdx = questionsList.findIndex(
      (q: any) =>
        Number(q?._dbQuestionId ?? q?.questionId ?? q?.QuestionId ?? q?.id ?? q?.Id) === numericQId
    );
    if (workspaceIdx !== -1) {
      return `Q#${workspaceIdx + 1}`;
    }

    if (questionNumberMap[numericQId]) {
      return `Q#${questionNumberMap[numericQId]}`;
    }

    return '';
  };

  const handleOfflineScoreChange = (rawVal: number | string) => {
    const parsed = Number(rawVal);
    const safeNum = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    setOfflineOverallScore(Math.min(examMaxCap, safeNum));
  };

  const buildEvaluationPayload = (participantId: number) => {
    const evaluations: Array<{
      questionId: number;
      marks: number;
      awardedMarks: number;
      reasonOfMarking: string;
    }> = [];

    questionsList.forEach((q: any) => {
      const dbQId = Number(q?._dbQuestionId ?? q?.questionId ?? q?.QuestionId ?? q?.id ?? q?.Id ?? 0);
      if (!Number.isFinite(dbQId) || dbQId <= 0) return;

      const entry = marksMap[q._stateKey];
      const safeMarks = Number(entry?.marks ?? 0);
      const validMarks = Number.isNaN(safeMarks) ? 0 : safeMarks;

      evaluations.push({
        questionId: dbQId,
        marks: validMarks,
        awardedMarks: validMarks,
        reasonOfMarking: String(entry?.reason ?? ''),
      });
    });

    if (evaluations.length === 0 && questionsList.length > 0) {
      const firstDbId = Number(
        questionsList[0]?._dbQuestionId ??
          questionsList[0]?.questionId ??
          questionsList[0]?.QuestionId ??
          questionsList[0]?.id ??
          questionsList[0]?.Id ??
          0
      );
      if (Number.isFinite(firstDbId) && firstDbId > 0) {
        const safeScore = Number.isNaN(Number(offlineOverallScore)) ? 0 : Number(offlineOverallScore);
        evaluations.push({
          questionId: firstDbId,
          marks: safeScore,
          awardedMarks: safeScore,
          reasonOfMarking: offlineFeedback.trim() || 'Offline Answer Sheet Evaluation',
        });
      }
    }

    return {
      participantId,
      evaluations,
    };
  };

  const handleSaveEvaluation = async (participantId: number) => {
    try {
      setSavingAction(true);
      const payload = buildEvaluationPayload(participantId);
      if (payload.evaluations.length > 0) {
        const res = await GradingServices.saveEvaluation(payload as any);
        toast.success(res?.message || 'Draft marks saved. Click "Submit & Grade" to release results to the student.');
      } else {
        toast.info('No question items found on this exam to save to Results table; click "Submit & Grade" to publish.');
      }
      setLastDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

      setSubmissions(prev =>
        prev.map(sub => {
          const pId = sub.participantId ?? sub.ParticipantId;
          return pId === participantId ? { ...sub, resultStatus: 2, ResultStatus: 2 } : sub;
        })
      );
    } catch (err: any) {
      toast.error(extractErrorText(err, 'Failed to save evaluation marks.'));
    } finally {
      setSavingAction(false);
    }
  };

  const handleEvaluateWithAi = async (participantId: number) => {
    try {
      setAiEvaluating(true);

      await evaluateSubmissionWithAi(participantId, isOfflineSubmission);
      await handleOpenGradingWorkspace(participantId);

      setSubmissions(prev =>
        prev.map(sub => {
          const pId = sub.participantId ?? sub.ParticipantId;
          return pId === participantId ? { ...sub, resultStatus: 2, ResultStatus: 2 } : sub;
        })
      );

      setLastDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setIsAiEvalSuccessModalOpen(true);
    } catch (err: any) {
      toast.error(extractErrorText(err, 'Failed to run AI evaluation.'));
    } finally {
      setAiEvaluating(false);
    }
  };

  const handleFinalizeAndPublish = async (participantId: number) => {
    const confirmed = await toast.confirm({
      title: 'Finalize & Publish Result',
      message: 'Are you sure you want to finalize and publish results for this student?',
      confirmText: 'Publish Result',
      variant: 'primary',
    });
    if (!confirmed) return;

    try {
      setSavingAction(true);

      const payload = buildEvaluationPayload(participantId);
      if (payload.evaluations.length > 0) {
        await GradingServices.saveEvaluation(payload as any);
      }

      const res = await GradingServices.finalizeAndPublishResult(participantId);
      const publishedScore =
        questionsList.length === 0 && isOfflineSubmission
          ? (res?.totalMarks ?? offlineOverallScore)
          : (res?.totalMarks ?? subTotalFallback);

      toast.success(res?.message || 'Result finalized and published successfully.');

      setSubmissions(prev =>
        prev.map(sub => {
          const pId = sub.participantId ?? sub.ParticipantId;
          return pId === participantId
            ? {
                ...sub,
                resultStatus: 3,
                ResultStatus: 3,
                totalMarks: publishedScore ?? sub.totalMarks,
                grade: res?.grade ?? sub.grade,
              }
            : sub;
        })
      );
      setActiveParticipantId(null);
    } catch (err: any) {
      toast.error(extractErrorText(err, 'Failed to publish result.'));
    } finally {
      setSavingAction(false);
    }
  };

  const { totalAwardedScore, totalQuestionMaxScore, subTotalFallback } = useMemo(() => {
    let awarded = 0;
    let maxTotal = 0;
    questionsList.forEach((q: any) => {
      const qMax = Number(q?._maxMarks ?? q?.maxMarks ?? q?.MaxMarks ?? 0);
      maxTotal += Number.isNaN(qMax) ? 0 : qMax;
      const mVal = Number(marksMap[q._stateKey]?.marks ?? 0);
      awarded += Number.isNaN(mVal) ? 0 : mVal;
    });

    const hasQuestions = questionsList.length > 0;
    return {
      totalAwardedScore: hasQuestions ? Number(awarded.toFixed(2)) : Number(offlineOverallScore.toFixed(2)),
      totalQuestionMaxScore: hasQuestions ? maxTotal : examMaxCap,
      subTotalFallback: hasQuestions ? Number(awarded.toFixed(2)) : Number(offlineOverallScore.toFixed(2)),
    };
  }, [questionsList, marksMap, offlineOverallScore, examMaxCap]);

  const activeSubmissionMeta = useMemo(
    () => submissions.find(s => (s.participantId ?? s.ParticipantId) === activeParticipantId),
    [submissions, activeParticipantId]
  );

  const activeSubmissionIndex = useMemo(
    () => submissions.findIndex(s => (s.participantId ?? s.ParticipantId) === activeParticipantId),
    [submissions, activeParticipantId]
  );

  const rawPdfUrl =
    gradingPaper?.pdfAnswerSheetURL ??
    gradingPaper?.PdfAnswerSheetURL ??
    activeSubmissionMeta?.pdfAnswerSheetURL ??
    activeSubmissionMeta?.PdfAnswerSheetURL ??
    '';

  const participantType = Number(
    gradingPaper?.participantType ??
      gradingPaper?.ParticipantType ??
      activeSubmissionMeta?.participantType ??
      activeSubmissionMeta?.ParticipantType ??
      PARTICIPANT_TYPE.Online
  );

  const isOfflineSubmission = participantType === PARTICIPANT_TYPE.Offline || Boolean(rawPdfUrl);
  const resolvedPdfUrl = resolveBackendFileUrl(rawPdfUrl);
  const pdfFileName = rawPdfUrl ? rawPdfUrl.split('/').pop() : `Submission_ID_${activeParticipantId}.pdf`;
  const iframeSrc = resolvedPdfUrl
    ? `${resolvedPdfUrl}#toolbar=0&navpanes=0`
    : '';

  const headerExamName =
    gradingPaper?.examName ??
    gradingPaper?.ExamName ??
    exams.find(e => Number(e.id) === Number(selectedExamId))?.name ??
    'Exam';

  const headerQuestionSet =
    gradingPaper?.setName ??
    gradingPaper?.SetName ??
    activeSubmissionMeta?.setName ??
    activeSubmissionMeta?.SetName ??
    '';

  const handleNavigateSubmission = (direction: -1 | 1) => {
    const nextIndex = activeSubmissionIndex + direction;
    if (nextIndex >= 0 && nextIndex < submissions.length) {
      const nextSub = submissions[nextIndex];
      const nextId = nextSub.participantId ?? nextSub.ParticipantId;
      if (nextId) {
        handleOpenGradingWorkspace(nextId);
      }
    }
  };

  const isBusy = savingAction || aiEvaluating;

  return (
    <div className="manage-page">
      <h2>Faculty Grading & Evaluation Portal</h2>

      {/* Browser & Submission Activity Log Modal */}
      {isBrowserLogModalOpen && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 10050,
          }}
        >
          <div
            className="modal-content"
            style={{
              background: '#fff',
              padding: '28px',
              borderRadius: '16px',
              maxWidth: '720px',
              width: '92%',
              maxHeight: '85vh',
              overflowY: 'auto',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.22)',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setIsBrowserLogModalOpen(false)}
              style={{
                position: 'absolute',
                top: '14px',
                right: '18px',
                background: 'none',
                border: 'none',
                fontSize: '1.5rem',
                cursor: 'pointer',
              }}
            >
              &times;
            </button>

            <h3 style={{ margin: '0 0 4px 0', color: '#375534' }}>
              🕵️ Browser &amp; Submission Activity Log
            </h3>
            <p style={{ margin: '0 0 16px 0', fontSize: '0.88rem', color: '#6b6252' }}>
              {browserLogStudentLabel}
            </p>

            {browserLogLoading ? (
              <p>Loading activity logs...</p>
            ) : browserLogData ? (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                    gap: '10px',
                    marginBottom: '18px',
                  }}
                >
                  {[
                    { label: 'Total Events', value: browserLogData.summary?.totalEvents ?? 0 },
                    { label: 'Tab Hidden', value: browserLogData.summary?.tabHiddenCount ?? 0 },
                    { label: 'Window Blur', value: browserLogData.summary?.windowBlurCount ?? 0 },
                    { label: 'Paste Attempts', value: browserLogData.summary?.pasteAttempts ?? 0 },
                    { label: 'Copy Attempts', value: browserLogData.summary?.copyAttempts ?? 0 },
                    { label: 'Fullscreen Exits', value: browserLogData.summary?.fullscreenExits ?? 0 },
                    { label: 'Offline PDF Picked', value: browserLogData.summary?.offlinePdfSelections ?? 0 },
                    { label: 'Offline PDF Sent', value: browserLogData.summary?.offlinePdfSubmissions ?? 0 },
                  ].map(stat => (
                    <div
                      key={stat.label}
                      style={{
                        background: 'rgba(55, 85, 52, 0.06)',
                        border: '1px solid rgba(55, 85, 52, 0.16)',
                        borderRadius: '10px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '0.76rem', color: '#5c5549', fontWeight: 600 }}>
                        {stat.label}
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#2b2a28', marginTop: '2px' }}>
                        {stat.value}
                      </div>
                    </div>
                  ))}
                </div>

                <h4 style={{ margin: '0 0 10px 0', color: '#375534' }}>Event Timeline</h4>
                {(browserLogData.logs || []).length === 0 ? (
                  <p style={{ fontStyle: 'italic', color: '#666' }}>
                    No browser or submission events recorded for this participant.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {(browserLogData.logs || []).map((entry: any, i: number) => {
                      const evType = entry.eventType ?? entry.EventType ?? 'EVENT';
                      const qLabel = getQuestionNumberLabel(entry);
                      const detail = entry.details ?? entry.Details ?? '';
                      const occurredRaw = entry.occurredAtUtc ?? entry.OccurredAtUtc;
                      const occurredText = occurredRaw
                        ? new Date(occurredRaw).toLocaleString()
                        : 'N/A';

                      return (
                        <div
                          key={entry.id ?? entry.Id ?? i}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '8px',
                            background: '#f9faf7',
                            border: '1px solid rgba(55, 85, 52, 0.14)',
                            fontSize: '0.86rem',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontWeight: 700 }}>
                            <span style={{ color: '#2b2a28' }}>
                              {evType}
                              {qLabel ? ` · ${qLabel}` : ''}
                            </span>
                            <span style={{ color: '#6b6252', fontWeight: 500, fontSize: '0.8rem' }}>
                              {occurredText}
                            </span>
                          </div>
                          {detail && (
                            <div style={{ color: '#4b463d', marginTop: '4px' }}>{detail}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : null}

            <button
              type="button"
              onClick={() => setIsBrowserLogModalOpen(false)}
              className="manage-btn manage-btn--primary"
              style={{ marginTop: '18px', width: '100%', padding: '10px', fontSize: '0.95rem' }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* AI Evaluation Success Pop-up Modal */}
      {isAiEvalSuccessModalOpen && (
        <div className="modal-overlay" style={{ zIndex: 9999 }}>
          <div className="modal-content" style={{ textAlign: 'center', padding: '30px', maxWidth: '420px' }}>
            <div style={{ fontSize: '3rem', marginBottom: '10px' }}>✨🎉</div>
            <h3 style={{ color: '#375534', marginBottom: '10px' }}>AI Evaluation Success</h3>
            <p style={{ fontSize: '1rem', color: '#2b2a28', marginBottom: '24px', lineHeight: '1.5' }}>
              AI evaluation completed and saved to draft successfully!
            </p>
            <button
              type="button"
              onClick={() => setIsAiEvalSuccessModalOpen(false)}
              className="manage-btn manage-btn--primary"
              style={{ padding: '10px 24px', width: '100%', fontSize: '1rem' }}
            >
              Awesome, Review Marks
            </button>
          </div>
        </div>
      )}

      {/* Load Exam Submissions Section */}
      <div className="manage-card" style={{ marginBottom: '20px' }}>
        <h3>Load Exam Submissions</h3>
        <div className="manage-row" style={{ alignItems: 'flex-end', gap: '15px' }}>
          <div style={{ flex: 1 }}>
            <label><strong>Select Exam:</strong></label>
            <select
              value={selectedExamId}
              onChange={e => {
                setSelectedExamId(Number(e.target.value));
                setSubmissions([]);
                setQuestionNumberMap({});
              }}
              style={{ width: '100%', padding: '10px', borderRadius: '8px', marginTop: '5px' }}
              disabled={loadingExams}
            >
              {exams.map(ex => (
                <option key={ex.id} value={ex.id}>{ex.name}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleLoadSubmissions}
            className="manage-btn manage-btn--primary"
            style={{ padding: '11px 22px' }}
          >
            {loadingSubmissions ? 'Loading...' : 'Load Submissions'}
          </button>
        </div>
      </div>

      {/* Evaluation Status Summary Counter Banner */}
      {submissions.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '15px', marginBottom: '20px' }}>
          <div style={{ background: 'rgba(255, 243, 205, 0.7)', padding: '15px', borderRadius: '12px', border: '1px solid rgba(255, 193, 7, 0.3)' }}>
            <span style={{ fontSize: '0.85rem', color: '#856404', display: 'block' }}>Unpublished / Pending</span>
            <strong style={{ fontSize: '1.4rem', color: '#856404' }}>{pendingCount} Submissions</strong>
          </div>
          <div style={{ background: 'rgba(212, 237, 218, 0.7)', padding: '15px', borderRadius: '12px', border: '1px solid rgba(40, 167, 69, 0.3)' }}>
            <span style={{ fontSize: '0.85rem', color: '#155724', display: 'block' }}>Published Results</span>
            <strong style={{ fontSize: '1.4rem', color: '#155724' }}>{publishedCount} Submissions</strong>
          </div>
        </div>
      )}

      {/* Submissions List Section */}
      <div className="manage-card">
        <h3>Submissions & Answer Sheets</h3>
        {submissions.length === 0 ? (
          <p style={{ fontStyle: 'italic', color: '#6b6252', padding: '10px 0' }}>
            {loadingSubmissions ? 'Fetching candidate answers...' : 'Click "Load Submissions" to view participant answer sheets from the database.'}
          </p>
        ) : (
          <ul className="manage-list">
            {submissions.map((sub: any) => {
              const pId = sub.participantId ?? sub.ParticipantId;
              const sName = sub.studentName ?? sub.StudentName ?? `Student #${pId}`;
              const sEmail = sub.studentEmail ?? sub.StudentEmail ?? '';
              const rStatus = sub.resultStatus ?? sub.ResultStatus;
              const isPublished = rStatus === 3;
              const subType = Number(sub.participantType ?? sub.ParticipantType ?? PARTICIPANT_TYPE.Online);
              const isSubOffline = subType === PARTICIPANT_TYPE.Offline || Boolean(sub.pdfAnswerSheetURL ?? sub.PdfAnswerSheetURL);
              const isOpeningThis = loadingSubmissionId === pId;

              return (
                <li key={pId} className="manage-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '15px', background: 'rgba(255,255,255,0.6)', marginBottom: '10px', borderRadius: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      <h4 style={{ margin: 0 }}>{sName}</h4>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '2px 9px',
                          borderRadius: '999px',
                          background: isSubOffline ? 'rgba(180, 83, 9, 0.12)' : 'rgba(46, 125, 50, 0.12)',
                          color: isSubOffline ? '#b45309' : '#2e7d32',
                          border: isSubOffline ? '1px solid rgba(180, 83, 9, 0.25)' : '1px solid rgba(46, 125, 50, 0.25)',
                        }}
                      >
                        {isSubOffline ? 'Offline PDF' : 'Online'}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#6b6252' }}>
                      {sEmail} | Result Status:{' '}
                      <strong style={{ color: isPublished ? '#155724' : '#856404' }}>
                        {getResultStatusLabel(rStatus)}
                      </strong>
                      {isPublished && (sub.totalMarks ?? sub.TotalMarks) != null && (
                        <span> | Score: <strong>{sub.totalMarks ?? sub.TotalMarks}</strong> ({sub.grade ?? sub.Grade})</span>
                      )}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => handleOpenBrowserLogs(pId, sName)}
                      className="manage-btn manage-btn--secondary"
                      style={{ padding: '8px 14px', fontSize: '0.86rem', whiteSpace: 'nowrap' }}
                    >
                      🕵️ Activity Log
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenGradingWorkspace(pId)}
                      className="manage-btn manage-btn--success"
                      style={{ padding: '8px 16px', fontSize: '0.9rem', whiteSpace: 'nowrap' }}
                    >
                      {isOpeningThis
                        ? 'Opening...'
                        : isPublished
                          ? 'Review / Re-publish'
                          : 'Evaluate & Publish'}{' '}
                      {!isOpeningThis && <>&rarr;</>}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Active Grading Workspace Modal */}
      {activeParticipantId !== null && gradingPaper && (
        <div className="modal-overlay grading-modal-overlay">
          <div
            className={`modal-content grading-workspace-modal ${isOfflineSubmission ? 'grading-workspace-modal--split' : ''}`}
          >
            {/* Top Workspace Header */}
            <div className="grading-workspace-topbar">
              <div className="grading-workspace-title-group">
                <span className="grading-workspace-badge">
                  <span className="grading-live-dot" />
                  Grading Workspace
                </span>
                <span className="grading-workspace-breadcrumb">
                  <strong>{headerExamName}</strong>
                  {headerQuestionSet ? ` • Set: ${headerQuestionSet}` : ''}
                  {' — '}
                  <strong>{gradingPaper.studentName ?? gradingPaper.StudentName}</strong>
                </span>
              </div>

              <div className="grading-workspace-topbar-right">
                {lastDraftSavedAt && (
                  <span className="grading-draft-timestamp">Draft Saved {lastDraftSavedAt}</span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleOpenBrowserLogs(
                      activeParticipantId,
                      String(gradingPaper.studentName ?? gradingPaper.StudentName ?? `Student #${activeParticipantId}`)
                    )
                  }
                  className="manage-btn manage-btn--secondary"
                  style={{ padding: '6px 12px', fontSize: '0.84rem', whiteSpace: 'nowrap' }}
                >
                  🕵️ Activity Log
                </button>
                <button
                  type="button"
                  onClick={() => setActiveParticipantId(null)}
                  className="modal-close-btn"
                  title="Close Workspace"
                >
                  &times;
                </button>
              </div>
            </div>

            {/* Split-Pane Layout for Offline PDF vs Standard Single-Pane for Online */}
            <div className={`grading-workspace-body ${isOfflineSubmission ? 'is-split' : ''}`}>
              {/* LEFT PANE: Uploaded Student Answer Sheet (PDF) */}
              {isOfflineSubmission && (
                <section className="grading-pdf-pane">
                  <div className="grading-pdf-toolbar">
                    <div className="grading-pdf-file-meta">
                      <span className="grading-pdf-file-badge">PDF</span>
                      <div className="grading-pdf-title-wrap">
                        <h4>Uploaded Student Answer Sheet</h4>
                        <span className="grading-pdf-filename" title={pdfFileName}>
                          {pdfFileName}
                        </span>
                      </div>
                    </div>

                    {resolvedPdfUrl && (
                      <div className="grading-pdf-controls">
                        <a
                          href={resolvedPdfUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="grading-pdf-tool-btn"
                          title="Open PDF in New Tab"
                        >
                          Open PDF ↗
                        </a>
                      </div>
                    )}
                  </div>

                  <div className="grading-pdf-viewer-frame">
                    {resolvedPdfUrl ? (
                      <iframe
                        key={`${activeParticipantId}-${resolvedPdfUrl}`}
                        src={iframeSrc}
                        title={`Answer Sheet - ${gradingPaper.studentName ?? gradingPaper.StudentName}`}
                        className="grading-pdf-iframe"
                      />
                    ) : (
                      <div className="grading-pdf-empty">
                        <p>No PDF answer sheet URL was found for this offline submission.</p>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* RIGHT PANE: Grading & Feedback Rubric */}
              <section className="grading-rubric-pane">
                <div className="grading-rubric-header">
                  <div>
                    <h3>Question Paper &amp; Grading Rubric</h3>
                    <p className="grading-rubric-subtitle">
                      {isOfflineSubmission
                        ? 'Assign marks and feedback per question while reviewing the PDF answer sheet on the left.'
                        : 'Review candidate responses and assign marks per question.'}
                    </p>
                  </div>
                  <div className="grading-total-score-pill">
                    <span>Total Score:</span>
                    <strong>
                      {totalAwardedScore} / {totalQuestionMaxScore}
                    </strong>
                  </div>
                </div>

                <div className="grading-questions-scroll">
                  {questionsList.length === 0 ? (
                    <div className="grading-rubric-card">
                      <div className="grading-rubric-card-top">
                        <strong>Offline Answer Sheet Evaluation</strong>
                        <span className="grading-weight-badge">Max Marks: {examMaxCap}</span>
                      </div>
                      <p className="grading-question-desc">
                        No digital question items are attached to this exam yet. Assign the overall marks and feedback below, then click <strong>Submit &amp; Grade</strong> to calculate and publish the result.
                      </p>

                      <div className="grading-score-control-row">
                        <div className="grading-slider-group">
                          <div className="grading-slider-label-row">
                            <span>Awarded Score</span>
                            <strong>
                              {offlineOverallScore} / {examMaxCap}
                            </strong>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={examMaxCap}
                            step={0.5}
                            value={offlineOverallScore}
                            onChange={e => handleOfflineScoreChange(e.target.value)}
                            className="grading-score-slider"
                          />
                        </div>

                        <div className="grading-numeric-input-box">
                          <label>Marks</label>
                          <input
                            type="number"
                            max={examMaxCap}
                            min={0}
                            step={0.5}
                            value={offlineOverallScore}
                            onChange={e => handleOfflineScoreChange(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="grading-feedback-field">
                        <label>Faculty Feedback &amp; Notes</label>
                        <textarea
                          rows={4}
                          placeholder="Write evaluation comments, strengths, or areas for improvement..."
                          value={offlineFeedback}
                          onChange={e => setOfflineFeedback(e.target.value)}
                          className="grading-feedback-textarea"
                        />
                      </div>
                    </div>
                  ) : (
                    questionsList.map((q: any, idx: number) => {
                      const stateKey = Number(q?._stateKey ?? -(idx + 1));
                      const maxMarks = Number(q?._maxMarks ?? q?.maxMarks ?? q?.MaxMarks ?? 5);
                      const currentMarks = marksMap[stateKey]?.marks ?? 0;
                      const qTitle = q?._title ?? getQuestionTitleText(q, idx);
                      const qDesc = q?._description ?? getQuestionDescText(q);
                      const qImageUrl = q?._questionImageUrl ?? getQuestionImageUrl(q);
                      const ansImageUrl = q?._answerImageUrl ?? getAnswerImageUrl(q);
                      const studentAns =
                        q.answerDescription ??
                        q.selectedOptionTitle ??
                        q.description ??
                        q.studentAnswer ??
                        q.StudentAnswer ??
                        'No digital answer text (Offline PDF submission).';

                      return (
                        <div key={stateKey} className="grading-rubric-card">
                          <div className="grading-rubric-card-top">
                            <strong>
                              Question {idx + 1}: {qTitle}
                            </strong>
                            <span className="grading-weight-badge">Weight: {maxMarks}</span>
                          </div>

                          {qDesc && (
                            <p className="grading-question-desc">{qDesc}</p>
                          )}

                          {qImageUrl && (
                            <div style={{ margin: '10px 0 12px' }}>
                              <img
                                src={qImageUrl}
                                alt={qTitle}
                                style={{
                                  maxWidth: '100%',
                                  maxHeight: '240px',
                                  objectFit: 'contain',
                                  borderRadius: '8px',
                                  border: '1px solid rgba(0, 0, 0, 0.08)',
                                }}
                              />
                            </div>
                          )}

                          {!isOfflineSubmission && (
                            <div className="grading-student-answer-box">
                              <p style={{ margin: 0 }}>
                                <strong>Student Answer:</strong> {studentAns}
                              </p>
                              {ansImageUrl && (
                                <img
                                  src={ansImageUrl}
                                  alt={`Student answer for Question ${idx + 1}`}
                                  style={{
                                    maxWidth: '100%',
                                    maxHeight: '200px',
                                    objectFit: 'contain',
                                    borderRadius: '6px',
                                    marginTop: '8px',
                                  }}
                                />
                              )}
                            </div>
                          )}

                          {/* Score Slider + Numeric Input */}
                          <div className="grading-score-control-row">
                            <div className="grading-slider-group">
                              <div className="grading-slider-label-row">
                                <span>Score</span>
                                <strong>
                                  {currentMarks} / {maxMarks}
                                </strong>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={maxMarks}
                                step={0.5}
                                value={currentMarks}
                                onChange={e => handleMarkChange(stateKey, 'marks', e.target.value, maxMarks)}
                                className="grading-score-slider"
                              />
                            </div>

                            <div className="grading-numeric-input-box">
                              <label>Marks</label>
                              <input
                                type="number"
                                max={maxMarks}
                                min={0}
                                step={0.5}
                                value={currentMarks}
                                onChange={e => handleMarkChange(stateKey, 'marks', e.target.value, maxMarks)}
                              />
                            </div>
                          </div>

                          {/* Faculty Feedback / Criterion Notes */}
                          <div className="grading-feedback-field">
                            <label>Faculty Feedback &amp; Notes</label>
                            <input
                              type="text"
                              placeholder="Provide feedback, criterion met, or reason of marking..."
                              value={marksMap[stateKey]?.reason ?? ''}
                              onChange={e => handleMarkChange(stateKey, 'reason', e.target.value)}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Sticky Footer Actions */}
                <div className="grading-workspace-footer">
                  <div className="grading-footer-nav">
                    <button
                      type="button"
                      onClick={() => handleNavigateSubmission(-1)}
                      disabled={activeSubmissionIndex <= 0 || isBusy}
                      className="manage-btn manage-btn--secondary grading-nowrap-btn"
                      aria-label="Previous submission"
                      title="Previous submission"
                    >
                      &larr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavigateSubmission(1)}
                      disabled={activeSubmissionIndex === -1 || activeSubmissionIndex >= submissions.length - 1 || isBusy}
                      className="manage-btn manage-btn--secondary grading-nowrap-btn"
                      aria-label="Next submission"
                      title="Next submission"
                    >
                      &rarr;
                    </button>
                  </div>

                  <div className="grading-footer-submit">
                    <button
                      type="button"
                      onClick={() => handleEvaluateWithAi(activeParticipantId)}
                      disabled={isBusy}
                      className="manage-btn manage-btn--secondary grading-nowrap-btn"
                    >
                      {aiEvaluating ? 'AI Evaluating...' : 'AI Evaluate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEvaluation(activeParticipantId)}
                      disabled={isBusy}
                      className="manage-btn manage-btn--secondary grading-nowrap-btn"
                    >
                      {savingAction ? 'Saving...' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFinalizeAndPublish(activeParticipantId)}
                      disabled={isBusy}
                      className="manage-btn manage-btn--primary grading-nowrap-btn"
                    >
                      {savingAction ? 'Publishing...' : 'Submit & Grade'}
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Grading;
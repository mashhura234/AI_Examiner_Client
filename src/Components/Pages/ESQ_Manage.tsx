import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from '../../interceptor';
import { examServices } from '../../Services/examServices';
import { syllabusServices } from '../../Services/syllabusServices';
import { gradeServices } from '../../Services/gradeServices';
import { questionServices } from '../../Services/questionServices';
import { useToast } from './GlassToast';

import type { Exam, CreateExamRequest } from '../../Models/examModel';
import type { Syllabus, CreateSyllabusRequest, UpdateSyllabusRequest } from '../../Models/syllabusModel';
import type { Grade, SetGradesRequest } from '../../Models/gradeModel';
import type { QuestionSet, QuestionWithOptionsResponse } from '../../Models/questionModel';

import '../../Styles/ESQ_Manage.css';

// Adjustable Syllabus action button colors (update hex/rgba values as desired)
const SYLLABUS_EDIT_BTN_COLOR = '#375534';
const SYLLABUS_EXCLUDE_BTN_COLOR = '#d97706';
const SYLLABUS_ACTIVATE_BTN_COLOR = '#2f6f3e';

const formatLocalDateTimeInput = (value?: string | Date | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const emptySyllabusForm = (examId: number | string = 0): CreateSyllabusRequest => ({
  examId: Number(examId) || 0,
  topicName: '',
  description: '',
  maxMarks: 10,
  markValueType: 1,
  maxQuestions: 5,
  status: 1,
});

// **COMPONENT: ESQ_MANAGE MAIN CONTAINER**
export const ESQ_Manage: React.FC = () => {
  const location = useLocation();
  const toast = useToast();
  const aiGeneratorCardRef = useRef<HTMLDivElement | null>(null);
  const questionsListCardRef = useRef<HTMLDivElement | null>(null);
  const examRowRefs = useRef<{ [examId: number]: HTMLTableRowElement | null }>({});

  // **VIEW, TAB & FEEDBACK STATE**
  const [viewMode, setViewMode] = useState<'list' | 'workspace'>('list');
  const [activeTab, setActiveTab] = useState<'exams' | 'syllabus' | 'grades' | 'questions'>('exams');
  const [questionAuthoringMode, setQuestionAuthoringMode] = useState<'ai' | 'manual' | 'both'>('ai');
  const [showQuestionsList, setShowQuestionsList] = useState<boolean>(false);
  const [editingExamId, setEditingExamId] = useState<number | null>(null);
  const [highlightedExamId, setHighlightedExamId] = useState<number | null>(null);

  const [loading, setLoading] = useState<boolean>(false);

  const [isSyllabusModalOpen, setIsSyllabusModalOpen] = useState<boolean>(false);
  const [editingSyllabusId, setEditingSyllabusId] = useState<number | null>(null);
  const [syllabusFilter, setSyllabusFilter] = useState<'all' | 'active' | 'excluded'>('all');
  const [isAiSuccessModalOpen, setIsAiSuccessModalOpen] = useState<boolean>(false);

  // **1. EXAMS STATE, SEARCH, PAGINATION & PARTICIPANT MAPPING**
  const [allExams, setAllExams] = useState<Exam[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [examSearchQuery, setExamSearchQuery] = useState<string>('');
  const [examStatusFilter, setExamStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [examCurrentPage, setExamCurrentPage] = useState<number>(1);
  const examsPerPage = 5;
  const [examSyllabiMap, setExamSyllabiMap] = useState<{ [examId: number]: string }>({});
  const [examParticipantsMap, setExamParticipantsMap] = useState<{ [examId: number]: number }>({});

  const [examForm, setExamForm] = useState<CreateExamRequest>({
    name: '',
    description: '',
    startDate: '',
    endDate: '',
    resultPublishDate: '',
    allowGrading: true,
    maxMarks: 100,
    minimumMarksRequired: 40,
    status: 1,
  });

  // **2. SYLLABUS STATE**
  const [selectedExamForSyllabus, setSelectedExamForSyllabus] = useState<number | ''>('');
  const [syllabusList, setSyllabusList] = useState<Syllabus[]>([]);
  const [syllabusForm, setSyllabusForm] = useState<CreateSyllabusRequest>(() => emptySyllabusForm(0));

  // **3. GRADES STATE**
  const [selectedExamForGrades, setSelectedExamForGrades] = useState<number | ''>('');
  const [gradesList, setGradesList] = useState<Grade[]>([]);
  const [standardGradesList, setStandardGradesList] = useState<Grade[]>([]);
  const [gradeForm, setGradeForm] = useState<SetGradesRequest>({
    name: 'A',
    min: 80,
    max: 100,
    cgpa: 4.0,
    isPassGrade: true,
  });

  // **4. QUESTIONS & SETS STATE**
  const [selectedExamForQuestions, setSelectedExamForQuestions] = useState<number | ''>('');
  const [sets, setSets] = useState<QuestionSet[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<number | ''>('');
  const [questionsList, setQuestionsList] = useState<QuestionWithOptionsResponse[]>([]);
  const [lockedQuestionIds, setLockedQuestionIds] = useState<number[]>([]);

  const [questionExamSyllabi, setQuestionExamSyllabi] = useState<Syllabus[]>([]);
  const [showSyllabusRef, setShowSyllabusRef] = useState<boolean>(true);

  // **AI QUESTION GENERATION STATE**
  const [aiPrompt, setAiPrompt] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);

  // **5. DASHBOARD STATS & QUESTION AUTHORING STATE**
  const [totalSyllabiCount, setTotalSyllabiCount] = useState<number>(0);
  const [totalQuestionsCount, setTotalQuestionsCount] = useState<number>(0);

  const [newSetName, setNewSetName] = useState<string>('');
  const [editingQuestionId, setEditingQuestionId] = useState<number | null>(null);
  const [editingQuestionNumber, setEditingQuestionNumber] = useState<number | null>(null);
  const [questionTitle, setQuestionTitle] = useState<string>('');
  const [questionDesc, setQuestionDesc] = useState<string>('');
  const [questionMarks, setQuestionMarks] = useState<number>(5);
  const [questionType, setQuestionType] = useState<number>(1);
  const [questionImage, setQuestionImage] = useState<File | null>(null);

  const [questionOptions, setQuestionOptions] = useState<{ title: string; isCorrect: boolean; imageFile?: File | null }[]>([
    { title: '', isCorrect: false, imageFile: null },
    { title: '', isCorrect: false, imageFile: null },
    { title: '', isCorrect: false, imageFile: null },
    { title: '', isCorrect: false, imageFile: null },
  ]);

  // **SYNC SIDEBAR / NAVBAR DROPDOWN SELECTION INTO WORKSPACE**
  useEffect(() => {
    const stateObj = location.state as { esqSection?: string; highlightExamId?: number } | null;
    const stateSection = stateObj?.esqSection;
    const querySection = new URLSearchParams(location.search).get('section');
    const targetSection = stateSection || querySection;

    if (stateObj?.highlightExamId) {
      setHighlightedExamId(Number(stateObj.highlightExamId));
      setExamSearchQuery('');
      setExamStatusFilter('all');
      setViewMode('list');
      return;
    }

    if (!targetSection) {
      setViewMode('list');
      return;
    }

    if (targetSection === 'list') {
      setEditingExamId(null);
      setViewMode('list');
    } else if (
      targetSection === 'exams' ||
      targetSection === 'syllabus' ||
      targetSection === 'grades' ||
      targetSection === 'questions'
    ) {
      setViewMode('workspace');
      setActiveTab(targetSection);
    } else if (targetSection === 'ai') {
      setViewMode('workspace');
      setActiveTab('questions');
      setQuestionAuthoringMode('ai');
      setTimeout(() => {
        aiGeneratorCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [location.pathname, location.search, location.state]);

  // **FETCH EXAMS, SYLLABI SUMMARY & FILTERED LIST**
  const fetchExams = async (
    searchOverrides?: {
      query?: string;
      status?: 'all' | 'active' | 'archived';
    }
  ) => {
    const activeQuery = (searchOverrides?.query ?? examSearchQuery).trim().toLowerCase();
    const activeStatus = searchOverrides?.status ?? examStatusFilter;

    try {
      setLoading(true);
      const fullData = await examServices.getMyExams();
      const fullExamArray = Array.isArray(fullData) ? fullData : [];
      setAllExams(fullExamArray);

      const syllabiTempMap: { [id: number]: string } = {};
      const participantsTempMap: { [id: number]: number } = {};

      if (fullExamArray.length > 0) {
        setSelectedExamForSyllabus(prev => (prev === '' ? fullExamArray[0].id : prev));
        setSelectedExamForGrades(prev => (prev === '' ? fullExamArray[0].id : prev));
        setSelectedExamForQuestions(prev => (prev === '' ? fullExamArray[0].id : prev));

        for (const ex of fullExamArray) {
          try {
            const sylResponse: any = await syllabusServices.getSyllabusByExamId(ex.id);
            let syllabusArray: any[] = [];

            if (Array.isArray(sylResponse)) {
              syllabusArray = sylResponse;
            } else if (sylResponse && typeof sylResponse === 'object') {
              syllabusArray = sylResponse.syllabus || sylResponse.items || sylResponse.data || [];
            }

            if (syllabusArray.length > 0) {
              syllabiTempMap[ex.id] =
                syllabusArray
                  .filter((s: any) => Number(s?.status) !== 2)
                  .map((s: any) => s.title || s.topicName || '')
                  .filter(Boolean)
                  .join(', ') || 'No Active Syllabus';
            } else {
              syllabiTempMap[ex.id] = 'No Syllabus Assigned';
            }
          } catch {
            syllabiTempMap[ex.id] = 'No Syllabus Assigned';
          }

          participantsTempMap[ex.id] = 1;
        }

        setExamSyllabiMap(syllabiTempMap);
        setExamParticipantsMap(participantsTempMap);
      }

      const filteredExamArray = fullExamArray.filter((ex: any) => {
        const isArchived = ex.status === 2 || ex.status === 'Archived';
        if (activeStatus === 'active' && isArchived) return false;
        if (activeStatus === 'archived' && !isArchived) return false;

        if (!activeQuery) return true;

        const titleText = String(ex.name || ex.title || '').toLowerCase();
        const descText = String(ex.description || '').toLowerCase();
        const syllabusText = String(
          syllabiTempMap[ex.id] || examSyllabiMap[ex.id] || ex.syllabusName || ''
        ).toLowerCase();

        return (
          titleText.includes(activeQuery) ||
          descText.includes(activeQuery) ||
          syllabusText.includes(activeQuery)
        );
      });

      setExams(filteredExamArray);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to load exams.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
      setExams([]);
    } finally {
      setLoading(false);
    }
  };

  // **INITIAL EXAMS & STANDARD GRADES EFFECT**
  useEffect(() => {
    fetchExams();
    gradeServices.getStandardGrades()
      .then(data => setStandardGradesList(Array.isArray(data) ? data : []))
      .catch(() => setStandardGradesList([]));
  }, []);

  // **DEBOUNCED SEARCH WHEN SEARCH QUERY OR STATUS FILTER CHANGES**
  useEffect(() => {
    setExamCurrentPage(1);
    const timer = window.setTimeout(() => {
      fetchExams({
        query: examSearchQuery,
        status: examStatusFilter,
      });
    }, 280);

    return () => window.clearTimeout(timer);
  }, [examSearchQuery, examStatusFilter]);

  // **JUMP TO HIGHLIGHTED EXAM ROW WHEN NAVIGATED FROM DASHBOARD CARD 1**
  useEffect(() => {
    if (!highlightedExamId || exams.length === 0) return;

    const targetIndex = exams.findIndex(ex => Number(ex.id) === Number(highlightedExamId));
    if (targetIndex === -1) return;

    const targetPage = Math.floor(targetIndex / examsPerPage) + 1;
    setExamCurrentPage(targetPage);

    const scrollTimer = window.setTimeout(() => {
      examRowRefs.current[highlightedExamId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 120);

    const clearTimer = window.setTimeout(() => {
      setHighlightedExamId(null);
    }, 2400);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedExamId, exams, examsPerPage]);

  // **EXAM DELETE, ARCHIVE, EDIT & SYLLABUS NAVIGATION HANDLERS**
  const handleDeleteExam = async (examId: number) => {
    const confirmed = await toast.confirm({
      title: 'Delete Exam',
      message: 'Are you sure you want to delete this exam?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await examServices.deleteExam(examId);
      toast.success('Exam deleted successfully.');
      fetchExams();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to delete exam.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  const handleArchiveExam = async (examId: number) => {
    const targetExam = safeExams.find(ex => Number(ex.id) === Number(examId));
    const isArchived =
      targetExam?.status === 2 || (targetExam as any)?.status === 'Archived';

    const confirmed = await toast.confirm({
      title: isArchived ? 'Activate Exam' : 'Archive Exam',
      message: isArchived
        ? 'Are you sure you want to set this exam back to Active?'
        : 'Are you sure you want to archive this exam?',
      confirmText: isArchived ? 'Set Active' : 'Archive',
      variant: 'primary',
    });
    if (!confirmed) return;

    try {
      if (isArchived && targetExam) {
        const payload = {
          ...targetExam,
          name: targetExam.name || (targetExam as any).title || '',
          description: targetExam.description || '',
          startDate: targetExam.startDate || '',
          endDate: targetExam.endDate || '',
          resultPublishDate: targetExam.resultPublishDate ?? null,
          allowGrading: targetExam.allowGrading ?? true,
          maxMarks: targetExam.maxMarks ?? 100,
          minimumMarksRequired: targetExam.minimumMarksRequired ?? 40,
          status: 1,
        };

        const res = await examServices.updateExam(examId, payload as any);
        toast.success(res?.message || 'Exam activated successfully.');
      } else {
        const res = await (examServices as any).archiveExam(examId);
        toast.info(res?.message || 'Exam archived successfully.');
      }

      await fetchExams();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data ||
        (isArchived ? 'Failed to activate exam.' : 'Failed to archive exam.');
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  const handleEditExam = (exam: Exam) => {
    setEditingExamId(exam.id);
    setExamForm({
      name: exam.name || (exam as any).title || '',
      description: exam.description || '',
      startDate: formatLocalDateTimeInput(exam.startDate),
      endDate: formatLocalDateTimeInput(exam.endDate),
      resultPublishDate: formatLocalDateTimeInput(exam.resultPublishDate),
      allowGrading: exam.allowGrading ?? true,
      maxMarks: exam.maxMarks ?? 100,
      minimumMarksRequired: exam.minimumMarksRequired ?? 40,
      status: exam.status ?? 1,
    });
    setViewMode('workspace');
    setActiveTab('exams');
  };

  const handleOpenExamSyllabus = (examId: number) => {
    setEditingExamId(null);
    resetQuestionAuthoringForm();
    setSelectedExamForSyllabus(Number(examId));
    setViewMode('workspace');
    setActiveTab('syllabus');
  };

  // **DASHBOARD TOTAL SYLLABI & QUESTIONS COUNTER EFFECT**
  useEffect(() => {
    const safeExamsList = Array.isArray(allExams) ? allExams : [];
    if (!safeExamsList.length) {
      setTotalSyllabiCount(0);
      setTotalQuestionsCount(0);
      return;
    }

    let isMounted = true;
    const calculateFrontendTotals = async () => {
      let syllabusSum = 0;
      let questionSum = 0;

      for (const ex of safeExamsList) {
        try {
          const syls = await syllabusServices.getSyllabusByExamId(ex.id);
          if (Array.isArray(syls)) {
            syllabusSum += syls.length;
          }
        } catch { }

        try {
          const setsData = await questionServices.getSetsByExam(ex.id);
          if (Array.isArray(setsData)) {
            for (const set of setsData) {
              const questions = await questionServices.getQuestionsBySet(set.id);
              if (Array.isArray(questions)) {
                questionSum += questions.length;
              }
            }
          }
        } catch { }
      }

      if (isMounted) {
        setTotalSyllabiCount(syllabusSum);
        setTotalQuestionsCount(questionSum);
      }
    };

    calculateFrontendTotals();

    return () => {
      isMounted = false;
    };
  }, [allExams]);

  // **FETCH SYLLABUS FOR SELECTED SYLLABUS EXAM EFFECT**
  const refreshSyllabusForExam = async (examId: number) => {
    const data = await syllabusServices.getSyllabusByExamId(examId);
    const safeData = Array.isArray(data) ? data : [];
    setSyllabusList(safeData);

    if (Number(selectedExamForQuestions) === examId) {
      setQuestionExamSyllabi(safeData);
    }
  };

  useEffect(() => {
    if (!selectedExamForSyllabus) return;
    setSyllabusFilter('all');
    const fetchSyllabus = async () => {
      try {
        const data = await syllabusServices.getSyllabusByExamId(Number(selectedExamForSyllabus));
        setSyllabusList(Array.isArray(data) ? data : []);
      } catch (err) {
        setSyllabusList([]);
      }
    };
    fetchSyllabus();
  }, [selectedExamForSyllabus]);

  // **FETCH SYLLABUS REFERENCE FOR SELECTED QUESTION EXAM EFFECT**
  useEffect(() => {
    if (!selectedExamForQuestions) {
      setQuestionExamSyllabi([]);
      return;
    }
    const fetchQuestionSyllabi = async () => {
      try {
        const data = await syllabusServices.getSyllabusByExamId(Number(selectedExamForQuestions));
        setQuestionExamSyllabi(Array.isArray(data) ? data : []);
      } catch (err) {
        setQuestionExamSyllabi([]);
      }
    };
    fetchQuestionSyllabi();
  }, [selectedExamForQuestions]);

  // **CREATE, EDIT, TOGGLE STATUS & DELETE SYLLABUS TOPIC HANDLERS**
  const openAddSyllabusModal = () => {
    setEditingSyllabusId(null);
    setSyllabusForm(emptySyllabusForm(selectedExamForSyllabus));
    setIsSyllabusModalOpen(true);
  };

  const handleStartEditSyllabus = (topic: Syllabus) => {
    setEditingSyllabusId(topic.id);
    setSyllabusForm({
      examId: topic.examId || Number(selectedExamForSyllabus) || 0,
      topicName: topic.topicName || '',
      description: topic.description || '',
      maxMarks: topic.maxMarks ?? 10,
      markValueType: topic.markValueType ?? 1,
      maxQuestions: topic.maxQuestions ?? 5,
      status: topic.status ?? 1,
    });
    setIsSyllabusModalOpen(true);
  };

  const closeSyllabusModal = () => {
    setIsSyllabusModalOpen(false);
    setEditingSyllabusId(null);
    setSyllabusForm(emptySyllabusForm(selectedExamForSyllabus));
  };

  const handleSaveSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetExamId = editingSyllabusId
      ? Number(syllabusForm.examId || selectedExamForSyllabus)
      : Number(selectedExamForSyllabus);

    if (!targetExamId) {
      toast.warning('Please select an exam first.');
      return;
    }

    try {
      if (editingSyllabusId) {
        const payload: UpdateSyllabusRequest = {
          ...syllabusForm,
          examId: targetExamId,
          status: syllabusForm.status ?? 1,
        };
        const res = await syllabusServices.updateSyllabus(editingSyllabusId, payload);
        toast.success(res?.message || 'Syllabus topic updated successfully.');
      } else {
        const payload: CreateSyllabusRequest = {
          ...syllabusForm,
          examId: targetExamId,
        };
        const res = await syllabusServices.addSyllabus(payload);
        toast.success(res?.message || 'Syllabus topic created.');
      }

      closeSyllabusModal();
      await refreshSyllabusForExam(targetExamId);
      fetchExams();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to save syllabus.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  const handleToggleSyllabusStatus = async (topic: Syllabus) => {
    const isExcluded = topic.status === 2;
    try {
      const res = isExcluded
        ? await syllabusServices.activateSyllabus(topic.id)
        : await syllabusServices.excludeSyllabus(topic.id);

      const feedbackMsg =
        res?.message ||
        (isExcluded ? 'Syllabus topic activated successfully.' : 'Syllabus topic excluded successfully.');

      if (isExcluded) {
        toast.success(feedbackMsg);
      } else {
        toast.info(feedbackMsg);
      }

      if (selectedExamForSyllabus) {
        await refreshSyllabusForExam(Number(selectedExamForSyllabus));
      }
      fetchExams();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data ||
        (isExcluded ? 'Failed to activate syllabus topic.' : 'Failed to exclude syllabus topic.');
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  const handleDeleteSyllabus = async (syllabusId: number) => {
    const confirmed = await toast.confirm({
      title: 'Delete Syllabus Topic',
      message: 'Are you sure you want to delete this syllabus topic?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      const res = await syllabusServices.deleteSyllabus(syllabusId);
      toast.success(res?.message || 'Syllabus topic deleted successfully.');

      if (editingSyllabusId === syllabusId) {
        closeSyllabusModal();
      }

      if (selectedExamForSyllabus) {
        await refreshSyllabusForExam(Number(selectedExamForSyllabus));
      }

      fetchExams();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to delete syllabus topic.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  // **FETCH GRADES FOR SELECTED EXAM EFFECT**
  useEffect(() => {
    if (!selectedExamForGrades) return;
    const fetchGrades = async () => {
      try {
        const data = await gradeServices.getGradesByExamId(Number(selectedExamForGrades));
        setGradesList(Array.isArray(data) ? data : []);
      } catch (err) {
        setGradesList([]);
      }
    };
    fetchGrades();
  }, [selectedExamForGrades]);

  // **CREATE OR UPDATE EXAM GRADE BOUNDARIES HANDLER**
  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamForGrades) {
      toast.warning('Please select an exam first.');
      return;
    }

    try {
      const safeGrades = Array.isArray(gradesList) ? gradesList : [];
      const updatedGradesPayload: SetGradesRequest[] = [
        ...safeGrades.map(g => ({
          examId: g.examId,
          name: g.name,
          min: g.min,
          max: g.max,
          cgpa: g.cgpa,
          isPassGrade: g.isPassGrade
        })),
        {
          examId: Number(selectedExamForGrades),
          name: gradeForm.name,
          min: gradeForm.min,
          max: gradeForm.max,
          cgpa: gradeForm.cgpa,
          isPassGrade: gradeForm.isPassGrade
        }
      ];

      const res = await gradeServices.setExamGrades(Number(selectedExamForGrades), updatedGradesPayload);
      toast.success(res.message || 'Custom exam grades configured successfully.');
      setGradeForm({ name: 'A', min: 80, max: 100, cgpa: 4.0, isPassGrade: true });
      const updated = await gradeServices.getGradesByExamId(Number(selectedExamForGrades));
      setGradesList(Array.isArray(updated) ? updated : []);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to configure grade boundaries.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  // **FETCH QUESTION SETS FOR SELECTED EXAM EFFECT**
  useEffect(() => {
    if (!selectedExamForQuestions) return;
    setShowQuestionsList(false);
    const fetchSets = async () => {
      try {
        const data = await questionServices.getSetsByExam(Number(selectedExamForQuestions));
        const setsArray = Array.isArray(data) ? data : [];
        setSets(setsArray);
        if (setsArray.length > 0) {
          setSelectedSetId(setsArray[0].id);
        } else {
          setSelectedSetId('');
        }
      } catch (err) {
        setSets([]);
        setSelectedSetId('');
      }
    };
    fetchSets();
  }, [selectedExamForQuestions]);

  // **FETCH QUESTIONS FOR SELECTED SET EFFECT**
  useEffect(() => {
    if (!selectedSetId) return;
    setShowQuestionsList(false);
    const fetchQuestions = async () => {
      try {
        const data = await questionServices.getQuestionsBySet(Number(selectedSetId));
        setQuestionsList(Array.isArray(data) ? data : []);
      } catch (err) {
        setQuestionsList([]);
      }
    };
    fetchQuestions();
  }, [selectedSetId]);

  // **CREATE OR UPDATE EXAM HANDLER**
  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...examForm,
        startDate: examForm.startDate ? `${examForm.startDate}:00` : '',
        endDate: examForm.endDate ? `${examForm.endDate}:00` : '',
        resultPublishDate: examForm.resultPublishDate ? `${examForm.resultPublishDate}:00` : null,
      };

      if (editingExamId) {
        const res = await examServices.updateExam(editingExamId, payload);
        toast.success(res?.message || 'Exam updated successfully.');
      } else {
        const res = await examServices.createExam(payload);
        toast.success(res?.message || 'Exam saved successfully.');
      }

      setEditingExamId(null);
      setExamForm({
        name: '',
        description: '',
        startDate: '',
        endDate: '',
        resultPublishDate: '',
        allowGrading: true,
        maxMarks: 100,
        minimumMarksRequired: 40,
        status: 1,
      });
      setViewMode('list');
      fetchExams();
    } catch (err: any) {
      console.error("Error saving exam:", err);
      const errorMsg = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to save exam.';
      toast.error(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
    }
  };

  // **CREATE QUESTION SET HANDLER**
  const handleCreateQuestionSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamForQuestions || !newSetName) return;

    try {
      const res = await questionServices.createSet({ examId: Number(selectedExamForQuestions), name: newSetName, status: 1 });
      toast.success(res.message || 'Question set created.');
      setNewSetName('');
      const data = await questionServices.getSetsByExam(Number(selectedExamForQuestions));
      const setsArray = Array.isArray(data) ? data : [];
      setSets(setsArray);
      if (setsArray.length > 0) {
        const newlyCreated = setsArray[setsArray.length - 1];
        setSelectedSetId(newlyCreated.id);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data || 'Failed to create question set.';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  // **AI QUESTION GENERATOR HANDLER**
  const handleAiGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamForQuestions || !selectedSetId) {
      toast.warning('Please select an Exam and a Question Set first.');
      return;
    }
    if (!aiPrompt.trim()) {
      toast.warning('Please enter generation rules or prompt.');
      return;
    }

    try {
      setAiLoading(true);

      const promptStr = `Generate questions for examId:${selectedExamForQuestions} and setId:${selectedSetId}, rules: ${aiPrompt}`;

      const response = await axios.post(
        `http://localhost:7165/api/generate-questions?q=${encodeURIComponent(promptStr)}`,
        {},
        { timeout: 60000 }
      );

      if (response.data && response.data.success) {
        // toast.success('AI questions generated and saved to database successfully!');
        setAiPrompt('');
        setIsAiSuccessModalOpen(true);

        const data = await questionServices.getQuestionsBySet(Number(selectedSetId));
        setQuestionsList(Array.isArray(data) ? data : []);
        fetchExams();
      } else {
        toast.warning('AI generation completed with warnings.');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to generate AI questions (Timeout or Connection Error).';
      toast.error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setAiLoading(false);
    }
  };

  // **OPTION ROW & OPTION IMAGE STATE HANDLERS**
  const handleOptionChange = (
    index: number,
    field: 'title' | 'isCorrect' | 'imageFile',
    value: string | boolean | File | null
  ) => {
    const updated = [...questionOptions];
    if (field === 'title') {
      updated[index].title = value as string;
    } else if (field === 'isCorrect') {
      updated[index].isCorrect = value as boolean;
    } else if (field === 'imageFile') {
      updated[index].imageFile = value as File | null;
    }
    setQuestionOptions(updated);
  };

  const handleAddOptionRow = () => {
    setQuestionOptions([...questionOptions, { title: '', isCorrect: false, imageFile: null }]);
  };

  const handleRemoveOptionRow = (index: number) => {
    setQuestionOptions(questionOptions.filter((_, i) => i !== index));
  };

  // **RESET & START EDIT QUESTION HANDLERS**
  const resetQuestionAuthoringForm = () => {
    setEditingQuestionId(null);
    setEditingQuestionNumber(null);
    setQuestionTitle('');
    setQuestionDesc('');
    setQuestionMarks(5);
    setQuestionType(1);
    setQuestionImage(null);
    setQuestionOptions([
      { title: '', isCorrect: false, imageFile: null },
      { title: '', isCorrect: false, imageFile: null },
      { title: '', isCorrect: false, imageFile: null },
      { title: '', isCorrect: false, imageFile: null },
    ]);
  };

  const handleStartEditQuestion = (questionItem: any, fallbackIndex: number) => {
    const target = questionItem?.question || questionItem?.questionDetails || questionItem || {};
    const id = target.id ?? target.Id ?? questionItem?.id ?? questionItem?.Id;

    if (!id) {
      toast.error('Unable to determine question ID for editing.');
      return;
    }

    const matchedIndex = (Array.isArray(questionsList) ? questionsList : []).findIndex((item: any) => {
      const itemTarget = item?.question || item?.questionDetails || item || {};
      const itemId = itemTarget.id ?? itemTarget.Id ?? item?.id ?? item?.Id;
      return Number(itemId) === Number(id);
    });
    const questionNumber = (matchedIndex >= 0 ? matchedIndex : fallbackIndex) + 1;

    setQuestionAuthoringMode(prev => (prev === 'ai' ? 'manual' : prev));
    setEditingQuestionId(Number(id));
    setEditingQuestionNumber(questionNumber);

    const titleVal =
      target.title ??
      target.Title ??
      target.questionText ??
      target.QuestionText ??
      target.name ??
      target.Name ??
      `Question ${questionNumber}`;
    const descVal = target.description ?? target.Description ?? questionItem?.description ?? '';
    const marksVal =
      target.marks ??
      target.Marks ??
      target.mark ??
      target.Mark ??
      questionItem?.marks ??
      5;
    const rawType = target.type ?? target.Type ?? questionItem?.type ?? questionItem?.Type ?? 1;
    const parsedType =
      typeof rawType === 'string'
        ? rawType === 'TrueFalse'
          ? 2
          : rawType === 'Descriptive'
            ? 3
            : rawType === 'ShortAnswer'
              ? 4
              : rawType === 'CodeOrFile'
                ? 5
                : 1
        : Number(rawType) || 1;

    if (target.setId || target.SetId) {
      setSelectedSetId(Number(target.setId ?? target.SetId));
    }

    setQuestionTitle(String(titleVal));
    setQuestionDesc(String(descVal));
    setQuestionMarks(Number(marksVal));
    setQuestionType(parsedType);
    setQuestionImage(null);

    setTimeout(() => {
      document.getElementById('manual-question-authoring-card')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 50);
  };

  // **CREATE OR UPDATE QUESTION FORM-DATA HANDLER**
  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSetId) {
      toast.warning('Please select a question set first.');
      return;
    }

    try {
      const formData = new FormData();
      formData.append('SetId', String(selectedSetId));
      formData.append('Title', questionTitle);
      formData.append('Description', questionDesc.trim() !== '' ? questionDesc : questionTitle);
      formData.append('Marks', String(questionMarks));
      formData.append('Type', String(questionType));

      if (!editingQuestionId && (questionType === 1 || questionType === 2)) {
        const validOptions = questionOptions.filter(o => o.title.trim() !== '');
        formData.append(
          'Options',
          JSON.stringify(validOptions.map(({ title, isCorrect }) => ({ title, isCorrect })))
        );
        validOptions.forEach((opt, idx) => {
          if (opt.imageFile) {
            formData.append(`optionImages_${idx}`, opt.imageFile);
          }
        });
      }

      if (questionImage) {
        formData.append('imageFile', questionImage);
      }

      const res: any = editingQuestionId
        ? await questionServices.updateQuestion(editingQuestionId, formData)
        : await questionServices.createQuestion(formData);

      const successMessage =
        res?.data?.message ||
        res?.message ||
        (editingQuestionId ? 'Question updated successfully.' : 'Question created successfully.');
      toast.success(successMessage);

      resetQuestionAuthoringForm();

      const data = await questionServices.getQuestionsBySet(Number(selectedSetId));
      setQuestionsList(Array.isArray(data) ? data : []);
      fetchExams();
    } catch (err: any) {
      console.error('Error saving question:', err);
      const errorMsg = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to save question.';
      toast.error(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
    }
  };

  // **DELETE QUESTION HANDLER (HIDES DELETE ICON IF ANSWERED/ASSIGNED)**
  const isAnsweredOrReferencedError = (rawErr: unknown): boolean => {
    const text = typeof rawErr === 'string' ? rawErr : JSON.stringify(rawErr ?? '');
    return /FK_Answers_QuestionOptions|dbo\.Answers|OptionId|already submitted answers/i.test(text);
  };

  const handleDeleteQuestion = async (questionId: number) => {
    if (!questionId) {
      toast.error('Unable to determine question ID for deletion.');
      return;
    }

    const confirmed = await toast.confirm({
      title: 'Delete Question',
      message: 'Are you sure you want to delete this question?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      const res = await questionServices.deleteQuestion(questionId);
      toast.success(res?.message || 'Question deleted successfully.');
      setLockedQuestionIds(prev => prev.filter(id => id !== questionId));
      if (editingQuestionId === questionId) {
        resetQuestionAuthoringForm();
      }

      if (selectedSetId) {
        const updated = await questionServices.getQuestionsBySet(Number(selectedSetId));
        setQuestionsList(Array.isArray(updated) ? updated : []);
      }
      fetchExams();
    } catch (err: any) {
      console.error('Error deleting question:', err);
      const backendPayload = err?.response?.data;
      const errorMsg =
        backendPayload?.message ||
        backendPayload ||
        err?.message ||
        'Failed to delete question.';

      if (isAnsweredOrReferencedError(errorMsg)) {
        setLockedQuestionIds(prev => (prev.includes(questionId) ? prev : [...prev, questionId]));
        toast.warning('Cannot delete this question because participants have already answered or it is assigned.');
      } else {
        toast.error(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
      }
    }
  };

  const handleRevealAndScrollToQuestions = () => {
    setShowQuestionsList(true);
    setTimeout(() => {
      questionsListCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // **SAFE DERIVED DATA & BACKEND IMAGE ORIGIN**
  const safeAllExams = Array.isArray(allExams) ? allExams : [];
  const safeExams = Array.isArray(exams) ? exams : [];
  const safeSyllabusList = Array.isArray(syllabusList) ? syllabusList : [];
  const safeGradesList = Array.isArray(gradesList) ? gradesList : [];
  const safeStandardGrades = Array.isArray(standardGradesList) ? standardGradesList : [];
  const safeSets = Array.isArray(sets) ? sets : [];
  const safeQuestionsList = Array.isArray(questionsList) ? questionsList : [];

  const selectedGradeExam = safeAllExams.find(ex => Number(ex.id) === Number(selectedExamForGrades));
  const selectedExamMaxMarks = Number(
    selectedGradeExam?.maxMarks ?? (selectedGradeExam as any)?.totalMarks ?? 100
  ) || 100;
  const selectedExamPassMarks =
    selectedGradeExam?.minimumMarksRequired !== undefined && selectedGradeExam?.minimumMarksRequired !== null
      ? Number(selectedGradeExam.minimumMarksRequired)
      : null;

  const activeSyllabusCount = safeSyllabusList.filter(s => s.status !== 2).length;
  const excludedSyllabusCount = safeSyllabusList.filter(s => s.status === 2).length;
  const filteredSyllabusList = safeSyllabusList.filter(s => {
    if (syllabusFilter === 'active') return s.status !== 2;
    if (syllabusFilter === 'excluded') return s.status === 2;
    return true;
  });

  const selectedExamObj = safeAllExams.find(ex => Number(ex.id) === Number(selectedExamForQuestions));
  const selectedSetObj = safeSets.find(s => Number(s.id) === Number(selectedSetId));

  const targetExamLabel = selectedExamObj
    ? (selectedExamObj.name || (selectedExamObj as any).title || `Exam #${selectedExamObj.id}`)
    : (selectedExamForQuestions ? `Exam #${selectedExamForQuestions}` : 'None');

  const targetSetLabel = selectedSetObj
    ? (selectedSetObj.name || (selectedSetObj as any).title || `Set #${selectedSetObj.id}`)
    : (selectedSetId ? `Set #${selectedSetId}` : 'None');

  const activeExamsCount = safeAllExams.filter(ex => ex.status !== 2 && (ex as any).status !== 'Archived').length;
  const totalExamsCount = safeAllExams.length;
  const hasActiveExamFilters = Boolean(examSearchQuery.trim() || examStatusFilter !== 'all');

  const totalExamPages = Math.max(1, Math.ceil(safeExams.length / examsPerPage));
  const safeExamPage = Math.min(examCurrentPage, totalExamPages);
  const examStartIndex = (safeExamPage - 1) * examsPerPage;
  const paginatedExams = safeExams.slice(examStartIndex, examStartIndex + examsPerPage);

  // Backend origin for resolving relative image paths (/uploads/questions/...)
  const backendOrigin = 'https://localhost:7240';

  return (
    <div className="manage-page">
      {/* **PAGE HEADER** */}
      <h2>Exam & Syllabus Management</h2>

      {/* **AI GENERATION SUCCESS POP-UP MODAL** */}
      {isAiSuccessModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ textAlign: 'center', padding: '30px', maxWidth: '420px' }}>
            <div style={{ fontSize: '3rem', marginBottom: '10px' }}>✨🎉</div>
            <h3 style={{ color: '#375534', marginBottom: '10px' }}>AI Generation Success</h3>
            <p style={{ fontSize: '1rem', color: '#2b2a28', marginBottom: '24px', lineHeight: '1.5' }}>
              AI questions generated and saved to database successfully!
            </p>
            <button
              onClick={() => {
                setIsAiSuccessModalOpen(false);
                handleRevealAndScrollToQuestions();
              }}
              className="manage-btn manage-btn--primary"
              style={{ padding: '10px 24px', width: '100%', fontSize: '1rem' }}
            >
              Awesome, View Questions
            </button>
          </div>
        </div>
      )}

      {/* **VIEW 1: EXAM LIST DASHBOARD VIEW** */}
      {viewMode === 'list' && (
        <div style={{ width: '100%' }}>
          {/* **QUICK STATS & RESOURCES 3-COLUMN CARD** */}
          <div className="sidebar-widget esq-quick-stats-widget">
            <h4>Quick Stats & Resources</h4>
            <div className="esq-stats-columns">
              <div className="esq-stat-col">
                <span className="esq-stat-value">
                  {activeExamsCount} <span className="esq-stat-sub">(Total: {totalExamsCount})</span>
                </span>
                <span className="esq-stat-label">Active Exams ★</span>
              </div>
              <div className="esq-stat-col">
                <span className="esq-stat-value">{totalSyllabiCount}</span>
                <span className="esq-stat-label">Total Syllabi ★</span>
              </div>
              <div className="esq-stat-col">
                <span className="esq-stat-value">{totalQuestionsCount}</span>
                <span className="esq-stat-label">Question Bank Count</span>
              </div>
            </div>
          </div>

          {/* **SINGLE UNIFIED GLASS CARD FOR ALL EXAMS + SEARCH & STATUS FILTERS** */}
          <div
            className="manage-card"
            style={{
              background: 'linear-gradient(145deg, rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.30) 100%)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.78)',
              borderRadius: '24px',
              padding: '24px',
              boxShadow: '0 18px 44px rgba(90, 65, 20, 0.12)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <h3 style={{ margin: 0 }}>All Exams</h3>
              <button
                onClick={() => {
                  setEditingExamId(null);
                  setExamForm({
                    name: '',
                    description: '',
                    startDate: '',
                    endDate: '',
                    resultPublishDate: '',
                    allowGrading: true,
                    maxMarks: 100,
                    minimumMarksRequired: 40,
                    status: 1,
                  });
                  setViewMode('workspace');
                  setActiveTab('exams');
                }}
                className="manage-btn manage-btn--primary"
                style={{ padding: '8px 20px', fontSize: '0.95rem' }}>
                + ADD EXAM
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
              <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '420px' }}>
                <input
                  type="text"
                  value={examSearchQuery}
                  onChange={e => setExamSearchQuery(e.target.value)}
                  placeholder="Search exams or syllabus..."
                  aria-label="Search exams or syllabus"
                  style={{
                    width: '100%',
                    padding: '8px 30px 8px 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(55, 85, 52, 0.2)',
                    background: 'rgba(255, 255, 255, 0.62)',
                    color: '#2b2a28',
                    fontSize: '0.92rem',
                    outline: 'none',
                  }}
                />
                {examSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setExamSearchQuery('')}
                    aria-label="Clear exam search"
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

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {(['all', 'active', 'archived'] as const).map(statusKey => {
                  const isSelected = examStatusFilter === statusKey;
                  const label =
                    statusKey === 'all' ? 'All' : statusKey === 'active' ? 'Active' : 'Archived';
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setExamStatusFilter(statusKey)}
                      style={{
                        padding: '5px 13px',
                        borderRadius: '999px',
                        border: isSelected ? '1px solid #375534' : '1px solid rgba(55, 85, 52, 0.2)',
                        background: isSelected ? '#375534' : 'rgba(255, 255, 255, 0.52)',
                        color: isSelected ? '#f7f9f4' : '#3b3730',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}

                {hasActiveExamFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setExamSearchQuery('');
                      setExamStatusFilter('all');
                    }}
                    style={{
                      padding: '5px 11px',
                      borderRadius: '999px',
                      border: '1px solid rgba(201, 42, 42, 0.25)',
                      background: 'rgba(255, 255, 255, 0.65)',
                      color: '#9b2f25',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* **ALL EXAMS TABLE WITHOUT INNER BOX SHAPE** */}
            {loading ? <p>Loading exams...</p> : (
              <div
                className="manage-table-container esq-glass-table-wrap"
                style={{
                  width: '100%',
                  overflowX: 'auto',
                  background: 'transparent',
                  backdropFilter: 'none',
                  WebkitBackdropFilter: 'none',
                  border: 'none',
                  borderRadius: '0',
                  boxShadow: 'none',
                }}
              >
                <table
                  className="exam-table esq-glass-table"
                  style={{ width: '100%', background: 'transparent' }}
                >
                  <thead>
                    <tr>
                      <th>Exam Title</th>
                      <th>Syllabus</th>
                      <th>Date Range</th>
                      <th>Time Range</th>
                      <th>Duration</th>
                      <th>Total Marks</th>
                      <th>Total Questions</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedExams.map(ex => {
                      const startDateObj = ex.startDate ? new Date(ex.startDate) : null;
                      const endDateObj = ex.endDate ? new Date(ex.endDate) : null;

                      let dateRangeDisplay = 'N/A';
                      if (startDateObj && endDateObj && !isNaN(startDateObj.getTime()) && !isNaN(endDateObj.getTime())) {
                        const startMonthName = startDateObj.toLocaleString('en-US', { month: 'short' });
                        const endMonthName = endDateObj.toLocaleString('en-US', { month: 'short' });
                        const startDay = startDateObj.getDate();
                        const endDay = endDateObj.getDate();
                        const startYear = startDateObj.getFullYear();
                        const endYear = endDateObj.getFullYear();

                        if (startMonthName === endMonthName && startYear === endYear) {
                          dateRangeDisplay = startDay === endDay
                            ? `${startMonthName} ${startDay}, ${startYear}`
                            : `${startMonthName} ${startDay} – ${endDay}, ${startYear}`;
                        } else {
                          dateRangeDisplay = `${startMonthName} ${startDay}, ${startYear} – ${endMonthName} ${endDay}, ${endYear}`;
                        }
                      }

                      const startTimeStr = startDateObj && !isNaN(startDateObj.getTime()) ? startDateObj.toLocaleTimeString([], { timeStyle: 'short' }) : '';
                      const endTimeStr = endDateObj && !isNaN(endDateObj.getTime()) ? endDateObj.toLocaleTimeString([], { timeStyle: 'short' }) : '';
                      const timeRangeDisplay = startTimeStr && endTimeStr ? `${startTimeStr} – ${endTimeStr}` : (startTimeStr || 'N/A');

                      let durationDisplay = (ex as any).duration || 'N/A';
                      if (startDateObj && endDateObj && !isNaN(startDateObj.getTime()) && !isNaN(endDateObj.getTime())) {
                        const diffMs = endDateObj.getTime() - startDateObj.getTime();
                        if (diffMs > 0) {
                          const totalMinutes = Math.round(diffMs / 60000);
                          const days = Math.floor(totalMinutes / (60 * 24));
                          const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
                          const minutes = totalMinutes % 60;

                          const parts: string[] = [];
                          if (days > 0) parts.push(`${days} day${days > 1 ? 's' : ''}`);
                          if (hours > 0) parts.push(`${hours} hour${hours > 1 ? 's' : ''}`);
                          if (minutes > 0) parts.push(`${minutes} min${minutes > 1 ? 's' : ''}`);

                          durationDisplay = parts.length > 0 ? parts.join(' ') : '0 mins';
                        }
                      }

                      const totalMarks = ex.maxMarks ?? (ex as any).totalMarks ?? 100;
                      const totalQuestions = (ex as any).totalQuestions ?? (ex as any).questionsCount ?? (ex.maxMarks ? Math.round(ex.maxMarks / 5) : 20);
                      const syllabusTitle = examSyllabiMap[ex.id] || (ex as any).syllabusName || 'No Syllabus Assigned';
                      const isArchived = ex.status === 2 || (ex as any).status === 'Archived';
                      const isHighlighted = highlightedExamId === Number(ex.id);

                      return (
                        <tr
                          key={ex.id}
                          ref={el => {
                            examRowRefs.current[Number(ex.id)] = el;
                          }}
                          style={{
                            background: isHighlighted ? 'rgba(55, 85, 52, 0.14)' : 'transparent',
                            transition: 'background 0.25s ease',
                          }}
                        >
                          <td style={{ background: 'transparent' }}>
                            <strong>{ex.name || (ex as any).title}</strong>
                            {ex.description && <div style={{ fontSize: '0.85rem', color: '#6b6252' }}>{ex.description}</div>}
                          </td>
                          <td
                            onClick={() => handleOpenExamSyllabus(ex.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleOpenExamSyllabus(ex.id);
                              }
                            }}
                            title={
                              syllabusTitle === 'No Syllabus Assigned'
                                ? `Assign syllabus for ${ex.name || (ex as any).title || 'this exam'}`
                                : `Manage syllabus for ${ex.name || (ex as any).title || 'this exam'}`
                            }
                            style={{
                              background: 'transparent',
                              cursor: 'pointer',
                              color: syllabusTitle === 'No Syllabus Assigned' ? '#9a3412' : '#2f4f32',
                              fontWeight: syllabusTitle === 'No Syllabus Assigned' ? 600 : 500,
                              //textDecoration: 'underline',
                              //textDecorationStyle: 'dotted',
                             // textUnderlineOffset: '3px',
                            }}
                          >
                            {syllabusTitle}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', background: 'transparent' }}>{dateRangeDisplay}</td>
                          <td style={{ whiteSpace: 'nowrap', background: 'transparent' }}>{timeRangeDisplay}</td>
                          <td style={{ whiteSpace: 'nowrap', background: 'transparent' }}>{durationDisplay}</td>
                          <td style={{ background: 'transparent' }}>{totalMarks}</td>
                          <td style={{ textAlign: 'center', background: 'transparent' }}>{totalQuestions}</td>
                          <td style={{ whiteSpace: 'nowrap', background: 'transparent' }}>
                            {!isArchived ? (
                              <button
                                type="button"
                                onClick={() => handleArchiveExam(ex.id)}
                                title="Click to Archive Exam"
                                style={{
                                  background: '#2f855a',
                                  color: '#fff',
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                }}
                              >
                                Active
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleArchiveExam(ex.id)}
                                title="Exam is Archived"
                                style={{
                                  background: '#d97706',
                                  color: '#fff',
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                }}
                              >
                                Archive
                              </button>
                            )}
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap', background: 'transparent' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button
                                type="button"
                                onClick={() => handleEditExam(ex)}
                                title="Edit Exam"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  background: '#375534',
                                  color: '#fff',
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                }}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                                </svg>
                                {/*<span>Edit</span>*/}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExam(ex.id)}
                                title="Delete Exam"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  background: '#dc3545',
                                  color: '#fff',
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                }}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                  <path d="M10 11v6" />
                                  <path d="M14 11v6" />
                                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                                </svg>
                                {/*<span>Delete</span>*/}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {paginatedExams.length === 0 && (
                      <tr>
                        <td colSpan={9} style={{ textAlign: 'center', padding: '20px', background: 'transparent' }}>
                          {hasActiveExamFilters
                            ? 'No matching exams found for the selected search or filter criteria.'
                            : 'No scheduled exams found. Click "+ ADD EXAM" to create one.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {!loading && safeExams.length > examsPerPage && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  marginTop: '16px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(55, 85, 52, 0.14)',
                  fontSize: '0.84rem',
                  color: '#4a453b',
                }}
              >
                <span>
                  Showing <strong>{examStartIndex + 1}</strong>–<strong>{Math.min(examStartIndex + examsPerPage, safeExams.length)}</strong> of <strong>{safeExams.length}</strong>
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setExamCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeExamPage <= 1}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '8px',
                      border: '1px solid rgba(55, 85, 52, 0.25)',
                      background: safeExamPage <= 1 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                      color: safeExamPage <= 1 ? '#8c8578' : '#1f241d',
                      fontWeight: 600,
                      cursor: safeExamPage <= 1 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    &larr; Prev
                  </button>

                  <span style={{ fontWeight: 600, color: '#375534', padding: '0 4px' }}>
                    Page {safeExamPage} of {totalExamPages}
                  </span>

                  <button
                    type="button"
                    onClick={() => setExamCurrentPage(p => Math.min(totalExamPages, p + 1))}
                    disabled={safeExamPage >= totalExamPages}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '8px',
                      border: '1px solid rgba(55, 85, 52, 0.25)',
                      background: safeExamPage >= totalExamPages ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                      color: safeExamPage >= totalExamPages ? '#8c8578' : '#1f241d',
                      fontWeight: 600,
                      cursor: safeExamPage >= totalExamPages ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Next &rarr;
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* **VIEW 2: WORKSPACE SUB-TABS CONTAINER** */}
      {viewMode === 'workspace' && (
        <div>
          <div className="esq-workspace-nav-row">
            <button
              type="button"
              onClick={() => {
                setEditingExamId(null);
                resetQuestionAuthoringForm();
                setViewMode('list');
              }}
              className="esq-back-pill-btn"
              title="Return to All Exams"
            >
              <span aria-hidden="true">&larr;</span>
              <span>All Exams</span>
            </button>

            {/* **SUB-TABS NAVIGATION BAR** */}
            <div className="esq-subtabs">
              <button
                onClick={() => setActiveTab('exams')}
                className={`esq-tab-btn ${activeTab === 'exams' ? 'active' : ''}`}>
                Exams
              </button>
              <button
                onClick={() => setActiveTab('syllabus')}
                className={`esq-tab-btn ${activeTab === 'syllabus' ? 'active' : ''}`}>
                Syllabus
              </button>
              <button
                onClick={() => setActiveTab('grades')}
                className={`esq-tab-btn ${activeTab === 'grades' ? 'active' : ''}`}>
                Grades
              </button>
              <button
                onClick={() => setActiveTab('questions')}
                className={`esq-tab-btn ${activeTab === 'questions' ? 'active' : ''}`}>
                Questions & Sets
              </button>
            </div>
          </div>

          {/* **TAB 1: EXAM CONFIGURATOR FORM** */}
          {activeTab === 'exams' && (
            <div className="manage-card">
              <h3>{editingExamId ? 'Edit Exam' : 'Exam Configurator'}</h3>
              <form onSubmit={handleCreateExam} className="manage-form">
                <div>
                  <label>Exam Title</label>
                  <input type="text" placeholder="Exam Name" value={examForm.name} onChange={e => setExamForm({ ...examForm, name: e.target.value })} required />
                </div>
                <div>
                  <label>Description</label>
                  <textarea placeholder="Description" value={examForm.description} onChange={e => setExamForm({ ...examForm, description: e.target.value })} />
                </div>
                <div className="manage-row">
                  <div className="manage-col">
                    <label>Start Date & Time</label>
                    <input type="datetime-local" value={examForm.startDate} onChange={e => setExamForm({ ...examForm, startDate: e.target.value })} required />
                  </div>
                  <div className="manage-col">
                    <label>End Date</label>
                    <input type="datetime-local" value={examForm.endDate} onChange={e => setExamForm({ ...examForm, endDate: e.target.value })} required />
                  </div>
                </div>
                <div className="manage-row">
                  <div className="manage-col">
                    <label>Max Marks</label>
                    <input type="number" placeholder="Max Marks" value={examForm.maxMarks} onChange={e => setExamForm({ ...examForm, maxMarks: Number(e.target.value) })} required />
                  </div>
                  <div className="manage-col">
                    <label>Min Marks Required</label>
                    <input type="number" placeholder="Min Marks Required" value={examForm.minimumMarksRequired ?? ''} onChange={e => setExamForm({ ...examForm, minimumMarksRequired: Number(e.target.value) })} />
                  </div>
                </div>
                <button type="submit" className="manage-btn manage-btn--primary">
                  {editingExamId ? 'Update Exam' : 'Save Exam'}
                </button>
              </form>
            </div>
          )}

          {/* **TAB 2: SYLLABUS MANAGEMENT & MODAL** */}
          {activeTab === 'syllabus' && (
            <div>
              <div className="manage-field">
                <label><strong>Select Exam: </strong></label>
                <select value={selectedExamForSyllabus} onChange={e => setSelectedExamForSyllabus(Number(e.target.value))}>
                  {safeAllExams.map(ex => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                </select>
              </div>

              {/* **SINGLE UNIFIED GLASS CARD FOR SYLLABUS HEADER, UPLOAD BUTTON, FILTERS & LIST** */}
              <div
                className="manage-card"
                style={{
                  background: 'linear-gradient(145deg, rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.30) 100%)',
                  backdropFilter: 'blur(20px)',
                  WebkitBackdropFilter: 'blur(20px)',
                  border: '1px solid rgba(255, 255, 255, 0.78)',
                  borderRadius: '24px',
                  padding: '24px',
                  boxShadow: '0 18px 44px rgba(90, 65, 20, 0.12)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <h3 style={{ margin: 0, fontWeight: 700, color: '#1f241d' }}>Syllabus Integration</h3>
                    <span style={{ fontSize: '0.85rem', color: '#5c5446' }}>
                      Manage syllabus topics for question generation (Excluded topics can be reactivated anytime)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={openAddSyllabusModal}
                    className="manage-btn manage-btn--primary"
                    style={{ padding: '8px 20px', fontSize: '0.95rem', flexShrink: 0 }}
                  >
                    + Upload New Syllabus
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <button
                    type="button"
                    onClick={() => setSyllabusFilter('all')}
                    style={{
                      background: syllabusFilter === 'all' ? '#375534' : 'rgba(255, 255, 255, 0.52)',
                      color: syllabusFilter === 'all' ? '#f7f9f4' : '#3b3730',
                      border: syllabusFilter === 'all' ? '1px solid #375534' : '1px solid rgba(55, 85, 52, 0.2)',
                      padding: '5px 13px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    All ({safeSyllabusList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyllabusFilter('active')}
                    style={{
                      background: syllabusFilter === 'active' ? '#375534' : 'rgba(255, 255, 255, 0.52)',
                      color: syllabusFilter === 'active' ? '#f7f9f4' : '#3b3730',
                      border: syllabusFilter === 'active' ? '1px solid #375534' : '1px solid rgba(55, 85, 52, 0.2)',
                      padding: '5px 13px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    Active ({activeSyllabusCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyllabusFilter('excluded')}
                    style={{
                      background: syllabusFilter === 'excluded' ? '#375534' : 'rgba(255, 255, 255, 0.52)',
                      color: syllabusFilter === 'excluded' ? '#f7f9f4' : '#3b3730',
                      border: syllabusFilter === 'excluded' ? '1px solid #375534' : '1px solid rgba(55, 85, 52, 0.2)',
                      padding: '5px 13px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    Excluded ({excludedSyllabusCount})
                  </button>
                </div>

                <ul
                  style={{
                    listStyle: 'none',
                    margin: 0,
                    padding: 0,
                    background: 'transparent',
                    border: 'none',
                    borderRadius: 0,
                  }}
                >
                  {filteredSyllabusList.map((s, idx) => {
                    const isExcluded = s.status === 2;
                    const markTypeLabel = s.markValueType === 2 ? 'Flat Mark Value' : 'Percentage Mark Value';

                    return (
                      <li
                        key={s.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '16px',
                          padding: '14px 4px',
                          background: 'transparent',
                          borderBottom: idx < filteredSyllabusList.length - 1 ? '1px solid rgba(55, 85, 52, 0.14)' : 'none',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '10px', marginBottom: '4px' }}>
                            <span style={{ fontSize: '1rem', fontWeight: 700, color: isExcluded ? '#5c5446' : '#1f241d' }}>
                              {s.topicName}
                            </span>
                            <span
                              style={{
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                color: isExcluded ? '#9a3412' : '#2f4f32',
                              }}
                            >
                              {isExcluded ? 'Excluded' : 'Active'}
                            </span>
                            {isExcluded && (
                              <span style={{ fontSize: '0.8rem', color: '#6b6252' }}>
                                Excluded from question generation
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '14px', fontSize: '0.82rem', color: '#5c5446', marginBottom: '4px' }}>
                            <span>📝 Max Marks: {s.maxMarks ?? 0}</span>
                            <span>❓ Max Questions: {s.maxQuestions ?? 0}</span>
                            <span>📈 {markTypeLabel}</span>
                          </div>

                          {s.description && (
                            <p style={{ margin: 0, fontSize: '0.88rem', color: '#3b3730', lineHeight: 1.4 }}>
                              {s.description}
                            </p>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => handleStartEditSyllabus(s)}
                            style={{
                              background: SYLLABUS_EDIT_BTN_COLOR,
                              color: '#ffffff',
                              border: 'none',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                            }}
                          >
                            ✎ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSyllabusStatus(s)}
                            style={{
                              background: isExcluded ? SYLLABUS_ACTIVATE_BTN_COLOR : SYLLABUS_EXCLUDE_BTN_COLOR,
                              color: '#ffffff',
                              border: 'none',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                            }}
                          >
                            {isExcluded ? '✓ Activate' : '⊘ Exclude'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSyllabus(s.id)}
                            style={{
                              background: '#c92a2a',
                              color: '#ffffff',
                              border: 'none',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                            }}
                          >
                            🗑 Delete
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {filteredSyllabusList.length === 0 && (
                    <p style={{ color: '#5c5446', fontStyle: 'italic', padding: '10px 4px', margin: 0 }}>
                      {safeSyllabusList.length === 0
                        ? 'No syllabus topics added yet. Click "+ Upload New Syllabus" to add one.'
                        : `No ${syllabusFilter} syllabus topics found for this exam.`}
                    </p>
                  )}
                </ul>
              </div>

              {isSyllabusModalOpen && (
                <div className="modal-overlay">
                  <div className="modal-content">
                    <div className="modal-header">
                      <h3>{editingSyllabusId ? 'Edit Syllabus Topic' : 'Configure Syllabus Topic'}</h3>
                      <button type="button" onClick={closeSyllabusModal} className="modal-close-btn">&times;</button>
                    </div>

                    <form onSubmit={handleSaveSyllabus} className="manage-form">
                      <div>
                        <label>Topic Name</label>
                        <input type="text" placeholder="Topic Name" value={syllabusForm.topicName} onChange={e => setSyllabusForm({ ...syllabusForm, topicName: e.target.value })} required />
                      </div>
                      <div>
                        <label>Description</label>
                        <textarea placeholder="Description" value={syllabusForm.description} onChange={e => setSyllabusForm({ ...syllabusForm, description: e.target.value })} />
                      </div>
                      <div className="manage-row">
                        <div className="manage-col">
                          <label>Max Marks</label>
                          <input type="number" placeholder="Max Marks" value={syllabusForm.maxMarks ?? ''} onChange={e => setSyllabusForm({ ...syllabusForm, maxMarks: Number(e.target.value) })} />
                        </div>
                        <div className="manage-col">
                          <label>Mark Value Type</label>
                          <select value={syllabusForm.markValueType ?? 1} onChange={e => setSyllabusForm({ ...syllabusForm, markValueType: Number(e.target.value) })}>
                            <option value={1}>Percentage</option>
                            <option value={2}>Flat</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label>Max Questions</label>
                        <input type="number" placeholder="Max Questions" value={syllabusForm.maxQuestions ?? ''} onChange={e => setSyllabusForm({ ...syllabusForm, maxQuestions: Number(e.target.value) })} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                        <button type="button" onClick={closeSyllabusModal} className="manage-btn manage-btn--secondary">Cancel</button>
                        <button type="submit" className="manage-btn manage-btn--success">
                          {editingSyllabusId ? 'Update Syllabus' : 'Save Syllabus'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* **TAB 3: READ-ONLY UGC MARKS & CGPA DISTRIBUTION FOR SELECTED EXAM** */}
          {activeTab === 'grades' && (
            <div>
              <div className="manage-field">
                <label><strong>Select Exam: </strong></label>
                <select value={selectedExamForGrades} onChange={e => setSelectedExamForGrades(Number(e.target.value))}>
                  {safeAllExams.map(ex => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                </select>
              </div>

              <div className="manage-card" style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, color: '#375534' }}>
                    UGC Standard Marks & CGPA Distribution (Read-Only)
                  </h3>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#375534', background: 'rgba(55,85,52,0.1)', padding: '4px 10px', borderRadius: '999px' }}>
                    Global UGC Rubric
                  </span>
                </div>

                {selectedGradeExam ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: '0.92rem', color: '#2b2a28', background: 'rgba(55,85,52,0.05)', padding: '12px 16px', borderRadius: '10px' }}>
                    <div><strong>Exam:</strong> {selectedGradeExam.name}</div>
                    <div><strong>Exam Total Marks:</strong> {selectedExamMaxMarks}</div>
                    {selectedExamPassMarks !== null && (
                      <div><strong>Min Required Marks:</strong> {selectedExamPassMarks}</div>
                    )}
                  </div>
                ) : (
                  <p style={{ margin: 0, color: '#6b6252', fontStyle: 'italic' }}>
                    Select an exam above to view mark thresholds for that exam.
                  </p>
                )}
              </div>

              <div className="manage-table-container" style={{ width: '100%', overflowX: 'auto' }}>
                <table className="exam-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Grade</th>
                      <th>UGC % Range</th>
                      <th>Marks Range ({selectedExamMaxMarks} Marks)</th>
                      <th>CGPA</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {safeStandardGrades.map((g, idx) => {
                      const minPct = Number(g.min ?? 0);
                      const maxPct = Number(g.max ?? 100);
                      const minMarks = ((minPct / 100) * selectedExamMaxMarks).toFixed(2);
                      const maxMarks = ((maxPct / 100) * selectedExamMaxMarks).toFixed(2);
                      const cgpaVal = Number(g.cgpa ?? 0).toFixed(2);
                      const passed = Boolean(g.isPassGrade);

                      return (
                        <tr key={g.id ?? idx}>
                          <td><strong>{g.name}</strong></td>
                          <td>{minPct.toFixed(2)}% – {maxPct.toFixed(2)}%</td>
                          <td>{minMarks} – {maxMarks}</td>
                          <td><strong>{cgpaVal}</strong></td>
                          <td>
                            <span className={`exam-status-badge ${passed ? 'active' : 'archived'}`}>
                              {passed ? 'PASS' : 'FAIL'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {safeStandardGrades.length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: '18px', color: '#6b6252' }}>
                          No UGC standard grade brackets found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* **TAB 4: QUESTIONS, SETS, AI GENERATOR & PREVIEW** */}
          {activeTab === 'questions' && (
            <div>
              <div className="manage-field">
                <label><strong>Select Exam: </strong></label>
                <select value={selectedExamForQuestions} onChange={e => setSelectedExamForQuestions(Number(e.target.value))}>
                  {safeAllExams.map(ex => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                </select>
              </div>

              {/* **SYLLABUS REFERENCE GUIDE CARD** */}
              <div className="manage-card" style={{ background: 'rgba(245, 240, 230, 0.7)', marginBottom: '20px', border: '1px solid rgba(120,90,30,0.2)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }} onClick={() => setShowSyllabusRef(!showSyllabusRef)}>
                  <h4 style={{ margin: 0, color: '#375534' }}>📚 Syllabus Reference Guide (For Question Authoring)</h4>
                  <button type="button" className="manage-btn manage-btn--secondary" style={{ padding: '4px 10px', fontSize: '0.8rem' }}>
                    {showSyllabusRef ? 'Hide Reference' : 'Show Reference'}
                  </button>
                </div>

                {showSyllabusRef && (
                  <div style={{ marginTop: '12px', maxHeight: '180px', overflowY: 'auto', paddingRight: '5px' }}>
                    {questionExamSyllabi.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: '20px', display: 'grid', gap: '6px' }}>
                        {questionExamSyllabi.map((s: any, idx: number) => (
                          <li key={idx} style={{ fontSize: '0.9rem', color: '#2b2a28', opacity: Number(s?.status) === 2 ? 0.65 : 1 }}>
                            <strong>{s.topicName || s.title}:</strong> {s.description || 'No details provided.'} (Max Marks: {s.maxMarks})
                            {Number(s?.status) === 2 ? ' [Excluded]' : ''}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p style={{ margin: 0, fontStyle: 'italic', color: '#6b6252', fontSize: '0.9rem' }}>
                        No syllabus topics linked to this exam yet. Faculty can author questions based on course guidelines.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* **QUESTION SETS & AUTHORING MODE SWITCHER CARD** */}
              <div className="manage-card">
                <h3>Question Sets & Authoring</h3>
                <form onSubmit={handleCreateQuestionSet} className="manage-row" style={{ marginBottom: '20px' }}>
                  <input type="text" placeholder="New Set Name (e.g. Set A)" value={newSetName} onChange={e => setNewSetName(e.target.value)} required className="manage-grow" />
                  <button type="submit" className="manage-btn manage-btn--success">Create Set</button>
                </form>

                {safeSets.length > 0 && (
                  <div style={{ marginBottom: '14px' }}>
                    <label><strong>Select Question Set: </strong></label>
                    <select value={selectedSetId} onChange={e => setSelectedSetId(Number(e.target.value))}>
                      {safeSets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', paddingTop: '10px', borderTop: '1px solid rgba(55, 85, 52, 0.12)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#375534' }}>Authoring Mode:</span>
                    <button
                      type="button"
                      onClick={() => setQuestionAuthoringMode('ai')}
                      className={`manage-btn ${questionAuthoringMode === 'ai' ? 'manage-btn--primary' : 'manage-btn--secondary'}`}
                      style={{ padding: '5px 12px', fontSize: '0.85rem' }}
                    >
                      ✨ AI Generator
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuestionAuthoringMode('manual')}
                      className={`manage-btn ${questionAuthoringMode === 'manual' ? 'manage-btn--primary' : 'manage-btn--secondary'}`}
                      style={{ padding: '5px 12px', fontSize: '0.85rem' }}
                    >
                      ✍️ Manual Authoring
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuestionAuthoringMode('both')}
                      className={`manage-btn ${questionAuthoringMode === 'both' ? 'manage-btn--primary' : 'manage-btn--secondary'}`}
                      style={{ padding: '5px 12px', fontSize: '0.85rem' }}
                    >
                      Show Both
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (showQuestionsList) {
                        setShowQuestionsList(false);
                      } else {
                        handleRevealAndScrollToQuestions();
                      }
                    }}
                    className={`manage-btn ${showQuestionsList ? 'manage-btn--primary' : 'manage-btn--secondary'}`}
                    style={{ padding: '5px 12px', fontSize: '0.85rem' }}
                  >
                    {showQuestionsList ? `Hide Questions (${safeQuestionsList.length})` : `View Questions (${safeQuestionsList.length})`}
                  </button>
                </div>
              </div>

              {/* **AI AGENT QUESTION GENERATOR CARD** */}
              {(questionAuthoringMode === 'ai' || questionAuthoringMode === 'both') && (
                <div
                  ref={aiGeneratorCardRef}
                  className="manage-card"
                  style={{ background: 'linear-gradient(135deg, rgba(235, 245, 238, 0.85), rgba(245, 240, 230, 0.85))', border: '1px solid rgba(55, 85, 52, 0.3)', marginBottom: '20px' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <h3 style={{ margin: 0, color: '#375534' }}>✨ AI Agent Question Generator</h3>
                    <span style={{ fontSize: '0.8rem', color: '#375534', fontWeight: 600 }}>Gemini MCP Toolkit</span>
                  </div>
                  <p style={{ fontSize: '0.9rem', color: '#6b6252', marginBottom: '12px' }}>
                    Provide rules and prompt instructions to let Gemini automatically fetch exam details, review the syllabus, and generate questions directly into your selected Question Set.
                  </p>

                  <form onSubmit={handleAiGenerate}>
                    <div style={{ marginBottom: '12px' }}>
                      <label style={{ fontWeight: 600, display: 'block', marginBottom: '6px' }}>Generation Prompt & Rules</label>
                      <textarea
                        placeholder="e.g., 2 MCQ questions with 3 options and 1 descriptive question on computer networks."
                        value={aiPrompt}
                        onChange={e => setAiPrompt(e.target.value)}
                        rows={2}
                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(0,0,0,0.15)', background: 'rgba(255,255,255,0.8)' }}
                        required
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                      <span style={{ fontSize: '0.85rem', color: '#375534' }}>
                        Target: <strong>{targetExamLabel}</strong> | <strong>{targetSetLabel}</strong>
                      </span>
                      <button
                        type="submit"
                        className="manage-btn manage-btn--primary"
                        disabled={aiLoading || !selectedSetId}
                        style={{ padding: '8px 20px' }}
                      >
                        {aiLoading ? 'Generating with AI...' : '✨ Generate & Save Questions'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* **MANUAL QUESTION AUTHORING / EDITING FORM** */}
              {(questionAuthoringMode === 'manual' || questionAuthoringMode === 'both') && (
                <div id="manual-question-authoring-card" className="manage-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0 }}>
                      {editingQuestionId
                        ? `Edit Question #${editingQuestionNumber ?? editingQuestionId}`
                        : 'Manual Question Authoring'}
                    </h3>
                    {editingQuestionId && (
                      <button
                        type="button"
                        onClick={resetQuestionAuthoringForm}
                        className="manage-btn manage-btn--secondary"
                        style={{ padding: '4px 12px', fontSize: '0.85rem' }}
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  {!selectedSetId ? (
                    <p style={{ color: '#6b6252', fontStyle: 'italic' }}>Please create or select a question set above to start adding questions.</p>
                  ) : (
                    <form onSubmit={handleCreateQuestion} className="manage-form">
                      <div>
                        <label>Question Title</label>
                        <input type="text" placeholder="Question Title" value={questionTitle} onChange={e => setQuestionTitle(e.target.value)} required />
                      </div>
                      <div>
                        <label>Description (optional)</label>
                        <textarea placeholder="Description" value={questionDesc} onChange={e => setQuestionDesc(e.target.value)} />
                      </div>
                      <div className="manage-row">
                        <div className="manage-col">
                          <label>Marks</label>
                          <input type="number" placeholder="Marks" value={questionMarks} onChange={e => setQuestionMarks(Number(e.target.value))} required />
                        </div>
                        <div className="manage-col">
                          <label>Question Type</label>
                          <select value={questionType} onChange={e => setQuestionType(Number(e.target.value))}>
                            <option value={1}>MCQ</option>
                            <option value={2}>True / False</option>
                            <option value={3}>Descriptive</option>
                            <option value={4}>Short Answer</option>
                            <option value={5}>Code or File</option>
                          </select>
                        </div>
                      </div>

                      {/* **OPTIONS & PER-OPTION IMAGE UPLOAD ROWS (NEW QUESTIONS)** */}
                      {!editingQuestionId && (questionType === 1 || questionType === 2) && (
                        <div style={{ margin: '15px 0', padding: '16px', background: 'rgba(255,255,255,0.45)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.7)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <label style={{ fontWeight: 600 }}>Answer Options & Correct Answer Designation</label>
                            <button type="button" onClick={handleAddOptionRow} className="manage-btn manage-btn--secondary" style={{ padding: '4px 12px', fontSize: '0.85rem' }}>+ Add Option</button>
                          </div>
                          {questionOptions.map((opt, idx) => (
                            <div key={idx} className="esq-option-row">
                              <input
                                type="text"
                                placeholder={`Option ${idx + 1} text`}
                                value={opt.title}
                                onChange={e => handleOptionChange(idx, 'title', e.target.value)}
                                className="esq-option-text-input"
                              />
                              <label className="esq-option-file-label" title="Attach Option Image (optional)">
                                <span>{opt.imageFile ? `🖼️ ${opt.imageFile.name}` : '📷 Image'}</span>
                                <input
                                  type="file"
                                  accept=".jpg,.jpeg,.png,.webp,image/*"
                                  onChange={e => handleOptionChange(idx, 'imageFile', e.target.files ? e.target.files[0] : null)}
                                />
                              </label>
                              <label className="esq-option-correct-label">
                                <input
                                  type="checkbox"
                                  checked={opt.isCorrect}
                                  onChange={e => handleOptionChange(idx, 'isCorrect', e.target.checked)}
                                /> Correct
                              </label>
                              {questionOptions.length > 2 && (
                                <button type="button" onClick={() => handleRemoveOptionRow(idx)} className="manage-btn manage-btn--danger esq-option-remove-btn">&times;</button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* **MAIN QUESTION IMAGE UPLOAD INPUT** */}
                      <div>
                        <label>{editingQuestionId ? 'Replace Image (optional)' : 'Attach Image (optional)'}</label>
                        <input type="file" accept=".jpg,.jpeg,.png,.webp,image/*" onChange={e => setQuestionImage(e.target.files ? e.target.files[0] : null)} />
                      </div>

                      <button type="submit" className="manage-btn manage-btn--primary" style={{ marginTop: '15px' }}>
                        {editingQuestionId ? 'Update Question' : 'Save Question'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* **CREATED QUESTIONS & OPTION IMAGES PREVIEW LIST (SHOWN ON VIEW QUESTIONS)** */}
              {showQuestionsList && (
                <div ref={questionsListCardRef} className="manage-card" style={{ marginTop: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0 }}>Questions in Selected Set ({safeQuestionsList.length})</h3>
                    <button
                      type="button"
                      onClick={() => setShowQuestionsList(false)}
                      className="manage-btn manage-btn--secondary"
                      style={{ padding: '4px 12px', fontSize: '0.85rem' }}
                    >
                      Hide Questions
                    </button>
                  </div>
                  <ul className="manage-list">
                    {safeQuestionsList.length > 0 ? (
                      safeQuestionsList.map((q: any, idx: number) => {
                        if (!q) return null;

                        const target = q.question || q.questionDetails || q;
                        const questionId = target.id ?? target.Id ?? q.id ?? q.Id;
                        const isLocked = Boolean(questionId) && lockedQuestionIds.includes(Number(questionId));

                        const displayTitle = target.title || target.Title || target.questionText || target.QuestionText || target.name || target.Name || target.question || target.Question || target.text || target.Text || `Question ${idx + 1}`;
                        const displayMarks = target.marks ?? target.Marks ?? target.mark ?? target.Mark ?? target.score ?? target.Score ?? target.points ?? target.Points ?? target.maxMarks ?? target.MaxMarks ?? q.marks ?? q.Marks ?? 5;
                        const displayDesc = target.description || target.Description || target.details || target.Details || q.description || q.Description || '';

                        const rawImageUrl: string = target.imageUrl || target.ImageUrl || target.imagePath || target.ImagePath || q.imageUrl || q.imagePath || '';
                        const fullImageUrl = rawImageUrl
                          ? (rawImageUrl.startsWith('http') ? rawImageUrl : `${backendOrigin}${rawImageUrl.startsWith('/') ? '' : '/'}${rawImageUrl}`)
                          : '';

                        let rawOptions = target.options || target.Options || q.options || q.Options || [];
                        if (typeof rawOptions === 'string') {
                          try { rawOptions = JSON.parse(rawOptions); } catch { rawOptions = []; }
                        }
                        const options = Array.isArray(rawOptions) ? rawOptions : [];

                        return (
                          <li key={questionId || idx} className="manage-item" style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.6)', marginBottom: '12px', borderRadius: '10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '6px' }}>
                              <strong style={{ fontSize: '1rem', color: '#2b2a28' }}>Q{idx + 1}: {displayTitle}</strong>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#375534', background: 'rgba(55,85,52,0.1)', padding: '2px 8px', borderRadius: '6px' }}>{displayMarks} Marks</span>
                                {Boolean(questionId) && (
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditQuestion(q, idx)}
                                    aria-label="Edit Question"
                                    title="Edit Question"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      background: '#375534',
                                      color: '#fff',
                                      border: 'none',
                                      padding: '5px 8px',
                                      borderRadius: '6px',
                                      cursor: 'pointer',
                                      fontSize: '0.8rem',
                                    }}
                                  >
                                    <svg
                                      xmlns="http://www.w3.org/2000/svg"
                                      width="14"
                                      height="14"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <path d="M12 20h9" />
                                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                                    </svg>
                                  </button>
                                )}
                                {Boolean(questionId) && !isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteQuestion(Number(questionId))}
                                    aria-label="Delete Question"
                                    title="Delete Question"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      background: '#dc3545',
                                      color: '#fff',
                                      border: 'none',
                                      padding: '5px 8px',
                                      borderRadius: '6px',
                                      cursor: 'pointer',
                                      fontSize: '0.8rem',
                                    }}
                                  >
                                    <svg
                                      xmlns="http://www.w3.org/2000/svg"
                                      width="14"
                                      height="14"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <polyline points="3 6 5 6 21 6" />
                                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                      <path d="M10 11v6" />
                                      <path d="M14 11v6" />
                                      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                                    </svg>
                                  </button>
                                )}
                              </div>
                            </div>
                            {displayDesc && (
                              <p style={{ fontSize: '0.9rem', color: '#6b6252', margin: '4px 0 8px 0' }}>{displayDesc}</p>
                            )}

                            {fullImageUrl && (
                              <div style={{ margin: '10px 0' }}>
                                <img
                                  src={fullImageUrl}
                                  alt="Question Attachment"
                                  className="esq-preview-question-img"
                                />
                              </div>
                            )}

                            {options.length > 0 && (
                              <div style={{ marginTop: '8px', paddingLeft: '12px', borderLeft: '2px solid rgba(55,85,52,0.3)' }}>
                                <div style={{ fontSize: '0.80rem', fontWeight: 600, color: '#375534', marginBottom: '4px' }}>Options:</div>
                                <ul style={{ margin: 0, paddingLeft: '16px', display: 'grid', gap: '4px' }}>
                                  {options.map((opt: any, optIdx: number) => {
                                    if (!opt) return null;
                                    const optTitle = typeof opt === 'string' ? opt : (opt.title || opt.Title || opt.text || opt.Text || opt.name || opt.Name || '');
                                    const isCorrect = typeof opt === 'object' ? (opt.isCorrect ?? opt.IsCorrect ?? false) : false;
                                    const rawOptImg: string = typeof opt === 'object' ? (opt.imageUrl || opt.ImageUrl || opt.imagePath || opt.ImagePath || '') : '';
                                    const fullOptImg = rawOptImg
                                      ? (rawOptImg.startsWith('http') ? rawOptImg : `${backendOrigin}${rawOptImg.startsWith('/') ? '' : '/'}${rawOptImg}`)
                                      : '';

                                    return (
                                      <li key={opt.id || opt.Id || optIdx} className={`esq-preview-option-item ${isCorrect ? 'is-correct' : ''}`}>
                                        <span>{String.fromCharCode(65 + optIdx)}. {optTitle} {isCorrect && '✓ (Correct)'}</span>
                                        {fullOptImg && (
                                          <img
                                            src={fullOptImg}
                                            alt={`Option ${String.fromCharCode(65 + optIdx)}`}
                                            className="esq-preview-option-img"
                                          />
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                          </li>
                        );
                      })
                    ) : (
                      <p style={{ fontStyle: 'italic', color: '#6b6252' }}>No questions added to this set yet.</p>
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ESQ_Manage;
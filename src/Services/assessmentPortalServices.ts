import api from "../interceptor";
import type {
  AssignStudentsDto,
  RespondInvitationDto,
  MyExamDto,
  ExamPaperResponse,
  SaveAnswerDto,
  SavedAnswerResponseDto,
  UserDto,
  UserFilter,
} from "../Models/assessmentPortalModel";

export const assessmentPortalServices = {
  // User Filtering & Search (utilizing UserFilter & UserDto)
  getUsers: async (filter: UserFilter): Promise<UserDto[]> => {
    const response = await api.post<{ users: UserDto[]; totalCount: number }>("/Users/search", filter);
    return response.data.users ?? [];
  },

  // Participant Endpoints
  assignStudents: async (dto: AssignStudentsDto): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>("/Participants/assign", dto);
    return response.data;
  },

  getMyExams: async (): Promise<MyExamDto[]> => {
    const response = await api.get<MyExamDto[]>("/Participants/my-exams");
    return response.data;
  },

  respondInvitation: async (dto: RespondInvitationDto): Promise<{ message: string; status: number; statusName: string }> => {
    const response = await api.post<{ message: string; status: number; statusName: string }>("/Participants/respond", dto);
    return response.data;
  },

  startExam: async (participantId: number): Promise<{ message: string; setId: number; participantId: number }> => {
    const response = await api.post<{ message: string; setId: number; participantId: number }>(`/Participants/start/${participantId}`);
    return response.data;
  },

  getExamPaper: async (participantId: number): Promise<ExamPaperResponse> => {
    const response = await api.get<ExamPaperResponse>(`/Participants/exam-paper/${participantId}`);
    return response.data;
  },

  // Answer Endpoints
  saveAnswer: async (dto: SaveAnswerDto): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>("/Answers/save", dto);
    return response.data;
  },

  getMyAnswers: async (participantId: number): Promise<SavedAnswerResponseDto[]> => {
    const response = await api.get<SavedAnswerResponseDto[]>(`/Answers/my-answers/${participantId}`);
    return response.data;
  },

  submitExam: async (participantId: number): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>(`/Answers/submit/${participantId}`);
    return response.data;
  },

  uploadOfflineScript: async (
    participantId: number,
    file: File
  ): Promise<{ message: string; pdfAnswerSheetURL: string; status: string }> => {
    const formData = new FormData();
    formData.append("file", file);

    const response = await api.post<{ message: string; pdfAnswerSheetURL: string; status: string }>(
      `/Answers/upload-offline-script/${participantId}`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      }
    );
    return response.data;
  },

  getMyResult: async (participantId: number): Promise<any> => {
    const response = await api.get<any>(`/Participants/result/${participantId}`);
    return response.data;
  },

  // --- Grading & Evaluation Endpoints (Connected to GradingController) ---
  getPendingSubmissions: async (examId: number): Promise<any[]> => {
    const response = await api.get<any[]>(`/Grading/pending/exam/${examId}`);
    return response.data;
  },

  getSubmissionForGrading: async (participantId: number): Promise<any> => {
    const response = await api.get<any>(`/Grading/submission/${participantId}`);
    return response.data;
  },
  
  getBrowserLogs: async (participantId: number): Promise<any> => {
    const response = await api.get(`/Participants/${participantId}/browser-logs`);
    return response.data;
  },
  saveEvaluation: async (dto: { 
    participantId: number; 
    evaluations: { questionId: number; marks: number; reasonOfMarking: string }[] 
  }): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>("/Grading/save-evaluation", dto);
    return response.data;
  },

  finalizeResult: async (participantId: number): Promise<any> => {
    const response = await api.post<any>(`/Grading/finalize/${participantId}`);
    return response.data;
  },
};
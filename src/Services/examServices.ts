import api from "../interceptor";
import { Exam, CreateExamRequest, ExamDetailsResponse, ExamSearchParams } from "../Models/examModel";

const API_URL = "/Exams";

export const examServices = {
  // Get all exams for the current logged-in user
  getMyExams: async (): Promise<Exam[]> => {
    const response = await api.get<Exam[]>(API_URL);
    return response.data;
  },

  // Search current user's exams by query, status, and syllabus query
  searchExams: async (params?: ExamSearchParams): Promise<Exam[]> => {
    const response = await api.get<Exam[]>(`${API_URL}/search`, {
      params: {
        query: params?.query?.trim() || undefined,
        status: params?.status ?? undefined,
        syllabusQuery: params?.syllabusQuery?.trim() || undefined,
      },
    });
    return response.data;
  },

  // Get exam details by ID
  getExamById: async (id: number): Promise<ExamDetailsResponse> => {
    const response = await api.get<ExamDetailsResponse>(`${API_URL}/${id}`);
    return response.data;
  },

  // Create a new exam
  createExam: async (examData: CreateExamRequest): Promise<{ message: string; examId: number }> => {
    const response = await api.post<{ message: string; examId: number }>(API_URL, examData);
    return response.data;
  },

  // Update an existing exam
  updateExam: async (id: number, examData: CreateExamRequest): Promise<{ message: string }> => {
    const response = await api.put<{ message: string }>(`${API_URL}/${id}`, examData);
    return response.data;
  },

  // Archive an exam
  archiveExam: async (id: number): Promise<{ message: string }> => {
    const response = await api.patch<{ message: string }>(`${API_URL}/${id}/archive`);
    return response.data;
  },

  // Delete an exam
  deleteExam: async (id: number): Promise<{ message: string }> => {
    const response = await api.delete<{ message: string }>(`${API_URL}/${id}`);
    return response.data;
  },
};
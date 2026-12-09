import api from "../interceptor";
import { Syllabus, CreateSyllabusRequest, UpdateSyllabusRequest } from "../Models/syllabusModel";

const API_URL = "/Syllabus";

export const syllabusServices = {
  // Get syllabus topics by Exam ID
  getSyllabusByExamId: async (examId: number): Promise<Syllabus[]> => {
    const response = await api.get<Syllabus[]>(`${API_URL}/exam/${examId}`);
    return response.data;
  },

  // Add a new syllabus topic
  addSyllabus: async (model: CreateSyllabusRequest): Promise<{ message: string; syllabusId: number }> => {
    const response = await api.post<{ message: string; syllabusId: number }>(API_URL, model);
    return response.data;
  },

  // Edit an existing syllabus topic by ID
  updateSyllabus: async (id: number, model: UpdateSyllabusRequest): Promise<{ message: string }> => {
    const response = await api.put<{ message: string }>(`${API_URL}/${id}`, model);
    return response.data;
  },

  // Exclude a syllabus topic (Status = 2)
  excludeSyllabus: async (id: number): Promise<{ message: string }> => {
    const response = await api.patch<{ message: string }>(`${API_URL}/${id}/exclude`);
    return response.data;
  },

  // Restore / activate a syllabus topic (Status = 1)
  activateSyllabus: async (id: number): Promise<{ message: string }> => {
    const response = await api.patch<{ message: string }>(`${API_URL}/${id}/activate`);
    return response.data;
  },

  // Delete a syllabus topic by ID
  deleteSyllabus: async (id: number): Promise<{ message: string }> => {
    const response = await api.delete<{ message: string }>(`${API_URL}/${id}`);
    return response.data;
  },
};
import React, { useEffect, useState } from 'react';
import { examServices } from '../../Services/examServices';
import { questionServices } from '../../Services/questionServices';
import { syllabusServices } from '../../Services/syllabusServices';
import { assessmentPortalServices } from '../../Services/assessmentPortalServices';
import { useToast } from './GlassToast';
import type { Exam } from '../../Models/examModel';
import type { QuestionSet } from '../../Models/questionModel';
import type { Syllabus } from '../../Models/syllabusModel';
import type { AssignStudentsDto, UserDto, UserFilter } from '../../Models/assessmentPortalModel';
import '../../Styles/AssignStudents.css';

interface RowAssignmentConfig {
  setId: number | '';
  type: number; // 1: Online, 2: Offline
}

export const AssignStudents: React.FC = () => {
  const toast = useToast();

  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<number | ''>('');
  const [sets, setSets] = useState<QuestionSet[]>([]);
  const [syllabusList, setSyllabusList] = useState<Syllabus[]>([]);
  const [selectedSyllabusId, setSelectedSyllabusId] = useState<number | ''>('');

  const [usersList, setUsersList] = useState<UserDto[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [rowConfigs, setRowConfigs] = useState<{ [userId: number]: RowAssignmentConfig }>({});
  const [userFilter, setUserFilter] = useState<UserFilter>({ search: '', pageNumber: 1, pageSize: 10 });

  const defaultSetId: number | '' = sets.length > 0 ? sets[0].id : '';

  const fetchFacultyExams = async () => {
    try {
      const data = await examServices.getMyExams();
      setExams(data);
      if (data.length > 0) setSelectedExamId(data[0].id);
    } catch (err) {
      toast.error('Failed to load exams for assignment.');
    }
  };

  const fetchFilteredUsers = async () => {
    try {
      const data = await assessmentPortalServices.getUsers(userFilter);
      setUsersList(data);
    } catch (err) {
      setUsersList([]);
    }
  };

  useEffect(() => {
    fetchFacultyExams();
    fetchFilteredUsers();
  }, [userFilter]);

  // Fetch Question Sets and Syllabus when Selected Exam changes
  useEffect(() => {
    if (selectedExamId === '') return;

    const fetchExamData = async () => {
      try {
        const setsData = await questionServices.getSetsByExam(Number(selectedExamId));
        setSets(setsData);
        const firstSetId: number | '' = setsData.length > 0 ? setsData[0].id : '';
        setRowConfigs(prev => {
          const updated: { [userId: number]: RowAssignmentConfig } = {};
          Object.entries(prev).forEach(([idStr, cfg]) => {
            const validSet =
              cfg.setId !== '' && setsData.some(s => s.id === Number(cfg.setId))
                ? cfg.setId
                : firstSetId;
            updated[Number(idStr)] = {
              setId: validSet,
              type: cfg.type === 2 ? 2 : 1,
            };
          });
          return updated;
        });
      } catch (err) {
        toast.error('Failed to fetch question sets.');
      }

      try {
        const syllabusData = await syllabusServices.getSyllabusByExamId(Number(selectedExamId));
        setSyllabusList(syllabusData);
        if (syllabusData.length > 0) setSelectedSyllabusId(syllabusData[0].id);
        else setSelectedSyllabusId('');
      } catch (err) {
        setSyllabusList([]);
        setSelectedSyllabusId('');
      }
    };

    fetchExamData();
  }, [selectedExamId]);

  const getRowConfig = (userId: number): RowAssignmentConfig => {
    const existing = rowConfigs[userId];
    return {
      setId: existing?.setId ?? defaultSetId,
      type: existing?.type === 2 ? 2 : 1,
    };
  };

  const handleRowSetChange = (userId: number, setId: number | '') => {
    setRowConfigs(prev => ({
      ...prev,
      [userId]: {
        setId,
        type: prev[userId]?.type === 2 ? 2 : 1,
      },
    }));
  };

  const handleRowTypeToggle = (userId: number, nextType: number) => {
    setRowConfigs(prev => ({
      ...prev,
      [userId]: {
        setId: prev[userId]?.setId ?? defaultSetId,
        type: nextType === 2 ? 2 : 1,
      },
    }));
  };

  const toggleUserSelection = (userId: number) => {
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const allIds = usersList.map(u => u.id);
      setSelectedUserIds(allIds);
    } else {
      setSelectedUserIds([]);
    }
  };

  const handleAssignStudents = async (e: React.FormEvent) => {
    e.preventDefault();

    if (selectedUserIds.length === 0) {
      toast.warning('Please select at least one student from the table.');
      return;
    }

    const missingSetStudent = selectedUserIds.find(id => !getRowConfig(id).setId);
    if (missingSetStudent !== undefined) {
      toast.warning('Please select a question set for every selected student.');
      return;
    }

    const confirmed = await toast.confirm({
      title: 'Assign & Invite Students',
      message: `Assign and send exam invitations to ${selectedUserIds.length} selected student(s)?`,
      confirmText: 'Assign & Invite',
      variant: 'primary',
    });
    if (!confirmed) return;

    // Group selected students by (setId, type) so each distinct configuration is assigned cleanly
    const groupedMap = new Map<string, AssignStudentsDto>();
    selectedUserIds.forEach(userId => {
      const cfg = getRowConfig(userId);
      const setIdNum = Number(cfg.setId);
      const typeNum = cfg.type === 2 ? 2 : 1;
      const key = `${setIdNum}__${typeNum}`;
      const existingGroup = groupedMap.get(key);
      if (existingGroup) {
        existingGroup.userIds.push(userId);
      } else {
        groupedMap.set(key, {
          setId: setIdNum,
          type: typeNum,
          userIds: [userId],
        });
      }
    });

    try {
      let lastMessage = '';
      for (const dto of groupedMap.values()) {
        const res = await assessmentPortalServices.assignStudents(dto);
        if (res?.message) {
          lastMessage = res.message;
        }
      }

      const successMsg =
        groupedMap.size === 1 && lastMessage
          ? lastMessage
          : 'Students assigned and invited successfully.';
      toast.success(successMsg);
      setSelectedUserIds([]);
    } catch (err: any) {
      const rawErr = err?.response?.data?.message || err?.response?.data || err?.message || 'Failed to assign students.';
      const errMsg = typeof rawErr === 'string' ? rawErr : JSON.stringify(rawErr);
      toast.error(errMsg);
    }
  };

  const currentExamName = exams.find(e => e.id === Number(selectedExamId))?.name || 'Selected Exam';
  const currentSyllabusName = syllabusList.find(s => s.id === Number(selectedSyllabusId))?.topicName || 'Selected Syllabus';

  const currentPage = Math.max(1, Number(userFilter.pageNumber || 1));
  const pageSize = Math.max(1, Number(userFilter.pageSize || 10));
  const hasNextPage = usersList.length >= pageSize;
  const pageStartItem = usersList.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const pageEndItem = usersList.length === 0 ? 0 : (currentPage - 1) * pageSize + usersList.length;

  const handlePageChange = (nextPage: number) => {
    setUserFilter(prev => ({
      ...prev,
      pageNumber: Math.max(1, nextPage),
    }));
  };

  return (
    <div className="ap-page">
      <h2>Assign Participants</h2>

      <form onSubmit={handleAssignStudents}>
        {/* SECTION 1: Exam Configuration */}
        <div className="ap-card ap-config-section">
          <h3>Exam Configuration</h3>
          <div className="ap-config-grid">
            <div className="ap-config-field">
              <label>Exam Name:</label>
              <select value={selectedExamId} onChange={e => setSelectedExamId(Number(e.target.value))}>
                {exams.map(ex => (
                  <option key={ex.id} value={ex.id}>{ex.name}</option>
                ))}
              </select>
            </div>

            <div className="ap-config-field">
              <label>Syllabus:</label>
              <select value={selectedSyllabusId} onChange={e => setSelectedSyllabusId(Number(e.target.value))}>
                {syllabusList.map(s => (
                  <option key={s.id} value={s.id}>{s.topicName}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* SECTION 2: Select Students Table */}
        <div className="ap-card ap-table-section">
          <div className="ap-table-header-row">
            <h3>Select Participants</h3>
            <div className="ap-search-wrapper">
              <input
                type="text"
                value={userFilter.search || ''}
                onChange={e => setUserFilter({ ...userFilter, search: e.target.value, pageNumber: 1 })}
                placeholder="Search by name or username..."
                className="ap-search-input"
              />
            </div>
          </div>

          <div className="ap-table-container">
            <table className="ap-student-table">
              <thead>
                <tr>
                  <th style={{ width: '40px' }}>
                    <input
                      type="checkbox"
                      onChange={handleSelectAll}
                      checked={usersList.length > 0 && selectedUserIds.length === usersList.length}
                    />
                  </th>
                  <th>Participant</th>
                  <th>Exam Name</th>
                  <th>Question Set</th>
                  <th>Syllabus</th>
                  <th>Exam Type</th>
                </tr>
              </thead>
              <tbody>
                {usersList.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: '#6b6252', fontStyle: 'italic' }}>
                      No students found.
                    </td>
                  </tr>
                ) : (
                  usersList.map(user => {
                    const isChecked = selectedUserIds.includes(user.id);
                    const cfg = getRowConfig(user.id);
                    const isOffline = cfg.type === 2;

                    return (
                      <tr
                        key={user.id}
                        className={isChecked ? 'selected-row' : ''}
                        onClick={() => toggleUserSelection(user.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleUserSelection(user.id)}
                          />
                        </td>
                        <td>
                          <div className="ap-student-info">
                            <strong>{user.firstName} {user.lastName}</strong>
                            <small>@{user.userName} (ID: {user.id})</small>
                          </div>
                        </td>
                        <td>{currentExamName}</td>
                        <td onClick={e => e.stopPropagation()}>
                          <select
                            aria-label={`Question set for ${user.firstName} ${user.lastName}`}
                            className="ap-row-select"
                            value={cfg.setId}
                            onChange={e =>
                              handleRowSetChange(user.id, e.target.value ? Number(e.target.value) : '')
                            }
                          >
                            {sets.length === 0 ? (
                              <option value="">No sets available</option>
                            ) : (
                              sets.map(s => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))
                            )}
                          </select>
                        </td>
                        <td>{currentSyllabusName}</td>
                        <td onClick={e => e.stopPropagation()}>
                          <div
                            className="ap-type-pill-switch"
                            role="group"
                            aria-label={`Exam type for ${user.firstName} ${user.lastName}`}
                          >
                            <button
                              type="button"
                              className={`ap-pill-option ${!isOffline ? 'is-active is-online' : ''}`}
                              onClick={() => handleRowTypeToggle(user.id, 1)}
                            >
                              Online
                            </button>
                            <button
                              type="button"
                              className={`ap-pill-option ${isOffline ? 'is-active is-offline' : ''}`}
                              onClick={() => handleRowTypeToggle(user.id, 2)}
                            >
                              Offline
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div
            className="ap-table-footer"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <span>Selected Students Count: <strong>{selectedUserIds.length}</strong></span>

            {(usersList.length > 0 || currentPage > 1) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '0.84rem',
                  color: '#4a453b',
                }}
              >
                {usersList.length > 0 && (
                  <span>
                    Showing <strong>{pageStartItem}</strong>–<strong>{pageEndItem}</strong> on page
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '8px',
                    border: '1px solid rgba(55, 85, 52, 0.25)',
                    background: currentPage <= 1 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                    color: currentPage <= 1 ? '#8c8578' : '#1f241d',
                    fontWeight: 600,
                    cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                  }}
                >
                  &larr; Prev
                </button>

                <span style={{ fontWeight: 600, color: '#375534', padding: '0 4px' }}>
                  Page {currentPage}
                </span>

                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={!hasNextPage}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '8px',
                    border: '1px solid rgba(55, 85, 52, 0.25)',
                    background: !hasNextPage ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.72)',
                    color: !hasNextPage ? '#8c8578' : '#1f241d',
                    fontWeight: 600,
                    cursor: !hasNextPage ? 'not-allowed' : 'pointer',
                  }}
                >
                  Next &rarr;
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Action Button */}
        <button type="submit" className="ap-btn ap-btn--success ap-assign-btn">
          Assign & Invite Selected Students
        </button>
      </form>
    </div>
  );
};

export default AssignStudents;
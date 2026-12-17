import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, CalendarRange, UserCheck } from 'lucide-react';
import { classSessionApi } from '../../api/timetableAndAttendanceApi';
import { teachingAssignmentApi, facultyApi } from '../../api/peopleApi';
import { sectionApi } from '../../api/curriculumApi';
import { academicSessionApi, collegeApi } from '../../api/institutionalApi';
import { PageHeader } from '../../components/common/PageHeader';
import { TimetableGrid } from '../../components/timetable/TimetableGrid';
import { ScheduleClassModal } from '../../components/timetable/ScheduleClassModal';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';

export function TimetablePage() {
  const { user, isFaculty, isCoordinator, isStudent, isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const sectionIdParam = searchParams.get('sectionId');

  // Coordinator view mode: 'my' (my allocated teaching sessions) vs 'coordinated' (build/view coordinated class timetable)
  const [facultyViewMode, setFacultyViewMode] = useState(
    isCoordinator && sectionIdParam ? 'coordinated' : 'my'
  );

  const [colleges, setColleges] = useState([]);
  const [selectedCollegeId, setSelectedCollegeId] = useState(user?.collegeId ? String(user.collegeId) : '');
  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(
    user?.currentAcademicSessionId ? String(user.currentAcademicSessionId) : ''
  );

  const [sections, setSections] = useState([]);
  const [coordinatedSections, setCoordinatedSections] = useState([]);
  const [selectedSectionId, setSelectedSectionId] = useState(sectionIdParam || '');

  const [facultyList, setFacultyList] = useState([]);
  const [selectedFacultyId, setSelectedFacultyId] = useState('');

  const [classes, setClasses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(false);

  const [isScheduleOpen, setIsScheduleOpen] = useState(false);

  // Date filters (default: today to +7 days)
  const today = new Date().toISOString().split('T')[0];
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState('');

  // Initialize context based on role
  useEffect(() => {
    const init = async () => {
      if (isAdmin) {
        try {
          const cData = await collegeApi.getAll();
          setColleges(cData || []);
          if (user?.collegeId) {
            setSelectedCollegeId(String(user.collegeId));
          } else if (cData && cData.length > 0) {
            setSelectedCollegeId(String(cData[0].id));
          }
        } catch (e) {}
      } else if (isFaculty) {
        if (user?.collegeId) setSelectedCollegeId(String(user.collegeId));
        if (user?.facultyId) setSelectedFacultyId(String(user.facultyId));
        try {
          const coordSecs = await sectionApi.getMyCoordinated();
          setCoordinatedSections(coordSecs || []);
          if (coordSecs && coordSecs.length > 0) {
            const match = sectionIdParam && coordSecs.find((s) => String(s.id) === String(sectionIdParam));
            setSelectedSectionId(String(match ? match.id : coordSecs[0].id));
          }
        } catch (e) {}
      } else if (isStudent) {
        if (user?.enrolledSectionIds?.length > 0) {
          setSelectedSectionId(String(user.enrolledSectionIds[0]));
        }
      }
    };
    init();
  }, [isAdmin, isFaculty, isStudent, user, sectionIdParam]);

  // Admin: load sessions and faculty when college changes
  useEffect(() => {
    if (!isAdmin || !selectedCollegeId) return;
    const loadCollegeData = async () => {
      try {
        const [sessData, facData] = await Promise.all([
          academicSessionApi.getByCollege(selectedCollegeId),
          facultyApi.getByCollege(selectedCollegeId),
        ]);
        setSessions(sessData || []);
        setFacultyList(facData || []);

        if (sessData && sessData.length > 0) {
          const curr = sessData.find((s) => s.current) || sessData[0];
          setSelectedSessionId(String(curr.id));
        }
      } catch (e) {}
    };
    loadCollegeData();
  }, [isAdmin, selectedCollegeId]);

  // Admin: load sections for selected academic session
  useEffect(() => {
    if (!isAdmin || !selectedSessionId) return;
    const loadSections = async () => {
      try {
        const secData = await sectionApi.getBySession(selectedSessionId);
        setSections(secData || []);
        if (secData && secData.length > 0) {
          if (sectionIdParam && secData.some((s) => String(s.id) === String(sectionIdParam))) {
            setSelectedSectionId(String(sectionIdParam));
            setSelectedFacultyId('');
          } else if (!selectedSectionId && !selectedFacultyId) {
            setSelectedSectionId(String(secData[0].id));
          }
        }
      } catch (e) {}
    };
    loadSections();
  }, [isAdmin, selectedSessionId, sectionIdParam]);

  // Load teaching assignments for one-time manual scheduling
  useEffect(() => {
    const loadAssignments = async () => {
      try {
        if (isFaculty && user?.facultyId) {
          const a = await teachingAssignmentApi.getByFaculty(Number(user.facultyId));
          setAssignments(a || []);
        } else if (isAdmin && selectedSectionId) {
          const a = await teachingAssignmentApi.getBySection(Number(selectedSectionId));
          setAssignments(a || []);
        } else if (isAdmin && selectedFacultyId) {
          const a = await teachingAssignmentApi.getByFaculty(Number(selectedFacultyId));
          setAssignments(a || []);
        }
      } catch (e) {}
    };
    loadAssignments();
  }, [isFaculty, isAdmin, user, selectedSectionId, selectedFacultyId]);

  const fetchTimetable = useCallback(async () => {
    setLoading(true);
    try {
      let data = [];
      if (isStudent) {
        if (selectedSectionId) {
          data = await classSessionApi.getSectionTimetable(
            Number(selectedSectionId),
            fromDate || null,
            toDate || null
          );
        }
      } else if (isFaculty) {
        if (facultyViewMode === 'coordinated' && selectedSectionId) {
          data = await classSessionApi.getSectionTimetable(
            Number(selectedSectionId),
            fromDate || null,
            toDate || null
          );
        } else {
          data = await classSessionApi.getMyFacultyTimetable(fromDate || null, toDate || null);
        }
      } else if (isAdmin) {
        if (selectedSectionId) {
          data = await classSessionApi.getSectionTimetable(
            Number(selectedSectionId),
            fromDate || null,
            toDate || null
          );
        } else if (selectedFacultyId) {
          data = await classSessionApi.getFacultyTimetable(
            Number(selectedFacultyId),
            fromDate || null,
            toDate || null
          );
        }
      }
      setClasses(data || []);
    } catch (err) {
      console.warn('Timetable fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [isStudent, isFaculty, isAdmin, facultyViewMode, selectedSectionId, selectedFacultyId, fromDate, toDate]);

  useEffect(() => {
    fetchTimetable();
  }, [fetchTimetable]);

  const activeSectionsList = isAdmin ? sections : coordinatedSections;
  const activeTargetSection = activeSectionsList.find((s) => String(s.id) === String(selectedSectionId)) || null;
  const canBuildTimetable =
    (isAdmin && sections.length > 0) ||
    (isFaculty && facultyViewMode === 'coordinated' && coordinatedSections.length > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          isFaculty && facultyViewMode === 'coordinated'
            ? 'Class Timetable Builder'
            : isStudent
              ? 'My Class Timetable'
              : 'Timetable & Class Schedule'
        }
        subtitle={
          isFaculty && facultyViewMode === 'coordinated'
            ? 'Build the weekly class timetable — sessions are automatically allocated to each respective faculty.'
            : isFaculty
              ? 'Your allocated lecture sessions. Start attendance directly or schedule a one-time extra session.'
              : 'Manage section timetables, faculty allocations, and lecture sessions.'
        }
        actions={
          (isAdmin || isFaculty) && (
            <button
              onClick={() => setIsScheduleOpen(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {canBuildTimetable ? 'Add Timetable Slot' : 'One-Time Extra Session'}
            </button>
          )
        }
      />

      {/* Coordinator Mode Switcher (Clean, minimal toggle) */}
      {isFaculty && coordinatedSections.length > 0 && (
        <div className="inline-flex bg-white dark:bg-slate-900 p-1 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-xs font-bold">
          <button
            onClick={() => setFacultyViewMode('my')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
              facultyViewMode === 'my'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            My Teaching Schedule
          </button>
          <button
            onClick={() => setFacultyViewMode('coordinated')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
              facultyViewMode === 'coordinated'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            Coordinated Class Timetable ({coordinatedSections.length})
          </button>
        </div>
      )}

      {/* Filter Controls */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center gap-3">
        {isAdmin && sections.length > 0 && (
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">By Section</label>
            <select
              value={selectedSectionId}
              onChange={(e) => {
                setSelectedSectionId(e.target.value);
                if (e.target.value) setSelectedFacultyId('');
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="">All / Filter by Faculty</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  Section {sec.name} ({sec.programCode || sec.programName} · Sem {sec.semester})
                </option>
              ))}
            </select>
          </div>
        )}

        {isAdmin && facultyList.length > 0 && (
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">By Faculty</label>
            <select
              value={selectedFacultyId}
              onChange={(e) => {
                setSelectedFacultyId(e.target.value);
                if (e.target.value) setSelectedSectionId('');
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="">Select Faculty...</option>
              {facultyList.map((f) => (
                <option key={f.id} value={f.id}>
                  Prof. {f.firstName} {f.lastName || ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {isFaculty && facultyViewMode === 'coordinated' && coordinatedSections.length > 0 && (
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Coordinated Section
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              {coordinatedSections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  Section {sec.name} ({sec.programCode || sec.programName} · Sem {sec.semester})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">To Date (Optional)</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {loading ? (
        <LoadingSpinner text="Loading timetable schedule..." />
      ) : (
        <TimetableGrid classes={classes} onStatusChange={fetchTimetable} />
      )}

      {/* SCHEDULE CLASS MODAL */}
      <ScheduleClassModal
        isOpen={isScheduleOpen}
        onClose={() => setIsScheduleOpen(false)}
        assignments={assignments}
        isAdmin={isAdmin}
        canBuildTimetable={canBuildTimetable}
        availableSections={activeSectionsList}
        targetSection={activeTargetSection}
        collegeId={selectedCollegeId || user?.collegeId}
        defaultMode={canBuildTimetable ? 'timetable' : 'single'}
        onSuccess={fetchTimetable}
      />
    </div>
  );
}

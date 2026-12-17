import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { classSessionApi } from '../../api/timetableAndAttendanceApi';
import { subjectApi } from '../../api/curriculumApi';
import { facultyApi } from '../../api/peopleApi';
import { getErrorMessage } from '../../api/axiosClient';
import toast from 'react-hot-toast';

const WEEK_DAYS = [
  { key: 'MONDAY', label: 'Mon' },
  { key: 'TUESDAY', label: 'Tue' },
  { key: 'WEDNESDAY', label: 'Wed' },
  { key: 'THURSDAY', label: 'Thu' },
  { key: 'FRIDAY', label: 'Fri' },
  { key: 'SATURDAY', label: 'Sat' },
];

export function ScheduleClassModal({
  isOpen,
  onClose,
  assignments = [],
  isAdmin = false,
  canBuildTimetable = false,
  availableSections = [],
  targetSection = null,
  collegeId = null,
  defaultMode = 'single',
  onSuccess,
}) {
  const [mode, setMode] = useState(canBuildTimetable && defaultMode === 'timetable' ? 'timetable' : 'single');
  const [loading, setLoading] = useState(false);

  // Admin / Coordinator section picker inside modal
  const [selectedSemester, setSelectedSemester] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');

  // Single one-time session fields
  const [teachingAssignmentId, setTeachingAssignmentId] = useState('');
  const [classDate, setClassDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [room, setRoom] = useState('');

  // Coordinator / Admin Timetable Builder fields
  const [subjects, setSubjects] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState(['MONDAY']);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Unique sorted semesters for Admin dropdown
  const availableSemesters = useMemo(() => {
    const semSet = new Set(availableSections.map((s) => s.semester).filter((v) => v != null));
    return Array.from(semSet).sort((a, b) => a - b);
  }, [availableSections]);

  // Sections filtered by selected semester (for Admin)
  const filteredSections = useMemo(() => {
    if (!isAdmin || !selectedSemester) return availableSections;
    return availableSections.filter((s) => String(s.semester) === String(selectedSemester));
  }, [isAdmin, selectedSemester, availableSections]);

  // Currently resolved section object
  const activeSection = useMemo(() => {
    return (
      availableSections.find((s) => String(s.id) === String(selectedSectionId)) ||
      targetSection ||
      filteredSections[0] ||
      null
    );
  }, [availableSections, selectedSectionId, targetSection, filteredSections]);

  // Reset modal defaults when opened
  useEffect(() => {
    if (!isOpen) return;
    setMode(canBuildTimetable && defaultMode === 'timetable' ? 'timetable' : 'single');
    const initialSec = targetSection || availableSections[0] || null;
    if (initialSec) {
      setSelectedSemester(initialSec.semester != null ? String(initialSec.semester) : '');
      setSelectedSectionId(String(initialSec.id));
    } else {
      setSelectedSemester('');
      setSelectedSectionId('');
    }
    setSubjectId('');
  }, [isOpen, canBuildTimetable, defaultMode, targetSection, availableSections]);

  // When Admin changes semester, auto-select first matching section in that semester
  const handleSemesterChange = (semValue) => {
    setSelectedSemester(semValue);
    setSubjectId('');
    const matching = semValue
      ? availableSections.filter((s) => String(s.semester) === String(semValue))
      : availableSections;
    setSelectedSectionId(matching.length > 0 ? String(matching[0].id) : '');
  };

  // Load subjects & faculty whenever activeSection changes
  useEffect(() => {
    if (!isOpen || !canBuildTimetable || !activeSection) return;
    const loadResources = async () => {
      try {
        const [subs, facs] = await Promise.all([
          activeSection.departmentProgramId
            ? subjectApi
                .getByDepartmentProgram(activeSection.departmentProgramId, activeSection.semester)
                .catch(() => [])
            : Promise.resolve([]),
          collegeId ? facultyApi.getByCollege(collegeId).catch(() => []) : Promise.resolve([]),
        ]);
        if ((!subs || subs.length === 0) && activeSection.departmentProgramId) {
          const allSubs = await subjectApi
            .getByDepartmentProgram(activeSection.departmentProgramId)
            .catch(() => []);
          setSubjects(allSubs || []);
        } else {
          setSubjects(subs || []);
        }
        setFacultyList(facs || []);
      } catch (e) {}
    };
    loadResources();
  }, [isOpen, canBuildTimetable, activeSection, collegeId]);

  const toggleDay = (dayKey) => {
    setDaysOfWeek((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === 'timetable' && canBuildTimetable) {
        if (!activeSection) {
          toast.error('Please select a semester and section');
          setLoading(false);
          return;
        }
        if (!subjectId || !facultyId) {
          toast.error('Please select both subject and faculty');
          setLoading(false);
          return;
        }
        if (daysOfWeek.length === 0) {
          toast.error('Select at least one day of the week');
          setLoading(false);
          return;
        }

        const created = await classSessionApi.scheduleSectionSlot(activeSection.id, {
          subjectId: Number(subjectId),
          facultyId: Number(facultyId),
          daysOfWeek,
          startDate: startDate || null,
          endDate: endDate || null,
          startTime: `${startTime}:00`,
          endTime: `${endTime}:00`,
          room: room || null,
        });
        toast.success(
          `Timetable slot added for Section ${activeSection.name} (Sem ${activeSection.semester})! ${created.length} sessions allocated to faculty.`
        );
      } else {
        if (!teachingAssignmentId) {
          toast.error('Please select a subject & section assignment');
          setLoading(false);
          return;
        }
        await classSessionApi.schedule({
          teachingAssignmentId: Number(teachingAssignmentId),
          classDate,
          startTime: `${startTime}:00`,
          endTime: `${endTime}:00`,
          room: room || null,
        });
        toast.success('One-time extra session scheduled successfully!');
      }

      onSuccess();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        mode === 'timetable' && canBuildTimetable
          ? isAdmin
            ? 'Add Class Timetable Slot'
            : `Add Timetable Slot — Section ${activeSection?.name || ''}`
          : 'Schedule One-Time Session'
      }
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Mode Switcher — Only visible to Admins & Class Coordinators */}
        {canBuildTimetable ? (
          <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('timetable')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                mode === 'timetable'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Class Timetable (Auto-Allocate)
            </button>
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                mode === 'single'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              One-Time Extra Session
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 px-3 py-2 rounded-xl">
            Faculty can create <strong>one-time manual sessions</strong> (e.g. extra/makeup lectures) for their own assigned subjects. Recurring timetables are managed by the Class Coordinator.
          </p>
        )}

        {mode === 'timetable' && canBuildTimetable ? (
          <>
            {/* Admin: Ask Semester + Section directly inside the form */}
            {isAdmin ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Semester *
                  </label>
                  <select
                    required
                    value={selectedSemester}
                    onChange={(e) => handleSemesterChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">All Semesters</option>
                    {availableSemesters.map((sem) => (
                      <option key={sem} value={sem}>
                        Semester {sem}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Section / Class *
                  </label>
                  <select
                    required
                    value={selectedSectionId}
                    onChange={(e) => {
                      setSelectedSectionId(e.target.value);
                      setSubjectId('');
                    }}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">Select Section...</option>
                    {filteredSections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        Section {sec.name} ({sec.programCode || sec.programName} · Sem {sec.semester})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : availableSections.length > 1 ? (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Your Coordinated Class *
                </label>
                <select
                  required
                  value={selectedSectionId}
                  onChange={(e) => {
                    setSelectedSectionId(e.target.value);
                    setSubjectId('');
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  {availableSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      Section {sec.name} ({sec.programCode || sec.programName} · Sem {sec.semester})
                    </option>
                  ))}
                </select>
              </div>
            ) : activeSection ? (
              <div className="px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                Class: Section {activeSection.name} · {activeSection.programName || activeSection.programCode} · Sem {activeSection.semester}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Subject *
                </label>
                <select
                  required
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">Select Subject...</option>
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name} ({sub.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Assign Faculty *
                </label>
                <select
                  required
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">Select Faculty...</option>
                  {facultyList.map((f) => (
                    <option key={f.id} value={f.id}>
                      Prof. {f.firstName} {f.lastName || ''} ({f.departmentName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                Repeat On Days *
              </label>
              <div className="grid grid-cols-6 gap-1.5">
                {WEEK_DAYS.map((day) => {
                  const active = daysOfWeek.includes(day.key);
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => toggleDay(day.key)}
                      className={`py-2 rounded-xl text-xs font-bold border transition ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  From Date (Optional)
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  To Date (Optional)
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 -mt-2">
              Leave dates blank to automatically schedule across the entire active Academic Session.
            </p>
          </>
        ) : (
          <>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Subject & Section Assignment *
              </label>
              <select
                required
                value={teachingAssignmentId}
                onChange={(e) => setTeachingAssignmentId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Select an allocation...</option>
                {assignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.subjectName} ({a.subjectCode}) — Section {a.sectionName} (Prof. {a.facultyName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Session Date *
              </label>
              <input
                type="date"
                required
                value={classDate}
                onChange={(e) => setClassDate(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Start Time *
            </label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              End Time *
            </label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Room / Hall / Lab Number
          </label>
          <input
            type="text"
            placeholder="e.g. Lab 304, Lecture Hall B"
            value={room}
            onChange={(e) => setRoom(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/25 disabled:opacity-50"
          >
            {loading
              ? 'Saving...'
              : mode === 'timetable'
                ? 'Generate & Allocate Sessions'
                : 'Schedule One-Time Session'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

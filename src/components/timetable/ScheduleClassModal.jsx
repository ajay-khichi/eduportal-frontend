import React, { useState, useEffect } from 'react';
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
  canBuildTimetable = false,
  targetSection = null,
  collegeId = null,
  defaultMode = 'single',
  onSuccess,
}) {
  const [mode, setMode] = useState(canBuildTimetable && defaultMode === 'timetable' ? 'timetable' : 'single');
  const [loading, setLoading] = useState(false);

  // Single one-time session fields
  const [teachingAssignmentId, setTeachingAssignmentId] = useState('');
  const [classDate, setClassDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [room, setRoom] = useState('');

  // Coordinator Timetable Builder fields
  const [subjects, setSubjects] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState(['MONDAY']);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setMode(canBuildTimetable && defaultMode === 'timetable' ? 'timetable' : 'single');
  }, [isOpen, canBuildTimetable, defaultMode]);

  useEffect(() => {
    if (!isOpen || !canBuildTimetable || !targetSection) return;
    const loadResources = async () => {
      try {
        const [subs, facs] = await Promise.all([
          targetSection.departmentProgramId
            ? subjectApi.getByDepartmentProgram(targetSection.departmentProgramId, targetSection.semester).catch(() => [])
            : Promise.resolve([]),
          collegeId ? facultyApi.getByCollege(collegeId).catch(() => []) : Promise.resolve([]),
        ]);
        // Fallback to all subjects in deptProgram if semester-filtered list is empty
        if ((!subs || subs.length === 0) && targetSection.departmentProgramId) {
          const allSubs = await subjectApi.getByDepartmentProgram(targetSection.departmentProgramId).catch(() => []);
          setSubjects(allSubs || []);
        } else {
          setSubjects(subs || []);
        }
        setFacultyList(facs || []);
      } catch (e) {}
    };
    loadResources();
  }, [isOpen, canBuildTimetable, targetSection, collegeId]);

  const toggleDay = (dayKey) => {
    setDaysOfWeek((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === 'timetable' && canBuildTimetable && targetSection) {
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

        const created = await classSessionApi.scheduleSectionSlot(targetSection.id, {
          subjectId: Number(subjectId),
          facultyId: Number(facultyId),
          daysOfWeek,
          startDate: startDate || null,
          endDate: endDate || null,
          startTime: `${startTime}:00`,
          endTime: `${endTime}:00`,
          room: room || null,
        });
        toast.success(`Timetable slot added! ${created.length} sessions auto-allocated to faculty.`);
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
          ? `Add Timetable Slot — Section ${targetSection?.name || ''}`
          : 'Schedule One-Time Session'
      }
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Mode Switcher — Only visible to Admins & Class Coordinators */}
        {canBuildTimetable && targetSection ? (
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

        {mode === 'timetable' && canBuildTimetable && targetSection ? (
          <>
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

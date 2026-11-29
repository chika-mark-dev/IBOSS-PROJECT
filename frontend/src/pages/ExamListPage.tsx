import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listExams } from '../api/exams';
import { listMySessions, startSession } from '../api/sessions';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { ExamSummary, MySession } from '../api/types';

export function ExamListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [sessions, setSessions] = useState<MySession[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        // The sessions call is optional: if it fails, every exam simply shows "Start exam"
        const [examData, sessionData] = await Promise.all([
          listExams(),
          listMySessions().catch(() => [] as MySession[]),
        ]);
        if (cancelled) return;
        setExams(examData);
        setSessions(sessionData);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Something went wrong',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleStart(examId: string) {
    setStartError('');
    setStartingId(examId);
    try {
      const session = await startSession(examId);
      navigate(`/sessions/${session.id}`);
    } catch (err) {
      setStartError(
        err instanceof ApiError ? err.message : 'Something went wrong',
      );
    } finally {
      setStartingId(null);
    }
  }

  if (loading) return <p className="page">Loading...</p>;
  if (error)
    return (
      <p className="page" role="alert">
        {error}
      </p>
    );

  const firstName = user?.name.trim().split(/\s+/)[0] ?? '';
  const sessionByExam = new Map(sessions.map((s) => [s.examId, s]));
  const completed = exams.filter((e) => {
    const s = sessionByExam.get(e.id);
    return s !== undefined && s.status !== 'IN_PROGRESS';
  }).length;
  const inProgress = exams.filter(
    (e) => sessionByExam.get(e.id)?.status === 'IN_PROGRESS',
  ).length;

  return (
    <div className="page">
      <div className="page-head">
        <h2>{firstName ? `Welcome back, ${firstName}` : 'Welcome back'}</h2>
        <p>Choose an exam below to begin.</p>
      </div>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">Available exams</div>
          <div className="stat-value">{exams.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Completed</div>
          <div className="stat-value">{completed}</div>
        </div>
        <div className="stat">
          <div className="stat-label">In progress</div>
          <div className="stat-value">{inProgress}</div>
        </div>
      </div>

      {startError && <p role="alert">{startError}</p>}

      <h3 className="section-title">Available exams</h3>
      {exams.length === 0 ? (
        <div className="empty">
          No exams are available yet. Check back soon.
        </div>
      ) : (
        <div className="exam-grid">
          {exams.map((exam) => {
            const mine = sessionByExam.get(exam.id);
            const isOpen = mine?.status === 'IN_PROGRESS';
            const isClosed = mine !== undefined && !isOpen;

            return (
              <div key={exam.id} className="card exam-card">
                <div className="exam-top">
                  <div className="exam-mark">
                    {exam.title.trim().charAt(0).toUpperCase()}
                  </div>
                  <div className="exam-title">{exam.title}</div>
                </div>

                <div className="chips">
                  <span className="chip">{exam.durationMinutes} min</span>
                  <span className="chip">
                    Pass mark {exam.passMarkPercent}%
                  </span>
                  {isOpen && <span className="chip warn">In progress</span>}
                  {mine?.status === 'SUBMITTED' && (
                    <span className="chip done">Completed</span>
                  )}
                  {isClosed && mine?.status !== 'SUBMITTED' && (
                    <span className="chip warn">Time expired</span>
                  )}
                </div>

                {isClosed && mine ? (
                  <button
                    className="secondary"
                    onClick={() =>
                      navigate(`/sessions/${mine.sessionId}/result`)
                    }
                  >
                    View result
                  </button>
                ) : isOpen && mine ? (
                  <button
                    onClick={() => navigate(`/sessions/${mine.sessionId}`)}
                  >
                    Resume exam
                  </button>
                ) : (
                  <button
                    onClick={() => handleStart(exam.id)}
                    disabled={startingId !== null}
                  >
                    {startingId === exam.id ? 'Starting...' : 'Start exam'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="card section-gap">
        <h3>Before you start</h3>
        <ul className="info-list">
          <li>Each exam can be taken once.</li>
          <li>
            The countdown runs on the server, so refreshing the page does not
            reset it.
          </li>
          <li>
            Answers save as you go. If you lose connection, press Resume to
            continue where you left off.
          </li>
          <li>The exam submits itself when the time runs out.</li>
        </ul>
      </div>
    </div>
  );
}

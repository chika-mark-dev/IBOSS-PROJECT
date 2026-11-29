import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listExams } from '../api/exams';
import { startSession } from '../api/sessions';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { ExamSummary } from '../api/types';

export function ExamListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await listExams();
        if (!cancelled) setExams(data);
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
          <div className="stat-label">Attempts per exam</div>
          <div className="stat-value">1</div>
        </div>
        <div className="stat">
          <div className="stat-label">Answers</div>
          <div className="stat-value">Auto-saved</div>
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
          {exams.map((exam) => (
            <div key={exam.id} className="card exam-card">
              <div className="exam-top">
                <div className="exam-mark">
                  {exam.title.trim().charAt(0).toUpperCase()}
                </div>
                <div className="exam-title">{exam.title}</div>
              </div>
              <div className="chips">
                <span className="chip">{exam.durationMinutes} min</span>
                <span className="chip">Pass mark {exam.passMarkPercent}%</span>
              </div>
              <button
                onClick={() => handleStart(exam.id)}
                disabled={startingId !== null}
              >
                {startingId === exam.id ? 'Starting...' : 'Start exam'}
              </button>
            </div>
          ))}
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
            Answers save as you go. If you lose connection, press Start again to
            resume where you left off.
          </li>
          <li>The exam submits itself when the time runs out.</li>
        </ul>
      </div>
    </div>
  );
}

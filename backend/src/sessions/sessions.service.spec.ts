import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';

jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
  getRepositoryToken: () => 'REPO_TOKEN',
}));

jest.mock('typeorm', () => {
  const noopDecorator = () => () => undefined;
  return new Proxy(
    { __esModule: true },
    {
      get: (target, key) =>
        key in target ? target[key as keyof typeof target] : noopDecorator,
    },
  );
});

import { FakeClock } from '../common/testing/fake-clock';
import { ExamsService } from '../exams/exams.service';
import { GradingService } from '../grading/grading.service';
import { QuestionsService } from '../questions/questions.service';
import { TimerService } from '../timer/timer.service';
import { UsersService } from '../users/users.service';
import { Answer } from './entities/answer.entity';
import {
  EXAM_SESSION_STATUS,
  ExamSession,
} from './entities/exam-session.entity';
import { SaveAnswerDto } from './dto/save-answer.dto';
import { SessionsService } from './sessions.service';

const START = new Date('2026-01-01T10:00:00.000Z');
const EXPIRES_AT = new Date(START.getTime() + 15 * 60_000);

function makeSession(overrides: Partial<ExamSession> = {}): ExamSession {
  return {
    id: 's1',
    userId: 'u1',
    examId: 'e1',
    status: EXAM_SESSION_STATUS.inProgress,
    startedAt: START,
    expiresAt: EXPIRES_AT,
    submittedAt: null,
    questionOrder: ['q1'],
    totalQuestions: 1,
    ...overrides,
  } as unknown as ExamSession;
}

function makeService(session: ExamSession | null) {
  const clock = new FakeClock(START);
  const timer = new TimerService(clock);

  const save = jest.fn(async (s: unknown) => s);
  const manager = { findOne: jest.fn(async () => session), save };
  const dataSource = {
    transaction: async (cb: (m: unknown) => unknown) => cb(manager),
  } as unknown as DataSource;

  const exams = {
    findById: async () => ({ passMarkPercent: 50 }),
  } as unknown as ExamsService;
  const questions = {
    findManyByIds: async () => [],
  } as unknown as QuestionsService;
  const grading = {
    grade: () => ({ score: 0, total: 0, percentage: 0, passed: false }),
  } as unknown as GradingService;
  const answers = { find: async () => [] } as unknown as Repository<Answer>;

  const service = new SessionsService(
    {} as unknown as Repository<ExamSession>,
    answers,
    dataSource,
    clock,
    timer,
    grading,
    exams,
    questions,
    {} as unknown as UsersService,
  );
  return { service, clock, save };
}

const dto = { selectedIndex: 0 } as SaveAnswerDto;

describe('SessionsService.submit (timer enforcement)', () => {
  it('stores a submit inside the grace window as SUBMITTED', async () => {
    const { service, clock, save } = makeService(makeSession());
    clock.set(new Date(EXPIRES_AT.getTime() + 5_000));

    const result = await service.submit('s1', 'u1');

    expect(result.status).toBe(EXAM_SESSION_STATUS.submitted);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stores a submit after expiry plus grace as EXPIRED', async () => {
    const { service, clock, save } = makeService(makeSession());
    clock.set(new Date(EXPIRES_AT.getTime() + 11_000));

    const result = await service.submit('s1', 'u1');

    expect(result.status).toBe(EXAM_SESSION_STATUS.expired);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not change a session that is already submitted', async () => {
    const done = makeSession({ status: EXAM_SESSION_STATUS.submitted });
    const { service, save } = makeService(done);

    const result = await service.submit('s1', 'u1');

    expect(result.status).toBe(EXAM_SESSION_STATUS.submitted);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('SessionsService invalid input', () => {
  let ctx: ReturnType<typeof makeService>;

  beforeEach(() => {
    ctx = makeService(makeSession());
  });

  it('rejects submit for a session that does not exist (404)', async () => {
    const { service } = makeService(null);
    await expect(service.submit('nope', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects an answer on a closed session (409)', async () => {
    const { service } = makeService(
      makeSession({ status: EXAM_SESSION_STATUS.submitted }),
    );
    await expect(
      service.saveAnswer('s1', 'u1', 'q1', dto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects an answer after the time is up (409)', async () => {
    ctx.clock.set(new Date(EXPIRES_AT.getTime() + 1_000));
    await expect(
      ctx.service.saveAnswer('s1', 'u1', 'q1', dto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects an answer for a question not in the session (404)', async () => {
    await expect(
      ctx.service.saveAnswer('s1', 'u1', 'q999', dto),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

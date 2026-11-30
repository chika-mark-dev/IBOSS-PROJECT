import { describe, expect, it, jest } from '@jest/globals';
import { Repository } from 'typeorm';
import { ExamsService } from '../exams/exams.service';
import { Question } from './entities/question.entity';
import { QuestionsService } from './questions.service';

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

function makeService(rows: Partial<Question>[]) {
  const find = jest.fn(async () => rows);
  const repo = { find } as unknown as Repository<Question>;
  const service = new QuestionsService(repo, {} as unknown as ExamsService);
  return { service, find };
}

const rows: Partial<Question>[] = [
  { id: 'q1', text: 'First?', options: ['a', 'b', 'c', 'd'], correctIndex: 2 },
  { id: 'q2', text: 'Second?', options: ['w', 'x', 'y', 'z'], correctIndex: 0 },
];

describe('QuestionsService.findForStudent', () => {
  it('never includes correctIndex in the student payload', async () => {
    const { service } = makeService(rows);

    const result = await service.findForStudent(['q1', 'q2']);

    expect(result).toHaveLength(2);
    for (const question of result) {
      expect(Object.keys(question).sort()).toEqual(['id', 'options', 'text']);
    }
    expect(JSON.stringify(result)).not.toContain('correctIndex');
  });

  it('returns questions in the order given by the session', async () => {
    const { service } = makeService(rows);

    const result = await service.findForStudent(['q2', 'q1']);

    expect(result.map((q) => q.id)).toEqual(['q2', 'q1']);
  });

  it('skips ids that no longer exist', async () => {
    const { service } = makeService(rows);

    const result = await service.findForStudent(['q1', 'missing']);

    expect(result.map((q) => q.id)).toEqual(['q1']);
  });

  it('returns an empty list without querying when no ids are given', async () => {
    const { service, find } = makeService(rows);

    expect(await service.findForStudent([])).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});

import { describe, it, expect } from 'vitest';
import { buildQuestionInput } from './buildQuestionInput';

const options = ['Alpha', 'Beta', 'Gamma', 'Delta'];

describe('buildQuestionInput', () => {
  it('sends correctIndex 2 when option C is chosen', () => {
    const result = buildQuestionInput('Pick C', options, 2, 1);

    expect(result.correctIndex).toBe(2);
    expect(result.options[2]).toBe('Gamma');
    expect(result).toEqual({
      text: 'Pick C',
      options,
      correctIndex: 2,
      position: 1,
    });
  });

  it('accepts index 0 (option A) as a valid choice', () => {
    const result = buildQuestionInput('Pick A', options, 0, 1);
    expect(result.correctIndex).toBe(0);
  });

  it('rejects a blank option', () => {
    const withBlank = ['Alpha', '   ', 'Gamma', 'Delta'];
    expect(() => buildQuestionInput('Q', withBlank, 2, 1)).toThrow(
      'Fill in all four options.',
    );
  });

  it('rejects when no correct answer is chosen', () => {
    expect(() => buildQuestionInput('Q', options, null, 1)).toThrow(
      'Choose the correct option.',
    );
  });

  it('rejects an out-of-range correct answer', () => {
    expect(() => buildQuestionInput('Q', options, 4, 1)).toThrow(
      'Choose the correct option.',
    );
  });

  it('rejects blank question text', () => {
    expect(() => buildQuestionInput('   ', options, 2, 1)).toThrow(
      'Question text is required.',
    );
  });

  it('trims whitespace from text and options', () => {
    const result = buildQuestionInput(
      '  Q  ',
      [' a ', ' b ', ' c ', ' d '],
      1,
      3,
    );
    expect(result.text).toBe('Q');
    expect(result.options).toEqual(['a', 'b', 'c', 'd']);
    expect(result.position).toBe(3);
  });
});

import { describe, expect, it } from 'vitest';
import { matchDemos, pageProblem, type RoutingContent } from './index';

const [a, b, c] = ['a', 'b', 'c'].map((x) => `00000000-0000-4000-8000-00000000000${x}`) as [
  string,
  string,
  string,
];
const content: RoutingContent = {
  intro: '',
  questions: [
    {
      id: 'role',
      text: 'Your role?',
      options: [
        { id: 'sales', text: 'Sales' },
        { id: 'support', text: 'Support' },
      ],
    },
    {
      id: 'size',
      text: 'Team size?',
      options: [
        { id: 'small', text: 'Small' },
        { id: 'big', text: 'Big' },
      ],
    },
  ],
  rules: [
    { id: '1', when: { role: 'sales' }, demos: [a] },
    { id: '2', when: { role: 'sales', size: 'big' }, demos: [b, a] },
    { id: '3', when: { role: 'gone' }, demos: [c] },
  ],
  otherwise: [c],
};

describe('routing pages', () => {
  it('shows the demos of every rule that fits, once each', () => {
    expect(matchDemos(content, { role: 'sales', size: 'small' }).demos).toEqual([a]);
    expect(matchDemos(content, { role: 'sales', size: 'big' }).demos).toEqual([a, b]);
  });

  it('falls back when nothing fits, and never applies a rule about a deleted answer', () => {
    expect(matchDemos(content, { role: 'support' })).toEqual({ demos: [c], matched: false });
    expect(matchDemos(content, {})).toEqual({ demos: [c], matched: false });
  });

  it('says what is missing before it can be switched on', () => {
    const problem = (more: Partial<RoutingContent>) =>
      pageProblem({ kind: 'routing', content: { ...content, ...more } });
    expect(problem({})).toBeNull();
    expect(problem({ questions: [] })).toBe('no_questions');
    expect(problem({ rules: [] })).toBe('no_rules');
    expect(problem({ otherwise: [] })).toBe('no_demos');
    expect(
      pageProblem({
        kind: 'showcase',
        content: { intro: '', sections: [{ id: 's', title: '', demos: [] }] },
      }),
    ).toBe('no_demos');
  });
});

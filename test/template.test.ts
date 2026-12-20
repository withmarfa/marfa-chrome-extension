import { describe, expect, it } from 'vitest';
import { renderTemplate, templateProblem } from '../lib/template';

const VALUES = { page_title: 'A story', site_name: 'Example' };

describe('renderTemplate', () => {
  it.each([
    ['{{ page_title }}', 'A story'],
    ['{{page_title}} ({{ site_name }})', 'A story (Example)'],
    ['{{ page_author }}', ''],
    ['{{ constructor }}', ''],
    ['{{ page_title }}{{ page_title }}', 'A storyA story'],
  ])('renders %s as %s', (template, expected) => {
    expect(renderTemplate(template, VALUES)).toBe(expected);
  });

  it('puts a value in as text, never as more template', () => {
    expect(
      renderTemplate('{{ page_title }}', { page_title: '{{ site_name }}', site_name: 'x' }),
    ).toBe('{{ site_name }}');
  });
});

describe('templateProblem', () => {
  it('refuses a name it isn’t given, even one every object has', () => {
    expect(templateProblem('{{ constructor }}', ['page_title'])).toBe(
      'There’s no value named “constructor”.',
    );
  });

  it.each(['{{ Page_Title }}', '{{ page_title }} }}', '{{ page_title }', '{%- raw %}'])(
    'refuses syntax it doesn’t render: %s',
    (template) => {
      expect(templateProblem(template, ['page_title'])).toMatch(/only insert values/);
    },
  );
});

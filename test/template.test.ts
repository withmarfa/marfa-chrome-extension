import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../lib/template';

const VALUES = { page_title: 'A story', word_count: 120 };

describe('renderTemplate', () => {
  it.each([
    ['{{ page_title }}', 'A story'],
    ['{{page_title}} ({{ word_count }} words)', 'A story (120 words)'],
    ['{{ unknown }}', ''],
    ['{{ constructor }}{{ __proto__ }}', '{{ __proto__ }}'],
    ['{{ page_title | upper }}', '{{ page_title | upper }}'],
    ['{% if page_title %}yes{% endif %}', '{% if page_title %}yes{% endif %}'],
    ['{{ page_title', '{{ page_title'],
    ['{{ Page_Title }}', '{{ Page_Title }}'],
    ['{{ page_title }}{{ page_title }}', 'A storyA story'],
  ])('renders %s as %s', (template, expected) => {
    expect(renderTemplate(template, VALUES)).toBe(expected);
  });

  it('puts a value in as text, never as more template', () => {
    expect(
      renderTemplate('{{ page_title }}', { page_title: '{{ word_count }}', word_count: 1 }),
    ).toBe('{{ word_count }}');
  });
});

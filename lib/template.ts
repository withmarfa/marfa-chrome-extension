const VARIABLE = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;
const ANY_TAG = /\{\{|\}\}|\{%|%\}|\{#|#\}/;

/**
 * Why a template can't be used, in words Settings shows, or `null` when it can. Only MiniJinja's `{{ name }}`
 * substitution of the named values is rendered: MV3 forbids `eval`, and Marfa renders no template for the extension.
 */
export function templateProblem(template: string, names: readonly string[]): string | null {
  for (const [, name = ''] of template.matchAll(VARIABLE)) {
    if (!names.includes(name)) return `There’s no value named “${name}”.`;
  }
  if (ANY_TAG.test(template.replace(VARIABLE, ''))) {
    return 'A template can only insert values, such as {{ page_title }}, with nothing else between the braces.';
  }
  return null;
}

/** Puts each value in place of its `{{ name }}`, once `templateProblem` passes; a missing value gives nothing. */
export function renderTemplate(
  template: string,
  values: Readonly<Partial<Record<string, string | number>>>,
): string {
  return template.replace(VARIABLE, (_, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return value === undefined ? '' : String(value);
  });
}

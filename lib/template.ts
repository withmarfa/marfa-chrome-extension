const VARIABLE = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;

/**
 * Renders MiniJinja's `{{ name }}` substitution, the part of Marfa's template language a field needs. An
 * unknown name gives nothing. Any other syntax, such as a filter, a `{% %}` block or an unclosed brace,
 * stays as it is written. MV3 forbids `eval`, so nothing here runs code.
 */
export function renderTemplate(
  template: string,
  variables: Readonly<Partial<Record<string, string | number>>>,
): string {
  return template.replace(VARIABLE, (_, name: string) => {
    const value = Object.hasOwn(variables, name) ? variables[name] : undefined;
    return value === undefined ? '' : String(value);
  });
}

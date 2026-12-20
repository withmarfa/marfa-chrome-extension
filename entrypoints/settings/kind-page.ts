import { glyph, typeGlyph } from '../../lib/glyphs';
import type { FieldRow, KindView } from '../../lib/mapping';
import type { Collection, TagCount } from '../../lib/pickers';
import type { KindSettings } from '../../lib/settings';
import {
  addTags,
  collectionChoices,
  fieldProblem,
  hasSwitch,
  KIND_NAMES,
  kindNotices,
  placesItems,
  shownRows,
  sourceFromMenu,
  sourceLabel,
  sourceOptions,
  sourceValue,
  tagSuggestions,
  TIER_LABELS,
  tierChoices,
  typeHint,
  withSource,
} from '../../lib/settings-view';
import type { Kind } from '../../lib/sources';
import { controls, el, locked, nameColumn, popUp, row, tinted, toggle } from './build';

/** What a kind's page reads and how it changes settings, from `main.ts`. */
export interface KindContext {
  kind: Kind;
  view: KindView;
  /** The kind's settings as stored, with changes not yet written. */
  stored: () => KindSettings;
  collections: Collection[] | null;
  tags: TagCount[];
  showAll: boolean;
  /** `typed` waits for typing to pause before writing. */
  change: (next: KindSettings, typed?: boolean) => void;
  setType: (type: string) => void;
  allow: (type: string, button: HTMLButtonElement) => void;
  toggleShowAll: () => void;
}

function warningLead(): HTMLSpanElement {
  const icon = glyph('warning', 14);
  icon.classList.add('warn');
  return el('span', { class: 'lead' }, icon);
}

function typeRow(context: KindContext): HTMLLIElement {
  const { kind, view } = context;
  const icon = view.type === null ? null : tinted(...typeGlyph(view.type.icon), 14);
  let control: HTMLElement;
  if (kind === 'highlight' || view.choices.length === 0) {
    control = locked(view.type?.label ?? 'None', icon);
  } else {
    const choices = view.choices.map((choice) => ({ value: choice.id, label: choice.label }));
    if (view.type === null) choices.unshift({ value: '', label: 'Choose a Type' });
    control = popUp('Type', choices, view.type?.id ?? '', context.setType, icon);
  }
  return row(nameColumn('Type', typeHint(kind)), controls(control));
}

function allowRow(context: KindContext): HTMLLIElement | null {
  const type = context.view.type;
  if (type === null || type.canWrite) return null;
  const button = el(
    'button',
    { type: 'button', class: 'btn sm allow' },
    'Allow in Marfa',
    glyph('external', 11),
  );
  button.addEventListener('click', () => {
    context.allow(type.id, button);
  });
  return row(warningLead(), nameColumn(`Can’t save ${type.label} yet`), controls(button));
}

function tierRow(context: KindContext): HTMLLIElement {
  const { kind, view } = context;
  const choices = tierChoices(kind).map((tier) => ({ value: tier, label: TIER_LABELS[tier] }));
  const icon = view.tier === 'library' ? glyph('library', 13) : null;
  icon?.classList.add('t2');
  const control = popUp(
    'Tier',
    choices,
    view.tier,
    (tier) => {
      context.change({ ...context.stored(), tier: tier as KindSettings['tier'] });
    },
    icon,
  );
  return row(nameColumn('Tier'), controls(control));
}

function collectionRow(context: KindContext): HTMLLIElement {
  const { view } = context;
  const choices = collectionChoices(context.collections ?? []).map((choice) => ({
    value: choice.id ?? '',
    label: choice.label,
  }));
  if (view.collection !== null && !choices.some((choice) => choice.value === view.collection)) {
    choices.push({ value: view.collection, label: 'Chosen Collection' });
  }
  const control = popUp('Collection', choices, view.collection ?? '', (id) => {
    context.change({ ...context.stored(), collection: id === '' ? null : id });
  });
  return row(nameColumn('Collection'), controls(control));
}

function tagsRow(context: KindContext): HTMLLIElement {
  const listId = `tags-${context.kind}`;
  const chips = el('span', { class: 'chips' });
  const input = el('input', {
    type: 'text',
    list: listId,
    'aria-label': 'Add Tags',
    autocomplete: 'off',
    spellcheck: 'false',
    'data-key': 'tags',
  });
  const suggestions = el('datalist', { id: listId });
  let chosen = [...context.view.tags];

  const draw = () => {
    chips.replaceChildren(
      ...chosen.map((tag) => {
        const remove = el(
          'button',
          { type: 'button', class: 'unchip', 'aria-label': `Remove ${tag}` },
          glyph('close', 8),
        );
        remove.addEventListener('click', () => {
          commit(chosen.filter((each) => each !== tag));
        });
        return el('span', { class: 'chip' }, tag, remove);
      }),
    );
    input.placeholder = chosen.length === 0 ? 'Add Tags' : '';
    suggestions.replaceChildren(
      ...tagSuggestions(context.tags, chosen).map((tag) => el('option', { value: tag })),
    );
  };
  const commit = (tags: string[]) => {
    chosen = tags;
    draw();
    context.change({ ...context.stored(), tags });
  };
  const add = () => {
    if (input.value.trim() === '') return;
    const tags = addTags(chosen, input.value);
    input.value = '';
    commit(tags);
  };

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add();
    } else if (event.key === 'Backspace' && input.value === '' && chosen.length > 0) {
      commit(chosen.slice(0, -1));
    }
  });
  input.addEventListener('input', (event) => {
    // Choosing one of the datalist's suggestions replaces the text in one step.
    if (event.inputType === 'insertReplacementText') add();
  });
  input.addEventListener('blur', add);
  draw();
  const box = el('div', { class: 'input tags' }, chips, input, suggestions);
  box.addEventListener('click', (event) => {
    if (event.target === box) input.focus();
  });
  return row(nameColumn('Tags'), controls(box));
}

function fieldControl(context: KindContext, field: FieldRow): HTMLElement[] {
  const { kind, view } = context;
  if (field.locked) return [locked(sourceLabel(field.source))];
  const parts: HTMLElement[] = [
    popUp(field.label, sourceOptions(field), sourceValue(field.source), (value) => {
      const source = sourceFromMenu(kind, value, field.source);
      context.change(withSource(context.stored(), field.field, source));
    }),
  ];
  const problemText = fieldProblem(kind, field, view.missing);
  const problem = el('p', { class: 'problem', id: `problem-${field.field}` }, problemText ?? '');
  const source = field.source;
  if (source !== null && ('fixed' in source || 'template' in source)) {
    const isTemplate = 'template' in source;
    const input = isTemplate
      ? el('textarea', { rows: '3', spellcheck: 'false' })
      : el('input', { type: 'text' });
    input.classList.add('input');
    input.setAttribute('aria-label', `${field.label}, ${isTemplate ? 'Template' : 'Fixed Value'}`);
    input.setAttribute('aria-describedby', problem.id);
    input.dataset.key = `field:${field.field}`;
    input.value = 'template' in source ? source.template : source.fixed;
    input.classList.toggle('bad', problemText !== null);
    input.addEventListener('input', () => {
      const typed = isTemplate ? { template: input.value } : { fixed: input.value };
      const now = fieldProblem(kind, { ...field, source: typed }, []);
      problem.textContent = now ?? '';
      input.classList.toggle('bad', now !== null);
      context.change(withSource(context.stored(), field.field, typed), true);
    });
    parts.push(input);
  }
  parts.push(problem);
  return parts;
}

function fieldsSection(context: KindContext): HTMLElement | null {
  const { view } = context;
  if (view.fields.length === 0) return null;
  const rows = shownRows(view.fields, context.showAll);
  const fewer = shownRows(view.fields, false).length < view.fields.length;
  const showAll = el(
    'button',
    { type: 'button', class: 'btn sm plain' },
    context.showAll ? 'Show Less' : 'Show All',
  );
  showAll.addEventListener('click', context.toggleShowAll);
  return el(
    'section',
    { class: 's-sec', 'aria-labelledby': 'fields' },
    el(
      'h2',
      { class: 'sh', id: 'fields' },
      'Fields',
      el('span', { class: 'grow' }),
      fewer && showAll,
    ),
    el(
      'ul',
      { class: 'box' },
      ...rows.map((field) => {
        const parts = fieldControl(context, field);
        const item = row(el('span', { class: 'grow cut' }, field.label), controls(...parts));
        if (parts.length > 2) item.classList.add('top');
        return item;
      }),
    ),
  );
}

/** A kind's own page: its switch, type, where its items go, and where each field comes from. */
export function kindPage(context: KindContext): HTMLElement[] {
  const { kind, view } = context;
  const name = KIND_NAMES[kind];
  const settingsRows: (HTMLLIElement | null)[] = [
    hasSwitch(kind)
      ? row(
          nameColumn(name),
          controls(
            toggle(view.enabled, name, (on) => {
              context.change({ ...context.stored(), enabled: on });
            }),
          ),
        )
      : null,
    typeRow(context),
    allowRow(context),
    ...kindNotices(kind, view).map((notice) =>
      row(warningLead(), el('span', { class: 'grow notice' }, notice)),
    ),
    ...(placesItems(kind) ? [tierRow(context), collectionRow(context), tagsRow(context)] : []),
  ];
  return [
    el(
      'section',
      { class: 's-sec' },
      el('ul', { class: 'box' }, ...settingsRows.filter((item) => item !== null)),
    ),
    ...[fieldsSection(context)].filter((section) => section !== null),
  ];
}

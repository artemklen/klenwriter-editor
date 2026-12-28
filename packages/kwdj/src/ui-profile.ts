// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Structural types let KWDJ supply a profile without a dependency on the optional UI package.
import type { DragDestination, DragNodeHeader, MountedEditor } from '@klenwriter/editor-dom';
import type { CommandDto, DeepReadonly, NodeViewDto, SelectionDto, StampDto } from '@klenwriter/editor-sdk';
import { kwdjCommand, kwdjTableToolbar } from './commands.js';
import { kwdjSlashCandidatesV2, kwdjSlashTextBlockTypes } from './slash-candidates.generated.js';

type Label = Readonly<{ ru: string; en: string }>;
type ModelNode = DeepReadonly<NodeViewDto>;
type Context = { readonly state: { readonly stamp: DeepReadonly<StampDto> }; readonly catalog: readonly string[] };
type BlockContext = Context & {
  readonly block: {
    readonly node: ModelNode;
    readonly ancestors: readonly ModelNode[];
  };
};
type Slash = { readonly range: DeepReadonly<SelectionDto>; readonly literal: string };
type Intent = Parameters<typeof kwdjCommand>[0];
type Unavailable = { readonly status: 'unavailable'; readonly code: string; readonly message: Label };
type Action = {
  readonly id: string;
  readonly kind: 'toggle' | 'command';
  readonly label: Label;
  readonly nativeDisabled?: true;
  readonly command: (context: Context) => CommandDto | Unavailable;
};
type Choice = {
  readonly id: string;
  readonly label: Label;
  readonly keywords: { readonly ru: readonly string[]; readonly en: readonly string[] };
  readonly command: (context: Context, slash: Slash | null) => CommandDto | Unavailable;
};
const label = (ru: string, en: string): Label => ({ ru, en });
const pair = ([ru, en]: readonly [string, string]) => label(ru, en);
const unavailable = (code: string, ru: string, en: string): Unavailable => ({
  status: 'unavailable',
  code,
  message: label(ru, en),
});
const documentRefusal = () =>
  unavailable(
    'kwdj.command_unsupported_context',
    'Команда недоступна в этом документе.',
    'This command is unavailable in this document.',
  );
const catalogCommand = (context: Context, command: CommandDto) =>
  context.catalog.includes(command.id) ? command : documentRefusal();

const marks = {
  strong: ['Полужирный', 'Bold'],
  emphasis: ['Курсив', 'Italic'],
  strike: ['Зачёркнутый', 'Strikethrough'],
  code: ['Код', 'Inline code'],
  subscript: ['Нижний индекс', 'Subscript'],
  superscript: ['Верхний индекс', 'Superscript'],
  'text-color': ['Акцентный цвет', 'Accent text color'],
  highlight: ['Выделить маркером', 'Highlight'],
} as const;
const blocks = {
  paragraph: ['Абзац', 'Paragraph'],
  blockquote: ['Цитата', 'Quote'],
  'bullet-list': ['Маркированный список', 'Bulleted list'],
  'ordered-list': ['Нумерованный список', 'Numbered list'],
  'task-list': ['Список задач', 'Task list'],
  'code-block': ['Блок кода', 'Code block'],
  'scene-break': ['Разделитель сцен', 'Scene break'],
} as const;
const insertionLabels = {
  ...blocks,
  table: ['Таблица', 'Table'],
  verse: ['Стих', 'Verse'],
  'author-note': ['Примечание автора', 'Author note'],
  warning: ['Предупреждение', 'Warning'],
  'content-warning': ['О содержании', 'Content warning'],
} as const;
const paragraphAlignments = {
  default: ['По умолчанию', 'Default alignment'],
  left: ['По левому краю', 'Align left'],
  center: ['По центру', 'Center'],
  right: ['По правому краю', 'Align right'],
  justify: ['По ширине', 'Justify'],
} as const;
const headingLevels = [1, 2, 3, 4, 5, 6] as const;
const headings = (level: number) => label('Заголовок ' + level, 'Heading ' + level);
const tableIds = [
  'insert-row-above',
  'insert-row-below',
  'delete-row',
  'insert-column-left',
  'insert-column-right',
  'delete-column',
  'set-table-cell-align',
] as const;
type ToolbarId =
  | keyof typeof marks
  | `align-${keyof typeof paragraphAlignments}`
  | 'first-line-indent'
  | Exclude<keyof typeof blocks, 'scene-break'>
  | `heading${(typeof headingLevels)[number]}`
  | 'author-note'
  | 'warning'
  | 'content-warning'
  | 'transform-to-verse'
  | (typeof tableIds)[number];
const directions = {
  up: ['Выше', 'Move up'],
  down: ['Ниже', 'Move down'],
  nest: ['Внутрь', 'Nest'],
  unnest: ['Наружу', 'Unnest'],
} as const;
type Direction = keyof typeof directions;
type CandidateId = (typeof kwdjSlashCandidatesV2)[number]['id'] extends `org.klenwriter.kwdj/slash/${infer K}`
  ? K
  : never;
const keywords: Record<CandidateId, readonly [readonly string[], readonly string[]]> = {
  paragraph: [['текст'], ['text']],
  heading2: [['раздел'], ['section']],
  heading3: [['подраздел'], ['subsection']],
  blockquote: [['цитирование'], ['blockquote']],
  'bullet-list': [['список'], ['bullet', 'list']],
  'ordered-list': [
    ['список', 'номер'],
    ['ordered', 'list'],
  ],
  'task-list': [
    ['задача', 'список'],
    ['todo', 'checklist'],
  ],
  'code-block': [['код'], ['code']],
  'scene-break': [
    ['сцена', 'разделитель'],
    ['separator', 'scene'],
  ],
  table: [['ячейки'], ['cells']],
  verse: [['поэзия', 'строфа'], ['poetry', 'stanza']],
  'author-note': [['заметка', 'выноска'], ['callout', 'note']],
  warning: [['внимание'], ['alert']],
  'content-warning': [['предупреждение'], ['sensitive']],
};

export interface KwdjUiProfileOptions {
  /** Allowlists keep catalog order. Paragraph layout buttons require explicit IDs. An empty list hides all actions. */
  readonly toolbar?: readonly ToolbarId[];
  /** Short IDs shared by Add and slash, e.g. paragraph, heading2, bullet-list. */
  readonly insertions?: readonly CandidateId[];
  readonly moves?: readonly Direction[];
  /** Set to false for the plain Add menu without slash input. */
  readonly slash?: boolean;
  /** Pointer drag is opt-in and requires all four keyboard directions. */
  readonly drag?: boolean;
}

function toolbarActions(selected?: ReadonlySet<string>): Action[] {
  const actions: Action[] = [];
  function add(id: ToolbarId, text: Label, intent: Intent, kind: Action['kind'] = 'command') {
    const command = kwdjCommand(intent);
    actions.push({ id, label: text, kind, command: context => catalogCommand(context, command) });
  }
  for (const id of Object.keys(marks) as (keyof typeof marks)[]) {
    const token = id === 'text-color' ? 'accent' : id === 'highlight' ? 'warning' : null;
    add(
      id,
      pair(marks[id]),
      {
        kind: 'toggle_mark',
        mark: {
          type_id: 'org.klenwriter.kwdj/' + (id === 'text-color' ? 'text_color' : id),
          attributes: token ? { token: { kind: 'string', value: token } } : {},
        },
      },
      'toggle',
    );
  }
  add('paragraph', pair(blocks.paragraph), { kind: 'transform_block', target: { kind: 'paragraph' } });
  for (const level of headingLevels) {
    add(`heading${level}`, headings(level), { kind: 'transform_block', target: { kind: 'heading', level } });
  }
  add('blockquote', pair(blocks.blockquote), { kind: 'toggle_quote' }, 'toggle');
  add('bullet-list', pair(blocks['bullet-list']), { kind: 'toggle_list', list: { kind: 'bullet' } }, 'toggle');
  add(
    'ordered-list',
    pair(blocks['ordered-list']),
    { kind: 'toggle_list', list: { kind: 'ordered', start: '1' } },
    'toggle',
  );
  add('task-list', pair(blocks['task-list']), { kind: 'toggle_list', list: { kind: 'task' } }, 'toggle');
  add('code-block', pair(blocks['code-block']), {
    kind: 'transform_block',
    target: { kind: 'code_block', language: null },
  });
  add('transform-to-verse', label('В стих', 'Convert to verse'), {
    kind: 'transform_block',
    target: { kind: 'poetry' },
  });
  add('author-note', pair(insertionLabels['author-note']), {
    kind: 'wrap_literary_block',
    literary_kind: 'author_note',
  });
  add('warning', pair(insertionLabels.warning), { kind: 'wrap_warning', warning_kind: 'general' });
  add('content-warning', pair(insertionLabels['content-warning']), { kind: 'wrap_warning', warning_kind: 'content' });
  // The standard toolbar plus its contextual table controls already uses 31 of 32 slots.
  if (selected) {
    for (const align of Object.keys(paragraphAlignments) as (keyof typeof paragraphAlignments)[]) {
      if (selected.has('align-' + align)) {
        add(`align-${align}`, pair(paragraphAlignments[align]), {
          kind: 'set_paragraph_align', align: align === 'default' ? null : align,
        }, 'toggle');
      }
    }
    if (selected.has('first-line-indent')) {
      add('first-line-indent', label('Красная строка', 'First-line indent'), { kind: 'toggle_first_line_indent' }, 'toggle');
    }
  }
  return actions;
}

function insertionActions(allowed?: readonly CandidateId[]) {
  const insertions: Action[] = [],
    choices: Choice[] = [];
  for (const { id, target } of kwdjSlashCandidatesV2) {
    const key = id.slice('org.klenwriter.kwdj/slash/'.length) as CandidateId;
    if (allowed && !allowed.includes(key)) continue;
    const text = key === 'heading2' || key === 'heading3' ? headings(Number(key.at(-1))) : pair(insertionLabels[key]);
    const [ru, en] = keywords[key];
    const insert = kwdjCommand({ kind: 'insert_block', target });
    insertions.push({ id: key, label: text, kind: 'command', command: context => catalogCommand(context, insert) });
    choices.push({
      id,
      label: text,
      keywords: { ru: [...ru], en: [...en] },
      command: (context, query) =>
        catalogCommand(
          context,
          query
            ? kwdjCommand({
                kind: 'accept_slash',
                target,
                range: query.range,
                literal: query.literal,
              })
            : insert,
        ),
    });
  }
  return { insertions, choices };
}

const isCell = (id: string) => id === 'org.klenwriter.kwdj/table_cell' || id === 'org.klenwriter.kwdj/table_header';
const cellRefusal = () =>
  unavailable(
    'kwdj.table_cell_operation_unsupported',
    'Перемещение ячеек таблицы недоступно.',
    'Moving table cells is unavailable.',
  );
const itemTypes = Object.freeze(['org.klenwriter.kwdj/list_item', 'org.klenwriter.kwdj/task_item']);
const item = (node: ModelNode | undefined) => !!node && itemTypes.includes(node.type_id);
function accepts(list: ModelNode, child: ModelNode) {
  return child.type_id === 'org.klenwriter.kwdj/task_item'
    ? list.type_id === 'org.klenwriter.kwdj/task_list'
    : list.type_id === 'org.klenwriter.kwdj/bullet_list' || list.type_id === 'org.klenwriter.kwdj/ordered_list';
}
const noSublist = () =>
  unavailable(
    'kwdj.move_missing_sublist',
    'У предыдущего пункта нет подходящего вложенного списка в конце.',
    'The previous item does not end with a compatible sublist.',
  );
const noOuter = () =>
  unavailable(
    'kwdj.move_outermost',
    'Пункт уже в списке верхнего уровня.',
    'This item is already in the outermost list.',
  );
const stale = () =>
  unavailable(
    'kwdj.move_stale',
    'Положение блока изменилось. Откройте меню заново.',
    'The block position changed. Reopen the menu.',
  );
type MoveChoice = {
  readonly id: Direction;
  readonly direction: Direction;
  readonly label: Label;
  readonly command: CommandDto | Unavailable;
};

function moveRefusal(code: string): Unavailable {
  const reason = (ru: string, en: string) => unavailable(code, ru + ' (' + code + ')', en + ' (' + code + ')');
  if (code.includes('stale'))
    return reason('Положение блока изменилось. Откройте меню заново.', 'The block position changed. Reopen the menu.');
  switch (code) {
    case 'dom.busy':
      return reason('Редактор занят. Повторите перенос позже.', 'The editor is busy. Try moving the block again.');
    case 'kwdj.resource_limit_exceeded':
      return reason(
        'Превышен предел размера или глубины документа.',
        'The document size or depth limit would be exceeded.',
      );
    case 'kwdj.invalid_structure':
      return reason(
        'После переноса нарушится структура блоков.',
        'Moving this block would break the document structure.',
      );
    case 'kwdj.invalid_profile_content':
      return reason(
        'Этот тип блока нельзя поместить в выбранный контейнер.',
        'The target container cannot hold this type of block.',
      );
    default:
      return reason('Перенос в эту позицию недоступен.', 'Moving to this position is unavailable.');
  }
}

/** Return only native Move destinations. Creating or deleting wrappers is not a Move. */
export function kwdjMoves(
  editor: Pick<MountedEditor, 'read' | 'query'>,
  captured: BlockContext,
  allowed?: readonly Direction[],
): readonly MoveChoice[] {
  const {
    block,
    state: { stamp },
  } = captured;
  // A caret in an item's own paragraph represents that whole item, including its descendants.
  const path = [block.node, ...block.ancestors];
  const offset = block.node.primitive === 'text_block' && item(path[1]) ? 1 : 0;
  const [source, parent, owner, outer] = path.slice(offset);
  const index = parent?.children.indexOf(source.id) ?? -1;
  const listItem = item(source);
  function read(id: string): ModelNode | Unavailable {
    const reply = editor.read({ kind: 'node', node: id, stamp });
    if (reply.status !== 'ok') return moveRefusal(reply.diagnostic.code);
    return reply.value.kind === 'node' ? reply.value.node : moveRefusal('kwdj.move_read_failed');
  }
  function move(target: ModelNode, before_index: number): CommandDto | Unavailable {
    const command = kwdjCommand({ kind: 'move', node: source.id, parent: target.id, before_index });
    if (!captured.catalog.includes(command.id)) return documentRefusal();
    const reply = editor.query({ kind: 'query_command', stamp, command });
    if (reply.status !== 'ok') return moveRefusal(reply.diagnostic.code);
    if (reply.value.kind !== 'availability') return moveRefusal('kwdj.move_query_failed');
    if (reply.value.available && reply.value.effect === 'changed') return command;
    return moveRefusal(reply.value.diagnostic?.code ?? 'kwdj.move_unavailable');
  }
  function destination(direction: Direction): CommandDto | Unavailable {
    if (isCell(source.type_id)) return cellRefusal();
    if (index < 0 || parent.id !== source.parent) return stale();
    if (direction === 'up' || direction === 'nest') {
      if (!index)
        return unavailable('kwdj.move_first', 'Перед блоком нет другого блока.', 'There is no preceding block.');
      if (direction === 'up') return move(parent, index - 1);
      const previous = read(parent.children[index - 1]!);
      if ('status' in previous) return previous;
      if (!listItem) return move(previous, previous.children.length);
      const last = previous.children.at(-1);
      if (!last) return noSublist();
      const sublist = read(last);
      if ('status' in sublist) return sublist;
      if (!accepts(sublist, source)) return noSublist();
      return move(sublist, sublist.children.length);
    }
    if (direction === 'down')
      return index + 1 < parent.children.length
        ? move(parent, index + 2)
        : unavailable('kwdj.move_last', 'После блока нет другого блока.', 'There is no following block.');
    if (!owner)
      return listItem
        ? noOuter()
        : unavailable('kwdj.move_root', 'Блок уже на верхнем уровне.', 'This block is already at the top level.');
    if (!listItem) {
      const position = owner.children.indexOf(parent.id);
      return position < 0 ? stale() : move(owner, position + 1);
    }
    if (!item(owner) || !outer) return noOuter();
    if (!accepts(outer, source))
      return unavailable(
        'kwdj.move_list_type',
        'Тип пункта не подходит внешнему списку.',
        'The outer list requires a different item type.',
      );
    if (parent.children.length === 1)
      return unavailable(
        'kwdj.move_empty_list',
        'Нельзя оставить вложенный список пустым.',
        'The sublist cannot be left empty.',
      );
    if (index !== parent.children.length - 1 || owner.children.at(-1) !== parent.id)
      return unavailable(
        'kwdj.move_order',
        'Вынос изменит порядок текста. Выберите последний пункт последнего подсписка.',
        'Moving this item out would reorder the text. Select the last item of the final sublist.',
      );
    const position = outer.children.indexOf(owner.id);
    return position < 0 ? stale() : move(outer, position + 1);
  }
  function moveLabel(id: Direction): Label {
    const [ru, en] = directions[id];
    return listItem && index >= 0
      ? label(ru + ' (пункт ' + (index + 1) + ')', en + ' (list item ' + (index + 1) + ')')
      : label(ru, en);
  }
  return (Object.keys(directions) as Direction[])
    .filter(id => !allowed || allowed.includes(id))
    .map(id => ({ id, direction: id, label: moveLabel(id), command: destination(id) }));
}

export interface KwdjUiProfile {
  readonly toolbar: readonly Action[];
  readonly insertions: readonly Action[];
  readonly blockActions: readonly [];
  readonly contextualToolbar: (context: Context) => readonly Action[];
  readonly moves: (context: BlockContext) => readonly MoveChoice[];
  readonly slash?: { readonly textBlockTypes: readonly string[]; readonly choices: readonly Choice[] };
  readonly drag?: {
    readonly textBlockParents: readonly string[];
    readonly move: (
      context: { readonly source: DragNodeHeader },
      destination: DragDestination,
    ) => CommandDto | Unavailable;
  };
}

/** Supply as profile: () => createKwdjUiProfile(editor, options) to createEditorUi. */
export function createKwdjUiProfile(editor: MountedEditor, options: KwdjUiProfileOptions = {}): KwdjUiProfile {
  const selected = options.toolbar && new Set<string>(options.toolbar);
  const moves = options.moves?.slice();
  const drag = options.drag && (!moves || (Object.keys(directions) as Direction[]).every(id => moves.includes(id)));
  const { insertions, choices } = insertionActions(options.insertions);
  const enabled = (action: { id: string }) => !selected || selected.has(action.id);
  const tables = !selected || tableIds.some(id => selected.has(id));
  return {
    toolbar: toolbarActions(selected).filter(enabled),
    insertions,
    blockActions: [] as const,
    contextualToolbar: (context: Context): readonly Action[] =>
      tables ? kwdjTableToolbar(editor, context).filter(enabled) : [],
    moves: (context: BlockContext) => kwdjMoves(editor, context, moves),
    ...(options.slash !== false && choices.length
      ? { slash: { textBlockTypes: kwdjSlashTextBlockTypes, choices } }
      : {}),
    ...(drag
      ? {
          drag: {
            textBlockParents: itemTypes,
            move: ({ source }: { readonly source: DragNodeHeader }, destination: DragDestination) =>
              isCell(source.typeId)
                ? cellRefusal()
                : kwdjCommand({
                    kind: 'move',
                    node: source.id,
                    parent: destination.parent,
                    before_index: destination.before_index,
                  }),
          },
        }
      : {}),
  };
}

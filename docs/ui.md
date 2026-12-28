# Toolbar, gutter и host dialogs

`@klenwriter/editor-ui` — необязательный пакет поверх публичных DOM/SDK2:
toolbar, Add с выбором блока, gutter и меню перемещения. Host/profile передаёт
factories typed commands; Rust определяет availability, изменение, normalization,
selection и undo. Generic UI не импортирует KWDJ, CMS или frontend framework
и не создаёт вторую Session.

Пакет опубликован в npm. Версии UI, DOM и SDK для совместной установки указаны
в [последнем выпуске](https://github.com/artemklen/klenwriter-editor/releases/latest).

[Контракт OSR-42](../contracts/ui/v1/README.md) содержит API и независимые
ожидания, закреплённые до реализации. Работающий host с KWDJ factories и настоящей
NotesD0 form находится в [acceptance fixture](../spikes/workspace/ui-host.js).
Это test host, отдельный от vanilla alpha и CMS integration.

## Подключение и lifecycle

Host вызывает `mountEditor`, загружает внешние stylesheets
`@klenwriter/editor-dom/style.css` и `@klenwriter/editor-ui/style.css`, затем
`createEditorUi({editor, editorElement, slots, locale, profile, onResult})`.
Три slots — разные connected HTMLElement одного документа, вне editing root,
без вложения друг в друга и без editing root внутри: `toolbar`, `gutter`, `entry`.
UI владеет только своими потомками. `editorElement` — исходная embedding-ссылка
для событий; она не предоставляет authority на команды.

`profile(context)` возвращает следующие поля:

| Поле | Содержимое |
| --- | --- |
| `toolbar` | `command`, `toggle` или opaque host action с RU/EN labels |
| `insertions` | Команды Add в заранее захваченную native позицию |
| `blockActions` | Прямые host actions выбранного блока |
| `moves(context)` | Кандидаты up/down/nest/unnest: command или причина unavailable |

Context содержит неизменяемые native state/catalog и факты node/parent/index/
ancestors. Factory создаёт данные, не изменяет редактор. UI запрашивает и
исполняет один payload/current stamp. У KWDJ есть готовый набор действий.
Хост может также создавать свои команды через `kwdjCommand`.

## Готовый профиль KWDJ

С версии 1.6.0 `@klenwriter/editor-kwdj` предоставляет `createKwdjUiProfile`.
Передайте ему тот же смонтированный редактор KWDJ, что и в `createEditorUi`.
Профиль задаёт команды без создания DOM. Подписи и объяснения отказов
переключаются через `ui.setLocale('ru' | 'en')`.

```ts
import { createKwdjUiProfile } from '@klenwriter/editor-kwdj';
import { createEditorUi } from '@klenwriter/editor-ui';

const ui = createEditorUi({
  editor, editorElement, slots, locale: 'ru',
  profile: () => createKwdjUiProfile(editor, {
    toolbar: ['strong', 'emphasis', 'strike', 'heading2', 'author-note'],
    insertions: ['paragraph', 'heading2', 'blockquote', 'bullet-list', 'table', 'verse', 'author-note'],
    moves: ['up', 'down', 'nest', 'unnest'],
  }),
});
```

Вызов `createKwdjUiProfile(editor)` включает стандартный набор. Списки в параметрах
оставляют только указанные действия в порядке каталога. Пустой массив убирает
все действия соответствующего вида. Видимость действий не меняет прав доступа.

| Настройка | Доступные значения и поведение |
| --- | --- |
| `toolbar` для текста | `strong`, `emphasis`, `strike`, `code`, `subscript`, `superscript`, `text-color` (токен `accent`), `highlight` (токен `warning`) |
| `toolbar` для оформления абзаца, только по запросу | `align-default`, `align-left`, `align-center`, `align-right`, `align-justify`, `first-line-indent` |
| `toolbar` для блоков | `paragraph`, `heading1`…`heading6`, `blockquote`, `bullet-list`, `ordered-list`, `task-list`, `code-block`, `transform-to-verse`, `author-note`, `warning`, `content-warning` |
| `toolbar` в ячейке | `insert-row-above`, `insert-row-below`, `delete-row`, `insert-column-left`, `insert-column-right`, `delete-column`, `set-table-cell-align` из `kwdjTableToolbar` |
| `insertions` | Общие короткие ID для «Добавить блок» и меню по `/`. Например, `heading2` вставляет новый заголовок. На панели он преобразует выбранный блок. |
| `slash` | При `false` остаётся обычное меню «Добавить блок». При `insertions: []` поиск по `/` также отключён. |
| `moves` | `up`, `down`, `nest`, `unnest`. Пустой массив оставляет стандартную кнопку перемещения с пустым меню. |
| `drag` | Перетаскивание включается отдельно через `true` при наличии всех четырёх направлений в `moves`. За маркер у абзаца пункта переносится весь пункт. |

Для собственного профиля можно подключить только `moves: ctx => kwdjMoves(editor, ctx)`.
В абзаце пункта клавиатурная команда переносит весь пункт со всеми дочерними
блоками. «Внутрь» переносит его в конец совместимого подсписка, которым
завершается предыдущий пункт. Маркированные и нумерованные списки допускают
одинаковый тип пункта. Пункты задач сохраняют отметку и перемещаются между
списками задач. «Наружу» ставит последний пункт такого подсписка сразу за
родительским пунктом. Действие недоступно, если исчез бы последний пункт
подсписка или изменился бы порядок текста. В плоском списке «Внутрь»
объяснит, что у предыдущего пункта нет вложенного списка. Одна нативная
команда `Move` переносит существующий узел без создания или удаления обёрток.
Одна отмена возвращает предыдущее состояние.

В собственном профиле `drag.textBlockParents` принимает до 32 идентификаторов
типов контейнеров. Когда текстовый блок лежит прямо в таком контейнере,
UI передаёт в измерение жеста ID контейнера. В KWDJ это типы `list_item`
и `task_item` с префиксом `org.klenwriter.kwdj/`. Без этой настройки
источником остаётся сам блок под маркером.

Вне пунктов «Внутрь» предлагает перенос в конец предыдущего блока, «Наружу»
предлагает позицию после родительского блока. Окончательную допустимость
проверяет профиль документа. Диалоги, авторизация, медиатека и действия
приложения остаются у хоста.

`createEditorUi` возвращает `EditorUi` или typed failure. Дождитесь `ui.ready`.
`ui.setLocale('ru' | 'en')` сохраняет keyed controls и focus. Используйте
`ui.setInteractionMode(mode)`; после прямого mounted mode/replace/destroy нужен
`ui.refresh()` в том же переходе. Native mode event не предполагается.
`ui.destroy().settled` завершает собственные continuations; редактор уничтожается
отдельно. `resources()` учитывает listeners, observer, RAF, subscription, requests
и continuations.

UI подключает собственные composition/input listeners после `editor.ready`,
поэтому mounted owner обрабатывает terminal раньше presentation даже при создании
UI во время загрузки. Terminal заменяет старый собственный RAF: два конечных
обновления идут после owner, включая zero-change settlement без native event.
Лимит одного собственного RAF и общее число listeners сохраняются.

### Выравнивание и красная строка

Чтобы добавить кнопки, перечислите их вместе с другими нужными командами.
В панели помещается до 32 действий с учётом контекстных кнопок таблицы.

```ts
const profile = createKwdjUiProfile(editor, {
  toolbar: [
    'strong', 'emphasis', 'heading2',
    'align-default', 'align-left', 'align-center', 'align-right', 'align-justify',
    'first-line-indent',
  ],
});
```

Команда действует на весь абзац или заголовок под кареткой, включая пустой.
При выделении она охватывает все выбранные абзацы и заголовки. Если конец
выделения стоит в начале следующего абзаца, этот абзац тоже войдёт в диапазон.
Чтобы исключить его, завершите выделение в конце предыдущего.

«По умолчанию» удаляет явное выравнивание. Например, абзац в ячейке снова
унаследует её оформление. «По левому краю» задаёт явное выравнивание влево.
«Красная строка» включает отступ первой строки в `2em`. Если отступ уже есть
на части абзацев, первое нажатие добавляет его остальным, второе снимает у всех.
Смешанное состояние кнопки передаётся через `aria-pressed="mixed"`.

Одна отмена восстанавливает оформление всего диапазона. Если среди выбранных
текстовых блоков есть код или строка стиха, команда отклоняется целиком.
За один раз можно изменить до 256 блоков в пределах бюджета редактора.
Блоки с нужным значением не расходуют этот лимит.
См. [команды SDK2](command-parity.md#paragraph-layout).

## Иконки команд хоста

С версии 1.6.0 параметр `icons` в `createEditorUi` и `mount({ ui: { … } })`
Vanilla позволяет добавить иконки к тексту. Без карты кнопки остаются текстовыми.
Ключ совпадает с `UiAction.id`, `UiMoveChoice.id` или `UiSlashChoice.id`.
Например, у KWDJ для выбора стиха через slash и связанное с ним меню Add
ключ равен `org.klenwriter.kwdj/slash/verse`. При `slash: false` для Add
используется `verse`. Одинаковый ключ в нескольких местах даёт одну и ту же
иконку. Команды с разными действиями могут иметь общий ID в SDK, поэтому
для карты нужен именно ID действия.

Пример подключения спрайтов CMS к существующему профилю главы. Здесь
`toolbar`, `gutter` и `entry` — три элемента приложения, `surface` —
элемент смонтированного редактора. Блог рисует свои кнопки перемещения.

```ts
import { createEditorUi, type UiActionIcons } from '@klenwriter/editor-ui';

const icons: UiActionIcons = {
  strong: '/static/icons/lucide.svg#bold',
  emphasis: '/static/icons/lucide.svg#italic',
  'duplicate-block': '/static/icons/lucide.svg#copy',
  'set-table-cell-align': '/static/icons/editor-table.svg#align-text',
  'insert-row-above': '/static/icons/editor-table.svg#row-above',
  'org.klenwriter.kwdj/slash/verse': '/static/icons/lucide.svg#feather',
  add: '/static/icons/lucide.svg#plus',
  find: '/static/icons/lucide.svg#search',
  outline: '/static/icons/lucide.svg#list-tree',
  move: blogToolbar ? null : '/static/icons/lucide.svg#list-tree',
  drag: blogToolbar ? null : '/static/icons/lucide.svg#grip-vertical',
  up: blogToolbar ? null : '/static/icons/lucide.svg#arrow-left',
  down: blogToolbar ? null : '/static/icons/lucide.svg#arrow-right',
};
const ui = createEditorUi({
  editor, editorElement: surface, slots: { toolbar, gutter, entry },
  locale: 'ru', profile: () => profile, icons, find: true, outline: true,
});
```

Так можно убрать обход трёх слотов и `MutationObserver` из
`decorateEditorControls`. При появлении команды таблицы, открытии меню
и вызове `ui.setLocale` редактор сам поддерживает подпись, `title` и
доступное имя кнопки. SVG скрыт от экранного диктора. У пункта slash
имя по-прежнему берётся из текста. Иконки не создают обработчиков событий.
При размонтировании вызовите `ui.destroy()`, если получен объект с `ready`.

Для собственных кнопок редактора доступны ключи `add`, `move`, `drag`,
`outline`, `focus-mode`, `typewriter`, `word-goal-commit`, `word-goal-clear`,
`find`, `find-previous`, `find-next`, `find-case`, `find-close`,
`find-replace-one` и `find-replace-all`. Карта не включает сами инструменты.

Редактор один раз копирует до 256 записей из простого объекта. При превышении
лимита или отказе чтения действует текстовый режим. Поддерживаются только
собственные перечисляемые поля данных с ключом до 128 символов и ссылкой
до 512 символов. Ссылка ведёт на `#symbol` в документе или на файл
`/path/to/sprite.svg#symbol` на том же HTTP(S) сайте. Для имён каталогов и
файла используйте латиницу, цифры, дефис и подчёркивание. ID символа
начинается с латинской буквы или подчёркивания и может также содержать
цифры, точку, дефис и двоеточие. `null`, геттеры, HTML, функции и
некорректные ссылки оставляют текст без иконки.

Приложение выбирает доверенные декоративные символы без ссылок и
интерактивных элементов, разрешает загрузку спрайта в CSP и задаёт тему.
Для светлой и тёмной темы используйте `currentColor` в символах.
Класс `.kw-ui-icon` обозначает SVG, `.kw-ui-has-icon` — кнопку или
подпись пункта slash. Доступность файла и символа проверяет приложение.
По умолчанию подпись видна и при сбое загрузки. В компактной теме CMS
правила для `.kw-editor-icon` можно применить к прямым дочерним кнопкам
`button.kw-ui-has-icon` панели, сохранив текст в меню и индикацию
`aria-pressed="mixed"`.

## Keyboard и команды

Toolbar имеет имя и один roving Tab stop. Left/Right, Home/End перемещают focus;
Tab/Shift+Tab выходят. Недоступные controls discoverable через `aria-disabled`
и видимую причину. Toggle использует свежие native on/off/mixed; mutation
presentation может содержать состояние ДО действия.

Add захватывает текущую позицию до ухода фокуса. В промежутке между
корневыми блоками команда Paragraph создаёт один пустой абзац. В позиции 1
внутри `ab` она создаёт `a`, пустой абзац и `b` с кареткой в последнем тексте.
По умолчанию при отсутствии позиции команды, которым она нужна, недоступны.

Чтобы автор мог сразу добавить блок в конец свежей главы, укажите
`addFallback: 'document-end'` в `createEditorUi` или в `ui` при монтировании
Vanilla. Включайте эту настройку только там, где нужна такая вставка.

```ts
const ui = createEditorUi({
  editor, editorElement, slots, locale: 'ru', profile,
  addFallback: 'document-end',
});
```

При загрузке фокус и выделение остаются на месте. При явном вызове Add
мышью, Enter, пробелом или доступным кликом без pointerdown UI проверяет
`state.selection === null`. Только в этом случае он устанавливает каретку
через `set_selection` сразу после последнего корневого блока. В пустой главе
KWDJ это позиция после единственного пустого абзаца. Сохранённая каретка
или диапазон всегда остаются целью команды. Ввод `/` настройку не использует.

Открытие меню и Escape не меняют документ, признак `dirty` и историю.
После отмены выбранная позиция может сохраниться. Одна вставка отменяется
одним Undo. В режимах `readOnly` и `disabled`, во время композиции, при
ожидании ответа хоста или операции буфера обмена UI не выбирает конец.
Если позиция устарела, повторите действие явно.

Move показывает target/type/position/breadcrumb. Up/down/Nest/Unnest используют
native Move. `before_index` задаётся ДО удаления исходного блока: B в A/B/C
двигается вниз через index3. Alt+Up/Down/Left/Right работают только внутри move
control/menu и означают up/down/unnest/nest. Native Find/document shortcuts
сохраняются. Профиль проверяет контейнеры: вынос единственного ребёнка из quote
может быть refused, без удаления обёртки в JS. Physical DnD — OSR-44.

Контекст использует локализованные generic primitive names и путь native
ancestors, например «Документ / Контейнер». Он связан с Move и меню через ARIA;
технические node/type IDs не служат пользовательскими подписями.

Composition блокирует конфликтующие controls, сохраняя native provisional input.
Read-only сохраняет selection/copy/Find; disabled не предоставляет editing focus.
После отказа требуется новое явное действие; позднего replay нет.
Live status очищает истёкшую причину availability после проверенного восстановления.
Независимые сообщения о результате, отказе команды или host dialog сохраняются
при обычном refresh. Частная provenance каждого writer определяет это поведение;
совпадение текста не определяет владельца сообщения.
Причина недоступности остаётся в `aria-describedby` и показывается при hover/focus
вне flow controls; focus имеет приоритет. Она не сдвигает editor или Add. Floating
gutter сохраняет scroll bounds и показывает причину в ограниченной viewport-panel
для обычного embedding; transformed/clipped hosts не получают обещания escape.

Pointer click связан с тем же control и genuine request, который захвачен на
его pointerdown. Если down отклонён или исходный request инвалидирован сменой
selection/stamp/mode, этот click поглощается без повторного capture. Новый down
проверяется заново; Enter, Space и zero-detail keyboard/AT entry сохраняют свои
существующие пути. Контролируемый zero-detail тест не подтверждает реальную AT.

## Host-owned dialog

`defineUiHostAction<T extends UiJson>` связывает paired labels, заранее connected
`scope`, `open({context, signal, accept, cancel})` и command factory результата.
`open` возвращает cleanup function. Host владеет содержимым, named modal scope,
начальным focus, Tab trap только при реальной модальности, Apply/Cancel/Escape,
fetch/auth и освобождением своих ресурсов. UiJson — данные, HTML не вставляется.
Предел результата: 64KiB UTF8 JSON, depth32,4096values; labels256/id128 UTF16 units.
В каждой группе максимум32actions; одновременно один popup/request/RAF/observer.

### Кнопка вызова внешнего меню

С 1.6.0 в `open` доступен необязательный `connection.trigger` для одного
открытия меню. Содержимое и размещение меню остаются у хоста. Например,
хост может закрывать меню по Escape и возвращать фокус исходной кнопке.

```ts
import type { UiHostConnection } from '@klenwriter/editor-ui';

// menu находится внутри заранее подключённого scope хоста.
function open({ trigger, cancel, signal }: UiHostConnection<'remove'>) {
  function position() {
    const box = trigger?.bounds();
    if (!box) return; // Сохраняем обычное размещение меню в слоте.
    menu.style.left = box.left + 'px';
    menu.style.top = box.bottom + 6 + 'px';
  }
  menu.hidden = false;
  position(); // Для position: fixed, в координатах окна.
  window.addEventListener('resize', () => cancel(), { signal });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (trigger) trigger.cancelAndFocus();
    else cancel();
  }, { signal });
  firstItem.focus({ preventScroll: true });
  return () => { menu.hidden = true; };
}
```

Каждый вызов `bounds()` измеряет кнопку заново и возвращает снимок
`left, top, right, bottom, width, height` в CSS-пикселях окна. Если кнопка
скрыта, удалена или запрос утратил силу, результат равен `null`. При прокрутке,
изменении размеров или локали хост сам выбирает, обновлять позицию или закрыть
меню. В примере изменение размеров закрывает меню. Если хотите оставить его
открытым, измеряйте кнопку после обновления панелей в кадре отрисовки.
Не полагайтесь на CSS-классы, текст, значок или внутренние узлы UI.

Вызывайте `cancelAndFocus()` до скрытия немодального меню. Фокус вернётся
к кнопке без прокрутки, только пока фокус находится в `scope`, исходный
запрос действителен и восстановление позиции прошло синхронно. Возврат
происходит до уведомления хоста и очистки меню. Повторных попыток нет.
После закрытия, замены документа или уничтожения UI старый вызов не сможет
перевести фокус. Прежний `cancel()` сохраняет правила возврата в текст.

### Запросы и восстановление позиции

Mounted `hostRequests.capture({focusScope})` захватывает genuine SDK request,
exact bookmark, полный stamp/context и intent до ухода focus. Scope — connected
HTMLElement того же документа, вне editing root и не содержащий его. Hidden
scope можно создать заранее. Копия descriptor не получает authority.

`hostRequests.status()` проверяет общую доступность команд. Перед обновлением
меню можно передать в `hostRequests.status(request)` исходный объект запроса.
Проверка не расходует запрос. При замене документа редактор отзывает запросы,
даже если новые данные отклонены и версия документа осталась прежней.
После `await editor.replace(bytes)` вызовите `ui.refresh()` в `finally`, чтобы
закрыть меню с отозванным запросом. В Angular для этого есть `binding.refreshUi()`.
В Vanilla 1.6.0 оба способа открытия с параметром `ui` обновляют подключённую
панель автоматически после каждой попытки замены.

`complete(request, command, {focus:'native_result' | 'none'})` — одна terminal
попытка. Старый bookmark не восстанавливается перед SDK completion. Original
Submission/Ok/Refused/fatal/queued сохраняется; отдельный `focus` promise сообщает
restored/not_requested/not_restored. Возврат focus требует continuity исходного
native result и той же connected scope, всё ещё владеющей focus. Reentry, новые
tokens, внешний focus, replace/mode/destroy исключают focus theft.

`cancel` использует exact restore и default focus:true. Он не создаёт document
transaction, но может иметь штатные selection/history barrier эффекты. UI передаёт
focus:false, если focus уже забрал внешний control. Stale bookmark не разрешает
угадывать caret. `release` не отправляет команду и не меняет focus; true означает
ещё live/exact request, stale authority освобождается с false. Смена UI lease
использует этот live proof и исходные tokens, без hidden retry.

Requests отзываются при изменении intent/tokens/context/generation, реальном mode
transition, replace attempt, recovery/fatal/destroy. Pure reads/query сами не
устаревают. Selection40 bookmarks сохраняют прежние invalidation rules;
prospective result focus не оживляет старый bookmark. Mounted resources отдельно
показывают pending requests/focus continuations. SDK cap128 и shared bookmark
cap64 — разные ограничения.

## Geometry, CSP и проверки

`editor.geometry.read` измеряет `block`, `block_at_point` или текущую native
`selection` с exact stamp. Результат — immutable CSS-client rectangles/context/
target. Доступны genuine text_block/container/block_atom; clones, detached
objects и stale tokens получают typed refusal. Measurement в read-only/disabled
не даёт editing permission. Оно не меняет browser/native selection, focus,
scroll или history и получает свежий layout на каждом вызове.

`rects` сохраняют UA order; anchor/focus направлены по native range. Невозможный
anchor даёт geometry_unsupported; focus может быть null. `visible` означает
пересечение хотя бы одного fragment/caret с clip, не видимость всего выделения.
Пределы: 256rawrectangles,128distinct inspected ancestors,1024selected objects.
Heterogeneous clipping, transforms, CSS zoom, vertical writing, rounded clipping
и iframe могут быть unsupported. Page zoom измеряется в CSS coordinates.
### Размещение панелей

По умолчанию обе панели используют режим `auto`. Toolbar располагается рядом с видимым native selection/caret, когда над ним
или под ним достаточно места. Собственный flow box сохраняется, поэтому
позиционирование не сдвигает документ. При unsupported/busy/stale geometry,
невидимом выделении или нехватке места сохраняется исходный sticky/normal-flow
entry с теми же controls и Tab order. Geometry не предоставляет authority
для действия. Пока принадлежащий UI pointer gesture удерживает фактическую
`:active` кнопку, обычный refresh сохраняет положение toolbar/gutter до click.
Доступность обновляется независимо; отклонённый down не становится действием.
После click следующий существующий RAF возобновляет текущую geometry. Fatal/disposal
cleanup не задерживается; release вне UI допускает возобновление при следующем
обычном refresh без нового глобального pointer listener.
Stylesheet внешний; finite CSSOM positioning
проверяется под strict CSP, без unsafe-inline и переноса UA-style exception на UI.

В `createEditorUi` и в настройках `ui` Vanilla можно выбрать размещение
для каждой панели отдельно. Например, оставьте инструменты в строке формы,
а меню блока разрешите перемещать вслед за текущим блоком.

```ts
const ui = createEditorUi({
  editor, editorElement, slots, locale: 'ru', profile,
  placement: { toolbar: 'flow', gutter: 'auto' },
});
```

Для обеих панелей в раскрываемых инструментах главы задайте
`placement: { toolbar: 'flow', gutter: 'flow' }`. В режиме `flow` панель
занимает место в слоте хоста. UI не измеряет её якорь для размещения
и не записывает смещения. Toolbar также перестаёт прилипать к краю окна.
Размеры, сетку и закрепление шапки задаёт хост. Пропущенное поле сохраняет
`auto`. Настройки читаются при создании UI.

Определение блока под указателем, перетаскивание и меню команд по-прежнему
используют собственную геометрию. При смешанном размещении плавающая
панель инструментов учитывает границы соседних элементов, чтобы избежать
перекрытия. Команды, клавиатурная навигация и доступные имена сохраняются.

### Проверки

`npm run test:ui` выполняет frozen data check, actual native/packaged WASM semantic
vectors, controlled owner policy tests, declaration consumer и mounted
Chromium/WebKit/Firefox checks. Controlled faults/queues, реальные browser events
и installed input — отдельные evidence lanes. Installed Chrome/Safari RU/EN
проверяются на финальной source/build версии. WebKit не является Safari;
labels/axe не подтверждают real screen-reader acceptance. Delivery gates —
CONTRIBUTING; CI остаётся build-only.

Конечный [installed protocol](../contracts/ui/v1/installed-matrix.md) и
[его runner](../scripts/ui-native/README.md) разделяют физические действия,
подготовку через host API и наблюдение native-вызовов. Проверки input owner в
`test:ui:unit` используют процессы-заглушки; компиляция Swift/AppleScript и эти
тесты сами по себе не подтверждают ввод в установленном браузере.

## Optional slash/insertion picker — OSR-43

`UiProfile.slash?: UiSlashProfile` добавляет `textBlockTypes` и `choices`.
Choice содержит уникальный `id`, paired `label:{ru,en}`,
`keywords:{ru:string[],en:string[]}` и `command(captured, slash)`.
`slash` — `{range,literal}` из committed native text либо `null` для Add.
Профиль без поля сохраняет toolbar/insertions/moves42. Generic UI не
импортирует KWDJ/CMS и не проверяет семантику в TypeScript.

В SDK2 стандартный `createKwdjUiProfile` берёт 14 пунктов из
`kwdjSlashCandidatesV2`. Хост с собственными подписями может взять тот же
каталог или оставить `kwdjSlashCandidates` с исходными девятью пунктами.
Оба списка и `kwdjSlashTextBlockTypes` (абзац и заголовок) генерируются из Rust.
Короткие ID ниже можно передать в `insertions`. Полный ID пункта в меню
начинается с `org.klenwriter.kwdj/slash/`.

| ID | Подпись RU / EN | Куда встаёт каретка |
| --- | --- | --- |
| `table` | Таблица / Table | Первая ячейка данных в таблице 2×2 с пустыми заголовками |
| `verse` | Стих / Verse | Первая пустая строка нового стиха в документе `poetry` |
| `author-note` | Примечание автора / Author note | Абзац в `literary_block` вида `author_note` |
| `warning` | Предупреждение / Warning | Абзац в предупреждении вида `general` |
| `content-warning` | О содержании / Content warning | Абзац в предупреждении вида `content` |

Поиск учитывает подпись, ключевые слова и ID. Например, в английском
интерфейсе `/callout` находит примечание автора, в русском подойдёт `/заметка`.
Для команды `accept_slash` нужны точные `range`, `literal` и `target`.
«Добавить блок» при `null` вызывает `insert_block`. Редактор проверяет
доступность перед выполнением. В прозе у стиха будет причина отказа
`kwdj.command_poetry_unavailable`. Отказ сохраняет введённый запрос.
При успехе одна отмена возвращает запрос и выделение.

Выбор изображения и галереи ведёт хост. Если при подтверждении хост
вернёт `UiUnavailable`, меню покажет его сообщение и не отправит команду.

Начальный trigger — одиночный ordinary `insertText` `/` в начале блока либо
после ASCII space/tab. Slash/query уже входят в snapshots/recovery. Midword/URL,
multi-character paste, composition и ambiguous/stale origin не открывают меню.
До256 UTF-16 units включая `/`; ASCII whitespace закрывает query. Filtering —
substring по текущим labels/keywords/ID, fixed ASCII/Cyrillic case fold, без
normalization/fuzzy search. Exact document literal не изменяется поиском.

Focus остаётся в editor. Up/Down меняют active option, Enter выполняет один
native accept, Escape сохраняет текст, Tab закрывает и следует page order.
No-results/disabled Enter не создаёт paragraph. Native modifiers/Find не
перехватываются. Устаревший frame отказывает собственным Enter/Escape/Up/Down:
клавиша не становится обычной вставкой paragraph и не получает новую authority.
Committed query сохраняется; дальнейший RAF не возобновляет закрытый anchor.
«Добавить блок» открывает тот же каталог с позицией, захваченной перед
сменой фокуса. У исходных девяти пунктов после вставки остаётся блок
с копией атрибутов исходного блока. Для пяти новых пунктов сохраняются
непустые части текста по обе стороны. Если запрос занимал весь абзац
или заголовок, на его месте остаётся только выбранный блок.
Один Undo возвращает точный текст запроса и прежнее выделение.

`editor.read({kind:'text_window',stamp,before_utf16,after_utf16})` — ABI2 pure read.
До256 UTF-16 output,32768 cumulative decoded scalars,1024 node visits,
128 root-inclusive path nodes и256KiB conservative reply bound. Spans имеют
native IDs/source offsets и явные block/BR/atom/window boundaries. Reader не
копирует весь leaf/child array и не меняет native state/history/resources.
Long-tail caret использует cached end; слишком глубокий interior даёт явный
`text_window.source_scan_limit`. Это предел нового lexical read, не legacy42
Node reads. При отказе нет DOM/textContent fallback.

`inputObservations.subscribe` сообщает только завершённый свежий изменившийся
ordinary input с bounded native before-window witness. Composition-owned path
не становится ordinary по inputType/publication. Данные immutable, trust
сохраняется как наблюдение. UI callback делает bounded pure read и удерживает
один lexical seed; существующий RAF заново сверяет native tokens. Подписчик
не получает command/focus/selection authority. Максимум32 subscribers.

`popupPresentation.open` возвращает один owned handle для genuine outside
listbox/option. На textbox он владеет только haspopup/controls/active-descendant;
expanded принадлежит shared Add button. Dispose восстанавливает свои attrs,
сохраняя foreign edits. ARIA handle не является bookmark. Activation использует
genuine request42 и original Submission без recapture/replay.

При неподдерживаемой caret geometry меню остаётся привязано к entry/Add;
этот fallback не восстанавливает selection и не прокручивает документ.
Active-option scrolling меняет только scrollTop самого listbox с пересчётом
его локальных CSS units. Controlled CSS zoom и native browser zoom учитываются
как отдельные проверки; они не заменяют друг друга.

Контракты: [slash v1](../contracts/slash/v1/README.md) и отдельные
[source clarifications](../contracts/slash/v1.1/ordinary-presentation-coalescing.md).
`npm run test:slash` проверяет source/native/sealed/controlled lanes; browser
cases входят в `test:ui:browser`. Installed Chrome/Safari EN/RU, real AT и CMS
cutover имеют отдельное evidence. CMS49 включает query/accept/undo, Escape/Tab,
no-results/refusal, shared Add, stale result и composition suppression в
обязательный cutover checklist; эти сценарии не откладываются как polish.

Отдельная [installed43 matrix](../contracts/slash/installed-v1/freeze-decisions.md)
содержит20 фиксированных EN/RU строк на каждый установленный браузер.
[Runner43](../scripts/slash-native-acceptance.mjs) использует отдельные protocol/
helpers и прежние42 файлы не меняет. Native ACK, trusted DOM events, native
payload/history и cleanup сохраняются раздельно. Missing composition opportunity
остаётся UNOBSERVED; compile/stub/Playwright результаты не считаются installed PASS.

# DOM renderer и mounted SDK · OSR-39/40/41

`@klenwriter/editor-dom` создаёт одну редактируемую поверхность вокруг существующего
headless SDK2. Rust определяет документ, selection, IDs, команды, normalization и
history; DOM хранит только соответствие с текущим native view и ограниченный
provisional input. Контракт и независимые ожидаемые документы закреплены до кода
в [contracts/dom/v1](../contracts/dom/v1/README.md).
Selection/bookmarks, bounded edge autoscroll и минимальные plaintext copy/cut
описаны в [практическом руководстве](selection.md); их additive контракт —
[contracts/selection/v1](../contracts/selection/v1/README.md). Frozen basic39
контракт и его literals сохраняются.

[Composition owner](composition.md) добавляет bounded IME settlement и lossless
recovery; его новый browser/installed acceptance пока остаётся pending.

## Подключение

Подключите статический `@klenwriter/editor-dom/style.css` обычным stylesheet.
Передайте пустой HTMLElement с именем через aria-label/aria-labelledby, полностью
заданную конфигурацию существующего SDK2
и явный renderer catalog. Для KWDJ catalog экспортируется отдельным subpath:

```ts
import { mountEditor } from '@klenwriter/editor-dom';
import { kwdjBasicRenderers } from '@klenwriter/editor-kwdj/dom';

const mounted = mountEditor({
  element,
  editor: sdk2Configuration, // input + options, при необходимости loader/limits
  renderers: kwdjBasicRenderers,
  onRecovery(packet) { retainRecovery(packet); },
  onRefusal(failure) { showRefusal(failure.diagnostic.code); },
});
const ready = await mounted.ready;
if (ready.status === 'ready') {
  const stamp = mounted.capture();
  // Обычные stamped read/query/submit и SDK Submission сохраняют свои значения.
}
```

Готовность наступает после native admission, проверки build/profile/registry,
покрытия реальных узлов и первого согласованного render/selection boundary.
До неё поверхность не редактируется, а facade сохраняет свою копию input.
При неуспешном mount исходные байты доступны через ready recovery и originalInput().
После готовности originalInput() освобождается; это не сохранение dirty-документа.
Обычные snapshot/save/release остаются явными SDK-действиями.

Профильные options/registry/facts задаются по [SDK2](extensions.md); сам renderer
не создаёт профиль и не меняет frozen registry. Финальный устанавливаемый vanilla
alpha API остаётся OSR-65. Bootstrap-пакеты приватны и не предназначены для publish.

### Фокус и цвет темы

Рамка поля письма имеет ширину и отступ по 2 px. По умолчанию её цвет
`#767676`. Браузер может сохранять `:focus-visible` при наборе после
щелчка мышью. Чтобы изменить цвет рамки, задайте `--editor-focus-color`
на самом поле после подключения стилей пакета. Для примера ниже добавьте
класс `manuscript` элементу редактора.

```css
.manuscript.editor-surface {
  --editor-focus-color: #586a80;
}
```

Подберите цвет, который хорошо виден на фоне страницы при переходе по Tab.
Та же переменная задаёт цвет внутренней рамки выделенных ячеек таблицы.
В режиме системной контрастности (`forced-colors: active`) обе рамки
используют системный цвет `Highlight`.

## Режимы renderer

По умолчанию `mountEditor` использует `textRepresentation: 'auto'`,
`patchPolicy: 'stable-fragments'` и `layoutPolicy: 'full'`. Длинный лист может
содержать несколько соседних `Text` внутри тех же обёрток. Renderer ищет границу
после пробела в пределах 512 единиц UTF-16 и оставляет хвост целым, если безопасной
границы нет. Копирование, выделение и экспорт используют исходный текст и позиции
нативного листа.

Передайте одну опцию `textRepresentation: 'full'`, чтобы получить один `Text`
на лист и обычные reconciliation и layout. Явные `patchPolicy` и `layoutPolicy`
имеют приоритет. `stable-text` меняет затронутый диапазон `Text`, когда renderer
может подтвердить локальность правки. `stable-fragments` также может заменить
изменившиеся фрагменты, сохранив соседние узлы и текущий браузерный range.
`auto-blocks` включает containment для подходящих абзацев в совместимом scroll
container. При отсутствии поддержки сохраняется полный layout.

Режимы фиксируются при вызове `mountEditor`. Для переключения сохраните canonical
snapshot, вызовите `destroy()` и смонтируйте сохранённые байты с новыми опциями.

## Абзац и стих

В документе с профилем `poetry` штатные рендереры KWDJ 1.0.0 и 1.1.0
поддерживают `transform_block` в обе стороны. Хост передаёт команду
через `kwdjCommand`. Для проверки доступности и выполнения используйте одну
и ту же версию документа и выделения.

```ts
import { kwdjCommand } from '@klenwriter/editor-kwdj';
import type { MountedEditor } from '@klenwriter/editor-dom';

function transform(editor: MountedEditor, kind: 'poetry' | 'paragraph') {
  const stamp = editor.capture();
  if (!stamp) return;
  const command = kwdjCommand({ kind: 'transform_block', target: { kind } });
  const query = editor.query({ kind: 'query_command', stamp, command });
  if (query.status !== 'ok' || query.value.kind !== 'availability' || !query.value.available) return query;
  return editor.submit({ kind: 'command', stamp, command, history_hint: { kind: 'isolated' } });
}
```

Команда работает с первым по порядку корневым блоком выделения.
На границе после стиха она берёт следующий блок, если он есть.
Переносы абзаца становятся границами строк. При обратном преобразовании
получается по абзацу на строфу, строки разделены `hard_break`. Ведущие
пробелы, оформление, ссылки и идентификаторы справочных ссылок сохраняются.
Курсор встаёт в начало результата. Один Undo восстанавливает исходный блок
и выделение, включая все строфы. Для вставки пустого стиха в документе
`poetry` в SDK2 передайте `target: { kind: 'verse' }` в `insert_block`
или `accept_slash`. Каретка попадёт в первую строку. Поле `kind: 'poetry'`
остаётся целью преобразования. Произвольное содержимое стиха в целевой
объект вставки передать нельзя.

Если строка стиха имеет отступ или содержит внутренний перенос, в абзаце
нельзя восстановить исходную структуру строк. При запросе и при выполнении
хост получает `dom_refused` с `diagnostic.reason === 'lossy_transform'` и
идентификатором проблемного узла. Для автора подойдёт сообщение «Абзац
не сохранит отступы или переносы внутри строки. Сначала измените стих».
Увеличенный интервал между строфами и настройки выравнивания абзаца
отклоняет движок с кодом `kwdj.command_lossy_transform`.
[Прямой вызов SDK](command-parity.md#converting-paragraphs-and-verse)
сохраняет правила целевого формата.

При обёртывании `commandGate(request, inspect)` передавайте оба аргумента
исходной проверке. Необязательный `inspect()` читает модель текущего
выделения при совпадении версий. Доступ к строкам модели через `node(id)`
закрывается при выходе из проверки. Самостоятельная проверка формы запроса
без редактора не определяет доступность команды в конкретном документе.

## Покрытие и безопасное представление

KWDJ binding поддерживает `text`, `hard_break`, `paragraph`, `heading`,
`code_block`, `blockquote`, `bullet_list`, `ordered_list`, `list_item`,
`task_list`, `task_item`, `scene_break`, `media_image`, `literary_block`, `warning`,
`spoiler`, `disclosure`, `verse`, `verse_line`, `stanza_break`, `table`,
`table_row`, `table_header` и `table_cell`.
Девять marks включают strong, emphasis, strike, code, subscript, superscript,
text_color, highlight и link. Настройка изображений приведена ниже. Литературный контейнер имеет доступное
имя по виду блока и сохраняет дочерние узлы. Предупреждение использует `label`
или стандартное имя своего вида. Спойлер и раскрываемый блок используют свой
`label` как доступное имя группы и сохраняют дочернее содержимое. Для
метки из одних пробелов используется стандартное доступное имя, а исходная
метка сохраняется при экспорте. Переносы строф сохраняют `blank_lines`,
а `verse_line.attrs.indent` задаёт видимый отступ от 1 до 8 шагов по `2ch`.
Статические селекторы задают отступ без типизированного CSS `attr()`.
Для разрыва строфы DOM передаёт в CSS через `--kw-stanza-lines` только
проверенное положительное число строк. Высота равна `blank_lines` высотам
строки с верхней границей в одну высоту окна. В KWDJ сохраняется исходное число.
Таблицы используют `table`, `tr`, `th` и `td`, сохраняют
принятые `rowspan`, `colspan` и выравнивание ячеек. Справочная ссылка `reference_link`
отображается как текст с сохранением идентификатора. Для создания ссылки
выделите имя и вызовите [`runKwdjReferencePicker`](command-parity.md#manual-references)
из `@klenwriter/editor-kwdj/dom`. Хост ищет сущность в текущей вселенной,
проверяет права и возвращает её UUID. Для нового UUID задайте при монтировании
`authorizeReferenceIdentity` и свяжите разрешение с сигналом конкретного запроса.
В документе меняется только выделенный фрагмент. Отмена диалога и запоздалый
ответ после смены выделения оставляют текст и историю без изменений.
Для остальных доменных
блоков требуются отдельные renderers. Неизвестные
типы, marks и attrs дают явный отказ.

Native build-time producer проверяет полный inventory из реальных публичных
registrations/FrozenRegistry; digest не заменяет проверку покрытия. Generic DOM
не импортирует KWDJ. Независимый [Notes D0](../examples/notes-extension/dom.mjs)
использует тот же adapter, сохраняет title/tags и не получает renderers Notes D1.

Все элементы/атрибуты/классы ограничены фиксированной политикой. Текст создаётся
через Text, никогда через HTML. Цвета задаются статическими классами. Источником URL изображения служит функция приложения-хоста. Представление link ограничено http(s) и одиночным
root-relative path. Значения вне этой policy отказываются, не исправляются молча.
Ordered start0 сохраняется. HTML-представление start ограничено2147483647;
больший валидный native u64 не округляется. Если native structural normalization
порождает такое значение после commit, результат SDK остаётся Ok, lifecycle
становится recoveryRequired, onRefusal помечает alreadyPublished. Native документ
остаётся доступен для read и явного snapshot/save/release. Это не atomic refusal
и не обещание полного представления каждого native числового значения.

Закрытый command gate проверяет полный payload, targets, marks и stored marks.
Новые recipes/registry compositions требуют нового явного binding. Он проверяет
UI-покрытие, а семантическую допустимость и лимиты по-прежнему решает Rust.

### Изображения на холсте KWDJ

Приложение передаёт синхронную функцию поиска URL по `media_asset_id` при создании каталога.
Для обычного профиля используйте `createKwdjRenderers`, для профиля с типографикой — `createKwdjTypingRenderers`.

```ts
import { createKwdjTypingRenderers } from '@klenwriter/editor-kwdj/dom';

const renderers = createKwdjTypingRenderers({
  resolveMediaImageUrl: assetId => assetUrls.get(assetId),
});
```

`assetUrls` — карта адресов приложения. Передайте `renderers` в параметры монтирования редактора.
Функция возвращает абсолютный URL с `https://`, относительный путь или `null` / `undefined` для неизвестного ID.
Редактор разрешает относительный путь по базовому URL страницы и проверяет совпадение origin.
Адреса вида `//host/path`, абсолютный HTTP и другие схемы дают заглушку.
Политика CSP приложения должна разрешать нужный источник в `img-src`.

Изображение получает альтернативный текст из `alt`. У декоративного изображения он пустой.
Классы холста сохраняют ширину и расположение для `none`, `center` и `wide`.
Если адрес отсутствует или загрузка завершилась ошибкой, редактор показывает CSS-заглушку
с прежним доступным именем. `kwdjBasicRenderers` и `createKwdjTypingRenderers()` показывают
привычные заглушки. Подпись остаётся редактируемым абзацем. URL используется только
при показе, канонический документ KWDJ v1 сохраняет ID и авторские атрибуты.

## Input, selection и восстановление

Cancelable обычный input предотвращает browser default и вызывает native команду
синхронно. Native KWDJ DeleteBackward — command16: предыдущий pinned EGC через
соседние стили или совместимый paragraph/heading join. Noncollapsed Backspace/Delete
вызывает command17 DeleteSelection; collapsed Backspace сохраняет command16.
Before-history содержит исходный selection. SDK1/2 получают одинаковый закрытый
KWDJ DTO; новый mounted SDK2 read selection_text возвращает bounded native plaintext
projection. Старые payload/edit vectors сохранены, persisted schema не меняется.

Noncancelable text/split/join сопоставляется с ограниченным affected DOM region и
публикуется через native команду. Клонированный HTML id не даёт model identity.
Максимумы observation:8 blocks,131072 nodes, depth128,2097152 UTF16 units,
4096 mutation records; более строгие native/transport лимиты сохраняются.
Сначала проверяется бюджет, затем копируются данные. За лимитом actual DOM
сохраняется целиком и передаётся владельцу, без заявления полного захвата.

Узлы имеют собственные document-unique DOM IDs и WeakMap authority. Unaffected
DOM objects сохраняются при обычных patches; native undo/redo восстанавливает
исторические model IDs. Новое поколение replacement получает новые mappings.
Empty-block BR — только placeholder. Native selection сохраняет direction/affinity;
суррогатная середина не округляется. Публичные ошибки native positions остаются
position.invalid с исходными code/path/category; JS не сегментирует EGC.

После обычного ввода текста или Enter браузер может оставить строку за краем
окна, поскольку редактор отменяет стандартное действие `beforeinput`. После
успешной синхронной правки адаптер показывает строку каретки во вложенных
областях прокрутки и в окне. Уже видимая строка остаётся на месте.
Прокрутка при чтении и изменение размера окна сами по себе каретку не возвращают.

Если панель приложения закрывает часть текста, задайте на соответствующем
контейнере `scroll-padding-block-start` или `scroll-padding-block-end`
в пикселях или процентах. Для прокрутки страницы эти свойства задаются на
`html`. Адаптер дополнительно проверяет перекрытие в точке ввода верхними
панелями `sticky` и `fixed`. Прозрачные для указателя панели
(`pointer-events: none`) требуют явного отступа.

Перед удалением выбранного пустого text block renderer может перенести DOM range
на текущий native `event.selection_after`, если оба endpoint уже соответствуют
одному неизменившемуся owned Text. Проверяются connected topology, ancestors,
identity и presentation; перенос происходит до первой структурной DOM mutation.
Child/edge/new targets и provisional/composing используют обычный final restore.
Native affinity сохраняется. Этот порядок DOM patch не добавляет SDK submit,
document event или history unit; final selection restore остаётся обязательным.

При непосредственном keyboard Tab entry из внешнего host control в mounted host
адаптер восстанавливает **текущий** native selection до синхронизации browser reset.
Один focus-return не меняет native stamp, документ, history или identities; после
редактирования используется текущая каретка, а не начальная позиция mount.
Это узкий keyboard-entry guard с проверками lifecycle/busy/provisional/composing,
не перехват намеренного pointer selection. SelectionOwner теперь также обслуживает
owned keyboard/pointer selection, явные bookmarks и bidirectional edge autoscroll;
точные правила stale/focus/visibility и ресурсы приведены в [selection guide](selection.md).

Активный composing subtree защищён. Совместимое редактирование другой области
проверяет, что защищённые objects/rows не меняются; конфликт явно отказывается.
В исходном basic39 unresolved input после compositionend сохранялся без settlement.
OSR-41 добавляет [composition owner](composition.md): bounded stable observation,
один existing native InsertText с isolated history, duplicate/tail guards и
явное retained recovery. Новый протокол не превращает end.data в authority и не
утверждает уже выполненную browser/installed приёмку.

`destroy()` сначала сохраняет bounded original/provisional input либо actual DOM
reference при overflow, блокирует мутации и возвращает typed receipt с настоящим
SDK destroy Submission. Callback вызывается синхронно вне native borrow; его throw
не лишает receipt восстановления. Callback и receipt имеют разные копии бинарных
данных. Повторный destroy возвращает тот же receipt. При retained_dom actual subtree
не очищается. Владение этим reference передано host; его дальнейшие изменения
принадлежат host. Recovery не заменяет явное сохранение committed dirty-документа.

## Поля spoiler и disclosure

KWDJ host может подключить отдельный однострочный input через
`bindKwdjContainerLabel({ editor, editorElement, input, node })` из
`@klenwriter/editor-kwdj/dom`. Передайте исходный mounted element после ready,
текущий ID spoiler или disclosure и связанный с доступным именем `input[type=text]`
в том же документе, вне editing root. Порядок полей и оформление относятся к host.
Вызовите возвращённую функцию перед удалением поля или уничтожением editor.
Для labels с CR/LF поле не подключается, и SDK сохраняет их как исходный текст.
Если такой label появляется в текущем документе или replace создаёт новое поколение,
старый binding отсоединяется. Для нового ID подключите поле заново.

Поле получает принятое значение label из native. Обычный ввод отправляет один
`set_container_label` через scoped host request. Композиция использует запрос,
захваченный в её начале. Если документ изменился раньше завершения ввода,
поле возвращается к принятому значению. Tab связывает label, тело и
следующий блок с обратным переходом. При вложенных полях маршрут сохраняет
метку, с которой он начался. Стрелки переводят каретку через границы,
а внутри текста сохраняют браузерное поведение. После локального маршрута
Tab продолжает обычный порядок фокуса. История документа остаётся в native.

## Modes и замена документа

`setInteractionMode('editable'|'readOnly'|'disabled')` меняет UI guard без remount,
новых IDs или history reset. Native read_only нельзя повысить до editable.
Read-only оставляет текст для выделения/copy/Find. Disabled убирает editing focus,
а host recovery controls остаются достижимы. На изначально editable Session host
programmatic submit разрешён при действующих native/capability/composition guards.

`replace(input)` выполняет временную реальную SDK2 admission и renderer preflight
с owned options/facts/limits/registry, освобождает временный Session на каждом пути
и повторно проверяет capture/context перед настоящим remount. При pending native
работе, reentrant forwarding/delivery или второй replace возвращает dom.busy;
DOM не добавляет очередь или retry. Смена composition/capture даёт явный отказ.
Успех меняет generation и сбрасывает history/maps/events/saved baseline, затем
выполняет один полный render: native remount не создаёт обычного document event.
Native selection `null` очищает браузерные ranges внутри этого host; выделение
другого mounted instance или host control сохраняется.
Отказ до публикации оставляет прежний Session и DOM. Факты/profile/registry меняются
через нового owner и admission, а не replace или скрытый update_facts.

У `replace(input)` различаются следующие отказы.

* `dom.invalid_options` означает, что аргумент не удалось принять как ограниченный по размеру `Uint8Array`. Код `dom.invalid_utf8` указывает на повреждённую кодировку байтов.
* При корректном UTF-8 результат проверки JSON и профиля возвращается в ответе SDK. Код и путь диагностики сохраняются. Отказы рендерера сохраняют собственные коды.
* `dom.replace_failed` с `publication: 'none'` означает неожиданный сбой подготовки. Старая сессия доступна. Исходные байты принятого аргумента можно получить через `originalInput()` до следующей замены.
* Если перемонтирование выбросило исключение, `dom.recovery_required` с `publication: 'unknown'` запрещает автоматический повтор. После подтверждённой публикации сбой отражения в DOM приходит в `onRefusal` с `alreadyPublished`, а метод возвращает исходный результат SDK. При `fatal` основной сессии ввод отключается, хост получает исходную диагностику. Сохраните пакет из `destroy()` и восстановите сессию из проверенных данных.

Если адаптер отклонил собственные параметры до вызова `mountEditor`,
`refuseInvalidMount()` из `@klenwriter/editor-dom` создаёт дескриптор с уже
разрешённым `ready` и отказом `dom.invalid_options` на этапе `mount`.
Он не принимает параметры, не занимает DOM-элемент и не запускает SDK.
К нему применим обычный `destroy()`.

## Проверки

`npm run test:dom` использует настоящие built packages/WASM, строгий CSP и literals
T01–T12 в Chromium/WebKit/Firefox, сохраняет native rows, canonical, events,
DOM selection, IDs и resources в artifacts/dom. Это измерения automated engines.
Installed Chrome/Safari RU/EN input и keyboard/focus имеют отдельные traces и
точные версии; WebKit не доказывает Safari. Firefox experimental, ошибки harness
не превращаются в skip. Playwright Firefox `keyboard.insertText('я')` в измеренном
engine проходил через composition events: historical basic39 сохранял этот символ
в provisional DOM и recovery receipt, оставляя committed state неизменным.
Этот historical preservation oracle не доказывает ordinary RU commit или новое
IME settlement41; исходные expectations и observation сохраняют свой scope.
Fixture CSP разрешает только точный local `/favicon.ico` с ответом204 для
автоматического запроса браузера; default/script/style ограничения и проверка
отсутствия CSP violations сохраняются. `npm run test:selection` добавляет отдельные
native/WASM, controlled controller/platform и mounted selection cases; наличие
реализации не заменяет фактическое acceptance evidence. `npm run test:composition`
добавляет отдельные native/WASM, controlled owner/transport и mounted composition
lanes; новый installed41 протокол и статус описаны в [composition guide](composition.md).
IME41/clipboard47/domain50/security67/alpha65 сохраняют соответствующие acceptance
gates. CI остаётся build-only;
обязательные проверки выполняются локально на точной поставляемой ревизии.

### Installed native input на macOS

Ниже сохранён basic39 foundation protocol. Расширение installed Chrome/Safari EN/RU
протокола для selection40 (в том числе held drag и OS clipboard readback) требует
отдельной проверки; эти команды сами по себе не утверждают покрытие selection40.

После локального pre-send gate используйте pinned Node 24.22.0, установленные Chrome и
Safari и уже выданные macOS Automation/Accessibility grants. Для первоначального
Safari bootstrap нужен JavaScript from Apple Events. Скрипты не меняют настройки.
Каждому запуску нужен новый абсолютный output path вне checkout; исходники должны
быть committed и чистыми, built packages/WASM — соответствовать этому SHA.
Один localhost fixture server занимает 127.0.0.1:4174; запускайте браузеры последовательно.

Для Chrome запустите обычный fixture server, затем в другом Terminal:

```sh
node scripts/workspace-server.mjs
```

```sh
node scripts/dom-native-acceptance.mjs --browser chrome --output /tmp/editor-chrome-001/chrome.json
```

Остановите обычный server перед Safari. Его отдельный opt-in server создаёт
свежие nonce/title/config и ограниченный same-origin command/result канал:

```sh
node scripts/dom-native/server.mjs --directory /tmp/editor-safari-001
```

В другом Terminal выполните:

```sh
node scripts/dom-native-acceptance.mjs --browser safari --output /tmp/editor-safari-001/safari.json --broker /tmp/editor-safari-001/config.json
```

Apple Events создаёт и bootstrap-ит одно обычное Safari окно. Дальнейшие fixture
команды используют HTTP; реальные клавиши отправляет System Events. Перед каждой
клавишей новый page guard подтверждает URL/title, connected mounted host, focus
и точный target. System Events немедленно проверяет уникальный nonce title
foreground-окна. Срок guard ограничивает весь процесс отправки; неизвестный исход
прекращает дальнейший ввод и сохраняется как `may_have_sent`.

Канал допускает только закрытые fixture методы и один неподтверждённый request.
Page отмечает request ID до выполнения; потеря ответа не повторяет native команду.
Сохранённый результат остаётся до явного acknowledgement. Ограничены число команд,
байты запросов/ответов/logs, polling и абсолютные deadlines; обычный server сохраняет
свои routes/CSP. Эти endpoints существуют только у явно запущенного native server.

Обе локали должны пройти 8 checkpoints: focus, typing, split/join, public-host
undo/redo, delete-last и focus-return. Receipt сохраняет exact canonical/native
selection/revision/history/IDs, trusted UA trace и actual System Events exits.
Отмена cancelable beforeinput проверяется в document bubble; capture-listener
microtask имеет отдельное точное имя и не считается post-dispatch наблюдением.
Public-host undo/redo не является keyboard-shortcut proof.

В сфокусированном editable editor исходный trusted `KeyZ` с Ctrl либо Meta
отменяет одну native history unit; Shift выполняет Redo. Physical code сохраняет
shortcut при RU/EN layout. DOM owner отменяет UA default и отправляет обычный
stamped history request в Rust, без JavaScript-семантики Undo. Read-only, busy и
composition guards не допускают UA edit или native history submission. Чужой
focus, уже отменённое событие и untrusted key не перехватываются. UI handle вне
редактора сохраняет прежнюю focus/shortcut boundary.

Каждый новый trusted nonrepeat keydown KeyZ исполняется один раз, даже если Safari
не прислал keyup после предыдущего нажатия. Repeat keydown и matching history
beforeinput echo не создают вторую native операцию; новый nonrepeat keydown
обновляет направление этого конечного fence. Matching keyup, новый input, pointer
gesture, blur или destroy освобождают fence; самостоятельный history beforeinput
после keyup сохраняет прежний путь. Неподходящее направление
beforeinput не считается echo. Noncancelable echo не объявляется отменённым:
native повтор не выполняется, unexpected DOM остаётся за mutation/recovery owner.
Настоящие keyboard regressions используют клавиши Playwright на packaged WASM;
отдельные controlled duplicate-event tests не называются OS/native input proof.

Safari cleanup отправляет один guarded CmdW только текущей fixture-вкладке и
проверяет исчезновение её уникального AX title. Native zero resources подтверждает
отдельный `finish`, а не закрытие вкладки. Исходная input source восстанавливается
в finally. До и после запуска проверяются HEAD, чистый tracked tree, source/dist и
broker-config hashes. Любая ошибка assertions, ресурсов, cleanup, восстановления
раскладки или source identity оставляет итог FAILED/NOT_RUN. Остановите server
после получения receipt; config и raw broker/client logs сохраняйте вместе с ним.

## Профиль для подписи таблицы

В SDK2 выберите `profile_version: '1.1.0'` и базовое расширение `1.1.0`.
Определение реестра и DOM-каталог должны соответствовать этому профилю.

```ts
import registry from '@klenwriter/editor-kwdj/registry-1.1.json' with { type: 'json' };
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';

const renderers = createKwdjRenderers({ profileVersion: '1.1.0' });
const profile = renderers.definition.binding.profile;
const registry_json = JSON.stringify(registry);
```

Для редактора с типографикой передайте ту же опцию в `createKwdjTypingRenderers`
и добавьте `{ id: 'org.klenwriter.kwdj/typing-rules', version: '1.0.0' }` в
`selected_extensions` копии реестра. Передайте `profile` и `registry_json`
в настройки `createEditor`. Вызовы без `profileVersion` используют исходный
профиль `1.0.0` и прежний `@klenwriter/editor-kwdj/registry.json`. Хост может
задать `resolveMediaImageUrl` в обоих профилях.

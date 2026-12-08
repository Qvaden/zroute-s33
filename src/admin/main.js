/**
 * АДМИН-ПАНЕЛЬ.
 *
 * Отдельная точка входа, а не раздел сайта. Причины две: посетитель не должен
 * грузить код панели, и попасть в неё случайно из меню тоже не должен.
 *
 * ПОЧЕМУ ВЕРСИЯ СТОИТ ТОЛЬКО НАД ЭТИМ ФАЙЛОМ, А У ИМПОРТОВ НИЖЕ ЕЁ НЕТ.
 *
 * Раньше номер носила каждая связь панели: страница обновляется, а браузер
 * берёт вложенный модуль из кэша и вызывает функцию, которой в старом файле
 * нет. Однажды это стоило поломки обзора: код на диске правильный, а в
 * браузере «Cannot read properties of undefined (reading fullName)».
 *
 * Номер в адресе лечит, но ставили его только первым связям. Дальше граф шёл
 * без версий, и один файл начинали просить двумя адресами — а для браузера
 * это два разных файла. У панели дублировались `draft.js` и `store.js`, то
 * есть черновик, записанный одной копией, вторая не видела.
 *
 * Сейчас свежесть держит не адрес, а заголовок хостинга: модули отдаются с
 * `max-age=0`, и браузер обязан перепроверить файл, а не брать его молча.
 * Версия остаётся над входом — только чтобы документ и входной модуль не
 * разминулись в кэше CDN. Правило сторожит обход графа в тестах: у каждого
 * файла на страницу ровно один адрес.
 *
 * ТРИ ПРАВИЛА ПУБЛИКАЦИИ, которые здесь соблюдаются буквально:
 *
 * 1. Каждое нажатие сразу в черновик. Кнопки «сохранить» нет, потому что
 *    забыть её нажать — самый частый способ потерять полчаса работы.
 * 2. Перед записью данные проходят валидатор сайта. Панель физически
 *    не может опубликовать то, на чём сайт откроется пустым.
 * 3. В базу уходит только разница. Отправлять всё целиком значило бы
 *    затирать работу второго редактора, который в это же время вносит
 *    другую неделю.
 */
import { CONFIG } from '../../config.js';
import { esc, plural } from '../ui/helpers.js';
import { trapDialog, releaseDialog, focusFirstIn } from '../ui/dialog-focus.js';
import { mapDataset } from '../data/adapters/_map.js';
import { byWeekStartDesc, findCurrentWeek } from '../data/week-order.js';
import { validateDataset } from '../data/contract.js';
import {
  computeStandings,
  computeWeekSummary,
  computeMovers,
  weeksUpToLastData,
} from '../logic/standings.js';
import { renderHome } from '../pages/home.js';
/*
  ВХОД И ХРАНИЛИЩЕ ПАНЕЛИ ПОСЛЕ ПЕРЕЕЗДА С GITHUB.

  Здесь стояли auth.js (токен GitHub) и repo.js (запись в репозиторий). Теперь
  учётная запись общая с форумом, а данные лежат в базе:

    db/account.js   — кто вошёл и что ему можно;
    admin/store.js  — единственное место, которое пишет данные сайта;
    admin/publish.js — что именно изменилось (в базу уходит только разница).

  repo.js оставлен в проекте до конца переезда: пока история не перенесена
  и не проверена, возможность прочитать старый data/live.json через API
  GitHub — единственный путь назад. Панель его не использует.
*/
import {
  currentAccount, signIn, signOut, canModerate, canManagePeople, isConfigured,
} from '../db/account.js';
import {
  readDataset, recentChanges, uploadPhoto, setModerator, nextAllianceNumber,
  listPromoCodes, createPromoCode, updatePromoCode, deletePromoCode,
} from './store.js';
/*
  ЦЕЛЬ ПАНЕЛИ — КАКОЙ СЕРВЕР ОНА ПРАВИТ.

  Число спрашивают у одного места все, кому оно нужно: чтение набора, каждая
  запись, пути фотографий и папки черновиков. Сервер один — из `config.js`;
  ряд выбора у панели был и убран вместе с выбором сервера на сайте. Право при
  этом держит база (`site_can_edit_server`), и панель читает карту ролей, чтобы
  не давать человеку заполнять неделю, куда его не пустят.
*/
import {
  adoptRights, canEditSite, forgetRights, panelServer, rightsRead,
} from './target.js';
import { diffDataset, applyChanges, describeChanges } from './publish.js';
import { roleLabel } from '../forum/roles.js';
import { prepareImage, uploadPath } from './image.js';
import {
  applyMarks,
  applyEvents,
  applyAlliances,
  marksFromRaw,
  diffMarks,
  eventsFromRaw,
  eventsDiff,
  eventProblems,
  blankEvent,
  nextEventId,
  nextWeek,
  alliancesFromRaw,
  alliancesDiff,
  allianceProblems,
  allianceResultsCount,
  blankAlliance,
  nextAllianceId,
  textsFromRaw,
  applyTexts,
} from './edit.js';
import {
  getDraft,
  saveDraft,
  dropDraft,
  draftSavedAt,
  pruneAllianceFromDrafts,
  getEventsDraft,
  saveEventsDraft,
  dropEventsDraft,
  eventsDraftSavedAt,
  getAlliancesDraft,
  saveAlliancesDraft,
  dropAlliancesDraft,
  alliancesDraftSavedAt,
  getTextsDraft,
  saveTextsDraft,
  dropTextsDraft,
} from './draft.js';
import { renderShell } from './shell.js';
import { renderLogin } from './login.js';
import { renderOverview } from './screens/overview.js';
import { renderWeek, describe } from './screens/week.js';
import { renderAlliances } from './screens/alliances.js';
import { renderEvents } from './screens/events.js';
import { renderGuideRoles, guideFromTexts } from './screens/guide-roles.js';
import { serializeGuidePage, blankGuideRole } from '../logic/guide-roles.js';
import { PRESIDENT_BOARD_KEY, presidentBoardFromTexts, serializePresidentBoard } from '../logic/president-board.js';
import { renderQuarter } from './screens/quarter.js';
import { renderPresident } from './screens/president.js';
import { renderPlayers, renderSectionMuteRows, renderRepGrantRows } from './screens/players.js';
import { renderModeration } from './screens/moderation.js';
import { renderChatsAdmin } from './screens/chats.js';
import { renderPromocodesAdmin, blankPromoCode } from './screens/promocodes.js';
import { forum, forumReady } from '../forum/index.js';
import { deletionReason, categoryLabel } from '../forum/rules.js';

const SCREENS = [
  { id: 'overview', label: 'Обзор', render: renderOverview },
  { id: 'week', label: 'Неделя', render: renderWeek },
  { id: 'quarter', label: 'Кварт', render: renderQuarter },
  { id: 'alliances', label: 'Альянсы', render: renderAlliances },
  { id: 'events', label: 'Хронология', render: renderEvents },
  { id: 'guidePage', label: 'Малым алам', render: renderGuideRoles },
  { id: 'president', label: 'Президент', render: renderPresident },
  /*
    Два экрана форума. Они стоят особняком от всех остальных: те правят
    data/live.json через GitHub, а эти разговаривают с базой форума. Токен
    GitHub над форумом не властен вообще — права там проверяет сама база.
  */
  { id: 'moderation', label: 'Жалобы', render: renderModeration, need: 'moderate' },
  { id: 'players', label: 'Игроки', render: renderPlayers, need: 'moderate' },
  { id: 'chats', label: 'Чаты', render: renderChatsAdmin, need: 'moderate' },
  { id: 'promocodes', label: 'Промокоды', render: renderPromocodesAdmin },
];

/*
  Кто какие экраны видит.

  Меню панели показывало ВСЕ вкладки любому вошедшему, и вкладка без права
  вела в пустоту: человек вправе читать, но не вправе менять — а экран
  молчал про это или отвечал отказом базы. Право, которого нет, не
  показывается пунктом меню.

  Форумные экраны (Жалобы, Игроки, Чаты) читает и меняет модерация — это
  forum_is_staff() в базе. Остальные экраны открыты любому, кто вошёл: читать
  итоги, альянсы и летопись может и редактор без права публикации.
*/
function visibleScreens() {
  const staff = canModerate(account);
  return SCREENS.filter((s) => !s.need || s.need === 'moderate' || staff);
}

const root = document.getElementById('admin');

let adminTheme = 'dark';

function applyAdminTheme(theme) {
  adminTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', adminTheme);
  try { localStorage.setItem('s33-theme', adminTheme); } catch (_) {}
}

try { applyAdminTheme(localStorage.getItem('s33-theme')); } catch (_) { applyAdminTheme('dark'); }

/** @type {any} */
let view = null;

function parseHash() {
  const [id, param] = location.hash.replace(/^#\/?/, '').split('/');
  return { id: id || 'overview', param: param ? decodeURIComponent(param) : null };
}

/**
 * Какую неделю показывать.
 *
 * Порядок предпочтений выстроен по цене ошибки, а не по удобству кода:
 *
 * 1. Неделя из адреса — человек попросил явно.
 * 2. Неделя с незаконченным черновиком. Потерять начатый ввод хуже всего,
 *    поэтому он перебивает даже «сегодня».
 * 3. Неделя, которая идёт сейчас. Раньше здесь стояла последняя ЗАВЕДЁННАЯ,
 *    и панель открывалась на неделе из будущего: недели заводят на месяц
 *    вперёд, а человек вносил результаты туда, куда его привели.
 */
function pickWeek(param) {
  const weeks = [...view.data.weeks].sort(byWeekStartDesc);
  if (!weeks.length) return null;

  const asked = weeks.find((w) => w.id === param);
  if (asked) return asked;

  const withDraft = weeks.find((w) => getDraft(w.id));
  if (withDraft) return withDraft;

  return findCurrentWeek(weeks) ?? weeks[0];
}

/** Какой экран отрисован сейчас — чтобы скроллить наверх только при смене. */
let lastScreenId = null;

/**
 * Есть ли право писать данные сайта.
 *
 * Два признака, а не один: право без прочитанной карты — это «ещё не знаем»,
 * а прочитанная карта без права — «человека не пустят». `panelServer()` без
 * сервера сайта бросает ошибку, поэтому сначала короткий `rightsRead()`.
 */
function mayEdit() {
  return rightsRead() && canEditSite(account);
}

function render() {
  if (!view) return;
  const { id, param } = parseHash();
  const screen = SCREENS.find((s) => s.id === id) ?? SCREENS[0];
  const screenChanged = screen.id !== lastScreenId;
  lastScreenId = screen.id;

  /*
    Прямой адрес недоступного экрана — не повод показывать его.

    Пункт меню модератору без права не выводится, но адрес можно вписать
    руками или оставить ссылку из чужого браузера. Тогда человек попадал на
    пустую вкладку, а отказ приходил только после нажатия кнопки. Здесь
    экран не показывается вовсе, и панель говорит, куда человек попал и
    куда ему можно.
  */
  const allowed = visibleScreens().some((s) => s.id === screen.id);
  if (!allowed) {
    const first = visibleScreens()[0] ?? SCREENS[0];
    root.innerHTML = renderShell({
      screens: visibleScreens(),
      activeId: first.id,
      inner: `
        <section class="panel error">
          <h1 class="adm-h1">Этот раздел вам не открыт</h1>
          <p class="adm-lead">
            Раздел «${esc(SCREENS.find((s) => s.id === screen.id)?.label ?? '—')}»
            читает и меняет модерация форума. Вы вошли как
            <b>${esc(account?.nick ?? '—')}</b> (${esc(roleLabel(account))}) —
            этого права у вас нет.
          </p>
          <div class="adm-actions">
            <a class="adm-btn adm-btn--primary" href="#/${first.id}">К доступным разделам</a>
          </div>
        </section>`,
      login: account?.nick ?? '',
      role: roleLabel(account),
      /*
        Публиковать здесь нечего: раздел закрыт. Право на публикацию панель
        спрашивает в одном месте (mayEdit), и второй вызов означал бы
        «спросили дважды» — а ответ здесь был бы тот же.
      */
      canPush: false,
      server: panelServer(),
      theme: adminTheme,
    });
    return;
  }
  // Неделя — единственный экран с состоянием, поэтому оно готовится здесь,
  // а сам экран остаётся чистой функцией от данных.
  if (screen.id === 'week') {
    const week = pickWeek(param);

    view.weekId = week?.id ?? null;
    view.marks = week
      ? sanitizeWeekMarks(view.raw, week.id, getDraft(week.id)) ?? marksFromRaw(view.raw, week.id)
      : {};
    view.draftSaved = week ? draftSavedAt(week.id) : null;
    view.canPush = mayEdit();
  }

  if (screen.id === 'events') {
    // Черновик летописи живёт списком целиком — правят её пачкой, а не по полю.
    view.events = view.events ?? getEventsDraft() ?? eventsFromRaw(view.raw);
    view.eventsSaved = eventsDraftSavedAt();
    view.canPush = mayEdit();
  }

  if (screen.id === 'alliances') {
    // Тот же приём, что и у летописи: черновик — весь список альянсов целиком.
    view.alliances = view.alliances ?? getAlliancesDraft() ?? alliancesFromRaw(view.raw);
    view.alliancesSaved = alliancesDraftSavedAt();
    view.canPush = mayEdit();
  }

  if (screen.id === 'guidePage' || screen.id === 'president') {
    view.texts = view.texts ?? getTextsDraft() ?? textsFromRaw(view.raw);
    view.canPush = mayEdit();
  }
  if (screen.id === 'guidePage') {
    view.guideDraft = view.guideDraft ?? guideFromTexts(view.texts);
  }
  if (screen.id === 'president') {
    view.presidentDraft = view.presidentDraft ?? presidentBoardFromTexts(view.texts);
  }

  /*
    Экраны форума догружают своё сами: список игроков и жалобы лежат в базе,
    а не в data/live.json. Ждать их при каждой отрисовке нельзя — тогда любой
    переход по панели упирался бы в запрос к форуму, включая экраны, которые
    к форуму отношения не имеют.
  */
  if (screen.id === 'players' || screen.id === 'moderation' || screen.id === 'chats') {
    loadForumScreen(screen.id);
  }
  if (screen.id === 'promocodes') loadPromoScreen();

  const alliancesDraftList = getAlliancesDraft();
  const alliancesPendingDiff = alliancesDraftList ? alliancesDiff(view.raw, alliancesDraftList) : null;
  view.alliancesPendingDiff = alliancesPendingDiff?.total > 0 ? alliancesPendingDiff : null;
  const alliancesDraft = Boolean(view.alliancesPendingDiff);

  root.innerHTML = renderShell({
    screens: visibleScreens(),
    activeId: screen.id,
    inner: screen.render(view, param),
    login: account?.nick ?? '',
    /*
      Раньше рядом с логином показывался хвост токена — чтобы человек убедился,
      что вошёл тем токеном, которым думал. Токенов больше нет, а полезный
      вопрос остался: «какими правами я сейчас работаю». Подпись роли отвечает
      на него прямо, и словарь для неё один на сайт и панель (forum/roles.js).
    */
    role: roleLabel(account),
    canPush: mayEdit(),
    /*
      Номер сервера в бренде: он один, и это сервер сайта из config.js — тот же
      набор, чьи строки человек видит на экранах.
    */
    server: view.server,
    weekIds: view.data.weeks.map((w) => w.id),
    theme: adminTheme,
    alliancesDraft,
  });

  /*
    Наверх — только при переходе на другой экран. Перерисовка того же экрана
    (назначение модератора, отметка блогера) не должна выбрасывать человека
    из середины длинного списка игроков.
  */
  if (screenChanged) window.scrollTo(0, 0);
  /*
    Фильтр клеток навешиваем сразу после сборки экрана: разметка знает про
    состояние поля и кнопки, но не про то, какие клетки прятать. Между
    innerHTML и этим вызовом экран не успевает отрисоваться, поэтому мигания
    со «сначала видно всё, потом прячется» нет.
  */
  if (screen.id === 'week') refreshWeekFilters();
}

/**
 * Открытую форму правки видно с того места списка, где её вызвали.
 *
 * На всех трёх экранах с черновиком-списком (альянсы, хронология, тексты)
 * форма намеренно рисуется НАД списком. Список при этом длинный: 28 альянсов —
 * около 5000 px. Значит нажатие «Правка» у середины списка вставляет 1250 px
 * формы выше прокрутки, весь видимый кусок уезжает вниз, и человек видит
 * другой конец списка вместо открытой формы. Выглядит это как сломанная
 * кнопка, и так оно и работало — для тех, кто правит не первый альянс.
 *
 * Поэтому после открытия форму подставляют под верхний край. Прокрутку
 * считаем от фактической высоты шапки, а не зашитым числом: шапка прилипшая,
 * на телефоне она в два раза выше, чем на десктопе, и зашитое число каждый
 * раз прячло бы заголовок формы под ней.
 */
function revealForm(selector) {
  const form = root.querySelector(selector);
  if (!form) return;
  const header = root.querySelector('.adm-top');
  const offset = (header?.getBoundingClientRect().height ?? 0) + 14;
  window.scrollTo({ top: window.scrollY + form.getBoundingClientRect().top - offset });
}

function showLogin(error) {
  view = null;
  root.innerHTML = renderLogin({ error, configured: isConfigured() });
}

function showError(message) {
  root.innerHTML = `
    <div class="adm-login">
      <section class="adm-login__card">
        <h1 class="adm-h1">Не получилось</h1>
        <p class="adm-error">${esc(message)}</p>
        <div class="adm-login__form">
          <button type="button" class="adm-btn adm-btn--primary" data-retry>Попробовать снова</button>
          <button type="button" class="adm-btn" data-logout>Выйти</button>
        </div>
      </section>
    </div>`;
}

/**
 * Экран «прав не хватает».
 *
 * Отдельно от ошибки: человек вошёл правильно, просто ему не выдали роль.
 * Показывать здесь «не получилось» значило бы обвинить его в чужом решении —
 * и он полез бы проверять пароль, которого дело не касается.
 */
function showNoAccess(account) {
  root.innerHTML = `
    <div class="adm-login">
      <section class="adm-login__card">
        <span class="eyebrow">Панель управления</span>
        <h1 class="adm-h1">Панель закрыта</h1>
        <p class="adm-lead">
          Вы вошли как <b>${esc(account.nick)}</b>, но править данные сайта пока
          не можете. Панель открыта владельцу, модераторам сайта и модераторам
          сервера, чьи данные показывает сайт.
        </p>
        <p class="muted">
          Роль модератора сайта выдаёт владелец на вкладке «Игроки», одним
          нажатием.
        </p>
        <p class="muted">Скажите ему свой ник: <code class="adm-mono">${esc(account.nick)}</code></p>
        <div class="adm-login__form">
          <a class="adm-btn adm-btn--primary" href="./index.html#/forum">Открыть форум</a>
          <button type="button" class="adm-btn" data-retry>Проверить снова</button>
          <button type="button" class="adm-btn" data-logout>Выйти</button>
        </div>
      </section>
    </div>`;
}

async function load() {
  root.innerHTML = '<div class="loading">Читаем данные…</div>';

  const raw = await readDataset();

  /*
    Журнал правок — приятная, но не критичная деталь: если именно этот запрос
    не прошёл, панель обязана открыться всё равно. То же было и с историей
    коммитов до переезда.
  */
  let changes = [];
  try {
    changes = await recentChanges(12);
  } catch {
    changes = [];
  }

  const data = mapDataset(raw);

  /*
    Свободный номер альянса спрашиваем у базы, а не выводим из своего списка:
    идентификатор альянса глобален, а панель видит только данные своего сервера.
    Без этого вопроса «Добавить альянс» на втором сервере выдал бы номер, занятый
    на первом, и база приняла бы его не как отказ, а как правку чужого альянса.
    (см. nextAllianceNumber в src/admin/store.js)

    Неудача вопроса не ломает панель: floor остаётся нулём, и id считается по
    своему списку — ровно как до мультиаренды. Живёт этот номер только до
    перезагрузки страницы, и это осознанно: альянсов добавляют единицами в
    неделю, а спор за номер при редкой правке перекрыт триггером в базе.
  */
  let allianceFloor = 0;
  if (mayEdit()) {
    try {
      allianceFloor = await nextAllianceNumber();
    } catch {
      allianceFloor = 0;
    }
  }

  view = {
    account,
    user: { login: account?.nick ?? '' },
    /*
      Цель панели держит target.js, а view только переносит её на экран: номер
      в шапке обязан быть тем сервером, чьи строки человек видит. Он один и
      взят из config.js.
    */
    server: panelServer(),
    /*
      Панель показывает, откуда данные и сколько их. Раньше это был путь
      к файлу и его размер; теперь размера файла нет, поэтому считаем объём
      набора — он отвечает на тот же вопрос «много ли уже накоплено».
    */
    file: { path: 'база данных', size: JSON.stringify(raw).length, sha: '' },
    changes,
    raw,
    /*
      Копия исходных данных: с ней сравнивается результат правки, чтобы
      в базу ушла только разница. Раньше эту роль играла версия файла (sha),
      которую GitHub сверял при записи.
    */
    baseRaw: structuredClone(raw),
    data,
    weeks: data.weeks,
    canPush: mayEdit(),
    allianceFloor,
    // Тот же валидатор, которым проверяется сайт: панель не должна судить
    // о данных по своим правилам, иначе «в панели всё хорошо, а сайт пустой».
    problems: validateDataset(data),
  };

  render();
}

/** Кто вошёл. Держится отдельно от view: нужен и до загрузки данных. */
let account = null;

/**
 * Что панель знает о правах вошедшего.
 *
 * Один запрос на вход: открыт ли экран зависит от ответа, и узнавать его после
 * чтения набора значило бы показать человеку чужой экран.
 *
 * Отказ здесь — не поломка, а «миграции нет». Карта прав появляется вместе с
 * `20261005-site-server-rights.sql`; панель проглатывает отказ в «не
 * проверяем», потому что иначе человек без прогнанного SQL не увидел бы ни
 * одного экрана. Различать «прав не спрашивали» и «прав нет» обязан target.js,
 * а не этот код: от ответа зависит, закрыта панель или открыта.
 */
async function readRights() {
  const roles = typeof forum.myServerRoles === 'function'
    ? await forum.myServerRoles().catch(() => null)
    : null;
  return adoptRights({ account, roles });
}

async function boot() {
  // Адаптер наполнен до первого экрана: в бою await не ждёт ничего.
  await forumReady();

  if (!isConfigured()) {
    showLogin();
    return;
  }

  try {
    account = await currentAccount();
  } catch (err) {
    account = null;
    showError(String(err?.message ?? err));
    return;
  }

  if (!account) {
    showLogin();
    return;
  }

  /*
    Право проверяется здесь, а не только в базе. База всё равно откажет
    в записи, но человек узнал бы об этом лишь нажав «Опубликовать» —
    после того, как заполнил всю неделю. Отказ должен приходить до работы,
    а не после.
  */
  await readRights();
  if (!mayEdit()) {
    showNoAccess(account);
    return;
  }

  try {
    await load();
  } catch (err) {
    showError(String(err?.message ?? err));
  }
}

/* ── Ввод недели ─────────────────────────────────────────────────────────── */

/**
 * Перерисовываем только то, что изменилось, а не всю страницу.
 *
 * Полная перерисовка на каждое нажатие сбрасывала бы прокрутку — а человек
 * идёт по списку сверху вниз и после каждой отметки оказывался бы снова
 * в начале. Тридцать два раза за неделю.
 */
function paintCell(allianceId) {
  const cell = root.querySelector(`[data-cell="${CSS.escape(allianceId)}"]`);
  if (!cell) return;

  const outcome = view.marks[allianceId] ?? null;
  cell.classList.toggle('adm-cell--win', outcome === 'win');
  cell.classList.toggle('adm-cell--loss', outcome === 'loss');
  cell.classList.toggle('adm-cell--empty', outcome === null);

  for (const button of cell.querySelectorAll('[data-mark]')) {
    button.classList.toggle('is-on', button.dataset.mark === outcome);
  }
}

function paintProgress() {
  const form = root.querySelector('[data-week-form]');
  if (!form) return;

  const values = Object.values(view.marks).filter((o) => o === 'win' || o === 'loss');
  const total = form.querySelectorAll('[data-cell]').length;
  const pct = total ? Math.round((values.length / total) * 100) : 0;

  const filled = form.querySelector('[data-week-filled]');
  const totalEl = form.querySelector('[data-week-total]');
  const pctEl = form.querySelector('[data-week-pct]');
  const bar = form.querySelector('[data-week-bar]');
  if (filled) filled.textContent = String(values.length);
  if (totalEl) totalEl.textContent = String(total);
  if (pctEl) pctEl.textContent = String(pct);
  if (bar) bar.style.width = `${pct}%`;

  const diff = diffMarks(view.raw, view.weekId, view.marks);

  const state = form.querySelector('[data-publish-state]');
  if (state) state.innerHTML = describe(diff, draftSavedAt(view.weekId));

  // Предпросмотр живёт всегда — и на опубликованной неделе; Disabled только
  // сброс и публикация, которым нечего отправлять.
  for (const selector of ['[data-publish]', '[data-draft-reset]']) {
    const button = form.querySelector(selector);
    if (!button) continue;
    const needsPush = selector === '[data-publish]';
    button.disabled = !diff.total || (needsPush && !view.canPush);
  }

  // Открытый предпросмотр после правки устаревает — закрываем, чтобы человек
  // не смотрел на прошлую версию, думая, что видит новую.
  const preview = form.querySelector('[data-preview]');
  if (preview && !preview.hidden) {
    preview.hidden = true;
    preview.innerHTML = '';
  }
}

/** Убирает из черновика недели отметки альянсов, которых уже нет в данных, а также деактивированных без опубликованного результата. */
function sanitizeWeekMarks(raw, weekId, draftMarks) {
  if (!draftMarks) return null;
  const byId = new Map((raw?.alliances ?? []).map((a) => [String(a.id), a]));
  const rawMarks = marksFromRaw(raw, weekId);
  const cleaned = {};
  let removed = false;
  for (const [id, outcome] of Object.entries(draftMarks)) {
    const key = String(id);
    const ally = byId.get(key);
    if (ally && (ally.active !== false || key in rawMarks)) {
      cleaned[id] = outcome;
    } else {
      removed = true;
    }
  }
  if (removed) {
    if (diffMarks(raw, weekId, cleaned).total === 0) dropDraft(weekId);
    else saveDraft(weekId, cleaned);
  }
  return cleaned;
}

/** Нажатие по П или Х. Повторное нажатие снимает отметку. */
function toggleMark(cell, mark) {
  const allianceId = cell.dataset.cell;
  if (!allianceId || !view.canPush) return;

  view.marks = { ...view.marks, [allianceId]: view.marks[allianceId] === mark ? null : mark };
  if (view.marks[allianceId] === null) delete view.marks[allianceId];

  saveDraft(view.weekId, view.marks);
  const removedGone = !(allianceId in view.marks)
    && view.data?.alliances?.some((a) => a.id === allianceId && !a.active);
  if (removedGone) {
    cell.remove();
  } else {
    paintCell(allianceId);
  }
  paintProgress();
  /*
    Фильтр обновляем после каждой отметки, а не только по нажатию на него:
    иначе включённые «неотмеченные» остались бы списком, который не уменьшается,
    и человек не видел бы разницы между «внёс» и «ещё нет».
  */
  refreshWeekFilters();
}

/**
 * Какие клетки недели показывать и сколько их осталось без отметки.
 *
 * Клетки не перерисовываются: меняем только hidden. Перерисовка на каждую
 * букву поиска выбросила бы и прокрутку, и курсор из поля — а этим полем
 * пользуются тридцать раз подряд.
 */
function refreshWeekFilters() {
  const form = root.querySelector('[data-week-form]');
  if (!form) return;

  const filter = view?.weekFilter ?? {};
  const query = String(filter.q ?? '').trim().toLowerCase();
  const onlyEmpty = Boolean(filter.onlyEmpty);

  const cells = [...form.querySelectorAll('[data-cell]')];
  let shown = 0;
  let unmarked = 0;

  for (const cell of cells) {
    const marked = !cell.classList.contains('adm-cell--empty');
    if (!marked) unmarked++;
    const hit =
      (!query || (cell.dataset.cellFind ?? '').includes(query)) && (!onlyEmpty || !marked);
    cell.hidden = !hit;
    if (hit) shown++;
  }

  const count = form.querySelector('[data-cell-shown]');
  if (count) {
    count.hidden = !query && !onlyEmpty;
    count.textContent = `показано ${shown} из ${cells.length}`;
  }

  /*
    Кнопка массовой отметки исчезает, когда неотмеченных не осталось: после
    нажатия на неё весь хвост недели закрыт, и висящая рядом кнопка с нулём —
    просто мусор на экране.
  */
  const mass = form.querySelector('[data-mass-loss]');
  if (mass) {
    mass.hidden = unmarked === 0;
    const label = mass.querySelector('[data-mass-count]');
    if (label) label.textContent = String(unmarked);
  }
}

/** Альянсы без отметки на показанной неделе, в порядке списка. */
function unmarkedCells() {
  const form = root.querySelector('[data-week-form]');
  if (!form) return [];
  return [...form.querySelectorAll('[data-cell]')].filter((c) => c.classList.contains('adm-cell--empty'));
}

/**
 * Просьба подтвердить массовое поражение.
 *
 * Подтверждение обязательное, а не сразу: это единственное действие экрана,
 * которое касается разом двадцати с лишним записей. Список тегов показывает
 * именно потому, что промах по числу («13») ничего не докажет, а поимённый
 * перечень молчащего альянса человек узнаёт.
 */
function askMassLoss() {
  const box = root.querySelector('[data-mass-box]');
  const cells = unmarkedCells();
  if (!box || !cells.length) return;

  const tags = cells.map((c) => {
    const a = view.data.alliances.find((x) => x.id === c.dataset.cell);
    return a ? a.tag : c.dataset.cell;
  });
  const number = view.data.weeks.find((w) => w.id === view.weekId)?.number;

  box.className = 'adm-result';
  box.hidden = false;
  box.innerHTML = `
    <b>${esc(plural(cells.length, 'альянс получит', 'альянса получат', 'альянсов получают'))}
       поражение${number == null ? ` на неделе ${esc(view.weekId)}` : ` на неделе ${esc(String(number))}`}.</b>
    <p class="muted">${esc(tags.join(', '))}</p>
    <p class="muted">Отмеченные ранее не тронем. Опубликуется только после кнопки
       «Опубликовать» ниже; отменить — «Сбросить».</p>
    <p>
      <button type="button" class="adm-btn adm-btn--primary" data-mass-confirm>Да, проставить</button>
      <button type="button" class="adm-btn" data-mass-cancel>Отмена</button>
    </p>`;
}

/** Проставить Х всем ещё не отмеченным. Черновик, но не публикация. */
function applyMassLoss() {
  const cells = unmarkedCells();
  if (!cells.length) return;

  const additions = {};
  for (const cell of cells) additions[cell.dataset.cell] = 'loss';
  view.marks = { ...view.marks, ...additions };

  saveDraft(view.weekId, view.marks);
  for (const cell of cells) paintCell(cell.dataset.cell);
  paintProgress();
  refreshWeekFilters();

  const box = root.querySelector('[data-mass-box]');
  if (box) {
    box.hidden = true;
    box.innerHTML = '';
  }
}

/**
 * Предпросмотр: итоги недели, отрисованные настоящей главной страницей сайта.
 *
 * Не «похоже на сайт», а буквально renderHome на черновике — поэтому
 * расхождение между предпросмотром и результатом невозможно в принципе.
 */
function togglePreview() {
  const box = root.querySelector('[data-preview]');
  if (!box) return;

  if (!box.hidden) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }

  const candidate = candidateRaw();
  const data = mapDataset(candidate);
  const weeks = weeksUpToLastData(data.weeks, data.results);
  const standings = computeStandings(
    data.alliances, weeks, data.results, CONFIG.scoring, CONFIG.formLength
  );

  box.innerHTML = `
    <div class="adm-preview__head">
      <span class="eyebrow">Так это будет выглядеть на сайте</span>
      <button type="button" class="adm-btn" data-preview-toggle>Закрыть</button>
    </div>
    <div class="adm-preview__body">
      ${renderHome({
        summary: computeWeekSummary(data.alliances, weeks, data.results),
        standings,
        movers: computeMovers(standings),
        weeks,
        allWeeks: data.weeks,
      })}
    </div>`;
  box.hidden = false;
}

/** Данные, какими они станут после публикации недели. */
function candidateRaw() {
  return applyMarks(view.raw, view.weekId, view.marks);
}

/**
 * ОБЩАЯ ПУБЛИКАЦИЯ ДЛЯ ВСЕХ ЭКРАНОВ.
 *
 * До переезда каждый экран публиковал по-своему: собирал весь файл заново,
 * складывал своё сообщение коммита и отправлял в GitHub. Четыре почти
 * одинаковых функции — четыре места, где можно забыть проверку валидатором
 * или сброс черновика.
 *
 * Теперь публикация одна: сравнить с тем, что в базе, и записать разницу.
 * Экранам остаётся сказать, что они изменили и куда показать результат.
 *
 * @param {{
 *   candidate: any,          Данные после правки.
 *   resultBox: string,       Куда писать отчёт.
 *   onDone?: () => void,     Что сбросить после успеха (черновики).
 *   button?: HTMLElement,
 * }} opts
 */
async function publishDataset({ candidate, resultBox, onDone, button }) {
  const show = (html, kind) => {
    const box = root.querySelector(resultBox);
    if (!box) return;
    box.className = `adm-result adm-result--${kind}`;
    box.innerHTML = html;
    box.hidden = false;
  };

  const label = button?.dataset.restoreLabel || button?.textContent;
  if (button) {
    button.disabled = true;
    button.textContent = 'Публикуем…';
  }
  const restore = () => {
    if (button && button.isConnected) {
      button.textContent = label;
      button.disabled = false;
    }
  };

  try {
    /*
      Проверка ровно тем валидатором, которым проверяется сайт. Без неё панель
      могла бы записать формально корректные данные, на которых сайт откроется
      пустым, — и обнаружилось бы это у посетителей, а не здесь.
    */
    const problems = validateDataset(mapDataset(candidate));
    if (problems.length) {
      /*
        Сообщения валидатора экранируем: они собраны ИЗ данных и содержат их
        куски — «недопустимый outcome «...»». Вставить их в разметку как есть
        означало бы дать данным исполняться в панели.
      */
      show(
        `<b>Публикация отменена: данные не проходят проверку.</b>
         <ul>${problems.slice(0, 8).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
         <p class="muted">Черновик сохранён, ничего не потеряно.</p>`,
        'bad'
      );
      restore();
      return;
    }

    /*
      В базу уходит ТОЛЬКО разница. Отправлять всё целиком значило бы забить
      журнал правок мусором («каждая публикация трогает всё») и затирать
      работу второго редактора, который в это же время вносит другую неделю.
    */
    const changes = diffDataset(view.baseRaw, candidate);
    if (!changes.length) {
      show('<b>Изменений нет</b> — публиковать нечего.', 'warn');
      restore();
      return;
    }

    const { done, failed } = await applyChanges(changes);

    if (failed.length) {
      /*
        Часть записалась, часть нет. Молчать об этом нельзя: человек решит,
        что сохранилось всё. Черновик при этом НЕ сбрасываем — повторное
        нажатие допишет остальное.
      */
      show(
        `<b>Записано частично: ${done} из ${changes.length}.</b>
         <ul>${failed.slice(0, 5).map((f) => `<li>${esc(f.change.entity)} ${esc(f.change.id)}: ${esc(f.error)}</li>`).join('')}</ul>
         <p class="muted">Черновик сохранён. Нажмите «Опубликовать» ещё раз — допишется остальное.</p>`,
        'bad'
      );
      restore();
      return;
    }

    // После публикации результатов сохраняем срез позиций: база сравнит его
    // с предыдущим и уведомит только подписчиков реально сдвинувшихся альянсов.
    if (changes.some((change) => change.entity === 'result') && typeof forum.recordAllianceRankSnapshot === 'function') {
      const data = mapDataset(candidate);
      const weeks = weeksUpToLastData(data.weeks, data.results);
      const standings = computeStandings(data.alliances, weeks, data.results, CONFIG.scoring, CONFIG.formLength);
      try {
        await forum.recordAllianceRankSnapshot(standings.map((row) => ({ allianceId: row.alliance.id, place: row.place, points: row.points })));
      } catch { /* результаты опубликованы; снимок повторится при следующей публикации */ }
    }

    onDone?.();
    await load();

    show(
      `<b>Опубликовано.</b> ${esc(describeChanges(changes))}
       <p class="muted">Сайт покажет изменения сразу — они читаются из базы.</p>`,
      'ok'
    );
  } catch (err) {
    show(`<b>Не опубликовано.</b> ${esc(String(err?.message ?? err))}`, 'bad');
    restore();
  }
}

/** Публикация недели. */
async function publish() {
  const week = view.data.weeks.find((w) => w.id === view.weekId);
  if (!week) return;

  await publishDataset({
    candidate: candidateRaw(),
    resultBox: '[data-publish-result]',
    button: root.querySelector('[data-publish]'),
    // Опубликовано — черновик больше не нужен, иначе он навсегда останется
    // «незаконченным вводом» и будет пугать значком в шапке.
    onDone: () => dropDraft(week.id),
  });
}

/**
 * Завести следующую неделю.
 *
 * Момент, когда сезон кончился, а вносить результаты некуда, раньше лечился
 * правкой базы руками. Теперь кнопка сама берёт календарь: дата начала —
 * день после конца последней недели, дальше понедельник-воскресенье, номер
 * продолжается. Публикация идёт общим путём, поэтому проверка данных и отчёт
 * те же, что у отметок.
 */
async function addWeek(button) {
  if (!view.canPush) return;
  const week = nextWeek(view.raw);
  const candidate = { ...view.raw, weeks: [...(view.raw.weeks ?? []), week] };

  await publishDataset({
    candidate,
    resultBox: '[data-publish-result]',
    button,
    // Открыть панель на только что заведённой неделе: править хотят её.
    // Хэш, а не view.weekId: pickWeek после load() выбирает неделю из хэша,
    // и прямое присваивание просто перетиралось.
    onDone: () => { location.hash = `#/week/${week.id}`; },
  });
}

/* ── Хронология ──────────────────────────────────────────────────────────── */

/**
 * Служебные поля формы (_pendingImage, _imageBusy, _imageError) существуют
 * только в браузере и живут не дольше вкладки — картинка либо ещё
 * не загружена, либо уже загружена и превратилась в обычный imageUrl.
 * Класть их в localStorage нельзя: Blob не переживает JSON.stringify
 * (превратится в бессмысленный «{}»), а после перезагрузки страницы
 * такой огрызок читался бы как «картинка есть», хотя байтов уже нет.
 */
function stripTransient(list) {
  return (list ?? []).map((e) => {
    const clean = {};
    for (const [k, v] of Object.entries(e)) if (!k.startsWith('_')) clean[k] = v;
    return clean;
  });
}

/** Локальный адрес превью (URL.createObjectURL) не освобождён сам — отпускаем руками. */
function revokePendingImages(ev) {
  for (const item of ev?._pendingImages ?? []) {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }
}

/** Открыть форму: пустую для новой записи или заполненную для правки. */
function openEventForm(id) {
  const found = id ? view.events.find((e) => e.id === id) : null;
  view.eventDraft = found ? { ...found } : blankEvent();
  render();
  revealForm('[data-event-form]');
}

function closeEventForm() {
  revokePendingImages(view.eventDraft);
  view.eventDraft = null;
  render();
}

function showEventProblems(problems) {
  const box = root.querySelector('[data-event-problems]');
  if (!box) return;
  box.innerHTML = `<b>Не сохранено.</b><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;
  box.hidden = false;
}

/**
 * Сохранить запись в рабочий список.
 *
 * В список, а не на сайт: публикация отдельным действием. Так можно поправить
 * три записи и отправить их одним коммитом, а не тремя.
 */
function saveEventToList() {
  const form = view.eventDraft;
  if (!form || !view.canPush) return;
  // Обработка картинки — доли секунды, но лучше не дать сохранить запись
  // ровно в этот момент, чем потом гадать, донеслась она до списка или нет.
  if (form._imageBusy) return;

  const problems = eventProblems(form);
  if (problems.length) {
    showEventProblems(problems);
    return;
  }

  const entry = {
    ...form,
    id: form.id ?? nextEventId(view.raw, view.events),
    title: String(form.title).trim(),
    summary: String(form.summary ?? '').trim(),
    body: String(form.body ?? '').trim(),
    imageUrl: String(form.imageUrl ?? '').trim(),
    imageUrls: Array.isArray(form.imageUrls) ? form.imageUrls.map((url) => String(url).trim()).filter(Boolean) : [],
    serverNumber: form.serverNumber === '' || form.serverNumber == null ? null : Number(form.serverNumber),
    durationDays: form.durationDays === '' || form.durationDays == null ? null : Number(form.durationDays),
  };

  const i = view.events.findIndex((e) => e.id === entry.id);
  view.events = i >= 0
    ? view.events.map((e) => (e.id === entry.id ? entry : e))
    : [entry, ...view.events];

  // Свежие сверху — так же, как их показывает сайт.
  view.events.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  // В localStorage — без _pendingImage и прочих служебных полей: Blob туда
  // не кладут, а сама картинка на этом шаге ещё не покидала браузер.
  saveEventsDraft(stripTransient(view.events));
  view.eventDraft = null;
  render();
}

function deleteEventFromList(id) {
  if (!view.canPush) return;
  revokePendingImages(view.events.find((e) => e.id === id));
  view.events = view.events.filter((e) => e.id !== id);
  saveEventsDraft(stripTransient(view.events));
  // Если удалили ту запись, что была открыта в форме, форму тоже закрываем.
  if (view.eventDraft?.id === id) view.eventDraft = null;
  render();
}

function showEventsResult(html, kind) {
  const box = root.querySelector('[data-events-result]');
  if (!box) return;
  box.className = `adm-result adm-result--${kind}`;
  box.innerHTML = html;
  box.hidden = false;
}

/** Публикация летописи — тот же путь, что у недели: проверка, версия, коммит. */
async function publishEvents() {
  const button = root.querySelector('[data-events-publish]');
  if (button) {
    button.disabled = true;
    button.textContent = 'Публикуем…';
  }
  const restore = () => {
    if (!button) return;
    button.textContent = 'Опубликовать';
    button.disabled = false;
  };

  try {
    /*
      Картинки, выбранные в форме, но ещё не загруженные, — грузим их первыми.
      До этой минуты в репозиторий не ушло ни байта: только черновик в браузере.
      Каждая уже загруженная картинка сразу сохраняется в список и в localStorage —
      если следующая оборвётся по сети, повторное «Опубликовать» не зальёт
      прежние картинки заново.
    */
    for (let i = 0; i < view.events.length; i++) {
      const ev = view.events[i];
      if (!ev._pendingImages?.length) continue;

      if (button) button.textContent = 'Загружаем фотографии…';
      const uploaded = [];
      for (const item of ev._pendingImages) {
        if (button) button.textContent = `Загружаем фото ${uploaded.length + 1}/${ev._pendingImages.length}…`;
        const bytes = await item.blob.arrayBuffer();
        uploaded.push(await uploadPhoto({
          path: uploadPath('jpg'),
          bytes,
          contentType: 'image/jpeg',
        }));
      }
      revokePendingImages(ev);

      const { _pendingImages, ...rest } = ev;
      const existing = Array.isArray(ev.imageUrls) ? ev.imageUrls : (ev.imageUrl ? [ev.imageUrl] : []);
      view.events = view.events.map((e, j) => (j === i ? { ...rest, imageUrls: [...existing, ...uploaded] } : e));
      saveEventsDraft(stripTransient(view.events));
    }
    if (button) button.textContent = 'Публикуем…';
    // publishDataset захватил бы уже занятую надпись «Публикуем…» и вернул бы
    // её кнопке после отмены. Говорим явно, во что возвращать.
    if (button) button.dataset.restoreLabel = 'Опубликовать';

    const candidate = applyEvents(view.raw, view.events);

    if (button) button.disabled = false;
    await publishDataset({
      candidate,
      resultBox: '[data-events-result]',
      button,
      onDone: () => {
        dropEventsDraft();
        view.events = null;
        view.eventDraft = null;
      },
    });
  } catch (err) {
    showEventsResult(`<b>Не опубликовано.</b> ${esc(String(err?.message ?? err))}`, 'bad');
    restore();
  }
}

/* ── Альянсы ─────────────────────────────────────────────────────────────── */

/** Открыть форму: пустую для нового альянса или заполненную для правки. */
function openAllianceForm(id) {
  const found = id ? view.alliances.find((a) => a.id === id) : null;
  view.allianceDraft = found ? { ...found } : blankAlliance();
  render();
  revealForm('[data-alliance-form]');
}

function closeAllianceForm() {
  view.allianceDraft = null;
  render();
}

function showAllianceProblems(problems) {
  const box = root.querySelector('[data-alliance-problems]');
  if (!box) return;
  box.innerHTML = `<b>Не сохранено.</b><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;
  box.hidden = false;
}

/**
 * Сохранить альянс в рабочий список.
 *
 * В список, а не на сайт: публикация отдельным действием, как и в хронологии —
 * можно поправить несколько альянсов и отправить их одним коммитом.
 */
function saveAllianceToList() {
  const form = view.allianceDraft;
  if (!form || !view.canPush) return;

  const mergedInto = String(form.mergedInto ?? '').trim();
  const entry = {
    // floor — номер, свободный по всем серверам: см. load() и nextAllianceNumber.
    id: form.id ?? nextAllianceId(view.raw, view.alliances, view.allianceFloor),
    tag: String(form.tag ?? '').trim(),
    name: String(form.name ?? '').trim(),
    color: String(form.color ?? '').trim(),
    // Слившийся альянс не может остаться «в игре» — та же защита, что и
    // в applyAlliances при публикации, только на шаг раньше.
    active: mergedInto ? false : Boolean(form.active),
    note: String(form.note ?? '').trim(),
    mergedInto,
  };

  const problems = allianceProblems(entry, view.alliances.filter((a) => a.id !== entry.id));
  if (problems.length) {
    showAllianceProblems(problems);
    return;
  }

  const i = view.alliances.findIndex((a) => a.id === entry.id);
  view.alliances = i >= 0
    ? view.alliances.map((a) => (a.id === entry.id ? entry : a))
    : [...view.alliances, entry];

  saveAlliancesDraft(view.alliances);
  view.allianceDraft = null;
  render();
}

/**
 * Удалить альянс из списка.
 *
 * Разрешено только когда за ним нет ни одного результата в истории — иначе
 * сайт не откроется: результат продолжит ссылаться на исчезнувший id.
 * Кнопка в разметке и так не показывается в этом случае (screens/alliances.js),
 * проверка здесь — вторая линия защиты, а не единственная.
 */
function deleteAllianceFromList(id) {
  if (!view.canPush) return;
  if (allianceResultsCount(view.raw, id) > 0) return;

  view.alliances = view.alliances.filter((a) => a.id !== id);
  saveAlliancesDraft(view.alliances);
  // Если удалили тот альянс, что был открыт в форме, форму тоже закрываем.
  if (view.allianceDraft?.id === id) view.allianceDraft = null;
  render();
}

/** Деактивировать или вернуть в игру — безопасная альтернатива удалению. */
function toggleAllianceActive(id) {
  if (!view.canPush) return;
  view.alliances = view.alliances.map((a) => {
    if (a.id !== id) return a;
    const nextActive = !a.active;
    return {
      ...a,
      active: nextActive,
      ...(nextActive ? { mergedInto: '' } : {}),
    };
  });
  saveAlliancesDraft(view.alliances);
  render();
}

function showAlliancesResult(html, kind) {
  const box = root.querySelector('[data-alliances-result]');
  if (!box) return;
  box.className = `adm-result adm-result--${kind}`;
  box.innerHTML = html;
  box.hidden = false;
}

/** Общая публикация списка альянсов — со своего экрана или прямо из «Недели». */
async function publishAlliancesList(list, { resultBox, button }) {
  if (!list) return;
  const beforeById = new Map((view.raw?.alliances ?? []).map((a) => [String(a.id), a]));
  const afterById = new Map(list.map((a) => [String(a.id), a]));
  const removedIds = [...beforeById.keys()].filter((id) => !afterById.has(id));
  const deactivatedIds = [...afterById.values()]
    .filter((a) => a.active === false && beforeById.get(String(a.id))?.active !== false)
    .map((a) => String(a.id));
  const rawSnapshot = view.raw;

  await publishDataset({
    candidate: applyAlliances(view.raw, list),
    resultBox,
    button,
    onDone: () => {
      const isEmptyDraft = (weekId, marks) => diffMarks(rawSnapshot, weekId, marks).total === 0;
      if (removedIds.length) pruneAllianceFromDrafts(removedIds, null, isEmptyDraft);
      if (deactivatedIds.length) {
        pruneAllianceFromDrafts(
          deactivatedIds,
          (weekId, allianceId) => !(allianceId in marksFromRaw(rawSnapshot, weekId)),
          isEmptyDraft
        );
      }
      dropAlliancesDraft();
      view.alliances = null;
      view.allianceDraft = null;
    },
  });
}

/** Публикация альянсов — тот же путь, что у недели и хронологии: проверка, версия, коммит. */
async function publishAlliances(clickedButton) {
  await publishAlliancesList(view.alliances, {
    resultBox: '[data-alliances-result]',
    button: clickedButton ?? root.querySelector('[data-alliances-publish]'),
  });
}

/** Публикация черновика альянсов прямо со страницы «Неделя». */
async function publishAlliancesFromWeek(clickedButton) {
  const list = getAlliancesDraft();
  if (!list) return;
  await publishAlliancesList(list, {
    resultBox: '[data-week-alliances-result]',
    button: clickedButton,
  });
}

/* ── Тексты ──────────────────────────────────────────────────────────────── */

/*
  Экрана «Тексты» с формой по ключу в панели больше нет: его заменил редактор
  страницы целиком («Малым алам») плюс доска «Президент». Оба правят один и тот
  же рабочий список view.texts — через saveGuideToList и savePresidentToList, —
  и публикуются одним и тем же вызовом, он ниже.

  Кнопки при этом называются по-разному: на «Малым алам» — с прежним адресом
  data-texts-*, на «Президенте» — data-president-*. Переименовывать их значит
  трогать два живых экрана ради истории, которой никто, кроме этого
  комментария, не знал.
*/

/** Публикация текстов — тот же путь, что у альянсов и хронологии. */
async function publishTexts() {
  /*
    Публикация должна брать последние введённые значения даже если человек
    не нажал отдельную кнопку «Сохранить черновик»: он набрал текст и жмёт
    «Опубликовать», а не «сохранить, потом опубликовать».
  */
  collectGuideDraftFromDom();
  syncGuideDraft();

  await publishDataset({
    candidate: applyTexts(view.raw, view.texts),
    resultBox: '[data-texts-result]',
    /*
      Кнопка на экране своя у каждого из двух живых редакторов. Без второй
      панель на «Президенте» не показала бы «Публикуем…» и позволила бы нажать
      ещё раз, пока первый коммит не прошёл.
    */
    button: root.querySelector('[data-texts-publish], [data-president-publish]'),
    onDone: () => {
      dropTextsDraft();
      view.texts = null;
    },
  });
}

/* ── Роли руководства ───────────────────────────────────────────────────── */
function isHexColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value ?? '').trim());
}

function updateColorModalPreview(value) {
  const color = String(value ?? '').trim().toUpperCase();
  const modal = root.querySelector('[data-guide-color-modal]');
  if (!modal) return;
  const hex = modal.querySelector('[data-guide-color-modal-hex]');
  const orb = modal.querySelector('[data-guide-color-modal-orb]');
  if (hex) hex.textContent = color || '#------';
  if (orb && isHexColor(color)) orb.style.setProperty('--modal-color', color);
}

function openGuideColorModal(trigger) {
  const modal = root.querySelector('[data-guide-color-modal]');
  if (!modal) return;
  const container = trigger.closest('[data-guide-role], [data-guide-extra]');
  view.colorTarget = {
    kind: container?.matches('[data-guide-role]') ? 'role' : 'extra',
    index: Number(container?.dataset.guideRole ?? container?.dataset.guideExtra ?? 0),
    key: trigger.dataset.guideColorOpen,
  };
  view.colorDraft = trigger.dataset.guideColorValue || '#63F5E5';
  const input = modal.querySelector('[data-guide-color-hex]');
  if (input) input.value = view.colorDraft.toUpperCase();
  updateColorModalPreview(view.colorDraft);
  view.colorScrollY = window.scrollY;
  document.body.style.position = 'fixed';
  document.body.style.top = `-${view.colorScrollY}px`;
  document.body.style.left = '0';
  document.body.style.right = '0';
  document.body.style.width = '100%';
  document.body.classList.add('guide-color-modal-open');
  modal.hidden = false;
  trapDialog(modal);
  input?.focus({ preventScroll: true });
}

function closeGuideColorModal() {
  const modal = root.querySelector('[data-guide-color-modal]');
  if (modal) { modal.hidden = true; releaseDialog(modal); }
  const scrollY = view?.colorScrollY ?? 0;
  document.body.classList.remove('guide-color-modal-open');
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.left = '';
  document.body.style.right = '';
  document.body.style.width = '';
  view.colorTarget = null;
  view.colorDraft = null;
  window.scrollTo(0, scrollY);
}

function applyGuideColor() {
  const color = String(view.colorDraft ?? '').trim().toLowerCase();
  const target = view.colorTarget;
  if (!target || !isHexColor(color)) {
    const error = root.querySelector('[data-guide-color-error]');
    if (error) error.hidden = false;
    return;
  }
  const page = view.guideDraft;
  if (target.kind === 'role' && page.roles[target.index]) page.roles[target.index] = { ...page.roles[target.index], [target.key]: color };
  if (target.kind === 'extra' && page.extraBlocks?.[target.index]) page.extraBlocks[target.index] = { ...page.extraBlocks[target.index], [target.key]: color };
  const container = root.querySelector(`[data-guide-${target.kind}="${target.index}"]`);
  const trigger = container?.querySelector('[data-guide-color-open]');
  const output = container?.querySelector('[data-guide-color-output]');
  if (trigger) { trigger.dataset.guideColorValue = color; trigger.style.setProperty('--picker-color', color); }
  if (output) { output.textContent = color; output.style.setProperty('--picker-color', color); }
  closeGuideColorModal();
  syncGuideDraft();
}

function collectGuideDraftFromDom() {
  const editor = root.querySelector('[data-guide-editor]');
  if (!editor || !view?.guideDraft) return;
  const next = JSON.parse(JSON.stringify(view.guideDraft));
  editor.querySelectorAll('[data-guide-role]').forEach((roleEl) => {
    const index = Number(roleEl.dataset.guideRole);
    if (!next.roles[index]) return;
    roleEl.querySelectorAll('[data-guide-field]').forEach((field) => {
      const key = field.dataset.guideField;
      next.roles[index][key] = field.type === 'checkbox'
        ? field.checked
        : key === 'items'
          ? field.value.split(/\n/).map((item) => item.trim()).filter(Boolean)
          : field.value;
    });
  });
  editor.querySelectorAll('[data-guide-extra]').forEach((blockEl) => {
    const index = Number(blockEl.dataset.guideExtra);
    if (!next.extraBlocks?.[index]) return;
    blockEl.querySelectorAll('[data-guide-field]').forEach((field) => {
      next.extraBlocks[index][field.dataset.guideField] = field.value;
    });
  });
  editor.querySelectorAll('[data-guide-field]').forEach((field) => {
    if (field.closest('[data-guide-role], [data-guide-extra]')) return;
    next[field.dataset.guideField] = field.value;
  });
  view.guideDraft = next;
}

function collectPresidentFromDom() {
  const editor = root.querySelector('[data-president-editor]');
  if (!editor || !view?.presidentDraft) return;
  const next = { ...view.presidentDraft };
  editor.querySelectorAll('[data-president-field]').forEach((field) => {
    next[field.dataset.presidentField] = field.type === 'checkbox' ? field.checked : field.value;
  });
  view.presidentDraft = next;
}

function savePresidentToList() {
  if (!view?.canPush || !view.presidentDraft) return false;
  collectPresidentFromDom();
  const entry = { key: PRESIDENT_BOARD_KEY, title: 'Президент сервера', body: serializePresidentBoard(view.presidentDraft) };
  const i = view.texts.findIndex((text) => text.key === PRESIDENT_BOARD_KEY);
  view.texts = i >= 0 ? view.texts.map((text) => (text.key === PRESIDENT_BOARD_KEY ? entry : text)) : [...view.texts, entry];
  saveTextsDraft(view.texts);
  const state = root.querySelector('[data-president-state]');
  if (state) state.textContent = 'Черновик доски сохранён в браузере. Нажмите «Опубликовать доску», чтобы отправить его на сайт.';
  return true;
}

function saveGuideToList() {
  if (!view?.canPush || !view.guideDraft) return false;
  collectGuideDraftFromDom();
  const entry = { key: 'guide-page', title: 'Малым алам — вся страница', body: serializeGuidePage(view.guideDraft) };
  const i = view.texts.findIndex((t) => t.key === entry.key);
  view.texts = i >= 0 ? view.texts.map((t) => (t.key === entry.key ? entry : t)) : [...view.texts, entry];
  saveTextsDraft(view.texts);
  const state = root.querySelector('[data-guide-state]');
  if (state) state.textContent = 'Черновик сохранён в браузере. Нажмите «Опубликовать», чтобы отправить изменения на сайт.';
  return true;
}

function syncGuideDraft() {
  return saveGuideToList();
}

function addGuideRole() {
  if (!view?.guideDraft || !view.canPush) return;
  collectGuideDraftFromDom();
  saveGuideToList();
  view.guideDraft = { ...view.guideDraft, roles: [...view.guideDraft.roles, blankGuideRole()] };
  render();
}

function removeGuideRole(index) {
  if (!view?.guideDraft || !view.canPush) return;
  collectGuideDraftFromDom();
  if (view.guideDraft.roles.length <= 1) return;
  view.guideDraft = { ...view.guideDraft, roles: view.guideDraft.roles.filter((_, i) => i !== index) };
  // Удаление — тоже правка: без сохранения в черновик роль возвращалась
  // после перезагрузки страницы.
  saveGuideToList();
  render();
}

/* ── Форум: игроки и жалобы ──────────────────────────────────────────────── */

/**
 * ЭКРАНЫ ФОРУМА В ПАНЕЛИ.
 *
 * После переезда учётная запись одна, поэтому «вы вошли в панель, но на форуме
 * не администратор» больше не бывает: вошедший здесь — тот же человек, что
 * и на форуме, и роль у него одна.
 *
 * Но разделение прав осталось, и это осознанно: право править данные сайта
 * (can_edit_site) и право модерации (role) — разные. Редактор, вносящий итоги
 * VS, не обязан разбирать жалобы, поэтому вкладки «Жалобы» и «Игроки» могут
 * оказаться ему недоступны. Отказ приходит из базы; проверки ниже нужны
 * только чтобы не показывать кнопку, которая заведомо откажет.
 */
/**
 * Ручные промокоды читаются своим запросом.
 *
 * Экран нельзя рисовать вместе с остальными: список лежит в базе, а не в
 * data/live.json, и ожидание ответа задерживало бы открытие панели. Форма
 * живёт в состоянии `view.promo`, поэтому правка переживает перерисовку.
 */
async function loadPromoScreen(force = false) {
  if (!force && (view.promo?.loaded || view.promo?.loading)) return;

  view.promo = {
    loading: true,
    loaded: false,
    items: [],
    error: '',
    form: blankPromoCode(),
    result: '',
  };
  render();

  try {
    view.promo.items = await listPromoCodes();
    view.promo.loaded = true;
    view.promo.error = '';
  } catch (err) {
    view.promo.error = String(err?.message ?? err);
  } finally {
    view.promo.loading = false;
  }
  render();
}

async function reloadPromoCodes(message) {
  try {
    view.promo.items = await listPromoCodes();
    view.promo.loaded = true;
    view.promo.loading = false;
    view.promo.error = '';
    view.promo.result = message;
  } catch (err) {
    view.promo.error = String(err?.message ?? err);
  }
  render();
}

async function loadForumScreen(screenId) {
  // Уже загружено — второй запрос при каждой перерисовке не нужен.
  if (view.forum?.loadedFor === screenId) return;

  view.forum = { configured: isConfigured(), loadedFor: screenId, me: account };

  if (!view.forum.configured) {
    render();
    return;
  }

  try {
    if (screenId === 'players') {
      /*
        Список игроков читает вся модерация: политика forum_users_read в базе
        отдаёт профили и модератору (`forum_is_staff()`), и право это нужно —
        модератор разбирает жалобы и должен видеть, кто перед ним и с каким
        статусом. Раньше список грузился только владельцу, и модератор видел
        пустой экран с объяснением, что список ему не положен: право на
        чтение у него было, а панель его не использовала.

        Заявки на восстановление доступа — другое дело: их подтверждает
        владелец, и модератору они показываться не должны.
      */
      if (canModerate(account)) {
        view.forum.users = await forum.listUsers();
        /*
          Заявки грузятся своим отдельным броском и своей ошибкой не роняют
          вкладку: без миграции 20260925-self-recovery.sql список игроков нужен
          владельцу по-прежнему, а блок заявок просто показывает «недоступно».
        */
        if (canManagePeople(account)) {
          try {
            view.forum.recoveries = await forum.listRecoveryRequests();
          } catch {
            view.forum.recoveries = null;
          }
        }
      }
    } else if (screenId === 'chats') {
      // Модерации база отдаёт все чаты; обычному участнику — только свои.
      if (canModerate(account)) view.forum.chats = await forum.listChats();
    } else if (canModerate(account)) {
      view.forum.reports = await forum.listReports();
      try {
        view.forum.moderationQueue = await forum.listModerationQueue();
        view.forum.moderationActions = await forum.listModerationActions();
      } catch {
        view.forum.moderationQueue = [];
        view.forum.moderationActions = [];
      }
      /*
        Очередь апелляций грузится своим отдельным броском и своей ошибкой не
        роняет вкладку: разбирать жалобы можно и без неё. Но null здесь значит
        «в базе нет таблицы», и экран владельца по этому признаку называет
        SQL-файл, который нужно выполнить, — иначе молча пустая очередь
        читалась бы как «игроки не недовольны».
      */
      try {
        view.forum.appeals = await forum.listAppeals();
      } catch {
        view.forum.appeals = null;
      }
      /*
        Сигналы о спаме — третьим броском и тоже своей ценой. Пустой список и
        «недоступно» — разные вещи, а читаются они одинаково, если не различать:
        модератор решит, что форум чист, и перестанет смотреть.
        Слова отказа храним отдельно и показываем их как есть. Раньше блок
        утверждал «в базе нет функции», и это было гадание: тот же null выходит,
        когда функция есть, но внутри неё не хватает колонки, и когда PostgREST
        не перезаметил миграцию. Тому, кто скрипт уже прогнал, совет прогнать
        его ещё раз не просто бесполезен — он отучает верить панели.
      */
      try {
        view.forum.spamSignals = await forum.listSpamSignals();
        view.forum.spamSignalsError = '';
      } catch (err) {
        view.forum.spamSignals = null;
        view.forum.spamSignalsError = String(err?.message ?? err);
      }
    }
  } catch (err) {
    view.forum.error = String(err?.message ?? err);
  }

  render();
}

/** Сообщение о результате рядом с тем действием, которое его вызвало. */
function showForumResult(selector, html, kind = 'ok') {
  const box = root.querySelector(selector);
  if (!box) return;
  box.className = `adm-result adm-result--${kind}`;
  box.innerHTML = html;
  box.hidden = false;
}

/**
 * У панели и форума один клиент, но схема Supabase обновляется отдельными
 * SQL-файлами. Сырой ответ Postgres вроде «column leader_of does not exist»
 * не подсказывает владельцу, что именно нужно выполнить, поэтому для кнопок
 * управления игроками называем недостающую миграцию прямо в интерфейсе.
 */
function showPlayerActionError(selector, err, migration) {
  const message = String(err?.message ?? err);
  const schemaMismatch = /does not exist|could not find (?:the )?function|schema cache/i.test(message);
  const html = schemaMismatch
    ? `В базе не применена миграция <code>supabase/applied/${esc(migration)}</code>. Откройте SQL Editor в Supabase, выполните этот файл целиком и повторите действие.`
    : esc(message);
  showForumResult(selector, html, 'err');
}

function openPlayerModal(selector, nick, targetId, extra = {}) {
  const modal = root.querySelector(selector);
  if (!modal) return;

  modal.dataset.playerId = targetId;
  /* Меню «⋯» закрываем: иначе оно останется висеть за окном. */
  for (const menu of root.querySelectorAll('details[data-player-menu][open]')) menu.open = false;
  const nickBox = modal.querySelector('[data-restrict-nick], [data-delete-nick], [data-rename-nick], [data-leader-nick], [data-rep-nick]');
  if (nickBox) nickBox.textContent = nick;

  const leaderTag = modal.querySelector('input[name="leaderOf"]');
  if (leaderTag) leaderTag.value = extra.leaderTag ?? '';

  for (const [key, value] of Object.entries(extra)) modal.dataset[key] = value;
  modal.hidden = false;
  /* Клавиатура остаётся внутри окна, а после закрытия возвращается на кнопку
     «⋯», из которой окно открыли: ряд строк панели перерисовывается, и
     потерянный фокус означал бы начать обход с самого верха таблицы. */
  trapDialog(modal);
  focusFirstIn(modal);
}

function closePlayerModal(selector) {
  const modal = root.querySelector(selector);
  if (!modal) return;
  modal.hidden = true;
  modal.querySelectorAll('form').forEach((form) => form.reset());
  modal.querySelectorAll('.adm-result').forEach((b) => { b.hidden = true; });
  releaseDialog(modal);
}

/*
  Тишины игрока по разделам читаются отдельно от общей меры и по требованию.

  ПОЧЕМУ ПО РАЗВОРОТУ, А НЕ ПРИ ОТКРЫТИИ ОКНА: окно «Запретить писать» открывают
  ради общей меры, и гонять туда запрос к таблице, которой может оказаться не
  применено, значило бы шуметь отказом там, где о частной мере никто не думал.

  ПОЧЕМУ ПЕРЕЧИТЫВАНИЕ, А НЕ ПРАВКА НА МЕСТЕ: срок считает база, и «до»,
  придуманное панелью, разошлось бы с тем, что видит игрок в своём баннере.
*/
async function loadSectionMutes(userId) {
  const box = root.querySelector('[data-section-mutes]');
  if (!box || !userId) return;
  box.innerHTML = '<li class="muted">Загружаем…</li>';
  try {
    box.innerHTML = renderSectionMuteRows(await forum.listSectionMutes(userId));
  } catch (err) {
    box.innerHTML = '<li class="muted">Список не прочитан — см. сообщение ниже.</li>';
    showPlayerActionError('[data-section-mute-error]', err, '20260925-section-mute.sql');
  }
}

/*
  История наград читается так же, как частные тишины: по развороту окна, а не
  при открытии вкладки. Причин две, и обе практические. Запрос к
  forum_reputation_grant_list на базе без миграции отвечает отказом, и показывать
  его владельцу, который просто listнул игроков, не за чем. А список,
  напечатанный в разметку, устарел бы после первой же выдачи: очок там меньше,
  чем их показал игрок на своей странице.
*/
async function loadRepHistory(userId) {
  const box = root.querySelector('[data-rep-history]');
  if (!box || !userId) return;
  box.innerHTML = '<li class="muted">Загружаем…</li>';
  try {
    box.innerHTML = renderRepGrantRows(await forum.listReputationGrants(userId));
  } catch (err) {
    box.innerHTML = '<li class="muted">Список не прочитан — см. сообщение ниже.</li>';
    showPlayerActionError('[data-rep-error]', err, '20260926-author-thanks.sql');
  }
}

/** Жалоба разобрана: пометить и убрать из списка. */
async function resolveReport(reportId) {
  try {
    await forum.resolveReport(reportId);
    view.forum.loadedFor = null;
    render();
  } catch (err) {
    showForumResult('[data-moderation-result]', esc(String(err?.message ?? err)), 'err');
  }
}

/**
 * Решение по заявке на восстановление доступа.
 *
 * Из панели здесь два хода, и они не одинаковые: «впустить сейчас» отменяет
 * ожидание, «отклонить» закрывает заявку навсегда. Правильным по умолчанию
 * считается молчание — через свой час заявка примет пароль сама, поэтому
 * бездействие владельца не задерживает игрока.
 *
 * После нажатия очередь перечитывается целиком, а не правится на месте:
 * заявка либо уходит из ожидающих, либо остаётся с текстом отказа рядом.
 * Молча она исчезнуть не должна — владелец обязан видеть, что именно он
 * только что разрешил.
 *
 * Перечитывание ждём, а не запускаем и идём дальше: loadForumScreen сам
 * перерисовывает вкладку в конце, и сообщение, написанное до неё, пропало бы
 * не успев появиться.
 *
 * Ни пароля, ни ключа отсюда не видно при любом исходе: решение относится к
 * заявке, а не к секрету, который лежит в браузере игрока.
 */
async function reviewRecovery(button) {
  const id = button.dataset.recoveryReview;
  const approve = button.dataset.recoveryApprove === '1';
  const nick = button.dataset.recoveryNick ?? '';

  try {
    await forum.reviewRecovery(id, approve);
    view.forum.loadedFor = null;
    await loadForumScreen('players');
    showForumResult(
      '[data-players-result]',
      approve
        ? `Заявка <b>${esc(nick)}</b> впущена досрочно: человек ставит пароль сейчас,
           не дожидаясь своего часа. Передайте ему: «заявку видел, заходи на сайт».`
        : `Заявка <b>${esc(nick)}</b> отклонена. Теперь она уже не откроется —
           сама точно, а новой придётся заводить заново.`,
      'ok'
    );
  } catch (err) {
    showPlayerActionError('[data-players-result]', err, '20260925-self-recovery.sql');
  }
}

/**
 * Решение по апелляции на меру.
 *
 * Здесь два хода, и оба требуют текста: «удовлетворить» снимает ровно
 * оспоренную меру, «отклонить» оставляет её в силе и объясняет почему.
 * Молчаливого отказа база не принимает, и кнопки ниже держат то же правило.
 *
 * Очередь перечитывается целиком и только дождавшись: карточка либо уходит из
 * открытых, либо остаётся с текстом ошибки, и сообщение, написанное до
 * перерисовки, пропало бы не успев появиться.
 */
async function reviewAppealRequest(button) {
  const [id, decision] = String(button.dataset.appealReview).split(':');
  // Поле с ответом ищем внутри карточки этой же заявки: uuid в селекторе
  // потребовал бы экранирования, а соседняя карточка надёжнее любого селектора.
  const answer = button.closest('[data-appeal-card]')?.querySelector('textarea')?.value ?? '';

  try {
    await forum.reviewAppeal(id, decision, answer);
    view.forum.loadedFor = null;
    await loadForumScreen('moderation');
    showForumResult(
      '[data-appeals-result]',
      decision === 'upheld'
        ? '<b>Апелляция удовлетворена.</b> Мера снята, игрок получил ответ в уведомлениях и может писать.'
        : '<b>Апелляция отклонена.</b> Мера осталась; новую заявку по этому вопросу игрок сможет открыть через неделю.',
      'ok'
    );
  } catch (err) {
    showPlayerActionError('[data-appeals-result]', err, '20260925-sanction-appeal.sql');
  }
}

/**
 * Удаление по жалобе: сначала запись, потом отметка «разобрано».
 *
 * Порядок важен. Если сначала закрыть жалобу, а удаление не пройдёт (сеть,
 * права), нарушение останется на сайте, а жалоба на него исчезнет из списка —
 * то есть о нём больше никто не узнает.
 */
async function deleteByReport({ reportId, ruleId, targetType, targetId }) {
  try {
    const reason = deletionReason(ruleId);
    if (targetType === 'post') await forum.deletePost(targetId, reason);
    else await forum.deleteComment(targetId, reason);

    await forum.resolveReport(reportId);

    view.forum.loadedFor = null;
    render();
  } catch (err) {
    showForumResult('[data-moderation-result]', esc(String(err?.message ?? err)), 'err');
  }
}

/* ── События ── */

document.addEventListener('submit', async (e) => {
  /* ── Промокоды: добавить или сохранить ── */
  const promoForm = e.target.closest('[data-promo-form]');
  if (promoForm) {
    e.preventDefault();
    if (!view?.promo) return;

    const id = String(promoForm.elements.id?.value ?? '');
    const entered = {
      id,
      code: String(promoForm.elements.code?.value ?? ''),
      status: String(promoForm.elements.status?.value ?? 'active'),
      rewards: String(promoForm.elements.rewards?.value ?? ''),
      added_on: String(promoForm.elements.added_on?.value ?? ''),
    };

    /*
      Поля остаются на экране до ответа базы: при отказе человек должен
      видеть то, что напечатал, а не пустую форму и угадывание причины.
    */
    view.promo.form = entered;
    try {
      if (id) await updatePromoCode(id, entered);
      else await createPromoCode(entered);
      view.promo.form = blankPromoCode();
      await reloadPromoCodes(`<b>${id ? 'Код обновлён.' : 'Код добавлен.'}</b> Он появится на странице промокодов при следующем открытии.`);
    } catch (err) {
      view.promo.result = `<span class="adm-error">${esc(err?.message ?? err)}</span>`;
      render();
    }
    return;
  }

  /* ── Форум: запрет писать ── */
  const restrictForm = e.target.closest('[data-restrict-form]');
  if (restrictForm) {
    e.preventDefault();
    const modal = restrictForm.closest('[data-restrict-modal]');
    const userId = modal.dataset.playerId;
    const duration = restrictForm.duration.value;
    const ruleId = restrictForm.ruleId.value;
    const note = String(restrictForm.note.value ?? '');

    try {
      // Пункт правил нужен, только когда мера что-то ограничивает.
      // «Снять все ограничения» обходится и без него.
      if (duration !== 'none' && !ruleId) {
        throw new Error('Выберите пункт правил: игрок должен знать причину');
      }

      if (duration === 'none') {
        await forum.setRestriction(userId, { banned: false, mutedUntil: null, reason: '' });
      } else if (duration === 'ban') {
        await forum.setRestriction(userId, {
          banned: true,
          mutedUntil: null,
          reason: deletionReason(ruleId, note),
        });
      } else {
        const until = new Date(Date.now() + Number(duration) * 86400000);
        await forum.setRestriction(userId, {
          banned: false,
          mutedUntil: until,
          reason: deletionReason(ruleId, note),
        });
      }

      closePlayerModal('[data-restrict-modal]');
      view.forum.loadedFor = null;
      render();
    } catch (err) {
      showPlayerActionError('[data-restrict-error]', err, 'schema.sql');
    }
    return;
  }

  /* ── Форум: тишина в одном разделе ── */
  const sectionMuteForm = e.target.closest('[data-section-mute-form]');
  if (sectionMuteForm) {
    e.preventDefault();
    const modal = sectionMuteForm.closest('[data-restrict-modal]');
    const userId = modal?.dataset.playerId;
    const category = String(sectionMuteForm.elements.category.value);
    const days = Number(sectionMuteForm.elements.days.value);
    const reason = String(sectionMuteForm.elements.reason.value ?? '');

    try {
      await forum.setSectionMute(userId, category, days, reason);
      // Окно держим открытым: частную меру накладывают по несколько штук за раз,
      // и закрывать его после каждой значило бы тыкать в «⋯» заново.
      await loadSectionMutes(userId);
      showForumResult(
        '[data-section-mute-error]',
        `<b>Раздел «${esc(categoryLabel(category))}» закрыт на ${esc(plural(days, 'день', 'дня', 'дней'))}.</b> Остальной форум открыт; игрок увидит причину в своём баннере.`,
        'ok'
      );
    } catch (err) {
      showPlayerActionError('[data-section-mute-error]', err, '20260925-section-mute.sql');
    }
    return;
  }

  /* ── Форум: удаление аккаунта ── */
  const deleteForm = e.target.closest('[data-delete-player-form]');
  if (deleteForm) {
    e.preventDefault();
    const modal = deleteForm.closest('[data-delete-modal]');
    const nick = modal.querySelector('[data-delete-nick]')?.textContent ?? '';
    const confirm = String(deleteForm.elements.confirm?.value ?? '').trim();

    if (confirm !== nick) {
      showForumResult('[data-delete-error]', 'Ник не совпадает — ничего не удалено', 'err');
      return;
    }

    try {
      await forum.adminDeleteUser(modal.dataset.playerId);
      closePlayerModal('[data-delete-modal]');
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        `Аккаунт <b>${esc(nick)}</b> удалён навсегда. Его посты и комментарии остались на форуме — ник в них сохранён копией.`,
        'ok'
      );
    } catch (err) {
      showPlayerActionError('[data-delete-error]', err, 'schema.sql');
    }
    return;
  }

  /* ── Форум: назначение лидера игроку без альянса ── */
  const leaderForm = e.target.closest('[data-leader-form]');
  if (leaderForm) {
    e.preventDefault();
    const modal = leaderForm.closest('[data-leader-modal]');
    const nick = modal.querySelector('[data-leader-nick]')?.textContent ?? '';
    const tag = String(leaderForm.elements.leaderOf?.value ?? '').trim();

    if (tag.length < 2) {
      showForumResult('[data-leader-error]', 'Тег альянса короче двух символов', 'err');
      return;
    }

    try {
      await forum.setLeader(modal.dataset.playerId, tag);
      closePlayerModal('[data-leader-modal]');
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        `<b>${esc(nick)} теперь лидер альянса ${esc(tag.toUpperCase())}.</b> Если тег вёл другой игрок, он снят; ник подтверждён автоматически.`,
        'ok'
      );
    } catch (err) {
      showPlayerActionError('[data-leader-error]', err, 'leaders.sql');
    }
    return;
  }

  /* ── Форум: переименование ── */
  const renameForm = e.target.closest('[data-rename-form]');
  if (renameForm) {
    e.preventDefault();
    const modal = renameForm.closest('[data-rename-modal]');
    const nick = modal.querySelector('[data-rename-nick]')?.textContent ?? '';
    const newNick = String(renameForm.elements.newNick?.value ?? '').trim();
    const reason = String(renameForm.elements.reason?.value ?? '').trim();

    if (newNick.length < 2 || newNick.length > 40) {
      showForumResult('[data-rename-error]', 'Ник должен быть от 2 до 40 символов', 'err');
      return;
    }
    if (!reason) {
      showForumResult('[data-rename-error]', 'Укажите причину: она останется в журнале', 'err');
      return;
    }

    try {
      await forum.renameNickAs(modal.dataset.playerId, newNick, reason);
      closePlayerModal('[data-rename-modal]');
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        `<b>${esc(nick)}</b> переименован в <b>${esc(newNick)}</b>. Старые записи переподписаны, смена записана в журнал.`,
        'ok'
      );
    } catch (err) {
      showPlayerActionError('[data-rename-error]', err, 'nicks-verified.sql');
    }
    return;
  }

  /* ── Форум: награда репутацией ── */
  const repForm = e.target.closest('[data-rep-form]');
  if (repForm) {
    e.preventDefault();
    const modal = repForm.closest('[data-rep-modal]');
    const userId = modal?.dataset.playerId;
    const nick = modal?.querySelector('[data-rep-nick]')?.textContent ?? '';
    const delta = Number(repForm.elements.delta?.value);
    const reason = String(repForm.elements.reason?.value ?? '').trim();

    try {
      /*
        Ни диапазона, ни длины здесь не проверяют: границы держит база, и
        панель повторяет их только атрибутами поля. Проверить дважды — значит
        однажды разойтись словами, а отказ должен приходить тем же текстом,
        который игрок потом увидит в своей истории.
      */
      await forum.grantReputation(userId, delta, reason);
      repForm.reset();
      // Окно не закрываем: награды выдают по несколько за раз, и перетыкать
      // «⋯» ради второй строки истории никто не будет.
      await loadRepHistory(userId);
      showForumResult(
        '[data-rep-error]',
        `<b>${esc(nick)}: ${delta > 0 ? '+' : ''}${delta} очков.</b> Запись видна игроку и осталась
         в истории навсегда; убрать очки можно только обратной записью с своей причиной.`,
        'ok'
      );
    } catch (err) {
      showPlayerActionError('[data-rep-error]', err, '20260926-author-thanks.sql');
    }
    return;
  }

  const form = e.target.closest('[data-login]');
  if (!form) return;
  e.preventDefault();

  const nick = String(form.nick?.value ?? '').trim();
  const password = String(form.password?.value ?? '');
  if (!nick || !password) return;

  const button = form.querySelector('button[type="submit"]');
  if (button) {
    button.disabled = true;
    button.textContent = 'Проверяем…';
  }

  try {
    account = await signIn(nick, password);
    await boot();
  } catch (err) {
    showLogin(String(err?.message ?? err));
  }
});

document.addEventListener('click', async (e) => {
  const restrictPreset = e.target.closest('[data-restrict-preset]');
  if (restrictPreset) {
    const form = restrictPreset.closest('[data-restrict-form]');
    const [ruleId, duration] = String(restrictPreset.dataset.restrictPreset || '').split(':');
    if (form?.elements.ruleId && form?.elements.duration) {
      form.elements.ruleId.value = ruleId;
      form.elements.duration.value = duration;
      form.elements.note.focus();
    }
    return;
  }
  if (!e.target.closest) return;

  /* ── Промокоды: правка, отмена, удаление, повтор ── */
  if (e.target.closest('[data-promo-reload]')) {
    if (view?.promo) view.promo.loaded = false;
    loadPromoScreen(true);
    return;
  }

  const promoEdit = e.target.closest('[data-promo-edit]');
  if (promoEdit) {
    const item = view?.promo?.items?.find((row) => row.id === promoEdit.dataset.promoEdit);
    if (item) {
      view.promo.form = {
        id: item.id,
        code: item.code,
        status: item.status,
        rewards: item.rewards ?? '',
        added_on: String(item.added_on ?? '').slice(0, 10),
      };
      view.promo.result = '';
      render();
      revealForm('[data-promo-form]');
    }
    return;
  }

  if (e.target.closest('[data-promo-cancel]')) {
    if (view?.promo) {
      view.promo.form = blankPromoCode();
      view.promo.result = '';
      render();
    }
    return;
  }

  const promoDelete = e.target.closest('[data-promo-delete]');
  if (promoDelete) {
    const code = promoDelete.dataset.promoCode || 'этот код';
    if (!confirm(`Удалить «${code}» из ручного списка? Автоматическая запись, если она есть, снова станет видна.`)) return;
    try {
      await deletePromoCode(promoDelete.dataset.promoDelete);
      if (view?.promo?.form?.id === promoDelete.dataset.promoDelete) {
        view.promo.form = blankPromoCode();
      }
      await reloadPromoCodes(`<b>Код «${esc(code)}» удалён.</b>`);
    } catch (err) {
      if (view?.promo) {
        view.promo.result = `<span class="adm-error">${esc(err?.message ?? err)}</span>`;
        render();
      }
    }
    return;
  }

  /*
    Меню действий игрока: клик мимо открытого «⋯» закрывает его, а открытие
    соседнего — закрывает предыдущее. Своё меню не трогаем: его переключает
    сам <details>.
  */
  const clickedMenu = e.target.closest('details[data-player-menu]');
  for (const menu of document.querySelectorAll('details[data-player-menu][open]')) {
    if (menu !== clickedMenu) menu.open = false;
  }

  if (e.target.closest('[data-logout]')) {
    /*
      Выход из панели выкидывает и с форума: учётная запись одна. Раньше это
      были разные вещи — здесь отзывался токен GitHub, а сессия форума жила
      своей жизнью.

      Карта прав стирается вместе с входом: следующему вошедшему не должны
      достаться чужие права, даже если он прочитает тот же браузер.
    */
    await signOut();
    account = null;
    forgetRights();
    showLogin();
    return;
  }

  if (e.target.closest('[data-admin-theme]')) {
    applyAdminTheme(adminTheme === 'light' ? 'dark' : 'light');
    render();
    return;
  }
  if (e.target.closest('[data-refresh]') || e.target.closest('[data-retry]')) {
    boot();
    return;
  }

  /* ── Форум: игроки и жалобы ── */

  if (e.target.closest('[data-forum-reload]')) {
    // Сбрасываем метку загрузки, иначе экран решит, что данные уже есть.
    if (view?.forum) view.forum.loadedFor = null;
    render();
    return;
  }

  const reviewBtn = e.target.closest('[data-recovery-review]');
  if (reviewBtn) {
    await reviewRecovery(reviewBtn);
    return;
  }

  const restrictBtn = e.target.closest('[data-player-restrict]');
  if (restrictBtn) {
    openPlayerModal('[data-restrict-modal]', restrictBtn.dataset.playerNick, restrictBtn.dataset.playerRestrict);
    return;
  }
  if (e.target.closest('[data-restrict-cancel]')) {
    closePlayerModal('[data-restrict-modal]');
    return;
  }

  /*
    Снятие частной тишины — без подтверждения, как отметка блогера: мера
    обратима тем же окном в одну секунду, а вот наложение её подтверждения не
    просит сознательно, потому что и оно снимается здесь же.
  */
  const muteClear = e.target.closest('[data-section-mute-clear]');
  if (muteClear) {
    const modal = muteClear.closest('[data-restrict-modal]');
    const userId = modal?.dataset.playerId;
    const category = String(muteClear.dataset.sectionMuteClear);
    muteClear.disabled = true;
    try {
      await forum.clearSectionMute(userId, category);
      await loadSectionMutes(userId);
      showForumResult(
        '[data-section-mute-error]',
        `<b>Раздел «${esc(categoryLabel(category))}» снова открыт.</b> Ограничения игрока при этом не менялись.`,
        'ok'
      );
    } catch (err) {
      if (muteClear.isConnected) muteClear.disabled = false;
      showPlayerActionError('[data-section-mute-error]', err, '20260925-section-mute.sql');
    }
    return;
  }

  const deleteBtn = e.target.closest('[data-player-delete]');
  if (deleteBtn) {
    openPlayerModal('[data-delete-modal]', deleteBtn.dataset.playerNick, deleteBtn.dataset.playerDelete);
    return;
  }
  if (e.target.closest('[data-delete-player-cancel]')) {
    closePlayerModal('[data-delete-modal]');
    return;
  }

  /*
    Роль модератора — без окна и без подтверждения. Действие обратимо одним
    нажатием той же кнопки, поэтому спрашивать «вы уверены» значило бы просить
    подтверждение у того, кто и так может отменить.
  */
  const modBtn = e.target.closest('[data-player-moderator]');
  if (modBtn) {
    const nick = modBtn.dataset.playerModerator;
    const allow = modBtn.dataset.playerAllow === '1';

    modBtn.disabled = true;

    try {
      await setModerator(nick, allow);
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        allow
          ? `<b>${esc(nick)} теперь модератор.</b> Может разбирать жалобы, удалять чужие записи и править данные сайта. GitHub для этого не нужен.`
          : `<b>${esc(nick)} больше не модератор.</b> Права закроются при следующем входе.`,
        'ok'
      );
    } catch (err) {
      if (modBtn.isConnected) {
        modBtn.disabled = false;
      }
      showPlayerActionError('[data-players-result]', err, 'site-data.sql');
    }
    return;
  }

  /*
    Отметка блогера — без окна и без подтверждения, как роль модератора:
    действие обратимо одним нажатием той же кнопки.
  */
  const blogBtn = e.target.closest('[data-player-blogger]');
  if (blogBtn) {
    const nick = blogBtn.dataset.playerNick;
    const isBlogger = blogBtn.dataset.playerBlog === '1';

    blogBtn.disabled = true;

    try {
      await forum.setBlogger(blogBtn.dataset.playerBlogger, !isBlogger);
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        isBlogger
          ? `<b>${esc(nick)} больше не блогер.</b> Отметка снята, его записи в «Блогах» остались на месте.`
          : `<b>${esc(nick)} теперь блогер.</b> Его посты получат метку, а на странице появится блок блога с просмотрами.`,
        'ok'
      );
    } catch (err) {
      if (blogBtn.isConnected) {
        blogBtn.disabled = false;
      }
      showPlayerActionError('[data-players-result]', err, 'profiles.sql');
    }
    return;
  }

  const leadBtn = e.target.closest('[data-player-leader]');
  if (leadBtn) {
    const nick = leadBtn.dataset.playerNick;
    const isLeader = leadBtn.dataset.playerLead === '1';
    const alliance = (leadBtn.dataset.playerAlliance || '').trim();

    /*
      Снятие — пустой тег. Назначение всегда проходит через окно ниже:
      тег альянса игрока из профиля подставляется, но его можно проверить
      или поправить до подтверждения.
      Раньше сюда уходил boolean, и база делала человека «лидером TRUE».
    */
    if (!isLeader) {
      openPlayerModal('[data-leader-modal]', nick, leadBtn.dataset.playerLeader, { leaderTag: alliance });
      return;
    }

    leadBtn.disabled = true;
    try {
      await forum.setLeader(leadBtn.dataset.playerLeader, isLeader ? '' : alliance);
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        isLeader
          ? `<b>${esc(nick)} больше не лидер.</b> Созданные им чаты остались — закрыть их можно на вкладке «Чаты».`
          : `<b>${esc(nick)} теперь лидер альянса ${esc(alliance.toUpperCase())}.</b> Он может создавать закрытые чаты и давать код приглашения; ник автоматически подтверждён.`,
        'ok'
      );
    } catch (err) {
      if (leadBtn.isConnected) {
        leadBtn.disabled = false;
      }
      showPlayerActionError('[data-players-result]', err, 'leaders.sql');
    }
    return;
  }

  if (e.target.closest('[data-leader-cancel]')) {
    closePlayerModal('[data-leader-modal]');
    return;
  }

  /*
    Проверка ника — без окна, как отметка блогера: действие обратимо тем же
    нажатием. «Проверен» = ник подтверждён владельцем; непроверенный не может
    создавать чаты и носит серую метку у ника.
  */
  const verBtn = e.target.closest('[data-player-verify]');
  if (verBtn) {
    const nick = verBtn.dataset.playerNick;
    const isVerified = verBtn.dataset.playerVer === '1';
    verBtn.disabled = true;
    try {
      await forum.setVerified(verBtn.dataset.playerVerify, !isVerified);
      view.forum.loadedFor = null;
      render();
      showForumResult(
        '[data-players-result]',
        isVerified
          ? `<b>${esc(nick)} больше не проверен.</b> Право создавать чаты закрыто до новой проверки.`
          : `<b>${esc(nick)} теперь проверенный игрок.</b> У ника появилась метка, и он может открыть чат.`,
        'ok'
      );
    } catch (err) {
      if (verBtn.isConnected) {
        verBtn.disabled = false;
      }
      showPlayerActionError('[data-players-result]', err, 'nicks-verified.sql');
    }
    return;
  }

  /* Переименование игрока вместе с его историей. */
  const renameBtn = e.target.closest('[data-player-rename]');
  if (renameBtn) {
    const userId = renameBtn.dataset.playerRename;
    openPlayerModal('[data-rename-modal]', renameBtn.dataset.playerNick, userId);
    const box = root.querySelector('[data-nick-history]');
    if (box) {
      box.innerHTML = '<li class="muted">Загружаем…</li>';
      try {
        if (typeof forum.nickHistory !== 'function') {
          box.innerHTML = '<li class="muted">История переименований недоступна.</li>';
        } else {
          const rows = await forum.nickHistory(userId);
          box.innerHTML = rows.length
            ? rows.map((h) => {
                const when = h.createdAt instanceof Date ? h.createdAt : new Date(h.createdAt);
                const pad = (n) => String(n).padStart(2, '0');
                const stamp = `${pad(when.getDate())}.${pad(when.getMonth() + 1)} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
                const who = h.changedBy ? 'владелец' : 'сам игрок';
                return `<li class="adm-reserved__item">
                  <span class="muted">${esc(stamp)}</span>
                  <code>${esc(h.oldNick)} → ${esc(h.newNick)}</code>
                  <span class="muted">${esc(who)}${h.reason ? ` · ${esc(h.reason)}` : ''}</span>
                </li>`;
              }).join('')
            : '<li class="muted">Переименований ещё не было.</li>';
        }
      } catch (err) {
        box.innerHTML = `<li class="muted">${esc(String(err?.message ?? err))}</li>`;
      }
    }
    return;
  }
  if (e.target.closest('[data-rename-cancel]')) {
    closePlayerModal('[data-rename-modal]');
    return;
  }

  /*
    Награда репутацией. Кнопка стоит под «⋯» не от экономии места: действие
    необратимо по смыслу (история дополняется, а не правится), и держать его
    рядом с обратимыми чипами roles нельзя — промах по ним не требует причины.
  */
  const repBtn = e.target.closest('[data-player-rep]');
  if (repBtn) {
    const userId = repBtn.dataset.playerRep;
    openPlayerModal('[data-rep-modal]', repBtn.dataset.playerNick, userId);
    await loadRepHistory(userId);
    return;
  }
  if (e.target.closest('[data-rep-cancel]')) {
    closePlayerModal('[data-rep-modal]');
    return;
  }

  /* ── Форум: чаты ── */

  const chatOpen = e.target.closest('[data-chat-open]');
  if (chatOpen) {
    const id = chatOpen.dataset.chatOpen;
    view.forum.chatOpenId = view.forum.chatOpenId === id ? null : id;
    view.forum.chatMessages = null;
    view.forum.chatMembers = null;
    view.forum.chatError = '';
    render();
    if (view.forum.chatOpenId) {
      try {
        const [messages, members] = await Promise.all([
          forum.listChatMessages(id, { limit: 100 }),
          forum.listChatMembers(id),
        ]);
        if (view.forum.chatOpenId !== id) return;
        view.forum.chatMessages = messages;
        view.forum.chatMembers = members;
      } catch (err) {
        view.forum.chatError = String(err?.message ?? err);
      }
      render();
    }
    return;
  }

  const chatClose = e.target.closest('[data-chat-close]');
  if (chatClose) {
    const id = chatClose.dataset.chatClose;
    const closing = chatClose.dataset.chatClosed !== '1';
    const reason = closing ? (prompt('Причина закрытия (увидят участники):', 'по решению модерации') ?? null) : '';
    if (reason === null) return;
    chatClose.disabled = true;
    try {
      await forum.updateChat(id, { closed: closing, closedReason: reason });
      view.forum.loadedFor = null;
      render();
      showForumResult('[data-chats-result]', closing ? '<b>Чат закрыт.</b> Писать в него больше нельзя, история осталась.' : '<b>Чат снова открыт.</b>', 'ok');
    } catch (err) {
      chatClose.disabled = false;
      showForumResult('[data-chats-result]', esc(String(err?.message ?? err)), 'err');
    }
    return;
  }

  const chatDelete = e.target.closest('[data-chat-delete]');
  if (chatDelete) {
    const title = chatDelete.dataset.chatTitle || 'чат';
    if (!confirm(`Удалить «${title}» со всеми сообщениями? Это необратимо.`)) return;
    chatDelete.disabled = true;
    try {
      await forum.adminDeleteChat(chatDelete.dataset.chatDelete);
      view.forum.loadedFor = null;
      view.forum.chatOpenId = null;
      render();
      showForumResult('[data-chats-result]', `<b>«${esc(title)}» удалён.</b>`, 'ok');
    } catch (err) {
      chatDelete.disabled = false;
      showForumResult('[data-chats-result]', esc(String(err?.message ?? err)), 'err');
    }
    return;
  }

  const chatKick = e.target.closest('[data-chat-kick]');
  if (chatKick) {
    const id = view.forum.chatOpenId;
    if (!id || !confirm('Выгнать из чата?')) return;
    chatKick.disabled = true;
    try {
      await forum.kickChatMember(id, chatKick.dataset.chatKick);
      view.forum.chatMembers = await forum.listChatMembers(id);
      render();
    } catch (err) {
      chatKick.disabled = false;
      showForumResult('[data-chats-result]', esc(String(err?.message ?? err)), 'err');
    }
    return;
  }

  const chatMsgDel = e.target.closest('[data-chat-msg-delete]');
  if (chatMsgDel) {
    const reason = prompt('Причина удаления (увидят участники):', 'нарушение правил');
    if (reason === null) return;
    chatMsgDel.disabled = true;
    try {
      await forum.deleteChatMessage(chatMsgDel.dataset.chatMsgDelete, reason);
      const m = (view.forum.chatMessages ?? []).find((x) => x.id === chatMsgDel.dataset.chatMsgDelete);
      if (m) { m.deleted = true; m.deletedReason = reason; }
      render();
    } catch (err) {
      chatMsgDel.disabled = false;
      showForumResult('[data-chats-result]', esc(String(err?.message ?? err)), 'err');
    }
    return;
  }

  const dismiss = e.target.closest('[data-report-dismiss]');
  if (dismiss) {
    resolveReport(dismiss.dataset.reportDismiss);
    return;
  }

  const reportDelete = e.target.closest('[data-report-delete]');
  if (reportDelete) {
    const [targetType, targetId] = reportDelete.dataset.reportTarget.split(':');
    deleteByReport({
      reportId: reportDelete.dataset.reportDelete,
      ruleId: reportDelete.dataset.reportRule,
      targetType,
      targetId,
    });
    return;
  }

  const reportRestore = e.target.closest('[data-report-restore]');
  if (reportRestore) {
    const [targetType, targetId] = reportRestore.dataset.reportRestore.split(':');
    try {
      await forum.restoreAutoHiddenContent(targetType, targetId);
      view.forum.loadedFor = null;
      render();
      showForumResult('[data-moderation-result]', '<b>Материал восстановлен.</b>', 'ok');
    } catch (err) { showForumResult('[data-moderation-result]', esc(String(err?.message ?? err)), 'err'); }
    return;
  }

  const appealReview = e.target.closest('[data-appeal-review]');
  if (appealReview) {
    await reviewAppealRequest(appealReview);
    return;
  }

  const weekPubAlliancesBtn = e.target.closest('[data-week-publish-alliances]');
  if (weekPubAlliancesBtn) {
    publishAlliancesFromWeek(weekPubAlliancesBtn);
    return;
  }

  const mark = e.target.closest('[data-mark]');
  if (mark) {
    const cell = mark.closest('[data-cell]');
    if (cell) toggleMark(cell, mark.dataset.mark);
    return;
  }

  /*
    «Только неотмеченные» переключается на месте, без render(): перерисовка
    экрана выбросила бы курсор из поля поиска, а эти два действия выполняют
    вместе — ищут и фильтруют.
  */
  const onlyEmptyBtn = e.target.closest('[data-cell-only-empty]');
  if (onlyEmptyBtn) {
    if (!view) return;
    view.weekFilter = { ...(view.weekFilter ?? {}), onlyEmpty: !view.weekFilter?.onlyEmpty };
    onlyEmptyBtn.classList.toggle('is-on', view.weekFilter.onlyEmpty);
    onlyEmptyBtn.setAttribute('aria-pressed', view.weekFilter.onlyEmpty ? 'true' : 'false');
    refreshWeekFilters();
    return;
  }

  if (e.target.closest('[data-mass-loss]')) {
    askMassLoss();
    return;
  }

  if (e.target.closest('[data-mass-confirm]')) {
    applyMassLoss();
    return;
  }

  const massCancel = e.target.closest('[data-mass-cancel]');
  if (massCancel) {
    const box = massCancel.closest('[data-mass-box]');
    if (box) {
      box.hidden = true;
      box.innerHTML = '';
    }
    return;
  }

  if (e.target.closest('[data-preview-toggle]')) {
    togglePreview();
    return;
  }

  if (e.target.closest('[data-draft-reset]')) {
    dropDraft(view.weekId);
    view.marks = marksFromRaw(view.raw, view.weekId);
    render();
    return;
  }

  if (e.target.closest('[data-publish]')) {
    publish();
    return;
  }

  if (e.target.closest('[data-week-add]')) {
    addWeek(e.target.closest('[data-week-add]'));
    return;
  }

  /* ── Хронология ── */

  if (e.target.closest('[data-event-new]')) {
    openEventForm(null);
    return;
  }

  const editBtn = e.target.closest('[data-event-edit]');
  if (editBtn) {
    openEventForm(editBtn.dataset.eventEdit);
    return;
  }

  const delBtn = e.target.closest('[data-event-delete]');
  if (delBtn) {
    deleteEventFromList(delBtn.dataset.eventDelete);
    return;
  }

  const typeBtn = e.target.closest('[data-event-type]');
  if (typeBtn && view.eventDraft) {
    view.eventDraft = { ...view.eventDraft, type: typeBtn.dataset.eventType };
    render();
    return;
  }

  if (e.target.closest('[data-event-image-clear]') && view.eventDraft) {
    // «Убрать» всегда значит «картинки не будет»: и невыгруженный выбор,
    // и уже опубликованную ссылку снимаем одной и той же кнопкой.
    revokePendingImages(view.eventDraft);
    view.eventDraft = { ...view.eventDraft, _pendingImages: [], _imageError: null, imageUrl: '', imageUrls: [] };
    render();
    return;
  }

  if (e.target.closest('[data-event-cancel]')) {
    closeEventForm();
    return;
  }

  if (e.target.closest('[data-event-save]')) {
    saveEventToList();
    return;
  }

  if (e.target.closest('[data-events-reset]')) {
    (view.events ?? []).forEach(revokePendingImages);
    dropEventsDraft();
    view.events = eventsFromRaw(view.raw);
    view.eventDraft = null;
    render();
    return;
  }

  if (e.target.closest('[data-events-publish]')) {
    publishEvents();
    return;
  }

  /* ── Альянсы ── */

  if (e.target.closest('[data-alliance-new]')) {
    openAllianceForm(null);
    return;
  }

  const allyEditBtn = e.target.closest('[data-alliance-edit]');
  if (allyEditBtn) {
    openAllianceForm(allyEditBtn.dataset.allianceEdit);
    return;
  }

  const allyDelBtn = e.target.closest('[data-alliance-delete]');
  if (allyDelBtn) {
    deleteAllianceFromList(allyDelBtn.dataset.allianceDelete);
    return;
  }

  const allyToggleBtn = e.target.closest('[data-alliance-toggle]');
  if (allyToggleBtn) {
    toggleAllianceActive(allyToggleBtn.dataset.allianceToggle);
    return;
  }

  const allyActiveChoice = e.target.closest('[data-alliance-active-choice]');
  if (allyActiveChoice && view.allianceDraft) {
    const nextActive = allyActiveChoice.dataset.allianceActiveChoice === 'true';
    view.allianceDraft = {
      ...view.allianceDraft,
      active: nextActive,
      ...(nextActive ? { mergedInto: '' } : {}),
    };
    render();
    return;
  }

  if (e.target.closest('[data-alliance-cancel]')) {
    closeAllianceForm();
    return;
  }

  if (e.target.closest('[data-alliance-save]')) {
    saveAllianceToList();
    return;
  }

  if (e.target.closest('[data-alliances-reset]')) {
    dropAlliancesDraft();
    view.alliances = alliancesFromRaw(view.raw);
    view.allianceDraft = null;
    render();
    return;
  }

  const allyPublishBtn = e.target.closest('[data-alliances-publish]');
  if (allyPublishBtn) {
    publishAlliances(allyPublishBtn);
    return;
  }

  /* ── Президентская доска ── */
  if (e.target.closest('[data-president-save]')) { savePresidentToList(); return; }
  if (e.target.closest('[data-president-reset]')) {
    dropTextsDraft(); view.texts = textsFromRaw(view.raw); view.presidentDraft = presidentBoardFromTexts(view.texts); render(); return;
  }
  if (e.target.closest('[data-president-publish]')) { savePresidentToList(); publishTexts(); return; }

  /* ── Роли руководства ── */
  const colorOpen = e.target.closest('[data-guide-color-open]');
  if (colorOpen) { openGuideColorModal(colorOpen); return; }
  const modalColor = e.target.closest('[data-guide-modal-color]');
  if (modalColor) {
    view.colorDraft = modalColor.dataset.guideModalColor;
    const input = root.querySelector('[data-guide-color-hex]');
    if (input) input.value = view.colorDraft.toUpperCase();
    updateColorModalPreview(view.colorDraft);
    return;
  }
  if (e.target.closest('[data-guide-color-close]')) { closeGuideColorModal(); return; }
  if (e.target.closest('[data-guide-color-apply]')) { applyGuideColor(); return; }
  if (e.target.closest('[data-guide-add]')) { addGuideRole(); return; }
  if (e.target.closest('[data-guide-extra-add]')) {
    collectGuideDraftFromDom();
    saveGuideToList();
    view.guideDraft = { ...view.guideDraft, extraBlocks: [...(view.guideDraft.extraBlocks ?? []), { title: 'Новый блок', body: '', tone: 'cyan' }] };
    render(); return;
  }
  const extraRemove = e.target.closest('[data-guide-extra-remove]');
  if (extraRemove) {
    collectGuideDraftFromDom();
    const index = Number(extraRemove.dataset.guideExtraRemove);
    view.guideDraft = { ...view.guideDraft, extraBlocks: (view.guideDraft.extraBlocks ?? []).filter((_, i) => i !== index) };
    saveGuideToList();
    render(); return;
  }
  const guideRemove = e.target.closest('[data-guide-remove]');
  if (guideRemove) { removeGuideRole(Number(guideRemove.dataset.guideRemove)); return; }
  if (e.target.closest('[data-guide-save]')) { saveGuideToList(); return; }
  if (e.target.closest('[data-guide-reset]')) {
    dropTextsDraft(); view.texts = textsFromRaw(view.raw); view.guideDraft = guideFromTexts(view.texts); render(); return;
  }

  /*
    Публикация текстов со страницы «Малым алам». У «Президента» своя ветка
    выше: она сначала переносит доску в рабочий список, а потом зовёт тот же
    publishTexts.
  */
  if (e.target.closest('[data-texts-publish]')) {
    publishTexts();
    return;
  }
});

/*
  Событие toggle не всплывает, поэтому слушатель ставится на фазе захвата:
  иначе он сработал бы только для того <details>, который висит прямо на
  document, а блок частной тишины живёт в глубине окна.
*/
document.addEventListener('toggle', (e) => {
  const panel = e.target?.closest?.('[data-section-mute-panel]');
  if (!panel || !panel.open) return;
  loadSectionMutes(panel.closest('[data-restrict-modal]')?.dataset.playerId);
}, true);

/*
  Номер сервера пишут руками, поэтому слушаем input, а не change: иначе
  человек введёт номер, нажмёт «Опубликовать» — и уйдёт коммит без номера,
  потому что поле не потеряло фокус.
*/
document.addEventListener('input', (e) => {
  const playerSearch = e.target.closest?.('[data-player-search]');
  if (playerSearch) {
    const query = playerSearch.value.trim().toLowerCase();
    document.querySelectorAll('[data-player-search-text]').forEach((row) => {
      row.hidden = Boolean(query) && !row.dataset.playerSearchText.includes(query);
    });
    return;
  }

  /*
    Поиск по клеткам недели. Слушаем input, а не change: человек вводит «kop»,
    видит одну клетку и тут же тыкает по ней — поле при этом фокус не теряет,
    и на change он бы не попал до самого конца работы.
  */
  const cellQuery = e.target.closest?.('[data-cell-query]');
  if (cellQuery && view) {
    view.weekFilter = { ...(view.weekFilter ?? {}), q: cellQuery.value };
    refreshWeekFilters();
    return;
  }

  const presidentField = e.target.closest?.('[data-president-field]');
  if (presidentField && view?.presidentDraft) {
    collectPresidentFromDom();
    savePresidentToList();
    /*
      Превью доски обновляем сразу: человек смотрит на карточку, которую
      собирается опубликовать, и она должна отвечать на каждую букву.
    */
    const box = e.target.closest('[data-president-editor]');
    const nameEl = box?.querySelector('[data-president-preview-name]');
    const allyEl = box?.querySelector('[data-president-preview-alliance]');
    const labelEl = box?.querySelector('[data-president-preview-label]');
    const noteEl = box?.querySelector('[data-president-preview-note]');
    if (nameEl) nameEl.textContent = view.presidentDraft.name || '';
    if (allyEl) allyEl.textContent = view.presidentDraft.alliance || '';
    if (labelEl) labelEl.textContent = view.presidentDraft.label || '';
    if (noteEl) noteEl.textContent = view.presidentDraft.note || '';
    return;
  }
  /*
    Поля формы события пишем в состояние на каждый ввод и НЕ перерисовываем:
    перерисовка на каждую букву уносила бы курсор в конец строки.
  */
  const field = e.target.closest?.('[data-event-field]');
  if (field && view?.eventDraft) {
    view.eventDraft = { ...view.eventDraft, [field.dataset.eventField]: e.target.value };
  }

  // Поля формы альянса — тег, название, цвет, заметка. Цвет тоже сюда:
  // нативный `<input type="color">` шлёт те же события input/change.
  const allyField = e.target.closest?.('[data-alliance-field]');
  if (allyField && view?.allianceDraft) {
    const key = allyField.dataset.allianceField;
    view.allianceDraft = { ...view.allianceDraft, [key]: e.target.value };

    /*
      «Слился с» — выбор из списка, а не набор текста, поэтому курсору
      здесь ничего не грозит и перерисовку можно не бояться, в отличие от
      остальных полей формы. А отражать выбор нужно сразу: иначе чипсы
      «В игре» / «Распался» разойдутся с тем, что реально уйдёт в данные.
    */
    if (key === 'mergedInto') {
      if (e.target.value) view.allianceDraft.active = false;
      render();
    }
  }

  const guideRole = e.target.closest?.('[data-guide-role]');
  const guideExtra = e.target.closest?.('[data-guide-extra]');
  const colorHex = e.target.closest?.('[data-guide-color-hex]');
  if (colorHex) {
    view.colorDraft = colorHex.value.trim();
    const error = root.querySelector('[data-guide-color-error]');
    if (error) error.hidden = !colorHex.value || isHexColor(colorHex.value);
    updateColorModalPreview(colorHex.value);
  }

  const guideField = e.target.closest?.('[data-guide-field]');
  if (guideField && guideField.type === 'color') {
    const picker = guideField.closest('[data-guide-color-picker]');
    const output = picker?.querySelector('[data-guide-color-output]');
    if (output) { output.textContent = guideField.value; output.style.setProperty('--picker-color', guideField.value); }
  }
  if (guideField && guideExtra && view?.guideDraft) {
    const index = Number(guideExtra.dataset.guideExtra);
    const block = view.guideDraft.extraBlocks?.[index];
    if (block) view.guideDraft = { ...view.guideDraft, extraBlocks: view.guideDraft.extraBlocks.map((item, i) => i === index ? { ...item, [guideField.dataset.guideField]: guideField.value } : item) };
  } else if (guideField && view?.guideDraft) {
    if (guideRole) {
      const index = Number(guideRole.dataset.guideRole);
      const role = view.guideDraft.roles[index];
      if (role) {
        const key = guideField.dataset.guideField;
        role[key] = key === 'items'
          ? guideField.value.split(/\n/).map((item) => item.trim()).filter(Boolean)
          : guideField.type === 'checkbox' ? guideField.checked : guideField.value;
      }
    } else {
      const key = guideField.dataset.guideField;
      view.guideDraft = { ...view.guideDraft, [key]: guideField.value };
    }
  }
  // Черновик пишем на каждый ввод — и для ролей, и для доп.блоков: иначе
  // закрытая сразу после набора вкладка теряла последнее слово.
  if (guideField && view?.guideDraft) syncGuideDraft();
});

/*
  Выбор картинки. Обработка (сжатие) идёт сразу — она локальная, сети не
  трогает, и без неё поле показало бы либо ничего, либо тяжеленный оригинал.
  Сама загрузка в репозиторий отложена до «Опубликовать» (см. publishEvents):
  до этой кнопки ни один байт никуда не уходит.
*/
async function processEventFiles(files) {
  if (!view?.eventDraft || view.eventDraft._imageBusy) return;
  const validFiles = [...files].filter((file) => file?.type?.startsWith('image/'));
  if (!validFiles.length) return;

  // Новая партия добавляется к уже выбранным фото, а не заменяет их.
  const previousItems = view.eventDraft._pendingImages ?? [];
  const busyForm = { ...view.eventDraft, _imageBusy: true, _imageError: null, _pendingImages: previousItems };
  view.eventDraft = busyForm;
  render();

  let patch;
  try {
    const items = await Promise.all(validFiles.map(async (file) => {
      const blob = await prepareImage(file);
      return { blob, previewUrl: URL.createObjectURL(blob) };
    }));
    patch = { _imageBusy: false, _pendingImages: [...previousItems, ...items] };
  } catch (err) {
    patch = { _imageBusy: false, _imageError: String(err?.message ?? err) };
  }

  if (view.eventDraft !== busyForm) return;
  view.eventDraft = { ...view.eventDraft, ...patch };
  render();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && root.querySelector('[data-guide-color-modal]:not([hidden])')) closeGuideColorModal();
  // Окна игроков закрываются тем же жестом, что и остальные: Esc — самый
  // ожидаемый способ убрать модалку, а раньше он работал только у палитры.
  if (e.key === 'Escape') {
    for (const sel of ['[data-restrict-modal]', '[data-delete-modal]', '[data-rename-modal]', '[data-leader-modal]', '[data-rep-modal]']) {
      if (root.querySelector(`${sel}:not([hidden])`)) { closePlayerModal(sel); break; }
    }
  }
});

document.addEventListener('change', (e) => {
  const input = e.target.closest?.('[data-event-image-input]');
  if (!input) return;
  processEventFiles(input.files ?? []);
  // Позволяет повторно выбрать тот же файл после удаления или дозагрузки.
  input.value = '';
});

document.addEventListener('dragover', (e) => {
  const drop = e.target.closest?.('[data-event-image-drop]');
  if (!drop || view?.eventDraft?._imageBusy) return;
  e.preventDefault();
  drop.classList.add('is-drag');
});

document.addEventListener('dragleave', (e) => {
  const drop = e.target.closest?.('[data-event-image-drop]');
  if (drop && !drop.contains(e.relatedTarget)) drop.classList.remove('is-drag');
});

document.addEventListener('drop', (e) => {
  const drop = e.target.closest?.('[data-event-image-drop]');
  if (!drop) return;
  e.preventDefault();
  drop.classList.remove('is-drag');
  processEventFiles(e.dataTransfer?.files ?? []);
});

window.addEventListener('hashchange', render);
boot();

// Select и checkbox на некоторых мобильных браузерах не всегда дают input-событие.
// Дублируем фиксацию на change, чтобы такие поля не терялись.
document.addEventListener('change', (e) => {
  const field = e.target.closest?.('[data-guide-field]');
  if (!field || !view?.guideDraft) return;
  const roleEl = field.closest('[data-guide-role]');
  const extraEl = field.closest('[data-guide-extra]');
  if (roleEl) {
    const index = Number(roleEl.dataset.guideRole);
    const role = view.guideDraft.roles[index];
    if (role) role[field.dataset.guideField] = field.type === 'checkbox' ? field.checked : field.value;
  } else if (extraEl) {
    const index = Number(extraEl.dataset.guideExtra);
    view.guideDraft.extraBlocks[index] = { ...view.guideDraft.extraBlocks[index], [field.dataset.guideField]: field.value };
  } else {
    view.guideDraft = { ...view.guideDraft, [field.dataset.guideField]: field.value };
  }
  syncGuideDraft();
});

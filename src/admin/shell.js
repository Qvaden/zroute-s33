import { esc, plural } from '../ui/helpers.js';
import { draftWeekIds } from './draft.js';

/**
 * Каркас панели: шапка, меню, подвал.
 *
 * Вынесено из main.js отдельной чистой функцией по той же причине, по которой
 * страницы сайта — чистые функции: так каркас можно отрисовать без браузера.
 * Это нужно и тесту, и превью для показа — иначе единственный способ увидеть
 * панель был бы «зайти с рабочим токеном», а значит её нельзя ни проверить,
 * ни показать, не выдав доступ.
 *
 * ЧИСЛО В БРЕНДЕ.
 *   Панель правит один набор, и номер в шапке — именно он: сервер сайта из
 *   `config.js`. Ряд выбора с кнопками на каждый разрешённый сервер был и убран
 *   вместе с выбором сервера на сайте; объяснение цены — в шапке
 *   src/admin/target.js.
 *
 * @param {{
 *   screens: {id: string, label: string}[],
 *   activeId: string,
 *   inner: string,
 *   login?: string,
 *   role?: string,
 *   canPush?: boolean,
 *   weekIds?: string[],
 *   server?: number|null,
 * }} opts
 */
export function renderShell({
  screens, activeId, inner, login = '', role = '', canPush = true, weekIds,
  server = null, theme = 'dark', alliancesDraft = false,
}) {
  /*
    Значок незаконченного ввода виден с любого экрана. Черновик живёт
    в браузере и молча ждёт публикации — без напоминания неделя может
    просидеть в нём до следующего VS, и никто не поймёт, почему на сайте пусто.

    Показываем только черновики существующих недель. После переномерации
    недель (W31 → W1) в браузере остаются черновики со старыми ключами:
    значок вёл бы на неделю, которой больше нет. Сам черновик не удаляем —
    вдруг это чья-то незаконченная работа, а данные восстановят.
  */
  const known = weekIds ? new Set(weekIds) : null;
  const drafts = draftWeekIds().filter((id) => !known || known.has(id));

  return `
    <header class="adm-top">
      <a class="adm-top__brand" href="#/overview">
        <b>${server === null ? '—' : esc(server)}</b><span>панель</span>
      </a>
      <nav class="adm-nav">
        ${screens
          .map(
            (s) => `<a href="#/${s.id}" class="adm-nav__link ${s.id === activeId ? 'is-active' : ''}">${esc(s.label)}</a>`
          )
          .join('')}
      </nav>
      <div class="adm-top__right">
        ${
          canPush
            ? ''
            : '<span class="adm-badge" title="Нет права на публикацию — читать можно, менять нельзя">только чтение</span>'
        }
        ${
          drafts.length
            ? `<a href="#/week/${encodeURIComponent(drafts[0])}" class="adm-badge adm-badge--draft"
                  title="Незаконченный ввод ждёт публикации">${
                    drafts.length === 1
                      ? 'черновик'
                      : plural(drafts.length, 'черновик', 'черновика', 'черновиков')
                  }</a>`
            : ''
        }
        ${
          alliancesDraft
            ? `<a href="#/alliances" class="adm-badge adm-badge--draft"
                  title="Неопубликованные изменения в списке альянсов">альянсы · черновик</a>`
            : ''
        }
        <button type="button" class="adm-btn adm-theme-toggle" data-admin-theme
                aria-label="Переключить тему" title="Переключить тему">${theme === 'light' ? 'Тёмная' : 'Светлая'}</button>
        <button type="button" class="adm-btn" data-refresh>Обновить</button>
        <span class="adm-who">
          ${login ? `<b>${esc(login)}</b>` : ''}
          ${role ? `<i class="muted">${esc(role)}</i>` : ''}
        </span>
        <button type="button" class="adm-btn" data-logout>Выйти</button>
      </div>
    </header>

    <main class="adm-main">${inner}</main>

    <footer class="adm-foot">
      <span>Данные живут в базе · панель правит ${server === null ? 'сервер, который не назван в config.js' : `сервер ${esc(server)}`}</span>
      <a href="./index.html">Открыть сайт</a>
    </footer>`;
}

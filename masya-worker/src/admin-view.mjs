import { nicknameMessages } from './nickname.mjs';

const numbers = new Intl.NumberFormat('ru-RU');
const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' });
const statuses = { active: 'В рейтинге', hidden: 'Скрыт', blocked: 'Заблокирован' };
const feedback = {
  ...nicknameMessages,
  hidden: 'Игрок скрыт из рейтинга.', active: 'Игрок возвращён в рейтинг.',
  blocked: 'Участие игрока заблокировано.', unblocked: 'Блокировка снята. Игрок остаётся скрытым.',
  renamed: 'Ник изменён.', unchanged: 'Изменений нет.',
  reset: 'Прогресс игрока сброшен.', delete: 'Карточка перемещена в удалённые.', card_restored: 'Карточка восстановлена.',
};
const actions = { rename: 'Смена ника', hide: 'Скрытие', restore: 'Возврат', block: 'Блокировка', unblock: 'Разблокировка',
  quarantine: 'Ник скрыт по итогам проверки', reset: 'Сброс прогресса', delete: 'Удаление карточки', restore_card: 'Восстановление карточки' };
const actors = { player: 'Игрок', admin: 'Администратор', audit: 'Проверка базы' };
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function page(content, signIn = false) {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>Управление рейтингом Маси</title>
  <link rel="stylesheet" href="/admin.css">
</head>
<body><main${signIn ? ' class="sign-in"' : ''}>${content}</main></body>
</html>`;
}

export function loginPage(error = '') {
  return page(`<h1>Управление рейтингом Маси</h1>
    <form method="post" action="/login" class="login">
      <label for="key">Ключ доступа</label>
      <input id="key" name="key" type="password" maxlength="64" required autocomplete="current-password">
      <button type="submit">Войти</button>
    </form>
    ${error ? '<p role="alert">' + escape(error) + '</p>' : ''}`, true);
}

function playerRow(player, queryString, archived) {
  const control = (action, label) => `
    <form method="post" action="/players/${escape(player.id)}/${action}${escape(queryString)}">
      <button class="${action}" type="submit" aria-label="${label} ${escape(player.nickname)}">${label}</button>
    </form>`;
  const profileLink = (action, label) => '<a href="/players/' + escape(player.id) + '/' + action + escape(queryString) + '">' + label + '</a>';
  const info = `<tr>
    <td><strong>${escape(player.nickname)}</strong><small>${escape(player.id)}</small></td>
    <td class="numeric">${numbers.format(player.balance)}</td>
    <td class="numeric">${numbers.format(player.total_earned)}</td>
    <td class="numeric">${numbers.format(player.flags)}</td>
    <td class="numeric">${numbers.format(player.reports)}</td>
    <td>${dates.format(archived ? player.deleted_at : player.last_seen_at)}</td>`;
  if (archived) {
    return info + `<td>Удалён</td><td>
      <form method="post" action="/players/${escape(player.id)}/restore-card${escape(queryString)}">
        <input type="hidden" name="deletedAt" value="${escape(player.deleted_at)}">
        <button type="submit" class="restore">Восстановить карточку</button>
      </form></td></tr>`;
  }
  let buttons = '';
  if (player.status === 'active') buttons += control('hide', 'Скрыть');
  if (player.status === 'hidden' && !player.nickname_review) buttons += control('restore', 'Вернуть');
  buttons += player.status === 'blocked' ? control('unblock', 'Разблокировать') : control('block', 'Заблокировать');
  return info + `
    <td>${escape(statuses[player.nickname_review && player.status === 'active' ? 'hidden' : player.status] ?? '—')}
      ${player.nickname_review ? '<small>Ник на проверке</small>' : ''}</td>
    <td><div class="row-actions">${buttons}</div><details><summary>Сменить ник</summary>
      <form class="rename" method="post" action="/players/${escape(player.id)}/rename${escape(queryString)}">
        <label>Новый ник <input name="nickname" value="${escape(player.nickname)}" minlength="2" maxlength="24" required></label>
        <button type="submit">Сохранить</button>
      </form>
    </details><div class="row-actions profile-actions">
      ${profileLink('reset', 'Сбросить прогресс')}${profileLink('delete', 'Удалить карточку')}
    </div></td>
  </tr>`;
}

export function confirmProfileAction(action, player, path, back) {
  const reset = action === 'reset';
  const label = reset ? 'Сбросить прогресс' : 'Удалить карточку';
  const message = reset
    ? 'Баланс, заработанные мурчики, покупки и бонусы будут сброшены. В браузере игрока сброс применится при следующем подключении к рейтингу.'
    : 'Карточка исчезнет из админки и публичного рейтинга. Запись об удалении сохранится в журнале.';
  return page(`<h1>${label}?</h1><p><strong>${escape(player.nickname)}</strong></p><p>${message}</p>
    <form method="post" action="${escape(path)}" class="row-actions">
      <input type="hidden" name="epoch" value="${escape(player.progress_epoch)}">
      <button class="block" type="submit" name="confirm" value="yes">${label}</button>
      <a href="${escape(back)}">Отмена</a>
    </form>`);
}

function workersUsage(usage) {
  if (!usage) return '';
  const label = '<h2>Запросы Cloudflare за сегодня</h2>';
  if (usage.status === 'unconfigured') return '<section>' + label + '<p>Доступ к аналитике ещё не настроен.</p></section>';
  if (usage.status !== 'ok') return '<section>' + label + '<p>Не удалось загрузить статистику Cloudflare.</p></section>';
  const format = new Intl.NumberFormat('ru-RU');
  const utc = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'medium' });
  return '<section>' + label
    + '<p>Использовано ≈ <strong>' + format.format(usage.used) + '</strong> · Осталось ≈ <strong>' + format.format(usage.remaining) + '</strong></p>'
    + '<p>Обновлено <time datetime="' + escape(usage.updatedAt) + '">' + escape(utc.format(new Date(usage.updatedAt))) + ' UTC</time>. Весь аккаунт, лимит Workers Free.</p></section>';
}

export function playersPage({ rows, query, number, notice, previous, next, queryString, archived, path, usage }) {
  const message = Object.hasOwn(feedback, notice) ? feedback[notice] : '';
  const table = rows.length ? `
    <div class="table-wrap" tabindex="0" role="region" aria-label="Список игроков">
      <table>
        <thead><tr>
          <th scope="col">Игрок</th><th scope="col" class="numeric">Баланс</th><th scope="col" class="numeric">Заработано</th>
          <th scope="col" class="numeric">Отметки за 7 дней</th><th scope="col" class="numeric">Жалобы на ник</th>
          <th scope="col">${archived ? 'Удалён (UTC)' : 'Был (UTC)'}</th><th scope="col">Статус</th><th scope="col">Действие</th>
        </tr></thead>
        <tbody>${rows.map(player => playerRow(player, queryString, archived)).join('')}</tbody>
      </table>
    </div>` : `<p class="empty">${query ? 'Игроки не найдены.' : archived ? 'Нет удалённых карточек.' : 'Пока нет игроков.'}</p>`;
  return page(`<header><h1>${archived ? 'Удалённые карточки' : 'Управление рейтингом Маси'}</h1>
      <div class="row-actions">
        ${archived ? '<a href="/">К списку игроков</a>' : '<a href="/archive">Удалённые карточки</a>'}
        <a href="/journal">Журнал</a><form method="post" action="/logout"><button type="submit" class="quiet">Выйти</button></form></div>
    </header>
    ${workersUsage(usage)}
    <form method="get" action="${escape(path)}" class="search">
      <label for="q">Ник или ID игрока</label>
      <div><input id="q" name="q" type="search" maxlength="64" value="${escape(query)}" autocomplete="off">
      <button type="submit">Найти</button>${query ? '<a href="' + escape(path) + '">Сбросить</a>' : ''}</div>
    </form>
    ${message ? '<p role="status">' + escape(message) + '</p>' : ''}
    ${table}
    ${previous || next ? `<nav aria-label="Страницы списка">
      ${previous ? `<a href="${escape(previous)}">Назад</a>` : ''}
      <span>Страница ${number}</span>
      ${next ? `<a href="${escape(next)}">Дальше</a>` : ''}
    </nav>` : ''}`);
}

export function journalPage({ rows, query, number, previous, next }) {
  return page(`<header><h1>Журнал модерации</h1><a href="/">К списку игроков</a></header>
    <form method="get" action="/journal" class="search">
      <label for="q">ID игрока</label>
      <div><input id="q" name="q" type="search" maxlength="36" value="${escape(query)}" autocomplete="off">
      <button type="submit">Найти</button>${query ? '<a href="/journal">Сбросить</a>' : ''}</div>
    </form>
    ${rows.length ? `<div class="table-wrap" tabindex="0" role="region" aria-label="Журнал модерации">
      <table><thead><tr><th>Время (UTC)</th><th>Игрок</th><th>Действие</th><th>Кто</th></tr></thead>
      <tbody>${rows.map(row => `<tr><td>${dates.format(row.created_at)}</td>
        <td>${escape(row.old_nickname)}${row.old_nickname !== row.new_nickname ? ' → ' + escape(row.new_nickname) : ''}
        <small>${escape(row.player_id)}</small></td>
        <td>${escape(actions[row.action] ?? row.action)}${row.reason && Object.hasOwn(nicknameMessages, row.reason) ? '<small>' + escape(nicknameMessages[row.reason]) + '</small>' : ''}</td>
        <td>${escape(actors[row.actor] ?? row.actor)}</td></tr>`).join('')}</tbody></table>
    </div>` : '<p class="empty">Записей пока нет.</p>'}
    ${previous || next ? `<nav aria-label="Страницы журнала">
      ${previous ? `<a href="${escape(previous)}">Назад</a>` : ''}<span>Страница ${number}</span>
      ${next ? `<a href="${escape(next)}">Дальше</a>` : ''}</nav>` : ''}`);
}

export const css = `
:root{color-scheme:dark;font:16px/1.45 system-ui,sans-serif;background:#0b1720;color:#e3efef}
*{box-sizing:border-box}
body{margin:0}
main{width:min(74rem,100%);margin:0 auto;padding:clamp(16px,4vw,36px)}
main.sign-in{width:min(28rem,100%);margin-top:clamp(32px,14vh,120px)}
header{display:flex;align-items:center;justify-content:space-between;gap:12px}
h1{font-size:clamp(1.35rem,4vw,2.1rem);margin:0 0 16px;color:#ffe1b3}
header h1{margin:0}
form{margin:0}
.search{margin:22px 0 14px}
label{display:block;color:#abc4cd;margin-bottom:5px;font-weight:600}
.search div{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
input,button{font:inherit;border:1px solid #688089;border-radius:4px;padding:8px 11px;min-height:42px}
input{background:#09151d;color:inherit;width:min(100%,24rem)}
button{cursor:pointer;background:#ffda9d;color:#12242e;font-weight:700}
button:hover{background:#ffedc8}
.quiet,.restore{background:#182f3a;color:#e3efef}
.quiet:hover,.restore:hover{background:#274452}
.hide,.block{background:#2c2426;color:#ffd2bd;border-color:#94675e}
.hide:hover,.block:hover{background:#462e2b}
.row-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.profile-actions{margin-top:5px}
.profile-actions a{display:inline-block;padding:5px 8px;border:1px solid #94675e;border-radius:4px;color:#ffd2bd;text-decoration:none}
.profile-actions a:hover{background:#462e2b}
details{margin-top:5px}
summary{cursor:pointer;color:#ffd69e}
.rename{margin-top:6px;display:grid;gap:5px;min-width:9rem}
.rename input{width:100%;margin-top:3px}
.rename button{justify-self:start}
a{color:#ffd69e;text-underline-offset:3px}
:focus-visible{outline:2px solid #f8c779;outline-offset:3px}
.login input{display:block;width:100%;margin-bottom:12px}
.table-wrap{overflow-x:auto;background:#11252f;border:1px solid #425d69;border-radius:5px}
table{width:100%;border-collapse:collapse;font-size:.88rem}
th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #314a55;vertical-align:middle}
thead{background:#182e39;color:#ffe2b7;white-space:nowrap}
tr:last-child td{border-bottom:0}
td small{display:block;color:#a6bec6;font:.7rem/1.4 ui-monospace,monospace;white-space:nowrap}
.numeric{text-align:right;font-variant-numeric:tabular-nums}
td button{font-size:.84rem;min-height:36px}
nav{display:flex;align-items:center;gap:12px;margin:12px 0}
[role=alert],[role=status]{color:#ffcca5}
`;

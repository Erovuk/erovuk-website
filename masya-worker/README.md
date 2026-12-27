# Глобальный рейтинг Маси

Клиент встроен в существующий магазин на `/demo/` и работает на GitHub Pages. API разворачивается отдельно на Cloudflare Workers, данные находятся в D1. Корневой `index.html` и `CNAME` сайта оставлены как в исходной версии.

## Рабочий рейтинг на erovuk.ru

[Лавка Маси на erovuk.ru](https://erovuk.ru/demo/) использует отдельный [Worker на workers.dev](https://masya-leaderboard.masya-worker.workers.dev/api/health) с базой `masya-leaderboard`. Источник GitHub Pages остаётся в ветке `main`. Для следующих обновлений рабочего API используй окружение `production` из каталога `masya-worker`.

```powershell
npx wrangler@4 d1 migrations apply masya-leaderboard --remote --env production
npx wrangler@4 deploy --env production
```

## Тестовая версия с облачной D1

Worker развёрнут по адресу [masya-leaderboard-test.masya-worker.workers.dev](https://masya-leaderboard-test.masya-worker.workers.dev/api/health). Чтобы открыть сайт с этим API, запусти из корня ветки тестовый сайт на отдельном порту.

```powershell
python -m http.server 8081 --bind 127.0.0.1
```

Открой [тестовую версию на порту 8081](http://127.0.0.1:8081/demo/). Она обращается к опубликованному API. Порт 8080 по-прежнему использует локальный Worker и отдельное сохранение браузера.

## Локальный запуск

Из корня репозитория запусти сайт. Нужен Python 3.

```powershell
python -m http.server 8080 --bind 127.0.0.1
```

Во втором терминале запусти Worker. Нужны Node.js 22 или новее и Wrangler 4.36 или новее. Тестировали на Wrangler 4.177.0.

```powershell
cd masya-worker
npx wrangler@4 d1 migrations apply masya-leaderboard-test --local
npx wrangler@4 dev --local --ip 127.0.0.1 --port 8787
```

Открой `http://127.0.0.1:8080/demo/` и зайди в «Магазин» → «Рейтинг». Он также доступен через `http://localhost:8080/demo/`. Сохранения на этих двух адресах раздельны по правилам браузера. Игроки из обоих адресов увидят общий локальный рейтинг. Локальная D1 не требует входа в Cloudflare.

## Развёртывание тестового Worker в другом аккаунте

Команды выполняются в `masya-worker/`. Если Cloudflare предлагает выбрать аккаунт, используй аккаунт владельца сайта.

```powershell
npx wrangler@4 login
npx wrangler@4 whoami
npx wrangler@4 d1 create masya-leaderboard-test
```

1. Замени `database_id` в существующей записи `d1_databases` в `wrangler.jsonc` на UUID новой базы. `preview_database_id` служит идентификатором локальной D1. При первом деплое настрой поддомен `workers.dev` в Cloudflare, если CLI предложит это сделать.
2. Добавь точный HTTPS-origin тестовой копии сайта в `ALLOWED_ORIGINS`. Используй адрес без пути и без заключительного слеша. Для отдельного GitHub Pages проекта того же пользователя это уже указанный `https://erovuk.github.io`.
3. Примени миграцию и разверни Worker.

```powershell
npx wrangler@4 d1 migrations apply masya-leaderboard-test --remote
npx wrangler@4 deploy
Invoke-RestMethod https://masya-leaderboard-test.<поддомен>.workers.dev/api/health
```

4. Укажи URL из вывода `deploy` в `demo/masya-ranking-config.js`. Используй локальный сайт на порту 8081 или отдельный GitHub Pages проект без `CNAME` основного сайта. Настройки Pages репозитория `erovuk-website` для этого менять не нужно.
5. Проверь из тестовой копии регистрацию, смену ника, покупку, начисления и повторный вход. Если клиент сообщает об ошибке, сначала проверь `/api/health`, затем точное совпадение origin в настройках Worker.

Профили тестовой версии принадлежат тестовой базе. Адреса тестового и рабочего сайтов хранят отдельные локальные сохранения. [Локальная разработка D1](https://developers.cloudflare.com/d1/best-practices/local-development/), [миграции D1](https://developers.cloudflare.com/d1/reference/migrations/).

### Подключение api.erovuk.ru позже

После отдельного согласования открой производственный Worker → Settings → Domains & Routes → Add → Custom Domain и укажи `api.erovuk.ru`. Для этого нужна активная зона `erovuk.ru` в Cloudflare. Если зона сейчас обслуживается другим DNS-провайдером или у `api.erovuk.ru` уже есть CNAME, сначала согласуй способ подключения и оставь `workers.dev` до согласования. Custom Domain создаёт свою DNS-запись и сертификат. Проверь HTTPS на `https://api.erovuk.ru/api/health` перед переключением `MASYA_API_URL`. Существующие A, AAAA, CNAME и NS основного сайта не редактируй. [Custom Domains Cloudflare](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

## Идентификация и начисления

Публичная таблица доступна без ника. При добровольном подключении API возвращает UUID и секрет из 32 случайных байт. Браузер сохраняет их вместе с прогрессом в `erovuk.cat.clicker.v1` и передаёт токен в заголовке `Authorization: Bearer`. В D1 сохраняется SHA-256-хеш секрета. При удалении данных сайта восстановить профиль без токена нельзя. Простое открытие рейтинга не создаёт профиль. Запись прогресса и смена ника требуют токен. Создание профиля и чтение топа доступны без токена.

Старая валюта и улучшения остаются доступны в игре. Начальное состояние рейтинга содержит нулевой баланс и нулевые подтверждённые уровни. При покупках сервер считает цену по фактически заявленному уровню лавки. Цена начинается с 8–2350 мурчиков в зависимости от предмета и растёт по формуле `ceil(base * 1.53 ** level)` до 25-го уровня. Покупка списывает из подтверждённого баланса до полной стоимости. Подтверждённый уровень растёт, если подтверждённых мурчиков хватило на всю цену. Остаток цены и доход от старых улучшений учитываются в локальной игре. Локальный и подтверждённый балансы поэтому могут различаться.

Worker пересчитывает клики, пассивный доход, расходы и бонус гирлянды по общей с сайтом таблице экономики. Пассивный доход ограничен четырьмя часами на разрыв между событиями, а корректная схема гирлянды даёт ×2 на минуту. Сервер проверяет последовательность событий и игровое время относительно своих часов. Для кликов используется лимит 20/с с запасом на 25 быстрых действий. Лишние действия отбрасываются и отмечаются в журнале. Некорректный пакет отклоняется без публикации его результата. Ник нормализуется, проверяется на длину, допустимые символы и зарезервированные роли. Интерфейс выводит ники текстом.

Сервер рассчитывает валюту в целых тысячных мурчика. На рейтинг выводятся целые мурчики в пределах игрового потолка 1 000 000 000 000. Сортировка идёт по убыванию баланса, при равенстве по времени регистрации и UUID. Своя позиция доступна и за пределами топ-100.

Неподтверждённые события сохраняются локально. Обычная отправка происходит раз в 30 секунд при активной игре, при открытии рейтинга, после покупки с debounce, при возврате сети и по возможности при скрытии или закрытии страницы. Последний запрос использует `fetch` с `keepalive`, Bearer-авторизацией и небольшим JSON-телом. Гарантия доставки при закрытии зависит от браузера, поэтому события остаются в сохранении до подтверждения. Web Locks координирует запись и отправку во вкладках этого origin. Для участия нужны Web Locks и доступный `localStorage`. Панель обновляет таблицу каждые 45 секунд, пока видна. При отключении от API игра продолжает сохраняться локально.

Эта модель обеспечивает частичную защиту. Сервер не может отличить человека от автоматизации, имитирующей правдоподобный темп. Он проверяет результат гирлянды, а ручное прохождение гарантировать нельзя. Время и признаки активности во время длительной работы без сети вычисляются клиентом и ограничиваются серверными часами и экономикой. Большой скачок системных часов может отложить синхронизацию. Очередь вмещает до 40 000 ожидающих событий. При заполнении последующие действия продолжают сохраняться локально и в панели появляется уведомление.

## D1 и администрирование

`players` содержит UUID, хеш секрета, ник, целый баланс, суммарный заработок, JSON проверенного состояния, номер последнего принятого события, даты создания, обновления и посещения, а также статус. Индекс по статусу, балансу, дате регистрации и UUID поддерживает сортировку топа. Синхронизация обновляет запись атомарно при совпадении версии. Повтор принятого пакета получает актуальную версию без повторного начисления.

`suspicious_progress` хранит UUID игрока, минуту и причину. Частые отклонения одного игрока ограничены одной записью в минуту. У публичного API нет доступа к хешам, секретам, журналу и JSON прогресса.

Команды выполняются авторизованным владельцем в `masya-worker/`. Для рабочей D1 замени `masya-leaderboard-test` на `masya-leaderboard` и добавь `--env production`. Для локальной базы замени `--remote` на `--local`. В примерах `PLAYER_UUID` нужно заменить точным UUID из первой команды.

```powershell
# Просмотр игроков и журнала
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "SELECT id, nickname, balance, total_earned, save_version, datetime(last_seen_at/1000,'unixepoch') AS seen_utc, status FROM players ORDER BY balance DESC LIMIT 100"
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "SELECT player_id, datetime(minute*60,'unixepoch') AS time_utc, reason FROM suspicious_progress ORDER BY minute DESC LIMIT 100"

# Замена оскорбительного ника и скрытие из рейтинга
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "UPDATE players SET nickname='Игрок' WHERE id='PLAYER_UUID'"
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "UPDATE players SET status='hidden' WHERE id='PLAYER_UUID'"

# Пример изменения подтверждённого баланса на 500 мурчиков
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "UPDATE players SET balance=500, total_earned=MAX(total_earned,500), state_json=json_set(state_json,'$.balance',500000,'$.earned',MAX(json_extract(state_json,'$.earned'),500000)) WHERE id='PLAYER_UUID'"

# Возвращение в рейтинг, блокировка записи и очистка старого журнала
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "UPDATE players SET status='active' WHERE id='PLAYER_UUID'"
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "UPDATE players SET status='blocked' WHERE id='PLAYER_UUID'"
npx wrangler@4 d1 execute masya-leaderboard-test --remote --command "DELETE FROM suspicious_progress WHERE minute < CAST(unixepoch('now','-90 days')/60 AS INTEGER)"
```

В правке результата JSON хранит сумму в тысячных. Публичный топ может показывать прежние данные до 15 секунд после модерации.

## Бесплатный тариф

Workers Free допускает 100 000 запросов в сутки и 10 мс CPU на один вызов. Для D1 Free доступны 5 млн прочитанных строк, 100 000 записанных строк в сутки, 5 ГБ общего хранилища и до 10 баз. Индексы увеличивают число записанных строк. API ограничивает частоту запросов по IP и профилю, публичный топ может кэшироваться на 15 секунд, а данные не отправляются на каждое действие. При стабильной активности один участник может делать до 120 обычных синхронизаций в час. Открытая панель, регистрация, покупки, CORS preflight и другие приложения аккаунта также расходуют общие квоты. [Лимиты Workers](https://developers.cloudflare.com/workers/platform/limits/), [тарифы D1](https://developers.cloudflare.com/d1/platform/pricing/), [Rate Limiting API](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## Проверки

```powershell
# Из корня репозитория при запущенном локальном Worker и локальной D1
$env:MASYA_TEST_API='http://127.0.0.1:8787'
node --test masya-worker/test/*.test.mjs
```

Без `MASYA_TEST_API` запускаются только тесты расчёта. Интеграционный тест создаёт две записи в локальной D1, проверяет API, проверку токенов, гонку двух одинаковых пакетов и CORS. Запускай его с локальным адресом и отдельной тестовой базой.

В Edge с локальным Worker проверены вход и повторное посещение, смена ника, сохранение локальных мурчиков при подключении, покупки, пассивный доход, ×2 за настоящую гирлянду, потеря сети и восстановление, две вкладки, изменение баланса и уровней через DevTools, ошибка API с кнопкой повтора и мобильная таблица при ширине 360 px. С набором из 105 равных результатов проверены порядок при ничьей, ограничение топа и своё место после сотого. Для Cloudflare выполнены локальная миграция и сборка через `wrangler deploy --dry-run`.

## Файлы

- `demo/index.html` содержит интеграцию со страницей, лавкой, сохранением и событиями кликера.
- `demo/masya-economy.js` хранит общие для браузера и Worker настройки экономики и схемы гирлянды.
- `demo/masya-ranking.js`, `demo/masya-ranking.css` и `demo/masya-ranking-config.js` отвечают за панель, очередь синхронизации, оформление и URL API.
- `masya-worker/src/index.mjs` реализует API, `src/progress.mjs` рассчитывает подтверждённый прогресс.
- `masya-worker/wrangler.jsonc`, `migrations/0001_leaderboard.sql` и `test/` содержат конфигурацию, схему D1 и автоматические проверки.

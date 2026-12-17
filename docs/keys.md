# Ключі та моделі для відеодзвінка

1. Скопіюйте `server/.env.example` у `server/.env`. Не додавайте цей файл до Git, не вставляйте ключі у Vite, URL або налаштування телефону.
2. Шаблон налаштовано на [Gemini для відеодзвінка](cloud-key.md): з ключем використовується Gemini, без ключа — локальний Ollama. Для іншого сервісу задайте його явно у `CALL_PROVIDER` або встановіть `CALL_PROVIDER=auto`, щоб перебирати ключі. Достатньо одного ключа; решту залиште порожніми:

   | Сервіс | Змінна ключа | Необов’язковий вибір моделі | Типова швидка модель |
   | --- | --- | --- | --- |
   | [Claude](https://console.anthropic.com/settings/keys) | `ANTHROPIC_API_KEY` | `CALL_CLAUDE_MODEL` | [`claude-haiku-4-5-20251001`](https://platform.claude.com/docs/en/models/haiku-4-5/overview) |
   | [Gemini](https://aistudio.google.com/apikey) | `GEMINI_API_KEY` | `CALL_GEMINI_MODEL` | [`gemini-3.5-flash-lite`](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) |
   | [OpenAI](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` | `CALL_OPENAI_MODEL` | [`gpt-6-luna`](https://developers.openai.com/api/docs/models/gpt-6-luna) |

3. Згенеруйте окремий `ACCESS_TOKEN` (`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`). У клієнт вводять лише цей токен і приватну HTTPS-адресу сервера; без токена хмарний режим не запуститься.
4. У режимі `CALL_PROVIDER=auto` порядок: `CALL_CLOUD_ORDER=claude,gemini,openai`. Можна змінити порядок або вилучити сервіс зі списку. Якщо перший сервіс повернув помилку до початку відповіді, сервер спробує наступний у межах спільного вікна 1200 мс, а потім локальний Ollama. Після першого речення інший сервіс не продовжує чужу відповідь. 1,2 с є бюджетом очікування, не гарантією хмарного провайдера й не заміром від фізичного мікрофона до звуку.
5. Без ключів або з `CALL_PROVIDER=ollama` запустіть Ollama і виконайте `ollama pull gemma3:1b`. Під час старту сервер намагається завантажити модель у пам’ять; перший виклик після довгої перерви може бути повільніший. Для діагностики: `CALL_OLLAMA_MODEL=gemma3:1b`, `CALL_FIRST_SENTENCE_MS=4500`; `CALL_PROVIDER=demo` відразу вимикає модель. `PROVIDER` і `MODEL` керують старим текстовим чатом.
6. З кореня запустіть `npm start --prefix server`. Перезапускайте після зміни `.env`. Для перевірки з синтетичними репліками: `node --env-file=server/.env scripts/review-call-dialogues.mjs --live`; хмарні запити можуть оплачуватися за тарифом вибраного сервісу.

Для хмарної генерації вибраний сервіс отримує текст репліки, короткий контекст та доречні факти з увімкненої пам’яті, але не аудіо з мікрофона, не ключ пам’яті й не інші ключі провайдерів. Оберіть локальний режим, якщо текст має залишатися на ПК. Розпізнані кризові повідомлення обходять хмарну генерацію й озвучення. Хмарне озвучення налаштовується окремо; типово використовується Piper.

# Публікація демо на GitHub Pages

1. У GitHub створіть публічний репозиторій `chorizokink-netizen/ai-companion-game`. Додайте код, `package-lock.json`, робочий процес `.github/workflows/pages.yml` і знімки під `status/review/` у гілку `main`. Не додавайте справжні файли `.env` або ключі.
2. У репозиторії відкрийте **Settings → Pages → Build and deployment → Source** і виберіть **GitHub Actions**. Якщо перший запуск уже завершився помилкою через неактивний Pages, запустіть **Actions → Deploy demo to GitHub Pages → Run workflow** для гілки `main`.
3. Після успішного завдання `deploy` перевірте адресу з його результату. Для стандартного домену це `https://chorizokink-netizen.github.io/ai-companion-game/`; знімки переглядаються на `https://github.com/chorizokink-netizen/ai-companion-game/tree/main/status/review`.

Процес публікує лише зібраний статичний вміст `dist/`. Сервер і ключі не потрібні для сценарного демо, а GitHub Pages не запускає `server/`. Для підʼєднання сервера дивіться інструкції в README.

[Документація GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

# «Тихо вдома» для Android та iOS

Capacitor 8 пакує вебзбірку гри в Android та iOS. Назва застосунку: **Тихо вдома**, ідентифікатор: `com.lppl.tyhovdoma`. Іконка та екран запуску використали `public/icon-512.png`.

## Встановити на Android

1. Завантаж `tyhovdoma-android-debug.apk` із [GitHub Release `android-debug`](https://github.com/chorizokink-netizen/ai-companion-game/releases/tag/android-debug).
2. Відкрий файл на Android 7.0 або новішому. Якщо Android запитає дозволу, дозволь встановлення з цього джерела лише для браузера або файлового менеджера, з якого відкрито APK. Після встановлення дозвіл можна вимкнути. Це налагоджувальна збірка, не підписана для Google Play.
3. Відкрий «Тихо вдома». Для чату з ШІ введи **Адресу сервера** й, якщо потрібно, **Токен доступу** в налаштуваннях гри. На телефоні вкажи доступну з нього **HTTPS-адресу** сервера; `localhost` вказує на сам телефон. Порожня адреса або недоступний сервер залишають гру в демо-режимі. На Android для голосового введення потрібні дозвіл на мікрофон і системна служба розпізнавання мовлення. На iOS доступність голосового введення залежить від підтримки Web Speech у системному WebView. Якщо голосове введення недоступне, користуйся текстом.

Для пристрою з налагодженням через USB можна натомість виконати:

```sh
adb install -r tyhovdoma-android-debug.apk
```

## Зібрати debug APK

Потрібні Node.js 22 або новіший, JDK 21, Android SDK Platform 36 і Build Tools 36.0.0. З кореня репозиторію:

```sh
npm ci
cd native
npm ci
npm run sync:android
cd android
./gradlew --no-daemon assembleDebug
```

На Windows остання команда: `.\gradlew.bat --no-daemon assembleDebug`. Задай `ANDROID_HOME` на шлях до SDK або відкрий проєкт `native/android` в Android Studio. APK: `native/android/app/build/outputs/apk/debug/app-debug.apk`.

Для локальної налагоджувальної перевірки через USB можна перенаправити порт сервера: `adb reverse tcp:8787 tcp:8787`, а в грі вказати `http://127.0.0.1:8787`. Виняток для HTTP діє лише для цієї loopback-адреси в Android debug-збірці. Для віддаленого сервера, як і раніше, потрібен HTTPS.

## Зібрати iOS у Xcode

Потрібні macOS, **Xcode 26+** та Node.js 22 або новіший. Код підтягує залежності через Swift Package Manager, CocoaPods не потрібен.

```sh
npm ci
cd native
npm ci
npm run sync:ios
npm run open:ios
```

У Xcode вибери схему **App** і симулятор або під’єднаний iPhone, потім натисни **Run**. Для фізичного iPhone у **Signing & Capabilities** вибери свою команду підпису, яка має право використовувати `com.lppl.tyhovdoma`. Для симулятора можна зібрати без підпису, залишаючись у `native/`:

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Після змін у грі повтори `npm run sync:android` або `npm run sync:ios`. Налаштування сервера не вшиваються в збірку. Дозволи на мікрофон запитує система; iOS показує український опис дозволів на мікрофон і розпізнавання мовлення.

Довідка: [налаштування середовища Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup).

## Підписаний Android App Bundle для Google Play

Використовуй власний ключ завантаження Play. Файл ключа тримай **поза репозиторієм**, паролі задавай через секрети CI або інший захищений спосіб. Не вставляй їх безпосередньо в команди, що зберігаються в історії термінала.

Перед збіркою встанови змінні середовища **TYKHO_KEYSTORE_PATH** (абсолютний шлях до .jks/.keystore), **TYKHO_KEYSTORE_PASSWORD**, **TYKHO_KEY_ALIAS** і **TYKHO_KEY_PASSWORD**. Версія за замовчуванням: versionCode 2, versionName 1.1.0. Для наступних випусків встановлюй **TYKHO_VERSION_CODE** більшим за попередній код у Play Console і задавай **TYKHO_VERSION_NAME**.

~~~sh
npm ci
cd native
npm ci
npm run sync:android
cd android
./gradlew --no-daemon bundleRelease
~~~

На Windows виконай **.\gradlew.bat --no-daemon bundleRelease**. Результат: **native/android/app/build/outputs/bundle/release/app-release.aab**. Release-збірка вмикає R8 і стиснення ресурсів; без повного набору змінних підпису Gradle зупинить її. Debug-збірка не вимагає ключа завантаження. [Матеріали Google Play](../store/README.md).

Щоденне нагадування Android вимкнене за замовчуванням. У налаштуваннях гри вибери місцевий час і збережи перемикач; Android 13+ попросить дозвіл на сповіщення. Нагадування не використовує мережу чи дозвіл на точні будильники. Android може відкласти доставку; після примусової зупинки застосунку запусти його знову, щоб відновити розклад.

### Склад компаньйонів у новій збірці

Android та iOS копіюють той самий `dist`, що й вебверсія. Склад береться з `shared/companion-roster.json`: зараз лише Міра, без окремих моделей, медіа та голосових пакетів Марка. Після зміни прапорця знову виконай `npm run sync` перед нативною збіркою; файли вихідних асетів у репозиторії залишаються.

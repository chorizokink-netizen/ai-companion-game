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

# MetaHuman → TalkingHead: UE 5.6 → Blender → mobile GLB

Це конвеєр, а не готові MetaHuman Міра й Марко. Прогін Blender перевірено на тестовій геометрії. Потрібні справжні експорти обох, компіляція моста в UE 5.6 і візуальна перевірка в дзвінку. Не використовувати тестові GLB у галереї.

## Що натиснути власнику в UE 5.6 (5 кроків)

1. **Epic Games Launcher → Unreal Engine → Library → 5.6 → Options**: вибрати **MetaHuman Creator Core Data**, установити UE 5.6.x. Відкрити порожній проєкт на локальному диску.
2. **Edit → Plugins → MetaHuman Creator**: увімкнути й перезапустити редактор. У **Content Browser → правий клік → MetaHuman → MetaHuman Character** створити **Mira** і **Marko**. Увійти під своїм Epic-акаунтом у редакторі.
3. Відкрити кожного персонажа, налаштувати обличчя, очі, волосся й одяг; **Download Texture Sources** (2K або більше) → **Full Rig**. У viewport увімкнути **Always Use Hair Cards**, щоб перевірити саме картки, а не пасма. Для Міри темне волосся, для Марка коротке; якщо форма карток зникає при зміні LOD, вибрати інший groom із картками або передати волосся окремо.
4. **Assembly → UE Optimized → High → Assemble**, тоді **Save All**. Відкрити Face mesh і перевірити LOD1/LOD2; для тестового BP зафіксувати LOD, на якому працюють обличчя й картки. Якщо доступний **Assembly → DCC Export**, зробити окремий ZIP із DNA й текстурами. DCC ZIP не містить повної геометрії одягу/волосся.
5. У Content Browser: **Face/Body/одяг/доступні mesh assets карток → Asset Actions → Export → FBX**. Для Face у FBX увімкнути **Level of Detail**, вимкнути **Export Source Mesh** (інакше експортується найвищий source LOD замість потрібного render LOD). Експортувати вихідні кольори, нормалі й roughness обличчя, альфу карток та карти очей/одягу окремо; передати **приватно** папки Mira і Marko із FBX, текстурами, DCC ZIP (якщо є) і джерелом/ліцензією сторонніх волосся або одягу. Не публікувати DNA, UASSET чи FBX у репозиторії.

[Створення персонажа 5.6](https://dev.epicgames.com/documentation/en-us/metahuman/creating-a-character?application_version=5.6) · [Assembly 5.6](https://dev.epicgames.com/documentation/en-us/metahuman/assembly?application_version=5.6) · [FBX параметри 5.6](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/FbxExportOption?application_version=5.6) · [LODSync](https://dev.epicgames.com/documentation/en-us/metahuman/lodsync-component-for-unreal-engine)

## Запікання поз без застарілого DNACalib

- **Бажано: запечені пози з робочого RigLogic 5.6.** У Windows встановити компоненти C++ для UE; скопіювати ue/MetaHumanPoseBake у папку Plugins проєкту, зібрати Editor target, увімкнути **MetaHuman Pose Bake** і **Python Editor Script Plugin**. Працювати з копією BP/рівня, не з оригіналом.
- **Sequencer.** Додати BP із Face Control Rig, обрати саме його інстанс у рівні. Запекти/розмістити нейтраль і 67 виразів (можна використати існуючу калібрувальну послідовність, але дати їй явну таблицю frames); потрібні пози повинні реально відтворюватися у viewport. contract.json визначає точні назви й початковий layout кадрів neutral=0, далі з кроком 3. Підставити фактичні кадри в копію ue/sequence.example.json. У **Output Log → Cmd** виконати:
  ```text
  py "D:/repo/scripts/metahuman/ue/capture.py" "D:/private/mira-capture.json"
  ```
  Якщо скрипт зупинився на плоскій позі або стрибку кількості вершин, це невдалий bake; перевірити Face Anim BP, Post Process Anim Blueprint, forced LOD і frame mapping. Не копіювати нейтраль під відсутню позу. Для viseme_sil достатньо нейтралі.
- **Швидше для ARKit:** ue/arkit.example.json бере той самий **Pose Asset** і його **source AnimSequence** з 5.6-проєкту. Не покладатися на приклад шляхів: знайти власну пару у Content Browser, **Copy Reference** і вказати шляхи. Індекс встановлюється за іменем і перевіряється рівність лічильників; невідомі пози не заповнюються заглушками. Задати точне ім'я neutral у names за preview Pose Asset. Для окремого запеченого viseme-кліпу вказати extraClip, extraSamples як назва→секунди і вимкнути arkitOnly. Налаштовані вручну зразки PP/FF/TH/aa/O/U мають пріоритет. Як **чорновий** старт для липсинку можна явно додати viseme-recipes.preview.json у visemeRecipes об'єкта Face у Blender manifest: це комбінації ARKit-дельт, але вони не замінюють артикуляційну перевірку й не приймаються як готова поставка без неї.
- Якщо Windows-компіляція або поза в Sequencer блокує відбір, можна відкрити DCC Export у **підтримуваному для 5.6 MetaHuman for Maya**, а нейтраль і пози перенести в Blender як анімований меш/кеш; у manifest задати source:timeline і frames. Старий [MetaHuman DNA Calibration](https://github.com/EpicGames/MetaHuman-DNA-Calibration#readme) офіційно не підтримує нові 5.6-персонажі. [OpenRigLogic](https://github.com/EpicGames/OpenRigLogic#readme) відкритий, але не гарантує сумісності відгалуження 5.8 з конкретним 5.6 DNA; тут він не є залежністю.

## Blender 4.3+ і пакування

1. Побудувати тимчасовий донор скелета окремо для Міри/Марка. Цей GLB не публікується:
   ```sh
   node scripts/metahuman/rig-template.mjs public/avatars/mira-rb.glb /private/mira-canonical-rig.glb
   ```
2. Створити mira-aligned.blend: імпортувати нейтральні FBX, залишити саме FACE LOD1 або LOD2, без подвійних LOD. Звести з донором у метрах в одній A-позі (очі, щелепа, шия, плечі, руки). Назвати об'єкти і матеріали за manifest: **MH_Face** (лицьовий 2K atlas), **MH_Hair** (mesh-картки з alpha), інші до 1K; волосся й тканини без згенерованих текстур. Призначити Principled PBR: базовий колір sRGB, normal/roughness як Non-Color, реальна прозорість карток. Прибрати невидимі корпусні трикутники під одягом, не обрізати відкриту шию/руки. Очну геометрію можна розділити й прив'язати до LeftEye/RightEye; якщо напрямок уже запечено як morph, не дублювати ту саму ротацію в іншій деталі. Внутрішня ротова геометрія, зуби та язик потребують відповідних запечених рухів, а не одного руху всієї голови.
3. Скопіювати manifest.example.json, замінити шляхи/назви. cacheToWorld є явним перетворенням координат UE mesh-local cm до підготовленого Blender світу, приклад для типового UE X forward, Z up → Blender -Y forward, Z up. Після ручного fit/deform підтвердити реєстрацію нейтралі; збільшення допуску понад міліметр не виправляє неправильний LOD або орієнтацію. Кеш зіставляється з нейтральним мешем за найближчою вершиною, а не порядком імпорту FBX. Якщо деформації вже в timeline Blender, source:timeline перевіряє однакову топологію на кожному кадрі. Для тіла й шиї default bind:transfer переносить до 4 нормалізованих ваг, не перемальовує форму обличчя; за потреби вручну відкоригувати пахви/пальці у staging.
4. Запекти і запакувати. На Windows замінити розділювачі й шляхи на власні:
   ```sh
   blender -b /private/mira-aligned.blend -t 4 --python-exit-code 1 \
     --python scripts/metahuman/blender_bake.py -- --config /private/mira.json --out /private/mira-raw.glb
   node scripts/metahuman/pack.mjs /private/mira-raw.glb /private/mira-meta.glb
   node scripts/metahuman/audit-rig.mjs public/avatars/mira-rb.glb /private/mira-meta.glb
   ```
   Пакувальник перевіряє назви кісток, 67 morph targets, рух усіх поз, крім нейтральної тиші, alpha-картки, 2K albedo Face та ≤8,000,000 байтів; зберігає WebP + Meshopt та JSON-звіт. Якщо LOD1 не вкладається, повторити з **відповідними геометрією і позами LOD2**, а не обрізати ARKit. Якщо при сильній міміці видно нерухоме затінення, можна ввімкнути morphNormals у manifest, повторно перевіривши бюджет.
5. Для кожної моделі окремо: в реальному UI TalkingHead перевірити поворот голови, моргання, мову A/O/U/М/П/В/Ф, краї волосся, шию і очі; відзняти **анфас/¾/A/усмішку** поруч із Rocketbox при 390×844, DPR 3, тому самому FOV/світлі/позиції. Зафіксувати SHA/bytes і виміряти однаковим iPhone 13 профілем, розрізняючи емуляцію і фізичний пристрій.

### Стан і ліцензії

**bash scripts/metahuman/smoke.sh** проганяє синтетичний меш через Blender (timeline та окремий OBJ-cache зі зміненим порядком вершин), перевірку назв, Web GLB-пакування і ліміт. Обидва шляхи дали 67 morph targets, 55 596 та 55 624 байти; максимальний поворот осей 67 кісток відносно Rocketbox становив 0,000155°. Це **не** тест Epic Editor, його C++ моста, якості обличчя, текстур чи FPS. Після отримання Epic-матеріалів перевірити EULA, що саме супроводжує встановлену 5.6-версію, і ліцензії кожного додаткового Fab-асета. Epic [дозволяє MetaHuman в інших рушіях і DCC](https://www.metahuman.com/license), але MetaHuman не є CC0/MIT; перетворення в GLB не змінює його умов, а асети зі стороннім обмеженням не підходять. [EULA Epic](https://www.unrealengine.com/eula/unrealengine) розрізняє версії ліцензії та умови роялті/місць; не зводити це до універсальної межі «безкоштовно до $1 млн». У цей каталог не включено жодного Epic GLB/FBX/DNA чи сторонніх текстур.

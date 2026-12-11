export type Lang = 'ru' | 'en';

const ru = {
  'nav.studio': 'Студия', 'nav.fx': 'Эффекты', 'nav.engine': 'Движок', 'nav.guide': 'Подключение', 'hotkey.hint': 'вкл/выкл',
  'title.studio': 'Студия', 'title.fx': 'Эффекты голоса', 'title.engine': 'Движок', 'title.guide': 'Как использовать в Discord, играх и других программах',
  'pill.loading': 'Движок…',
  'voices.title': 'Голоса', 'voices.add': 'Добавить голоса (.pth, .onnx, .zip)', 'voices.remove': 'Удалить',
  'voices.hint': 'Перетащите сюда файлы голоса (<code>.pth</code>, <code>.onnx</code>, <code>.zip</code> или папку) либо нажмите «＋». Файл <code>.index</code> подхватится сам.',
  'now.label': 'Сейчас', 'now.original': 'Оригинал', 'now.passthrough': 'Без обработки', 'voice.kind': 'RVC {v}', 'voice.rate': 'RVC {v} · {khz} кГц', 'voice.idx': 'индекс',
  'models.title': 'Базовые модели', 'models.need': 'Для смены голоса нужны две базовые модели (≈ {mb} МБ). Они скачиваются один раз и проверяются по SHA-256.',
  'models.download': 'Скачать', 'models.cancel': 'Отмена', 'models.progress': 'Скачивание: {pct}%', 'models.ready': 'Модели загружены', 'models.failed': 'Не удалось скачать: {e}',
  'state.idle': 'Нажмите, чтобы начать', 'state.live': 'В эфире: говорите', 'orb.label': 'Старт / стоп',
  'preset.lower': 'Ниже −6', 'preset.original': 'Оригинал', 'preset.higher': 'Выше +4', 'preset.octave': 'Октава +12',
  'tile.latency': 'Задержка', 'tile.device': 'Устройство', 'tile.load': 'Нагрузка', 'tile.levels': 'Вход / выход',
  'set.audio': 'Аудио', 'set.mic': 'Микрофон', 'set.out': 'Вывод', 'set.outHint': '(виртуальный микрофон для Discord и игр)',
  'set.gin': 'Громкость входа', 'set.gout': 'Громкость выхода', 'set.voice': 'Голос',
  'set.pitch': 'Тон (полутоны)', 'set.index': 'Сходство с тембром (index)', 'set.indexNone': 'У этого голоса нет файла .index. Подключите его, чтобы включить ползунок.',
  'set.monitor': 'Слышать себя в наушниках', 'set.monDev': 'Устройство прослушивания', 'set.monVol': 'Громкость прослушивания', 'set.monSame': 'Прослушивание и вывод на одном устройстве, голос уже идёт туда. Звук задаёт «Громкость выхода»; чтобы слышать себя отдельно, выберите для прослушивания наушники.', 'set.ns': 'Шумоподавление', 'set.ec': 'Эхоподавление',
  'fx.intensity': 'Интенсивность',
  'fxp.none': 'Без эффектов', 'fxp.hall': 'Зал', 'fxp.radio': 'Рация', 'fxp.demon': 'Демон', 'fxp.space': 'Космос', 'fxp.robot': 'Робот',
  'fx.reverb': 'Реверберация', 'fx.reverb.d': 'Эффект большого зала',
  'fx.echo': 'Эхо', 'fx.echo.d': 'Повтор голоса с затуханием',
  'fx.robot': 'Робот', 'fx.robot.d': 'Кольцевая модуляция, металлический тембр',
  'fx.radio': 'Рация', 'fx.radio.d': 'Узкая полоса, как в телефоне или радио',
  'fx.bass': 'Бас', 'fx.bass.d': 'Больше низких частот, мощный голос',
  'fx.bright': 'Яркость', 'fx.bright.d': 'Больше высоких частот и разборчивости',
  'eng.title': 'Чем считать голос',
  'eng.desc': 'Выберите видеокарту или процессор. «Тест» запускает матричное умножение 1024×1024 на этом устройстве и меряет время.',
  'eng.benchAll': 'Тест всех', 'eng.test': 'Тест', 'eng.mode': 'Режим', 'eng.low': 'Мин. задержка', 'eng.bal': 'Баланс', 'eng.q': 'Стабильно',
  'eng.chunk': 'Размер блока', 'eng.chunkHint': 'Если устройство не успевает, блок увеличивается автоматически.', 'eng.threads': 'Потоки процессора', 'eng.threadsFor': 'Для вычислений на CPU', 'eng.auto': 'Авто',
  'dev.gpu': 'ВИДЕОКАРТА', 'dev.cpu': 'ПРОЦЕССОР', 'dev.dml': 'DirectML · адаптер {i} · драйвер {d}', 'dev.threads': '{n} потоков',
  'bench.label': 'Матмул 1024²: ', 'bench.none': 'Не тестировалось', 'bench.fail': 'Не работает: {e}', 'bench.fastest': 'Быстрее всех: {n}',
  'ms': 'мс', 'db': ' дБ',

  'voice.rename': 'Переименовать', 'voice.picture': 'Картинка', 'voice.attach': 'Файл .index', 'voice.confirmRemove': 'Удалить голос «{n}»?',
  'import.working': 'Импортирую голоса…', 'import.added': 'Добавлено голосов: {n}', 'import.skipped': 'Пропущено файлов: {n}. {file}: {e}',
  'toast.voiceRemoved': 'Голос удалён', 'toast.indexAttached': 'Индекс подключён', 'toast.imageFail': 'Не удалось прочитать картинку',
  'cable.found': 'Найден виртуальный микрофон: {n}', 'cable.use': 'Выбрать как вывод',
  'cable.ready': 'Звук идёт в «{n}». В Discord и других программах выберите микрофон «CABLE Output».',
  'cable.none': 'Виртуальный микрофон не найден: другие программы не услышат Resona.', 'cable.how': 'Как подключить',
  'guide.check': 'Проверка', 'guide.c1': 'Виртуальный микрофон установлен', 'guide.c2': 'Resona выводит звук в него', 'guide.c3': 'Голос запущен',
  'guide.get': 'Скачать VB-CABLE', 'guide.sound': 'Настройки звука Windows', 'guide.why': 'Программы вроде Discord слушают только микрофоны. Resona отправляет голос в «виртуальный кабель», а на другом конце кабеля он выглядит как обычный микрофон. Кабель ставится один раз.',
  'guide.s0': 'Один раз: установите виртуальный кабель',
  'guide.s0b': '1. Нажмите «Скачать VB-CABLE» (бесплатный драйвер сторонних авторов), распакуйте и запустите установщик от имени администратора.|2. Перезагрузите компьютер.|3. Вернитесь сюда: в проверке выше появится галочка.',
  'guide.s1': 'В Resona', 'guide.s1b': '1. Студия → «Вывод» → «CABLE Input» (или нажмите «Выбрать как вывод» выше).|2. Выберите голос и нажмите большую кнопку.|3. Включите «Слышать себя в наушниках», чтобы слышать результат: так вы сразу поймёте, подходят ли тон и блок.',
  'guide.s2': 'Discord', 'guide.s2b': 'Настройки пользователя → «Голос и видео» → «Устройство ввода» → «CABLE Output (VB-Audio Virtual Cable)».|В разделе «Дополнительно» выключите «Шумоподавление» и «Эхоподавление» самого Discord: они искажают обработанный голос.|Громкость ввода оставьте на 100%.',
  'guide.s3': 'OBS Studio', 'guide.s3b': 'Источники → ＋ → «Захват входного аудиопотока» → устройство «CABLE Output».',
  'guide.s4': 'Telegram, Zoom, Teams, Skype', 'guide.s4b': 'Настройки → «Звук» (Аудио) → «Микрофон» → «CABLE Output».',
  'guide.s5': 'Игры и браузер', 'guide.s5b': 'В настройках голосового чата игры выберите микрофон «CABLE Output».|В браузере (Google Meet и др.) нажмите значок микрофона у адресной строки и выберите «CABLE Output».|Если игра не даёт выбрать устройство: Windows → Параметры → Система → Звук → Ввод, сделайте «CABLE Output» устройством по умолчанию (потом верните обычный микрофон).',
  'guide.s6': 'Если что-то не так', 'guide.s6b': 'Тишина у собеседников: проверьте, что в Resona идёт эфир (красная кнопка) и вывод стоит на «CABLE Input».|Эхо или двойной голос: выключите «Слышать себя», если слушаете через колонки, или отправьте прослушивание в наушники.|Заикание: на странице «Движок» увеличьте размер блока или выберите видеокарту.',
  'toast.engine': 'Движок: {n}', 'toast.loading': 'Загружаю «{n}»…', 'toast.ready': 'Голос «{n}» готов',
  'toast.modelFail': 'Не удалось загрузить модель: {e}', 'toast.needOnnx': 'Нужен файл .onnx',
  'toast.audioFail': 'Не удалось запустить звук: {e}', 'toast.restart': 'Применится после перезапуска звука',
  'toast.chunkRaised': 'Устройство не успевает: блок увеличен с {from} до {to} мс', 'toast.needModels': 'Сначала скачайте базовые модели', 'toast.cpuChunk': 'Для процессора блок увеличен до {n} мс',
} as const;

export type Key = keyof typeof ru;

const en: Record<Key, string> = {
  'nav.studio': 'Studio', 'nav.fx': 'Effects', 'nav.engine': 'Engine', 'nav.guide': 'Connect', 'hotkey.hint': 'on/off',
  'title.studio': 'Studio', 'title.fx': 'Voice effects', 'title.engine': 'Engine', 'title.guide': 'Use it in Discord, games and other apps',
  'pill.loading': 'Engine…',
  'voices.title': 'Voices', 'voices.add': 'Add voices (.pth, .onnx, .zip)', 'voices.remove': 'Remove',
  'voices.hint': 'Drop voice files here (<code>.pth</code>, <code>.onnx</code>, <code>.zip</code> or a folder) or press “＋”. A matching <code>.index</code> is picked up automatically.',
  'now.label': 'Now', 'now.original': 'Original', 'now.passthrough': 'No processing', 'voice.kind': 'RVC {v}', 'voice.rate': 'RVC {v} · {khz} kHz', 'voice.idx': 'index',
  'models.title': 'Base models', 'models.need': 'Voice conversion needs two base models (≈ {mb} MB). They are downloaded once and verified with SHA-256.',
  'models.download': 'Download', 'models.cancel': 'Cancel', 'models.progress': 'Downloading: {pct}%', 'models.ready': 'Models downloaded', 'models.failed': 'Download failed: {e}',
  'state.idle': 'Press to start', 'state.live': 'Live: speak now', 'orb.label': 'Start / stop',
  'preset.lower': 'Lower −6', 'preset.original': 'Original', 'preset.higher': 'Higher +4', 'preset.octave': 'Octave +12',
  'tile.latency': 'Latency', 'tile.device': 'Device', 'tile.load': 'Load', 'tile.levels': 'In / out',
  'set.audio': 'Audio', 'set.mic': 'Microphone', 'set.out': 'Output', 'set.outHint': '(a virtual mic for Discord and games)',
  'set.gin': 'Input volume', 'set.gout': 'Output volume', 'set.voice': 'Voice',
  'set.pitch': 'Pitch (semitones)', 'set.index': 'Timbre match (index)', 'set.indexNone': 'This voice has no .index file. Attach one to enable the slider.',
  'set.monitor': 'Hear myself in headphones', 'set.monDev': 'Monitor device', 'set.monVol': 'Monitor volume', 'set.monSame': 'Monitoring and output share one device, so the voice already plays there. Its level follows “Output volume”; pick headphones for monitoring to hear yourself separately.', 'set.ns': 'Noise suppression', 'set.ec': 'Echo cancellation',
  'fx.intensity': 'Intensity',
  'fxp.none': 'No effects', 'fxp.hall': 'Hall', 'fxp.radio': 'Radio', 'fxp.demon': 'Demon', 'fxp.space': 'Space', 'fxp.robot': 'Robot',
  'fx.reverb': 'Reverb', 'fx.reverb.d': 'Big hall ambience',
  'fx.echo': 'Echo', 'fx.echo.d': 'Fading repeats of your voice',
  'fx.robot': 'Robot', 'fx.robot.d': 'Ring modulation, metallic tone',
  'fx.radio': 'Radio', 'fx.radio.d': 'Narrow band, like a phone or walkie-talkie',
  'fx.bass': 'Bass', 'fx.bass.d': 'More low end, a heavier voice',
  'fx.bright': 'Brightness', 'fx.bright.d': 'More highs and clarity',
  'eng.title': 'Compute device',
  'eng.desc': 'Pick a graphics card or the CPU. “Test” runs a 1024×1024 matrix multiplication on that device and times it.',
  'eng.benchAll': 'Test all', 'eng.test': 'Test', 'eng.mode': 'Mode', 'eng.low': 'Low latency', 'eng.bal': 'Balanced', 'eng.q': 'Stable',
  'eng.chunk': 'Block size', 'eng.chunkHint': 'If the device cannot keep up, the block grows automatically.', 'eng.threads': 'CPU threads', 'eng.threadsFor': 'For inference on the CPU', 'eng.auto': 'Auto',
  'dev.gpu': 'GPU', 'dev.cpu': 'CPU', 'dev.dml': 'DirectML · adapter {i} · driver {d}', 'dev.threads': '{n} threads',
  'bench.label': 'MatMul 1024²: ', 'bench.none': 'Not tested', 'bench.fail': 'Failed: {e}', 'bench.fastest': 'Fastest: {n}',
  'ms': 'ms', 'db': ' dB',

  'voice.rename': 'Rename', 'voice.picture': 'Picture', 'voice.attach': '.index file', 'voice.confirmRemove': 'Remove the voice “{n}”?',
  'import.working': 'Importing voices…', 'import.added': 'Added {n} voice(s)', 'import.skipped': 'Skipped {n} file(s). {file}: {e}',
  'toast.voiceRemoved': 'Voice removed', 'toast.indexAttached': 'Index attached', 'toast.imageFail': 'Could not read the image',
  'cable.found': 'Virtual microphone found: {n}', 'cable.use': 'Use as output',
  'cable.ready': 'Sending to “{n}”. In Discord and other apps choose “CABLE Output” as the microphone.',
  'cable.none': 'No virtual microphone found: other apps cannot hear Resona.', 'cable.how': 'How to set up',
  'guide.check': 'Checklist', 'guide.c1': 'A virtual microphone is installed', 'guide.c2': 'Resona sends its output to it', 'guide.c3': 'The voice is running',
  'guide.get': 'Get VB-CABLE', 'guide.sound': 'Windows sound settings', 'guide.why': 'Apps like Discord only listen to microphones. Resona plays the voice into a “virtual cable”, and at the other end of the cable it looks like an ordinary microphone. The cable is installed once.',
  'guide.s0': 'Once: install a virtual cable',
  'guide.s0b': '1. Press “Get VB-CABLE” (a free third-party driver), unzip it and run the installer as administrator.|2. Restart the computer.|3. Come back here: the checklist above gets its first tick.',
  'guide.s1': 'In Resona', 'guide.s1b': '1. Studio → “Output” → “CABLE Input” (or press “Use as output” above).|2. Pick a voice and press the big button.|3. Turn on “Hear myself in headphones” to hear the result, so you can tell at once whether the pitch and block size suit you.',
  'guide.s2': 'Discord', 'guide.s2b': 'User Settings → “Voice & Video” → “Input Device” → “CABLE Output (VB-Audio Virtual Cable)”.|Under “Advanced” turn off Discord’s own “Noise Suppression” and “Echo Cancellation”: they distort the converted voice.|Leave the input volume at 100%.',
  'guide.s3': 'OBS Studio', 'guide.s3b': 'Sources → ＋ → “Audio Input Capture” → device “CABLE Output”.',
  'guide.s4': 'Telegram, Zoom, Teams, Skype', 'guide.s4b': 'Settings → “Audio” → “Microphone” → “CABLE Output”.',
  'guide.s5': 'Games and the browser', 'guide.s5b': 'In the game’s voice chat settings choose “CABLE Output” as the microphone.|In a browser (Google Meet etc.) click the microphone icon by the address bar and pick “CABLE Output”.|If a game gives no choice: Windows → Settings → System → Sound → Input, make “CABLE Output” the default device (switch back afterwards).',
  'guide.s6': 'If something is off', 'guide.s6b': 'Others hear nothing: check that Resona is live (red button) and its output is “CABLE Input”.|Echo or a doubled voice: turn off “Hear myself” if you listen through speakers, or send it to headphones.|Stuttering: on the Engine page raise the block size or pick the graphics card.',
  'toast.engine': 'Engine: {n}', 'toast.loading': 'Loading “{n}”…', 'toast.ready': 'Voice “{n}” is ready',
  'toast.modelFail': 'Could not load the model: {e}', 'toast.needOnnx': 'An .onnx file is required',
  'toast.audioFail': 'Could not start audio: {e}', 'toast.restart': 'Applies after restarting audio',
  'toast.chunkRaised': 'The device could not keep up: block size raised from {from} to {to} ms', 'toast.needModels': 'Download the base models first', 'toast.cpuChunk': 'Block size set to {n} ms for the CPU',
};

const dict: Record<Lang, Record<Key, string>> = { ru, en };
export let lang: Lang = 'en';
export const detectLang = (): Lang => (navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en');
export function setLang(l: Lang) { lang = l; document.documentElement.lang = l; }

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return dict[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** Translate everything marked with data-i18n* attributes in the static HTML. */
export function applyStatic() {
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(e => { e.textContent = t(e.dataset.i18n as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach(e => { e.innerHTML = t(e.dataset.i18nHtml as Key); }); // our own constants only
  document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach(e => { e.title = t(e.dataset.i18nTitle as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach(e => { e.setAttribute('aria-label', t(e.dataset.i18nLabel as Key)); });
}

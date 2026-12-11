export type Lang = 'ru' | 'en';

const ru = {
  'nav.studio': 'Студия', 'nav.fx': 'Эффекты', 'nav.engine': 'Движок', 'hotkey.hint': 'вкл/выкл',
  'title.studio': 'Студия', 'title.fx': 'Эффекты голоса', 'title.engine': 'Движок',
  'pill.loading': 'Движок…',
  'voices.title': 'Голоса', 'voices.add': 'Добавить модель (.onnx)', 'voices.remove': 'Удалить',
  'voices.hint': 'Перетащите сюда <code>.onnx</code> модель RVC или нажмите «＋».',
  'now.label': 'Сейчас', 'now.original': 'Оригинал', 'now.passthrough': 'Без обработки', 'voice.kind': 'RVC · ONNX', 'voice.rate': 'RVC · {khz} кГц',
  'models.title': 'Базовые модели', 'models.need': 'Для смены голоса нужны две базовые модели (≈ {mb} МБ). Они скачиваются один раз и проверяются по SHA-256.',
  'models.download': 'Скачать', 'models.cancel': 'Отмена', 'models.progress': 'Скачивание: {pct}%', 'models.ready': 'Модели загружены', 'models.failed': 'Не удалось скачать: {e}',
  'state.idle': 'Нажмите, чтобы начать', 'state.live': 'В эфире: говорите', 'orb.label': 'Старт / стоп',
  'preset.lower': 'Ниже −6', 'preset.original': 'Оригинал', 'preset.higher': 'Выше +4', 'preset.octave': 'Октава +12',
  'tile.latency': 'Задержка', 'tile.device': 'Устройство', 'tile.load': 'Нагрузка', 'tile.levels': 'Вход / выход',
  'set.audio': 'Аудио', 'set.mic': 'Микрофон', 'set.out': 'Вывод', 'set.outHint': '(виртуальный микрофон для Discord и игр)',
  'set.gin': 'Громкость входа', 'set.gout': 'Громкость выхода', 'set.voice': 'Голос',
  'set.pitch': 'Тон (полутоны)', 'set.ns': 'Шумоподавление', 'set.ec': 'Эхоподавление',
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
  'toast.engine': 'Движок: {n}', 'toast.loading': 'Загружаю «{n}»…', 'toast.ready': 'Голос «{n}» готов',
  'toast.modelFail': 'Не удалось загрузить модель: {e}', 'toast.needOnnx': 'Нужен файл .onnx',
  'toast.audioFail': 'Не удалось запустить звук: {e}', 'toast.restart': 'Применится после перезапуска звука',
  'toast.chunkRaised': 'Устройство не успевает: блок увеличен с {from} до {to} мс', 'toast.needModels': 'Сначала скачайте базовые модели', 'toast.cpuChunk': 'Для процессора блок увеличен до {n} мс',
} as const;

export type Key = keyof typeof ru;

const en: Record<Key, string> = {
  'nav.studio': 'Studio', 'nav.fx': 'Effects', 'nav.engine': 'Engine', 'hotkey.hint': 'on/off',
  'title.studio': 'Studio', 'title.fx': 'Voice effects', 'title.engine': 'Engine',
  'pill.loading': 'Engine…',
  'voices.title': 'Voices', 'voices.add': 'Add a model (.onnx)', 'voices.remove': 'Remove',
  'voices.hint': 'Drop an RVC <code>.onnx</code> model here or press “＋”.',
  'now.label': 'Now', 'now.original': 'Original', 'now.passthrough': 'No processing', 'voice.kind': 'RVC · ONNX', 'voice.rate': 'RVC · {khz} kHz',
  'models.title': 'Base models', 'models.need': 'Voice conversion needs two base models (≈ {mb} MB). They are downloaded once and verified with SHA-256.',
  'models.download': 'Download', 'models.cancel': 'Cancel', 'models.progress': 'Downloading: {pct}%', 'models.ready': 'Models downloaded', 'models.failed': 'Download failed: {e}',
  'state.idle': 'Press to start', 'state.live': 'Live: speak now', 'orb.label': 'Start / stop',
  'preset.lower': 'Lower −6', 'preset.original': 'Original', 'preset.higher': 'Higher +4', 'preset.octave': 'Octave +12',
  'tile.latency': 'Latency', 'tile.device': 'Device', 'tile.load': 'Load', 'tile.levels': 'In / out',
  'set.audio': 'Audio', 'set.mic': 'Microphone', 'set.out': 'Output', 'set.outHint': '(a virtual mic for Discord and games)',
  'set.gin': 'Input volume', 'set.gout': 'Output volume', 'set.voice': 'Voice',
  'set.pitch': 'Pitch (semitones)', 'set.ns': 'Noise suppression', 'set.ec': 'Echo cancellation',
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

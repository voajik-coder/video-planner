// Video Planner: центр интеграций (Hub)
// Поставщики и задачи подключаются отдельными файлами, Hub их не знает заранее.
// Платный запрос никогда не выполняется без явного согласия и сверх месячного лимита.

var Hub = (function () {
  var SETTINGS_KEY = 'vp-integrations';
  var LEDGER_KEY = 'vp-usage-log';
  var LEDGER_MAX = 500;

  var providers = {};
  var tasks = {};


  // --- Реестр ---

  // Поставщик: { id, name, kind: 'manual' | 'free' | 'paid', tasks: [id задач] или '*',
  //   needsKey, isReady(), estimateUsd(prompt), run(task, prompt) -> Promise<текст> }
  function registerProvider(provider) {
    providers[provider.id] = provider;
  }

  // Задача: { id, title, hint, inputs, buildPrompt(input), parse(text), preview(data), apply(input, data) }
  function registerTask(task) {
    tasks[task.id] = task;
  }

  function listProviders() {
    return Object.keys(providers).map(function (id) { return providers[id]; });
  }

  function listTasks() {
    return Object.keys(tasks).map(function (id) { return tasks[id]; });
  }

  function getProvider(id) { return providers[id] || null; }
  function getTask(id) { return tasks[id] || null; }

  // Встроенный поставщик: всегда доступен, бесплатный, всё делает человек
  registerProvider({
    id: 'manual',
    name: 'Вручную (бесплатно)',
    kind: 'manual',
    tasks: '*',
    needsKey: false
  });


  // --- Настройки (хранятся на этом телефоне, в копию не попадают) ---

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function getSettings() {
    var s = readJson(SETTINGS_KEY, {});
    return {
      enabled: s.enabled || {},
      taskProvider: s.taskProvider || {},
      monthlyLimitUsd: typeof s.monthlyLimitUsd === 'number' ? s.monthlyLimitUsd : 5
    };
  }

  function updateSettings(change) {
    var s = getSettings();
    change(s);
    writeJson(SETTINGS_KEY, s);
  }

  function setEnabled(providerId, value) {
    updateSettings(function (s) { s.enabled[providerId] = !!value; });
  }

  function setTaskProvider(taskId, providerId) {
    updateSettings(function (s) { s.taskProvider[taskId] = providerId; });
  }

  function setMonthlyLimit(usd) {
    updateSettings(function (s) { s.monthlyLimitUsd = usd; });
  }


  // --- Доступность поставщиков ---

  function supports(provider, taskId) {
    return provider.tasks === '*' || (provider.tasks || []).indexOf(taskId) !== -1;
  }

  // Поставщик «подключён»: включён вами и готов (есть ключ и т. п.)
  function isUsable(provider) {
    if (provider.kind === 'manual') { return true; }
    var enabled = getSettings().enabled[provider.id] === true;
    var ready = provider.isReady ? provider.isReady() : true;
    return enabled && ready;
  }

  // Кто может выполнить задачу
  function availableFor(taskId) {
    return listProviders().filter(function (p) {
      return supports(p, taskId) && isUsable(p);
    });
  }

  // Выбранный для задачи поставщик; если он отключён, возвращаемся к ручному режиму
  function chosenFor(taskId) {
    var wanted = getSettings().taskProvider[taskId];
    var list = availableFor(taskId);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === wanted) { return list[i]; }
    }
    return providers.manual;
  }


  // --- Журнал расходов ---

  function ledger() {
    return readJson(LEDGER_KEY, []);
  }

  function monthKey(iso) {
    return iso.slice(0, 7);
  }

  function monthSpentUsd() {
    var current = monthKey(new Date().toISOString());
    return ledger().reduce(function (sum, entry) {
      return monthKey(entry.at) === current ? sum + (entry.usd || 0) : sum;
    }, 0);
  }

  function record(providerId, taskId, usd) {
    var list = ledger();
    list.push({ at: new Date().toISOString(), providerId: providerId, taskId: taskId, usd: usd });
    writeJson(LEDGER_KEY, list.slice(-LEDGER_MAX));
  }

  function clearLedger() {
    writeJson(LEDGER_KEY, []);
  }


  // --- Подготовка и выполнение задач ---

  // Собрать запрос и оценить стоимость. Ничего не отправляет.
  function plan(taskId, input) {
    var task = tasks[taskId];
    if (!task) { throw new Error('неизвестная задача: ' + taskId); }
    var provider = chosenFor(taskId);
    var prompt = task.buildPrompt(input);
    var paid = provider.kind === 'paid';
    var estimateUsd = paid && provider.estimateUsd ? provider.estimateUsd(prompt) : 0;
    var limit = getSettings().monthlyLimitUsd;
    var spent = monthSpentUsd();

    return {
      taskId: taskId,
      task: task,
      provider: provider,
      prompt: prompt,
      paid: paid,
      estimateUsd: estimateUsd,
      spentUsd: spent,
      limitUsd: limit,
      overLimit: paid && spent + estimateUsd > limit
    };
  }

  // Выполнить запрос у платного или бесплатного поставщика.
  // Платный запрос выполняется только при consent === true и в пределах лимита.
  function execute(thePlan, consent) {
    var provider = thePlan.provider;
    if (provider.kind === 'manual') {
      return Promise.reject(new Error('ручной режим выполняется на экране задачи'));
    }
    if (provider.kind === 'paid') {
      if (consent !== true) {
        return Promise.reject(new Error('нужно ваше согласие на платный запрос'));
      }
      if (thePlan.overLimit) {
        return Promise.reject(new Error('превышен месячный лимит расходов'));
      }
    }
    return provider.run(thePlan.task, thePlan.prompt).then(function (text) {
      if (provider.kind === 'paid') {
        record(provider.id, thePlan.taskId, thePlan.estimateUsd);
      }
      return text;
    });
  }

  return {
    registerProvider: registerProvider,
    registerTask: registerTask,
    listProviders: listProviders,
    listTasks: listTasks,
    getProvider: getProvider,
    getTask: getTask,
    getSettings: getSettings,
    setEnabled: setEnabled,
    setTaskProvider: setTaskProvider,
    setMonthlyLimit: setMonthlyLimit,
    availableFor: availableFor,
    chosenFor: chosenFor,
    isUsable: isUsable,
    ledger: ledger,
    monthSpentUsd: monthSpentUsd,
    clearLedger: clearLedger,
    plan: plan,
    execute: execute
  };
})();

// КОНЕЦ hub.js
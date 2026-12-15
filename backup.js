// Video Planner: резервная копия (экспорт и импорт), формат версии 2

(function () {
  var APP_ID = 'video-planner';
  var FORMAT_VERSION = 2;
  var MAX_FILE_BYTES = 20 * 1024 * 1024;

  var summaryEl = document.getElementById('backup-summary');
  var messageEl = document.getElementById('backup-message');
  var exportButton = document.getElementById('export-backup');
  var importButton = document.getElementById('import-backup');
  var fileInput = document.getElementById('import-file');
  var importText = document.getElementById('import-text');
  var importYes = document.getElementById('import-yes');

  var pendingImport = null;
  var flash = null;


  // --- Мелкие помощники ---

  function showMessage(text, isError) {
    messageEl.textContent = text || '';
    messageEl.className = isError ? 'error' : 'hint';
    messageEl.hidden = !text;
  }

  function todayString() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function getLastBackup() {
    try { return localStorage.getItem('vp-last-backup'); } catch (e) { return null; }
  }

  function setLastBackup(value) {
    try { localStorage.setItem('vp-last-backup', value); } catch (e) {}
  }

  function download(text, fileName) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }


  // --- Экран «Резервная копия» ---

  function refreshSummary() {
    return Promise.all([Store.listProjects(), Store.listAllScenes(), Store.listIdeas()]).then(function (r) {
      var last = getLastBackup();
      summaryEl.textContent =
        'Сейчас в приложении: проектов — ' + r[0].length + ', сцен — ' + r[1].length +
        ', идей — ' + r[2].length + '.\n' +
        (last ? 'Последняя копия сохранена: ' + last + '.' : 'Копия ещё ни разу не сохранялась.');
    });
  }

  function renderBackup(route, token) {
    if (flash) {
      showMessage(flash.text, flash.error);
      flash = null;
    } else {
      showMessage('', false);
    }
    refreshSummary().catch(function (error) {
      if (App.isCurrent(token)) { summaryEl.textContent = 'Хранилище недоступно: ' + App.errorText(error); }
    });
  }


  // --- Сохранение копии ---

  exportButton.addEventListener('click', function () {
    exportButton.disabled = true;
    Promise.all([
      Store.listStatuses(),
      Store.listProjects(),
      Store.listAllScenes(),
      Store.listIdeas(),
      Store.listAllSources()
    ]).then(function (r) {
      var data = {
        app: APP_ID,
        version: FORMAT_VERSION,
        exportedAt: new Date().toISOString(),
        statuses: r[0],
        projects: r[1],
        scenes: r[2],
        ideas: r[3],
        sources: r[4]
      };
      download(JSON.stringify(data, null, 2), 'video-planner-backup-' + todayString() + '.json');
      setLastBackup(todayString());
      showMessage('Файл с копией скачивается. Найдите его в «Загрузках» телефона и сохраните в надёжном месте.', false);
      return refreshSummary();
    }).catch(function (error) {
      showMessage('Не удалось создать копию: ' + App.errorText(error), true);
    }).then(function () {
      exportButton.disabled = false;
    });
  });


  // --- Проверка файла копии ---

  function text(value, fallback) {
    return typeof value === 'string' ? value : fallback;
  }

  function validate(raw, statuses) {
    var data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { error: 'Не удалось прочитать файл: он повреждён или это не копия Video Planner.' };
    }
    if (!data || data.app !== APP_ID) {
      return { error: 'Это не файл резервной копии Video Planner.' };
    }
    if (data.version !== 1 && data.version !== 2) {
      return { error: 'Эта версия копии не поддерживается (версия файла: ' + data.version + ').' };
    }
    if (!Array.isArray(data.projects) || !Array.isArray(data.scenes)) {
      return { error: 'В файле нет списка проектов или сцен.' };
    }

    var now = new Date().toISOString();
    var statusIds = {};
    statuses.forEach(function (s) { statusIds[s.id] = true; });
    var defaultStatus = statuses.length ? statuses[0].id : 'idea';

    // Проекты
    var projectIds = {};
    var projects = [];
    for (var i = 0; i < data.projects.length; i++) {
      var p = data.projects[i];
      if (!p || typeof p.id !== 'string' || !p.id || typeof p.name !== 'string' || !p.name.trim()) {
        return { error: 'Проект №' + (i + 1) + ' в файле заполнен неверно.' };
      }
      if (projectIds[p.id]) {
        return { error: 'В файле повторяются проекты.' };
      }
      projectIds[p.id] = true;
      projects.push({
        id: p.id,
        name: p.name,
        description: text(p.description, ''),
        createdAt: text(p.createdAt, now),
        updatedAt: text(p.updatedAt, now)
      });
    }

    // Сцены
    var sceneIds = {};
    var scenes = [];
    for (var j = 0; j < data.scenes.length; j++) {
      var s = data.scenes[j];
      if (!s || typeof s.id !== 'string' || !s.id || typeof s.title !== 'string' || !s.title.trim() ||
          typeof s.projectId !== 'string' || !projectIds[s.projectId]) {
        return { error: 'Сцена №' + (j + 1) + ' в файле заполнена неверно.' };
      }
      if (sceneIds[s.id]) {
        return { error: 'В файле повторяются сцены.' };
      }
      sceneIds[s.id] = true;

      var duration = (s.durationSec === null || s.durationSec === undefined) ? null : s.durationSec;
      if (duration !== null && !(Number.isInteger(duration) && duration >= 0)) {
        return { error: 'У сцены №' + (j + 1) + ' неверная длительность.' };
      }

      scenes.push({
        id: s.id,
        projectId: s.projectId,
        order: typeof s.order === 'number' ? s.order : j + 1,
        title: s.title,
        description: text(s.description, ''),
        setting: text(s.setting, ''),
        notes: text(s.notes, ''),
        durationSec: duration,
        statusId: statusIds[s.statusId] ? s.statusId : defaultStatus,
        createdAt: text(s.createdAt, now),
        updatedAt: text(s.updatedAt, now)
      });
    }

    // Идеи (в копиях версии 1 их нет)
    var rawIdeas = Array.isArray(data.ideas) ? data.ideas : [];
    var ideaIds = {};
    var ideas = [];
    for (var k = 0; k < rawIdeas.length; k++) {
      var d = rawIdeas[k];
      if (!d || typeof d.id !== 'string' || !d.id || typeof d.title !== 'string' || !d.title.trim()) {
        return { error: 'Идея №' + (k + 1) + ' в файле заполнена неверно.' };
      }
      if (ideaIds[d.id]) {
        return { error: 'В файле повторяются идеи.' };
      }
      ideaIds[d.id] = true;
      ideas.push({
        id: d.id,
        title: d.title,
        note: text(d.note, ''),
        link: text(d.link, ''),
        createdAt: text(d.createdAt, now),
        updatedAt: text(d.updatedAt, now)
      });
    }

    // Источники проектов (в копиях версии 1 их нет)
    var rawSources = Array.isArray(data.sources) ? data.sources : [];
    var sourceIds = {};
    var sources = [];
    for (var m = 0; m < rawSources.length; m++) {
      var r = rawSources[m];
      if (!r || typeof r.id !== 'string' || !r.id ||
          typeof r.projectId !== 'string' || !projectIds[r.projectId]) {
        return { error: 'Источник №' + (m + 1) + ' в файле заполнен неверно.' };
      }
      if (sourceIds[r.id]) {
        return { error: 'В файле повторяются источники.' };
      }
      sourceIds[r.id] = true;
      sources.push({
        id: r.id,
        projectId: r.projectId,
        type: r.type === 'text' ? 'text' : 'link',
        title: text(r.title, ''),
        url: text(r.url, ''),
        note: text(r.note, ''),
        createdAt: text(r.createdAt, now),
        updatedAt: text(r.updatedAt, now)
      });
    }

    return {
      projects: projects,
      scenes: scenes,
      ideas: ideas,
      sources: sources,
      exportedAt: text(data.exportedAt, '')
    };
  }


  // --- Выбор файла и восстановление ---

  importButton.addEventListener('click', function () {
    showMessage('', false);
    fileInput.click();
  });

  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) { return; }
    if (file.size > MAX_FILE_BYTES) {
      showMessage('Файл слишком большой для копии Video Planner.', true);
      return;
    }

    Promise.all([file.text(), Store.listStatuses()]).then(function (r) {
      var result = validate(r[0], r[1]);
      if (result.error) {
        showMessage(result.error, true);
        return;
      }
      pendingImport = result;
      App.go('importconfirm');
    }).catch(function (error) {
      showMessage('Не удалось прочитать файл: ' + App.errorText(error), true);
    });
  });

  // Замена всех данных одной операцией: либо всё, либо ничего
  function replaceAll(data) {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open('video-planner');
      request.onerror = function () { reject(request.error); };
      request.onsuccess = function () {
        var db = request.result;
        var names = ['projects', 'scenes', 'ideas', 'sources'];
        var lists = {
          projects: data.projects,
          scenes: data.scenes,
          ideas: data.ideas,
          sources: data.sources
        };
        var tx = db.transaction(names, 'readwrite');
        names.forEach(function (name) {
          var store = tx.objectStore(name);
          store.clear();
          lists[name].forEach(function (item) { store.put(item); });
        });
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      };
    });
  }

  function renderImportConfirm() {
    if (!pendingImport) {
      App.replace('backup');
      return;
    }
    var date = pendingImport.exportedAt ? ', создана ' + pendingImport.exportedAt.slice(0, 10) : '';
    importText.textContent =
      'В файле: проектов — ' + pendingImport.projects.length +
      ', сцен — ' + pendingImport.scenes.length +
      ', идей — ' + pendingImport.ideas.length + date + '.\n\n' +
      'Все текущие данные на этом телефоне будут заменены данными из файла. ' +
      'Отменить это нельзя, поэтому сначала сохраните свежую копию, если текущие данные важны.';
  }

  importYes.addEventListener('click', function () {
    var data = pendingImport;
    if (!data) { return; }
    importYes.disabled = true;
    replaceAll(data).then(function () {
      flash = {
        text: 'Данные восстановлены: проектов — ' + data.projects.length +
          ', сцен — ' + data.scenes.length + ', идей — ' + data.ideas.length + '.',
        error: false
      };
      pendingImport = null;
      App.goBack();
    }).catch(function (error) {
      importText.textContent = 'Не удалось восстановить: ' + App.errorText(error) + '. Ваши данные не изменились.';
    }).then(function () {
      importYes.disabled = false;
    });
  });


  // --- Регистрация экранов ---

  App.register('backup', {
    render: renderBackup,
    parent: function () { return 'projects'; }
  });

  App.register('importconfirm', {
    render: renderImportConfirm,
    parent: function () { return 'backup'; }
  });
})();

// КОНЕЦ backup.js
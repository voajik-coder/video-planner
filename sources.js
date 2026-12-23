// Video Planner: источники проекта (ссылки и тексты)

(function () {
  var EMPTY_TEXT = 'Источников пока нет. Добавьте ссылки на статьи и видео или важные тексты.';

  // Блок на экране проекта
  var list = document.getElementById('sources-list');
  var empty = document.getElementById('sources-empty');
  var addButton = document.getElementById('add-source');

  // Форма источника
  var formTitle = document.getElementById('source-form-title');
  var tilesBox = document.getElementById('source-type-tiles');
  var titleInput = document.getElementById('source-title-input');
  var urlField = document.getElementById('source-url-field');
  var urlInput = document.getElementById('source-url-input');
  var noteInput = document.getElementById('source-note-input');
  var errorBox = document.getElementById('source-error');
  var saveButton = document.getElementById('save-source');
  var deleteButton = document.getElementById('delete-source');

  // Подтверждение удаления
  var confirmText = document.getElementById('source-confirm-text');
  var confirmYes = document.getElementById('source-confirm-yes');

  var TYPES = [
    { id: 'link', label: 'Ссылка' },
    { id: 'text', label: 'Текст' }
  ];

  var currentProject = null;
  var currentProjectId = null;
  var currentSourceId = null;
  var currentKey = null;
  var selectedType = 'link';
  var confirmSource = null;


  // --- Помощники ---

  function isHttp(url) {
    return /^https?:\/\//i.test(url);
  }

  function siteOf(url) {
    try { return new URL(url).hostname; } catch (e) { return url; }
  }

  // Без «https://» дописываем сами; неверная ссылка даёт null
  function normalizeLink(value) {
    var v = value.trim();
    if (!v) { return ''; }
    if (!isHttp(v)) { v = 'https://' + v; }
    try {
      new URL(v);
    } catch (e) {
      return null;
    }
    return v;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }


  // --- Блок «Источники» на экране проекта ---

  function makeCard(projectId, source) {
    var isLink = source.type === 'link';
    var title = source.title || (isLink ? siteOf(source.url) : 'Текст без названия');
    var card = App.el('div', 'card source-card');

    card.appendChild(App.el('span', 'card-title', title));
    card.appendChild(App.el('span', 'card-meta', isLink ? '🔗 Ссылка' : '📝 Текст'));
    if (source.note) {
      card.appendChild(App.el('span', 'card-text', source.note));
    }
    if (isLink && isHttp(source.url)) {
      var link = App.el('a', 'card-link', 'Открыть ссылку ↗');
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.appendChild(link);
    }

    card.addEventListener('click', function (event) {
      if (event.target.closest('a')) { return; }
      App.go(App.link('sourceform', projectId, source.id));
    });
    return card;
  }

  function load(project, token) {
    currentProject = project;
    Store.listSources(project.id).then(function (sources) {
      if (!App.isCurrent(token)) { return; }
      list.textContent = '';
      sources.forEach(function (source) {
        list.appendChild(makeCard(project.id, source));
      });
      empty.textContent = EMPTY_TEXT;
      empty.hidden = sources.length > 0;
    }, function (error) {
      if (!App.isCurrent(token)) { return; }
      empty.textContent = 'Не удалось загрузить источники: ' + App.errorText(error);
      empty.hidden = false;
    });
  }

  // Подключаемся к показу экрана проекта, не меняя projects.js
  if (window.Scenes && Scenes.render) {
    var scenesRender = Scenes.render;
    Scenes.render = function (project, token) {
      scenesRender(project, token);
      load(project, token);
    };
  }

  addButton.addEventListener('click', function () {
    if (currentProject) {
      App.go(App.link('sourceform', currentProject.id, 'new'));
    }
  });


  // --- Форма источника ---

  function saveDraft() {
    if (currentKey) {
      App.draftSet(currentKey, {
        type: selectedType,
        title: titleInput.value,
        url: urlInput.value,
        note: noteInput.value
      });
    }
  }

  function applyType() {
    urlField.hidden = selectedType !== 'link';
    tilesBox.textContent = '';
    TYPES.forEach(function (type) {
      var tile = App.el('button', 'tile', type.label);
      tile.type = 'button';
      if (type.id === selectedType) { tile.classList.add('selected'); }
      tile.addEventListener('click', function () {
        selectedType = type.id;
        applyType();
        saveDraft();
      });
      tilesBox.appendChild(tile);
    });
  }

  function renderForm(route, token) {
    var projectId = route.param;
    var sourceId = route.param2;
    var isNew = sourceId === 'new';

    currentProjectId = projectId;
    currentSourceId = isNew ? null : sourceId;
    currentKey = 'source:' + projectId + ':' + sourceId;
    formTitle.textContent = isNew ? 'Новый источник' : 'Изменить источник';
    deleteButton.hidden = isNew;
    errorBox.hidden = true;

    Promise.all([
      Store.getProject(projectId),
      isNew ? Promise.resolve(null) : Store.getSource(sourceId)
    ]).then(function (results) {
      if (!App.isCurrent(token)) { return; }
      var project = results[0];
      var source = results[1];

      if (!project) { App.replace('projects'); return; }
      if (!isNew && (!source || source.projectId !== projectId)) {
        App.replace(App.link('project', projectId));
        return;
      }

      var base = source || { type: 'link', title: '', url: '', note: '' };
      var draft = App.draftGet(currentKey);

      selectedType = draft && draft.type ? draft.type : base.type;
      titleInput.value = draft ? draft.title : base.title;
      urlInput.value = draft ? draft.url : base.url;
      noteInput.value = draft ? draft.note : base.note;
      applyType();
    }, function (error) {
      if (App.isCurrent(token)) { showError('Не удалось загрузить: ' + App.errorText(error)); }
    });
  }

  [titleInput, urlInput, noteInput].forEach(function (input) {
    input.addEventListener('input', saveDraft);
  });

  saveButton.addEventListener('click', function () {
    var type = selectedType;
    var title = titleInput.value.trim();
    var note = noteInput.value.trim();
    var url = '';

    if (type === 'link') {
      url = normalizeLink(urlInput.value);
      if (url === null) {
        showError('Ссылка выглядит неверно. Пример: https://example.com/статья');
        urlInput.focus();
        return;
      }
      if (!url) {
        showError('Введите ссылку.');
        urlInput.focus();
        return;
      }
    } else if (!note) {
      showError('Введите текст источника.');
      noteInput.focus();
      return;
    }

    var fields = { type: type, title: title, url: url, note: note };
    var projectId = currentProjectId;
    var sourceId = currentSourceId;
    var key = currentKey;
    var saving;

    errorBox.hidden = true;
    saveButton.disabled = true;

    if (!sourceId) {
      saving = Store.createSource(projectId, fields);
    } else {
      saving = Store.getSource(sourceId).then(function (source) {
        if (!source) { throw new Error('источник не найден'); }
        source.type = fields.type;
        source.title = fields.title;
        source.url = fields.url;
        source.note = fields.note;
        return Store.saveSource(source);
      });
    }

    saving.then(function () {
      App.draftClear(key);
      App.goBack();
    }).catch(function (error) {
      showError('Не удалось сохранить: ' + App.errorText(error));
    }).then(function () {
      saveButton.disabled = false;
    });
  });

  deleteButton.addEventListener('click', function () {
    if (currentSourceId) {
      App.go(App.link('sourcedelete', currentProjectId, currentSourceId));
    }
  });


  // --- Подтверждение удаления источника ---

  function renderConfirm(route, token) {
    confirmSource = null;
    confirmText.textContent = '';
    Store.getSource(route.param2).then(function (source) {
      if (!App.isCurrent(token)) { return; }
      if (!source || source.projectId !== route.param) {
        App.replace(App.link('project', route.param));
        return;
      }
      confirmSource = source;
      var name = source.title || (source.type === 'link' ? siteOf(source.url) : 'Текст');
      confirmText.textContent = 'Источник «' + name + '» будет удалён без возможности восстановления.';
    }, function () {
      if (App.isCurrent(token)) { App.replace(App.link('project', route.param)); }
    });
  }

  confirmYes.addEventListener('click', function () {
    var source = confirmSource;
    if (!source) { return; }
    confirmYes.disabled = true;
    Store.deleteSource(source.id).then(function () {
      App.draftClear('source:' + source.projectId + ':' + source.id);
      App.replace(App.link('project', source.projectId));
    }).catch(function (error) {
      confirmText.textContent = 'Не удалось удалить: ' + App.errorText(error);
    }).then(function () {
      confirmYes.disabled = false;
    });
  });


  // --- Регистрация экранов ---

  App.register('sourceform', {
    params: 2,
    render: renderForm,
    parent: function (route) { return App.link('project', route.param); },
    onCancel: function () { App.draftClear(currentKey); }
  });

  App.register('sourcedelete', {
    params: 2,
    render: renderConfirm,
    parent: function (route) { return App.link('sourceform', route.param, route.param2); }
  });
})();

// КОНЕЦ sources.js
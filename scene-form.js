// Video Planner: форма сцены (создание, редактирование) и удаление сцены

(function () {
  var formTitle = document.getElementById('scene-form-title');
  var titleInput = document.getElementById('scene-title-input');
  var descInput = document.getElementById('scene-description-input');
  var settingInput = document.getElementById('scene-setting-input');
  var notesInput = document.getElementById('scene-notes-input');
  var durationInput = document.getElementById('scene-duration-input');
  var tilesBox = document.getElementById('scene-status-tiles');
  var errorBox = document.getElementById('scene-error');
  var saveButton = document.getElementById('save-scene');
  var deleteButton = document.getElementById('delete-scene');
  var confirmText = document.getElementById('scene-confirm-text');
  var confirmYes = document.getElementById('scene-confirm-yes');

  var currentProjectId = null;
  var currentSceneId = null;
  var currentKey = null;
  var statuses = [];
  var selectedStatusId = null;
  var confirmScene = null;


  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function saveDraft() {
    if (currentKey) {
      App.draftSet(currentKey, {
        title: titleInput.value,
        description: descInput.value,
        setting: settingInput.value,
        notes: notesInput.value,
        duration: durationInput.value,
        statusId: selectedStatusId
      });
    }
  }

  // Четыре плитки со статусами
  function renderTiles() {
    tilesBox.textContent = '';
    statuses.forEach(function (status) {
      var tile = App.el('button', 'tile');
      tile.type = 'button';
      var dot = App.el('span', 'dot');
      dot.style.background = status.color;
      tile.appendChild(dot);
      tile.appendChild(App.el('span', '', status.label));
      if (status.id === selectedStatusId) { tile.classList.add('selected'); }
      tile.addEventListener('click', function () {
        selectedStatusId = status.id;
        renderTiles();
        saveDraft();
      });
      tilesBox.appendChild(tile);
    });
  }


  // --- Форма ---

  function renderForm(route, token) {
    var projectId = route.param;
    var sceneId = route.param2;
    var isNew = sceneId === 'new';

    currentProjectId = projectId;
    currentSceneId = isNew ? null : sceneId;
    currentKey = 'scene:' + projectId + ':' + sceneId;
    formTitle.textContent = isNew ? 'Новая сцена' : 'Изменить сцену';
    deleteButton.hidden = isNew;
    errorBox.hidden = true;

    Promise.all([
      Store.getProject(projectId),
      isNew ? Promise.resolve(null) : Store.getScene(sceneId),
      Store.listStatuses()
    ]).then(function (results) {
      if (!App.isCurrent(token)) { return; }
      var project = results[0];
      var scene = results[1];
      statuses = results[2];

      if (!project) { App.replace('projects'); return; }
      if (!isNew && (!scene || scene.projectId !== projectId)) {
        App.replace(App.link('project', projectId));
        return;
      }

      var base = scene || {
        title: '', description: '', setting: '', notes: '',
        durationSec: null, statusId: statuses.length ? statuses[0].id : 'idea'
      };
      var draft = App.draftGet(currentKey);
      var hasDuration = base.durationSec !== null && base.durationSec !== undefined;

      titleInput.value = draft ? draft.title : base.title;
      descInput.value = draft ? draft.description : (base.description || '');
      settingInput.value = draft ? draft.setting : (base.setting || '');
      notesInput.value = draft ? draft.notes : (base.notes || '');
      durationInput.value = draft ? draft.duration : (hasDuration ? String(base.durationSec) : '');
      selectedStatusId = draft && draft.statusId ? draft.statusId : base.statusId;
      renderTiles();
    }, function (error) {
      if (App.isCurrent(token)) { showError('Не удалось загрузить: ' + App.errorText(error)); }
    });
  }

  [titleInput, descInput, settingInput, notesInput, durationInput].forEach(function (input) {
    input.addEventListener('input', saveDraft);
  });

  saveButton.addEventListener('click', function () {
    var title = titleInput.value.trim();
    var durationText = durationInput.value.trim();

    if (!title) {
      showError('Введите название сцены.');
      titleInput.focus();
      return;
    }
    if (durationText && !/^\d+$/.test(durationText)) {
      showError('Длительность: только целое число секунд, например 12.');
      durationInput.focus();
      return;
    }

    var fields = {
      title: title,
      description: descInput.value.trim(),
      setting: settingInput.value.trim(),
      notes: notesInput.value.trim(),
      durationSec: durationText ? parseInt(durationText, 10) : null,
      statusId: selectedStatusId
    };
    var projectId = currentProjectId;
    var sceneId = currentSceneId;
    var key = currentKey;
    var saving;

    errorBox.hidden = true;
    saveButton.disabled = true;

    if (!sceneId) {
      // Новая сцена добавляется в конец списка
      saving = Store.listScenes(projectId).then(function (list) {
        var now = new Date().toISOString();
        return Store.saveScene({
          id: Store.newId(),
          projectId: projectId,
          order: list.length ? list[list.length - 1].order + 1 : 1,
          title: fields.title,
          description: fields.description,
          setting: fields.setting,
          notes: fields.notes,
          durationSec: fields.durationSec,
          statusId: fields.statusId,
          createdAt: now,
          updatedAt: now
        });
      });
    } else {
      saving = Store.getScene(sceneId).then(function (scene) {
        if (!scene) { throw new Error('сцена не найдена'); }
        scene.title = fields.title;
        scene.description = fields.description;
        scene.setting = fields.setting;
        scene.notes = fields.notes;
        scene.durationSec = fields.durationSec;
        scene.statusId = fields.statusId;
        return Store.saveScene(scene);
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
    if (currentSceneId) {
      App.go(App.link('scenedelete', currentProjectId, currentSceneId));
    }
  });


  // --- Подтверждение удаления сцены ---

  function renderConfirm(route, token) {
    confirmScene = null;
    confirmText.textContent = '';
    Store.getScene(route.param2).then(function (scene) {
      if (!App.isCurrent(token)) { return; }
      if (!scene || scene.projectId !== route.param) {
        App.replace(App.link('project', route.param));
        return;
      }
      confirmScene = scene;
      confirmText.textContent = 'Сцена «' + scene.title + '» будет удалена без возможности восстановления.';
    }, function () {
      if (App.isCurrent(token)) { App.replace(App.link('project', route.param)); }
    });
  }

  confirmYes.addEventListener('click', function () {
    var scene = confirmScene;
    if (!scene) { return; }
    confirmYes.disabled = true;
    Store.deleteScene(scene.id).then(function () {
      App.draftClear('scene:' + scene.projectId + ':' + scene.id);
      App.replace(App.link('project', scene.projectId));
    }).catch(function (error) {
      confirmText.textContent = 'Не удалось удалить: ' + App.errorText(error);
    }).then(function () {
      confirmYes.disabled = false;
    });
  });


  // --- Регистрация экранов ---

  App.register('sceneform', {
    params: 2,
    render: renderForm,
    parent: function (route) { return App.link('project', route.param); },
    onCancel: function () { App.draftClear(currentKey); }
  });

  App.register('scenedelete', {
    params: 2,
    render: renderConfirm,
    parent: function (route) { return App.link('sceneform', route.param, route.param2); }
  });
})();

// КОНЕЦ scene-form.js
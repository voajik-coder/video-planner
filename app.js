// Video Planner: логика приложения
// Этап 3: проекты (список, создание, редактирование, удаление)


// ===== 1. ХРАНИЛИЩЕ =====
// Всё общение с базой данных в браузере проходит только через этот блок.

var Store = (function () {
  var DB_NAME = 'video-planner';
  var DB_VERSION = 1;
  var dbPromise = null;

  // Список статусов хранится как данные, чтобы его можно было расширять
  var DEFAULT_STATUSES = [
    { id: 'idea', label: 'Идея', color: '#9AA3B2', order: 1, isDone: false },
    { id: 'generated', label: 'Сгенерировано', color: '#6EA8FF', order: 2, isDone: false },
    { id: 'mounted', label: 'Смонтировано', color: '#FFA85C', order: 3, isDone: false },
    { id: 'done', label: 'Готова', color: '#5FD38D', order: 4, isDone: true }
  ];

  // Открыть базу (при первом запуске создаёт «полки» и кладёт на них статусы)
  function open() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        var request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = function () {
          var db = request.result;
          db.createObjectStore('statuses', { keyPath: 'id' });
          db.createObjectStore('projects', { keyPath: 'id' });
          var scenes = db.createObjectStore('scenes', { keyPath: 'id' });
          scenes.createIndex('projectId', 'projectId', { unique: false });

          var statuses = request.transaction.objectStore('statuses');
          DEFAULT_STATUSES.forEach(function (status) {
            statuses.put(status);
          });
        };

        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
      });
    }
    return dbPromise;
  }

  // Выполнить одно действие с одной «полкой»
  function run(storeName, mode, action) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, mode);
        var result;
        var request = action(tx.objectStore(storeName));
        if (request) {
          request.onsuccess = function () { result = request.result; };
        }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  function newId() {
    return 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function byOrder(a, b) {
    return a.order - b.order;
  }

  // Попросить браузер не удалять наши данные автоматически
  function requestPersistent() {
    if (navigator.storage && navigator.storage.persist) {
      return navigator.storage.persist().catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  // --- Статусы ---
  function listStatuses() {
    return run('statuses', 'readonly', function (s) { return s.getAll(); })
      .then(function (list) { return list.sort(byOrder); });
  }

  // --- Проекты ---
  function listProjects() {
    return run('projects', 'readonly', function (s) { return s.getAll(); });
  }

  function getProject(id) {
    return run('projects', 'readonly', function (s) { return s.get(id); });
  }

  function saveProject(project) {
    project.updatedAt = new Date().toISOString();
    return run('projects', 'readwrite', function (s) { return s.put(project); })
      .then(function () { return project; });
  }

  function createProject(name, description) {
    var now = new Date().toISOString();
    return saveProject({
      id: newId(),
      name: name,
      description: description || '',
      createdAt: now,
      updatedAt: now
    });
  }

  // Удаляет проект вместе со всеми его сценами
  function deleteProject(id) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(['projects', 'scenes'], 'readwrite');
        tx.objectStore('projects').delete(id);
        var cursorRequest = tx.objectStore('scenes').index('projectId')
          .openCursor(IDBKeyRange.only(id));
        cursorRequest.onsuccess = function () {
          var cursor = cursorRequest.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
        tx.oncomplete = function () { resolve(); };
        tx.onerror = tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  // --- Сцены (пригодятся на этапе 4) ---
  function listScenes(projectId) {
    return run('scenes', 'readonly', function (s) {
      return s.index('projectId').getAll(projectId);
    }).then(function (list) { return list.sort(byOrder); });
  }

  function saveScene(scene) {
    scene.updatedAt = new Date().toISOString();
    return run('scenes', 'readwrite', function (s) { return s.put(scene); })
      .then(function () { return scene; });
  }

  function deleteScene(id) {
    return run('scenes', 'readwrite', function (s) { return s.delete(id); });
  }

  return {
    newId: newId,
    requestPersistent: requestPersistent,
    listStatuses: listStatuses,
    listProjects: listProjects,
    getProject: getProject,
    saveProject: saveProject,
    createProject: createProject,
    deleteProject: deleteProject,
    listScenes: listScenes,
    saveScene: saveScene,
    deleteScene: deleteScene
  };
})();


// ===== 2. ПРИЛОЖЕНИЕ: ЭКРАНЫ И ДЕЙСТВИЯ =====

(function () {
  var ROUTES = ['projects', 'project', 'projectform', 'confirm'];
  var EMPTY_TEXT = 'Пока нет проектов. Нажмите «+», чтобы создать первый.';

  // Элементы страницы
  var screens = document.querySelectorAll('[data-screen]');
  var projectsList = document.getElementById('projects-list');
  var projectsEmpty = document.getElementById('projects-empty');
  var projectTitle = document.getElementById('project-title');
  var projectDescription = document.getElementById('project-description');
  var editButton = document.getElementById('edit-project');
  var formTitle = document.getElementById('form-title');
  var nameInput = document.getElementById('project-name');
  var descInput = document.getElementById('project-description-input');
  var formError = document.getElementById('form-error');
  var saveButton = document.getElementById('save-project');
  var deleteButton = document.getElementById('delete-project');
  var confirmText = document.getElementById('confirm-text');
  var confirmYes = document.getElementById('confirm-yes');

  // Состояние
  var movedInsideApp = false;
  var renderToken = 0;
  var currentProjectId = null;
  var currentFormKey = null;
  var currentConfirmId = null;


  // --- Мелкие помощники ---

  function errorText(error) {
    return error && error.message ? error.message : 'неизвестная ошибка';
  }

  // Какой экран указан в адресе (после значка #), например #project/id_abc
  function parseRoute() {
    var parts = location.hash.replace('#', '').split('/');
    var name = parts[0];
    var param = '';
    try {
      param = parts[1] ? decodeURIComponent(parts[1]) : '';
    } catch (e) {
      param = '';
    }
    if (ROUTES.indexOf(name) === -1) { name = 'projects'; param = ''; }
    if ((name === 'project' || name === 'confirm') && !param) { name = 'projects'; }
    if (name === 'projectform' && !param) { param = 'new'; }
    return { name: name, param: param };
  }

  function go(hash) {
    movedInsideApp = true;
    location.hash = hash;
  }

  // На какой экран ведёт «Назад», если историю использовать нельзя
  function parentHash(route) {
    if (route.name === 'projectform') {
      return route.param === 'new' ? 'projects' : 'project/' + encodeURIComponent(route.param);
    }
    if (route.name === 'confirm') {
      return 'projectform/' + encodeURIComponent(route.param);
    }
    return 'projects';
  }

  function goBack() {
    if (movedInsideApp) {
      history.back();
    } else {
      // Страницу обновили или открыли сразу на глубоком экране
      location.replace('#' + parentHash(parseRoute()));
    }
  }


  // --- Черновик формы (хранится, пока не нажмёте «Сохранить» или «Отмена») ---

  function draftGet(key) {
    try {
      var raw = sessionStorage.getItem('vp-draft:' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function draftSet(key, value) {
    try { sessionStorage.setItem('vp-draft:' + key, JSON.stringify(value)); } catch (e) {}
  }

  function draftClear(key) {
    try { sessionStorage.removeItem('vp-draft:' + key); } catch (e) {}
  }

  function saveDraftFromFields() {
    if (currentFormKey) {
      draftSet(currentFormKey, { name: nameInput.value, description: descInput.value });
    }
  }


  // --- Экран «Мои проекты» ---

  function renderProjects(token) {
    Store.listProjects().then(function (projects) {
      if (token !== renderToken) { return; }
      projects.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
      projectsList.textContent = '';
      projects.forEach(function (project) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'card';

        var title = document.createElement('span');
        title.className = 'card-title';
        title.textContent = project.name;
        card.appendChild(title);

        if (project.description) {
          var text = document.createElement('span');
          text.className = 'card-text';
          text.textContent = project.description;
          card.appendChild(text);
        }

        card.addEventListener('click', function () {
          go('project/' + encodeURIComponent(project.id));
        });
        projectsList.appendChild(card);
      });
      projectsEmpty.textContent = EMPTY_TEXT;
      projectsEmpty.hidden = projects.length > 0;
    }).catch(function (error) {
      if (token !== renderToken) { return; }
      projectsEmpty.textContent = 'Хранилище недоступно: ' + errorText(error);
      projectsEmpty.hidden = false;
    });
  }


  // --- Экран «Проект» ---

  function renderProject(id, token) {
    currentProjectId = null;
    Store.getProject(id).then(function (project) {
      if (token !== renderToken) { return; }
      if (!project) { location.replace('#projects'); return; }
      currentProjectId = project.id;
      projectTitle.textContent = project.name;
      projectDescription.textContent = project.description || 'Описание не указано.';
    }).catch(function () {
      if (token === renderToken) { location.replace('#projects'); }
    });
  }

  editButton.addEventListener('click', function () {
    if (currentProjectId) {
      go('projectform/' + encodeURIComponent(currentProjectId));
    }
  });


  // --- Форма проекта ---

  function showFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function renderForm(param, token) {
    var isNew = param === 'new';
    currentFormKey = isNew ? 'new' : param;
    formTitle.textContent = isNew ? 'Новый проект' : 'Изменить проект';
    deleteButton.hidden = isNew;
    formError.hidden = true;

    var load = isNew
      ? Promise.resolve({ name: '', description: '' })
      : Store.getProject(param);

    load.then(function (project) {
      if (token !== renderToken) { return; }
      if (!project) { location.replace('#projects'); return; }
      var draft = draftGet(currentFormKey);
      nameInput.value = draft ? draft.name : project.name;
      descInput.value = draft ? draft.description : (project.description || '');
    }).catch(function (error) {
      if (token === renderToken) { showFormError('Не удалось загрузить: ' + errorText(error)); }
    });
  }

  nameInput.addEventListener('input', saveDraftFromFields);
  descInput.addEventListener('input', saveDraftFromFields);

  saveButton.addEventListener('click', function () {
    var name = nameInput.value.trim();
    var description = descInput.value.trim();
    if (!name) {
      showFormError('Введите название проекта.');
      nameInput.focus();
      return;
    }

    var key = currentFormKey;
    var saving;
    formError.hidden = true;
    saveButton.disabled = true;

    if (key === 'new') {
      saving = Store.createProject(name, description).then(function (project) {
        draftClear(key);
        // Заменяем форму на экран проекта, чтобы «Назад» не возвращал в пустую форму
        location.replace('#project/' + encodeURIComponent(project.id));
      });
    } else {
      saving = Store.getProject(key).then(function (project) {
        if (!project) { throw new Error('проект не найден'); }
        project.name = name;
        project.description = description;
        return Store.saveProject(project);
      }).then(function () {
        draftClear(key);
        if (movedInsideApp) {
          history.back();
        } else {
          location.replace('#project/' + encodeURIComponent(key));
        }
      });
    }

    saving.catch(function (error) {
      showFormError('Не удалось сохранить: ' + errorText(error));
    }).then(function () {
      saveButton.disabled = false;
    });
  });

  deleteButton.addEventListener('click', function () {
    if (currentFormKey && currentFormKey !== 'new') {
      go('confirm/' + encodeURIComponent(currentFormKey));
    }
  });


  // --- Подтверждение удаления ---

  function renderConfirm(id, token) {
    currentConfirmId = null;
    confirmText.textContent = '';
    Store.getProject(id).then(function (project) {
      if (token !== renderToken) { return; }
      if (!project) { location.replace('#projects'); return; }
      currentConfirmId = project.id;
      confirmText.textContent =
        'Проект «' + project.name + '» и все его сцены будут удалены без возможности восстановления.';
    }).catch(function () {
      if (token === renderToken) { location.replace('#projects'); }
    });
  }

  confirmYes.addEventListener('click', function () {
    var id = currentConfirmId;
    if (!id) { return; }
    confirmYes.disabled = true;
    Store.deleteProject(id).then(function () {
      draftClear(id);
      location.replace('#projects');
    }).catch(function (error) {
      confirmText.textContent = 'Не удалось удалить: ' + errorText(error);
    }).then(function () {
      confirmYes.disabled = false;
    });
  });


  // --- Показ нужного экрана ---

  function show() {
    var route = parseRoute();
    var token = ++renderToken;

    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].getAttribute('data-screen') !== route.name;
    }
    window.scrollTo(0, 0);

    if (route.name === 'projects') { renderProjects(token); }
    if (route.name === 'project') { renderProject(route.param, token); }
    if (route.name === 'projectform') { renderForm(route.param, token); }
    if (route.name === 'confirm') { renderConfirm(route.param, token); }
  }


  // --- Нажатия на кнопки навигации ---

  document.addEventListener('click', function (event) {
    var goButton = event.target.closest('[data-go]');
    if (goButton) {
      go(goButton.getAttribute('data-go'));
      return;
    }

    var backButton = event.target.closest('[data-back]');
    if (backButton) {
      // Кнопка «Отмена» в форме удаляет недописанный черновик
      if (backButton.classList.contains('btn-secondary') && parseRoute().name === 'projectform') {
        draftClear(currentFormKey);
      }
      goBack();
    }
  });

  // Кнопка «Назад» в Chrome и в Android меняет адрес: просто показываем нужный экран
  window.addEventListener('hashchange', show);


  // --- Первый запуск ---

  // Один раз удаляем тестовые проекты этапа 2
  function cleanupTestProjects() {
    var done = false;
    try { done = localStorage.getItem('vp-test-cleanup') === 'done'; } catch (e) {}
    if (done) { return Promise.resolve(); }

    return Store.listProjects().then(function (projects) {
      var tests = projects.filter(function (p) { return p.name === 'Тестовый проект'; });
      return Promise.all(tests.map(function (p) { return Store.deleteProject(p.id); }));
    }).then(function () {
      try { localStorage.setItem('vp-test-cleanup', 'done'); } catch (e) {}
    });
  }

  if (!location.hash) {
    history.replaceState(null, '', '#projects');
  }

  Store.requestPersistent();
  cleanupTestProjects().catch(function () {}).then(show);
})();
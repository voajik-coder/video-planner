// Video Planner: хранилище (IndexedDB)
// Всё общение с базой данных в браузере проходит только через этот файл.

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

  // --- Сцены ---
  function listScenes(projectId) {
    return run('scenes', 'readonly', function (s) {
      return s.index('projectId').getAll(projectId);
    }).then(function (list) { return list.sort(byOrder); });
  }

  function listAllScenes() {
    return run('scenes', 'readonly', function (s) { return s.getAll(); });
  }

  function getScene(id) {
    return run('scenes', 'readonly', function (s) { return s.get(id); });
  }

  function saveScene(scene) {
    scene.updatedAt = new Date().toISOString();
    return run('scenes', 'readwrite', function (s) { return s.put(scene); })
      .then(function () { return scene; });
  }

  // Сохранить сразу несколько сцен одной операцией (например, при смене порядка)
  function saveScenes(scenes) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('scenes', 'readwrite');
        var store = tx.objectStore('scenes');
        var now = new Date().toISOString();
        scenes.forEach(function (scene) {
          scene.updatedAt = now;
          store.put(scene);
        });
        tx.oncomplete = function () { resolve(scenes); };
        tx.onerror = tx.onabort = function () { reject(tx.error); };
      });
    });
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
    listAllScenes: listAllScenes,
    getScene: getScene,
    saveScene: saveScene,
    saveScenes: saveScenes,
    deleteScene: deleteScene
  };
})();

// КОНЕЦ store.js
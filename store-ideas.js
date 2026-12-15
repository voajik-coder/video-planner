// Video Planner: идеи и источники (расширение хранилища)
// Добавляет новые функции в Store, не меняя store.js

(function () {
  function newestFirst(list) {
    return list.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  function oldestFirst(list) {
    return list.sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
  }

  // --- Идеи ---

  Store.listIdeas = function () {
    return Store.run('ideas', 'readonly', function (s) { return s.getAll(); }).then(newestFirst);
  };

  Store.getIdea = function (id) {
    return Store.run('ideas', 'readonly', function (s) { return s.get(id); });
  };

  Store.saveIdea = function (idea) {
    idea.updatedAt = new Date().toISOString();
    return Store.run('ideas', 'readwrite', function (s) { return s.put(idea); })
      .then(function () { return idea; });
  };

  Store.createIdea = function (title, note, link) {
    var now = new Date().toISOString();
    return Store.saveIdea({
      id: Store.newId(),
      title: title,
      note: note || '',
      link: link || '',
      createdAt: now,
      updatedAt: now
    });
  };

  Store.deleteIdea = function (id) {
    return Store.run('ideas', 'readwrite', function (s) { return s.delete(id); });
  };

  // Превратить идею в проект одной операцией: проект создаётся,
  // ссылка становится первым источником, идея удаляется
  Store.ideaToProject = function (ideaId) {
    return Store.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(['ideas', 'projects', 'sources'], 'readwrite');
        var project = null;
        var getRequest = tx.objectStore('ideas').get(ideaId);

        getRequest.onsuccess = function () {
          var idea = getRequest.result;
          if (!idea) {
            tx.abort();
            return;
          }
          var now = new Date().toISOString();
          project = {
            id: Store.newId(),
            name: idea.title,
            description: idea.note || '',
            createdAt: now,
            updatedAt: now
          };
          tx.objectStore('projects').put(project);

          if (idea.link) {
            tx.objectStore('sources').put({
              id: Store.newId(),
              projectId: project.id,
              type: 'link',
              title: '',
              url: idea.link,
              note: '',
              createdAt: now,
              updatedAt: now
            });
          }
          tx.objectStore('ideas').delete(ideaId);
        };

        tx.oncomplete = function () { resolve(project); };
        tx.onerror = tx.onabort = function () {
          reject(tx.error || new Error('идея не найдена'));
        };
      });
    });
  };

  // --- Источники проекта (ссылки и тексты) ---

  Store.listSources = function (projectId) {
    return Store.run('sources', 'readonly', function (s) {
      return s.index('projectId').getAll(projectId);
    }).then(oldestFirst);
  };

  Store.listAllSources = function () {
    return Store.run('sources', 'readonly', function (s) { return s.getAll(); });
  };

  Store.getSource = function (id) {
    return Store.run('sources', 'readonly', function (s) { return s.get(id); });
  };

  Store.saveSource = function (source) {
    source.updatedAt = new Date().toISOString();
    return Store.run('sources', 'readwrite', function (s) { return s.put(source); })
      .then(function () { return source; });
  };

  Store.createSource = function (projectId, fields) {
    var now = new Date().toISOString();
    return Store.saveSource({
      id: Store.newId(),
      projectId: projectId,
      type: fields.type === 'text' ? 'text' : 'link',
      title: fields.title || '',
      url: fields.url || '',
      note: fields.note || '',
      createdAt: now,
      updatedAt: now
    });
  };

  Store.deleteSource = function (id) {
    return Store.run('sources', 'readwrite', function (s) { return s.delete(id); });
  };
})();

// КОНЕЦ store-ideas.js
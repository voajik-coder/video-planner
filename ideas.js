// Video Planner: банк идей (список, форма, удаление, «Сделать проектом»)

(function () {
  var EMPTY_TEXT = 'Идей пока нет. Нажмите «+», чтобы записать первую.';

  var list = document.getElementById('ideas-list');
  var empty = document.getElementById('ideas-empty');
  var formTitle = document.getElementById('idea-form-title');
  var titleInput = document.getElementById('idea-title-input');
  var noteInput = document.getElementById('idea-note-input');
  var linkInput = document.getElementById('idea-link-input');
  var errorBox = document.getElementById('idea-error');
  var saveButton = document.getElementById('save-idea');
  var toProjectButton = document.getElementById('idea-to-project');
  var deleteButton = document.getElementById('delete-idea');
  var confirmText = document.getElementById('idea-confirm-text');
  var confirmYes = document.getElementById('idea-confirm-yes');

  var currentIdeaId = null;
  var currentKey = null;
  var confirmIdea = null;


  // --- Помощники ---

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function saveDraft() {
    if (currentKey) {
      App.draftSet(currentKey, {
        title: titleInput.value,
        note: noteInput.value,
        link: linkInput.value
      });
    }
  }

  // Пустая ссылка допустима; без «https://» дописываем сами; неверная даёт null
  function normalizeLink(value) {
    var v = value.trim();
    if (!v) { return ''; }
    if (!/^https?:\/\//i.test(v)) { v = 'https://' + v; }
    try {
      new URL(v);
    } catch (e) {
      return null;
    }
    return v;
  }

  function siteOf(link) {
    try { return new URL(link).hostname; } catch (e) { return link; }
  }

  // Проверить поля формы; при ошибке показать её и вернуть null
  function readFields() {
    var title = titleInput.value.trim();
    var link = normalizeLink(linkInput.value);
    if (!title) {
      showError('Введите название идеи.');
      titleInput.focus();
      return null;
    }
    if (link === null) {
      showError('Ссылка выглядит неверно. Пример: https://example.com/статья');
      linkInput.focus();
      return null;
    }
    errorBox.hidden = true;
    return { title: title, note: noteInput.value.trim(), link: link };
  }


  // --- Список идей ---

  function renderIdeas(route, token) {
    Store.listIdeas().then(function (ideas) {
      if (!App.isCurrent(token)) { return; }
      list.textContent = '';
      ideas.forEach(function (idea) {
        var card = App.el('button', 'card');
        card.type = 'button';
        card.appendChild(App.el('span', 'card-title', idea.title));
        if (idea.note) {
          card.appendChild(App.el('span', 'card-text', idea.note));
        }
        if (idea.link) {
          card.appendChild(App.el('span', 'card-meta', '🔗 ' + siteOf(idea.link)));
        }
        card.addEventListener('click', function () {
          App.go(App.link('ideaform', idea.id));
        });
        list.appendChild(card);
      });
      empty.textContent = EMPTY_TEXT;
      empty.hidden = ideas.length > 0;
    }, function (error) {
      if (!App.isCurrent(token)) { return; }
      empty.textContent = 'Хранилище недоступно: ' + App.errorText(error);
      empty.hidden = false;
    });
  }


  // --- Форма идеи ---

  function renderForm(route, token) {
    var isNew = route.param === 'new';
    currentIdeaId = isNew ? null : route.param;
    currentKey = 'idea:' + route.param;
    formTitle.textContent = isNew ? 'Новая идея' : 'Изменить идею';
    deleteButton.hidden = isNew;
    toProjectButton.hidden = isNew;
    errorBox.hidden = true;

    var load = isNew
      ? Promise.resolve({ title: '', note: '', link: '' })
      : Store.getIdea(route.param);

    load.then(function (idea) {
      if (!App.isCurrent(token)) { return; }
      if (!idea) { App.replace('ideas'); return; }
      var draft = App.draftGet(currentKey);
      titleInput.value = draft ? draft.title : idea.title;
      noteInput.value = draft ? draft.note : (idea.note || '');
      linkInput.value = draft ? draft.link : (idea.link || '');
    }, function (error) {
      if (App.isCurrent(token)) { showError('Не удалось загрузить: ' + App.errorText(error)); }
    });
  }

  [titleInput, noteInput, linkInput].forEach(function (input) {
    input.addEventListener('input', saveDraft);
  });

  // Сохранить поля формы (создать или обновить идею) и вернуть её
  function persist(fields) {
    if (!currentIdeaId) {
      return Store.createIdea(fields.title, fields.note, fields.link);
    }
    return Store.getIdea(currentIdeaId).then(function (idea) {
      if (!idea) { throw new Error('идея не найдена'); }
      idea.title = fields.title;
      idea.note = fields.note;
      idea.link = fields.link;
      return Store.saveIdea(idea);
    });
  }

  saveButton.addEventListener('click', function () {
    var fields = readFields();
    if (!fields) { return; }
    var key = currentKey;
    saveButton.disabled = true;
    persist(fields).then(function () {
      App.draftClear(key);
      App.goBack();
    }).catch(function (error) {
      showError('Не удалось сохранить: ' + App.errorText(error));
    }).then(function () {
      saveButton.disabled = false;
    });
  });

  // Сначала сохраняем правки, затем превращаем идею в проект
  toProjectButton.addEventListener('click', function () {
    var fields = readFields();
    if (!fields || !currentIdeaId) { return; }
    var key = currentKey;
    toProjectButton.disabled = true;
    persist(fields).then(function (idea) {
      return Store.ideaToProject(idea.id);
    }).then(function (project) {
      App.draftClear(key);
      App.replace(App.link('project', project.id));
    }).catch(function (error) {
      showError('Не удалось создать проект: ' + App.errorText(error));
    }).then(function () {
      toProjectButton.disabled = false;
    });
  });

  deleteButton.addEventListener('click', function () {
    if (currentIdeaId) {
      App.go(App.link('ideadelete', currentIdeaId));
    }
  });


  // --- Подтверждение удаления идеи ---

  function renderConfirm(route, token) {
    confirmIdea = null;
    confirmText.textContent = '';
    Store.getIdea(route.param).then(function (idea) {
      if (!App.isCurrent(token)) { return; }
      if (!idea) { App.replace('ideas'); return; }
      confirmIdea = idea;
      confirmText.textContent = 'Идея «' + idea.title + '» будет удалена без возможности восстановления.';
    }, function () {
      if (App.isCurrent(token)) { App.replace('ideas'); }
    });
  }

  confirmYes.addEventListener('click', function () {
    var idea = confirmIdea;
    if (!idea) { return; }
    confirmYes.disabled = true;
    Store.deleteIdea(idea.id).then(function () {
      App.draftClear('idea:' + idea.id);
      App.replace('ideas');
    }).catch(function (error) {
      confirmText.textContent = 'Не удалось удалить: ' + App.errorText(error);
    }).then(function () {
      confirmYes.disabled = false;
    });
  });


  // --- Регистрация экранов ---

  App.register('ideas', { render: renderIdeas });

  App.register('ideaform', {
    params: 1,
    render: renderForm,
    parent: function () { return 'ideas'; },
    onCancel: function () { App.draftClear(currentKey); }
  });

  App.register('ideadelete', {
    params: 1,
    render: renderConfirm,
    parent: function (route) { return App.link('ideaform', route.param); }
  });
})();

// КОНЕЦ ideas.js
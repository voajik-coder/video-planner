// Video Planner: экраны проектов (список, проект, форма, удаление)

// Общие помощники для прогресса (используются и в списке сцен)
var Progress = {
  percent: function (done, total) {
    return total ? Math.round(done * 100 / total) : 0;
  },
  text: function (done, total) {
    return total ? done + ' из ' + total + ' готовы · ' + Progress.percent(done, total) + '%' : 'Сцен пока нет';
  },
  bar: function (done, total) {
    var track = App.el('div', 'bar');
    var fill = App.el('div', 'bar-fill');
    fill.style.width = Progress.percent(done, total) + '%';
    track.appendChild(fill);
    return track;
  }
};

(function () {
  var EMPTY_TEXT = 'Пока нет проектов. Нажмите «+», чтобы создать первый.';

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

  var currentProjectId = null;
  var currentFormKey = null;
  var currentConfirmId = null;


  // --- Экран «Мои проекты» ---

  function renderProjects(route, token) {
    Promise.all([Store.listProjects(), Store.listAllScenes(), Store.listStatuses()])
      .then(function (results) {
        if (!App.isCurrent(token)) { return; }
        var projects = results[0];
        var doneIds = {};
        results[2].forEach(function (status) {
          if (status.isDone) { doneIds[status.id] = true; }
        });

        // Считаем сцены и готовые сцены для каждого проекта
        var stats = {};
        results[1].forEach(function (scene) {
          var s = stats[scene.projectId] || (stats[scene.projectId] = { total: 0, done: 0 });
          s.total++;
          if (doneIds[scene.statusId]) { s.done++; }
        });

        projects.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
        projectsList.textContent = '';

        projects.forEach(function (project) {
          var s = stats[project.id] || { total: 0, done: 0 };
          var card = App.el('button', 'card');
          card.type = 'button';
          card.appendChild(App.el('span', 'card-title', project.name));
          if (project.description) {
            card.appendChild(App.el('span', 'card-text', project.description));
          }
          card.appendChild(Progress.bar(s.done, s.total));
          card.appendChild(App.el('span', 'card-meta', Progress.text(s.done, s.total)));
          card.addEventListener('click', function () {
            App.go(App.link('project', project.id));
          });
          projectsList.appendChild(card);
        });

        projectsEmpty.textContent = EMPTY_TEXT;
        projectsEmpty.hidden = projects.length > 0;
      })
      .catch(function (error) {
        if (!App.isCurrent(token)) { return; }
        projectsEmpty.textContent = 'Хранилище недоступно: ' + App.errorText(error);
        projectsEmpty.hidden = false;
      });
  }


  // --- Экран «Проект» ---

  function renderProject(route, token) {
    currentProjectId = null;
    Store.getProject(route.param).then(function (project) {
      if (!App.isCurrent(token)) { return; }
      if (!project) { App.replace('projects'); return; }
      currentProjectId = project.id;
      projectTitle.textContent = project.name;
      projectDescription.textContent = project.description || 'Описание не указано.';
      // Список сцен рисует отдельный файл scenes.js
      if (window.Scenes) { Scenes.render(project, token); }
    }, function () {
      if (App.isCurrent(token)) { App.replace('projects'); }
    });
  }

  editButton.addEventListener('click', function () {
    if (currentProjectId) {
      App.go(App.link('projectform', currentProjectId));
    }
  });


  // --- Форма проекта ---

  function showFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function saveDraft() {
    if (currentFormKey) {
      App.draftSet(currentFormKey, { name: nameInput.value, description: descInput.value });
    }
  }

  function renderForm(route, token) {
    var isNew = route.param === 'new';
    currentFormKey = isNew ? 'new' : route.param;
    formTitle.textContent = isNew ? 'Новый проект' : 'Изменить проект';
    deleteButton.hidden = isNew;
    formError.hidden = true;

    var load = isNew
      ? Promise.resolve({ name: '', description: '' })
      : Store.getProject(route.param);

    load.then(function (project) {
      if (!App.isCurrent(token)) { return; }
      if (!project) { App.replace('projects'); return; }
      var draft = App.draftGet(currentFormKey);
      nameInput.value = draft ? draft.name : project.name;
      descInput.value = draft ? draft.description : (project.description || '');
    }, function (error) {
      if (App.isCurrent(token)) { showFormError('Не удалось загрузить: ' + App.errorText(error)); }
    });
  }

  nameInput.addEventListener('input', saveDraft);
  descInput.addEventListener('input', saveDraft);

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
        App.draftClear(key);
        // Заменяем форму на экран проекта, чтобы «Назад» не возвращал в пустую форму
        App.replace(App.link('project', project.id));
      });
    } else {
      saving = Store.getProject(key).then(function (project) {
        if (!project) { throw new Error('проект не найден'); }
        project.name = name;
        project.description = description;
        return Store.saveProject(project);
      }).then(function () {
        App.draftClear(key);
        App.goBack();
      });
    }

    saving.catch(function (error) {
      showFormError('Не удалось сохранить: ' + App.errorText(error));
    }).then(function () {
      saveButton.disabled = false;
    });
  });

  deleteButton.addEventListener('click', function () {
    if (currentFormKey && currentFormKey !== 'new') {
      App.go(App.link('confirm', currentFormKey));
    }
  });


  // --- Подтверждение удаления проекта ---

  function renderConfirm(route, token) {
    currentConfirmId = null;
    confirmText.textContent = '';
    Store.getProject(route.param).then(function (project) {
      if (!App.isCurrent(token)) { return; }
      if (!project) { App.replace('projects'); return; }
      currentConfirmId = project.id;
      confirmText.textContent =
        'Проект «' + project.name + '» и все его сцены будут удалены без возможности восстановления.';
    }, function () {
      if (App.isCurrent(token)) { App.replace('projects'); }
    });
  }

  confirmYes.addEventListener('click', function () {
    var id = currentConfirmId;
    if (!id) { return; }
    confirmYes.disabled = true;
    Store.deleteProject(id).then(function () {
      App.draftClear(id);
      App.replace('projects');
    }).catch(function (error) {
      confirmText.textContent = 'Не удалось удалить: ' + App.errorText(error);
    }).then(function () {
      confirmYes.disabled = false;
    });
  });


  // --- Регистрация экранов ---

  App.register('projects', { render: renderProjects });

  App.register('project', {
    params: 1,
    render: renderProject,
    parent: function () { return 'projects'; }
  });

  App.register('projectform', {
    params: 1,
    render: renderForm,
    parent: function (route) {
      return route.param === 'new' ? 'projects' : App.link('project', route.param);
    },
    onCancel: function () { App.draftClear(currentFormKey); }
  });

  App.register('confirm', {
    params: 1,
    render: renderConfirm,
    parent: function (route) { return App.link('projectform', route.param); }
  });
})();

// КОНЕЦ projects.js
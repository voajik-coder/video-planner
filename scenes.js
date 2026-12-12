// Video Planner: список сцен на экране проекта (прогресс, статусы, порядок)

var Scenes = (function () {
  var EMPTY_TEXT = 'Сцен пока нет. Нажмите «+», чтобы добавить первую.';

  var progressText = document.getElementById('project-progress-text');
  var progressBar = document.getElementById('project-progress');
  var list = document.getElementById('scenes-list');
  var empty = document.getElementById('scenes-empty');
  var addButton = document.getElementById('add-scene');
  var sheet = document.getElementById('status-sheet');
  var sheetTitle = document.getElementById('status-sheet-title');
  var sheetOptions = document.getElementById('status-options');

  var currentProject = null;
  var scenes = [];
  var statuses = [];
  var statusById = {};
  var sheetOpen = false;


  // --- Загрузка и показ ---

  function showMessage(text) {
    empty.textContent = text;
    empty.hidden = false;
  }

  function load(project, token) {
    currentProject = project;
    Promise.all([Store.listScenes(project.id), Store.listStatuses()]).then(function (results) {
      if (token !== null && !App.isCurrent(token)) { return; }
      scenes = results[0];
      statuses = results[1];
      statusById = {};
      statuses.forEach(function (status) { statusById[status.id] = status; });
      draw();
    }, function (error) {
      showMessage('Не удалось загрузить сцены: ' + App.errorText(error));
    });
  }

  function reload() {
    if (currentProject) { load(currentProject, null); }
  }

  function draw() {
    var done = scenes.filter(function (scene) {
      var status = statusById[scene.statusId];
      return status && status.isDone;
    }).length;

    progressText.textContent = Progress.text(done, scenes.length);
    progressBar.textContent = '';
    progressBar.appendChild(Progress.bar(done, scenes.length));

    list.textContent = '';
    scenes.forEach(function (scene, index) {
      list.appendChild(makeCard(scene, index));
    });

    empty.textContent = EMPTY_TEXT;
    empty.hidden = scenes.length > 0;
  }


  // --- Карточка сцены ---

  function makeCard(scene, index) {
    var card = App.el('div', 'scene-card');

    var head = App.el('div', 'scene-head');
    head.appendChild(App.el('span', 'scene-title', (index + 1) + '. ' + scene.title));
    if (scene.durationSec) {
      head.appendChild(App.el('span', 'scene-duration', '~' + scene.durationSec + ' сек'));
    }
    card.appendChild(head);

    var actions = App.el('div', 'scene-actions');
    actions.appendChild(makeChip(scene));

    var moves = App.el('div', 'scene-moves');
    moves.appendChild(makeMove('↑', 'Вверх', index === 0, function () { move(index, -1); }));
    moves.appendChild(makeMove('↓', 'Вниз', index === scenes.length - 1, function () { move(index, 1); }));
    actions.appendChild(moves);
    card.appendChild(actions);

    // Нажатие на саму карточку (не на кнопки) открывает форму сцены
    card.addEventListener('click', function (event) {
      if (event.target.closest('button')) { return; }
      App.go(App.link('sceneform', currentProject.id, scene.id));
    });
    return card;
  }

  function makeChip(scene) {
    var status = statusById[scene.statusId] || { label: 'Статус', color: '#9AA3B2' };
    var chip = App.el('button', 'status-chip');
    chip.type = 'button';
    chip.style.color = status.color;
    chip.style.borderColor = status.color;

    var dot = App.el('span', 'dot');
    dot.style.background = status.color;
    chip.appendChild(dot);
    chip.appendChild(App.el('span', '', status.label));
    chip.appendChild(App.el('span', 'chevron', '▾'));

    chip.addEventListener('click', function () { openSheet(scene); });
    return chip;
  }

  function makeMove(symbol, label, disabled, onClick) {
    var button = App.el('button', 'move-btn', symbol);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.disabled = disabled;
    button.addEventListener('click', onClick);
    return button;
  }


  // --- Порядок сцен ---

  function move(index, delta) {
    var target = index + delta;
    if (target < 0 || target >= scenes.length) { return; }

    var moved = scenes.splice(index, 1)[0];
    scenes.splice(target, 0, moved);
    scenes.forEach(function (scene, i) { scene.order = i + 1; });
    draw();

    Store.saveScenes(scenes).catch(function (error) {
      showMessage('Не удалось изменить порядок: ' + App.errorText(error));
      reload();
    });
  }


  // --- Меню выбора статуса ---
  // Меню занимает один шаг истории браузера, поэтому «Назад» закрывает только его.

  function openSheet(scene) {
    sheetTitle.textContent = 'Статус сцены «' + scene.title + '»';
    sheetOptions.textContent = '';

    statuses.forEach(function (status) {
      var row = App.el('button', 'sheet-option');
      row.type = 'button';

      var dot = App.el('span', 'dot');
      dot.style.background = status.color;
      row.appendChild(dot);
      row.appendChild(App.el('span', 'sheet-label', status.label));

      if (status.id === scene.statusId) {
        row.classList.add('current');
        row.appendChild(App.el('span', 'sheet-check', '✓'));
      }
      row.addEventListener('click', function () { chooseStatus(scene, status.id); });
      sheetOptions.appendChild(row);
    });

    history.pushState({ sheet: true }, '', location.href);
    sheetOpen = true;
    sheet.hidden = false;
  }

  function closeSheet() {
    if (sheetOpen) { history.back(); }
  }

  function chooseStatus(scene, statusId) {
    if (scene.statusId === statusId) {
      closeSheet();
      return;
    }
    scene.statusId = statusId;
    Store.saveScene(scene).then(function () {
      closeSheet();
      reload();
    }, function (error) {
      closeSheet();
      showMessage('Не удалось сменить статус: ' + App.errorText(error));
    });
  }

  // «Назад» в Chrome или Android закрывает меню
  window.addEventListener('popstate', function () {
    if (sheetOpen) {
      sheetOpen = false;
      sheet.hidden = true;
    }
  });

  // Нажатие на затемнённую область закрывает меню
  sheet.addEventListener('click', function (event) {
    if (event.target === sheet) { closeSheet(); }
  });


  // --- Кнопка «+» (новая сцена) ---

  addButton.addEventListener('click', function () {
    if (currentProject) {
      App.go(App.link('sceneform', currentProject.id, 'new'));
    }
  });

  return {
    render: function (project, token) { load(project, token); }
  };
})();

// КОНЕЦ scenes.js
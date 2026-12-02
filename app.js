// Video Planner: логика приложения (этап 1: переходы между экранами)

(function () {
  // Для каждого экрана: на какой экран возвращает кнопка «Назад»
  var PARENT = { project: 'projects', scene: 'project' };

  var screens = document.querySelectorAll('[data-screen]');
  var movedInsideApp = false;

  // Какой экран указан в адресе (после значка #)
  function currentName() {
    var name = location.hash.replace('#', '');
    var exists = document.querySelector('[data-screen="' + name + '"]');
    return exists ? name : 'projects';
  }

  // Показать нужный экран, остальные спрятать
  function show() {
    var name = currentName();
    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].getAttribute('data-screen') !== name;
    }
    window.scrollTo(0, 0);
  }

  // Нажатия на кнопки
  document.addEventListener('click', function (event) {
    var goButton = event.target.closest('[data-go]');
    if (goButton) {
      movedInsideApp = true;
      location.hash = goButton.getAttribute('data-go');
      return;
    }

    var backButton = event.target.closest('[data-back]');
    if (backButton) {
      if (movedInsideApp) {
        history.back();
      } else {
        // Страницу обновили или открыли сразу на глубоком экране
        location.replace('#' + (PARENT[currentName()] || 'projects'));
      }
    }
  });

  // Кнопка «Назад» в Chrome и в Android меняет адрес: просто показываем нужный экран
  window.addEventListener('hashchange', show);

  // Первый запуск
  if (!location.hash) {
    history.replaceState(null, '', '#projects');
  }
  show();
})();
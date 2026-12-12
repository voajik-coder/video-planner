// Video Planner: ядро приложения (экраны, переходы, «Назад», черновики)

var App = (function () {
  var screens = {};
  var movedInsideApp = false;
  var renderToken = 0;

  // Зарегистрировать экран. Параметры:
  //   params   сколько значений нужно в адресе (например, id проекта)
  //   render   функция показа данных экрана
  //   parent   куда вести «Назад», если историю использовать нельзя
  //   onCancel что сделать при нажатии «Отмена»
  function register(name, config) {
    screens[name] = config;
  }

  function errorText(error) {
    return error && error.message ? error.message : 'неизвестная ошибка';
  }

  // Создать элемент страницы: el('div', 'card', 'Текст')
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text !== undefined) { node.textContent = text; }
    return node;
  }

  // Собрать адрес экрана: link('project', id) даёт 'project/id_abc'
  function link() {
    var parts = Array.prototype.slice.call(arguments);
    return parts.map(function (part, i) {
      return i === 0 ? part : encodeURIComponent(part);
    }).join('/');
  }

  // Какой экран указан в адресе (после значка #), например #project/id_abc
  function parseRoute() {
    var parts = location.hash.replace('#', '').split('/');
    var name = parts[0];
    var config = screens[name];
    var params = [];
    for (var i = 1; i < parts.length; i++) {
      try {
        params.push(decodeURIComponent(parts[i]));
      } catch (e) {
        params.push('');
      }
    }
    var need = config && config.params ? config.params : 0;
    var missing = params.slice(0, need).length < need || params.slice(0, need).some(function (p) { return !p; });
    if (!config || missing) {
      return { name: 'projects', param: '', param2: '' };
    }
    return { name: name, param: params[0] || '', param2: params[1] || '' };
  }

  function go(hash) {
    movedInsideApp = true;
    location.hash = hash;
  }

  function replace(hash) {
    location.replace('#' + hash);
  }

  function goBack() {
    if (movedInsideApp) {
      history.back();
    } else {
      // Страницу обновили или открыли сразу на глубоком экране
      var route = parseRoute();
      var config = screens[route.name];
      replace(config && config.parent ? config.parent(route) : 'projects');
    }
  }

  // Токен нужен, чтобы устаревшие ответы базы не перерисовывали чужой экран
  function isCurrent(token) {
    return token === renderToken;
  }

  // --- Черновики форм (хранятся, пока не нажмёте «Сохранить» или «Отмена») ---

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

  // --- Показ нужного экрана ---

  function show() {
    var route = parseRoute();
    var token = ++renderToken;
    var nodes = document.querySelectorAll('[data-screen]');

    for (var i = 0; i < nodes.length; i++) {
      nodes[i].hidden = nodes[i].getAttribute('data-screen') !== route.name;
    }
    window.scrollTo(0, 0);

    var config = screens[route.name];
    if (config && config.render) {
      config.render(route, token);
    }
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
      var route = parseRoute();
      var config = screens[route.name];
      // Кнопка «Отмена» может убрать черновик
      if (backButton.classList.contains('btn-secondary') && config && config.onCancel) {
        config.onCancel(route);
      }
      goBack();
    }
  });

  // Запуск: вызывается один раз, когда все экраны зарегистрированы
  function start() {
    // Кнопка «Назад» в Chrome и в Android меняет адрес: просто показываем нужный экран
    window.addEventListener('hashchange', show);
    if (!location.hash) {
      history.replaceState(null, '', '#projects');
    }
    show();
  }

  return {
    register: register,
    errorText: errorText,
    el: el,
    link: link,
    parseRoute: parseRoute,
    go: go,
    replace: replace,
    goBack: goBack,
    isCurrent: isCurrent,
    draftGet: draftGet,
    draftSet: draftSet,
    draftClear: draftClear,
    start: start
  };
})();

// КОНЕЦ core.js
// Video Planner: описания задач для центра интеграций
// Задача не знает, кто её выполнит (вы вручную или сервис): она только собирает запрос,
// проверяет ответ и применяет результат после вашего утверждения.

(function () {

  // --- Задача: разбить сценарий на сцены ---

  function stripCodeFence(text) {
    var t = text.trim();
    var fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return fence ? fence[1].trim() : t;
  }

  function cut(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }

  Hub.registerTask({
    id: 'splitScenes',
    title: 'Разбить сценарий на сцены',
    hint: 'Вставьте текст сценария. ИИ предложит список сцен, а вы утвердите его перед добавлением в проект.',
    inputs: [
      { id: 'script', label: 'Текст сценария', required: true }
    ],

    buildPrompt: function (input) {
      return [
        'Ты помощник видеопродюсера. Разбей сценарий видео на сцены.',
        '',
        'Верни ТОЛЬКО JSON, без пояснений и без форматирования, в таком виде:',
        '{"scenes":[{"title":"короткое название","description":"что показываем и что говорит диктор","setting":"место действия или окружение","durationSec":12}]}',
        '',
        'Правила:',
        '- от 3 до 30 сцен, в порядке сценария;',
        '- title: до 60 символов;',
        '- description: что зритель видит и слышит в этой сцене;',
        '- setting: место действия или окружение (для ИИ-видео оно может быть вымышленным);',
        '- durationSec: целое число секунд или null, если оценить нельзя;',
        '- не придумывай факты, которых нет в сценарии;',
        '- язык: русский.',
        '',
        'Проект: ' + (input.projectName || 'без названия'),
        '',
        'Сценарий:',
        '<<<',
        input.script,
        '>>>'
      ].join('\n');
    },

    // Проверка ответа: возвращает { data } или { error }
    parse: function (text) {
      var body = stripCodeFence(text || '');
      var start = body.indexOf('{');
      var end = body.lastIndexOf('}');
      if (start === -1 || end === -1 || end < start) {
        return { error: 'В ответе не найден JSON. Попросите ИИ вернуть только JSON и вставьте ответ ещё раз.' };
      }

      var parsed;
      try {
        parsed = JSON.parse(body.slice(start, end + 1));
      } catch (e) {
        return { error: 'Ответ не удалось прочитать как JSON. Скопируйте его целиком, от первой { до последней }.' };
      }

      if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        return { error: 'В ответе нет списка сцен («scenes»).' };
      }
      if (parsed.scenes.length > 100) {
        return { error: 'Слишком много сцен (больше 100). Разбейте сценарий на части.' };
      }

      var scenes = [];
      for (var i = 0; i < parsed.scenes.length; i++) {
        var s = parsed.scenes[i];
        var title = s ? cut(s.title, 100) : '';
        if (!title) {
          return { error: 'У сцены №' + (i + 1) + ' нет названия.' };
        }
        var duration = s ? Number(s.durationSec) : NaN;
        scenes.push({
          title: title,
          description: cut(s.description, 2000),
          setting: cut(s.setting, 200),
          durationSec: (s.durationSec !== null && s.durationSec !== '' && Number.isInteger(duration) && duration >= 0)
            ? duration : null
        });
      }
      return { data: { scenes: scenes } };
    },

    // Что показать на утверждение: список строк
    preview: function (data) {
      return data.scenes.map(function (scene, i) {
        var time = scene.durationSec !== null ? ' · ~' + scene.durationSec + ' сек' : '';
        return (i + 1) + '. ' + scene.title + time;
      });
    },

    // Применить после вашего «Да»: добавить сцены в конец проекта
    apply: function (input, data) {
      return Promise.all([Store.listScenes(input.projectId), Store.listStatuses()]).then(function (r) {
        var existing = r[0];
        var statuses = r[1];
        var startOrder = existing.length ? existing[existing.length - 1].order : 0;
        var statusId = statuses.length ? statuses[0].id : 'idea';
        var now = new Date().toISOString();

        var created = data.scenes.map(function (scene, i) {
          return {
            id: Store.newId(),
            projectId: input.projectId,
            order: startOrder + i + 1,
            title: scene.title,
            description: scene.description,
            setting: scene.setting,
            notes: '',
            durationSec: scene.durationSec,
            statusId: statusId,
            createdAt: now,
            updatedAt: now
          };
        });
        return Store.saveScenes(created).then(function () { return created.length; });
      });
    }
  });

})();

// КОНЕЦ tasks.js
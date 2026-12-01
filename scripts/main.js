const defaults = {};

function applyWeatherSettings() {
    // 1. Синхронизация со стандартной настройкой игры ("displayweather")
    let showWeather = Core.settings.getBool("wo-enabled", true);
    Core.settings.put("displayweather", showWeather);

    // 2. Расчёт расстояния между частицами (spacing) под разрешение экрана (ПК и телефоны)
    let maxParticles = Core.settings.getInt("wo-max-particles", 150);
    let screenArea = Math.max(1, Core.graphics.getWidth() * Core.graphics.getHeight());
    
    // В Mindustry частицы рисуются сеткой: Кол-во ≈ Площадь_Экрана / (spacing * spacing)
    let targetSpacing = maxParticles <= 0 
        ? 999999 
        : Math.sqrt(screenArea / maxParticles);

    Vars.content.weathers().each(w => {
        let def = defaults[w.name];
        if (!def) return;

        // Проверяем, что у погоды есть частицы (класс ParticleWeather из кода игры)
        if (w instanceof ParticleWeather && def.spacing !== undefined) {
            if (maxParticles <= 0) {
                w.spacing = 999999; // Полное отключение частиц
            } else if (maxParticles >= 1000) {
                w.spacing = def.spacing; // Стандарт игры без ограничений
            } else {
                w.spacing = Math.max(def.spacing, targetSpacing);
            }
        }
    });
}

Events.on(ClientLoadEvent, () => {
    // Запоминаем стандартные значения всей погоды при запуске
    Vars.content.weathers().each(w => {
        if (w instanceof ParticleWeather) {
            defaults[w.name] = {
                spacing: w.spacing
            };
        }
    });

    // Подхватываем текущее состояние стандартной настройки погоды
    let vanillaWeather = Core.settings.getBool("displayweather", true);
    Core.settings.put("wo-enabled", vanillaWeather);

    applyWeatherSettings();

    // Автоопределение языка (русский / английский)
    let isRu = Core.settings.getString("locale", "en").startsWith("ru");
    let categoryName = Core.bundle.get("wo.category", isRu ? "Оптимизация погоды" : "Weather optimization");

    // Добавляем новую вкладку в Настройки (работает и на ПК, и на телефонах)
    Vars.ui.settings.addCategory(categoryName, Icon.waves, table => {
        
        // Переключатель: Включить / Отключить погоду
        table.checkPref("wo-enabled", true, val => {
            applyWeatherSettings();
        });

        // Ползунок: Сколько частиц на экране будет одновременно
        table.sliderPref("wo-max-particles", 150, 0, 1000, 25, val => {
            applyWeatherSettings();
            if (val === 0) return isRu ? "Выкл (0)" : "Off (0)";
            if (val === 1000) return isRu ? "Макс (Стандарт)" : "Max (Default)";
            return val.toString();
        });
    });

    // Если игрок изменил погоду в обычных настройках графики, синхронизируем наш переключатель при закрытии меню
    Vars.ui.settings.hidden(() => {
        let currentVanilla = Core.settings.getBool("displayweather", true);
        if (Core.settings.getBool("wo-enabled", true) !== currentVanilla) {
            Core.settings.put("wo-enabled", currentVanilla);
        }

        });
});

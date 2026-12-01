const defaults = {};

function applyWeatherSettings() {
    try {
        let showWeather = Core.settings.getBool("wo-enabled", true);
        let maxParticles = Core.settings.getInt("wo-max-particles", 150);

        // Синхронизируем со стандартной настройкой игры ("displayweather")
        Core.settings.put("displayweather", showWeather);

        // Считаем расстояние между частицами (spacing) под выбранный лимит
        let baseArea = 921600; 
        let targetSpacing = maxParticles <= 0 
            ? 999999 
            : Math.sqrt(baseArea / maxParticles);

        Vars.content.weathers().each(w => {
            let def = defaults[w.name];
            if (!def) return;

            if (w instanceof ParticleWeather && def.spacing !== undefined) {
                if (!showWeather || maxParticles <= 0) {
                    w.spacing = 999999;
                } else if (maxParticles >= 1000) {
                    w.spacing = def.spacing;
                } else {
                    w.spacing = Math.max(def.spacing * 0.5, targetSpacing);
                }
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer error: " + e);
    }
}

Events.on(ClientLoadEvent, () => {
    try {
        // Сохраняем заводские значения всей погоды и убираем лишний отступ за камерой (padding)
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather) {
                defaults[w.name] = {
                    spacing: w.spacing
                };
                if (w.padding !== undefined) {
                    w.padding = 0;
                }
            }
        });

        let vanillaWeather = Core.settings.getBool("displayweather", true);
        Core.settings.put("wo-enabled", vanillaWeather);

        applyWeatherSettings();

        // Определяем язык (Русский / Английский)
        let isRu = Core.settings.getString("locale", "en").startsWith("ru");
        let categoryName = isRu ? "Оптимизация погоды" : "Weather optimization";

        // Добавляем вкладку в Настройки
        Vars.ui.settings.addCategory(categoryName, Icon.waves, table => {
            table.checkPref("wo-enabled", true, val => {
                Core.settings.put("wo-enabled", val);
                applyWeatherSettings();
            });

            table.sliderPref("wo-max-particles", 150, 0, 1000, 25, val => {
                Core.settings.put("wo-max-particles", val);
                applyWeatherSettings();
                if (val === 0) return isRu ? "Выкл (0)" : "Off (0)";
                if (val === 1000) return isRu ? "Макс (Стандарт)" : "Max (Default)";
                return val.toString();
            });
        });
    } catch (e) {
        Log.err("WeatherOptimizer init error: " + e);
    }
});

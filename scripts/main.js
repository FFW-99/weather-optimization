const defaults = {};

// Функция применения настроек ко всем типам погоды и активным бурям на карте
function applyWeatherSettings() {
    let showWeather = Core.settings.getBool("wo-enabled", true);
    let maxParticles = Core.settings.getInt("wo-max-particles", 150);

    // 1. Синхронизируем со стандартной настройкой игры ("displayweather")
    Core.settings.put("displayweather", showWeather);

    // 2. Считаем расстояние (spacing) исходя из реальной области камеры
    // Берем базовую площадь экрана (например 1280x720 = 921600) и делим на лимит частиц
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
                w.spacing = def.spacing; // Стандарт игры
            } else {
                // Принудительно ставим новое расстояние (без блокировки через Math.max)
                w.spacing = Math.max(def.spacing * 0.5, targetSpacing);
            }
        }
    });
}

Events.on(ClientLoadEvent, () => {
    // 1. Сохраняем заводские значения всей погоды
    Vars.content.weathers().each(w => {
        if (w instanceof ParticleWeather) {
            defaults[w.name] = {
                spacing: w.spacing,
                padding: w.padding !== undefined ? w.padding : 16
            };
            
            // 2. Оптимизация области экрана: убираем лишний отступ (padding) за пределами камеры,
            // чтобы частицы создавались строго внутри видимого экрана
            if (w.padding !== undefined) {
                w.padding = 0;
            }
        }
    });

    // Подхватываем текущее состояние галочки из стандартных настроек
    let vanillaWeather = Core.settings.getBool("displayweather", true);
    Core.settings.put("wo-enabled", vanillaWeather);

    applyWeatherSettings();

    // 3. Определяем язык (Русский / Английский)
    let isRu = Core.settings.getString("locale", "en").startsWith("ru");
    let categoryName = isRu ? "Оптимизация погоды" : "Weather optimization";

    // 4. Добавляем вкладку в Настройки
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
});

// 5. Обновляем состояние каждый кадр, если погода активна, чтобы обрезать лишнее за камерой
Events.run(Trigger.draw, () => {
    if (!Vars.state.isGame()) return;
    
    let showWeather = Core.settings.getBool("wo-enabled", true);
    if (!showWeather) return;

    // Если активна погода, убеждаемся, что настройки применены к текущему состоянию
    Groups.weather.each(state => {
        if (state.weather instanceof ParticleWeather) {
            state.weather.padding = 0;
        }
    });
});

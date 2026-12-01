Events.on(ClientLoadEvent, () => {
    try {
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather) {
                // 1. Отключаем спавн частиц за пределами видимого экрана
                if (w.padding !== undefined) {
                    w.padding = 0;
                }

                // 2. Отключаем тяжёлый генератор шумового тумана (главная причина лагов на Android)
                if (w.useNoise !== undefined) {
                    w.useNoise = false;
                }

                // 3. Слегка прореживаем сетку частиц (в 2 раза), чтобы разгрузить видеочип,
                // но дождь, снег и песок всё ещё отлично видны
                if (w.spacing !== undefined) {
                    w.spacing *= 2.0;
                }
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer error: " + e);
    }
});

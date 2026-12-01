Events.on(ClientLoadEvent, () => {
    try {
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather) {
                // 1. Рисуем частицы строго в пределах видимого экрана (убираем лишний отступ за камерой)
                if (w.padding !== undefined) {
                    w.padding = 0;
                }

                // 2. Снижаем количество капель/снежинок/песчинок (увеличиваем шаг сетки в 3.5 раза)
                if (w.spacing !== undefined) {
                    w.spacing *= 3.5;
                }

                // 3. Режем плотность густого тумана и пыли на 85% (главный источник лагов на телефоне)
                if (w.density !== undefined) {
                    w.density *= 0.15;
                }

                // 4. Делаем слои бурь более прозрачными, чтобы разгрузить видеочип смартфона
                if (w.opacityMultiplier !== undefined) {
                    w.opacityMultiplier *= 0.25;
                }
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer error: " + e);
    }
});

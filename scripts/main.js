Events.on(ClientLoadEvent, () => {
    try {
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather && w.padding !== undefined) {
                // Убираем лишний отступ за краями камеры, но не меняем плотность и визуал самой погоды
                w.padding = 0;
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer error: " + e);
    }
});

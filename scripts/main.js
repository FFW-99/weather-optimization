Events.on(ClientLoadEvent, function() {
    var targetSpacing = 80; // Оптимальный шаг частиц (меньше нагрузка на экран)

    Vars.content.weathers().each(function(w) {
        if (w instanceof ParticleWeather) {
            w.padding = 0;
            w.useNoise = false;
            if (w.spacing < targetSpacing) {
                w.spacing = targetSpacing;
            }
        }
    });

    Log.info("[WeatherOptimizer] Loaded successfully on 160.8!");
});

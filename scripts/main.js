Events.on(ClientLoadEvent, function() {
    var targetSpacing = 80;

    Vars.content.weathers().each(function(w) {
        if (w instanceof ParticleWeather) {
            w.padding = 0;
            w.useNoise = false;
            if (w.spacing < targetSpacing) {
                w.spacing = targetSpacing;
            }
        }
    });

    Log.info("[WeatherOptimizer] Loaded successfully!");
});

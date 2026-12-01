Events.on(ClientLoadEvent, new Cons({
    get: function() {
        try {
            var baseArea = 921600;
            var targetSpacing = Math.sqrt(baseArea / 150);

            Vars.content.weathers().each(new Cons({
                get: function(w) {
                    if (w instanceof ParticleWeather) {
                        if (w.padding !== undefined) {
                            w.padding = 0;
                        }
                        if (w.spacing !== undefined) {
                            w.spacing = Math.max(w.spacing * 0.5, targetSpacing);
                        }
                    }
                }
            }));
        } catch (e) {
            Log.err("WeatherOptimizer error: " + e);
        }
    }
}));

var weatherData = [];

Events.on(ClientLoadEvent, function() {
    Vars.content.weathers().each(function(w) {
        if (w.region !== undefined) {
            weatherData.push({
                weather: w,
                tex: w.region,
                color: w.color ? w.color.cpy() : Color.white.cpy(),
                size: w.sizeMax !== undefined ? w.sizeMax : 12,
                xspeed: w.xspeed !== undefined ? w.xspeed : 0.25,
                yspeed: w.yspeed !== undefined ? w.yspeed : -2.0,
                alpha: w.maxAlpha !== undefined ? w.maxAlpha : 1.0,
                angle: Mathf.angle(w.xspeed || 0.25, w.yspeed || -2.0) - 90
            });

            // Реально отключаем родную отрисовку (поля из wiki ParticleWeather)
            w.drawParticles = false;
            w.drawNoise = false;
        }
    });
});

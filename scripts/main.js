var weatherData = [];

Events.on(ClientLoadEvent, function() {
    Vars.content.weathers().each(function(w) {
        if (w.spacing !== undefined && w.region !== undefined) {
            var xspd = w.xspeed !== undefined ? w.xspeed : 1.5;
            var yspd = w.yspeed !== undefined ? w.yspeed : -4.5;

            weatherData.push({
                weather: w,
                tex: w.region,
                color: w.color ? w.color.cpy() : Color.white.cpy(),
                size: w.sizeMax !== undefined ? w.sizeMax : 14,
                xspeed: xspd,
                yspeed: yspd,
                alpha: w.maxAlpha !== undefined ? w.maxAlpha : 0.7,
                angle: Mathf.angle(xspd, yspd) - 90
            });

            // Глушим тяжёлый родной рендер игры
            w.spacing = 999999;
            w.padding = 0;
            if (w.useNoise !== undefined) {
                w.useNoise = false;
            }
        }
    });
});

// Рисуем 50 ванильных частиц нормального размера строго в границах экрана
Events.run(Trigger.draw, function() {
    if (!Vars.state.isGame() || !Core.settings.getBool("displayweather", true)) return;

    var cam = Core.camera;
    var left = cam.position.x - cam.width / 2;
    var bottom = cam.position.y - cam.height / 2;
    var wWidth = cam.width;
    var wHeight = cam.height;
    var time = Time.time;

    Draw.z(Layer.weather);

    for (var i = 0; i < weatherData.length; i++) {
        var item = weatherData[i];
        if (!item.weather.isActive()) continue;

        item.color.a = item.alpha;
        Draw.color(item.color);

        // 50 оригинальных частиц нормального ванильного размера
        var count = 50;
        for (var j = 0; j < count; j++) {
            var seedX = (j * 271.3) % 1500;
            var seedY = (j * 491.7) % 1500;

            var x = left + (((seedX + time * item.xspeed) % wWidth + wWidth) % wWidth);
            var y = bottom + (((seedY + time * item.yspeed) % wHeight + wHeight) % wHeight);

            Draw.rect(item.tex, x, y, item.size, item.size, item.angle);
        }
    }

    Draw.reset();
});

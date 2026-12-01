const activeWeathers = [];

Events.on(ClientLoadEvent, () => {
    try {
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather) {
                // Запоминаем оригинальные текстуру и параметры ДО отключения
                activeWeathers.push({
                    weather: w,
                    tex: w.region,
                    color: w.color ? w.color.cpy() : Color.white.cpy(),
                    sizeMin: w.sizeMin || 8,
                    sizeMax: w.sizeMax || 16,
                    xspeed: w.xspeed || 1.5,
                    yspeed: w.yspeed || -4.5,
                    maxAlpha: w.maxAlpha || 0.6,
                    angle: Mathf.angle(w.xspeed || 1.5, w.yspeed || -4.5) - 90
                });

                // Полностью глушим тяжёлый родной рендер игры (теперь он не тратит ни 1% CPU/GPU)
                w.spacing = 9999999;
                w.useNoise = false;
                w.density = 0;
                w.opacityMultiplier = 0;
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer init error: " + e);
    }
});

// Рисуем 65 оригинальных спрайтов строго поверх экрана (HUD), независимо от зума карты
Events.run(Trigger.uiDrawEnd, () => {
    if (!Vars.state.isGame() || !Core.settings.getBool("displayweather", true)) return;

    let rulesWeather = Vars.state.rules.weather;
    if (!rulesWeather || rulesWeather.isEmpty()) return;

    let scrW = Core.graphics.getWidth();
    let scrH = Core.graphics.getHeight();
    let time = Time.time;

    for (let j = 0; j < activeWeathers.length; j++) {
        let item = activeWeathers[j];
        if (!item.tex) continue;

        // Проверяем, активна ли сейчас эта погода на карте
        let isActive = false;
        let opacity = 1;
        
        // Проверяем через список активных погодных состояний
        if (item.weather.isActive()) {
            isActive = true;
        }

        if (!isActive) continue;

        item.color.a = item.maxAlpha * opacity;
        Draw.color(item.color);

        let count = 65; // Ровно 65 оригинальных частиц на экране
        for (let i = 0; i < count; i++) {
            let seedX = (i * 317.1) % 2500;
            let seedY = (i * 571.3) % 2500;
            let scale = item.sizeMin + ((i * 13) % Math.max(1, item.sizeMax - item.sizeMin));

            let x = ((seedX + time * item.xspeed * 2.5) % scrW + scrW) % scrW;
            let y = ((seedY + time * item.yspeed * 2.5) % scrH + scrH) % scrH;

            Draw.rect(item.tex, x, y, scale, scale, item.angle);
        }
    }

    Draw.reset();
});

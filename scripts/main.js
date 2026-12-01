Events.on(ClientLoadEvent, () => {
    try {
        Vars.content.weathers().each(w => {
            if (w instanceof ParticleWeather) {
                // Берём оригинальную текстуру (каплю, снежинку, песок) и цвет из самой игры
                let tex = w.region;
                let pColor = w.color ? w.color.cpy() : Color.white.cpy();
                let sizeMin = w.sizeMin !== undefined ? w.sizeMin : 8;
                let sizeMax = w.sizeMax !== undefined ? w.sizeMax : 16;
                let speedX = w.xspeed !== undefined ? w.xspeed : 1.5;
                let speedY = w.yspeed !== undefined ? w.yspeed : -4.5;
                
                // Вычисляем угол наклона капли по направлению ветра
                let angle = Mathf.angle(speedX, speedY) - 90;

                // Отключаем тяжёлую отрисовку по всей карте
                w.drawOver = (state) => {
                    if (!Core.settings.getBool("displayweather", true) || !tex) return;

                    // Переключаемся на рисование строго в координатах экрана (не зависит от зума карты!)
                    Draw.proj(0, 0, Core.graphics.getWidth(), Core.graphics.getHeight());

                    let scrW = Core.graphics.getWidth();
                    let scrH = Core.graphics.getHeight();
                    let time = Time.time;

                    pColor.a = (w.maxAlpha !== undefined ? w.maxAlpha : 0.6) * state.opacity;
                    Draw.color(pColor);

                    // Фиксированное количество оригинальных спрайтов на экране (65 штук — идеально для 60 FPS)
                    let count = 65;

                    for (let i = 0; i < count; i++) {
                        let seedX = (i * 317.1) % 2000;
                        let seedY = (i * 571.3) % 2000;
                        let scale = sizeMin + ((i * 13) % (Math.max(1, sizeMax - sizeMin)));

                        // Движение в пикселях экрана
                        let x = ((seedX + time * speedX * 2.5) % scrW + scrW) % scrW;
                        let y = ((seedY + time * speedY * 2.5) % scrH + scrH) % scrH;

                        // Рисуем ту самую оригинальную картинку из игры
                        Draw.rect(tex, x, y, scale, scale, angle);
                    }

                    Draw.reset();
                    // Возвращаем камеру обратно к карте, чтобы не сломать интерфейс
                    Draw.proj(Core.camera);
                };
            }
        });
    } catch (e) {
        Log.err("WeatherOptimizer error: " + e);
    }
});

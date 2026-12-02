// ============================================================
//  Weather Optimization  v2.1
//  Заменяет тяжёлый родной рендер погоды лёгким.
//  Проверено по исходникам Mindustry: Weather.java, RainWeather.java,
//  ParticleWeather.java, Weathers.java, Renderer.java.
// ============================================================
var VERSION = "2.1";

// ---- Настройки ----
var QUALITY = 0.6;    // 1 = как в оригинале, меньше = быстрее
var MAX_COUNT = 160;  // максимум частиц на одну погоду (не больше TABLE)
var TABLE = 400;      // размер таблицы случайных чисел
var OFF = 1e9;        // "плотность", при которой родной рендер рисует 0 частиц

// ---- Таблица случайных чисел (создаётся один раз) ----
var sx = [], sy = [], k1 = [], k2 = [], sz = [], al = [];
for (var q = 0; q < TABLE; q++) {
    sx.push(Math.random() * 10000);
    sy.push(Math.random() * 10000);
    k1.push(0.5 + Math.random() * 0.5);
    k2.push(0.5 + Math.random() * 0.5);
    sz.push(Math.random());
    al.push(Math.random());
}

var items = [];
var failed = false;

function mod(v, m) {
    return ((v % m) + m) % m;
}

Events.on(ClientLoadEvent, function() {
    var list = Vars.content.getBy(ContentType.weather);

    list.each(function(w) {
        // Дождь: RainWeather (поля splashTimeScale, stroke). Это НЕ ParticleWeather.
        var rain = w.splashTimeScale !== undefined;
        // Снег, песчаная и споровая бури и т.п.: ParticleWeather с включёнными частицами.
        // Туман (drawParticles = false) не трогаем: он рисуется шумом, это дёшево.
        var particle = !rain && w.particleRegion !== undefined && w.drawParticles === true;

        if (!rain && !particle) return;

        var item = {
            weather: w,
            rain: rain,
            density: w.density,
            color: w.color,
            opm: w.opacityMultiplier,
            xs: w.xspeed,
            ys: w.yspeed,
            smin: w.sizeMin,
            smax: w.sizeMax
        };

        if (rain) {
            item.stroke = w.stroke;
            item.ang = [];
            for (var i = 0; i < TABLE; i++) {
                item.ang.push(Angles.angle(item.xs * k2[i], -item.ys * k1[i]));
            }
        } else {
            item.amin = w.minAlpha;
            item.amax = w.maxAlpha;
            item.wind = w.useWindVector;
            item.baseSpeed = w.baseSpeed;
        }

        items.push(item);

        // Отключаем родной рендер: при такой плотности в drawRain, drawSplashes
        // и drawParticles total = (int)(area / density * intensity) = 0.
        w.density = OFF;
    });

    Log.info("[weather-optimizer] v" + VERSION + " loaded, weathers replaced: " + items.length);
});

function drawAll(r) {
    var cam = Core.camera;
    var pad = 24;
    var W = cam.width + pad * 2;
    var H = cam.height + pad * 2;
    var left = cam.position.x - W / 2;
    var bottom = cam.position.y - H / 2;
    var area = W * H;
    var t = Time.time;
    var wa = r.weatherAlpha;

    Draw.z(Layer.weather);

    for (var k = 0; k < items.length; k++) {
        var item = items[k];
        var state = item.weather.instance();
        if (state == null) continue;

        var inten = state.intensity;
        var op = state.opacity;
        if (op <= 0.01) continue;

        // Считаем по видимой области камеры, а не по максимальному отдалению, как в оригинале
        var n = Math.min(MAX_COUNT, Math.ceil(area / item.density * inten * QUALITY));
        if (n <= 0) continue;

        var c = item.color;
        var span = item.smax - item.smin;

        if (item.rain) {
            var a = op * wa * item.opm;
            Lines.stroke(item.stroke);
            for (var i = 0; i < n; i++) {
                var x = left + mod(sx[i] + t * item.xs * k2[i], W);
                var y = bottom + mod(sy[i] - t * item.ys * k1[i], H);
                Draw.color(c.r, c.g, c.b, a * al[i]);
                Lines.lineAngle(x, y, item.ang[i], (item.smin + sz[i] * span) / 2);
            }
        } else {
            var reg = item.weather.region;
            if (reg == null) continue;

            var wx, wy;
            if (item.wind) {
                var sp = item.baseSpeed * inten;
                wx = state.windVector.x * sp;
                wy = state.windVector.y * sp;
            } else {
                wx = item.xs;
                wy = item.ys;
            }

            for (var j = 0; j < n; j++) {
                var px = left + mod(sx[j] + t * wx * k2[j], W);
                var py = bottom + mod(sy[j] + t * wy * k1[j], H);
                var s = item.smin + sz[j] * span;
                Draw.color(c.r, c.g, c.b, (item.amin + al[j] * (item.amax - item.amin)) * op);
                Draw.rect(reg, px, py, s, s);
            }
        }
    }

    Draw.reset();
}

Events.run(Trigger.draw, function() {
    if (failed || items.length == 0) return;
    if (!Vars.state.isGame()) return;

    var r = Vars.renderer;
    if (!r.drawWeather || r.weatherAlpha <= 0.0001) return;
    if (!Core.settings.getBool("showweather", true)) return;

    try {
        drawAll(r);
    } catch (e) {
        failed = true;
        Log.err("[weather-optimizer] v" + VERSION + " error: " + e);
    }
});

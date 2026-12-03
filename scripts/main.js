// ============================================================
//  Weather Optimization  v2.5
//  - Погода привязана к миру плитками: зум не ускоряет частицы.
//  - Автокачество по FPS (цель 60) с прогревом после входа в мир.
//  - Брызги от падения капель, как в ванили (на земле и на воде).
//  - Постоянный индикатор вверху экрана, при ошибке показывает её текст.
//  - Защита: при ошибке отрисовки мод возвращает родную погоду игры.
//  Сверено с исходниками Mindustry: Weather, RainWeather, ParticleWeather, Renderer.
// ============================================================
var VERSION = "2.5";

// ---- Настройки ----
var TARGET_FPS = 60;      // к чему стремимся
var TOLERANCE = 4;        // если FPS ниже (TARGET_FPS - TOLERANCE), убираем частицы
var QMIN = 0.08;          // минимальное качество (доля от ванили)
var CHECK_EVERY = 0.6;    // как часто проверять FPS, сек
var SETTLE = 1.2;         // пауза после смены качества, пока FPS усредняется, сек
var WARMUP = 6;           // прогрев после входа в мир: FPS не оцениваем, сек
var RECOVER_AFTER = 2;    // сколько сек стабильного FPS нужно, чтобы вернуть частицы
var CEIL_MIN = 0.35;      // потолок качества не опускается ниже этого значения
var CEIL_RETEST = 16;     // раз в сколько сек пробуем поднять потолок
var MAX_ITER = 6000;      // жёсткий предел проверок частиц за кадр
var SPLASH = true;        // брызги от капель
var SPLASH_LOOKUPS = 150; // максимум проверок пола под брызгами за кадр
var SHOW_STATUS = true;   // индикатор вверху экрана (для тестов, потом поставь false)

var TILE = 512;           // размер плитки мира в юнитах
var TABLE = 400;          // размер таблицы случайных чисел
var OFF = 1e9;            // "плотность", при которой родной рендер рисует 0 частиц

// ---- Таблицы случайных чисел (создаются один раз) ----
var sx = [], sy = [], k1 = [], k2 = [], sz = [], al = [], lx = [], ly = [];
var px = [], py = [], ph = [], sxl = [], syl = [], lf = [];
for (var q = 0; q < TABLE; q++) {
    sx.push(Math.random() * TILE);
    sy.push(Math.random() * TILE);
    k1.push(0.5 + Math.random() * 0.5);
    k2.push(0.5 + Math.random() * 0.5);
    sz.push(Math.random());
    al.push(Math.random());
    lx.push(0);
    ly.push(0);
    px.push(Math.random() * TILE);
    py.push(Math.random() * TILE);
    ph.push(Math.random());
    sxl.push(0);
    syl.push(0);
    lf.push(0);
}

var items = [];
var failed = false;
var ctlFailed = false;
var splashFailed = false;
var lastError = "";

// ---- Состояние автокачества ----
var Q = 1.0;              // текущее качество, 1 = плотность как в ванили
var Qmax = 1.0;           // потолок: выше него FPS проседал
var dtAvg = 1 / 60;       // сглаженное время кадра, сек
var acc = 0;
var stable = 0;           // сек подряд с нормальным FPS
var cooldown = 0;         // пауза после смены качества
var grace = WARMUP;       // прогрев после входа в мир
var atCeil = 0;           // сек на потолке (для его повторной проверки)

// ---- Для индикатора ----
var seenAt = 0;           // когда в последний раз рисовалась погода
var drawnCount = 0;       // сколько частиц нарисовано в последнем кадре

function mod(v, m) {
    return ((v % m) + m) % m;
}

function shortErr(e) {
    return String(e).substring(0, 90);
}

// Любая ошибка отрисовки: возвращаем родную погоду игры, чтобы погода не пропадала совсем
function fail(where, e) {
    failed = true;
    lastError = where + ": " + shortErr(e);
    Log.err("[weather-optimizer] v" + VERSION + " " + lastError);

    for (var i = 0; i < items.length; i++) {
        try {
            items[i].weather.density = items[i].density;
        } catch (x) {}
    }

    try {
        Vars.ui.showInfoToast("Weather mod error, vanilla weather restored: " + lastError, 8);
    } catch (x2) {}
}

// Поля Java-объектов в Rhino бывают обёрнуты: приводим к обычным числам явно
function windOf(state) {
    var wv = state.windVector;
    if (typeof wv === "function") wv = state.windVector();
    return wv;
}

// При входе в мир FPS временно проседает из-за загрузки: не считаем это виной погоды
Events.on(WorldLoadEvent, function() {
    grace = WARMUP;
    dtAvg = 1 / TARGET_FPS;
    acc = 0;
    stable = 0;
    cooldown = 0;
});

function statusText() {
    try {
        if (lastError) return "Weather v" + VERSION + " ERROR " + lastError;

        var state;
        if (Time.millis() - seenAt > 1500) state = "no weather";
        else if (grace > 0) state = "warmup";
        else state = drawnCount + " particles";
        return "Weather v" + VERSION + " | " + Math.round(Q * 100) + "% | " + state + " | FPS " + Core.graphics.getFramesPerSecond();
    } catch (e) {
        return "Weather v" + VERSION;
    }
}

function buildHud() {
    try {
        Vars.ui.hudGroup.fill(function(t) {
            t.touchable = Packages.arc.scene.event.Touchable.disabled;
            t.top().marginTop(70);
            t.label(function() {
                return statusText();
            });
        });
    } catch (e) {
        Log.err("[weather-optimizer] v" + VERSION + " indicator error: " + e);
    }
}

Events.on(ClientLoadEvent, function() {
    var list = Vars.content.getBy(ContentType.weather);

    list.each(function(w) {
        // Дождь: RainWeather (есть splashTimeScale). Это НЕ ParticleWeather.
        var rain = w.splashTimeScale !== undefined;
        // Снег, бури и т.п.: ParticleWeather с частицами.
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
            item.liquid = w.liquid;
            item.splashScale = w.splashTimeScale;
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

        // Глушим родной рендер: при такой плотности total = (int)(area / density * intensity) = 0
        w.density = OFF;
    });

    Log.info("[weather-optimizer] v" + VERSION + " loaded, weathers replaced: " + items.length);

    if (SHOW_STATUS) buildHud();
});

// Брызги: как drawSplashes в ванили. Живут splashTimeScale тиков, потом прыгают на новое место.
// На воде рисуется спрайт всплеска, на твёрдой земле две короткие чёрточки.
function drawSplashes(item, inten, op, left, right, bottom, top) {
    var m = 8;
    var tx0 = Math.floor((left - m) / TILE);
    var tx1 = Math.floor((right + m) / TILE);
    var ty0 = Math.floor((bottom - m) / TILE);
    var ty1 = Math.floor((top + m) / TILE);
    var tiles = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);

    // В ванили брызг вдвое меньше, чем капель
    var ns = Math.ceil(TILE * TILE / item.density * inten * 0.5 * Q);
    ns = Math.min(ns, TABLE, Math.floor(MAX_ITER / tiles));
    if (ns <= 0) return;

    var ts = Time.time / item.splashScale;
    for (var i = 0; i < ns; i++) {
        var tt = ts + ph[i];
        var cyc = Math.floor(tt);
        lf[i] = tt - cyc;
        sxl[i] = mod(px[i] + cyc * 953, TILE);
        syl[i] = mod(py[i] - cyc * 453, TILE);
    }

    var c = item.color;
    var liquid = item.liquid;
    var regs = item.weather.splashes;
    var nreg = regs.length;
    var lookups = SPLASH_LOOKUPS;

    Draw.z(Layer.debris);
    Lines.stroke(item.stroke);

    for (var iy = ty0; iy <= ty1; iy++) {
        var oy = iy * TILE;
        for (var ix = tx0; ix <= tx1; ix++) {
            var ox = ix * TILE;
            for (var j = 0; j < ns; j++) {
                var x = ox + sxl[j];
                if (x < left - m || x > right + m) continue;
                var y = oy + syl[j];
                if (y < bottom - m || y > top + m) continue;

                if (lookups <= 0) {
                    Draw.z(Layer.weather);
                    return;
                }
                lookups--;

                var tile = Vars.world.tileWorld(x, y);
                if (tile == null) continue;

                var floor = tile.floor();
                var life = lf[j];

                if (floor.liquidDrop == liquid) {
                    // Вода: спрайт всплеска нужного кадра
                    Draw.color(Tmp.c1.set(floor.mapColor).mul(1.5).a(op));
                    Draw.rect(regs[Math.floor(life * (nreg - 1))], x, y);
                    drawnCount++;
                } else if (floor.liquidDrop == null && !floor.solid) {
                    // Земля: две расходящиеся чёрточки
                    Draw.color(c.r, c.g, c.b, (1 - Math.abs(life - 0.5) * 2) * op);
                    var sp = 0.7071 * (1 + 5 * life);
                    var ln = 3 * (1 - life);
                    Lines.lineAngle(x + sp, y + sp, 45, ln);
                    Lines.lineAngle(x - sp, y + sp, 135, ln);
                    drawnCount++;
                }
            }
        }
    }

    Draw.z(Layer.weather);
}

function drawAll(r) {
    var cam = Core.camera;
    var left = cam.position.x - cam.width / 2;
    var right = left + cam.width;
    var bottom = cam.position.y - cam.height / 2;
    var top = bottom + cam.height;
    var t = Time.time;
    var wa = Number(r.weatherAlpha);
    var drew = false;

    drawnCount = 0;
    Draw.z(Layer.weather);

    for (var k = 0; k < items.length; k++) {
        var item = items[k];
        var state = item.weather.instance();
        if (state == null) continue;

        var inten = Number(state.intensity);
        var op = Number(state.opacity);
        if (!(op > 0.01) || !(inten > 0)) continue;

        var m = item.smax;  // запас на размер частицы
        var tx0 = Math.floor((left - m) / TILE);
        var tx1 = Math.floor((right + m) / TILE);
        var ty0 = Math.floor((bottom - m) / TILE);
        var ty1 = Math.floor((top + m) / TILE);
        var tiles = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);

        // Частиц на одну плитку: как в ванили (по плотности), умноженное на качество Q
        var n = Math.ceil(TILE * TILE / item.density * inten * Q);
        n = Math.min(n, TABLE, Math.floor(MAX_ITER / tiles));
        if (n <= 0) continue;
        drew = true;

        // Скорость: у дождя и обычных частиц своя, у бурь берётся из ветра
        var wx, wy;
        if (item.rain) {
            wx = item.xs;
            wy = -item.ys;
        } else if (item.wind) {
            var sp = item.baseSpeed * inten;
            var wv = windOf(state);
            wx = Number(wv.x) * sp;
            wy = Number(wv.y) * sp;
        } else {
            wx = item.xs;
            wy = item.ys;
        }

        // Положение внутри плитки считаем один раз, дальше копируем на все плитки
        for (var i = 0; i < n; i++) {
            lx[i] = mod(sx[i] + t * wx * k2[i], TILE);
            ly[i] = mod(sy[i] + t * wy * k1[i], TILE);
        }

        var c = item.color;
        var span = item.smax - item.smin;
        var reg = null;
        var a = 0;

        if (item.rain) {
            a = op * wa * item.opm;
            Lines.stroke(item.stroke);
        } else {
            reg = item.weather.region;
            if (reg == null) continue;
        }

        for (var iy = ty0; iy <= ty1; iy++) {
            var oy = iy * TILE;
            for (var ix = tx0; ix <= tx1; ix++) {
                var ox = ix * TILE;
                for (var j = 0; j < n; j++) {
                    var x = ox + lx[j];
                    if (x < left - m || x > right + m) continue;
                    var y = oy + ly[j];
                    if (y < bottom - m || y > top + m) continue;

                    if (item.rain) {
                        Draw.color(c.r, c.g, c.b, a * al[j]);
                        Lines.lineAngle(x, y, item.ang[j], (item.smin + sz[j] * span) / 2);
                    } else {
                        var s = item.smin + sz[j] * span;
                        Draw.color(c.r, c.g, c.b, (item.amin + al[j] * (item.amax - item.amin)) * op);
                        Draw.rect(reg, x, y, s, s);
                    }
                    drawnCount++;
                }
            }
        }

        // Ошибка в брызгах отключает только брызги, а не всю погоду
        if (item.rain && SPLASH && !splashFailed) {
            try {
                drawSplashes(item, inten, op, left, right, bottom, top);
            } catch (es) {
                splashFailed = true;
                lastError = "splash: " + shortErr(es);
                Log.err("[weather-optimizer] v" + VERSION + " " + lastError);
                Draw.z(Layer.weather);
            }
        }
    }

    Draw.reset();
    return drew;
}

// Автокачество: быстро убираем частицы при просадке FPS, быстро возвращаем до потолка при норме.
// Потолок запоминает уровень, на котором FPS проседал, и раз в CEIL_RETEST сек осторожно растёт.
function controller() {
    var dt = Core.graphics.getDeltaTime();
    if (dt > 0.25) return;  // игнорируем долгие паузы (загрузка, свёрнутая игра)

    // Прогрев после входа в мир: FPS не оцениваем
    if (grace > 0) {
        grace -= dt;
        dtAvg = 1 / TARGET_FPS;
        return;
    }

    dtAvg += (dt - dtAvg) * 0.05;
    acc += dt;
    if (cooldown > 0) cooldown -= dt;
    if (acc < CHECK_EVERY) return;
    var elapsed = acc;
    acc = 0;
    if (cooldown > 0) return;

    var fps = 1 / dtAvg;

    if (fps < TARGET_FPS - TOLERANCE) {
        stable = 0;
        atCeil = 0;
        // Выше текущего уровня FPS проседал, ставим потолок чуть ниже
        Qmax = Math.max(CEIL_MIN, Math.min(Qmax, Q * 0.95));
        var kk = fps < TARGET_FPS * 0.6 ? 0.75 : 0.9;
        Q = Math.max(QMIN, Q * kk);
        cooldown = SETTLE;
    } else {
        stable += elapsed;
        if (stable >= RECOVER_AFTER) {
            stable = 0;
            if (Q < Qmax) {
                Q = Math.min(Qmax, Q * 1.25 + 0.02);
                cooldown = SETTLE;
            } else if (Qmax < 1) {
                atCeil += RECOVER_AFTER;
                if (atCeil >= CEIL_RETEST) {
                    Qmax = Math.min(1, Qmax + 0.05);
                    atCeil = 0;
                }
            }
        }
    }
}

Events.run(Trigger.draw, function() {
    if (failed || items.length == 0) return;
    if (!Vars.state.isGame()) return;

    var r = Vars.renderer;
    if (!r.drawWeather || r.weatherAlpha <= 0.0001) return;
    if (!Core.settings.getBool("showweather", true)) return;

    var drew = false;
    try {
        drew = drawAll(r);
    } catch (e) {
        fail("draw", e);
        return;
    }

    if (drew) seenAt = Time.millis();

    // Ошибка в автокачестве не должна отключать саму погоду
    if (drew && !ctlFailed) {
        try {
            controller();
        } catch (e2) {
            ctlFailed = true;
            lastError = "controller: " + shortErr(e2);
            Log.err("[weather-optimizer] v" + VERSION + " " + lastError);
        }
    }
});
